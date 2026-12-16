# PLAN: Bot crashuje "problem s AI" + ICS migrace neproběhla

**Datum:** 2026-09-21

---

## Problém 1: Bot odpovídá "Omlouvám se, mám drobný problém s AI"

### Kde vzniká chyba

**Soubor: `lib/telegram-ai/handler.ts`** — řádek 220:
```ts
} catch (apiError) {
  console.error('[telegram-ai] Anthropic API error:', { ... });
  await sendMessage(chatId, 'Omlouvam se, mam drobny problem s AI. Zkus to za chvili.');
  return;
}
```

Toto je catch blok kolem `client.messages.create()` (řádek 204). Chyba je v **Anthropic API volání**, ne v tool handlerech (ty mají vlastní try-catch na řádku 46-77 v tool-handlers.ts).

### Root cause: Corrupt history reconstruction

**Soubor: `lib/telegram-ai/handler.ts`** — funkce `loadHistory` (řádky 42-95)

`loadHistory` načte `telegram_messages` z DB a rekonstruuje Anthropic API messages array. **BUG:** Každý `tool_use` záznam se rekonstruuje jako SAMOSTATNÁ `assistant` zpráva (řádky 66-79), a každý `tool_result` jako SAMOSTATNÁ `user` zpráva (řádky 80-90).

**Problém:** Anthropic API vyžaduje střídání `user` ↔ `assistant` rolí. Pokud Claude v jednom response udělal 2+ tool calls, saveMessage uloží každý tool_use jako samostatný řádek v DB. Při rekonstrukci vzniknou:

```
messages[0]: {role: "user", content: "..."}           ← OK
messages[1]: {role: "assistant", content: [tool_use A]} ← OK (střídá se)
messages[2]: {role: "assistant", content: [tool_use B]} ← BUG! 2× assistant za sebou
messages[3]: {role: "user", content: [tool_result A]}   ← OK
messages[4]: {role: "user", content: [tool_result B]}   ← BUG! 2× user za sebou
messages[5]: {role: "assistant", content: "odpověď"}    ← OK
messages[6]: {role: "user", content: "15:30"}           ← OK
```

Anthropic API vrátí **400 Bad Request** (invalid messages array) → catch na řádku 211 → "problem s AI".

**Kdy k tomu dochází:**
- Kdykoli Claude zavolá 2+ nástrojů v jednom kole (např. `checkAvailability` + `sendGirlPhoto`)
- Nebo kdykoli Claude zavolá tool A, dostane výsledek, pak zavolá tool B, a oba se uloží do DB

**Ověření:** Stačí se podívat na `telegram_messages` pro daný `chat_id` — pokud jsou 2+ po sobě jdoucí `tool_use` záznamy bez `user` zprávy mezi nimi, to je příčina.

### Řešení: Mergovat consecutive tool_use/tool_result v loadHistory

**Soubor: `lib/telegram-ai/handler.ts`** — funkce `loadHistory` (řádky 55-92)

Nahradit jednoduchou iteraci za merge logiku:

```ts
async function loadHistory(chatId: string): Promise<ApiMessage[]> {
  const result = await db.execute({
    sql: `SELECT role, content, tool_name, tool_use_id
          FROM telegram_messages
          WHERE chat_id = ?
          ORDER BY created_at DESC
          LIMIT ?`,
    args: [chatId, CONTEXT_SIZE],
  });

  const rows = result.rows.reverse();

  const messages: ApiMessage[] = [];

  for (const row of rows) {
    const role = String(row.role);
    const content = String(row.content);
    const toolName = row.tool_name ? String(row.tool_name) : undefined;
    const toolUseId = row.tool_use_id ? String(row.tool_use_id) : undefined;

    if (role === 'user') {
      messages.push({ role: 'user', content });
    } else if (role === 'assistant') {
      messages.push({ role: 'assistant', content });
    } else if (role === 'tool_use' && toolName && toolUseId) {
      const toolBlock = {
        type: 'tool_use' as const,
        id: toolUseId,
        name: toolName,
        input: safeJsonParse(content),
      };
      // Merge with previous assistant message if it's also a tool_use
      const prev = messages[messages.length - 1];
      if (prev && prev.role === 'assistant' && Array.isArray(prev.content)) {
        (prev.content as Anthropic.ContentBlockParam[]).push(toolBlock);
      } else {
        messages.push({
          role: 'assistant',
          content: [toolBlock],
        });
      }
    } else if (role === 'tool_result' && toolUseId) {
      const resultBlock = {
        type: 'tool_result' as const,
        tool_use_id: toolUseId,
        content,
      };
      // Merge with previous user message if it's also a tool_result
      const prev = messages[messages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Anthropic.ToolResultBlockParam[]).push(resultBlock);
      } else {
        messages.push({
          role: 'user',
          content: [resultBlock],
        });
      }
    }
  }

  return messages;
}
```

**Efekt:** Consecutive tool_use záznamy se sloučí do JEDNÉ assistant zprávy s content array. Consecutive tool_result záznamy se sloučí do JEDNÉ user zprávy s content array. Anthropic API dostane validní messages array.

### Alternativní řešení (jednodušší, méně spolehlivé): Validace před API voláním

Přidat validaci v `handleAIMessage` PŘED voláním Claude API:

