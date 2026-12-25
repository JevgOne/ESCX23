# Dashboard "Top tento mesic" — Revenue Bug Analysis

**Date:** 2026-12-17  
**Task:** #12 — Proverit dashboard "Top tento mesic" — divne pocitani trzeb

---

## Problem

Dashboard shows:
- Alina: 6 rez, 2 500 Kc
- **Nika: 6 rez, 0 Kc** (BUG — 6 reservations should not have 0 revenue)
- Kristyna: 1 rez, 2 500 Kc
- Celkem: 14 rez, 5 000 Kc

---

## Root Cause Analysis

### The Query (dashboard page.tsx lines 133-143)

```sql
SELECT g.id, g.name, COUNT(*) AS booking_count,
       COALESCE(SUM(b.price), 0) AS revenue
FROM bookings_v2 b
JOIN girls g ON g.id = b.girl_id
WHERE b.date >= ? AND b.date <= ?
  AND b.status IN ('confirmed', 'completed', 'in_progress')
GROUP BY g.id
ORDER BY booking_count DESC
LIMIT 5
```

**The query itself is correct.** It counts bookings and sums `price` for active statuses. `COALESCE(SUM(b.price), 0)` properly handles NULL groups.

### The Real Problem: GCal imports don't set `price`

**GCal cron sync** (`app/api/cron/gcal-sync/route.ts` line 166-170):
```sql
INSERT INTO bookings_v2 (
  girl_id, client_id, date, start_time, end_time, duration_minutes,
  status, booking_type, channel, source, google_event_id, google_calendar_id,
  notes, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'booking', 'admin', 'gcal_import', ?, ?, ?, ...)
```
**No `price` column in INSERT → price = NULL**

**GCal webhook** (`app/api/webhooks/gcal/route.ts` line 144-148):
```sql
INSERT INTO bookings_v2 (
  girl_id, client_id, date, start_time, end_time, duration_minutes,
  status, booking_type, channel, source, google_event_id, google_calendar_id,
  notes, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'booking', 'admin', 'gcal_import', ?, ?, ?, ...)
```
**Same — no `price` column → price = NULL**

### Why Nika = 0 Kc but Alina = 2 500 Kc

The difference is **how bookings were created**:

| Creation path | Sets `price`? | Example |
|---|---|---|
| **Admin Quick Booking** (`booking-actions.ts` line 520-525) | YES — looks up `pricing_plans` by duration | Alina's bookings |
| **TG Bot** (`booking-flow.ts` line 764-769) | YES — calculates `finalPrice` from draft | — |
| **ICS import** (`import-ics-bookings.ts` line 274-278) | YES — hardcoded price map | — |
| **GCal cron sync** (`gcal-sync/route.ts` line 166) | **NO — price = NULL** | Nika's bookings |
| **GCal webhook** (`webhooks/gcal/route.ts` line 144) | **NO — price = NULL** | Nika's bookings |

**Nika's 6 bookings were all created via GCal import → all have `price = NULL` → `SUM(NULL, NULL, ...) = NULL` → `COALESCE(NULL, 0) = 0`.**

### No price backfill on status change

When a booking changes status (pending → confirmed → in_progress → completed), the `updateBookingStatus()` function (line 848-868) **never sets price**. It only updates:
- `status`
- `cancel_reason` / `cancelled_at` (for cancellations)
- `needs_confirmation` / `confirmed_at` (for confirmations)
- `completed_at` (for completed)

The `backfill-completed` route also doesn't set price — it only sets `status`, `completed_at`, and updates client stats.

---

## Impact

This affects **all GCal-imported bookings** (both cron and webhook). Every booking that enters the system via Google Calendar has `price = NULL`, which means:

1. **Dashboard "Top tento mesic"** — revenue shows 0 for girls whose bookings are all from GCal
2. **Dashboard "Tento mesic" KPI card** (line 112-117) — same query pattern, undercounts total monthly revenue
3. **Dashboard "Tento tyden" KPI card** (line 104-109) — same, undercounts weekly revenue
4. **Client `total_spent` accumulation** (line 979-982 in booking-actions.ts) — only adds `booking.price` on completion, so NULL = 0 added
5. **Confirmation reminders** show "0 CZK" to clients (line 210-218 in booking-confirmations)

---

## Fix Plan

### FIX-12A: Set price on GCal import (prevents future NULL prices)

**Files to change:**
1. `app/api/cron/gcal-sync/route.ts` line 166-175
2. `app/api/webhooks/gcal/route.ts` line 144-149

**How:** After computing `durationMinutes`, look up price from `pricing_plans`:

```ts
// Get price from duration
const priceRes = await db.execute({
  sql: 'SELECT price FROM pricing_plans WHERE duration = ? AND is_active = 1 LIMIT 1',
  args: [durationMinutes],
});
const price = priceRes.rows[0] ? Number(priceRes.rows[0].price) : null;
```

Then add `price` to the INSERT statement.

**Effort:** 10 min  
**Risk:** Low — only affects new imports

### FIX-12B: Backfill NULL prices on existing bookings

**One-time SQL or API endpoint:**

```sql
UPDATE bookings_v2 b
SET price = (
  SELECT pp.price FROM pricing_plans pp 
  WHERE pp.duration = b.duration_minutes AND pp.is_active = 1 
  LIMIT 1
)
WHERE b.price IS NULL
  AND b.booking_type = 'booking'
  AND b.duration_minutes IS NOT NULL;
```

This safely fills in prices for all existing bookings that have a matching duration in `pricing_plans`.

