# TASK-BOOKING-FLOW-AUDIT: Comprehensive Booking Flow Audit

**Created:** 2026-12-02
**Status:** Analysis complete
**Files audited:**
- `lib/telegram-ai/booking-flow.ts` (2285 lines)
- `lib/telegram-ai/handler.ts` (lines 199-231, cancel reason handler)
- `app/api/cron/booking-confirmations/route.ts` (638 lines)

---

## 1. CRITICAL BUG: Slot generation — only 1 candidate when no bookings

**Severity:** CRITICAL
**File:** `lib/telegram-ai/booking-flow.ts`, lines 2157-2167
**Separate analysis:** `TASK-BOT-SLOT-BUG-analysis.md`

**Problem:** When a girl has no existing bookings for the day, the `getAvailableSlots()` function generates only 1 start candidate (the rounded shift start). The candidate generation loop only adds `roundedShiftStart` and post-booking gap times. With 0 bookings, there's only 1 candidate.

**UPDATE:** This was already fixed — lines 2158-2162 now show:
```typescript
const candidates = new Set<number>();
const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
for (let m = roundedShiftStart; m < shiftEndMin; m += 30) {
  candidates.add(m);
}
```
The 30-minute grid loop is in place. **RESOLVED.**

---

## 2. PERFORMANCE: N*7 DB round-trips in week overview

**Severity:** MEDIUM (performance)
**File:** `lib/telegram-ai/booking-flow.ts`
**Functions:** `showAvailableGirlsMenu()` (line 1108), `handleDayDetailCallback()` (line 1165), `handleGirlSelectedCallback()` (line 1227)

**Problem:** These functions call `getAvailableSlots()` for every working girl on every day to filter out fully-booked girls. Each `getAvailableSlots()` call makes 4 DB queries internally (getCalendarGirls + bookings + drafts + locks). With 5 girls working 7 days, that's 5*7*4 = 140 DB queries for a single week menu display.

**Impact:**
- `showAvailableGirlsMenu()`: iterates today through Sunday, for each day gets all working girls, then checks slots for each girl individually — O(days * girls * 4 queries)
- `handleDayDetailCallback()`: same pattern for a single day — O(girls * 4 queries)
- `handleGirlSelectedCallback()`: iterates days for a single girl — O(days * 4 queries)

**Recommendation:** Create a batch version `getAvailableSlotsForDay(date)` that queries all girls' bookings/drafts/locks in a single query per table, then computes availability in memory. This would reduce 140 queries to ~12 (3 tables * 4 days average with girls).

**Risk:** Low — this is a performance optimization, not a bug. Current approach works but is slow.

---

## 3. EDGE CASE: Sunday shows only today

**Severity:** LOW
**File:** `lib/telegram-ai/booking-flow.ts`, line 1112

```typescript
const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;
```

**Problem:** When today IS Sunday (`todayDow === 0`), `daysUntilSunday = 0`, so the loop `for (let i = 0; i <= 0; i++)` runs only once — showing only today (Sunday). The user sees just 1 day instead of a full upcoming week.

**Context:** This is intentional design — schedules are activated by cron on Sunday night for the next week. So showing beyond Sunday would repeat old patterns. Comment on line 1247 confirms: "Schedules are activated by cron on Sunday night for the next week, so showing dates beyond Sunday would repeat the old weekly pattern."

**Assessment:** Intentional, not a bug. But UX could be improved by showing a message like "New schedule starts tomorrow" on Sundays.

---

## 4. BUG: Slot lock cleanup mismatch

**Severity:** MEDIUM
**File:** `lib/telegram-ai/booking-flow.ts`, lines 566-575 (create) and 678-681 (update)

**Problem:**
1. At line 567: slot lock created with `locked_by = 'booking_flow'`
2. At line 679: slot lock updated to `locked_by = 'booking:${bookingId}'`
3. The update uses `WHERE girl_id = ? AND date = ? AND start_time = ? AND end_time = ?` — no `WHERE locked_by = 'booking_flow'` filter

**Risk scenarios:**
- If the UPDATE at line 679 fails silently (`.catch(() => {})`), the lock remains as `'booking_flow'` with a 5-minute expiry. It will naturally expire, so not a permanent issue.
- If two booking flows overlap for the same girl/time slot, the UPDATE could match the wrong lock. But the INSERT at line 567 would have failed for the second flow (assuming unique constraint), so this is unlikely.

