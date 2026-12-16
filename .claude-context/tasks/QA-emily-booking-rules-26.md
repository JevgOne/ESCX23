# QA Report: Emily individuální booking pravidla (commit ac70d49)
**Datum:** 2026-09-20  
**Kontrolor:** kontrolor  
**Task:** #26

---

## VÝSLEDEK: PASS

---

## TypeScript

`npx tsc --noEmit` — **PASS**, žádné chyby.

---

## 1. DB migrace — 3 nové sloupce + Emily data

**lib/db.ts řádky 49–52 (migrace sloupců):**
```sql
ALTER TABLE girls ADD COLUMN booking_start_offset INTEGER DEFAULT NULL
ALTER TABLE girls ADD COLUMN booking_allowed_durations TEXT DEFAULT NULL
ALTER TABLE girls ADD COLUMN booking_break_minutes INTEGER DEFAULT NULL
```
**PASS** — všechny 3 sloupce přidány v migrations array.

**lib/db.ts řádky 126–135 (Emily data):**
```sql
UPDATE girls SET booking_start_offset = 30, booking_allowed_durations = '[60]'
WHERE id = 28 AND booking_start_offset IS NULL
```
**PASS** — Emily (id=28): offset=30 min, durations=[60]. Guard `AND booking_start_offset IS NULL` zajišťuje idempotenci. `booking_break_minutes` není nastaveno — Emily zdědí default (10 min z BREAK_MINUTES).

---

## 2. getGirlBookingConfig() helper

**lib/telegram-ai/booking-flow.ts řádky 30–49:**
```ts
interface GirlBookingConfig {
  startOffset: number;       // default 0
  allowedDurations: number[] | null;  // null = all
  breakMinutes: number;      // default BREAK_MINUTES
}

async function getGirlBookingConfig(girlId: number): Promise<GirlBookingConfig> {
  const result = await db.execute({
    sql: 'SELECT booking_start_offset, booking_allowed_durations, booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
    args: [girlId],
  });
  const row = result.rows[0];
  return {
    startOffset: row?.booking_start_offset ? Number(...) : 0,
    allowedDurations: row?.booking_allowed_durations ? JSON.parse(...) : null,
    breakMinutes: row?.booking_break_minutes ? Number(...) : BREAK_MINUTES,
  };
}
```
**PASS** — parametrizovaný SQL, správné fallback hodnoty, JSON.parse pro allowedDurations.

---

## 3. getAvailableSlots — offset + per-girl break

**lib/telegram-ai/booking-flow.ts řádky 1033, 1075, 1085:**
```ts
const config = await getGirlBookingConfig(girlId);
// ...
const shiftStartMin = startH * 60 + startM + config.startOffset; // Apply offset
// ...
const isBlocked = blockedRanges.some(b =>
  m < b.end + config.breakMinutes && m + 30 > b.start - config.breakMinutes
);
```
**PASS** — `config.startOffset` posouvá začátek slotů (Emily: +30 min od začátku směny). `config.breakMinutes` použito místo globálního BREAK_MINUTES.

**lib/telegram-ai/tool-handlers.ts řádky 293–298, 346:**
```ts
const startOffset = configRow?.booking_start_offset ? Number(...) : 0;
const breakMin = configRow?.booking_break_minutes ? Number(...) : 10;
// ...
const shiftStartMin = startH * 60 + startM + startOffset; // Apply booking_start_offset
```
**PASS** — tool-handlers implementuje offset stejným způsobem (inline query místo helperu, ale logicky ekvivalentní). Break buffer aplikován v occupied set (řádek 338).

---

## 4. getAvailableDurations — filtruje podle allowedDurations

**lib/telegram-ai/booking-flow.ts řádky 1104, 1131–1132:**
```ts
const config = await getGirlBookingConfig(girlId);
// ...
const allDurations = config.allowedDurations ?? [30, 45, 60, 90, 120];
const durations = allDurations.filter((d) => d <= maxAvailable);
```
**PASS** — pro Emily: `allDurations = [60]`, pak filtruje podle dostupného okna. Pro ostatní: defaultní sada dob.

---

## 5. checkAvailability (tool-handlers) — offset + break

**lib/telegram-ai/tool-handlers.ts řádky 292–298, 338, 346:**
- `startOffset` načten z DB (řádek 297)
- `breakMin` načten z DB s fallback 10 (řádek 298)
- Offset aplikován: `shiftStartMin = ... + startOffset` (řádek 346)
- Break buffer: `m < eh * 60 + em + breakMin` (řádek 338)

**PASS** — konzistentní s booking-flow.ts.

---

## 6. QuickBookingPanel — filtruje duration tlačítka

**components/booking/QuickBookingPanel.tsx:**

`GirlSummary` interface (booking-actions.ts:107, 641): obsahuje `allowedDurations: number[] | null`.

SQL v `getWeekSchedulesForAll` (booking-actions.ts:678): `SELECT g.id, g.name, g.booking_allowed_durations` — načítá omezení z DB.

**Při výběru dívky** (řádky 228–234):
```ts
if (girl?.allowedDurations && !girl.allowedDurations.includes(duration)) {
  dur = girl.allowedDurations[0] ?? 60;
  setDuration(dur);
}
```
Pokud aktuálně zvolená délka není v `allowedDurations`, automaticky se přepne na první povolenou.

**Render duration tlačítek** (řádky 432–433):
```ts
pricingPlans.filter((p) =>
  !selectedGirl?.allowedDurations || selectedGirl.allowedDurations.includes(p.duration)
)
```
**PASS** — pro Emily zobrazí pouze tlačítko "60 min", ostatní jsou filtrovány.

---

## Shrnutí

| Check | Soubor | Status |
|-------|--------|--------|
| 3 DB sloupce (migrace) | db.ts:49–52 | PASS |
| Emily data (id=28, offset=30, durations=[60]) | db.ts:126–135 | PASS |
| getGirlBookingConfig() helper | booking-flow.ts:36–49 | PASS |
| getAvailableSlots — offset aplikován | booking-flow.ts:1075 | PASS |
| getAvailableSlots — per-girl break | booking-flow.ts:1085 | PASS |
| getAvailableDurations — allowedDurations filtr | booking-flow.ts:1131 | PASS |
| checkAvailability — offset + break | tool-handlers.ts:293–346 | PASS |
| QuickBookingPanel — filtr duration tlačítek | QuickBookingPanel.tsx:432 | PASS |
| QuickBookingPanel — auto-switch při výběru | QuickBookingPanel.tsx:231 | PASS |
| TypeScript | — | PASS |

**APPROVE.**
