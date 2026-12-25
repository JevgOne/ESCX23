# No-Show Penalty Reversal + cancelled_girl Visit Credit — Implementation Report

**Date:** 2026-12-17
**Task:** #10 — Reverze no-show penalizace pri zmene na cancelled_girl + visit credit

---

## What was done

### 1. `lib/trust-score.ts` — new event type

Added `no_show_reversal` (+30) to `TrustScoreEvent` union and `EVENT_POINTS` map.
This exactly reverses the `-30` from `no_show`.

### 2. `lib/booking-actions.ts` — cancelled_girl block in `updateBookingStatus()`

New block at ~line 907 triggers for ALL `newStatus === 'cancelled_girl'` transitions:

**Step 1 (conditional): If oldStatus was no_show → reverse penalty**
- `no_show_count` decremented (`MAX(0, no_show_count - 1)`)
- Trust score +30 via `updateTrustScore(clientId, 'no_show_reversal')`

**Step 2 (always): Count the visit**
- `total_visits + 1` (client showed up — deserves loyalty credit)
- Trust score +10 via `updateTrustScore(clientId, 'completed_visit')`
- **NO** `total_spent` increment (booking didn't generate revenue)

**Step 3 (always): Recalculate trust + loyalty**
- `calculateTrustLevel(visits, noShows)` → may promote
- `checkLoyaltyDiscount(visits, newTrust)` → TG notification if eligible

---

## Scenarios

### A: confirmed → cancelled_girl (normal girl cancellation)
- total_visits: 5 → 6
- trust_score: 150 → 160 (+10)
- Loyalty: 6th visit? No discount (every 5th). But counter advances.

### B: no_show → cancelled_girl (admin correction)
- no_show_count: 1 → 0
- total_visits: 9 → 10
- trust_score: 170 → 170 + 30 + 10 = 210
- trust_level: may promote to 'vip' (10 visits, 0 no-shows)
- Loyalty: 10th visit → discount notification sent!

### C: in_progress → cancelled_girl
- Same as A — visit counted, no revenue

---

## Files changed

| File | Change |
|------|--------|
| `lib/trust-score.ts` | Added `no_show_reversal` event type (+30) |
| `lib/booking-actions.ts` | Expanded `cancelled_girl` block: visit credit + loyalty + conditional no-show reversal |
| `lib/queries.ts` | Fixed `isEscortToday: false` in `getActiveGirlCards()` (TS error fix) |

---

## Verification

- TypeScript compiles cleanly (`npx tsc --noEmit` — 0 errors in booking-actions, trust-score, queries)
- Existing no_show and completed flows unchanged
- Audit log entry automatically created by existing code at end of updateBookingStatus()
