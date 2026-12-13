import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendMessage } from '@/lib/telegram';
import { safeEncrypt } from '@/lib/crypto';
import { type Lang, t } from '@/lib/telegram-i18n';
import { createBookingNotification } from '@/lib/booking-notifications';
import { getPragueNow } from '@/lib/date-utils';

/**
 * Cron: every 15 minutes.
 *
 * New client two-step confirmation flow (needs_confirmation=1, confirmation_step):
 *   Step 1a: 2h before start (step=0) → send reminder, set step=1
 *   Step 1b: 5 min after 2h reminder (step=1, sent_at+5m) → cancel if no confirm
 *   Step 1c: 1h before start (step=2 = first confirm OK) → send 2nd reminder, set step=3
 *   Step 1d: 5 min after 1h reminder (step=3, sent_at+5m) → cancel if no confirm
 *   Client confirms at step=1 → step=2; at step=3 → step=4 (fully confirmed)
 *
 * Other steps:
 *   Step 0: Expire past-date bookings
 *   Step 2: Expire pending bot bookings without needs_confirmation (1h before start)
 *   Step 4: Notify interested clients about freed slots
 *   Step 5: Antispam booking reminders (30 min after creation)
 *   Step 6: Notify manager about unconfirmed girl arrivals (10/20 min after start)
 */
