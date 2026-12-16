# QA Report: 4 opravené bot bugy (commit 4f3f187)
**Datum:** 2026-09-20  
**Kontrolor:** kontrolor  
**Task:** #21

---

## VÝSLEDEK: PASS — všechny 4 bugy opraveny

---

## TypeScript

`npx tsc --noEmit` — **PASS**, žádné chyby v produkčním kódu.

---

## Bug #1 — Demo fallback disabled v produkci

**Soubor:** `lib/booking-queries.ts:113`

```ts
if (girls.length === 0 && process.env.NODE_ENV !== 'production') {
  return getDemoGirls();
}
```

**PASS** — guard `process.env.NODE_ENV !== 'production'` zajišťuje, že demo data se nikdy nevrátí v produkci. V dev prostředí fallback funguje pro vývoj.

---

## Bug #2 — Past days skipped v getWeekSchedule

**Soubor:** `lib/telegram-ai/tool-handlers.ts:370–373`

```ts
const today = getPragueToday();
// Skip past days — bot should never suggest booking in the past
if (dateStr < today) {
  continue;
}
```

**PASS** — `getPragueToday()` vrací aktuální datum v pražské TZ. String porovnání `dateStr < today` funguje korektně pro formát `YYYY-MM-DD`. Minulé dny jsou přeskočeny, `days.push()` se pro ně nezavolá.

---

## Bug #3 — Past times filtered v getAvailableSlots

**Soubor:** `lib/telegram-ai/booking-flow.ts:1050–1058`

```ts
// Filter out past times if date is today
const today = getPragueToday();
const now = getPragueNow();
const currentMin = date === today ? now.getHours() * 60 + now.getMinutes() + 30 : 0; // +30min buffer

for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
  const isBlocked = blockedRanges.some(...);
  if (!isBlocked && m >= currentMin) {   // ← filtruje minulé časy
    freeSlots.push(...);
  }
}
```

**PASS** — pro dnešní datum: `currentMin` = aktuální čas + 30 min buffer. Sloty před `currentMin` jsou filtrovány. Pro jiné dny: `currentMin = 0` → žádný filtr (správně). +30 min buffer je rozumná ochrana před bookingem "za 5 minut".

---

## Bug #4 — booking-flow.ts používá getCalendarGirls() místo vlastních SQL

**Soubor:** `lib/telegram-ai/booking-flow.ts`

Výskyty `getCalendarGirls()` v booking-flow.ts:
- řádek 221: `const calGirls = await getCalendarGirls(draft.date)`
- řádek 533: `const calGirlsForNotif = await getCalendarGirls(bookingDate)`
- řádek 703: `const calGirlsLoc = await getCalendarGirls(date)`
- řádek 1002: `const calendarGirls = await getCalendarGirls(date)`
- řádek 1072: `const calendarGirls = await getCalendarGirls(date)` (v getAvailableDurations)

Import na řádku 21: `import { getCalendarGirls } from '../booking-queries';`

**PASS** — booking-flow.ts konzistentně používá sdílenou `getCalendarGirls()` funkci. Žádné inline SQL dotazy na girls/schedules nenalezeny.

Bonusová kontrola: `tool-handlers.ts` také používá `getCalendarGirls()` (řádky 88, 269, 284, 376) — konzistentní napříč celým bot systémem.

---

## Shrnutí

| Bug | Soubor | Řádek | Status |
|-----|--------|-------|--------|
| Demo fallback disabled v produkci | booking-queries.ts | 113 | PASS |
| Past days skipped v getWeekSchedule | tool-handlers.ts | 370–373 | PASS |
| Past times filtered v getAvailableSlots | booking-flow.ts | 1053 | PASS |
| Používá getCalendarGirls() místo vlastního SQL | booking-flow.ts | 21+ | PASS |
| TSC | — | — | PASS |

**APPROVE.**
