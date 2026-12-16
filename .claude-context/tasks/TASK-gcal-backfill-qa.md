# QA Report: GCal Backfill Endpoint + Confirmation Fixes

**Date:** 2026-12-14
**Files reviewed:**
- `app/api/gcal/backfill/route.ts`
- `components/booking/GcalBackfillButton.tsx`
- `lib/gcal.ts` (getValidAccessTokenByGirl, pushBookingToGCal, getGirlCalendarId)
- `lib/telegram-ai/booking-flow.ts` (handleClientConfirm ~line 2044)
- `app/api/cron/booking-confirmations/route.ts` (cancel queries)
- `lib/booking-actions.ts` (updateBookingStatus)

---

## 1. GCal Backfill Route (`app/api/gcal/backfill/route.ts`)

### PASS
- [x] Admin-only auth check (line 12-14)
- [x] Filters future bookings only: `b.date >= today` (line 27)
- [x] Filters unsynced: `b.google_event_id IS NULL` (line 29)
- [x] Excludes breaks: `b.booking_type != 'break'` (line 30)
- [x] Includes both pending + confirmed: `IN ('pending', 'confirmed')` (line 28)
- [x] Proper error handling per-booking with try/catch (line 56-59)
- [x] Returns pushed/failed counts (line 62-67)
- [x] `pushBookingToGCal` saves `google_event_id` + `google_calendar_id` to booking (gcal.ts:576-579)

### BUG — Wrong client table name
**Severity: CRITICAL — will crash at runtime**
**Line 25:** `LEFT JOIN clients c ON c.id = b.client_id`
**Should be:** `LEFT JOIN booking_clients c ON c.id = b.client_id`

There is NO `clients` table in the database. Only `booking_clients` (defined in `lib/db.ts:561`). Every other query in the codebase uses `booking_clients` (see `app/api/cron/booking-confirmations/route.ts` lines 89, 120, 139, 171, 191).

The LEFT JOIN means SQLite won't error (it'll just return NULL for all client columns), so `COALESCE(c.nickname, c.name, 'Klient')` will always resolve to `'Klient'`. Every backfilled GCal event will show "Rezervace: Klient" instead of the actual client name.

**Fix:** Change line 25 to:
```sql
LEFT JOIN booking_clients c ON c.id = b.client_id
```

### BUG — Wrong column name for client
**Severity: LOW (masked by LEFT JOIN returning NULL)**
**Line 21:** `COALESCE(c.nickname, c.name, 'Klient')`
`booking_clients` has `nickname` (db.ts:564) but NOT `name`. It has `name_encrypted` (encrypted, not readable).
**Fix:** Change to `COALESCE(c.nickname, 'Klient')` after fixing the table name.

### PASS — Shared token fallback works
`pushBookingToGCal` → `getValidAccessTokenByGirl(girlId)`:
- Tries per-girl token first (line 89-118)
- Falls back to shared token (line 121-125)
- `getGirlCalendarId(girlId)` returns per-girl calendar or 'primary' fallback (line 132-151)

Girls without assigned calendars will push to 'primary' calendar of the shared account.

---

## 2. GcalBackfillButton (`components/booking/GcalBackfillButton.tsx`)

### PASS
- [x] Proper loading state management
- [x] Error display
- [x] Success count display
- [x] Button disabled during loading
- [x] No unnecessary re-renders

---

## 3. Confirmation Fixes — Current State

### handleClientConfirm (booking-flow.ts:2044-2055) — FIXED
```ts
if (bookingStatus !== 'pending') {
    if (needsConfirmation) {
      await db.execute({
        sql: `UPDATE bookings_v2 SET needs_confirmation = 0, confirmation_step = 4,
              updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        args: [bookingId],
      });
    }
    // ... send message
}
```
**Status: PASS** — Now cleans up stale `needs_confirmation` flags when booking is already confirmed.

### Cron cancel queries (booking-confirmations/route.ts) — FIXED
- Step 1b (line 124): `AND b.status = 'pending'` — only pending
- Step 1d (line 175): `AND b.status = 'pending'` — only pending
- Timeout changed to 30 min: `thirtyMinAgo` (lines 126, 177)
- `cancelUnconfirmed` helper: `WHERE id = ? AND status = 'pending'` — only pending

**Status: PASS** — Confirmed bookings are never auto-cancelled.

### updateBookingStatus (booking-actions.ts:666-668) — FIXED
```ts
if (newStatus === 'confirmed') {
    setClauses.push('needs_confirmation = 0', 'confirmation_step = 4', 'confirmed_at = CURRENT_TIMESTAMP');
}
```
**Status: PASS** — Admin/operator confirmation now clears all confirmation flags.

### TG bot booking creation (booking-flow.ts:686) — FIXED
```ts
const needsConfirmation = 0;
```
**Status: PASS** — TG bot bookings never enter the cron confirmation flow.

---

## Summary

| Item | Status | Notes |
|------|--------|-------|
| Backfill SQL logic | PASS | Correct filters for future, unsynced, non-break bookings |
| Backfill client JOIN | **BUG** | Wrong table: `clients` → should be `booking_clients` |
| Backfill client column | **BUG** | `c.name` doesn't exist → use `c.nickname` only |
| Shared token fallback | PASS | getValidAccessTokenByGirl falls back to shared correctly |
| Calendar selection | PASS | Per-girl calendarId or 'primary' fallback |
| Button component | PASS | Clean, functional |
| handleClientConfirm cleanup | PASS | Cleans needs_confirmation on confirmed bookings |
| Cron cancel scope | PASS | Only 'pending' bookings |
| Cron timeout | PASS | 30 minutes (was 5) |
| updateBookingStatus | PASS | Clears confirmation flags on confirm |
| TG bot needs_confirmation | PASS | Always 0 |

**Action required:** Fix backfill route lines 21 and 25 (table name + column name).
