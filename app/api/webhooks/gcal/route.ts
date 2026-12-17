import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getValidAccessTokenByGirl, getGirlCalendarId, incrementalSync } from '@/lib/gcal';
import { getPragueNow } from '@/lib/date-utils';
import { notifyGirlNewBooking, notifyGirlBookingCancelled, notifyGirlBookingRescheduled, getGirlLang } from '@/lib/telegram';
import { findClientFuzzy, normalizeNickname } from '@/lib/gcal-client-match';

/**
 * Google Calendar Push Notification webhook.
 * Google sends POST here when a watched calendar changes.
 * Headers: X-Goog-Channel-ID, X-Goog-Resource-ID, X-Goog-Resource-State
 *
 * On receiving a notification, we do an incremental sync for the affected girl.
 */
export async function POST(request: Request) {
  const channelId = request.headers.get('x-goog-channel-id') ?? '';
  const resourceState = request.headers.get('x-goog-resource-state') ?? '';

  // Ignore sync notifications (initial setup confirmation)
  if (resourceState === 'sync') {
    return new NextResponse('OK', { status: 200 });
  }

  // Channel ID format: gcal-girl-{girlId}
  const match = channelId.match(/^gcal-girl-(\d+)$/);
  if (!match) {
    return new NextResponse('Unknown channel', { status: 200 });
  }

  const girlId = Number(match[1]);
  const now = getPragueNow();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  try {
    const accessToken = await getValidAccessTokenByGirl(girlId);
    if (!accessToken) {
      return new NextResponse('No token', { status: 200 });
    }

    // Get girl name for stripping from event summaries
    const girlRow = await db.execute({
      sql: 'SELECT name FROM girls WHERE id = ?',
      args: [girlId],
    });
    const girlName = girlRow.rows[0]?.name ? String(girlRow.rows[0].name) : '';

    // Get per-girl calendar ID and sync token
    const calendarId = await getGirlCalendarId(girlId);
    const syncState = await db.execute({
      sql: `SELECT sync_token FROM gcal_sync_state WHERE girl_id = ?`,
      args: [girlId],
    });
    const syncToken = syncState.rows[0]?.sync_token ? String(syncState.rows[0].sync_token) : null;

    const result = await incrementalSync(accessToken, syncToken, calendarId);

    // Process new/updated events
    for (const event of result.events) {
      if (event.allDay) continue;

      // Skip notes (! prefix = not a booking)
      const summary = (event.summary ?? '').trim();
      if (summary.startsWith('!')) continue;

      const existing = await db.execute({
        sql: `SELECT id FROM bookings_v2 WHERE google_event_id = ? LIMIT 1`,
        args: [event.id],
      });

      if (existing.rows.length > 0) {
        // Update existing booking time if changed
        const bookingId = Number(existing.rows[0].id);
        const startDate = event.start.substring(0, 10);
        const startTime = event.start.substring(11, 16);
        const endTime = event.end.substring(11, 16);
        const [_sh, _sm] = startTime.split(':').map(Number);
        const [_eh, _em] = endTime.split(':').map(Number);
        const updatedDuration = (_eh * 60 + _em) - (_sh * 60 + _sm);

        const updateRes = await db.execute({
          sql: `UPDATE bookings_v2 SET date = ?, start_time = ?, end_time = ?,
                                      duration_minutes = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND (date != ? OR start_time != ? OR end_time != ?)
                  AND status NOT IN ('cancelled_client', 'cancelled_girl', 'expired', 'declined')`,
          args: [startDate, startTime, endTime, updatedDuration, bookingId, startDate, startTime, endTime],
        });

        // Time actually changed → notify girl
        if (updateRes.rowsAffected > 0) {
          try {
            const chatRes = await db.execute({
              sql: "SELECT telegram_chat_id FROM users WHERE girl_id = ? AND role = 'girl' AND telegram_chat_id IS NOT NULL LIMIT 1",
              args: [girlId],
            });
            if (chatRes.rows[0]?.telegram_chat_id) {
              const lang = await getGirlLang(girlId);
              await notifyGirlBookingRescheduled(
                String(chatRes.rows[0].telegram_chat_id),
                bookingId, startDate, startTime, endTime, lang,
              );
              console.log(`[gcal-webhook] Reschedule TG notification sent for booking #${bookingId} (lang=${lang})`);
            }
          } catch (e) {
            console.error(`[gcal-webhook] Reschedule TG notification failed:`, e);
          }
        }
        continue;
      }

      // New event — create booking
      const startDate = event.start.substring(0, 10);
      if (startDate < todayStr) continue;

      const startTime = event.start.substring(11, 16);
      const endTime = event.end.substring(11, 16);
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      const durationMinutes = (eh * 60 + em) - (sh * 60 + sm);
      if (durationMinutes <= 0 || durationMinutes > 300) continue;

      const clientName = event.summary
        .replace(/^Rezervace:\s*/i, '')
        .replace(/^Booking:\s*/i, '')
        .replace(new RegExp(`^${girlName}\\s*`, 'i'), '')
        .trim() || 'Google Calendar';

      // Find or create client in booking_clients (client_id is NOT NULL)
      let clientId: number;
      const foundClientId = await findClientFuzzy(clientName);

      if (foundClientId) {
        clientId = foundClientId;
      } else {
        const clientNum = `GCAL-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
        const newClient = await db.execute({
          sql: `INSERT INTO booking_clients (client_number, nickname, nickname_normalized, source, trust_level, created_at)
                VALUES (?, ?, ?, 'gcal_import', 'new', CURRENT_TIMESTAMP)`,
          args: [clientNum, clientName, normalizeNickname(clientName)],
        });
        clientId = Number(newClient.lastInsertRowid);
      }

      // Lookup base price from pricing_plans
      let price: number | null = null;
      try {
        const priceRes = await db.execute({
          sql: `SELECT price FROM pricing_plans WHERE girl_id = ? AND duration_minutes = ? AND is_active = 1 LIMIT 1`,
          args: [girlId, durationMinutes],
        });
        if (priceRes.rows.length > 0) {
          price = Number(priceRes.rows[0].price);
        }
      } catch {}

      const insertRes = await db.execute({
        sql: `INSERT INTO bookings_v2 (
                girl_id, client_id, date, start_time, end_time, duration_minutes,
                status, booking_type, channel, source, google_event_id, google_calendar_id,
                price, notes, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'booking', 'admin', 'gcal_import', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        args: [girlId, clientId, startDate, startTime, endTime, durationMinutes, event.id, calendarId, price, `Z Google Calendar: ${clientName}`],
      });
      const newBookingId = Number(insertRes.lastInsertRowid);

      console.log(`[gcal-webhook] Created booking #${newBookingId}: girl ${girlId}, ${startDate} ${startTime}-${endTime} "${event.summary}"`);

      // Notify girl via Telegram
      try {
        const chatRes = await db.execute({
          sql: "SELECT telegram_chat_id FROM users WHERE girl_id = ? AND role = 'girl' AND telegram_chat_id IS NOT NULL LIMIT 1",
          args: [girlId],
        });
        if (chatRes.rows[0]?.telegram_chat_id) {
          const lang = await getGirlLang(girlId);
          await notifyGirlNewBooking(
            String(chatRes.rows[0].telegram_chat_id),
            newBookingId, startDate, startTime, endTime, durationMinutes, lang,
          );
          console.log(`[gcal-webhook] TG notification sent to girl ${girlId} (lang=${lang})`);
        } else {
          console.log(`[gcal-webhook] Girl ${girlId} has no telegram_chat_id`);
        }
      } catch (e) {
        console.error(`[gcal-webhook] TG notification failed for girl ${girlId}:`, e);
      }
    }

    // Process deleted events
    for (const deletedId of result.deletedIds) {
      const existing = await db.execute({
        sql: `SELECT id FROM bookings_v2 WHERE google_event_id = ? AND status IN ('pending', 'confirmed') LIMIT 1`,
        args: [deletedId],
      });

      if (existing.rows.length > 0) {
        const cancelledBookingId = Number(existing.rows[0].id);
        await db.execute({
          sql: `UPDATE bookings_v2 SET status = 'cancelled_client',
                                      cancel_reason = 'Smazano z Google Calendar',
                                      cancelled_at = CURRENT_TIMESTAMP,
                                      updated_at = CURRENT_TIMESTAMP
                WHERE id = ?`,
          args: [cancelledBookingId],
        });

        // Notify girl via Telegram
        try {
          const chatRes = await db.execute({
            sql: "SELECT telegram_chat_id FROM users WHERE girl_id = ? AND role = 'girl' AND telegram_chat_id IS NOT NULL LIMIT 1",
            args: [girlId],
          });
          if (chatRes.rows[0]?.telegram_chat_id) {
            const cancelLang = await getGirlLang(girlId);
            const { t } = await import('@/lib/telegram-i18n');
            await notifyGirlBookingCancelled(
              String(chatRes.rows[0].telegram_chat_id),
              cancelledBookingId, t(cancelLang, 'notif.gcal_deleted'), cancelLang,
            );
          }
        } catch (e) {
          console.error(`[gcal-webhook] TG cancel notification failed:`, e);
        }
      }
    }

    // Save sync token
    if (result.nextSyncToken) {
      await db.execute({
        sql: `INSERT INTO gcal_sync_state (girl_id, sync_token, last_sync_at)
              VALUES (?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(girl_id) DO UPDATE SET
                sync_token = excluded.sync_token,
                last_sync_at = CURRENT_TIMESTAMP`,
        args: [girlId, result.nextSyncToken],
      });
    }
  } catch (e) {
    console.error(`[gcal-webhook] Error syncing girl ${girlId}:`, e);
  }

  return new NextResponse('OK', { status: 200 });
}
