# QA Report: booking flow fixy (commit 594f46a)
**Datum:** 2026-09-21  
**Kontrolor:** kontrolor  
**Task:** #31

---

## VÝSLEDEK: PASS — všechny 3 fixy implementovány správně

---

## TypeScript

`npx tsc --noEmit` — **PASS**, žádné chyby.

---

## Fix #1 — telegram-bot.ts: error message v catch handleBookingCallback

**lib/telegram-bot.ts řádky 122–135:**
```ts
try {
  const handled = await handleBookingCallback(chatId, data);
  if (handled) { ... }
} catch (err) {
  console.error('[telegram-bot] Booking callback error:', err);
  await sendMessage(chatId, 'Omlouvam se, nastala chyba pri zpracovani rezervace. Zkus to prosim znovu.').catch(() => {});
}
```

**PASS:**
- Catch blok zachytí všechny výjimky z `handleBookingCallback`
- `console.error` loguje chybu se servisním prefixem pro debugging
- `sendMessage` odešle uživateli srozumitelnou chybovou zprávu
- `.catch(() => {})` na sendMessage zajišťuje, že selhání odesílání zprávy nezpůsobí další exception
- Původní chybějící catch způsoboval tiché selhání — uživatel nedostal žádnou odpověď

---

## Fix #2 — booking-flow.ts: prázdné durations check v handleTimeSelected

**lib/telegram-ai/booking-flow.ts řádky 193–210:**
```ts
if (durations.length === 0) {
  // Not enough time for any program — go back to time selection
  await db.execute({
    sql: `UPDATE booking_drafts SET start_time = NULL, step = 'select_time', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
    args: [sessionId],
  });
  const slots = await getAvailableSlots(draft.girlId, draft.date);
  const keyboard = buildTimeSlotKeyboard(sessionId, slots);
  await sendMessage(chatId, `V ${time} uz neni dost casu na zadny program. Vyber jiny cas:`, {
    replyMarkup: { inline_keyboard: [...keyboard, [{ text: '❌ Zrusit', ... }]] },
  });
  return;
}
```

**PASS:**
- Check `durations.length === 0` ošetřuje případ kdy vybraný čas nemá dostatek zbývajícího okna pro žádný program
- Draft se vrátí do kroku `select_time` (reset `start_time = NULL`)
- Uživatel dostane zprávu s vysvětlením a novou nabídku časů
- `return` ukončí funkci správně bez dalšího zpracování
- Bez tohoto fixu by se zobrazila prázdná klávesnice s nulovým výběrem

---

## Fix #3 — booking-flow.ts: try-catch na getGirlBookingConfig

**lib/telegram-ai/booking-flow.ts řádky 37–53:**
```ts
async function getGirlBookingConfig(girlId: number): Promise<GirlBookingConfig> {
  try {
    const result = await db.execute({ ... });
    const row = result.rows[0];
    return {
      startOffset: ...,
      allowedDurations: ...,
      breakMinutes: ...,
    };
  } catch (e) {
    console.error('[booking-flow] getGirlBookingConfig failed, using defaults:', e);
    return { startOffset: 0, allowedDurations: null, breakMinutes: BREAK_MINUTES };
  }
}
```

**PASS:**
- try-catch zajišťuje, že DB chyba (nebo chybějící sloupec při deployi) nezruší celý booking flow
- Fallback vrací bezpečné defaults: `startOffset: 0`, `allowedDurations: null`, `breakMinutes: BREAK_MINUTES`
- `console.error` s prefixem `[booking-flow]` pro snadné dohledání v logech
- Funkce je volána z `getAvailableSlots` (řádek 1057) a `getAvailableDurations` (řádek 1128) — bez try-catch by DB chyba rozbila oba callery

---

## Shrnutí

| Fix | Soubor | Řádek | Status |
|-----|--------|-------|--------|
| catch + error message v handleBookingCallback | telegram-bot.ts | 132–135 | PASS |
| prázdné durations check v handleTimeSelected | booking-flow.ts | 193–209 | PASS |
| try-catch na getGirlBookingConfig | booking-flow.ts | 37–53 | PASS |
| TypeScript | — | — | PASS |

**APPROVE.**
