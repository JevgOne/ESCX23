'use server';

import { db } from '@/lib/db';
import { pragueDateISO, toStorageTime } from '@/lib/utils';
import { revalidatePath } from 'next/cache';
import { requireGirl } from '@/lib/auth';

const PRESETS: Record<string, { from: string; to: string }> = {
  morning:    { from: '10:00', to: '16:00' },
  afternoon:  { from: '16:30', to: '22:30' },
  fullday:    { from: '10:00', to: '22:00' },
  allevening: { from: '16:30', to: '31:00' },
  night:      { from: '23:00', to: '31:00' },
};

const SHIFT_TIMES: Record<string, { start: string; end: string }> = {
  morning:   { start: '10:00', end: '16:00' },
  afternoon: { start: '16:30', end: '22:30' },
  fullday:   { start: '10:00', end: '22:00' },
};

const SENIORITY_WINDOW_HOURS = 22;

function getMonday(date: Date): string {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

export async function getSeniorityStatus(girlId: number, nextMonday: string) {
  const nowPrague = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));

  const girlsRes = await db.execute(
    `SELECT id, created_at FROM girls WHERE status = 'active' ORDER BY created_at ASC`
  );
  const activeGirls = girlsRes.rows.map(r => Number(r.id));
  const totalGirls = activeGirls.length;

  if (totalGirls === 0) {
    return { rank: 0, totalGirls: 0, isOpen: true, opensAt: null, windowMinutes: 0 };
  }

  const rank = activeGirls.indexOf(girlId) + 1;
  if (rank === 0) {
    return { rank: 0, totalGirls, isOpen: true, opensAt: null, windowMinutes: 0 };
  }

  const totalMinutes = SENIORITY_WINDOW_HOURS * 60;
  const windowMinutes = Math.floor(totalMinutes / totalGirls);

  const sundayDate = new Date(nextMonday);
  sundayDate.setDate(sundayDate.getDate() - 1);
  const sundayStr = sundayDate.toISOString().slice(0, 10);

  const selectionStartPrague = new Date(`${sundayStr}T00:00:00`);

  const windowStartMs = selectionStartPrague.getTime() + (rank - 1) * windowMinutes * 60 * 1000;
  const windowStart = new Date(windowStartMs);

  let effectiveWindowStart = windowStart;

  if (rank > 1) {
    for (let r = rank - 1; r >= 1; r--) {
      const seniorGirlId = activeGirls[r - 1];
      const submitted = await db.execute({
        sql: `SELECT MAX(created_at) AS last_submit FROM shift_requests
              WHERE girl_id = ? AND week_start = ?`,
        args: [seniorGirlId, nextMonday],
      });
      const lastSubmit = submitted.rows[0]?.last_submit;
      if (lastSubmit) {
        const submitTime = new Date(String(lastSubmit));
        const scheduledWindowEnd = new Date(selectionStartPrague.getTime() + r * windowMinutes * 60 * 1000);
        if (submitTime < scheduledWindowEnd) {
          const earlyStart = submitTime;
          if (earlyStart < effectiveWindowStart) {
            effectiveWindowStart = earlyStart;
          }
        }
        break;
      }
      const seniorWindowEnd = new Date(selectionStartPrague.getTime() + r * windowMinutes * 60 * 1000);
      if (nowPrague >= seniorWindowEnd) {
        if (seniorWindowEnd < effectiveWindowStart) {
          effectiveWindowStart = seniorWindowEnd;
        }
        break;
      }
    }
  }

  const isOpen = nowPrague >= effectiveWindowStart;

  return {
    rank,
    totalGirls,
    isOpen,
    opensAt: isOpen ? null : effectiveWindowStart.toISOString(),
    windowMinutes,
  };
}