**Assessment:** Low real-world risk due to the 5-minute lock expiry acting as a safety net. The `.catch(() => {})` at line 681 means lock update failures are silent — consider at least logging.

---

## 5. BUG: Conflict check misses drafts and locks

**Severity:** MEDIUM
**File:** `lib/telegram-ai/booking-flow.ts`, lines 538-544

**Problem:** `handleConfirm()` checks for time conflicts only against `bookings_v2`:
```typescript
const conflictCheck = await db.execute({
  sql: `SELECT id FROM bookings_v2
        WHERE girl_id = ? AND date = ?
          AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
          AND start_time < ? AND end_time > ?`,
  args: [draft.girlId, draft.date, draft.endTime, draft.startTime],
});
```

It does NOT check `slot_locks` or other `booking_drafts` for the same time slot. If two users confirm simultaneously, both could pass the conflict check and create overlapping bookings.

**Mitigating factors:**
- The INSERT into `slot_locks` (line 566-575) acts as a secondary lock — if two flows try to lock the same slot, one will fail (assuming a unique constraint on `(girl_id, date, start_time, end_time)`).
- `getAvailableSlots()` already checks drafts and locks when generating available slots, so users shouldn't even see conflicting slots in the first place.

**Assessment:** The race window is small (both users must click confirm within milliseconds), and the slot lock INSERT provides a secondary guard. But adding draft/lock checks to the conflict query would eliminate the theoretical race completely.

---

## 6. ISSUE: Antispam reminder can interfere with confirmation flow

**Severity:** LOW-MEDIUM
**File:** `app/api/cron/booking-confirmations/route.ts`, lines 445-496

**Problem:** The antispam reminder (Step 5) sends a message with `bk_remind_ok:${bookingId}` and `bk_remind_cancel:${bookingId}` buttons 30 minutes after booking creation. If the client clicks the `bk_remind_ok` button from the antispam reminder, it triggers `handleClientConfirm()`.

For a **new client** (needs_confirmation=1):
- At creation: status='pending', confirmation_step=0, needs_confirmation=1
- 30 min later: antispam sends `bk_remind_ok:${bookingId}` button
- If client clicks this before the 2h cron reminder: `handleClientConfirm()` reaches the fallback at line 1877 (standard confirmation), which sets `status = 'confirmed'` — bypassing the entire two-step confirmation flow!

**Root cause:** `handleClientConfirm()` has specific handlers for step=1 (2h reminder) and step=3 (1h reminder), but the fallback at line 1876-1886 catches all other cases and directly confirms.

**Fix:** Add a guard in `handleClientConfirm()` for bookings with `needs_confirmation=1` and `confirmation_step=0` — either reject the click or just acknowledge without changing status.

---

## 7. ISSUE: Trust score not rechecked at confirm time

**Severity:** LOW
**File:** `lib/telegram-ai/booking-flow.ts`, line 108-116

**Problem:** Trust score is checked only at `startBookingFlow()` entry (line 108-116). If a client's trust score drops below 40 between starting and confirming the booking (e.g., admin manually adjusts it, or another booking gets cascade-cancelled), the confirm still proceeds.

**Assessment:** Very unlikely in practice — the booking flow takes ~2 minutes. But for completeness, adding a trust check in `handleConfirm()` would be robust.

---

## 8. ANALYSIS: Cancel flow design

**File:** `lib/telegram-ai/booking-flow.ts`, lines 1898-1993 and `handler.ts` lines 199-231

**Flow:**
1. Client clicks cancel → `handleClientCancel()` immediately cancels the booking
2. Posts "Why are you cancelling?" message
3. Sets `telegram_state` to `awaiting_cancel_reason` with 5-minute timeout
4. If client replies within 5 min → `handler.ts` saves reason, trust_score -5
5. If timeout → cron Step 7 applies `cancel_no_reason` penalty

**Assessment:** This is correct and intentional. Cancelling first, then asking for reason, ensures the slot is freed immediately. The cancel reason is a nice-to-have, not a gate.

**One note:** The hardcoded Czech cancel reason `'Klient zrusil pres Telegram'` (line 1923) is not localized. It's stored in DB and displayed to operators who read Czech, so this is acceptable.