**Effort:** 5 min  
**Risk:** Low — only updates NULL values, doesn't overwrite existing prices

### FIX-12C (optional): Dashboard fallback for NULL prices

**Alternative/additional safety:** Modify the dashboard query to calculate price from `pricing_plans` when `b.price IS NULL`:

```sql
COALESCE(SUM(COALESCE(b.price, pp.price)), 0) AS revenue
...
LEFT JOIN pricing_plans pp ON pp.duration = b.duration_minutes AND pp.is_active = 1
```

**Risk:** Medium — adds complexity to already-working query. Better to fix at source (12A + 12B).

---

## Recommended Execution Order

1. **FIX-12A** first — stop the bleeding (new GCal imports get price)
2. **FIX-12B** second — fix historical data
3. **FIX-12C** skip — unnecessary if 12A + 12B are done

---

## Verification

After fixes, verify:
1. `SELECT girl_id, COUNT(*), SUM(price) FROM bookings_v2 WHERE date >= '2026-12-01' AND status IN ('confirmed','completed','in_progress') GROUP BY girl_id` — Nika should show non-zero revenue
2. Dashboard "Top tento mesic" shows correct revenue for all girls
3. Create a test GCal event → verify imported booking has price set

---

## Additional Finding: Confirmation reminders show "0 CZK"

In `booking-confirmations/route.ts` line 210-218:
```ts
const price = Number(row.price);
// ...
`💰 ${price} CZK`,
```

For GCal-imported bookings, this shows "0 CZK" to clients. FIX-12A resolves this for future bookings.

---

## BUG #2: Booking Count Discrepancy (KPI vs Week Grid)

### What the user sees

User counts bookings from the **"Tydenni prehled"** (week availability grid) and gets ~23. But the **"TENTO TYDEN" KPI card** shows 14. These are two different data sources with different filters AND different date ranges.

### Root cause: Different date ranges + different status filters

**KPI "TENTO TYDEN"** (line 104-109):
- Date range: `weekMonday` to `weekSunday` (calendar week Mon-Sun)
- Status filter: `IN ('confirmed', 'completed', 'in_progress')`
- **Excludes: `pending`, `no_show`**

**Week availability grid** (line 226-243):
- Date range: `today` to `today + 6 days` (rolling 7 days forward)
- Uses `getCalendarBookings()` which filters: `NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')`
- **Includes: `pending`, `no_show`, `confirmed`, `completed`, `in_progress`**
- Also uses `!b.isDraft` filter (line 269) but still counts pending bookings

### The two discrepancy factors:

**Factor 1 — Status mismatch:**
The KPI counts only `confirmed + completed + in_progress` (3 statuses).
The week grid counts everything except cancelled/expired (includes `pending` + `no_show` too — 5 statuses).
If Nika has 8 bookings in `pending` status (from GCal import, which creates as `pending`), those show in the grid but NOT in the KPI.

**Factor 2 — Date range mismatch:**
The KPI uses calendar week (Mon-Sun). The grid uses rolling 7 days from today.
Example: today is Wednesday Dec 17. KPI counts Mon Dec 15 - Sun Dec 21. Grid counts Wed Dec 17 - Tue Dec 23.
So the grid includes Thu-Tue NEXT week but misses Mon-Tue THIS week. The KPI includes Mon-Tue this week but misses Mon-Tue next week.

### Which factor matters more?

**Status mismatch is the bigger factor.** GCal imports create bookings with `status = 'pending'`. These are real bookings visible in the grid but excluded from the KPI count. If most of Nika's bookings are `pending` (never confirmed by the confirmation flow), they'd show in the grid (~8 bookings) but not in the KPI (0 bookings from Nika).

### Fix options

**FIX-12D: Align KPI status filter with grid** (recommended)
Change week/month KPI queries to include `pending`:
```sql
AND status IN ('pending', 'confirmed', 'completed', 'in_progress')
```
This matches user expectation — a booking that shows in the grid should count in the KPI.

**FIX-12E: Align date ranges** (optional)
Change the week grid to use the same Mon-Sun range as the KPI:
```ts
const weekDates: string[] = [];
const monday = getWeekMonday(now);
for (let i = 0; i < 7; i++) {
  const d = new Date(monday);
  d.setDate(monday.getDate() + i);
  weekDates.push(toISODate(d));
}
```
However, the rolling-forward grid is arguably more useful (shows upcoming days, not past ones).

**FIX-12F: Show pending count separately in KPI** (alternative)
Add "(+ N cekajicich)" subtitle to the KPI card, so users understand pending bookings exist but aren't counted in revenue stats.

---

## Updated Fix Priority

1. **FIX-12A** — Set price on GCal imports (stops new NULL prices)
2. **FIX-12B** — Backfill existing NULL prices
3. **FIX-12D** — Add `pending` to KPI status filter (aligns count with grid)
4. **FIX-12E/F** — Optional: align date ranges or show pending separately

---

## Summary

| What | Status | Fix |
|------|--------|-----|
| Dashboard query logic | **OK** — correct SQL | None needed |
| GCal cron import | **BUG** — no price | FIX-12A |
| GCal webhook import | **BUG** — no price | FIX-12A |
| Existing NULL prices | **DATA** — ~all GCal bookings | FIX-12B |
| Admin Quick Booking | **OK** — sets price | None |
| TG Bot booking | **OK** — sets price | None |
| ICS import | **OK** — sets price | None |
| KPI vs grid count mismatch | **BUG** — different status filters | FIX-12D |
| KPI vs grid date range | **DESIGN** — different ranges | FIX-12E (optional) |