```ts
// Ensure no consecutive same-role messages
function validateMessages(msgs: ApiMessage[]): ApiMessage[] {
  const result: ApiMessage[] = [];
  for (const msg of msgs) {
    if (result.length > 0 && result[result.length - 1].role === msg.role) {
      // Merge into previous message
      const prev = result[result.length - 1];
      if (Array.isArray(prev.content) && Array.isArray(msg.content)) {
        (prev.content as unknown[]).push(...(msg.content as unknown[]));
      } else {
        // Can't merge text content easily — skip duplicate
        continue;
      }
    } else {
      result.push(msg);
    }
  }
  return result;
}

// In handleAIMessage, line 188:
const messages: ApiMessage[] = validateMessages([
  ...history,
  { role: 'user', content: userText },
]);
```

**Doporučení:** Preferuji opravu přímo v `loadHistory` (primární řešení) + přidat validaci jako safety net.

---

## Problém 2: ICS migrace neproběhla

### Aktuální stav

Commit `4a2a157` přidal migraci `ics_reimport_sep2026_v2` do `lib/db.ts:866-955`. Je pushnutý na `origin/main`.

### Proč migrace nemusela proběhnout

**Scénář A: Migrace neproběhla kvůli chybě**

Kód na řádku 882: `DELETE FROM booking_clients WHERE client_number LIKE 'ICS-%'`

Pokud existuje booking v `bookings_v2` s `client_id` odkazujícím na ICS klienta, a tabulka má `FOREIGN KEY (client_id) REFERENCES booking_clients(id)` (řádek 526), pak **DELETE selže kvůli foreign key constraint**!

Předchozí import (fix-data route) vytvořil bookings se `source = 'gcal_import'` odkazující na klienty. Řádek 881 maže `ics_import` bookings ale NE `gcal_import` bookings. Pokud gcal_import booking odkazuje na ICS klienta (protože client se našel přes nickname match), pak DELETE na řádku 882 selže → catch na řádku 953 → celá migrace přeskočena → migration name NENÍ zaregistrován → příští cold start zkusí znovu (a znovu selže).

**Ale**: SQLite ve výchozím nastavení NEMÁ zapnuté foreign key enforcement. Pokud není `PRAGMA foreign_keys = ON`, DELETE projde. Záleží na tom jak Turso/libSQL nakládá s FK.

**Scénář B: Vercel cold start timeout**

Migrace provádí 17× (client lookup + INSERT client + INSERT booking) = 34-51 SQL dotazů. Na Turso remote DB s latencí ~50ms to je ~2.5 sekundy. Pokud Vercel serverless má tight timeout na module initialization, migrace se může přerušit.

**Scénář C: Migrace proběhla ale data jsou stále neviditelná**

Pokud existují bookings se `source = 'gcal_import'` z předchozího importu, ty SE NESMAZALY (řádek 881 maže jen `ics_import`). Starší `gcal_import` bookings mohou mít jiné girl_id nebo start_time, takže getAvailableSlots() je nevidí jako blocking ranges pro Emily.

### Řešení: Robustnější re-import

1. **Nemaže ICS klienty** — místo DELETE použít INSERT OR REPLACE
2. **Maže i `gcal_import` bookings** pro stejné datum rozsahy
3. **Loguje detailně** co se děje

```ts
// Instead of line 882:
// await client.execute(`DELETE FROM booking_clients WHERE client_number LIKE 'ICS-%'`);
// Just clean bookings, not clients:
await client.execute(`DELETE FROM bookings_v2 WHERE source IN ('ics_import', 'gcal_import') AND date >= '2026-09-21' AND date <= '2026-09-27'`);
```

---

## Soubory k editaci

| Soubor | Změna | Problém |
|--------|-------|---------|
| `lib/telegram-ai/handler.ts` | `loadHistory()` — merge consecutive tool_use/tool_result | Crash "problem s AI" |
| `lib/db.ts` | ICS re-import migrace — nemazat klienty, mazat i gcal_import | ICS data chybí |

**Celkem: 2 soubory**

---

## Pořadí implementace

1. **handler.ts loadHistory fix** (KRITICKÉ) — bez toho bot crashuje při každé konverzaci kde AI udělal 2+ tool calls
2. **db.ts ICS re-import** — opravit migraci aby nemazala klienty (potenciální FK violation)

---

## Důležité poznámky

1. **"problem s AI" NENÍ způsoben refaktorem checkAvailability.** Refaktor je čistý (ověřeno z git diff). Chyba je v history reconstruction, která existovala dřív, ale projevuje se až po konverzaci s 2+ tool calls.

2. **Jak ověřit crash příčinu:** V Vercel logech hledat `[telegram-ai] Anthropic API error:` — pokud je tam `400` status nebo `"messages: roles must alternate"`, to potvrzuje loadHistory bug.

3. **Quick workaround (pokud je to urgentní):** Smazat conversation history pro daný chat_id:
   ```sql
   DELETE FROM telegram_messages WHERE chat_id = '{chatId}';
   ```
   Toto vyčistí corrupt history a uživatel může znovu konverzovat. Ale problém se vrátí při dalším multi-tool callu.

4. **ICS migrace nemusí být jediná příčina chybějících dat.** Pokud předchozí import přes fix-data route vložil bookings se `source = 'gcal_import'` a jinými girl_id, ty nebudou smazány `ics_import` cleanup migracemi. Je potřeba zkontrolovat `bookings_v2` na produkci pro `WHERE girl_id = 28 AND date = '2026-09-22'` — bez ohledu na source.