export async function GET(request: Request) {
  const auth = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const now = getPragueNow();
  const todayStr = formatDate(now);
  const nowTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  let remindersSent = 0;
  let bookingsCancelled = 0;
  let interestNotified = 0;

  // ── Step 0: Expire all past-date pending/unconfirmed bookings ────
  // Catch any bookings from previous days that were never expired
  const pastExpired = await db.execute({
    sql: `UPDATE bookings_v2
          SET status = 'expired',
              cancel_reason = 'Automaticky expirovano - datum v minulosti',
              cancel_reason_encrypted = ?,
              cancelled_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE status IN ('pending', 'confirmed')
            AND date < ?`,
    args: [safeEncrypt('Automaticky expirovano - datum v minulosti'), todayStr],
  });
  if (pastExpired.rowsAffected > 0) {
    bookingsCancelled += pastExpired.rowsAffected;
    // Clean up slot locks for expired bookings
    await db.execute({
      sql: `DELETE FROM slot_locks
            WHERE locked_by LIKE 'booking:%'
              AND locked_by IN (
                SELECT 'booking:' || id FROM bookings_v2 WHERE status = 'expired' AND date < ?
              )`,
      args: [todayStr],
    }).catch(() => {});
  }

  // Shared time references for confirmation flow
  // IMPORTANT: confirmation_due_at is stored as ISO ('...T...Z') from JS toISOString(),
  // but confirmation_sent_at uses SQLite CURRENT_TIMESTAMP ('YYYY-MM-DD HH:MM:SS').
  // SQLite compares strings lexicographically — space (0x20) < 'T' (0x54), so mixing formats
  // causes '2026-12-12 07:00:07' < '2026-12-12T06:55:07.000Z' = TRUE (always!).
  // → Use ISO for comparing against confirmation_due_at, space-format for confirmation_sent_at.
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const nowUtc = new Date().toISOString();
  const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);
  const cutoffTime = `${String(oneHourFromNow.getHours()).padStart(2, '0')}:${String(oneHourFromNow.getMinutes()).padStart(2, '0')}`;

  // ── Step 1a: Send 2h reminder (confirmation_step=0 → 1) ────────
  const remind2h = await db.execute({
    sql: `SELECT b.id, b.date, b.start_time, b.end_time, b.price,
                 g.name AS girl_name, bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 1
            AND b.confirmation_step = 0
            AND b.confirmation_due_at <= ?
            AND b.status IN ('pending', 'confirmed')
            AND bc.telegram_id IS NOT NULL`,
    args: [nowUtc],
  });

  for (const row of remind2h.rows) {
    const chatId = String(row.chat_id);
    const bookingId = Number(row.id);
    const lang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;
    const sent = await sendConfirmReminder(chatId, bookingId, row, lang);
    if (sent) {
      await db.execute({
        sql: `UPDATE bookings_v2 SET confirmation_step = 1, confirmation_sent_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        args: [bookingId],
      });
      remindersSent++;
    }
  }

  // ── Step 1b: Cancel if 2h reminder not confirmed within 5 min (step=1) ──
  const unconfirmed2h = await db.execute({
    sql: `SELECT b.id, b.girl_id, b.date, b.start_time, b.end_time,
                 g.name AS girl_name, bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 1
            AND b.confirmation_step = 1
            AND b.confirmation_sent_at <= ?
            AND b.status IN ('pending', 'confirmed')
            AND bc.telegram_id IS NOT NULL`,
    args: [fiveMinAgo],
  });

  for (const row of unconfirmed2h.rows) {
    bookingsCancelled += await cancelUnconfirmed(row);
  }

  // ── Step 1c: Send 1h reminder for first-confirmed bookings (step=2 → 3) ──
  const remind1h = await db.execute({
    sql: `SELECT b.id, b.date, b.start_time, b.end_time, b.price,
                 g.name AS girl_name, bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 1
            AND b.confirmation_step = 2
            AND b.date = ?
            AND b.start_time <= ?
            AND b.status IN ('pending', 'confirmed')
            AND bc.telegram_id IS NOT NULL`,
    args: [todayStr, cutoffTime],
  });

  for (const row of remind1h.rows) {
    const chatId = String(row.chat_id);
    const bookingId = Number(row.id);
    const lang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;
    const sent = await sendConfirmReminder(chatId, bookingId, row, lang);
    if (sent) {
      await db.execute({
        sql: `UPDATE bookings_v2 SET confirmation_step = 3, confirmation_sent_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        args: [bookingId],
      });
      remindersSent++;
    }
  }

  // ── Step 1d: Cancel if 1h reminder not confirmed within 5 min (step=3) ──
  const unconfirmed1h = await db.execute({
    sql: `SELECT b.id, b.girl_id, b.date, b.start_time, b.end_time,
                 g.name AS girl_name, bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 1
            AND b.confirmation_step = 3
            AND b.confirmation_sent_at <= ?
            AND b.status IN ('pending', 'confirmed')
            AND bc.telegram_id IS NOT NULL`,
    args: [fiveMinAgo],
  });

  for (const row of unconfirmed1h.rows) {
    bookingsCancelled += await cancelUnconfirmed(row);
  }

  // ── Step 1e: Send 1h reminder to regular clients (needs_confirmation=0, confirmed) ──
  let regularReminders = 0;
  const regularRemind1h = await db.execute({
    sql: `SELECT b.id, b.date, b.start_time, b.end_time, b.price,
                 g.name AS girl_name, bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 0
            AND b.status = 'confirmed'
            AND b.confirmed_at IS NULL
            AND b.confirmation_step = 0
            AND b.date = ?
            AND b.start_time <= ?
            AND bc.telegram_id IS NOT NULL`,
    args: [todayStr, cutoffTime],
  });

  for (const row of regularRemind1h.rows) {
    const chatId = String(row.chat_id);
    const bookingId = Number(row.id);
    const lang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;
    const girlName = String(row.girl_name);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const price = Number(row.price);

    const msg = [
      t(lang, 'notif.reminder_1h'),
      '',
      `\u{1F469} ${girlName}`,
      `\u{1F4C5} ${formatDisplayDate(date)}`,
      `\u23F0 ${startTime} — ${endTime}`,
      `\u{1F4B0} ${price} CZK`,
    ].join('\n');

    const sent = await sendMessage(chatId, msg, {
      replyMarkup: {
        inline_keyboard: [
          [
            { text: t(lang, 'btn.confirm_arrival'), callback_data: `bk_remind_ok:${bookingId}` },
            { text: t(lang, 'btn.cancel_booking'), callback_data: `bk_remind_cancel:${bookingId}` },
          ],
        ],
      },
    });

    if (sent) {
      // Mark as reminded (step=1) so we don't re-send, but no auto-cancel
      await db.execute({
        sql: `UPDATE bookings_v2 SET confirmation_step = 1, confirmation_sent_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        args: [bookingId],
      });
      regularReminders++;
    }
  }

  // ── Step 2: Expire pending bot bookings (1h before start) ────────
  // These are created by the Telegram booking flow for new clients (no needs_confirmation flag)
  const pendingBotBookings = await db.execute({
    sql: `SELECT b.id, b.client_id, b.girl_id, b.date, b.start_time, b.end_time,
                 b.price, g.name AS girl_name,
                 bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.status = 'pending'
            AND b.needs_confirmation = 0
            AND b.date = ?
            AND b.start_time <= ?
            AND bc.telegram_id IS NOT NULL`,
    args: [todayStr, cutoffTime],
  });

  for (const row of pendingBotBookings.rows) {
    const bookingId = Number(row.id);
    const chatId = String(row.chat_id);
    const girlName = String(row.girl_name);
    const girlId = Number(row.girl_id);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const pbLang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;

    await db.execute({
      sql: `UPDATE bookings_v2
            SET status = 'expired', cancel_reason = 'Nepotvrzeno novym klientem',
                cancel_reason_encrypted = ?,
                cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending'`,
      args: [safeEncrypt('Nepotvrzeno novym klientem'), bookingId],
    });

    await db.execute({
      sql: `DELETE FROM slot_locks WHERE locked_by = ?`,
      args: [`booking:${bookingId}`],
    }).catch(() => {});

    await sendMessage(chatId,
      t(pbLang, 'cron.expired', { name: girlName, date: formatDisplayDate(date), time: startTime })
    );

    bookingsCancelled++;
  }

  // cancelUnconfirmed helper: expire booking, notify client, notify interested, clean up
  async function cancelUnconfirmed(row: Record<string, unknown>): Promise<number> {
    const bookingId = Number(row.id);
    const chatId = String(row.chat_id);
    const girlName = String(row.girl_name);
    const girlId = Number(row.girl_id);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const lang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;

    await db.execute({
      sql: `UPDATE bookings_v2
            SET status = 'expired', cancel_reason = 'Nepotvrzeno novym klientem',
                cancel_reason_encrypted = ?,
                cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status IN ('pending', 'confirmed')`,
      args: [safeEncrypt('Nepotvrzeno novym klientem'), bookingId],
    });

    await db.execute({
      sql: `DELETE FROM slot_locks WHERE locked_by = ?`,
      args: [`booking:${bookingId}`],
    }).catch(() => {});

    await sendMessage(chatId,
      t(lang, 'cron.expired', { name: girlName, date: formatDisplayDate(date), time: startTime })
    );

    // Trust score: -30 for unconfirmed
    try {
      const clientIdRes = await db.execute({
        sql: 'SELECT client_id FROM bookings_v2 WHERE id = ?',
        args: [bookingId],
      });
      if (clientIdRes.rows[0]) {
        const { updateTrustScore } = await import('@/lib/trust-score');
        await updateTrustScore(Number(clientIdRes.rows[0].client_id), 'unconfirmed_cancel', undefined, bookingId);
      }
    } catch (e) {
      console.error('[cron] trust score update error:', e);
    }

    // ── CASCADE CANCEL: If new client, cancel ALL future bookings ──
    try {
      const clientIdRes2 = await db.execute({
        sql: 'SELECT client_id FROM bookings_v2 WHERE id = ?',
        args: [bookingId],
      });
      const clientId = Number(clientIdRes2.rows[0]?.client_id);
      if (clientId) {
        const clientCheck = await db.execute({
          sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ?',
          args: [clientId],
        });
        const cl = clientCheck.rows[0];
        const isNew = cl && (String(cl.trust_level) === 'new' || Number(cl.total_visits) === 0);

        if (isNew) {
          const cascadeResult = await db.execute({
            sql: `UPDATE bookings_v2
                  SET status = 'cancelled_client',
                      cancel_reason = 'Automaticky zruseno — klient nepotvrdil predchozi rezervaci',
                      cancel_reason_encrypted = ?,
                      cancelled_at = CURRENT_TIMESTAMP,
                      updated_at = CURRENT_TIMESTAMP
                  WHERE client_id = ? AND status IN ('pending', 'confirmed') AND date >= ?`,
            args: [
              safeEncrypt('Automaticky zruseno — klient nepotvrdil predchozi rezervaci'),
              clientId,
              todayStr,
            ],
          });

          if (cascadeResult.rowsAffected > 0) {
            // Clean up slot locks
            await db.execute({
              sql: `DELETE FROM slot_locks
                    WHERE locked_by IN (
                      SELECT 'booking:' || id FROM bookings_v2
                      WHERE client_id = ? AND status = 'cancelled_client'
                        AND cancel_reason LIKE '%nepotvrdil predchozi%'
                    )`,
              args: [clientId],
            }).catch(() => {});

            // Notify client about cascade cancel
            if (chatId) {
              sendMessage(chatId,
                t(lang, 'cron.cascade_cancel', { count: String(cascadeResult.rowsAffected) })
              ).catch(() => {});
            }

            bookingsCancelled += cascadeResult.rowsAffected;
          }
        }
      }
    } catch (e) {
      console.error('[cron] cascade cancel error:', e);
    }

    // Notify interested clients about freed slot
    const interested = await db.execute({
      sql: `SELECT DISTINCT bi.telegram_chat_id, bc.language
            FROM booking_interest bi
            LEFT JOIN booking_clients bc ON bc.telegram_id = bi.telegram_chat_id
            WHERE bi.girl_id = ? AND bi.date = ?
              AND bi.telegram_chat_id != ?
              AND bi.created_at > datetime('now', '-24 hours')`,
      args: [girlId, date, chatId],
    });

    for (const intRow of interested.rows) {
      const intChatId = String(intRow.telegram_chat_id);
      const intLang = (intRow.language === 'en' || intRow.language === 'uk' ? intRow.language : 'cs') as Lang;
      const sent = await sendMessage(intChatId, [
        t(intLang, 'cron.freed_slot'),
        '',
        `\u{1F469} ${girlName}`,
        `\u23F0 ${startTime} — ${endTime} (${formatDisplayDate(date)})`,
        '',
        t(intLang, 'cron.freed_slot_cta'),
      ].join('\n'));
      if (sent) interestNotified++;
    }

    await db.execute({
      sql: `DELETE FROM booking_interest WHERE girl_id = ? AND date = ?`,
      args: [girlId, date],
    }).catch(() => {});

    return 1;
  }

  // sendConfirmReminder helper: send confirmation reminder with buttons
  async function sendConfirmReminder(
    chatId: string, bookingId: number, row: Record<string, unknown>, lang: Lang,
  ): Promise<boolean> {
    const girlName = String(row.girl_name);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const price = Number(row.price);

    const msg = [
      t(lang, 'cron.confirm_title'),
      '',
      `\u{1F469} ${girlName}`,
      `\u{1F4C5} ${formatDisplayDate(date)}`,
      `\u23F0 ${startTime} — ${endTime}`,
      `\u{1F4B0} ${price} CZK`,
      '',
      t(lang, 'cron.confirm_body'),
    ].join('\n');

    return await sendMessage(chatId, msg, {
      replyMarkup: {
        inline_keyboard: [
          [
            { text: t(lang, 'btn.confirm_arrival'), callback_data: `bk_remind_ok:${bookingId}` },
            { text: t(lang, 'btn.cancel_booking'), callback_data: `bk_remind_cancel:${bookingId}` },
          ],
        ],
      },
    });
  }

  // ── Step 5: Send antispam booking reminders (30 min after creation) ──
  let antispamSent = 0;
  try {
    const dueReminders = await db.execute({
      sql: `SELECT br.id, br.booking_id, br.chat_id, br.booking_code,
                   b.status, b.date, b.start_time, b.end_time, g.name AS girl_name,
                   bc.language
            FROM booking_reminders br
            JOIN bookings_v2 b ON b.id = br.booking_id
            JOIN girls g ON g.id = b.girl_id
            JOIN booking_clients bc ON bc.id = b.client_id
            WHERE br.sent = 0 AND br.send_at <= ?
            LIMIT 20`,
      args: [new Date().toISOString()],
    });

    for (const row of dueReminders.rows) {
      const reminderId = Number(row.id);
      const bookingId = Number(row.booking_id);
      const chatId = String(row.chat_id);
      const code = row.booking_code ? String(row.booking_code) : `#${bookingId}`;
      const status = String(row.status);
      const girlName = String(row.girl_name);
      const date = String(row.date);
      const startTime = String(row.start_time).substring(0, 5);

      const arLang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;

      // Only send if booking is still active
      if (['confirmed', 'pending'].includes(status)) {
        await sendMessage(chatId,
          t(arLang, 'cron.antispam_check', { code, name: girlName, date: formatDisplayDate(date), time: startTime }),
          {
            replyMarkup: {
              inline_keyboard: [[
                { text: t(arLang, 'btn.yes_coming'), callback_data: `bk_remind_ok:${bookingId}` },
                { text: t(arLang, 'btn.cancel_booking'), callback_data: `bk_remind_cancel:${bookingId}` },
              ]],
            },
          },
        );
        antispamSent++;
      }

      await db.execute({
        sql: 'UPDATE booking_reminders SET sent = 1 WHERE id = ?',
        args: [reminderId],
      });
    }
  } catch (e) {
    console.error('[cron] antispam reminders error:', e);
  }

  // ── Step 6: Notify manager about unconfirmed client arrivals ──────
  let arrivalAlerts = 0;
  try {
    const TEN_MIN_AGO = new Date(now.getTime() - 10 * 60 * 1000);
    const tenMinTimeStr = `${String(TEN_MIN_AGO.getHours()).padStart(2, '0')}:${String(TEN_MIN_AGO.getMinutes()).padStart(2, '0')}`;

    const TWENTY_MIN_AGO = new Date(now.getTime() - 20 * 60 * 1000);
    const twentyMinTimeStr = `${String(TWENTY_MIN_AGO.getHours()).padStart(2, '0')}:${String(TWENTY_MIN_AGO.getMinutes()).padStart(2, '0')}`;

    // Find bookings where start_time was 10+ min ago but still 'confirmed' (not in_progress)
    const unconfirmedArrivals = await db.execute({
      sql: `SELECT b.id, b.booking_code, b.girl_id, b.date, b.start_time, b.end_time,
                   b.duration_minutes, b.arrival_reminder_sent,
                   g.name AS girl_name,
                   bc.nickname AS client_nickname
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            LEFT JOIN booking_clients bc ON bc.id = b.client_id
            WHERE b.status = 'confirmed'
              AND b.date = ?
              AND b.start_time <= ?
              AND b.arrival_reminder_sent < 2`,
      args: [todayStr, tenMinTimeStr],
    });

    for (const row of unconfirmedArrivals.rows) {
      const bookingId = Number(row.id);
      const reminderLevel = Number(row.arrival_reminder_sent);
      const startTime = String(row.start_time).substring(0, 5);
      const girlName = String(row.girl_name);
      const clientNickname = row.client_nickname ? String(row.client_nickname) : 'Neznamy';
      const bookingCode = row.booking_code ? String(row.booking_code) : `#${bookingId}`;

      // Level 0 → first reminder (10 min), Level 1 → second reminder (20 min)
      if (reminderLevel === 0 || (reminderLevel === 1 && startTime <= twentyMinTimeStr)) {
        const isEscalation = reminderLevel === 1;
        const msg = [
          isEscalation
            ? `\u26A0\uFE0F <b>ESKALACE: Klient stale nepotvrzen!</b>`
            : `\u23F0 <b>Nepotvrzeny prichod klienta</b>`,
          '',
          `\u{1F4CB} ${bookingCode}`,
          `\u{1F469} ${girlName}`,
          `\u{1F464} ${clientNickname}`,
          `\u23F0 ${startTime} (${isEscalation ? '20' : '10'}+ min po zacatku)`,
          '',
          isEscalation
            ? `Divka nepotvrdila "Klient dorazil". Kontaktujte ji.`
            : `Divka zatim nepotvrdila prichod klienta ve StudioFlow.`,
        ].join('\n');

        // Send to managers + admins with Telegram
        const staff = await db.execute({
          sql: `SELECT telegram_chat_id FROM users
                WHERE role IN ('manager', 'admin') AND is_active = 1 AND telegram_chat_id IS NOT NULL`,
          args: [],
        });
        for (const op of staff.rows) {
          sendMessage(String(op.telegram_chat_id), msg).catch(() => {});
        }

        // In-app notification
        await createBookingNotification({
          type: 'arrival_unconfirmed',
          title: isEscalation ? `ESKALACE: ${girlName} nepotvrdila` : `Nepotvrzeno: ${girlName}`,
          message: `${clientNickname} mel prijit v ${startTime}, divka nepotvrdila.`,
          bookingId,
          link: `/booking/calendar?date=${todayStr}`,
        }).catch(() => {});

        // Update reminder level
        await db.execute({
          sql: `UPDATE bookings_v2 SET arrival_reminder_sent = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          args: [reminderLevel + 1, bookingId],
        });

        arrivalAlerts++;
      }
    }
  } catch (e) {
    console.error('[cron] arrival escalation error:', e);
  }

  // ── Step 7: Process expired cancellation reason requests ──
  let expiredReasons = 0;
  try {
    const expiredStates = await db.execute({
      sql: `SELECT chat_id, state_data FROM telegram_state
            WHERE state = 'awaiting_cancel_reason' AND expires_at <= datetime('now')`,
      args: [],
    });

    for (const row of expiredStates.rows) {
      const data = JSON.parse(String(row.state_data || '{}'));
      const bookingId = data.bookingId;
      if (bookingId) {
        const clientResult = await db.execute({
          sql: 'SELECT client_id FROM bookings_v2 WHERE id = ?',
          args: [bookingId],
        });
        if (clientResult.rows[0]) {
          const { updateTrustScore } = await import('@/lib/trust-score');
          await updateTrustScore(Number(clientResult.rows[0].client_id), 'cancel_no_reason', undefined, bookingId);
          expiredReasons++;
        }
      }
    }

    // Cleanup all expired states
    await db.execute({
      sql: `DELETE FROM telegram_state WHERE expires_at <= datetime('now')`,
      args: [],
    }).catch(() => {});
  } catch (e) {
    console.error('[cron] expired cancel reasons error:', e);
  }

  return NextResponse.json({
    success: true,
    remindersSent,
    regularReminders,
    bookingsCancelled,
    interestNotified,
    antispamSent,
    arrivalAlerts,
    expiredReasons,
  });
}

// ── Helpers ──────────────────────────────────────────────────────────

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDisplayDate(date: string): string {
  const d = new Date(date + 'T12:00:00');
  const days = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];
  return `${days[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}
