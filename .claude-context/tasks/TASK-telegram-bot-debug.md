# PLAN: Debug Telegram bot @studioflow3_bot chyba

**Datum:** 2026-09-20

---

## Popis problemu

Bot `@studioflow3_bot` hlasil chybu kdyz uzivatel poslal zpravu (dnes ~10:47).
Chybova zprava: **"Omlouvam se, nastala chyba. Zkus to za chvili."**

Parovani pres deep-link `t.me/studioflow3_bot?start=LG_{hash}` funguje spravne (overeno s tokenem `LG_d1b4f501b3b3cdef`).

---

## Analyza architektury

### Tok zpravy:

```
Telegram webhook POST → app/api/telegram/route.ts
  → handleUpdate() (telegram-bot.ts)
    → handleAIMessage() (telegram-ai/handler.ts)
      1. checkRateLimit()
      2. checkSpam()
      3. buildClientContext()
      4. loadHistory()
      5. saveMessage() — user message
      6. client.messages.create() — Anthropic API call
      7. Tool-use loop (max 5 rounds)
      8. saveMessage() — assistant response
      9. sendMessage() — Telegram API
```

### Kde chyba vznikla:

Chybova zprava "Omlouvam se, nastala chyba. Zkus to za chvili." je v **`handler.ts:283`** — ve VNEJSIM `catch` bloku funkce `handleAIMessage()`. To znamena ze chyba je **uncaught exception** nekde v hlavnim flow (kroky 1-9 vyse).

---

## Mozne priciny (serazene podle pravdepodobnosti)

### 1. ANTHROPIC_API_KEY neni nastaveny nebo neni validni

**Soubor:** `lib/telegram-ai/handler.ts:30-33`
```ts
const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set');
```

**Proc:** Deep-link parovani (telegram-bot.ts) NEPOUZIVA Anthropic API — pouze SQL queries. Ale normalni zpravy VYZADUJI Claude API. Pokud env var chybi nebo expiroval, deep-linky budou fungovat ale zpravy ne.

**Jak overit:** V Vercel dashboard zkontrolovat environment variables — `ANTHROPIC_API_KEY` musi byt nastaveny a validni.

**Fix:** Nastavit/obnovit API klic.

### 2. Model 'claude-sonnet-4-6' neni dostupny nebo endpoint se zmenil

**Soubor:** `lib/telegram-ai/handler.ts:15`
```ts
const MODEL = process.env.AI_OPERATOR_MODEL ?? 'claude-sonnet-4-6';
```

**Proc:** Pokud model ID neni validni (preklep, deprecated model), Anthropic API vrati chybu.

**Jak overit:** 
- Zkontrolovat ze `claude-sonnet-4-6` je platny model ID
- Overit v Anthropic API konzoli ze ucet ma pristup k tomuto modelu
- Zkusit volani `client.messages.create()` s timto modelem manualne

**Fix:** Pokud model neni validni, nastavit `AI_OPERATOR_MODEL` env var na spravny model (napr. `claude-sonnet-4-6`).

### 3. telegram_messages tabulka neexistuje nebo ma spatne schema

**Soubor:** `lib/telegram-ai/handler.ts:108` (saveMessage)
```ts
INSERT INTO telegram_messages (chat_id, role, content, tool_name, tool_use_id, tokens_in, tokens_out, model)
```

**Proc:** Pokud tabulka `telegram_messages` nebyla vytvorena, krok 6 (`saveMessage` pro user message) selze, a to PRED volanim Claude API.

**Jak overit:** Dotaz v Turso: `SELECT COUNT(*) FROM telegram_messages;`

**Fix:** Vytvorit tabulku pokud neexistuje:
```sql
CREATE TABLE IF NOT EXISTS telegram_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tool_name TEXT,
  tool_use_id TEXT,
  tokens_in INTEGER DEFAULT 0,
  tokens_out INTEGER DEFAULT 0,
  model TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_telegram_messages_chat_id ON telegram_messages(chat_id);
```

### 4. telegram_rate_limits tabulka neexistuje

**Soubor:** `lib/telegram-ai/rate-limit.ts:17-48`

**Proc:** `checkRateLimit` pouziva `telegram_rate_limits` tabulku. Pokud neexistuje, catch v rate-limit.ts vraci `null` (fail open), ALE zaroven upsert na radku 42-47 muze selhat s jinou chybou nez ocekavanou.

