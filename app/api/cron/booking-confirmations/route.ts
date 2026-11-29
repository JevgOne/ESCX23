import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendMessage } from '@/lib/telegram';
import { safeEncrypt } from '@/lib/crypto';
import { type Lang, t } from '@/lib/telegram-i18n';
import { createBookingNotification } from '@/lib/booking-notifications';

/**
 * Cron: every 15 minutes.
 *
 * 1. Send confirmation reminders to new clients 2h before booking
 *    (needs_confirmation=1, confirmation_sent_at IS NULL, confirmation_due_at <= now)
 *
 * 2. Cancel unconfirmed bookings 1h before
 *    (needs_confirmation=1, confirmation_sent_at IS NOT NULL, confirmed_at IS NULL,
 *     booking starts within 1h)
 *
 * 3. Notify interested clients about freed slots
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

  // ── Step 1: Send confirmation reminders ──────────────────────────
  // Find bookings where confirmation_due_at has passed but reminder not yet sent
  const pendingReminders = await db.execute({
    sql: `SELECT b.id, b.client_id, b.girl_id, b.date, b.start_time, b.end_time,
                 b.duration_minutes, b.price, g.name AS girl_name,
                 bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 1
            AND b.confirmation_sent_at IS NULL
            AND b.confirmation_due_at <= ?
            AND b.status = 'confirmed'
            AND bc.telegram_id IS NOT NULL`,
    args: [new Date().toISOString()],
  });

  for (const row of pendingReminders.rows) {
    const chatId = String(row.chat_id);
    const bookingId = Number(row.id);
    const girlName = String(row.girl_name);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const price = Number(row.price);
    const lang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;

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
      await db.execute({
        sql: `UPDATE bookings_v2 SET confirmation_sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
              WHERE id = ?`,
        args: [bookingId],
      });
      remindersSent++;
    }
  }

  // ── Step 2: Expire pending bot bookings (1h before start) ────────
  // These are created by the Telegram booking flow for new clients
  const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);
  const cutoffTime = `${String(oneHourFromNow.getHours()).padStart(2, '0')}:${String(oneHourFromNow.getMinutes()).padStart(2, '0')}`;

  const pendingBotBookings = await db.execute({
    sql: `SELECT b.id, b.client_id, b.girl_id, b.date, b.start_time, b.end_time,
                 b.price, g.name AS girl_name,
                 bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.status = 'pending'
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

  // ── Step 3: Cancel unconfirmed bookings with needs_confirmation flag ──
  const unconfirmed = await db.execute({
    sql: `SELECT b.id, b.client_id, b.girl_id, b.date, b.start_time, b.end_time,
                 b.price, g.name AS girl_name,
                 bc.telegram_id AS chat_id, bc.language
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.needs_confirmation = 1
            AND b.confirmation_sent_at IS NOT NULL
            AND b.confirmed_at IS NULL
            AND b.status = 'confirmed'
            AND b.date = ?
            AND b.start_time <= ?
            AND bc.telegram_id IS NOT NULL`,
    args: [todayStr, cutoffTime],
  });

  for (const row of unconfirmed.rows) {
    const bookingId = Number(row.id);
    const chatId = String(row.chat_id);
    const girlName = String(row.girl_name);
    const girlId = Number(row.girl_id);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const ucLang = (row.language === 'en' || row.language === 'uk' ? row.language : 'cs') as Lang;

    await db.execute({
      sql: `UPDATE bookings_v2
            SET status = 'expired', cancel_reason = 'Nepotvrzeno novym klientem',
                cancel_reason_encrypted = ?,
                cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'confirmed'`,
      args: [safeEncrypt('Nepotvrzeno novym klientem'), bookingId],
    });

    await db.execute({
      sql: `DELETE FROM slot_locks WHERE locked_by = ?`,
      args: [`booking:${bookingId}`],
    }).catch(() => {});

    await sendMessage(chatId,
      t(ucLang, 'cron.expired', { name: girlName, date: formatDisplayDate(date), time: startTime })
    );

    bookingsCancelled++;

    // ── Step 4: Notify interested clients about freed slot ─────────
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

  return NextResponse.json({
    success: true,
    remindersSent,
    bookingsCancelled,
    interestNotified,
    antispamSent,
    arrivalAlerts,
  });
}

// ── Helpers ──────────────────────────────────────────────────────────

function getPragueNow(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
}

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDisplayDate(date: string): string {
  const d = new Date(date + 'T12:00:00');
  const days = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];
  return `${days[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}
