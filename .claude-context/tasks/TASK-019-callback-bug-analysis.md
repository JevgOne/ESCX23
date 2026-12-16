# TASK-019: Bug — "neco se pokazilo" po kliknutí na časový slot

## Root cause nalezen

**Problém NENÍ v callback handlingu.** Tlačítka s časy se zobrazují správně a callback routing `bk_*` funguje. Bug je v tom, co se stane **PŘED** zobrazením tlačítek — konkrétně v AI handler loop v `lib/telegram-ai/handler.ts:297-318`.

## Přesný průběh bugu

### Krok za krokem:

1. Klient napíše "Chci Katy na dnes"
2. `handleAIMessage()` → volá Claude API (Round 0)
3. Claude rozpozná záměr → zavolá tool `startBookingFlow(girlId, date)`
4. `handleStartBookingFlow()` → `startBookingFlow()` v `booking-flow.ts`:
   - Vytvoří `booking_drafts` záznam
   - **Pošle klientovi zprávu s inline keyboard tlačítky** (časové sloty)
   - Vrátí Claude: `{success: true, message: "NEODPOVIDEJ textem..."}`
5. Tool result se pošle zpět Claude jako user message (Round 1)
6. Claude dostane instrukci "NEODPOVIDEJ textem" → **správně vrátí prázdnou odpověď** (žádné text bloky)
7. Handler: `textBlocks` je prázdný → `finalText = ''`
8. **Řádek 317-318:**
   ```typescript
   } else {
     await sendMessage(chatId, 'Omlouvam se, neco se pokazilo. Zkus to znovu.');
   }
   ```
   → Klient vidí OBOJÍ: tlačítka s časy (z kroku 4) **A** chybovou zprávu "neco se pokazilo" (z kroku 8)

### Diagram:

```
Claude Round 0: "Zavolám startBookingFlow"
    → tool-handlers.ts: startBookingFlow()
    → booking-flow.ts: sends buttons to user ✅  (TOTO FUNGUJE)
    → returns to Claude: {success: true}

Claude Round 1: processes tool result
    → Claude: (empty response, no text — as instructed)
    → handler.ts:298: textBlocks.length === 0
    → handler.ts:318: sends "neco se pokazilo" ❌  (TOTO JE BUG)
```

## Proč to vypadá jako "callback selhává"

Klient vidí:
1. Tlačítka s časy (správně odeslané z booking-flow.ts)
2. Hned poté: "Omlouvam se, neco se pokazilo" (falešná chybová zpráva)
3. Klient si myslí, že flow selhal, neklikne na tlačítko, nebo ho odradí chybová zpráva

## Fix — 2 varianty

### Varianta A: Sledovat zda byl zavolán startBookingFlow (DOPORUČENÁ)

**Soubor: `lib/telegram-ai/handler.ts`**

Přidat tracking proměnnou do tool-use loop:

```typescript
// Řádek ~215, před for loop:
let bookingFlowStarted = false;

// Řádek ~276, v tool execution:
for (const tu of toolUseBlocks) {
  const result = await handleToolCall(tu.name, tu.input, ctx);
  if (tu.name === 'startBookingFlow' && !result.includes('"error"')) {
    bookingFlowStarted = true;
  }
  // ... rest unchanged
}

// Řádek ~317, místo stávajícího else:
} else if (!bookingFlowStarted) {
  await sendMessage(chatId, 'Omlouvam se, neco se pokazilo. Zkus to znovu.');
}
```

**Výhody:**
- Minimální změna (3 řádky)
- Nerozbije nic existujícího
- Pokud `startBookingFlow` uspěl → buttons jsou odeslané → žádná falešná chybová zpráva

### Varianta B: Obecnější — sledovat "silent tools"

Některé tools (jako `startBookingFlow`, `sendGirlPhoto`) posílají zprávy PŘÍMO klientovi a Claude nemusí posílat text navíc. Místo hardcoded check na jeden tool:

```typescript
// Řádek ~215:
let silentToolCalled = false;

// Řádek ~276, v tool execution:
const SILENT_TOOLS = new Set(['startBookingFlow', 'sendGirlPhoto']);
for (const tu of toolUseBlocks) {
  const result = await handleToolCall(tu.name, tu.input, ctx);
  if (SILENT_TOOLS.has(tu.name) && !result.includes('"error"')) {
    silentToolCalled = true;
  }
  // ...
}

// Řádek ~317:
} else if (!silentToolCalled) {
  await sendMessage(chatId, 'Omlouvam se, neco se pokazilo. Zkus to znovu.');
}
```

## Sekundární problém: Fallthrough v telegram-bot.ts

**Soubor: `lib/telegram-bot.ts`, řádky 138-142:**

Po catch bloku `handleBookingCallback` CHYBÍ `return`. Pokud `handleBookingCallback` HODÍ výjimku:
1. Chyba se zachytí (ř. 138)
2. Pošle se chybová zpráva klientovi (ř. 140)
3. **Execution propadne** do `handleAICallback` (ř. 146)
4. `callbackDataToText("bk_...")` vrátí `null` → skip → OK v tomhle případě

Ale pro čistotu kódu by tam měl být `return`:

```typescript
} catch (err) {
  console.error('[telegram-bot] Booking callback error:', err);
  await sendMessage(chatId, 'Omlouvam se, nastala chyba pri zpracovani rezervace. Zkus to prosim znovu.').catch(() => {});
  return {  // ← PŘIDAT
    type: 'booking_callback_error',
    from: displayName,
    text: data,
    response: 'error',
  };
}
```

## Soubory k editaci

| Soubor | Změna | Priorita |
|--------|-------|----------|
| `lib/telegram-ai/handler.ts` | Přidat `bookingFlowStarted` flag, podmínit error message | **KRITICKÁ** |
| `lib/telegram-bot.ts` | Přidat `return` po booking callback error catch | Střední |

## Testování

1. Napsat "Chci Katy na dnes" → AI zavolá startBookingFlow → klient vidí POUZE tlačítka s časy (žádné "neco se pokazilo")
2. Kliknout na čas → vidí délky programu
3. Kliknout na délku → vidí shrnutí + Potvrdit
4. Potvrdit → booking vytvořen
5. Edge case: startBookingFlow selže (dívka nemá sloty) → klient vidí error z toolu + Claude text vysvětlení