---

## 9. ANALYSIS: Cascade cancel for new clients

**File:** `app/api/cron/booking-confirmations/route.ts`, lines 321-377

**Flow:** When a new client's booking expires (didn't confirm), ALL their future bookings get cancelled. This is correctly implemented:
- Checks `trust_level = 'new'` OR `total_visits = 0`
- Cancels all pending/confirmed bookings for that client on `date >= today`
- Cleans up slot locks
- Notifies client with count

**Assessment:** Working correctly. The cascade cancel reason mentions "nepotvrdil predchozi rezervaci" which correctly identifies the cause.

---

## 10. BUG: `handleConfirm` — booking_start_offset for UTC calculation

**Severity:** LOW
**File:** `lib/telegram-ai/booking-flow.ts`, lines 643-653

**Problem:** The UTC calculation for `confirmation_due_at` uses `draft.startTime` directly:
```typescript
const utc = new Date(`${draft.date}T${String(bh).padStart(2, '0')}:${String(bm).padStart(2, '0')}:00Z`);
```
But `draft.startTime` already includes the `startOffset` (applied in `getAvailableSlots` via `config.startOffset`). So if a girl has `booking_start_offset = 30` and shift starts at 10:00, the first bookable slot is 10:30. The confirmation_due_at is correctly computed as 2h before 10:30 = 8:30 UTC-adjusted.

**Assessment:** This is actually correct — `draft.startTime` is the actual booking time, which already accounts for offset. No bug here.

---

## 11. ISSUE: `getAvailableDurations` doesn't check drafts/locks

**Severity:** LOW-MEDIUM
**File:** `lib/telegram-ai/booking-flow.ts`, lines 2191-2251

**Problem:** `getAvailableDurations()` checks for next booking collision only against `bookings_v2` (line 2213-2218). It doesn't check `booking_drafts` or `slot_locks`. If another user is in the middle of booking a later slot, the available durations could include durations that would overlap with that in-progress booking.

**Mitigating factor:** This is the legacy flow (time→duration). In the current flow (duration→time), this function is only called from `handleTimeSelected()` which is marked as "legacy, kept for bk_time callback compat." The main flow uses `getAvailableSlots(girlId, date, durationMinutes)` which does check drafts and locks.

**Assessment:** Low priority since the legacy flow is rarely used.

---

## 12. ANALYSIS: Registration flow (awaiting_name → awaiting_phone)

**File:** `lib/telegram-ai/booking-flow.ts`, lines 1295-1478

**Flow:**
1. `handleDateSelectedCallback()` detects unregistered user
2. Creates draft with `step = 'awaiting_name'`, no `client_id`
3. User sends name → `handlePendingRegistration()` creates `booking_clients`, `telegram_users`, `client_contacts`
4. Transitions to `step = 'awaiting_phone'`
5. User shares phone or skips → `handlePendingPhone()` saves phone, expires draft, starts booking flow

**Potential issue:** At step 2, the draft has `client_id = NULL`. If the user starts a new booking flow for a different girl before completing registration, the old draft stays orphaned with `awaiting_name` step. The `startBookingFlow` at line 125-129 expires active drafts, but the awaiting_name draft won't be caught because `startBookingFlow` only runs for registered users.

**Fix:** In `handleDateSelectedCallback()` (line 1300), before creating the new awaiting_name draft, expire any existing awaiting_name/awaiting_phone drafts for this chatId:
```typescript
await db.execute({
  sql: `UPDATE booking_drafts SET expires_at = datetime('now')
        WHERE telegram_chat_id = ? AND step IN ('awaiting_name', 'awaiting_phone')
          AND is_converted = 0 AND expires_at > datetime('now')`,
  args: [chatId],
}).catch(() => {});
```

**Current mitigation:** The 30-minute expiry on drafts means orphaned awaiting_name drafts auto-expire. But during those 30 minutes, `handlePendingRegistration()` picks the latest draft (`ORDER BY created_at DESC LIMIT 1`), so the old one would just sit unused until expiry.

**Assessment:** Not a critical bug, but a minor cleanup improvement.

---

## 13. ISSUE: `handlePendingRegistration` — race condition on client_number

