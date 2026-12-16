import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireBooking } from '@/lib/auth';
import { getPragueToday } from '@/lib/date-utils';

export const maxDuration = 60;

/**
 * Backfill past bookings as completed.
 * Finds all past bookings with status 'confirmed' and marks them completed
 * with girl_confirmed_arrival = 1. Updates client visit stats + trust.
 *
 * Optional body: { girlId?: number } to limit to specific girl
 */
export async function POST(request: NextRequest) {
  await requireBooking();

  let girlId: number | null = null;
  let date: string | null = null;
  try {
    const body = await request.json();
    girlId = body.girlId ?? null;
    date = body.date ?? null;
  } catch { /* no body */ }

  if (!girlId) {
    return NextResponse.json({ error: 'girlId je povinny parametr' }, { status: 400 });
  }

  const today = getPragueToday();
  const targetDate = date ?? today;

  // Find confirmed bookings for this girl on target date (not breaks)
  const args: (string | number)[] = [targetDate, girlId];

  const pastBookings = await db.execute({
    sql: `
      SELECT b.id, b.client_id, b.price, b.girl_id, b.date, b.start_time, b.end_time
      FROM bookings_v2 b
      WHERE b.date = ? AND b.girl_id = ?
        AND b.status IN ('confirmed', 'in_progress')
        AND COALESCE(b.booking_type, 'booking') != 'break'
        AND b.client_id > 0
      ORDER BY b.start_time
    `,
    args,
  });

  if (pastBookings.rows.length === 0) {
    return NextResponse.json({ success: true, completed: 0, message: 'Zadne stare rezervace k potvrzeni' });
  }

  let completed = 0;
  const errors: string[] = [];

  for (const row of pastBookings.rows) {
    const bookingId = Number(row.id);
    const clientId = Number(row.client_id);

    try {
      // Mark as completed
      await db.execute({
        sql: `UPDATE bookings_v2 SET
                status = 'completed',
                girl_confirmed_arrival = 1,
                girl_confirmed_arrival_at = CURRENT_TIMESTAMP,
                completed_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
              WHERE id = ? AND status = 'confirmed'`,
        args: [bookingId],
      });

      // Increment client visits
      await db.execute({
        sql: 'UPDATE booking_clients SET total_visits = total_visits + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        args: [clientId],
      });

      // Add price to total_spent
      if (row.price && Number(row.price) > 0) {
        await db.execute({
          sql: 'UPDATE booking_clients SET total_spent = total_spent + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          args: [Number(row.price), clientId],
        });
      }

      // Trust score +10
      try {
        const { updateTrustScore } = await import('@/lib/trust-score');
        await updateTrustScore(clientId, 'completed_visit', undefined, bookingId);
      } catch { /* skip */ }

      completed++;
    } catch (e) {
      errors.push(`Booking ${bookingId}: ${e instanceof Error ? e.message : 'error'}`);
    }
  }

  // Recalculate trust levels for all affected clients
  const clientIds = [...new Set(pastBookings.rows.map(r => Number(r.client_id)))];
  for (const cid of clientIds) {
    try {
      const { calculateTrustLevel } = await import('@/lib/booking-loyalty');
      const clientRes = await db.execute({
        sql: 'SELECT total_visits, no_show_count FROM booking_clients WHERE id = ?',
        args: [cid],
      });
      if (clientRes.rows.length > 0) {
        const visits = Number(clientRes.rows[0].total_visits);
        const noShows = Number(clientRes.rows[0].no_show_count);
        const newTrust = calculateTrustLevel(visits, noShows);
        await db.execute({
          sql: 'UPDATE booking_clients SET trust_level = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          args: [newTrust, cid],
        });
      }
    } catch { /* skip */ }
  }

  return NextResponse.json({
    success: true,
    found: pastBookings.rows.length,
    completed,
    errors: errors.length > 0 ? errors : undefined,
  });
}