**POZOR:** Rate limit `catch` vraci `null` (failuje otevrene), takze tohle samo o sobe nezpusobi chybu. Ale `checkSpam` pouziva `telegram_messages` tabulku — pokud ta neexistuje, vyhodi se chyba (catch v checkSpam vraci false, OK).

**Jak overit:** `SELECT COUNT(*) FROM telegram_rate_limits;`

### 5. bookings_v2, booking_drafts, slot_locks tabulky problem

**Soubor:** `lib/telegram-ai/tool-handlers.ts:365-384`

**Proc:** `checkAvailability` dotazuje `bookings_v2`, `booking_drafts`, a `slot_locks`. Pokud nektera z nich neexistuje, tool handler selze. ALE — tool handler ma vlastni catch (radka 73-76) ktery vraci JSON error misto vyhozeni vyjimky. Takze tool chyby NEVEDOU na "nastala chyba" zpravu.

### 6. Chybejici TELEGRAM_BOT_TOKEN env var

**Soubor:** `lib/telegram.ts:6`
```ts
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '';
```

**Proc:** Pokud chybi, `sendMessage` posila na `https://api.telegram.org/bot/sendMessage` — Telegram API vrati chybu. ALE — deep-linky by pak taky nefungovaly (pouzivaji `sendMessage`). **Tohle neni pricina** protoze deep-linky fungujou.

### 7. Conversation history korupce

**Soubor:** `lib/telegram-ai/handler.ts:42-95` (loadHistory)

**Proc:** Pokud `telegram_messages` obsahuje radky se spatnym formatem (napr. `tool_use` role bez validniho `tool_use_id`), rekonstrukce messages pole muze vytvorit invalid API payload ktery Anthropic odmitne.

**Jak overit:** Podivat se na posledni zpravy v `telegram_messages` pro dany `chat_id`:
```sql
SELECT role, tool_name, tool_use_id, SUBSTR(content, 1, 100) AS content_preview
FROM telegram_messages 
WHERE chat_id = '...' 
ORDER BY created_at DESC 
LIMIT 20;
```

**Fix:** Pokud je historie poskozen, nejrychlejsi fix je smazat stare zpravy:
```sql
DELETE FROM telegram_messages WHERE chat_id = '...' AND created_at < '2026-09-20';
```

### 8. Anthropic API rate limit / billing

**Proc:** Pokud je Anthropic ucet rate-limitovany nebo doslo kredity, API vrati HTTP 429/402 chybu.

**Jak overit:** Zkontrolovat Anthropic konzoli — billing stav a rate limits.

---

## Debug checklist (pro implementatora)

### Krok 1: Overit env vars na Vercel

Zkontrolovat existence a validitu techto env vars:
- [ ] `ANTHROPIC_API_KEY` — nastaveny, validni
- [ ] `TELEGRAM_BOT_TOKEN` — nastaveny (pokud deep-linky fungujou, je OK)
- [ ] `AI_OPERATOR_MODEL` — pokud nastaveny, musi byt validni model ID

### Krok 2: Overit DB tabulky

Spustit na Turso:
```sql
-- Musi existovat:
SELECT COUNT(*) FROM telegram_messages;
SELECT COUNT(*) FROM telegram_rate_limits;
SELECT COUNT(*) FROM booking_clients;
SELECT COUNT(*) FROM bookings_v2;
SELECT COUNT(*) FROM booking_drafts;
SELECT COUNT(*) FROM slot_locks;
```

Pokud nektera chybi, je to pricina. Vytvorit chybejici tabulku.

### Krok 3: Overit conversation history

```sql
SELECT id, role, tool_name, tool_use_id, SUBSTR(content, 1, 100) AS preview, created_at
FROM telegram_messages
ORDER BY created_at DESC
LIMIT 30;
```

Hledat:
- `tool_use` radky bez `tool_use_id` → spatny format
- `tool_result` radky bez odpovidajiciho `tool_use` → API chyba
- Posledni `user` zpravy → co uzivatel psal kdyz nastala chyba

### Krok 4: Pridat lepsi error logging

**Soubor: `lib/telegram-ai/handler.ts`** — v catch bloku na radku 280:

