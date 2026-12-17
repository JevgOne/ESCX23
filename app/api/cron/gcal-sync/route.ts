import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getValidAccessTokenByGirl, getGirlCalendarId, incrementalSync, watchCalendar } from '@/lib/gcal';
import { getPragueNow } from '@/lib/date-utils';
import { notifyGirlNewBooking, notifyGirlBookingCancelled, notifyGirlBookingRescheduled, getGirlLang } from '@/lib/telegram';
import { findClientFuzzy, normalizeNickname } from '@/lib/gcal-client-match';

/**
 * Cron: every 15 minutes.
 * Syncs Google Calendar → our system for all girls with connected GCal.
 *
 * Uses incremental sync (syncToken) to only fetch changed events.
 * New events in GCal that don't match an existing booking → create booking.
 * Deleted events in GCal that have a matching booking → cancel booking.
 */
export async function GET(request: Request) {
  const auth = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const now = getPragueNow();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let synced = 0;
  let eventsCreated = 0;
  let eventsCancelled = 0;
  let errors = 0;
  const errorDetails: string[] = [];

  try {
    // One-time cleanup: strip girl names from GCAL- client nicknames
    await db.execute(`
      UPDATE booking_clients
      SET nickname = TRIM(SUBSTR(booking_clients.nickname, LENGTH(
        (SELECT g.name FROM girls g JOIN bookings_v2 b ON b.girl_id = g.id WHERE b.client_id = booking_clients.id LIMIT 1)
      ) + 1)),
      updated_at = CURRENT_TIMESTAMP
      WHERE booking_clients.client_number LIKE 'GCAL-%'
      AND EXISTS (
        SELECT 1 FROM bookings_v2 b JOIN girls g ON g.id = b.girl_id
        WHERE b.client_id = booking_clients.id
        AND booking_clients.nickname LIKE g.name || ' %'
      )
    `).catch(() => {});

    // Get all girls with Google Calendar connected (per-girl tokens + shared account)
    const girls = await db.execute({
      sql: `SELECT gct.girl_id, g.name AS girl_name, gss.sync_token, gct.calendar_id AS cal_id
            FROM google_calendar_tokens gct
            JOIN girls g ON g.id = gct.girl_id AND g.status = 'active'
            LEFT JOIN gcal_sync_state gss ON gss.girl_id = gct.girl_id
            UNION ALL
            SELECT g.id AS girl_id, g.name AS girl_name, gss.sync_token, g.gcal_calendar_id AS cal_id
            FROM girls g
            LEFT JOIN gcal_sync_state gss ON gss.girl_id = g.id
            WHERE g.gcal_calendar_id IS NOT NULL AND g.status = 'active'
              AND g.id NOT IN (SELECT girl_id FROM google_calendar_tokens)`,
      args: [],
    });

    console.log(`[gcal-sync] Found ${girls.rows.length} girls with GCal connected`);

    for (const row of girls.rows) {
      const girlId = Number(row.girl_id);
      const girlName = String(row.girl_name);
      const syncToken = row.sync_token ? String(row.sync_token) : null;

      try {
        const accessToken = await getValidAccessTokenByGirl(girlId);
        if (!accessToken) continue;

        const calendarId = await getGirlCalendarId(girlId);
        const result = await incrementalSync(accessToken, syncToken, calendarId);

        // Process new/updated events
        for (const event of result.events) {
          if (event.allDay) continue; // Skip all-day events

          // Skip non-booking events: prefix ! means "just a note, not a booking"
          const summary = (event.summary ?? '').trim();
          if (summary.startsWith('!')) continue;

          // Check if this event already exists as a booking
          const existing = await db.execute({
            sql: `SELECT id FROM bookings_v2 WHERE google_event_id = ? LIMIT 1`,
            args: [event.id],
          });

          if (existing.rows.length > 0) {
            // Event already linked — update if needed (time change)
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
                }
              } catch (e) {
                console.error(`[gcal-sync] Reschedule TG notification failed:`, e);
              }
            }
            continue;
          }

          // New event from Google Calendar — create booking
          const startDate = event.start.substring(0, 10);
          if (startDate < todayStr) continue; // Skip past events

          const startTime = event.start.substring(11, 16);
          const endTime = event.end.substring(11, 16);
          const [sh, sm] = startTime.split(':').map(Number);
          const [eh, em] = endTime.split(':').map(Number);
          const durationMinutes = (eh * 60 + em) - (sh * 60 + sm);
          if (durationMinutes <= 0 || durationMinutes > 300) continue; // Skip invalid

          // Extract client name from event summary
          // Strip common prefixes and the girl's own name (events often named "Kristýna Klient123")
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
            // Create new client for this GCal event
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

          // Create booking from GCal event
          const insertRes = await db.execute({
            sql: `INSERT INTO bookings_v2 (
                    girl_id, client_id, date, start_time, end_time, duration_minutes,
                    status, booking_type, channel, source, google_event_id, google_calendar_id,
                    price, notes, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'booking', 'admin', 'gcal_import', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            args: [
              girlId, clientId, startDate, startTime, endTime, durationMinutes,
              event.id, calendarId, price,
              `Z Google Calendar: ${clientName}`,
            ],
          });
          const newBookingId = Number(insertRes.lastInsertRowid);

          eventsCreated++;
          console.log(`[gcal-sync] Created booking #${newBookingId} from GCal: ${girlName}, ${startDate} ${startTime}-${endTime} "${event.summary}"`);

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
            }
          } catch (e) {
            console.error(`[gcal-sync] TG new booking notification failed:`, e);
          }
        }

        // Process deleted events
        for (const deletedId of result.deletedIds) {
          const existing = await db.execute({
            sql: `SELECT id, status FROM bookings_v2 WHERE google_event_id = ? AND status IN ('pending', 'confirmed') LIMIT 1`,
            args: [deletedId],
          });

          if (existing.rows.length > 0) {
            const bookingId = Number(existing.rows[0].id);
            await db.execute({
              sql: `UPDATE bookings_v2 SET status = 'cancelled_client',
                                          cancel_reason = 'Smazano z Google Calendar',
                                          cancelled_at = CURRENT_TIMESTAMP,
                                          updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?`,
              args: [bookingId],
            });
            eventsCancelled++;
            console.log(`[gcal-sync] Cancelled booking #${bookingId} (GCal event deleted)`);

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
                  bookingId, t(cancelLang, 'notif.gcal_deleted'), cancelLang,
                );
              }
            } catch (e) {
              console.error(`[gcal-sync] TG cancel notification failed:`, e);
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

        synced++;
        console.log(`[gcal-sync] Synced ${girlName}: ${result.events.length} events processed`);
      } catch (e) {
        console.error(`[gcal-sync] Error syncing girl ${girlName} (${girlId}):`, e);
        errorDetails.push(`${girlName}: ${String(e)}`);
        errors++;
      }
    }
    // Renew expiring watches (Google watch max ~7 days)
    const expiringWatches = await db.execute({
      sql: `SELECT gss.girl_id FROM gcal_sync_state gss
            WHERE gss.girl_id IN (
              SELECT girl_id FROM google_calendar_tokens
              UNION
              SELECT id FROM girls WHERE gcal_calendar_id IS NOT NULL AND status = 'active'
            )
            AND (gss.watch_expires_at IS NULL
               OR gss.watch_expires_at < datetime('now', '+1 day'))`,
      args: [],
    });

    for (const row of expiringWatches.rows) {
      const gId = Number(row.girl_id);
      const token = await getValidAccessTokenByGirl(gId);
      if (token) {
        const watchCalId = await getGirlCalendarId(gId);
        await watchCalendar(token, gId, watchCalId).catch(() => {});
      }
    }

    // Backfill prices for existing bookings that have no price set
    await db.execute(`
      UPDATE bookings_v2
      SET price = (
        SELECT pp.price FROM pricing_plans pp
        WHERE pp.girl_id = bookings_v2.girl_id
        AND pp.duration_minutes = bookings_v2.duration_minutes
        AND pp.is_active = 1
        LIMIT 1
      ),
      updated_at = CURRENT_TIMESTAMP
      WHERE price IS NULL AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined')
    `).catch(() => {});
  } catch (e) {
    console.error('[gcal-sync] Fatal error:', e);
    return NextResponse.json({ success: false, error: String(e) }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    synced,
    eventsCreated,
    eventsCancelled,
    errors,
    errorDetails,
  });
}
