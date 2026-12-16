# TASK-BOOKING-FIXES-plans: Detailed Fix Plans for #14 and #15

**Created:** 2026-12-02
**Status:** Plans ready for implementation

---

## Fix Plan #14: Conflict check in handleConfirm() — add drafts + locks

**Audit reference:** TASK-BOOKING-FLOW-AUDIT.md, issue #5
**File:** `lib/telegram-ai/booking-flow.ts`
**Function:** `handleConfirm()`, line 537-550

### Current code (line 537-550)

```typescript
// Check slot is still available
const conflictCheck = await db.execute({
  sql: `SELECT id FROM bookings_v2
        WHERE girl_id = ? AND date = ?
          AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
          AND start_time < ? AND end_time > ?`,
  args: [draft.girlId, draft.date, draft.endTime, draft.startTime],
});

if (conflictCheck.rows.length > 0) {
  await sendMessage(chatId, t(lang, 'flow.slot_taken'));
  await expireDraft(sessionId);
  return;
}
```

### Problem

Only checks `bookings_v2`. If two users confirm the same slot simultaneously, both pass this check. The slot_lock INSERT (line 566) is a secondary guard but uses a try/catch that relies on a unique constraint — which may or may not exist.

### Fix: Replace single query with 3-table check

Replace lines 537-550 with:

```typescript
// Check slot is still available — check bookings, active drafts, and slot locks
const conflictCheck = await db.execute({
  sql: `SELECT 'booking' AS source, id FROM bookings_v2
        WHERE girl_id = ? AND date = ?
          AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
          AND start_time < ? AND end_time > ?
        UNION ALL
        SELECT 'draft' AS source, id FROM booking_drafts
        WHERE girl_id = ? AND date = ?
          AND session_id != ?
          AND is_converted = 0 AND expires_at > datetime('now')
          AND start_time IS NOT NULL
          AND start_time < ? AND end_time > ?
        UNION ALL
        SELECT 'lock' AS source, rowid AS id FROM slot_locks
        WHERE girl_id = ? AND date = ?
          AND expires_at > datetime('now')
          AND start_time < ? AND end_time > ?
        LIMIT 1`,
  args: [
    // bookings_v2
    draft.girlId, draft.date, draft.endTime, draft.startTime,
    // booking_drafts (exclude own draft)
    draft.girlId, draft.date, sessionId, draft.endTime, draft.startTime,
    // slot_locks
    draft.girlId, draft.date, draft.endTime, draft.startTime,
  ],
});

if (conflictCheck.rows.length > 0) {
  await sendMessage(chatId, t(lang, 'flow.slot_taken'));
  await expireDraft(sessionId);
  return;
}
```

### Key details

1. **Excludes own draft** via `session_id != ?` — the user's own in-progress draft should not block themselves.
2. **Uses UNION ALL** for a single DB round-trip instead of 3 separate queries.
3. **LIMIT 1** — we only need to know IF a conflict exists, not how many.
4. **Overlap logic** is the same interval overlap formula: `start_time < endTime AND end_time > startTime`.
5. The slot_lock INSERT at line 566 remains as a secondary guard for truly simultaneous requests.

### Risk

LOW — this is an additive check. It can only PREVENT bookings (false positives from expired drafts are impossible due to `expires_at > datetime('now')` filter). No existing behavior changes.

### Testing

- Two users book the same slot simultaneously → second one gets "slot taken" message
- User navigates back and re-confirms → their own draft doesn't block them (session_id exclusion)
- Expired drafts don't block new bookings

---

## Fix Plan #15: Performance — batch DB queries in showAvailableGirlsMenu()

**Audit reference:** TASK-BOOKING-FLOW-AUDIT.md, issue #2
**File:** `lib/telegram-ai/booking-flow.ts`
**Functions:** `showAvailableGirlsMenu()` (line 1108), `handleDayDetailCallback()` (line 1165)

### Current performance profile

For a week with 5 working girls and 7 days:

| Step | Queries per iteration | Total |
|------|----------------------|-------|
| `getCalendarGirls(date)` per day | 1 | 7 |
| `getAvailableSlots(girlId, date)` per girl per day | 4 (getCalendarGirls + bookings + drafts + locks) | 5 * 7 * 4 = 140 |
| `getGirlBookingConfig(girlId)` per girl per day | 1 (inside getAvailableSlots) | 5 * 7 = 35 |
| **TOTAL** | | **~182 queries** |

