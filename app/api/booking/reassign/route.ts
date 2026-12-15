import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

/**
 * POST /api/booking/reassign — move booking to a different girl (+ optionally new time/date)
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !['admin', 'manager'].includes(user.role)) {
    return NextResponse.json({ error: 'Nemate opravneni' }, { status: 403 });
  }

  const body = await request.json();
  const { bookingId, newGirlId, newDate, newStartTime } = body;

  if (!bookingId || !newGirlId) {
    return NextResponse.json({ error: 'Chybi bookingId nebo newGirlId' }, { status: 400 });
  }

  // Get current booking
  const current = await db.execute({
    sql: `SELECT id, girl_id, date, start_time, end_time, duration_minutes, status
          FROM bookings_v2 WHERE id = ?`,
    args: [bookingId],
  });
  if (current.rows.length === 0) {
    return NextResponse.json({ error: 'Rezervace nenalezena' }, { status: 404 });
  }

  const booking = current.rows[0];
  const date = newDate || String(booking.date);
  const startTime = newStartTime || String(booking.start_time);
  const duration = Number(booking.duration_minutes);

  // Calculate end time
  const [h, m] = startTime.split(':').map(Number);
  const endMin = h * 60 + m + duration;
  const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;

  // Check conflicts at new girl + time
  const conflicts = await db.execute({
    sql: `SELECT id FROM bookings_v2
          WHERE girl_id = ? AND date = ? AND id != ?
            AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
            AND start_time < ? AND end_time > ?`,
    args: [newGirlId, date, bookingId, endTime, startTime],
  });
  if (conflicts.rows.length > 0) {
    return NextResponse.json({ error: 'Casovy konflikt u nove divky' }, { status: 409 });
  }

  // Update booking
  await db.execute({
    sql: `UPDATE bookings_v2 SET girl_id = ?, date = ?, start_time = ?, end_time = ?,
                                  updated_at = CURRENT_TIMESTAMP, updated_by = ?
          WHERE id = ?`,
    args: [newGirlId, date, startTime, endTime, user.id, bookingId],
  });

  // Update GCal: remove from old calendar, push to new
  import('@/lib/gcal').then(async ({ removeBookingFromGCal, pushBookingToGCal }) => {
    await removeBookingFromGCal(bookingId).catch(() => {});

    const clientRes = await db.execute({
      sql: `SELECT bc.nickname FROM bookings_v2 b LEFT JOIN booking_clients bc ON bc.id = b.client_id WHERE b.id = ?`,
      args: [bookingId],
    });
    const nickname = clientRes.rows[0]?.nickname ? String(clientRes.rows[0].nickname) : 'Klient';

    await pushBookingToGCal({
      girlId: newGirlId,
      bookingId,
      clientNickname: nickname,
      date,
      startTime,
      endTime,
      durationMinutes: duration,
    }).catch(() => {});
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