export async function getShiftCapacity(weekStart: string, locationId: number | null) {
  let maxPerShift = 3;
  if (locationId) {
    const locRes = await db.execute({
      sql: 'SELECT max_girls_per_shift FROM locations WHERE id = ? LIMIT 1',
      args: [locationId],
    });
    if (locRes.rows[0]?.max_girls_per_shift != null) {
      maxPerShift = Number(locRes.rows[0].max_girls_per_shift);
    }
  }

  const reqRes = await db.execute({
    sql: `SELECT day_of_week, shift_type, COUNT(*) AS cnt
          FROM shift_requests
          WHERE week_start = ?
            AND (location_id = ? OR (? IS NULL AND location_id IS NULL))
            AND status IN ('pending', 'approved', 'activated')
          GROUP BY day_of_week, shift_type`,
    args: [weekStart, locationId, locationId],
  });

  const capacity: Record<number, { morning: { taken: number; max: number }; afternoon: { taken: number; max: number } }> = {};
  for (let d = 0; d < 7; d++) {
    capacity[d] = {
      morning: { taken: 0, max: maxPerShift },
      afternoon: { taken: 0, max: maxPerShift },
    };
  }

  for (const r of reqRes.rows) {
    const day = Number(r.day_of_week);
    const type = String(r.shift_type);
    const cnt = Number(r.cnt);
    if (type === 'morning' || type === 'fullday') {
      capacity[day].morning.taken += cnt;
    }
    if (type === 'afternoon' || type === 'fullday') {
      capacity[day].afternoon.taken += cnt;
    }
  }

  return capacity;
}

function hasCapacity(
  capacity: Record<number, { morning: { taken: number; max: number }; afternoon: { taken: number; max: number } }>,
  dayOfWeek: number,
  shiftType: string,
): boolean {
  const day = capacity[dayOfWeek];
  if (!day) return true;
  if (shiftType === 'morning') return day.morning.taken < day.morning.max;
  if (shiftType === 'afternoon') return day.afternoon.taken < day.afternoon.max;
  if (shiftType === 'fullday') return day.morning.taken < day.morning.max && day.afternoon.taken < day.afternoon.max;
  return true;
}