### Fix strategy: New function `getWeekAvailability()`

Create a dedicated function that fetches ALL data in bulk, then computes availability in-memory. Target: **~10 queries total** regardless of girl/day count.

### New function: `getWeekAvailability()`

Add to `lib/telegram-ai/booking-flow.ts` (or a new `lib/booking-availability.ts` if preferred):

```typescript
interface WeekDayAvailability {
  date: string;
  label: string;
  girls: Array<{
    id: number;
    name: string;
    shiftStart: string;
    shiftEnd: string;
    hasSlots: boolean;
  }>;
}

export async function getWeekAvailability(lang: Lang = 'cs'): Promise<WeekDayAvailability[]> {
  const today = getPragueToday();
  const todayDate = new Date(today + 'T12:00:00');
  const todayDow = todayDate.getDay();
  const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;

  // Build date list
  const dates: string[] = [];
  for (let i = 0; i <= daysUntilSunday; i++) {
    const d = new Date(todayDate.getTime() + i * 86400000);
    dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }

  if (dates.length === 0) return [];

  // ── Query 1: All active girls with their booking configs ──
  const girlsResult = await db.execute({
    sql: `SELECT id, name, girl_type,
                 booking_start_offset, booking_allowed_durations, booking_break_minutes
          FROM girls WHERE status = 'active'`,
    args: [],
  });

  const girlConfigs = new Map<number, {
    name: string;
    girlType: string;
    startOffset: number;
    allowedDurations: number[] | null;
    breakMinutes: number;
  }>();
  for (const r of girlsResult.rows) {
    girlConfigs.set(Number(r.id), {
      name: String(r.name),
      girlType: String(r.girl_type ?? 'apartment'),
      startOffset: r.booking_start_offset ? Number(r.booking_start_offset) : 0,
      allowedDurations: r.booking_allowed_durations
        ? JSON.parse(String(r.booking_allowed_durations))
        : null,
      breakMinutes: r.booking_break_minutes ? Number(r.booking_break_minutes) : BREAK_MINUTES,
    });
  }

  // ── Query 2: All schedules for relevant day_of_week values ──
  // Convert dates to day_of_week values (Mon=0..Sun=6 DB convention)
  const dows = [...new Set(dates.map(dt => {
    const jsDay = new Date(dt + 'T12:00:00').getDay();
    return jsDay === 0 ? 6 : jsDay - 1;
  }))];
  const dowPlaceholders = dows.map(() => '?').join(',');

  const schedulesResult = await db.execute({
    sql: `SELECT girl_id, day_of_week, start_time, end_time, effective_from
          FROM girl_schedules
          WHERE is_active = 1 AND day_of_week IN (${dowPlaceholders})
          ORDER BY girl_id, day_of_week, effective_from DESC NULLS LAST`,
    args: dows,
  });

  // Build schedule map: girlId -> dow -> { start, end }
  // Only keep the first (most recent effective_from) per girl+dow
  const scheduleMap = new Map<string, { start: string; end: string }>();
  for (const r of schedulesResult.rows) {
    const key = `${r.girl_id}:${r.day_of_week}`;
    if (!scheduleMap.has(key)) {
      scheduleMap.set(key, {
        start: String(r.start_time).substring(0, 5),
        end: String(r.end_time).substring(0, 5),
      });
    }
  }

  // ── Query 3: Schedule exceptions for all dates in range ──
  const datePlaceholders = dates.map(() => '?').join(',');
  const exceptionsResult = await db.execute({
    sql: `SELECT girl_id, date, exception_type, start_time, end_time
          FROM schedule_exceptions
          WHERE date IN (${datePlaceholders})`,
    args: dates,
  });

  const exceptionMap = new Map<string, { type: string; start?: string; end?: string }>();
  for (const r of exceptionsResult.rows) {
    const key = `${r.girl_id}:${r.date}`;
    exceptionMap.set(key, {
      type: String(r.exception_type),
      start: r.start_time ? String(r.start_time).substring(0, 5) : undefined,
      end: r.end_time ? String(r.end_time).substring(0, 5) : undefined,
    });
  }

  // ── Query 4: All bookings in date range ──
  const bookingsResult = await db.execute({
    sql: `SELECT girl_id, date, start_time, end_time
          FROM bookings_v2
          WHERE date IN (${datePlaceholders})
            AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')`,
    args: dates,
  });

  // ── Query 5: All active drafts in date range ──
  const draftsResult = await db.execute({
    sql: `SELECT girl_id, date, start_time, end_time
          FROM booking_drafts
          WHERE date IN (${datePlaceholders})
            AND is_converted = 0 AND expires_at > datetime('now')
            AND start_time IS NOT NULL`,
    args: dates,
  });

  // ── Query 6: All active slot locks in date range ──
  const locksResult = await db.execute({
    sql: `SELECT girl_id, date, start_time, end_time
          FROM slot_locks
          WHERE date IN (${datePlaceholders})
            AND expires_at > datetime('now')`,
    args: dates,
  });

  // ── Build blocked ranges map: "girlId:date" -> ranges[] ──
  const blockedMap = new Map<string, Array<{ start: number; end: number }>>();
  const addBlocked = (rows: typeof bookingsResult.rows) => {
    for (const r of rows) {
      const key = `${r.girl_id}:${r.date}`;
      const [sh, sm] = String(r.start_time).substring(0, 5).split(':').map(Number);
      const [eh, em] = String(r.end_time).substring(0, 5).split(':').map(Number);
      if (!blockedMap.has(key)) blockedMap.set(key, []);
      blockedMap.get(key)!.push({ start: sh * 60 + sm, end: eh * 60 + em });
    }
  };
  addBlocked(bookingsResult.rows);
  addBlocked(draftsResult.rows);
  addBlocked(locksResult.rows);

  // ── Compute availability per date ──
  const now = getPragueNow();
  const currentMin = now.getHours() * 60 + now.getMinutes() + 30; // +30min buffer

  const result: WeekDayAvailability[] = [];

  for (const dateStr of dates) {
    const d = new Date(dateStr + 'T12:00:00');
    const jsDay = d.getDay();
    const dow = jsDay === 0 ? 6 : jsDay - 1;
    const isToday = dateStr === today;

    const dayGirls: WeekDayAvailability['girls'] = [];

    for (const [girlId, config] of girlConfigs) {
      // Check exception
      const exKey = `${girlId}:${dateStr}`;
      const ex = exceptionMap.get(exKey);

      // Determine shift times
      const schedKey = `${girlId}:${dow}`;
      const sched = scheduleMap.get(schedKey);

      let shiftStart: string | null = sched?.start ?? null;
      let shiftEnd: string | null = sched?.end ?? null;

      if (ex?.type === 'unavailable') {
        shiftStart = null;
        shiftEnd = null;
      } else if (ex?.type === 'custom_hours') {
        shiftStart = ex.start ?? shiftStart;
        shiftEnd = ex.end ?? shiftEnd;
      }

      if (!shiftStart || !shiftEnd) continue; // Not working

      // Compute available slots (simplified — just check if ANY slot exists)
      const [startH, startM] = shiftStart.split(':').map(Number);
      const [endH, endM] = shiftEnd.split(':').map(Number);
      const shiftStartMin = startH * 60 + startM + config.startOffset;
      const shiftEndMin = endH * 60 + endM;
      const minDuration = config.allowedDurations
        ? Math.min(...config.allowedDurations)
        : 30;

      const blocked = blockedMap.get(exKey) ?? [];
      const sortedBlocked = [...blocked].sort((a, b) => a.start - b.start);

      // Generate candidates (same algorithm as getAvailableSlots)
      const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
      let hasSlot = false;

      for (let m = roundedShiftStart; m < shiftEndMin; m += 30) {
        if (isToday && m < currentMin) continue;
        if (m >= shiftEndMin) continue;

        const isBlocked = sortedBlocked.some(
          b => m < b.end + config.breakMinutes && m + minDuration > b.start
        );
        if (isBlocked) continue;

        if (m + minDuration > shiftEndMin + 30) continue;

        const nextBlock = sortedBlocked.find(b => b.start > m);
        if (nextBlock && m + minDuration + config.breakMinutes > nextBlock.start) continue;

        hasSlot = true;
        break; // We only need to know IF at least 1 slot exists
      }

      // Also check post-booking gap candidates
      if (!hasSlot) {
        for (const b of sortedBlocked) {
          const afterBlock = Math.ceil((b.end + config.breakMinutes) / 15) * 15;
          if (isToday && afterBlock < currentMin) continue;
          if (afterBlock >= shiftEndMin) continue;

          const isStillBlocked = sortedBlocked.some(
            b2 => afterBlock < b2.end + config.breakMinutes && afterBlock + minDuration > b2.start
          );
          if (isStillBlocked) continue;

          if (afterBlock + minDuration > shiftEndMin + 30) continue;

          const nextBlock = sortedBlocked.find(b2 => b2.start > afterBlock);
          if (nextBlock && afterBlock + minDuration + config.breakMinutes > nextBlock.start) continue;

          hasSlot = true;
          break;
        }
      }

      if (hasSlot) {
        dayGirls.push({
          id: girlId,
          name: config.name,
          shiftStart,
          shiftEnd,
          hasSlots: true,
        });
      }
    }

    if (dayGirls.length > 0) {
      result.push({
        date: dateStr,
        label: formatDate(dateStr, lang),
        girls: dayGirls,
      });
    }
  }

  return result;
}
```

### How to integrate

**Replace `showAvailableGirlsMenu()` body** (lines 1108-1162):

```typescript
export async function showAvailableGirlsMenu(chatId: string, lang: Lang = 'cs'): Promise<void> {
  const days = await getWeekAvailability(lang);

  if (days.length === 0) {
    await sendMessage(chatId, t(lang, 'flow.no_girls_today'));
    return;
  }

  // Build summary message — one line per day with girl names
  let text = `<b>\u2728 ${t(lang, 'flow.week_overview')}</b>\n`;
  for (const day of days) {
    const names = day.girls.map(g => g.name).join(', ');
    text += `\n\u2022 <b>${day.label}</b> \u2014 ${names}`;
  }

  // Inline keyboard: one button per day
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = days.map(d => [{
    text: `${d.label} (${d.girls.length})`,
    callback_data: `bk_day:${d.date}`,
  }]);
  keyboard.push([{ text: `\u{1F4CB} ${t(lang, 'btn.my_bookings')}`, callback_data: 'bk_my_bookings' }]);

  await sendMessage(chatId, text, {
    replyMarkup: { inline_keyboard: keyboard },
  });
}
```

### Performance comparison

| Metric | Before | After |
|--------|--------|-------|
| DB queries (5 girls, 7 days) | ~182 | **6** |
| DB queries (3 girls, 3 days) | ~52 | **6** |
| Computation | Server-side per query | In-memory loop |
| Response time (estimated) | 2-5 seconds | **<200ms** |

### What about handleDayDetailCallback and handleGirlSelectedCallback?

These two functions have the same problem but are called less frequently (only after user clicks a day/girl button). Two options:

**Option A (recommended):** Leave them as-is for now. They make ~20-30 queries per call, which is acceptable for a single user action. The critical bottleneck is `showAvailableGirlsMenu()` which runs on EVERY `/start` and text message.

**Option B (later optimization):** Create `getDayAvailability(date)` with the same batch approach but for a single date. Would reduce to ~6 queries. Lower priority.

### Risk assessment

**MEDIUM** — This is a larger refactor. The slot availability logic is duplicated (once in `getAvailableSlots`, once in `getWeekAvailability`). To mitigate:

1. The existing `getAvailableSlots()` is NOT changed — it's still used for the actual booking flow (duration selection, slot offering). Only the week overview uses the new batch function.
2. The availability check in `getWeekAvailability()` is a simplified "has ANY slot?" boolean — it uses the same algorithm but exits early on first match. It doesn't need to return the full slot list.
3. If the batch function and per-girl function ever diverge, the worst case is: week menu shows a girl as available, but when user clicks through, the per-girl check says no slots → user sees "no slots" message. This is a minor UX annoyance, not a data integrity issue.

### Testing checklist

- [ ] Week menu shows same girls as before (compare output for identical DB state)
- [ ] Girls with schedule exceptions (unavailable / custom_hours) correctly shown/hidden
- [ ] Past time filtering works (today's past slots excluded)
- [ ] Fully booked girls don't appear in the list
- [ ] Per-girl booking config (startOffset, breakMinutes, allowedDurations) respected
- [ ] Response time < 500ms (measure with `console.time`)
- [ ] Clicking through to actual booking still uses `getAvailableSlots()` (unchanged)

---

## Implementation order

1. **#14 (conflict check)** — 5 minutes, single query replacement, low risk
2. **#15 (performance)** — 30-60 minutes, new function + integration, medium risk
