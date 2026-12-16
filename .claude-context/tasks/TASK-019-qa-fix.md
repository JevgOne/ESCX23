# TASK-019 QA Report — booking callback fix

Datum: 2026-09-26
Kontrolor: agent/kontrolor

---

## 1. handler.ts — SILENT_TOOLS + silentToolCalled flag

**Soubor:** `lib/telegram-ai/handler.ts`

**Nález:** Fix je správně implementován.

- Řádek 219: `const SILENT_TOOLS = new Set(['startBookingFlow', 'sendGirlPhoto']);`
- Řádek 220: `let silentToolCalled = false;`
- Řádek 281: `if (SILENT_TOOLS.has(tu.name) && !result.includes('"error"')) { silentToolCalled = true; }`
- Řádek 324: `} else if (!silentToolCalled) { await sendMessage(chatId, 'Omlouvam se, neco se pokazilo...'); }`

**Logika:** Po úspěšném volání `startBookingFlow` (bez `"error"` v result) se `silentToolCalled` nastaví na `true`. Na řádku 324 je podmínka `else if (!silentToolCalled)` — falešná chybová zpráva se tedy NEODEŠLE. Logika je správná.

**Status: PASS**

---

## 2. telegram-bot.ts — return po catch bloku handleBookingCallback

**Soubor:** `lib/telegram-bot.ts`

**Nález:** Fix je správně implementován.

- Řádek 129–147: `try { const handled = await handleBookingCallback(...); if (handled) { return {...}; } } catch (err) { ... return { type: 'booking_callback_error', ... }; }`

Blok `catch` nyní vždy vrátí objekt s `response: 'error'` — execution se NESPUSTÍ dál do AI handleru (řádek 151: `await handleAICallback(...)`). Fallthrough je tedy zabráněn.

**Důležitá poznámka:** Pokud `handleBookingCallback` vrátí `false` (callback nebyl zpracován booking flow), kód pokračuje na řádek 151 k AI handleru — to je záměrné chování pro neznámé `bk_*` callbacky.

**Status: PASS**

---

## 3. TypeScript check (npx tsc --noEmit)

**Výsledek:** Pouze 3 errory v `e2e/tests/full-test.spec.ts` — všechny jsou `TS18047: '...' is possibly 'null'`. Tyto errory nesouvisí s opravovanými soubory a existovaly před fixem.

**Nové errory ze změn:** ŽÁDNÉ

**Status: PASS**

---

## 4. Reverzní kontrola — porovnání s původním bugem

**Původní bug:** Po kliknutí na časový slot bot pošle fungující tlačítka (booking buttons) + falešnou chybovou zprávu.

**Příčina:** `startBookingFlow` posílá zprávy přímo do Telegramu. Claude pak vrátí prázdný text. Prázdný `finalText` spustil podmínku `sendMessage(chatId, 'Omlouvam se, neco se pokazilo...')`.

**Fix:**
1. `SILENT_TOOLS` set identifikuje nástroje které samy posílají zprávy.
2. Po jejich úspěšném volání se nastaví `silentToolCalled = true`.
3. Podmínka na odesílání chybové zprávy je obalena `!silentToolCalled`.
4. Navíc: `bk_*` callbacky mají `return` v catch bloku → neprojdou do AI handleru.

**Závěr:** Fix adresuje obě cesty, kterými mohla falešná chyba vzniknout. Implementace odpovídá zadání.

**Status: PASS**

---

## Celkový verdikt

| Kontrolní bod | Status |
|---|---|
| SILENT_TOOLS + silentToolCalled v handler.ts | PASS |
| return po catch v telegram-bot.ts | PASS |
| TypeScript — nové errory z fixu | PASS (žádné nové) |
| Reverzní kontrola vs. původní bug | PASS |

**OVERALL: APPROVED — fix je správný, bez regresí.**
