import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { pushBookingToGCal, getSharedAccessToken } from '@/lib/gcal';

/**
 * GET /api/gcal/backfill — debug: show what would be synced + token status.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const today = new Date().toISOString().substring(0, 10);
  const [bookings, sharedToken, girlCalendars] = await Promise.all([
    db.execute({
      sql: `SELECT b.id, b.girl_id, b.date, b.start_time, b.end_time, b.status, b.google_event_id,
                   g.name AS girl_name
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            WHERE b.date >= ? AND b.status IN ('pending', 'confirmed') AND b.booking_type != 'break'
            ORDER BY b.date, b.start_time`,
      args: [today],
    }),
    getSharedAccessToken(),
    db.execute(`SELECT id, name, gcal_calendar_id FROM girls WHERE gcal_calendar_id IS NOT NULL`),
  ]);

  const needsSync = bookings.rows.filter(r => !r.google_event_id);
  const alreadySynced = bookings.rows.filter(r => r.google_event_id);

  return NextResponse.json({
    today,
    sharedToken: sharedToken ? { hasToken: true, tokenLength: sharedToken.token.length } : null,
    girlCalendars: girlCalendars.rows.map(r => ({ id: r.id, name: r.name, calendarId: r.gcal_calendar_id })),
    totalFutureBookings: bookings.rows.length,
    alreadySynced: alreadySynced.length,
    needsSync: needsSync.length,
    needsSyncDetails: needsSync.map(r => ({
      id: r.id, girlId: r.girl_id, girlName: r.girl_name, date: r.date,
      time: `${r.start_time}-${r.end_time}`, status: r.status,
    })),
  });
}

/**
 * POST /api/gcal/backfill — push all future bookings (without google_event_id) to GCal.
 * Admin only. Called once after (re)connecting Google Calendar.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Get all future bookings that aren't yet in GCal
  const today = new Date().toISOString().substring(0, 10);
  const bookings = await db.execute({
    sql: `SELECT b.id, b.girl_id, b.date, b.start_time, b.end_time, b.duration_minutes,
                 b.notes, g.name AS girl_name,
                 COALESCE(c.nickname, 'Klient') AS client_nickname,
                 l.name AS location_name
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          LEFT JOIN booking_clients c ON c.id = b.client_id
          LEFT JOIN locations l ON l.id = b.location_id
          WHERE b.date >= ?
            AND b.status IN ('pending', 'confirmed')
            AND b.google_event_id IS NULL
            AND b.booking_type != 'break'
          ORDER BY b.date, b.start_time`,
    args: [today],
  });

  let pushed = 0;
  let failed = 0;

  for (const row of bookings.rows) {
    try {
      const eventId = await pushBookingToGCal({
        girlId: Number(row.girl_id),
        bookingId: Number(row.id),
        clientNickname: String(row.client_nickname),
        date: String(row.date),
        startTime: String(row.start_time),
        endTime: String(row.end_time),
        durationMinutes: Number(row.duration_minutes),
        locationName: row.location_name ? String(row.location_name) : undefined,
      });

      if (eventId) {
        pushed++;
      } else {
        failed++;
      }
    } catch (e) {
      console.error(`[gcal-backfill] Failed booking #${row.id}:`, e);
      failed++;
    }
  }

  return NextResponse.json({
    success: true,
    total: bookings.rows.length,
    pushed,
    failed,
  });
}