```ts
// PRED (soucasny kod):
} catch (error) {
  console.error('[telegram-ai] Handler error:', error);

// PO (lepsi logging):
} catch (error) {
  console.error('[telegram-ai] Handler error:', {
    chatId,
    errorName: error instanceof Error ? error.name : 'unknown',
    errorMessage: error instanceof Error ? error.message : String(error),
    errorStack: error instanceof Error ? error.stack?.split('\n').slice(0, 5).join('\n') : undefined,
  });
```

### Krok 5: Pridat specific catches pro kazdy krok

Misto jednoho velkeho try-catch, pridat granularni error handling:

**`handler.ts`** — obalit Claude API volani specifickym catchem:

```ts
let response;
try {
  response = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: systemPrompt,
    messages,
    tools: TOOLS,
  });
} catch (apiError) {
  console.error('[telegram-ai] Anthropic API error:', {
    chatId,
    model: MODEL,
    error: apiError instanceof Error ? apiError.message : String(apiError),
    messageCount: messages.length,
  });
  await sendMessage(chatId, 'Omlouvam se, mam drobny problem. Zkus to za chvili.');
  return;
}
```

Totez pro `loadHistory`:

```ts
let history: ApiMessage[];
try {
  history = await loadHistory(String(chatId));
} catch (histError) {
  console.error('[telegram-ai] History load failed:', histError);
  history = []; // Fallback — pokracovat bez historie
}
```

### Krok 6: Pridat healthcheck endpoint

**Novy soubor: `app/api/telegram/health/route.ts`**

```ts
import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { db } from '@/lib/db';

export async function GET() {
  const checks: Record<string, string> = {};

  // 1. Check DB
  try {
    await db.execute('SELECT 1');
    checks.db = 'ok';
  } catch (e) {
    checks.db = `error: ${e instanceof Error ? e.message : String(e)}`;
  }

  // 2. Check Anthropic API key
  try {
    const key = process.env.ANTHROPIC_API_KEY;
    checks.anthropic_key = key ? 'set' : 'MISSING';
  } catch {
    checks.anthropic_key = 'error';
  }

  // 3. Check Telegram token
  checks.telegram_token = process.env.TELEGRAM_BOT_TOKEN ? 'set' : 'MISSING';

  // 4. Check model
  checks.model = process.env.AI_OPERATOR_MODEL ?? 'claude-sonnet-4-6 (default)';

  // 5. Check tables
  for (const table of ['telegram_messages', 'telegram_rate_limits', 'booking_clients']) {
    try {
      await db.execute(`SELECT COUNT(*) AS c FROM ${table}`);
      checks[`table_${table}`] = 'ok';
    } catch {
      checks[`table_${table}`] = 'MISSING';
    }
  }

  const allOk = Object.values(checks).every((v) => v === 'ok' || v === 'set' || v.startsWith('claude') || !v.startsWith('error') && !v.startsWith('MISSING'));

  return NextResponse.json({ status: allOk ? 'healthy' : 'unhealthy', checks });
}
```

---

## Soubory k editaci

| Soubor | Zmena |
|--------|-------|
| `lib/telegram-ai/handler.ts` | Granularni error handling (Krok 4+5) |
| `app/api/telegram/health/route.ts` | **NOVY** — healthcheck endpoint (Krok 6) |

---

## Priorita akci

1. **HNED:** Overit env vars na Vercel (Krok 1) — 80% pravdepodobnost ze problem je tady
2. **HNED:** Overit DB tabulky (Krok 2) — 15% pravdepodobnost
3. **POTOM:** Pridat lepsi logging (Krok 4+5) — pro budouci diagnostiku
4. **BONUS:** Healthcheck endpoint (Krok 6) — pro ongoing monitoring

---

## Dulezite poznamky

1. Deep-link flow (`/start LG_*`, `/start GIRL_*`, `/start USER_*`) NEPOUZIVA Anthropic API — pouziva pouze SQL a `sendMessage`. Proto deep-linky fungujou i kdyz AI handler pada.
2. Vnějši catch v `handleAIMessage` (radka 280) zachytava VSECHNY vyjimky — problem muze byt kdekoliv v krocich 1-9.
3. Rate limit a spam checky maji vlastni catch bloky a failuji otevrene — nevedou na "nastala chyba".
4. Tool handlers maji vlastni catch (radka 73-76) — tool chyby vraci JSON error, ne vyjimku.
5. Vercel serverless ma 10s timeout pro free tier, 60s pro Pro. Pokud Claude API odpovida pomalu (napr. velky context + tools), muze dojit k timeoutu.
