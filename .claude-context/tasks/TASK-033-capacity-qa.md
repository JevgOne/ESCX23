# QA — Kapacitní limit směn (Task #33)

Datum: 2026-09-27
Kontrolor: agent/kontrolor
Výsledek: **PASS** (7/7 bodů, 1 drobný nález — není blocker)

---

## 1. lib/db.ts — migrace locations.max_girls_per_shift

**Status: PASS**

```sql
ALTER TABLE locations ADD COLUMN max_girls_per_shift INTEGER DEFAULT 3
```
(řádek 82) — přítomno, idempotentní přes `_migrations` mechanismus, výchozí hodnota 3 ✓

---

## 2. actions.ts — getShiftCapacity()

**Status: PASS**

- Načítá `max_girls_per_shift` z `locations` tabulky pro daný `locationId`, fallback = 3 ✓
- SQL query grupuje `shift_requests` per `day_of_week + shift_type` pro daný `week_start` + `locationId` ✓
- Status filtr: `IN ('pending', 'approved', 'activated')` — správně zahrnuje aktivní záznamy ✓

**fullday zabírá OBA sloty:**
```typescript
if (type === 'morning' || type === 'fullday') {
  capacity[day].morning.taken += cnt;
}
if (type === 'afternoon' || type === 'fullday') {
  capacity[day].afternoon.taken += cnt;
}
```
fullday se počítá do morning i afternoon ✓

---

## 3. actions.ts — hasCapacity()

**Status: PASS**

```typescript
if (shiftType === 'morning')   return day.morning.taken < day.morning.max;
if (shiftType === 'afternoon') return day.afternoon.taken < day.afternoon.max;
if (shiftType === 'fullday')   return day.morning.taken < day.morning.max && day.afternoon.taken < day.afternoon.max;
```
fullday vyžaduje kapacitu v OBOU slotech ✓

---

## 4. actions.ts — submitShiftRequest() kapacitní validace

**Status: PASS**

```typescript
const capacity = await getShiftCapacity(weekStart, locationId);
if (!hasCapacity(capacity, dayOfWeek, shiftType)) return; // Full — silently reject
```
(řádky 230–231) — kapacitní check probíhá po seniority checku, před INSERT ✓. Tiché zamítnutí (bez error response) — konzistentní s ostatními validacemi ✓

---

## 5. page.tsx — getShiftCapacity() voláno, capacityMap

**Status: PASS**

```typescript
const [capacityThisWeek, capacityNextWeek] = await Promise.all([
  getShiftCapacity(thisMonday, defaultLocationId),
  getShiftCapacity(nextMonday, defaultLocationId),
]);
const capacityMap = { [thisMonday]: capacityThisWeek, [nextMonday]: capacityNextWeek };
```
(řádky 105–112) — obě týdny načteny paralelně ✓

---

## 6. page.tsx — obsazenost v tlačítkách, .shift-btn.full, .cap-last, .cap-full

**Status: PASS**

- `capacityLabel` = `"taken/max"` pro morning/afternoon, `"m/max+a/max"` pro fullday pokud se liší ✓
- `isFull` výpočet:
  - morning: `taken >= max` ✓
  - afternoon: `taken >= max` ✓
  - fullday: `morning.taken >= morning.max || afternoon.taken >= afternoon.max` ✓ (OR — správně, pokud jeden slot plný, fullday nejde)
- CSS třídy:
  - `.shift-btn.full` — `opacity: 0.35; cursor: not-allowed; pointer-events: none` ✓
  - `disabled={isFull}` na button ✓
  - `.cap-full` (červená `#ef4444`) při `isFull` ✓
  - `.cap-last` (žlutá `#fbbf24`) při zbývajícím 1 místě ✓
  - Logika cap-last pro fullday: `cap.morning.max - morning.taken <= 1 || cap.afternoon.max - afternoon.taken <= 1` ✓

---

## 7. TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047, pre-existující)
```
0 nových chyb.

---

## Drobný nález (není blocker)

CSS opět inline přes `dangerouslySetInnerHTML` — stejný pattern jako v předchozích stránkách. Není blocker.

---

## Celkový souhrn

| Bod | Status |
|-----|--------|
| lib/db.ts — max_girls_per_shift migrace (default 3) | **PASS** |
| getShiftCapacity() — načítá limit z locations | **PASS** |
| getShiftCapacity() — fullday zabírá oba sloty | **PASS** |
| hasCapacity() — fullday vyžaduje oba sloty volné | **PASS** |
| submitShiftRequest() — kapacitní gate | **PASS** |
| page.tsx — capacityMap, obsazenost v tlačítkách | **PASS** |
| page.tsx — .shift-btn.full / .cap-last / .cap-full CSS | **PASS** |
| TypeScript | **PASS** |
| CSS inline (dangerouslySetInnerHTML) | **DROBNÝ NÁLEZ** (není blocker) |

**OVERALL: PASS** — kapacitní logika plně implementována a odpovídá zadání.
