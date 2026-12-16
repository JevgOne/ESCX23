# TASK-TGBOT-SLOT-BUG: "Další" říká "nemá čas" i když holka má volno

**Created:** 2026-12-02
**Updated:** 2026-12-02 (second audit — post-fix verification)
**Status:** Primary bug FIXED in 8c20ff5, secondary issues remain

---

## Background

Previous analysis (TASK-BOT-SLOT-BUG-analysis.md) identified that `computeFreeSlots` generated only ONE candidate (shift start) when there were no bookings. This was fixed in commit `8c20ff5` (Dec 4, 2026) by replacing the single `candidates.add(roundedShiftStart)` with a 30-min grid loop. The fix IS deployed to production (HEAD = b1b4892, remote/origin in sync).

---

## Current Code Analysis (post-fix)

### Core flow: `bk_slot_no` handler (lines 1648-1665)

```
User clicks "Další" on offered time X
  → bk_slot_no:{sessionId}:{HH}:{MM}
  → Re-fetch fresh slots: getAvailableSlots(girlId, date, durationMinutes)
  → findIndex(s => s > rejectedTime) → nextIndex
  → offerSlot(slots, nextIndex >= 0 ? nextIndex : slots.length)
  → If index >= slots.length → "nemá čas" message + expireDraft
```

### `computeFreeSlots` algorithm (lines 2180-2229)

1. **Candidate generation** (30-min grid + afterBlock): ✅ Fixed
2. **currentMin filter** (line 2214): `m < currentMin` → skip past slots for TODAY
3. **shiftEnd filter** (line 2215): `m >= shiftEndMin` → skip
4. **isBlocked check** (line 2217): `m < b.end + break && m + dur > b.start` → overlap
5. **overrun check** (line 2220): `m + dur > shiftEnd + 30` → max 30min past shift
6. **nextBlock check** (line 2223): `m + dur + break > nextBlock.start` → break after new booking

---

## Remaining Issues Found

### ISSUE #1 — Double break effect (MEDIUM severity)

**Location:** Lines 2217 + 2223

The `isBlocked` check ensures the new slot starts AFTER the previous booking's break:
```
m >= b.end + breakMinutes  (implicit from: m < b.end + break → skip)
```

The `nextBlock` check ensures the new slot's program + break ends before the next booking:
```
m + minDuration + breakMinutes <= nextBlock.start
```

**Combined effect:** Between two bookings, the gap needed is:
```
breakMinutes (after prev) + minDuration + breakMinutes (after new) = minDuration + 2×break
```

For 60-min program + 15-min break: **90 minutes** gap needed (not 75 min).

**Is this a bug?** It depends on business intent:
- If break is "rest period AFTER each booking" → double break is CORRECT (each booking gets its own rest)
- If break is "gap between any two bookings" → only ONE break needed → `nextBlock` check is too strict

**Recommendation:** Clarify with business owner. If single break intended:
```typescript
// Line 2223: remove break from nextBlock check
if (nextBlock && m + minDuration > nextBlock.start) continue;
```

### ISSUE #2 — No step validation in bk_slot_no (LOW severity)

**Location:** Lines 1648-1665

The `bk_slot_no` handler does NOT check `draft.step === 'select_time'`. If a user clicks an old "Další" button after progressing to `confirm` step:
1. Their draft now has `start_time` set (from bk_slot_yes)
2. `getAvailableSlots` includes the user's OWN draft in `draftsResult` (line 2158: `start_time IS NOT NULL`)
3. The user's confirmed time is counted as blocked → fewer slots

**Fix:**
```typescript
// After line 1654, add:
if (draft.step !== 'select_time') return true;
```

### ISSUE #3 — Time progression for TODAY bookings (LOW severity)

**Location:** Line 2195

```typescript
const currentMin = date === today ? now.getHours() * 60 + now.getMinutes() + 30 : 0;
```

Each call to `getAvailableSlots` recalculates `currentMin`. For TODAY bookings, as time passes between the initial offer and clicking "Další," the available slots shrink. In edge cases (near end of shift), ALL remaining slots could fall below `currentMin`.

**Example:** Girl works 16:00-19:00, duration=60. At 17:05, currentMin=17:35. Available slots: 17:30 (from grid) — wait, 17:30 < 17:35 → filtered! Next: 18:00. Only 1 slot. User clicks "Další" at 17:10, currentMin=17:40. 18:00 still > 17:40 → still offered. But eventually, the last slot passes too.

This is technically correct behavior (can't book in the past), but the UX is confusing. The user sees "she has time until 19:00" but can't book because only 1 slot remains.

**Recommendation:** No code fix needed — this is inherent to real-time slot checking. Consider showing "poslední volný čas" message instead of "nemá čas" when only 1 slot remains.

### ISSUE #4 — 30-min grid granularity (VERY LOW severity)

**Location:** Line 2204

The 30-min grid may skip valid 15-min-aligned slots (e.g., 10:15, 10:45) that aren't afterBlock candidates. These are only missed when they fall between grid points AND the adjacent grid point is blocked.

**Example:** Grid has 10:00 and 10:30. If 10:00 is in the past (currentMin > 600) and 10:30 is blocked, 10:15 would be valid but never offered.

**Recommendation:** Consider using 15-min grid for denser coverage, or accept as UX tradeoff (simpler booking times).

---

## Root Cause Assessment for Reported Bug

**Q: Why does "Další" say "nemá čas" when the girl has free time?**

**A: The PRIMARY cause was fixed in 8c20ff5** (single-candidate bug). If the user is STILL experiencing this post-deploy, the most likely remaining causes are:

1. **Issue #1 (double break)** — if the girl has bookings with 60-80 min gaps, 60-min programs don't fit due to 2×break requirement. The user sees "she works 10:00-18:00" but many slots are filtered by the break constraint.

2. **Issue #3 (time progression)** — if booking for TODAY near end of shift, slots rapidly expire.

3. **Cache/stale deployment** — verify the Vercel deployment is current by checking the deployment timestamp.

---

## Verification Steps

```bash
# 1. Check deployed code has the fix
git log --oneline | head -5
# Should show 8c20ff5 or later

# 2. Test with specific girl
# Query her shift and bookings, then manually trace computeFreeSlots
```

---

## Fix Plan

| Priority | Issue | Fix | Risk |
|----------|-------|-----|------|
| P1 | Double break (#1) | Clarify business intent, potentially remove break from nextBlock | LOW — reduces restrictiveness |
| P2 | Missing step check (#2) | Add `draft.step !== 'select_time'` guard | VERY LOW — prevents edge case |
| P3 | Time progression (#3) | UX improvement — "last slot" message | LOW |
| P4 | Grid granularity (#4) | Optional 15-min grid | LOW |

---

## BREAK_MINUTES Verification

**Default:** `const BREAK_MINUTES = 15;` (line 29) ✅ Correct
**Emily override:** `booking_break_minutes` column, default null → falls back to 15 ✅