export async function submitShiftRequest(formData: FormData) {
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const shiftType = formData.get('shift_type') as string;
  const dayOfWeek = Number(formData.get('day_of_week'));
  const weekStart = formData.get('week_start') as string;
  const locationId = formData.get('location_id') ? Number(formData.get('location_id')) : null;

  if (!shiftType || (!SHIFT_TIMES[shiftType] && shiftType !== 'custom')) return;
  if (dayOfWeek < 0 || dayOfWeek > 6) return;
  if (!weekStart) return;

  let startTime: string;
  let endTime: string;
  if (shiftType === 'custom') {
    startTime = formData.get('start_time') as string;
    endTime = formData.get('end_time') as string;
    if (!startTime || !endTime) return;
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return;
    if (startTime >= endTime) return;
  } else {
    const times = SHIFT_TIMES[shiftType];
    startTime = times.start;
    endTime = times.end;
  }

  const today = pragueDateISO();
  const shiftDate = new Date(weekStart);
  shiftDate.setDate(shiftDate.getDate() + dayOfWeek);
  const shiftDateStr = shiftDate.toISOString().slice(0, 10);
  if (shiftDateStr <= today) return;

  const nowPrague = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  const thisMonday = getMonday(nowPrague);
  const nextMonday = new Date(thisMonday);
  nextMonday.setDate(nextMonday.getDate() + 7);
  const nextMondayStr = nextMonday.toISOString().slice(0, 10);

  if (weekStart !== thisMonday && weekStart !== nextMondayStr) return;

  if (weekStart === nextMondayStr) {
    const seniority = await getSeniorityStatus(girlId, nextMondayStr);
    if (!seniority.isOpen) return;
  }

  const girlTypeRes = await db.execute({
    sql: 'SELECT girl_type FROM girls WHERE id = ? LIMIT 1',
    args: [girlId],
  });
  const girlType = String(girlTypeRes.rows[0]?.girl_type ?? 'apartment');

  if (girlType !== 'escort_only') {
    const capacity = await getShiftCapacity(weekStart, locationId);
    if (!hasCapacity(capacity, dayOfWeek, shiftType)) return;
  }

  const rankRes = await db.execute(
    `SELECT id FROM girls WHERE status = 'active' ORDER BY created_at ASC`
  );
  const activeIds = rankRes.rows.map(r => Number(r.id));
  const rank = activeIds.indexOf(girlId) + 1;

  const effectiveLocationId = girlType === 'escort_only' ? null : locationId;

  await db.execute({
    sql: `INSERT OR REPLACE INTO shift_requests (girl_id, week_start, day_of_week, shift_type, start_time, end_time, location_id, status, seniority_rank)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    args: [girlId, weekStart, dayOfWeek, shiftType, startTime, endTime, effectiveLocationId, rank || null],
  });

  revalidatePath('/studio/smeny');
  revalidatePath('/cs/admin/schedules');
}

export async function cancelShiftRequest(formData: FormData) {
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const requestId = Number(formData.get('request_id'));
  if (!requestId) return;

  await db.execute({
    sql: `DELETE FROM shift_requests WHERE id = ? AND girl_id = ? AND status = 'pending'`,
    args: [requestId, girlId],
  });

  revalidatePath('/studio/smeny');
  revalidatePath('/cs/admin/schedules');
}

export async function studioSaveWeeklySchedule(formData: FormData) {
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const bulk = formData.get('bulk') as string | null;

  for (let day = 0; day < 7; day++) {
    let active = formData.get(`day_${day}_active`) === 'on';
    let preset = (formData.get(`day_${day}_preset`) as string) ?? 'fullday';
    let customFrom = (formData.get(`day_${day}_from`) as string) ?? '10:00';
    let customTo   = (formData.get(`day_${day}_to`)   as string) ?? '22:00';

    if (bulk === 'weekdays_same' && day <= 4) {
      active = true;
      preset = 'fullday';
    }
    if (bulk === 'weekend_off' && day >= 5) {
      active = false;
    }
    if (bulk === 'reset') {
      active = false;
    }

    await db.execute({
      sql: `DELETE FROM girl_schedules WHERE girl_id = ? AND day_of_week = ?`,
      args: [girlId, day],
    });

    if (active) {
      const times = preset === 'custom'
        ? toStorageTime(customFrom, customTo)
        : (PRESETS[preset] ?? PRESETS.fullday);

      await db.execute({
        sql: `INSERT INTO girl_schedules (girl_id, day_of_week, start_time, end_time, is_active)
              VALUES (?, ?, ?, ?, 1)`,
        args: [girlId, day, times.from, times.to],
      });
    }
  }

  revalidatePath('/studio/smeny');
}

export async function studioSetTodayOff(formData: FormData) {
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const today = pragueDateISO();

  await db.execute({
    sql: `DELETE FROM schedule_exceptions WHERE girl_id = ? AND date = ?`,
    args: [girlId, today],
  });

  await db.execute({
    sql: `INSERT INTO schedule_exceptions (girl_id, date, exception_type) VALUES (?, ?, 'unavailable')`,
    args: [girlId, today],
  });

  revalidatePath('/studio/smeny');
}

export async function studioApplyMonthBulk(formData: FormData) {
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const action = formData.get('month_action') as string;
  const month  = formData.get('month') as string;
  if (!action || !month) return;

  const [year, mon] = month.split('-').map(Number);

  if (action === 'clear_month') {
    const startDate = `${month}-01`;
    const lastDay = new Date(year, mon, 0).getDate();
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    await db.execute({
      sql: `DELETE FROM schedule_exceptions WHERE girl_id = ? AND date >= ? AND date <= ?`,
      args: [girlId, startDate, endDate],
    });
  }

  if (action === 'next_week_off') {
    const today = new Date();
    for (let i = 1; i <= 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const dateStr = d.toISOString().slice(0, 10);

      await db.execute({
        sql: `DELETE FROM schedule_exceptions WHERE girl_id = ? AND date = ?`,
        args: [girlId, dateStr],
      });
      await db.execute({
        sql: `INSERT INTO schedule_exceptions (girl_id, date, exception_type) VALUES (?, ?, 'unavailable')`,
        args: [girlId, dateStr],
      });
    }
  }

  revalidatePath('/studio/smeny');
}