**Severity:** LOW
**File:** `lib/telegram-ai/booking-flow.ts`, lines 1357-1361

```typescript
const maxRes = await db.execute(
  "SELECT MAX(CAST(REPLACE(client_number, 'LG-', '') AS INTEGER)) AS mx FROM booking_clients WHERE client_number LIKE 'LG-%'",
);
const maxNum = Number(maxRes.rows[0]?.mx ?? 0);
const clientNumber = `LG-${maxNum + 1}`;
```

**Problem:** No transaction or unique constraint enforcement shown. If two users register simultaneously, they could get the same `client_number`. The INSERT would succeed for both (unless there's a UNIQUE constraint on `client_number` in the DB schema).

**Assessment:** Telegram bot processes callbacks sequentially per user, but different users could register simultaneously. If `client_number` has a UNIQUE constraint in DB, one INSERT would fail, causing an unhandled error. If no constraint, duplicate numbers exist.

**Fix:** Use a transaction or `INSERT ... ON CONFLICT` pattern. Or use a UUID/timestamp-based client number instead of sequential.

---

## 14. ANALYSIS: Promo code flow

**File:** `lib/telegram-ai/booking-flow.ts`, lines 870-1024

**Flow:**
1. At confirmation screen, user clicks "Promo code" button → `handlePromoPrompt()`
2. Draft step changes to `enter_promo`
3. User types code → `handlePromoCodeInput()` validates:
   - Code exists, is active, within valid dates
   - Max uses not exceeded
   - Min duration met
4. If valid: stores `discount_code_id` on draft, reshows confirmation with discount
5. If invalid: shows error, returns to confirm step

**Assessment:** Well implemented. The promo code validation is thorough. One minor note: the `current_uses` increment happens at `handleConfirm()` (line 670-674), not at validation time. This means if a user validates a promo code but never confirms, the usage count isn't incremented — which is correct behavior.

---

## 15. ANALYSIS: DAY_NAMES and formatDate

**File:** `lib/telegram-ai/booking-flow.ts`, lines 2272-2284

**DAY_NAMES:**
- cs: `['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So']` — correct Czech with diacritics (Ut, Ct, Pa)
- en: `['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']` — correct
- uk: `['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']` — correct Ukrainian

**Assessment:** All correct. The index matches JavaScript's `Date.getDay()` (0=Sunday).

---

## 16. ANALYSIS: Back navigation

**File:** `lib/telegram-ai/booking-flow.ts`, lines 1030-1073

**Flow:**
- From `confirm` → back to `select_time` (resets time, keeps duration) → re-offers slot from index 0
- From `select_time` → back to `select_duration` (resets time and duration) → re-shows duration picker

**Assessment:** Correct. The back handler properly resets state and re-fetches fresh data.

---

## Summary of issues by severity

### CRITICAL (0)
None — the slot generation bug was already fixed.

### MEDIUM (3)
1. **#2** — Performance: N*7 DB round-trips in week overview
2. **#5** — Conflict check at confirm time misses drafts/locks (theoretical race)
3. **#6** — Antispam reminder can bypass two-step confirmation for new clients

### LOW (5)
4. **#4** — Slot lock cleanup silent failure
5. **#7** — Trust score not rechecked at confirm time
6. **#11** — `getAvailableDurations` doesn't check drafts/locks (legacy flow only)
7. **#12** — Orphaned awaiting_name drafts during re-registration
8. **#13** — Race condition on sequential client_number generation

### INFO / BY DESIGN (4)
9. **#3** — Sunday shows only today (intentional)
10. **#8** — Cancel flow: cancel first, ask reason after (intentional)
11. **#9** — Cascade cancel for new clients (working correctly)
12. **#14** — Promo code flow (working correctly)

---

## Recommended fix priority

1. **#6** (antispam bypassing two-step) — Quick fix: add guard in `handleClientConfirm()` for step=0 + needs_confirmation=1
2. **#5** (conflict check race) — Add draft/lock check to `handleConfirm()`
3. **#2** (performance) — Batch DB queries in week overview. Can be deferred if bot response time is acceptable.
4. **#12** (orphaned drafts) — Add cleanup in `handleDateSelectedCallback()`
5. **#13** (client_number race) — Add UNIQUE constraint if not present, handle conflict
