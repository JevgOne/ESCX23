/**
 * Structured booking flow — inline keyboard buttons, NO Claude API calls.
 *
 * Flow: girl → date → duration → single time offer (yes/no) → confirmation
 *   Step 1: Show duration options as buttons
 *   Step 2: Offer one time slot at a time (accept/reject)
 *   Step 3: Show summary + Confirm/Cancel
 *   Step 4: Create booking from draft
 *
 * Callback prefixes:
 *   bk_dur:{sessionId}:{minutes}   — duration selected
 *   bk_slot_yes:{sessionId}:{HH}:{MM} — accept offered time
 *   bk_slot_no:{sessionId}:{HH}:{MM}  — reject, offer next time
 *   bk_ok:{sessionId}              — confirm booking
 *   bk_cancel:{sessionId}          — cancel booking flow
 */

import { db } from '../db';
import { sendMessage, editMessageText } from '../telegram';
import { buildClientContext } from './context';
import { logAudit } from '../audit';
import { createBookingNotification } from '../booking-notifications';
import { getCalendarGirls } from '../booking-queries';
import { safeEncrypt, hashForSearch } from '../crypto';
import { type Lang, t } from '../telegram-i18n';
import type { ClientContext } from './types';
import { getPragueNow, getPragueToday } from '../date-utils';
import { pushBookingToGCal, getValidAccessTokenByGirl, getGirlCalendarId, getUpcomingEvents } from '../gcal';

const BREAK_MINUTES = 15; // 15-min break between bookings (global default)

// ---------------------------------------------------------------------------
// Per-girl booking config (Emily etc.)
// ---------------------------------------------------------------------------

interface GirlBookingConfig {
  startOffset: number;       // minutes from shift start (0 = default)
  allowedDurations: number[] | null; // null = all durations allowed
  breakMinutes: number;      // per-girl break override
}

async function getGirlBookingConfig(girlId: number): Promise<GirlBookingConfig> {
  try {
    const result = await db.execute({
      sql: 'SELECT booking_start_offset, booking_allowed_durations, booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
      args: [girlId],
    });
    const row = result.rows[0];
    return {
      startOffset: row?.booking_start_offset ? Number(row.booking_start_offset) : 0,
      allowedDurations: row?.booking_allowed_durations
        ? JSON.parse(String(row.booking_allowed_durations)) as number[]
        : null,
      breakMinutes: row?.booking_break_minutes ? Number(row.booking_break_minutes) : BREAK_MINUTES,
    };
  } catch (e) {
    console.error('[booking-flow] getGirlBookingConfig failed, using defaults:', e);
    return { startOffset: 0, allowedDurations: null, breakMinutes: BREAK_MINUTES };
  }
}

// ---------------------------------------------------------------------------
// Time helpers
// ---------------------------------------------------------------------------

function addMinutes(time: string, mins: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + mins;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function generateSessionId(): string {
  return `bk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateBookingCode(date: string): string {
  const datePart = date.replace(/-/g, '');
  const hex = Math.random().toString(16).slice(2, 6).toUpperCase();
  return `LG-${datePart}-${hex}`;
}

// ---------------------------------------------------------------------------
// Step 1: Start booking flow — called by AI tool handler
// ---------------------------------------------------------------------------

export interface StartBookingResult {
  sessionId: string;
  girlName: string;
  date: string;
  message: string;
}

/**
 * Called when AI tool startBookingFlow is triggered.
 * Creates a booking_draft and sends time slot buttons to user.
 */
export async function startBookingFlow(
  chatId: string,
  ctx: ClientContext,
  girlId: number,
  date: string,
  lang: Lang = 'cs',
): Promise<StartBookingResult> {
  // Validate client can book
  if (!ctx.isRegistered || !ctx.clientId) {
    throw new Error(t(lang, 'error.must_register'));
  }

  // Check trust score — blocked clients cannot book
  const scoreCheck = await db.execute({
    sql: 'SELECT trust_score FROM booking_clients WHERE id = ?',
    args: [ctx.clientId],
  });
  const trustScore = Number(scoreCheck.rows[0]?.trust_score ?? 100);
  if (trustScore < 40) {
    throw new Error(t(lang, 'error.blocked_low_trust'));
  }

  // Reject past dates
  const today = getPragueToday();
  if (date < today) {
    throw new Error(t(lang, 'error.past_date', { today }));
  }

  // Cancel any existing active draft for this chat
  await db.execute({
    sql: `UPDATE booking_drafts SET expires_at = datetime('now'), updated_at = CURRENT_TIMESTAMP
          WHERE telegram_chat_id = ? AND is_converted = 0 AND expires_at > datetime('now')`,
    args: [chatId],
  }).catch(() => {});

  // Get girl info
  const girlResult = await db.execute({
    sql: 'SELECT id, name FROM girls WHERE id = ? AND status = \'active\' LIMIT 1',
    args: [girlId],
  });
  if (girlResult.rows.length === 0) {
    throw new Error(t(lang, 'error.girl_not_found'));
  }
  const girlName = String(girlResult.rows[0].name);

  // Check any slots exist at all (minimum duration check)
  const slotsCheck = await getAvailableSlots(girlId, date);
  if (slotsCheck.length === 0) {
    await sendMessage(chatId, t(lang, 'error.no_slots', { name: girlName, date }), {
      replyMarkup: {
        inline_keyboard: [[
          { text: t(lang, 'btn.notify_me'), callback_data: `bk_interest:${girlId}:${date}` },
        ]],
      },
    });
    return { sessionId: '', girlName, date, message: `No slots available for ${girlName} on ${date}` };
  }

  // Create session — start with duration selection
  const sessionId = generateSessionId();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // 30min expiry per flow diagram

  await db.execute({
    sql: `INSERT INTO booking_drafts
            (client_id, telegram_chat_id, girl_id, date, channel, session_id, step, expires_at)
          VALUES (?, ?, ?, ?, 'telegram', ?, 'select_duration', ?)`,
    args: [ctx.clientId, chatId, girlId, date, sessionId, expiresAt],
  });

  // Show duration selection first
  await showDurationSelection(chatId, sessionId, girlId, girlName, date, ctx.clientId, lang);

  return {
    sessionId,
    girlName,
    date,
    message: `Booking flow started for ${girlName} on ${date}`,
  };
}

// ---------------------------------------------------------------------------
// Step 1b: Duration selection (BEFORE time) — auto-triggered from startBookingFlow
// ---------------------------------------------------------------------------

async function showDurationSelection(
  chatId: string,
  sessionId: string,
  girlId: number,
  girlName: string,
  date: string,
  clientId: number,
  lang: Lang = 'cs',
): Promise<void> {
  // Get all possible durations for this girl
  const config = await getGirlBookingConfig(girlId);
  const allDurations = config.allowedDurations ?? [30, 45, 60, 90, 120];

  // New clients: auto-select 60 min (skip duration selection entirely)
  const clientRes = await db.execute({
    sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ? LIMIT 1',
    args: [clientId],
  });
  const trustLevel = clientRes.rows[0] ? String(clientRes.rows[0].trust_level) : 'new';
  const visits = clientRes.rows[0] ? Number(clientRes.rows[0].total_visits) : 0;
  const isNewClient = visits === 0 || trustLevel === 'new';
  if (isNewClient) {
    const autoDir = allDurations.includes(60) ? 60 : allDurations[0];
    await db.execute({
      sql: `UPDATE booking_drafts SET duration_minutes = ?, step = 'select_time', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
      args: [autoDir, sessionId],
    });
    const slots = await getAvailableSlots(girlId, date, autoDir);
    if (slots.length === 0) {
      await sendMessage(chatId, t(lang, 'flow.no_more_slots', { name: girlName }), {
        replyMarkup: {
          inline_keyboard: [[
            { text: t(lang, 'btn.notify_me'), callback_data: `bk_interest:${girlId}:${date}` },
          ]],
        },
      });
      await expireDraft(sessionId);
      return;
    }
    await offerSlot(chatId, sessionId, girlName, date, slots, 0, lang, girlId);
    return;
  }

  // Filter durations that actually have available slots
  const filteredDurations: number[] = [];
  for (const dur of allDurations) {
    const slots = await getAvailableSlots(girlId, date, dur);
    if (slots.length > 0) filteredDurations.push(dur);
  }

  if (filteredDurations.length === 0) {
    await sendMessage(chatId, t(lang, 'flow.no_more_slots', { name: girlName }), {
      replyMarkup: {
        inline_keyboard: [[
          { text: t(lang, 'btn.notify_me'), callback_data: `bk_interest:${girlId}:${date}` },
        ]],
      },
    });
    await expireDraft(sessionId);
    return;
  }

  // If only one duration available, skip selection
  if (filteredDurations.length === 1) {
    const dur = filteredDurations[0];
    await db.execute({
      sql: `UPDATE booking_drafts SET duration_minutes = ?, step = 'select_time', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
      args: [dur, sessionId],
    });
    const slots = await getAvailableSlots(girlId, date, dur);
    if (slots.length === 0) {
      await sendMessage(chatId, t(lang, 'flow.no_more_slots', { name: girlName }), {
        replyMarkup: {
          inline_keyboard: [[
            { text: t(lang, 'btn.notify_me'), callback_data: `bk_interest:${girlId}:${date}` },
          ]],
        },
      });
      await expireDraft(sessionId);
      return;
    }
    await offerSlot(chatId, sessionId, girlName, date, slots, 0, lang, girlId);
    return;
  }

  // Get pricing for each duration
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [];
  for (const dur of filteredDurations) {
    const priceResult = await db.execute({
      sql: 'SELECT price, night_price, title_cs, title_en, title_uk FROM pricing_plans WHERE duration = ? AND is_active = 1 LIMIT 1',
      args: [dur],
    });
    if (priceResult.rows.length > 0) {
      const pr = priceResult.rows[0];
      const titleCol = lang === 'en' ? 'title_en' : lang === 'uk' ? 'title_uk' : 'title_cs';
      const title = (pr[titleCol] ? String(pr[titleCol]) : null) ?? (pr.title_cs ? String(pr.title_cs) : `${dur} min`);
      const price = Number(pr.price);
      keyboard.push([{
        text: `${title} (${dur} min) — ${price} CZK`,
        callback_data: `bk_dur:${sessionId}:${dur}`,
      }]);
    }
  }

  const msg = `\u23F0 <b>${girlName}</b> — ${formatDate(date, lang)}\n\n${t(lang, 'flow.select_duration')}`;
  await sendMessage(chatId, msg, {
    replyMarkup: {
      inline_keyboard: [
        ...keyboard,
        [{ text: t(lang, 'btn.cancel'), callback_data: `bk_cancel:${sessionId}` }],
      ],
    },
  });
}

// ---------------------------------------------------------------------------
// Single-slot offer: show one time, Yes/No buttons
// ---------------------------------------------------------------------------

async function offerSlot(
  chatId: string,
  sessionId: string,
  girlName: string,
  date: string,
  slots: string[],
  index: number,
  lang: Lang = 'cs',
  girlId?: number,
  editMessageId?: number,
): Promise<void> {
  if (index >= slots.length) {
    // Check if shorter duration has available slots — offer first one directly
    const draft = await getDraft(sessionId, chatId);
    const currentDur = draft?.durationMinutes ?? 60;
    if (currentDur > 30 && girlId) {
      const shorterDurations = [45, 30].filter(d => d < currentDur);
      for (const shorter of shorterDurations) {
        const shorterSlots = await getAvailableSlots(girlId, date, shorter);
        if (shorterSlots.length > 0) {
          // Update draft duration and offer the slot directly
          await db.execute({
            sql: `UPDATE booking_drafts SET duration_minutes = ?, updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
            args: [shorter, sessionId],
          }).catch(() => {});
          const slot = shorterSlots[0];
          const tryMsg = `Pro ${currentDur} min uz neni volny termin.\n\n⏰ <b>${girlName}</b> — <b>${slot}</b> na <b>${shorter} min</b>. Chces?`;
          const tryMarkup = {
            inline_keyboard: [
              [
                { text: `✅ Ano, ${shorter} min`, callback_data: `bk_slot_yes:${sessionId}:${slot}` },
                { text: t(lang, 'btn.no_next'), callback_data: `bk_slot_no:${sessionId}:${slot}` },
              ],
              [
                { text: t(lang, 'btn.cancel'), callback_data: `bk_cancel:${sessionId}` },
              ],
            ],
          };
          if (editMessageId) {
            await editMessageText(chatId, editMessageId, tryMsg, 'HTML', tryMarkup);
          } else {
            await sendMessage(chatId, tryMsg, { replyMarkup: tryMarkup });
          }
          return;
        }
      }
    }

    const noMoreMsg = t(lang, 'flow.no_more_slots', { name: girlName });
    const noMoreMarkup = girlId ? {
      inline_keyboard: [[
        { text: t(lang, 'btn.notify_me'), callback_data: `bk_interest:${girlId}:${date}` },
      ]],
    } : { inline_keyboard: [] };
    if (editMessageId) {
      await editMessageText(chatId, editMessageId, noMoreMsg, 'HTML', noMoreMarkup);
    } else {
      await sendMessage(chatId, noMoreMsg, { replyMarkup: noMoreMarkup });
    }
    await expireDraft(sessionId);
    return;
  }

  const time = slots[index];
  const msg = `\u23F0 <b>${girlName}</b> — ${formatDate(date, lang)} ${t(lang, 'flow.slot_offer_at')} <b>${time}</b>. ${t(lang, 'flow.slot_offer_want')}`;
  const markup = {
    inline_keyboard: [
      [
        { text: t(lang, 'btn.yes'), callback_data: `bk_slot_yes:${sessionId}:${time}` },
        { text: t(lang, 'btn.no_next'), callback_data: `bk_slot_no:${sessionId}:${time}` },
      ],
      [
        { text: t(lang, 'btn.back'), callback_data: `bk_back:${sessionId}` },
        { text: t(lang, 'btn.cancel'), callback_data: `bk_cancel:${sessionId}` },
      ],
    ],
  };
  if (editMessageId) {
    await editMessageText(chatId, editMessageId, msg, 'HTML', markup);
  } else {
    await sendMessage(chatId, msg, { replyMarkup: markup });
  }
}

// ---------------------------------------------------------------------------
// Legacy: Time selected → show duration options (old flow, kept for bk_time callback compat)
// ---------------------------------------------------------------------------

export async function handleTimeSelected(
  chatId: string,
  sessionId: string,
  time: string,
  lang: Lang = 'cs',
): Promise<void> {
  const draft = await getDraft(sessionId, chatId);
  if (!draft) {
    await sendMessage(chatId, t(lang, 'flow.draft_expired'));
    return;
  }

  // Deduplicate: ignore if step already advanced (double-click)
  if (draft.step !== 'select_time') return;

  // Update draft
  await db.execute({
    sql: `UPDATE booking_drafts
          SET start_time = ?, step = 'select_duration', updated_at = CURRENT_TIMESTAMP
          WHERE session_id = ?`,
    args: [time, sessionId],
  });

  // Get available durations based on remaining shift time
  const durations = await getAvailableDurations(draft.girlId, draft.date, time, lang);

  if (durations.length === 0) {
    // Not enough time for any program — offer next slot
    await db.execute({
      sql: `UPDATE booking_drafts SET start_time = NULL, step = 'select_time', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
      args: [sessionId],
    });
    const slots = await getAvailableSlots(draft.girlId, draft.date);
    const rejectedIndex = slots.indexOf(time);
    await sendMessage(chatId, t(lang, 'flow.no_time_for_program', { time }));
    await offerSlot(chatId, sessionId, draft.girlName, draft.date, slots, rejectedIndex >= 0 ? rejectedIndex + 1 : 0, lang, draft.girlId);
    return;
  }

  // Filter durations for new clients: only 30 and 60 min
  let filteredDurations = durations;
  if (draft.clientId) {
    const clientRes = await db.execute({
      sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ? LIMIT 1',
      args: [draft.clientId],
    });
    const trustLevel = clientRes.rows[0] ? String(clientRes.rows[0].trust_level) : 'new';
    const visits = clientRes.rows[0] ? Number(clientRes.rows[0].total_visits) : 0;
    if (visits === 0 || trustLevel === 'new') {
      filteredDurations = durations.filter(d => d.minutes === 30 || d.minutes === 60);
    }
  }

  if (filteredDurations.length === 0) {
    // Fallback: no 30/60 available — show all durations
    filteredDurations = durations;
  }

  // Build duration keyboard — include program title from DB
  const keyboard = filteredDurations.map((d) => [{
    text: `${d.title} (${d.minutes} min) — ${d.price} CZK`,
    callback_data: `bk_dur:${sessionId}:${d.minutes}`,
  }]);

  const msg = `\u23F0 <b>${draft.girlName}</b> — ${formatDate(draft.date, lang)} v <b>${time}</b>\n\n${t(lang, 'flow.select_duration')}`;
  await sendMessage(chatId, msg, {
    replyMarkup: {
      inline_keyboard: [
        ...keyboard,
        [
          { text: t(lang, 'btn.back'), callback_data: `bk_back:${sessionId}` },
          { text: t(lang, 'btn.cancel'), callback_data: `bk_cancel:${sessionId}` },
        ],
      ],
    },
  });
}

// ---------------------------------------------------------------------------
// Legacy: Duration selected after time (old flow, kept for backward compat)
// ---------------------------------------------------------------------------

export async function handleDurationSelected(
  chatId: string,
  sessionId: string,
  durationMinutes: number,
  lang: Lang = 'cs',
): Promise<void> {
  const draft = await getDraft(sessionId, chatId);
  if (!draft || !draft.startTime) {
    await sendMessage(chatId, t(lang, 'flow.draft_expired'));
    return;
  }

  // Deduplicate: ignore if step already advanced (double-click)
  if (draft.step !== 'select_duration') return;

  const endTime = addMinutes(draft.startTime, durationMinutes);

  // Get price
  const priceResult = await db.execute({
    sql: 'SELECT price, night_price FROM pricing_plans WHERE duration = ? LIMIT 1',
    args: [durationMinutes],
  });
  const priceRow = priceResult.rows[0];
  const [sh] = draft.startTime.split(':').map(Number);
  const isNight = sh >= 22 || sh < 6;
  const price = priceRow
    ? (isNight && priceRow.night_price ? Number(priceRow.night_price) : Number(priceRow.price))
    : 0;

  // Update draft
  await db.execute({
    sql: `UPDATE booking_drafts
          SET end_time = ?, duration_minutes = ?, step = 'confirm', updated_at = CURRENT_TIMESTAMP
          WHERE session_id = ?`,
    args: [endTime, durationMinutes, sessionId],
  });

  // Get location for summary using the same query as the calendar
  const calGirls = await getCalendarGirls(draft.date);
  const calGirl = calGirls.find((g) => g.id === draft.girlId);
  const locationName = calGirl?.locationName ?? null;
  const locationAddress = calGirl?.locationAddress ?? null;
  const location = locationName
    ? (locationAddress ? `${locationName} — ${locationAddress}` : locationName)
    : null;

  // Show confirmation — flowing text summary
  await showConfirmation(chatId, sessionId, draft.girlName, draft.date, draft.startTime, endTime, durationMinutes, price, location, null, lang);
}

async function showConfirmation(
  chatId: string,
  sessionId: string,
  girlName: string,
  date: string,
  startTime: string,
  endTime: string,
  durationMinutes: number,
  originalPrice: number,
  location: string | null,
  discount: { code: string; type: string; value: number } | null,
  lang: Lang = 'cs',
): Promise<void> {
  let priceText: string;
  if (discount) {
    const discountAmount = discount.type === 'percentage'
      ? Math.round(originalPrice * discount.value / 100)
      : discount.value;
    const finalPrice = Math.max(0, originalPrice - discountAmount);
    priceText = `<s>${originalPrice} CZK</s> <b>${finalPrice} CZK</b> (${discount.code} -${discount.type === 'percentage' ? discount.value + '%' : discountAmount + ' CZK'})`;
  } else {
    priceText = `<b>${originalPrice} CZK</b>`;
  }

  const msg = `<b>${girlName}</b>, ${formatDate(date, lang)}, ${startTime}–${endTime} (${durationMinutes} min)` +
    (location ? `, ${location}` : '') +
    ` — ${priceText}. ${t(lang, 'flow.confirm_question')}`;

  await sendMessage(chatId, msg, {
    replyMarkup: {
      inline_keyboard: [
        [
          { text: t(lang, 'btn.confirm'), callback_data: `bk_ok:${sessionId}` },
          { text: t(lang, 'btn.promo'), callback_data: `bk_promo:${sessionId}` },
        ],
        [
          { text: t(lang, 'btn.cancel'), callback_data: `bk_cancel:${sessionId}` },
        ],
      ],
    },
  });
}

// ---------------------------------------------------------------------------
// Step 4: Confirm → create real booking
// ---------------------------------------------------------------------------

export async function handleConfirm(
  chatId: string,
  sessionId: string,
  lang: Lang = 'cs',
): Promise<void> {
  const draft = await getDraft(sessionId, chatId);
  if (!draft || !draft.startTime || !draft.endTime || !draft.durationMinutes || !draft.clientId) {
    await sendMessage(chatId, t(lang, 'flow.draft_expired'));
    return;
  }

  // Deduplicate: ignore if step already advanced (double-click on confirm)
  if (draft.step !== 'confirm') return;

  // Recheck trust score at confirm time (may have changed since flow start)
  const trustCheck = await db.execute({
    sql: 'SELECT trust_score FROM booking_clients WHERE id = ?',
    args: [draft.clientId],
  });
  if (Number(trustCheck.rows[0]?.trust_score ?? 100) < 40) {
    await sendMessage(chatId, t(lang, 'error.blocked_low_trust'));
    await expireDraft(sessionId);
    return;
  }

  // Check slot is still available (bookings + active slot locks + other drafts at confirm)
  // Include break buffer to prevent back-to-back collisions
  const config = await getGirlBookingConfig(draft.girlId);
  const [dsh, dsm] = draft.startTime.split(':').map(Number);
  const [deh, dem] = draft.endTime.split(':').map(Number);
  const bufStartMin = Math.max(0, dsh * 60 + dsm - config.breakMinutes);
  const bufEndMin = Math.min(24 * 60 - 1, deh * 60 + dem + config.breakMinutes);
  const bufStart = `${String(Math.floor(bufStartMin / 60)).padStart(2, '0')}:${String(bufStartMin % 60).padStart(2, '0')}`;
  const bufEnd = `${String(Math.floor(bufEndMin / 60)).padStart(2, '0')}:${String(bufEndMin % 60).padStart(2, '0')}`;

  const conflictCheck = await db.execute({
    sql: `SELECT id, 'booking' AS src FROM bookings_v2
          WHERE girl_id = ? AND date = ?
            AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
            AND start_time < ? AND end_time > ?
          UNION ALL
          SELECT id, 'lock' AS src FROM slot_locks
          WHERE girl_id = ? AND date = ?
            AND expires_at > datetime('now')
            AND start_time < ? AND end_time > ?
          UNION ALL
          SELECT id, 'draft' AS src FROM booking_drafts
          WHERE girl_id = ? AND date = ?
            AND session_id != ?
            AND is_converted = 0 AND expires_at > datetime('now')
            AND start_time IS NOT NULL
            AND start_time < ? AND end_time > ?`,
    args: [
      draft.girlId, draft.date, bufEnd, bufStart,
      draft.girlId, draft.date, bufEnd, bufStart,
      draft.girlId, draft.date, sessionId, bufEnd, bufStart,
    ],
  });

  if (conflictCheck.rows.length > 0) {
    await sendMessage(chatId, t(lang, 'flow.slot_taken'));
    await expireDraft(sessionId);
    return;
  }

  // Get price
  const priceResult = await db.execute({
    sql: 'SELECT price, night_price FROM pricing_plans WHERE duration = ? LIMIT 1',
    args: [draft.durationMinutes],
  });
  const priceRow = priceResult.rows[0];
  const [sh] = draft.startTime.split(':').map(Number);
  const isNight = sh >= 22 || sh < 6;
  const price = priceRow
    ? (isNight && priceRow.night_price ? Number(priceRow.night_price) : Number(priceRow.price))
    : 0;

  // Create slot lock
  try {
    await db.execute({
      sql: `INSERT INTO slot_locks (girl_id, date, start_time, end_time, locked_by, expires_at)
            VALUES (?, ?, ?, ?, 'booking_flow', datetime('now', '+5 minutes'))`,
      args: [draft.girlId, draft.date, draft.startTime, draft.endTime],
    });
  } catch {
    await sendMessage(chatId, t(lang, 'flow.slot_locked'));
    await expireDraft(sessionId);
    return;
  }

  // Determine booking status: new clients → pending (unless <1h to start), regulars → confirmed
  const clientRes = await db.execute({
    sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ? LIMIT 1',
    args: [draft.clientId],
  });
  const trustLevel = clientRes.rows[0] ? String(clientRes.rows[0].trust_level) : 'new';
  const visits = clientRes.rows[0] ? Number(clientRes.rows[0].total_visits) : 0;
  const isNewClient = visits === 0 || trustLevel === 'new';

  // If booking starts within 1h, skip pending — no time for confirmation flow
  let bookingStatus: string;
  if (!isNewClient) {
    bookingStatus = 'confirmed';
  } else {
    const now = getPragueNow();
    const bookingDate = draft.date;
    const today = getPragueToday();
    const [bh, bm] = draft.startTime.split(':').map(Number);
    const bookingMin = bh * 60 + bm;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const isToday = bookingDate === today;
    const minutesUntilStart = isToday ? bookingMin - nowMin : Infinity;

    bookingStatus = minutesUntilStart < 60 ? 'confirmed' : 'pending';
  }

  // Apply discount if promo code was used
  let discountAmount = 0;
  let discountInfo: { code: string; type: string; value: number } | null = null;
  if (draft.discountCodeId) {
    const dcRes = await db.execute({
      sql: 'SELECT code, type, value FROM discount_codes WHERE id = ? AND is_active = 1 LIMIT 1',
      args: [draft.discountCodeId],
    });
    if (dcRes.rows.length > 0) {
      const dc = dcRes.rows[0];
      discountInfo = { code: String(dc.code), type: String(dc.type), value: Number(dc.value) };
      discountAmount = discountInfo.type === 'percentage'
        ? Math.round(price * discountInfo.value / 100)
        : discountInfo.value;
    }
  }
  // Daily random discount — one random TG booking per day gets 200 Kč off (silent surprise)
  let dailyBonusApplied = false;
  const DAILY_BONUS_AMOUNT = 200;
  try {
    const dailyCheck = await db.execute({
      sql: `SELECT id FROM bookings_v2 WHERE date = ? AND discount_reason = 'daily_bonus' LIMIT 1`,
      args: [draft.date],
    });
    if (dailyCheck.rows.length === 0) {
      // Count today's TG bookings to scale probability
      const countRes = await db.execute({
        sql: `SELECT COUNT(*) as cnt FROM bookings_v2 WHERE date = ? AND channel = 'telegram'
              AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl')`,
        args: [draft.date],
      });
      const todayCount = Number(countRes.rows[0]?.cnt ?? 0);
      const pragueHour = getPragueNow().getHours();
      // Probability: 20% base + 5% per existing booking, guaranteed after 19:00
      const chance = pragueHour >= 19 ? 1.0 : Math.min(0.5, 0.2 + todayCount * 0.05);
      if (Math.random() < chance) {
        discountAmount += DAILY_BONUS_AMOUNT;
        dailyBonusApplied = true;
      }
    }
  } catch (e) {
    console.error('[daily-discount] Check failed:', e);
  }

  const finalPrice = Math.max(0, price - discountAmount);

  // Points based on duration (not price)
  const { getPointsForDuration } = await import('../booking-loyalty');
  const bookingPoints = getPointsForDuration(draft.durationMinutes!);

  // Get location_id from girl's schedule for this date
  const bookingDow = (() => { const js = new Date(draft.date + 'T12:00:00').getDay(); return js === 0 ? 6 : js - 1; })();
  const locRes = await db.execute({
    sql: `SELECT gs.location_id FROM girl_schedules gs
          WHERE gs.girl_id = ? AND gs.day_of_week = ? AND gs.is_active = 1
            AND (gs.effective_from IS NULL OR gs.effective_from <= ?)
          ORDER BY gs.effective_from DESC NULLS LAST LIMIT 1`,
    args: [draft.girlId, bookingDow, draft.date],
  });
  const locationId = locRes.rows[0]?.location_id ? Number(locRes.rows[0].location_id) : null;

  // Location-level stagger: no two bookings at the same location
  // can start within BREAK_MINUTES of each other (clients must not meet)
  if (locationId) {
    const [ssh, ssm] = draft.startTime!.split(':').map(Number);
    const stStartMin = ssh * 60 + ssm;
    const stFromMin = Math.max(0, stStartMin - BREAK_MINUTES);
    const stToMin = stStartMin + BREAK_MINUTES;
    const stFrom = `${String(Math.floor(stFromMin / 60)).padStart(2, '0')}:${String(stFromMin % 60).padStart(2, '0')}`;
    const stTo = `${String(Math.floor(stToMin / 60)).padStart(2, '0')}:${String(stToMin % 60).padStart(2, '0')}`;

    const locConflict = await db.execute({
      sql: `SELECT id FROM bookings_v2
            WHERE location_id = ? AND date = ? AND girl_id != ?
              AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
              AND start_time >= ? AND start_time < ?`,
      args: [locationId, draft.date, draft.girlId, stFrom, stTo],
    });

    if (locConflict.rows.length > 0) {
      await sendMessage(chatId, t(lang, 'flow.slot_taken'));
      await expireDraft(sessionId);
      return;
    }
  }

  // Create booking
  const bookingCode = generateBookingCode(draft.date);

  // Compute confirmation_due_at = booking start - 2h (triggers first cron reminder).
  // Cron compares against new Date().toISOString() (UTC), so we store UTC ISO string.
  // Use Intl to resolve Prague offset correctly (handles CET +01:00 / CEST +02:00).
  const needsConfirmation = isNewClient ? 1 : 0;
  const bookingStartUtc = (() => {
    const [bh, bm] = draft.startTime!.split(':').map(Number);
    const refDate = new Date(`${draft.date}T12:00:00Z`);
    const pragueStr = refDate.toLocaleString('en-US', { timeZone: 'Europe/Prague' });
    const pragueDate = new Date(pragueStr);
    const offsetMs = pragueDate.getTime() - refDate.getTime();
    const utc = new Date(`${draft.date}T${String(bh).padStart(2, '0')}:${String(bm).padStart(2, '0')}:00Z`);
    utc.setTime(utc.getTime() - offsetMs);
    return utc;
  })();
  const confirmationDueAt = new Date(bookingStartUtc.getTime() - 2 * 60 * 60 * 1000).toISOString();

  const bookingResult = await db.execute({
    sql: `INSERT INTO bookings_v2 (
            client_id, girl_id, location_id, date, start_time, end_time, duration_minutes,
            booking_code, price, discount_code_id, discount_amount, discount_reason, points_earned,
            status, needs_confirmation, confirmation_due_at,
            source, channel, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'booking_flow', 'telegram', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    args: [draft.clientId, draft.girlId, locationId, draft.date, draft.startTime, draft.endTime, draft.durationMinutes,
           bookingCode, finalPrice, draft.discountCodeId ?? null, discountAmount,
           dailyBonusApplied ? 'daily_bonus' : (discountInfo ? 'promo_code' : null),
           bookingPoints, bookingStatus,
           needsConfirmation, confirmationDueAt],
  });

  const bookingId = Number(bookingResult.lastInsertRowid);

  // Increment discount code usage
  if (draft.discountCodeId) {
    await db.execute({
      sql: 'UPDATE discount_codes SET current_uses = current_uses + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [draft.discountCodeId],
    }).catch(() => {});
  }

  // Update slot lock
  await db.execute({
    sql: `UPDATE slot_locks SET locked_by = ? WHERE girl_id = ? AND date = ? AND start_time = ? AND end_time = ?`,
    args: [`booking:${bookingId}`, draft.girlId, draft.date, draft.startTime, draft.endTime],
  }).catch((e) => console.error('[booking-flow] slot lock update failed:', e));

  // Mark draft as converted
  await db.execute({
    sql: `UPDATE booking_drafts SET is_converted = 1, converted_to_id = ?, step = 'confirm', updated_at = CURRENT_TIMESTAMP
          WHERE session_id = ?`,
    args: [bookingId, sessionId],
  });

  // Audit log
  logAudit({
    bookingId,
    userId: draft.clientId,
    action: 'booking.create',
    actorType: 'bot',
    entityType: 'booking',
    entityId: bookingId,
    details: { source: 'booking_flow', chatId, sessionId, discountCode: discountInfo?.code },
  }).catch(() => {});

  // Get location for confirmation message
  const locResult = await db.execute({
    sql: `SELECT l.display_name AS location_name, l.address AS location_address, g.girl_type
          FROM girls g
          LEFT JOIN girl_schedules gs ON gs.girl_id = g.id AND gs.day_of_week = ? AND gs.is_active = 1
          LEFT JOIN locations l ON l.id = gs.location_id
          WHERE g.id = ?
          LIMIT 1`,
    args: [(() => { const js = new Date(draft.date + 'T12:00:00').getDay(); return js === 0 ? 6 : js - 1; })(), draft.girlId],
  });
  const girlType = locResult.rows[0]?.girl_type ? String(locResult.rows[0].girl_type) : 'apartment';
  const locName = locResult.rows[0]?.location_name ? String(locResult.rows[0].location_name) : null;
  const locAddr = locResult.rows[0]?.location_address ? String(locResult.rows[0].location_address) : null;
  const location = (girlType === 'escort_only' || girlType === 'both')
    ? 'Escort'
    : (locName ? (locAddr ? `${locName} — ${locAddr}` : locName) : null);

  // Build price text with discount
  let priceText: string;
  if (dailyBonusApplied && discountInfo) {
    // Both promo code + daily bonus
    priceText = `<s>${price} CZK</s> <b>${finalPrice} CZK</b> (${discountInfo.code} + denni bonus -${DAILY_BONUS_AMOUNT} CZK)`;
  } else if (dailyBonusApplied) {
    priceText = `<s>${price} CZK</s> <b>${finalPrice} CZK</b> (🎉 denni sleva -${DAILY_BONUS_AMOUNT} CZK)`;
  } else if (discountInfo && discountAmount > 0) {
    priceText = `<s>${price} CZK</s> <b>${finalPrice} CZK</b> (${discountInfo.code} -${discountInfo.type === 'percentage' ? discountInfo.value + '%' : discountAmount + ' CZK'})`;
  } else {
    priceText = `<b>${finalPrice} CZK</b>`;
  }

  // Send confirmation — flowing text, different for pending vs confirmed
  const summary = `<b>${draft.girlName}</b>, ${formatDate(draft.date, lang)}, ${draft.startTime}–${draft.endTime} (${draft.durationMinutes} min)` +
    (location ? `, ${location}` : '') +
    ` — ${priceText}`;

  const msg = bookingStatus === 'pending'
    ? t(lang, 'flow.booking_pending', { code: bookingCode, summary })
    : t(lang, 'flow.booking_confirmed', { code: bookingCode, summary });

  // Both pending and confirmed bookings get only a cancel button at creation.
  // For pending (new clients), confirmation buttons are sent later by cron (2h before start).
  await sendMessage(chatId, msg, {
    replyMarkup: {
      inline_keyboard: [
        [{ text: t(lang, 'btn.cancel_booking'), callback_data: `bk_remind_cancel:${bookingId}` }],
      ],
    },
  });

  // Daily bonus — extra message to client
  if (dailyBonusApplied) {
    await sendMessage(chatId, `🎉 <b>Gratulujeme!</b> Ziskali jste nahodnou denni slevu <b>${DAILY_BONUS_AMOUNT} Kc</b>! Sleva je jiz zapoctena v cene.`, { parseMode: 'HTML' });
  }

  // ── Notify operator(s) and girl about new booking ──────────────────
  const clientInfo = await db.execute({
    sql: 'SELECT nickname FROM booking_clients WHERE id = ? LIMIT 1',
    args: [draft.clientId],
  });
  const clientNickname = clientInfo.rows[0]?.nickname ? String(clientInfo.rows[0].nickname) : 'Neznamy';

  sendBookingCreatedNotifications({
    bookingId,
    bookingCode,
    clientNickname,
    girlId: draft.girlId,
    girlName: draft.girlName,
    date: draft.date,
    startTime: draft.startTime,
    endTime: draft.endTime!,
    durationMinutes: draft.durationMinutes!,
    price: finalPrice,
    status: bookingStatus,
    dailyBonus: dailyBonusApplied,
    dailyBonusAmount: DAILY_BONUS_AMOUNT,
  }).catch(() => {});

  // In-app notification for admin dashboard
  createBookingNotification({
    type: 'new_booking',
    title: `Nova rezervace ${bookingCode}`,
    message: `${clientNickname} \u2192 ${draft.girlName}, ${formatDate(draft.date)} ${draft.startTime}\u2013${draft.endTime} (${finalPrice} CZK)`,
    bookingId,
    link: `/booking/calendar?date=${draft.date}`,
  }).catch(() => {});

  // Schedule antispam confirmation reminder (30 min after booking)
  const sendAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.execute({
    sql: `INSERT INTO booking_reminders (booking_id, chat_id, booking_code, send_at) VALUES (?, ?, ?, ?)`,
    args: [bookingId, chatId, bookingCode, sendAt],
  }).catch(() => {});

  // Push to girl's Google Calendar (if connected)
  pushBookingToGCal({
    girlId: draft.girlId,
    bookingId,
    clientNickname,
    date: draft.date,
    startTime: draft.startTime,
    endTime: draft.endTime!,
    durationMinutes: draft.durationMinutes!,
  }).then((eventId) => {
    if (eventId) {
      console.log(`[booking-flow] GCal push OK for booking ${bookingId}: eventId=${eventId}`);
    } else {
      console.warn(`[booking-flow] GCal push returned null for booking ${bookingId} (no token or no calendar)`);
    }
  }).catch((e) => {
    console.error(`[booking-flow] GCal push failed for booking ${bookingId}:`, e);
  });
}

// ---------------------------------------------------------------------------
// Staff notifications (operator + girl)
// ---------------------------------------------------------------------------

async function sendBookingCreatedNotifications(params: {
  bookingId: number;
  bookingCode: string;
  clientNickname: string;
  girlId: number;
  girlName: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  price: number;
  status: string;
  dailyBonus?: boolean;
  dailyBonusAmount?: number;
}): Promise<void> {
  const { bookingId, bookingCode, clientNickname, girlId, girlName, date, startTime, endTime, durationMinutes, price, status, dailyBonus, dailyBonusAmount } = params;

  const statusText = status === 'confirmed' ? 'Potvrzena' : 'Ceka na potvrzeni';

  const lines = [
    `\u{1F4C5} <b>Nova rezervace ${bookingCode}</b>`,
    '',
    `\u{1F464} Klient: ${clientNickname}`,
    `\u{1F469} ${girlName}`,
    `\u{1F4C6} ${formatDate(date)}`,
    `\u23F0 ${startTime}\u2013${endTime} (${durationMinutes} min)`,
    `\u{1F4B0} ${price} CZK`,
    `\u{1F4CB} Status: ${statusText}`,
  ];
  if (dailyBonus) {
    lines.push(`🎉 <b>DENNI SLEVA -${dailyBonusAmount} Kc</b> (klient dostal nahodnou slevu)`);
  }
  const msg = lines.join('\n');

  // 1) Notify all operators
  try {
    const operators = await db.execute({
      sql: `SELECT telegram_chat_id FROM users
            WHERE role = 'operator' AND is_active = 1 AND telegram_chat_id IS NOT NULL`,
      args: [],
    });
    for (const op of operators.rows) {
      sendMessage(String(op.telegram_chat_id), msg).catch(() => {});
    }
  } catch { /* silent */ }

  // 2) Notify the girl — ONLY if she works on the booking date and her shift hasn't ended
  try {
    const bookingDate = date;
    const calGirlsForNotif = await getCalendarGirls(bookingDate);
    const girlForNotif = calGirlsForNotif.find((g) => g.id === girlId);
    const hasShift = girlForNotif?.isWorking ?? false;

    // Only notify during/before her shift (not after shiftEnd)
    const pragueNow = getPragueNow();
    const nowMins = pragueNow.getHours() * 60 + pragueNow.getMinutes();
    const shiftEndMins = girlForNotif?.shiftEnd
      ? Number(girlForNotif.shiftEnd.split(':')[0]) * 60 + Number(girlForNotif.shiftEnd.split(':')[1])
      : 1440;

    if (hasShift && nowMins <= shiftEndMins) {
        const girlLink = await db.execute({
          sql: `SELECT chat_id FROM telegram_links
                WHERE girl_id = ? AND is_active = 1 LIMIT 1`,
          args: [girlId],
        });

        const girlMsg = [
          `\u{1F514} <b>Nova rezervace!</b>`,
          '',
          `\u{1F464} ${clientNickname}`,
          `\u23F0 ${startTime}\u2013${endTime} (${durationMinutes} min)`,
          `\u{1F4B0} ${price} CZK`,
          `\u{1F4CB} ${statusText}`,
        ].join('\n');

        if (girlLink.rows.length > 0) {
          sendMessage(String(girlLink.rows[0].chat_id), girlMsg).catch(() => {});
        } else {
          const girlUser = await db.execute({
            sql: `SELECT telegram_chat_id FROM users
                  WHERE girl_id = ? AND is_active = 1 AND telegram_chat_id IS NOT NULL LIMIT 1`,
            args: [girlId],
          });
          if (girlUser.rows.length > 0) {
            sendMessage(String(girlUser.rows[0].telegram_chat_id), girlMsg).catch(() => {});
          }
        }
    }
  } catch { /* silent */ }
}

// ---------------------------------------------------------------------------
// Cancel flow
// ---------------------------------------------------------------------------

export async function handleCancel(
  chatId: string,
  sessionId: string,
  lang: Lang = 'cs',
): Promise<void> {
  await expireDraft(sessionId);
  await sendMessage(chatId, t(lang, 'flow.cancelled'));
}

// ---------------------------------------------------------------------------
// Promo code flow
// ---------------------------------------------------------------------------

async function handlePromoPrompt(chatId: string, sessionId: string, lang: Lang = 'cs'): Promise<void> {
  const draft = await getDraft(sessionId, chatId);
  if (!draft) {
    await sendMessage(chatId, t(lang, 'flow.draft_expired'));
    return;
  }

  await db.execute({
    sql: `UPDATE booking_drafts SET step = 'enter_promo', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
    args: [sessionId],
  });

  await sendMessage(chatId, t(lang, 'flow.enter_promo'));
}

/**
 * Called from telegram-bot.ts when user sends text and has active draft in "enter_promo" step.
 * Returns true if handled.
 */
export async function handlePromoCodeInput(chatId: string, text: string, lang: Lang = 'cs'): Promise<boolean> {
  // Find active draft in enter_promo step
  const draftResult = await db.execute({
    sql: `SELECT bd.session_id, bd.client_id, bd.girl_id, g.name AS girl_name,
                 bd.date, bd.start_time, bd.end_time, bd.duration_minutes, bd.step, bd.discount_code_id
          FROM booking_drafts bd
          JOIN girls g ON g.id = bd.girl_id
          WHERE bd.telegram_chat_id = ? AND bd.step = 'enter_promo'
            AND bd.is_converted = 0 AND bd.expires_at > datetime('now')
          ORDER BY bd.created_at DESC LIMIT 1`,
    args: [chatId],
  });

  if (draftResult.rows.length === 0) return false;

  const r = draftResult.rows[0];
  const sessionId = String(r.session_id);
  const code = text.trim().toUpperCase();

  // Validate promo code
  const codeResult = await db.execute({
    sql: `SELECT id, code, type, value, min_duration, max_uses, current_uses
          FROM discount_codes
          WHERE UPPER(code) = ? AND is_active = 1
            AND (valid_from IS NULL OR valid_from <= datetime('now'))
            AND (valid_until IS NULL OR valid_until >= datetime('now'))
          LIMIT 1`,
    args: [code],
  });

  if (codeResult.rows.length === 0) {
    await sendMessage(chatId, t(lang, 'flow.promo_invalid', { code }));
    // Go back to confirm step
    await db.execute({
      sql: `UPDATE booking_drafts SET step = 'confirm', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
      args: [sessionId],
    });
    await reshowConfirmation(chatId, sessionId, r, undefined, lang);
    return true;
  }

  const dc = codeResult.rows[0];
  const maxUses = dc.max_uses ? Number(dc.max_uses) : null;
  const currentUses = Number(dc.current_uses);
  if (maxUses && currentUses >= maxUses) {
    await sendMessage(chatId, t(lang, 'flow.promo_used', { code }));
    await db.execute({
      sql: `UPDATE booking_drafts SET step = 'confirm', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
      args: [sessionId],
    });
    await reshowConfirmation(chatId, sessionId, r, undefined, lang);
    return true;
  }

  const minDuration = dc.min_duration ? Number(dc.min_duration) : null;
  const draftDuration = r.duration_minutes ? Number(r.duration_minutes) : 0;
  if (minDuration && draftDuration < minDuration) {
    await sendMessage(chatId, t(lang, 'flow.promo_min_duration', { code, min: minDuration, current: draftDuration }));
    await db.execute({
      sql: `UPDATE booking_drafts SET step = 'confirm', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
      args: [sessionId],
    });
    await reshowConfirmation(chatId, sessionId, r, undefined, lang);
    return true;
  }

  // Apply discount — store on draft
  await db.execute({
    sql: `UPDATE booking_drafts SET discount_code_id = ?, step = 'confirm', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
    args: [Number(dc.id), sessionId],
  });

  // Re-show confirmation with discount
  await reshowConfirmation(chatId, sessionId, r, {
    code: String(dc.code),
    type: String(dc.type),
    value: Number(dc.value),
  }, lang);

  return true;
}

async function reshowConfirmation(
  chatId: string,
  sessionId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  r: any,
  discount?: { code: string; type: string; value: number } | null,
  lang: Lang = 'cs',
): Promise<void> {
  const girlName = String(r.girl_name);
  const date = String(r.date);
  const startTime = String(r.start_time);
  const endTime = String(r.end_time);
  const durationMinutes = Number(r.duration_minutes);

  // Get price
  const priceResult = await db.execute({
    sql: 'SELECT price, night_price FROM pricing_plans WHERE duration = ? AND is_active = 1 LIMIT 1',
    args: [durationMinutes],
  });
  const priceRow = priceResult.rows[0];
  const [sh] = startTime.split(':').map(Number);
  const isNight = sh >= 22 || sh < 6;
  const price = priceRow
    ? (isNight && priceRow.night_price ? Number(priceRow.night_price) : Number(priceRow.price))
    : 0;

  // Get location using the same query as the calendar
  const calGirlsLoc = await getCalendarGirls(date);
  const calGirlLoc = calGirlsLoc.find((g) => g.id === Number(r.girl_id));
  const locNameBack = calGirlLoc?.locationName ?? null;
  const locAddrBack = calGirlLoc?.locationAddress ?? null;
  const location = locNameBack ? (locAddrBack ? `${locNameBack} — ${locAddrBack}` : locNameBack) : null;

  // If no discount passed, check if one was stored
  if (!discount && r.discount_code_id) {
    const dcRes = await db.execute({
      sql: 'SELECT code, type, value FROM discount_codes WHERE id = ? LIMIT 1',
      args: [Number(r.discount_code_id)],
    });
    if (dcRes.rows.length > 0) {
      discount = {
        code: String(dcRes.rows[0].code),
        type: String(dcRes.rows[0].type),
        value: Number(dcRes.rows[0].value),
      };
    }
  }

  await showConfirmation(chatId, sessionId, girlName, date, startTime, endTime, durationMinutes, price, location, discount ?? null, lang);
}

// ---------------------------------------------------------------------------
// Back step — go to previous step
// ---------------------------------------------------------------------------

async function handleBack(
  chatId: string,
  sessionId: string,
  lang: Lang = 'cs',
): Promise<void> {
  const draft = await getDraft(sessionId, chatId);
  if (!draft) {
    await sendMessage(chatId, t(lang, 'flow.draft_expired'));
    return;
  }

  if (draft.step === 'confirm') {
    // Back to time selection (keep duration, reset time)
    await db.execute({
      sql: `UPDATE booking_drafts
            SET step = 'select_time', start_time = NULL, end_time = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE session_id = ?`,
      args: [sessionId],
    });

    const slots = await getAvailableSlots(draft.girlId, draft.date, draft.durationMinutes ?? undefined);
    await offerSlot(chatId, sessionId, draft.girlName, draft.date, slots, 0, lang, draft.girlId);
    return;
  }

  if (draft.step === 'select_time') {
    // Back to duration selection (reset time + duration)
    await db.execute({
      sql: `UPDATE booking_drafts
            SET step = 'select_duration', start_time = NULL, end_time = NULL, duration_minutes = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE session_id = ?`,
      args: [sessionId],
    });

    await showDurationSelection(chatId, sessionId, draft.girlId, draft.girlName, draft.date, draft.clientId, lang);
  }
}

// ---------------------------------------------------------------------------
// Button-driven booking menu — no AI chat, just clicks
// ---------------------------------------------------------------------------

/**
 * Standard girl photo caption — used everywhere for consistency.
 */
export function buildGirlCaption(opts: {
  name: string;
  age: number;
  rating: number | null;
  reviewsCount: number;
  shiftStart: string;
  shiftEnd: string;
  location: string | null;
  isEscort: boolean;
  lang?: Lang;
}): string {
  const { name, age, rating, reviewsCount, shiftStart, shiftEnd, location, isEscort, lang = 'cs' } = opts;
  let caption = `<b>${name}</b>, ${t(lang, 'caption.age', { age })}`;
  if (rating) {
    caption += ` | \u2B50 ${rating}/5`;
    if (reviewsCount > 0) caption += ` (${t(lang, 'caption.reviews', { count: reviewsCount })})`;
  }
  caption += `\n\u{1F7E2} ${shiftStart}–${shiftEnd}`;
  if (isEscort) {
    caption += ` | ${t(lang, 'caption.escort')}`;
  } else if (location) {
    caption += ` | \u{1F4CD} ${location}`;
  }
  return caption;
}

/**
 * Show today's available girls with booking buttons.
 * This is the MAIN entry point — called for /start and all text messages.
 * No AI involved, pure button flow.
 */
export async function showAvailableGirlsMenu(chatId: string, lang: Lang = 'cs'): Promise<void> {
  const today = getPragueToday();
  const todayDate = new Date(today + 'T12:00:00');
  const todayDow = todayDate.getDay(); // 0=Sun
  const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;

  // Collect girl data per day (today → Sunday)
  type DayInfo = { date: string; label: string; girls: { id: number; name: string; shiftStart: string }[] };
  const days: DayInfo[] = [];

  for (let i = 0; i <= daysUntilSunday; i++) {
    const d = new Date(todayDate.getTime() + i * 86400000);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const calGirls = await getCalendarGirls(dateStr);

    // Batch filter: single query set per day instead of per girl
    const withSlots = await filterGirlsWithSlots(calGirls, dateStr);

    if (withSlots.length > 0) {
      days.push({
        date: dateStr,
        label: formatDate(dateStr, lang),
        girls: withSlots.map(g => ({ id: g.id, name: g.name, shiftStart: g.shiftStart! })),
      });
    }
  }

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

async function handleDayDetailCallback(
  chatId: string,
  date: string,
  lang: Lang = 'cs',
): Promise<void> {
  const calGirls = await getCalendarGirls(date);

  // Batch filter: single query set instead of per girl
  const withSlots = await filterGirlsWithSlots(calGirls, date);

  if (withSlots.length === 0) {
    await sendMessage(chatId, t(lang, 'error.no_slots_day', { date: formatDate(date, lang) }));
    return;
  }

  // Split into morning (shift start < 14:00) and afternoon (>= 14:00)
  const morning = withSlots.filter(g => {
    const h = parseInt(g.shiftStart!.split(':')[0], 10);
    return h < 14;
  });
  const afternoon = withSlots.filter(g => {
    const h = parseInt(g.shiftStart!.split(':')[0], 10);
    return h >= 14;
  });

  let text = `<b>${formatDate(date, lang)}</b>\n`;
  if (morning.length > 0) {
    text += `\n\u2600\uFE0F <b>${t(lang, 'shift.morning')}:</b>\n`;
    text += morning.map(g => `  \u2192 ${g.name} (${g.shiftStart}\u2013${g.shiftEnd})`).join('\n');
  }
  if (afternoon.length > 0) {
    text += `\n\u{1F319} <b>${t(lang, 'shift.afternoon')}:</b>\n`;
    text += afternoon.map(g => `  \u2192 ${g.name} (${g.shiftStart}\u2013${g.shiftEnd})`).join('\n');
  }

  // Buttons: girl name, 2 per row. Callback includes date to skip date selection.
  const allGirls = [...morning, ...afternoon];
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < allGirls.length; i += 2) {
    const row: Array<{ text: string; callback_data: string }> = [
      { text: allGirls[i].name, callback_data: `bk_girl_date:${allGirls[i].id}:${date}` },
    ];
    if (i + 1 < allGirls.length) {
      row.push({ text: allGirls[i + 1].name, callback_data: `bk_girl_date:${allGirls[i + 1].id}:${date}` });
    }
    buttons.push(row);
  }
  buttons.push([{ text: t(lang, 'btn.back'), callback_data: 'bk_week_menu' }]);

  await sendMessage(chatId, text, {
    replyMarkup: { inline_keyboard: buttons },
  });
}

/**
 * Girl selected via button → show available dates this week.
 */
export async function handleGirlSelectedCallback(
  chatId: string,
  girlId: number,
  lang: Lang = 'cs',
): Promise<void> {
  const girlResult = await db.execute({
    sql: "SELECT id, name FROM girls WHERE id = ? AND status = 'active' LIMIT 1",
    args: [girlId],
  });
  if (girlResult.rows.length === 0) {
    await sendMessage(chatId, t(lang, 'flow.girl_not_found_short'));
    return;
  }
  const girlName = String(girlResult.rows[0].name);

  const today = getPragueToday();
  const todayDate = new Date(today + 'T12:00:00');
  const dates: { date: string; label: string; shift: string }[] = [];

  // Only offer dates within the current schedule week (through Sunday).
  // Schedules are activated by cron on Sunday night for the next week,
  // so showing dates beyond Sunday would repeat the old weekly pattern.
  const todayDow = todayDate.getDay(); // 0=Sun, 1=Mon, ...
  const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;

  for (let i = 0; i <= daysUntilSunday; i++) {
    const d = new Date(todayDate.getTime() + i * 86400000);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const calGirls = await getCalendarGirls(dateStr);
    const girl = calGirls.find((g) => g.id === girlId);
    if (girl?.isWorking && girl.shiftStart && girl.shiftEnd) {
      const slots = await getAvailableSlots(girlId, dateStr);
      if (slots.length > 0) {
        dates.push({
          date: dateStr,
          label: formatDate(dateStr, lang),
          shift: `${girl.shiftStart}–${girl.shiftEnd}`,
        });
      }
    }
  }

  if (dates.length === 0) {
    await sendMessage(chatId, t(lang, 'flow.no_dates_this_week', { name: girlName }));
    return;
  }

  // Only 1 available date → skip date selection, go to duration selection
  if (dates.length === 1) {
    await handleDateSelectedCallback(chatId, girlId, dates[0].date, lang);
    return;
  }

  const keyboard = dates.map((d) => [{
    text: `${d.label} (${d.shift})`,
    callback_data: `bk_date:${girlId}:${d.date}`,
  }]);
  keyboard.push([{ text: t(lang, 'btn.cancel_short'), callback_data: 'bk_cancel_pre' }]);

  await sendMessage(chatId, `<b>${girlName}</b> \u2014 ${t(lang, 'flow.select_day')}`, {
    replyMarkup: { inline_keyboard: keyboard },
  });
}

/**
 * Date selected via button → start booking flow (duration selection first, then time).
 */
export async function handleDateSelectedCallback(
  chatId: string,
  girlId: number,
  date: string,
  lang: Lang = 'cs',
): Promise<void> {
  const ctx = await buildClientContext(chatId, null);

  if (!ctx.isRegistered || !ctx.clientId) {
    // Expire any existing registration drafts for this chat (prevent orphans)
    await db.execute({
      sql: `UPDATE booking_drafts SET expires_at = datetime('now', '-1 second')
            WHERE telegram_chat_id = ? AND step IN ('awaiting_name', 'awaiting_phone')
              AND is_converted = 0 AND expires_at > datetime('now')`,
      args: [chatId],
    });
    // Store intent so after registration we can continue
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const sessionId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await db.execute({
      sql: `INSERT INTO booking_drafts
              (telegram_chat_id, girl_id, date, channel, session_id, step, expires_at)
            VALUES (?, ?, ?, 'telegram', ?, 'awaiting_name', ?)`,
      args: [chatId, girlId, date, sessionId, expiresAt],
    });
    await sendMessage(chatId, t(lang, 'flow.first_visit_name'));
    return;
  }

  try {
    await startBookingFlow(chatId, ctx, girlId, date, lang);
  } catch (error) {
    await sendMessage(chatId,
      error instanceof Error ? error.message : t(lang, 'flow.error_generic'),
    );
  }
}

/**
 * Handle text message when user is in "awaiting_name" registration step.
 * Returns true if handled (user was in registration flow).
 */
export async function handlePendingRegistration(
  chatId: string,
  text: string,
  lang: Lang = 'cs',
): Promise<boolean> {
  const pending = await db.execute({
    sql: `SELECT id, girl_id, date FROM booking_drafts
          WHERE telegram_chat_id = ? AND step = 'awaiting_name'
            AND is_converted = 0 AND expires_at > datetime('now')
          ORDER BY created_at DESC LIMIT 1`,
    args: [chatId],
  });

  if (pending.rows.length === 0) return false;

  const row = pending.rows[0];
  const draftId = Number(row.id);
  const girlId = Number(row.girl_id);
  const date = String(row.date);
  const nickname = text.trim();

  if (nickname.length < 2 || nickname.startsWith('/')) {
    await sendMessage(chatId, t(lang, 'flow.name_too_short'));
    return true;
  }

  // Register client (retry on client_number collision due to UNIQUE constraint)
  const { randomBytes } = await import('crypto');
  const deepLinkToken = randomBytes(8).toString('hex');

  let result;
  for (let attempt = 0; attempt < 3; attempt++) {
    const maxRes = await db.execute(
      "SELECT MAX(CAST(REPLACE(client_number, 'LG-', '') AS INTEGER)) AS mx FROM booking_clients WHERE client_number LIKE 'LG-%'",
    );
    const maxNum = Number(maxRes.rows[0]?.mx ?? 0);
    const clientNumber = `LG-${maxNum + 1}`;
    try {
      result = await db.execute({
        sql: `INSERT INTO booking_clients
                (client_number, nickname, telegram_id, telegram_id_encrypted, telegram_id_hmac,
                 source, trust_level, total_visits, language, deep_link_token, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, 'telegram', 'new', 0, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        args: [clientNumber, nickname, chatId, safeEncrypt(chatId), hashForSearch(chatId), lang, deepLinkToken],
      });
      break; // success
    } catch (e) {
      if (attempt === 2) throw e; // exhausted retries
      console.warn(`[booking-flow] client_number collision (${clientNumber}), retrying...`);
    }
  }
  if (!result) throw new Error('Failed to create client');

  const clientId = Number(result.lastInsertRowid);

  // Create telegram_users record (plaintext + encrypted + HMAC)
  await db.execute({
    sql: `INSERT OR IGNORE INTO telegram_users
            (telegram_user_id, client_id, chat_id, is_active, activated_at,
             telegram_user_id_encrypted, telegram_user_id_hmac, chat_id_encrypted, chat_id_hmac)
          VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, ?, ?, ?, ?)`,
    args: [
      chatId, clientId, chatId,
      safeEncrypt(chatId), hashForSearch(chatId),
      safeEncrypt(chatId), hashForSearch(chatId),
    ],
  });

  // Create client_contacts record for telegram channel
  await db.execute({
    sql: `INSERT OR IGNORE INTO client_contacts
            (client_id, channel, value_encrypted, is_primary, verified)
          VALUES (?, 'telegram', ?, 1, 1)`,
    args: [clientId, safeEncrypt(chatId)],
  });

  // Transition to awaiting_phone step (keep draft alive for phone collection)
  await db.execute({
    sql: `UPDATE booking_drafts SET step = 'awaiting_phone', client_id = ? WHERE id = ?`,
    args: [clientId, draftId],
  });

  await sendMessage(chatId, t(lang, 'flow.welcome', { name: nickname }));

  // Ask for phone number with contact share button
  await sendMessage(chatId, t(lang, 'flow.ask_phone'), {
    replyMarkup: {
      keyboard: [
        [{ text: t(lang, 'btn.share_phone'), request_contact: true }],
        [{ text: t(lang, 'btn.skip_phone') }],
      ],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });

  return true;
}

/**
 * Handle phone number input (contact share or typed text) when user is in "awaiting_phone" step.
 * Returns true if handled.
 */
export async function handlePendingPhone(
  chatId: string,
  phone: string | null,
  lang: Lang = 'cs',
): Promise<boolean> {
  const pending = await db.execute({
    sql: `SELECT id, client_id, girl_id, date FROM booking_drafts
          WHERE telegram_chat_id = ? AND step = 'awaiting_phone'
            AND is_converted = 0 AND expires_at > datetime('now')
          ORDER BY created_at DESC LIMIT 1`,
    args: [chatId],
  });

  if (pending.rows.length === 0) return false;

  const row = pending.rows[0];
  const draftId = Number(row.id);
  const clientId = Number(row.client_id);
  const girlId = Number(row.girl_id);
  const date = String(row.date);

  // Save phone to client_contacts if provided
  if (phone) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO client_contacts
              (client_id, channel, value_encrypted, is_primary, verified)
            VALUES (?, 'phone', ?, 0, 1)`,
      args: [clientId, safeEncrypt(phone)],
    });
  }

  // Expire the draft
  await db.execute({
    sql: `UPDATE booking_drafts SET expires_at = datetime('now') WHERE id = ?`,
    args: [draftId],
  });

  // Remove reply keyboard and confirm
  const confirmMsg = phone
    ? t(lang, 'flow.phone_saved')
    : t(lang, 'flow.phone_skipped');
  await sendMessage(chatId, confirmMsg, {
    replyMarkup: { remove_keyboard: true },
  });

  // Continue with booking
  const ctx = await buildClientContext(chatId, null);
  try {
    await startBookingFlow(chatId, ctx, girlId, date, lang);
  } catch (error) {
    await sendMessage(chatId, error instanceof Error ? error.message : t(lang, 'flow.error_generic'));
  }

  return true;
}

// ---------------------------------------------------------------------------
// Main callback router — called from telegram-bot.ts
// ---------------------------------------------------------------------------

/**
 * Returns true if the callback data is a booking flow callback and was handled.
 */
export async function handleBookingCallback(
  chatId: string,
  callbackData: string,
  lang: Lang = 'cs',
  msgId?: number,
): Promise<boolean> {
  // bk_day:{YYYY-MM-DD} — day selected from week overview
  if (callbackData.startsWith('bk_day:')) {
    const date = callbackData.slice(7);
    await handleDayDetailCallback(chatId, date, lang);
    return true;
  }

  // bk_girl_date:{girlId}:{YYYY-MM-DD} — girl+date selected, skip date selection
  if (callbackData.startsWith('bk_girl_date:')) {
    const parts = callbackData.split(':');
    if (parts.length >= 3) {
      const girlId = parseInt(parts[1], 10);
      const date = parts[2];
      await handleDateSelectedCallback(chatId, girlId, date, lang);
      return true;
    }
  }

  // bk_week_menu — back to week overview
  if (callbackData === 'bk_week_menu') {
    await showAvailableGirlsMenu(chatId, lang);
    return true;
  }

  // bk_girl:{girlId} — girl selected from menu
  if (callbackData.startsWith('bk_girl:')) {
    const girlId = parseInt(callbackData.slice(8), 10);
    await handleGirlSelectedCallback(chatId, girlId, lang);
    return true;
  }

  // bk_date:{girlId}:{YYYY-MM-DD} — date selected
  if (callbackData.startsWith('bk_date:')) {
    const parts = callbackData.split(':');
    if (parts.length >= 3) {
      const girlId = parseInt(parts[1], 10);
      const date = parts[2];
      await handleDateSelectedCallback(chatId, girlId, date, lang);
      return true;
    }
  }

  // bk_interest:{girlId}:{date} — register interest in a girl/date combo
  if (callbackData.startsWith('bk_interest:')) {
    const parts = callbackData.split(':');
    if (parts.length >= 3) {
      const girlId = parseInt(parts[1], 10);
      const date = parts[2];
      await handleInterestRegistration(chatId, girlId, date, lang);
      return true;
    }
  }

  // bk_my_bookings — show client's active bookings
  if (callbackData === 'bk_my_bookings') {
    await handleMyBookings(chatId, lang);
    return true;
  }

  // bk_cancel_pre — cancel before draft
  if (callbackData === 'bk_cancel_pre') {
    await sendMessage(chatId, t(lang, 'flow.cancelled_pre'));
    return true;
  }

  // bk_time:{sessionId}:{HH:MM}
  if (callbackData.startsWith('bk_time:')) {
    const parts = callbackData.split(':');
    // bk_time : sessionId : HH : MM
    if (parts.length >= 4) {
      const sessionId = parts[1];
      const time = `${parts[2]}:${parts[3]}`;
      await handleTimeSelected(chatId, sessionId, time, lang);
      return true;
    }
  }

  // bk_slot_yes:{sessionId}:{HH}:{MM} — accept offered slot → go to confirmation
  if (callbackData.startsWith('bk_slot_yes:')) {
    const parts = callbackData.split(':');
    if (parts.length >= 4) {
      const sessionId = parts[1];
      const time = `${parts[2]}:${parts[3]}`;
      const draft = await getDraft(sessionId, chatId);
      if (!draft) {
        await sendMessage(chatId, t(lang, 'flow.draft_expired'));
        return true;
      }
      // Deduplicate: ignore if step already advanced
      if (draft.step !== 'select_time') return true;
      // Duration was already chosen — compute end_time and go to confirmation
      const durationMinutes = draft.durationMinutes ?? 30;
      const endTime = addMinutes(time, durationMinutes);
      // Get price
      const priceResult = await db.execute({
        sql: 'SELECT price, night_price FROM pricing_plans WHERE duration = ? AND is_active = 1 LIMIT 1',
        args: [durationMinutes],
      });
      const priceRow = priceResult.rows[0];
      const [sh] = time.split(':').map(Number);
      const isNight = sh >= 22 || sh < 6;
      const price = priceRow
        ? (isNight && priceRow.night_price ? Number(priceRow.night_price) : Number(priceRow.price))
        : 0;
      // Update draft with time and advance to confirm
      await db.execute({
        sql: `UPDATE booking_drafts
              SET start_time = ?, end_time = ?, step = 'confirm', updated_at = CURRENT_TIMESTAMP
              WHERE session_id = ?`,
        args: [time, endTime, sessionId],
      });
      // Get location
      const calGirls = await getCalendarGirls(draft.date);
      const calGirl = calGirls.find((g) => g.id === draft.girlId);
      const locationName = calGirl?.locationName ?? null;
      const locationAddress = calGirl?.locationAddress ?? null;
      const location = locationName
        ? (locationAddress ? `${locationName} — ${locationAddress}` : locationName)
        : null;
      await showConfirmation(chatId, sessionId, draft.girlName, draft.date, time, endTime, durationMinutes, price, location, null, lang);
      return true;
    }
  }

  // bk_slot_no:{sessionId}:{HH}:{MM} — reject slot, offer next
  if (callbackData.startsWith('bk_slot_no:')) {
    const parts = callbackData.split(':');
    if (parts.length >= 4) {
      const sessionId = parts[1];
      const rejectedTime = `${parts[2]}:${parts[3]}`;
      const draft = await getDraft(sessionId, chatId);
      if (!draft) {
        await sendMessage(chatId, t(lang, 'flow.draft_expired'));
        return true;
      }
      if (draft.step !== 'select_time') return true;
      // Clear start_time/end_time so the draft doesn't block its own slot
      await db.execute({
        sql: `UPDATE booking_drafts SET start_time = NULL, end_time = NULL, updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
        args: [sessionId],
      }).catch(() => {});
      // Re-fetch fresh slots filtered by stored duration
      const duration = draft.durationMinutes ?? 60;
      const slots = await getAvailableSlots(draft.girlId, draft.date, duration);
      // Skip to the first slot AFTER the rejected booking would end + break
      // e.g., reject 10:00 for 60min → next at 11:15 (10:00 + 60 + 15min break)
      const [rh, rm] = rejectedTime.split(':').map(Number);
      const idealNextMin = rh * 60 + rm + duration + BREAK_MINUTES;
      const idealNext = `${String(Math.floor(idealNextMin / 60)).padStart(2, '0')}:${String(idealNextMin % 60).padStart(2, '0')}`;
      const nextIndex = slots.findIndex((s) => s >= idealNext);
      await offerSlot(chatId, sessionId, draft.girlName, draft.date, slots, nextIndex >= 0 ? nextIndex : slots.length, lang, draft.girlId, msgId);
      return true;
    }
  }

  // bk_dur:{sessionId}:{minutes} — duration selected, now offer time slots
  if (callbackData.startsWith('bk_dur:')) {
    const parts = callbackData.split(':');
    if (parts.length >= 3) {
      const sessionId = parts[1];
      const minutes = parseInt(parts[2], 10);
      const draft = await getDraft(sessionId, chatId);
      if (!draft) {
        await sendMessage(chatId, t(lang, 'flow.draft_expired'));
        return true;
      }
      // Deduplicate: ignore if step already advanced
      if (draft.step !== 'select_duration') return true;
      // Save duration and advance to select_time
      await db.execute({
        sql: `UPDATE booking_drafts SET duration_minutes = ?, step = 'select_time', updated_at = CURRENT_TIMESTAMP WHERE session_id = ?`,
        args: [minutes, sessionId],
      });
      // Get slots filtered by chosen duration
      const slots = await getAvailableSlots(draft.girlId, draft.date, minutes);
      if (slots.length === 0) {
        await sendMessage(chatId, t(lang, 'flow.no_more_slots', { name: draft.girlName }), {
          replyMarkup: {
            inline_keyboard: [[
              { text: t(lang, 'btn.notify_me'), callback_data: `bk_interest:${draft.girlId}:${draft.date}` },
            ]],
          },
        });
        await expireDraft(sessionId);
        return true;
      }
      await offerSlot(chatId, sessionId, draft.girlName, draft.date, slots, 0, lang, draft.girlId);
      return true;
    }
  }

  // bk_promo:{sessionId} — enter promo code
  if (callbackData.startsWith('bk_promo:')) {
    const sessionId = callbackData.slice(9);
    await handlePromoPrompt(chatId, sessionId, lang);
    return true;
  }

  // bk_ok:{sessionId}
  if (callbackData.startsWith('bk_ok:')) {
    const sessionId = callbackData.slice(6);
    await handleConfirm(chatId, sessionId, lang);
    return true;
  }

  // bk_cancel:{sessionId}
  if (callbackData.startsWith('bk_cancel:')) {
    const sessionId = callbackData.slice(10);
    await handleCancel(chatId, sessionId, lang);
    return true;
  }

  // bk_back:{sessionId}
  if (callbackData.startsWith('bk_back:')) {
    const sessionId = callbackData.slice(8);
    await handleBack(chatId, sessionId, lang);
    return true;
  }

  // bk_remind_ok:{bookingId} — client confirms attendance
  if (callbackData.startsWith('bk_remind_ok:')) {
    const bookingId = parseInt(callbackData.slice(13), 10);
    await handleClientConfirm(chatId, bookingId, lang);
    return true;
  }

  // bk_remind_cancel:{bookingId} — client cancels
  if (callbackData.startsWith('bk_remind_cancel:')) {
    const bookingId = parseInt(callbackData.slice(17), 10);
    await handleClientCancel(chatId, bookingId, lang);
    return true;
  }

  // bk_girl_arrived:{bookingId} — girl confirms client arrived
  if (callbackData.startsWith('bk_girl_arrived:')) {
    const bookingId = parseInt(callbackData.slice(16), 10);
    await handleGirlArrived(chatId, bookingId, true);
    return true;
  }

  // bk_girl_noshow:{bookingId} — girl reports client no-show
  if (callbackData.startsWith('bk_girl_noshow:')) {
    const bookingId = parseInt(callbackData.slice(15), 10);
    await handleGirlArrived(chatId, bookingId, false);
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// My bookings — show client's active reservations with cancel buttons
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Girl arrival confirmation via Telegram
// ---------------------------------------------------------------------------

async function handleGirlArrived(chatId: string, bookingId: number, arrived: boolean): Promise<void> {
  // Verify this chat belongs to the girl assigned to this booking
  const result = await db.execute({
    sql: `SELECT b.id, b.status, b.girl_id, b.client_id, b.date, b.start_time,
                 b.price, b.discount_amount, b.discount_reason,
                 g.name AS girl_name,
                 bc.nickname AS client_nickname,
                 tl.chat_id AS girl_chat_id,
                 tl.telegram_lang AS girl_lang
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          LEFT JOIN booking_clients bc ON bc.id = b.client_id
          LEFT JOIN telegram_links tl ON tl.girl_id = b.girl_id AND tl.is_active = 1
          WHERE b.id = ?`,
    args: [bookingId],
  });

  if (result.rows.length === 0) {
    await sendMessage(chatId, 'Rezervace nenalezena.');
    return;
  }

  const booking = result.rows[0];
  const girlChatId = booking.girl_chat_id ? String(booking.girl_chat_id) : null;
  const girlLang = (booking.girl_lang === 'en' || booking.girl_lang === 'uk' ? String(booking.girl_lang) : 'cs') as Lang;

  // Security: only the assigned girl can confirm
  if (girlChatId !== chatId) {
    await sendMessage(chatId, t(girlLang, 'girl.arrival_not_found'));
    return;
  }

  const status = String(booking.status);
  if (status !== 'confirmed' && status !== 'pending' && status !== 'in_progress') {
    await sendMessage(chatId, t(girlLang, 'girl.arrival_already'));
    return;
  }

  const clientNickname = booking.client_nickname ? String(booking.client_nickname) : 'Klient';

  if (arrived) {
    // Client arrived — mark booking as in_progress
    await db.execute({
      sql: `UPDATE bookings_v2 SET status = 'in_progress', girl_confirmed_arrival = 1,
                                    girl_confirmed_arrival_at = CURRENT_TIMESTAMP,
                                    updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [bookingId],
    });

    // Increment client total_visits
    if (booking.client_id) {
      await db.execute({
        sql: 'UPDATE booking_clients SET total_visits = total_visits + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        args: [Number(booking.client_id)],
      });
    }

    await sendMessage(chatId, t(girlLang, 'girl.arrived_ok', { client: clientNickname }));

    // Show daily bonus discount to girl
    if (booking.discount_reason === 'daily_bonus' && Number(booking.discount_amount) > 0) {
      await sendMessage(chatId, `🎉 <b>DENNI SLEVA -${Number(booking.discount_amount)} Kc</b>\nKlient ${clientNickname} dostal nahodnou denni slevu. Cena: ${Number(booking.price)} Kc.`, { parseMode: 'HTML' });
    }

    // Check loyalty discount — notify girl if applicable
    if (booking.client_id) {
      try {
        const clientStats = await db.execute({
          sql: 'SELECT total_visits FROM booking_clients WHERE id = ?',
          args: [Number(booking.client_id)],
        });
        if (clientStats.rows.length > 0) {
          const visits = Number(clientStats.rows[0].total_visits);
          const { checkLoyaltyDiscount } = await import('@/lib/booking-loyalty');
          const discount = checkLoyaltyDiscount(visits);
          if (discount.eligible) {
            // Notify girl about discount
            await sendMessage(chatId, [
              `💰 <b>SLEVA ${discount.amount} Kc</b>`,
              discount.visitNumber === 1
                ? `Klient ${clientNickname} je tu poprve — sleva ${discount.amount} Kc na tuto navstevu.`
                : `Klient ${clientNickname} ma ${discount.visitNumber}. navstevu — sleva ${discount.amount} Kc.`,
            ].join('\n'), { parseMode: 'HTML' });

            // Add note to booking
            await db.execute({
              sql: `UPDATE bookings_v2 SET notes = COALESCE(notes, '') || ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
              args: [
                `\n💰 SLEVA ${discount.amount} Kc (${discount.visitNumber}. navsteva)`,
                bookingId,
              ],
            });
          }
        }
      } catch (e) {
        console.error('[loyalty] Failed to check/notify discount:', e);
      }
    }

    // Update GCal event with 👍
    try {
      const gcalRes = await db.execute({
        sql: `SELECT google_event_id, google_calendar_id FROM bookings_v2 WHERE id = ?`,
        args: [bookingId],
      });
      const gcalRow = gcalRes.rows[0];
      if (gcalRow?.google_event_id) {
        const { getValidAccessTokenByGirl, updateCalendarEvent, getGirlCalendarId } = await import('@/lib/gcal');
        const token = await getValidAccessTokenByGirl(Number(booking.girl_id));
        if (token) {
          const calId = gcalRow.google_calendar_id ? String(gcalRow.google_calendar_id) : await getGirlCalendarId(Number(booking.girl_id));
          await updateCalendarEvent(token, String(gcalRow.google_event_id), {
            summary: `👍 ${clientNickname}`,
          }, calId);
        }
      }
    } catch (e) {
      console.error(`[gcal] Failed to update event with 👍:`, e);
    }

    logAudit({
      bookingId,
      action: 'booking.girl_confirmed_arrival',
      actorType: 'girl',
      entityType: 'booking',
      entityId: bookingId,
      details: { chatId, clientNickname },
    }).catch(() => {});
  } else {
    // Client no-show — mark and notify managers
    await db.execute({
      sql: `UPDATE bookings_v2 SET status = 'no_show',
                                    girl_confirmed_arrival = 0,
                                    girl_confirmed_arrival_at = CURRENT_TIMESTAMP,
                                    updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [bookingId],
    });

    // Increment client no_show_count
    if (booking.client_id) {
      await db.execute({
        sql: 'UPDATE booking_clients SET no_show_count = no_show_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        args: [Number(booking.client_id)],
      });
    }

    await sendMessage(chatId, t(girlLang, 'girl.noshow_ok', { client: clientNickname }));

    // Update GCal event with 👎
    try {
      const gcalRes = await db.execute({
        sql: `SELECT google_event_id, google_calendar_id FROM bookings_v2 WHERE id = ?`,
        args: [bookingId],
      });
      const gcalRow = gcalRes.rows[0];
      if (gcalRow?.google_event_id) {
        const { getValidAccessTokenByGirl, updateCalendarEvent, getGirlCalendarId } = await import('@/lib/gcal');
        const token = await getValidAccessTokenByGirl(Number(booking.girl_id));
        if (token) {
          const calId = gcalRow.google_calendar_id ? String(gcalRow.google_calendar_id) : await getGirlCalendarId(Number(booking.girl_id));
          await updateCalendarEvent(token, String(gcalRow.google_event_id), {
            summary: `👎 ${clientNickname}`,
          }, calId);
        }
      }
    } catch (e) {
      console.error(`[gcal] Failed to update event with 👎:`, e);
    }

    // Notify managers about no-show
    const girlName = String(booking.girl_name);
    const startTime = String(booking.start_time).substring(0, 5);
    const noShowMsg = [
      `\u274C <b>Klient neprisel!</b>`,
      '',
      `\u{1F464} ${clientNickname}`,
      `\u{1F469} ${girlName}`,
      `\u23F0 ${startTime}`,
      '',
      `Divka potvrdila ze klient nedorazil.`,
    ].join('\n');

    const staff = await db.execute({
      sql: `SELECT telegram_chat_id FROM users
            WHERE role IN ('manager', 'admin') AND is_active = 1 AND telegram_chat_id IS NOT NULL`,
      args: [],
    });
    for (const op of staff.rows) {
      sendMessage(String(op.telegram_chat_id), noShowMsg).catch(() => {});
    }

    logAudit({
      bookingId,
      action: 'booking.girl_confirmed_noshow',
      actorType: 'girl',
      entityType: 'booking',
      entityId: bookingId,
      details: { chatId, clientNickname },
    }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// My bookings — show client's active reservations with cancel buttons
// ---------------------------------------------------------------------------

async function handleMyBookings(chatId: string, lang: Lang = 'cs'): Promise<void> {
  const today = getPragueToday();

  const result = await db.execute({
    sql: `SELECT b.id, b.date, b.start_time, b.end_time, b.status,
                 g.name AS girl_name
          FROM bookings_v2 b
          JOIN booking_clients bc ON bc.id = b.client_id
          JOIN girls g ON g.id = b.girl_id
          WHERE bc.telegram_id = ?
            AND b.status IN ('pending', 'confirmed')
            AND b.date >= ?
          ORDER BY b.date ASC, b.start_time ASC`,
    args: [chatId, today],
  });

  if (result.rows.length === 0) {
    await sendMessage(chatId, t(lang, 'bookings.none'));
    return;
  }

  // Send each booking as a message with cancel button
  for (const row of result.rows) {
    const bookingId = Number(row.id);
    const girlName = String(row.girl_name);
    const date = String(row.date);
    const startTime = String(row.start_time).substring(0, 5);
    const endTime = String(row.end_time).substring(0, 5);
    const status = String(row.status);

    const statusEmoji = status === 'confirmed' ? '✅' : '⏳';
    const statusLabel = status === 'confirmed'
      ? t(lang, 'status.confirmed')
      : t(lang, 'status.pending');

    const text = [
      `${statusEmoji} <b>${girlName}</b>`,
      `📅 ${formatDate(date, lang)}`,
      `⏰ ${startTime}–${endTime}`,
      `${t(lang, 'bookings.status')}: ${statusLabel}`,
    ].join('\n');

    await sendMessage(chatId, text, {
      replyMarkup: {
        inline_keyboard: [[
          { text: `❌ ${t(lang, 'btn.cancel_booking')}`, callback_data: `bk_remind_cancel:${bookingId}` },
        ]],
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Client self-confirm / cancel (for pending bookings)
// ---------------------------------------------------------------------------

async function handleClientConfirm(chatId: string, bookingId: number, lang: Lang = 'cs'): Promise<void> {
  const result = await db.execute({
    sql: `SELECT b.id, b.status, b.date, b.start_time, b.end_time,
                 b.confirmation_step, b.needs_confirmation,
                 g.name AS girl_name, bc.telegram_id
          FROM bookings_v2 b
          JOIN girls g ON g.id = b.girl_id
          JOIN booking_clients bc ON bc.id = b.client_id
          WHERE b.id = ? AND bc.telegram_id = ?`,
    args: [bookingId, chatId],
  });

  if (result.rows.length === 0) {
    await sendMessage(chatId, t(lang, 'confirm.not_found'));
    return;
  }

  const booking = result.rows[0];
  const bookingStatus = String(booking.status);
  const step = Number(booking.confirmation_step) || 0;
  const needsConfirmation = Number(booking.needs_confirmation) || 0;
  const startTime = String(booking.start_time).substring(0, 5);
  const endTime = String(booking.end_time).substring(0, 5);
  const girlName = String(booking.girl_name);
  const dateStr = formatDate(String(booking.date), lang);

  // Regular client 1h reminder confirmation (confirmed booking, needs_confirmation=0, step=1)
  if (bookingStatus === 'confirmed' && !needsConfirmation && step === 1) {
    await db.execute({
      sql: `UPDATE bookings_v2 SET confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [bookingId],
    });
    await sendMessage(chatId,
      `\u2705 <b>${girlName}</b>, ${dateStr}, ${startTime}\u2013${endTime} \u2014 ${t(lang, 'confirm.success')}`
    );
    logAudit({
      bookingId,
      action: 'booking.regular_client_confirm_1h',
      actorType: 'bot',
      entityType: 'booking',
      entityId: bookingId,
      details: { chatId, source: 'regular_1h_reminder' },
    }).catch(() => {});
    return;
  }

  if (bookingStatus !== 'pending') {
    // Clean up stale confirmation flags for already-confirmed bookings
    if (needsConfirmation) {
      await db.execute({
        sql: `UPDATE bookings_v2 SET needs_confirmation = 0, confirmation_step = 4,
              updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        args: [bookingId],
      });
    }
    const label = bookingStatus === 'confirmed' ? t(lang, 'status.already_confirmed') : t(lang, 'status.not_active');
    await sendMessage(chatId, t(lang, 'status.booking_is', { label }));
    return;
  }

  // Two-step confirmation flow for new clients
  if (needsConfirmation && step === 1) {
    // First confirmation (2h before) → step=2, stay pending
    await db.execute({
      sql: `UPDATE bookings_v2 SET confirmation_step = 2, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending' AND confirmation_step = 1`,
      args: [bookingId],
    });

    await sendMessage(chatId,
      `\u2705 <b>${girlName}</b>, ${dateStr}, ${startTime}–${endTime}\n\n${t(lang, 'confirm.first_ok')}`
    );

    logAudit({
      bookingId,
      action: 'booking.client_confirm_step1',
      actorType: 'bot',
      entityType: 'booking',
      entityId: bookingId,
      details: { chatId, step: '1→2' },
    }).catch(() => {});
    return;
  }

  if (needsConfirmation && step === 3) {
    // Second confirmation (1h before) → step=4, status=confirmed
    await db.execute({
      sql: `UPDATE bookings_v2 SET confirmation_step = 4, status = 'confirmed',
                                    confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending' AND confirmation_step = 3`,
      args: [bookingId],
    });

    await sendMessage(chatId,
      `\u2705 <b>${girlName}</b>, ${dateStr}, ${startTime}–${endTime} — ${t(lang, 'confirm.success')}`
    );

    logAudit({
      bookingId,
      action: 'booking.client_confirm_step2',
      actorType: 'bot',
      entityType: 'booking',
      entityId: bookingId,
      details: { chatId, step: '3→4' },
    }).catch(() => {});
    return;
  }

  // Guard: new-client booking still awaiting two-step confirmation flow (step 0 or 2)
  // Do NOT let antispam reminder bypass the proper confirmation steps
  if (needsConfirmation && (step === 0 || step === 2)) {
    await sendMessage(chatId,
      `👍 <b>${girlName}</b>, ${dateStr}, ${startTime}–${endTime}\n\n${t(lang, 'confirm.awaiting_step')}`
    );
    logAudit({
      bookingId,
      action: 'booking.client_confirm_blocked',
      actorType: 'bot',
      entityType: 'booking',
      entityId: bookingId,
      details: { chatId, step, reason: 'needs_confirmation_not_ready' },
    }).catch(() => {});
    return;
  }

  // Standard confirmation (non-new-client or legacy bookings)
  await db.execute({
    sql: `UPDATE bookings_v2 SET status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP,
                                  updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'`,
    args: [bookingId],
  });

  await sendMessage(chatId,
    `\u2705 <b>${girlName}</b>, ${dateStr}, ${startTime}–${endTime} — ${t(lang, 'confirm.success')}`
  );

  logAudit({
    bookingId,
    action: 'booking.client_confirm',
    actorType: 'bot',
    entityType: 'booking',
    entityId: bookingId,
    details: { chatId, source: 'client_self_confirm' },
  }).catch(() => {});
}

async function handleClientCancel(chatId: string, bookingId: number, lang: Lang = 'cs'): Promise<void> {
  const result = await db.execute({
    sql: `SELECT b.id, b.status, b.girl_id, b.date, b.start_time, b.end_time,
                 g.name AS girl_name, bc.telegram_id
          FROM bookings_v2 b
          JOIN booking_clients bc ON bc.id = b.client_id
          JOIN girls g ON g.id = b.girl_id
          WHERE b.id = ? AND bc.telegram_id = ?`,
    args: [bookingId, chatId],
  });

  if (result.rows.length === 0) {
    await sendMessage(chatId, t(lang, 'confirm.not_found'));
    return;
  }

  const booking = result.rows[0];
  const status = String(booking.status);
  if (status !== 'pending' && status !== 'confirmed') {
    await sendMessage(chatId, t(lang, 'status.booking_is', { label: t(lang, 'status.not_active') }));
    return;
  }

  await db.execute({
    sql: `UPDATE bookings_v2 SET status = 'cancelled_client',
          cancel_reason = 'Klient zrusil pres Telegram',
          cancel_reason_encrypted = ?,
          girl_arrival_sent = 1, arrival_reminder_sent = 2,
          cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status IN ('pending', 'confirmed')`,
    args: [safeEncrypt('Klient zrusil pres Telegram'), bookingId],
  });

  // Release slot lock
  await db.execute({
    sql: 'DELETE FROM slot_locks WHERE locked_by = ?',
    args: [`booking:${bookingId}`],
  }).catch(() => {});

  // Remove from Google Calendar
  import('../gcal').then(({ removeBookingFromGCal }) => {
    removeBookingFromGCal(bookingId).catch(() => {});
  }).catch(() => {});

  await sendMessage(chatId, t(lang, 'cancel.client_done'));

  logAudit({
    bookingId,
    action: 'booking.client_cancel',
    actorType: 'bot',
    entityType: 'booking',
    entityId: bookingId,
    details: { chatId, source: 'client_self_cancel' },
  }).catch(() => {});

  // Ask for cancellation reason + set awaiting state (5 min timeout)
  await sendMessage(chatId, t(lang, 'cancel.ask_reason'));
  await db.execute({
    sql: `INSERT OR REPLACE INTO telegram_state (chat_id, state, state_data, expires_at)
          VALUES (?, 'awaiting_cancel_reason', ?, datetime('now', '+5 minutes'))`,
    args: [chatId, JSON.stringify({ bookingId, timestamp: Date.now() })],
  }).catch(() => {});

  // ── Notify interested clients about freed slot ──────────────
  try {
    const girlId = Number(booking.girl_id);
    const date = String(booking.date);
    const startTime = String(booking.start_time).substring(0, 5);
    const endTime = String(booking.end_time).substring(0, 5);
    const girlName = String(booking.girl_name);

    const interested = await db.execute({
      sql: `SELECT DISTINCT bi.telegram_chat_id, bc.language
            FROM booking_interest bi
            LEFT JOIN booking_clients bc ON bc.telegram_id = bi.telegram_chat_id
            WHERE bi.girl_id = ? AND bi.date = ?
              AND bi.telegram_chat_id != ?
              AND bi.created_at > datetime('now', '-7 days')`,
      args: [girlId, date, chatId],
    });

    for (const intRow of interested.rows) {
      const intChatId = String(intRow.telegram_chat_id);
      const intLang = (intRow.language === 'en' || intRow.language === 'uk'
        ? intRow.language : 'cs') as Lang;
      sendMessage(intChatId, [
        t(intLang, 'cron.freed_slot'),
        '',
        `\u{1F469} ${girlName}`,
        `\u23F0 ${startTime}\u2013${endTime} (${formatDate(date, intLang)})`,
        '',
        t(intLang, 'cron.freed_slot_cta'),
      ].join('\n')).catch(() => {});
    }

    // Cleanup interest records for this girl/date
    await db.execute({
      sql: `DELETE FROM booking_interest WHERE girl_id = ? AND date = ?`,
      args: [girlId, date],
    }).catch(() => {});
  } catch { /* silent — cancel itself succeeded */ }
}

// ---------------------------------------------------------------------------
// Waitlist — "Notify me" when no slots available
// ---------------------------------------------------------------------------

async function handleInterestRegistration(
  chatId: string,
  girlId: number,
  date: string,
  lang: Lang = 'cs',
): Promise<void> {
  // Deduplicate — check if already registered
  const existing = await db.execute({
    sql: `SELECT id FROM booking_interest
          WHERE telegram_chat_id = ? AND girl_id = ? AND date = ?
          LIMIT 1`,
    args: [chatId, girlId, date],
  });
  if (existing.rows.length > 0) {
    await sendMessage(chatId, t(lang, 'flow.interest_already'));
    return;
  }

  // Get girl name for confirmation message
  const girlRes = await db.execute({
    sql: 'SELECT name FROM girls WHERE id = ? LIMIT 1',
    args: [girlId],
  });
  const girlName = girlRes.rows[0]?.name ? String(girlRes.rows[0].name) : '???';

  // Insert interest
  await db.execute({
    sql: `INSERT INTO booking_interest (telegram_chat_id, girl_id, date)
          VALUES (?, ?, ?)`,
    args: [chatId, girlId, date],
  });

  await sendMessage(chatId, t(lang, 'flow.interest_registered', { name: girlName, date: formatDate(date, lang) }));
}

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

interface DraftRow {
  sessionId: string;
  clientId: number;
  girlId: number;
  girlName: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  step: string;
  discountCodeId: number | null;
}

async function getDraft(sessionId: string, chatId: string): Promise<DraftRow | null> {
  const result = await db.execute({
    sql: `SELECT bd.session_id, bd.client_id, bd.girl_id, g.name AS girl_name,
                 bd.date, bd.start_time, bd.end_time, bd.duration_minutes, bd.step, bd.discount_code_id
          FROM booking_drafts bd
          JOIN girls g ON g.id = bd.girl_id
          WHERE bd.session_id = ? AND bd.telegram_chat_id = ?
            AND bd.is_converted = 0 AND bd.expires_at > datetime('now')`,
    args: [sessionId, chatId],
  });

  if (result.rows.length === 0) return null;

  const r = result.rows[0];
  return {
    sessionId: String(r.session_id),
    clientId: Number(r.client_id),
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name),
    date: String(r.date),
    startTime: r.start_time ? String(r.start_time) : null,
    endTime: r.end_time ? String(r.end_time) : null,
    durationMinutes: r.duration_minutes ? Number(r.duration_minutes) : null,
    step: String(r.step),
    discountCodeId: r.discount_code_id ? Number(r.discount_code_id) : null,
  };
}

async function expireDraft(sessionId: string): Promise<void> {
  await db.execute({
    sql: `UPDATE booking_drafts SET expires_at = datetime('now'), updated_at = CURRENT_TIMESTAMP
          WHERE session_id = ? AND is_converted = 0`,
    args: [sessionId],
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Slot availability (reused logic from tool-handlers.checkAvailability)
// ---------------------------------------------------------------------------

// GCal live check cache (per girl+date, 60s TTL)
const gcalCache = new Map<string, { ranges: Array<{ start: number; end: number }>; ts: number }>();
const GCAL_CACHE_TTL = 60_000; // 60 seconds

async function getGCalBlockedRangesCached(girlId: number, date: string): Promise<Array<{ start: number; end: number }>> {
  const key = `${girlId}:${date}`;
  const cached = gcalCache.get(key);
  if (cached && Date.now() - cached.ts < GCAL_CACHE_TTL) return cached.ranges;

  try {
    const accessToken = await getValidAccessTokenByGirl(girlId);
    if (!accessToken) return [];

    const calendarId = await getGirlCalendarId(girlId);
    const events = await getUpcomingEvents(accessToken, calendarId, 1);

    // Get known GCal event IDs already in bookings_v2 (avoid double-counting)
    const existingGcalIds = await db.execute({
      sql: `SELECT google_event_id FROM bookings_v2
            WHERE girl_id = ? AND date = ? AND google_event_id IS NOT NULL
              AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')`,
      args: [girlId, date],
    });
    const knownIds = new Set(existingGcalIds.rows.map(r => String(r.google_event_id)));

    const ranges: Array<{ start: number; end: number }> = [];
    for (const event of events) {
      if (event.allDay) continue;
      if (knownIds.has(event.id)) continue;
      const eventDate = event.start.substring(0, 10);
      if (eventDate !== date) continue;
      const [sh, sm] = event.start.substring(11, 16).split(':').map(Number);
      const [eh, em] = event.end.substring(11, 16).split(':').map(Number);
      ranges.push({ start: sh * 60 + sm, end: eh * 60 + em });
    }

    gcalCache.set(key, { ranges, ts: Date.now() });
    return ranges;
  } catch (e) {
    console.error(`[booking-flow] GCal live check failed for girl ${girlId}:`, e);
    return []; // Fail open — don't block booking if GCal API is down
  }
}

export async function getAvailableSlots(girlId: number, date: string, durationMinutes?: number): Promise<string[]> {
  // Use the same query as the calendar for consistency
  const calendarGirls = await getCalendarGirls(date);
  const girl = calendarGirls.find((g) => g.id === girlId);

  if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) return [];

  // Per-girl booking config (Emily etc.)
  const config = await getGirlBookingConfig(girlId);

  // Get occupied slots from DB + live GCal check (parallel)
  const [bookingsResult, draftsResult, locksResult, gcalBlocks] = await Promise.all([
    db.execute({
      sql: `SELECT start_time, end_time FROM bookings_v2
            WHERE girl_id = ? AND date = ?
              AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')`,
      args: [girlId, date],
    }),
    db.execute({
      sql: `SELECT start_time, end_time FROM booking_drafts
            WHERE girl_id = ? AND date = ? AND is_converted = 0
              AND expires_at > datetime('now')
              AND start_time IS NOT NULL`,
      args: [girlId, date],
    }),
    db.execute({
      sql: `SELECT start_time, end_time FROM slot_locks
            WHERE girl_id = ? AND date = ? AND expires_at > datetime('now')`,
      args: [girlId, date],
    }),
    getGCalBlockedRangesCached(girlId, date),
  ]);

  const blockedRanges = [...bookingsResult.rows, ...draftsResult.rows, ...locksResult.rows].map(row => {
    const [sh, sm] = String(row.start_time).substring(0, 5).split(':').map(Number);
    const [eh, em] = String(row.end_time).substring(0, 5).split(':').map(Number);
    return { start: sh * 60 + sm, end: eh * 60 + em };
  });

  // Merge live GCal blocks (events not yet synced to bookings_v2)
  blockedRanges.push(...gcalBlocks);

  return computeFreeSlots(girl.shiftStart, girl.shiftEnd, blockedRanges, config, date, durationMinutes);
}

// Core slot computation — shared by getAvailableSlots and batch filterGirlsWithSlots
function computeFreeSlots(
  shiftStart: string,
  shiftEnd: string,
  blockedRanges: Array<{ start: number; end: number }>,
  config: GirlBookingConfig,
  date: string,
  durationMinutes?: number,
): string[] {
  const [startH, startM] = shiftStart.split(':').map(Number);
  const [endH, endM] = shiftEnd.split(':').map(Number);
  const shiftStartMin = startH * 60 + startM + config.startOffset;
  const shiftEndMin = endH * 60 + endM;

  const today = getPragueToday();
  const now = getPragueNow();
  const currentMin = date === today ? now.getHours() * 60 + now.getMinutes() + 30 : 0;

  const minDuration = durationMinutes
    ?? (config.allowedDurations ? Math.min(...config.allowedDurations) : 30);

  const sortedBlocked = [...blockedRanges].sort((a, b) => a.start - b.start);

  const candidates = new Set<number>();
  const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
  for (let m = roundedShiftStart; m < shiftEndMin; m += 15) {
    candidates.add(m);
  }
  for (const b of sortedBlocked) {
    const afterBlock = Math.ceil((b.end + config.breakMinutes) / 15) * 15;
    candidates.add(afterBlock);
  }

  const freeSlots: string[] = [];
  for (const m of [...candidates].sort((a, b) => a - b)) {
    if (m < currentMin) continue;
    if (m >= shiftEndMin) continue;

    const isBlocked = sortedBlocked.some(b => m < b.end + config.breakMinutes && m + minDuration > b.start);
    if (isBlocked) continue;

    if (m + minDuration > shiftEndMin) continue;

    const nextBlock = sortedBlocked.find(b => b.start > m);
    if (nextBlock && m + minDuration + config.breakMinutes > nextBlock.start) continue;

    freeSlots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }

  return freeSlots;
}

// Batch version: check which girls have available slots for a given date
// Uses 3 queries total (bookings + drafts + locks for ALL girls on that date) instead of 3 per girl
async function filterGirlsWithSlots(
  calGirls: Array<{ id: number; name: string; isWorking: boolean; shiftStart: string | null; shiftEnd: string | null }>,
  date: string,
): Promise<typeof calGirls> {
  const working = calGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd);
  if (working.length === 0) return [];

  // Batch fetch all blocked ranges for this date (all girls at once)
  const [bookingsAll, draftsAll, locksAll, configsAll] = await Promise.all([
    db.execute({
      sql: `SELECT girl_id, start_time, end_time FROM bookings_v2
            WHERE date = ? AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')`,
      args: [date],
    }),
    db.execute({
      sql: `SELECT girl_id, start_time, end_time FROM booking_drafts
            WHERE date = ? AND is_converted = 0 AND expires_at > datetime('now') AND start_time IS NOT NULL`,
      args: [date],
    }),
    db.execute({
      sql: `SELECT girl_id, start_time, end_time FROM slot_locks
            WHERE date = ? AND expires_at > datetime('now')`,
      args: [date],
    }),
    db.execute({
      sql: `SELECT id, booking_start_offset, booking_allowed_durations, booking_break_minutes FROM girls
            WHERE status = 'active'`,
      args: [],
    }),
  ]);

  // Index blocked ranges by girl_id
  const blockedByGirl = new Map<number, Array<{ start: number; end: number }>>();
  for (const rows of [bookingsAll.rows, draftsAll.rows, locksAll.rows]) {
    for (const row of rows) {
      const gid = Number(row.girl_id);
      const [sh, sm] = String(row.start_time).substring(0, 5).split(':').map(Number);
      const [eh, em] = String(row.end_time).substring(0, 5).split(':').map(Number);
      if (!blockedByGirl.has(gid)) blockedByGirl.set(gid, []);
      blockedByGirl.get(gid)!.push({ start: sh * 60 + sm, end: eh * 60 + em });
    }
  }

  // Index configs by girl_id
  const configByGirl = new Map<number, GirlBookingConfig>();
  for (const row of configsAll.rows) {
    configByGirl.set(Number(row.id), {
      startOffset: row.booking_start_offset ? Number(row.booking_start_offset) : 0,
      allowedDurations: row.booking_allowed_durations
        ? JSON.parse(String(row.booking_allowed_durations)) as number[]
        : null,
      breakMinutes: row.booking_break_minutes ? Number(row.booking_break_minutes) : BREAK_MINUTES,
    });
  }

  const result: typeof calGirls = [];
  for (const g of working) {
    const config = configByGirl.get(g.id) ?? { startOffset: 0, allowedDurations: null, breakMinutes: BREAK_MINUTES };
    const blocked = blockedByGirl.get(g.id) ?? [];
    const slots = computeFreeSlots(g.shiftStart!, g.shiftEnd!, blocked, config, date);
    if (slots.length > 0) result.push(g);
  }

  return result;
}

async function getAvailableDurations(
  girlId: number,
  date: string,
  startTime: string,
  lang: Lang = 'cs',
): Promise<Array<{ minutes: number; price: number; title: string }>> {
  // Get shift end time using the same query as the calendar
  const calendarGirls = await getCalendarGirls(date);
  const girl = calendarGirls.find((g) => g.id === girlId);

  // Per-girl booking config (Emily etc.)
  const config = await getGirlBookingConfig(girlId);

  const shiftEnd = girl?.shiftEnd ?? '23:59';

  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = shiftEnd.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  const maxDuration = endMin - startMin;

  // Check for next booking collision
  const nextBooking = await db.execute({
    sql: `SELECT MIN(start_time) AS next_start FROM bookings_v2
          WHERE girl_id = ? AND date = ? AND start_time > ?
            AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')`,
    args: [girlId, date, startTime],
  });

  let maxAvailable = maxDuration;
  if (nextBooking.rows.length > 0 && nextBooking.rows[0].next_start) {
    const ns = String(nextBooking.rows[0].next_start).substring(0, 5);
    const [nh, nm] = ns.split(':').map(Number);
    const nextMin = nh * 60 + nm;
    maxAvailable = Math.min(maxAvailable, nextMin - startMin - config.breakMinutes);
  }

  // Get pricing for available durations — filter by per-girl allowed durations
  const allDurations = config.allowedDurations ?? [30, 45, 60, 90, 120];
  const durations = allDurations.filter((d) => d <= maxAvailable);

  const [startH] = startTime.split(':').map(Number);
  const isNight = startH >= 22 || startH < 6;

  const result: Array<{ minutes: number; price: number; title: string }> = [];
  for (const dur of durations) {
    const priceResult = await db.execute({
      sql: 'SELECT price, night_price, title_cs, title_en, title_uk FROM pricing_plans WHERE duration = ? AND is_active = 1 LIMIT 1',
      args: [dur],
    });
    if (priceResult.rows.length > 0) {
      const pr = priceResult.rows[0];
      const price = isNight && pr.night_price ? Number(pr.night_price) : Number(pr.price);
      const titleCol = lang === 'en' ? 'title_en' : lang === 'uk' ? 'title_uk' : 'title_cs';
      const title = (pr[titleCol] ? String(pr[titleCol]) : null) ?? (pr.title_cs ? String(pr.title_cs) : `${dur} min`);
      result.push({ minutes: dur, price, title });
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

function buildTimeSlotKeyboard(
  sessionId: string,
  slots: string[],
): Array<Array<{ text: string; callback_data: string }>> {
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < slots.length; i += 3) {
    const row = slots.slice(i, i + 3).map((time) => ({
      text: time,
      callback_data: `bk_time:${sessionId}:${time}`,
    }));
    rows.push(row);
  }
  return rows;
}

const DAY_NAMES: Record<Lang, string[]> = {
  cs: ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  uk: ['\u041D\u0434', '\u041F\u043D', '\u0412\u0442', '\u0421\u0440', '\u0427\u0442', '\u041F\u0442', '\u0421\u0431'],
};

function formatDate(date: string, lang: Lang = 'cs'): string {
  const d = new Date(date + 'T12:00:00');
  const days = DAY_NAMES[lang] ?? DAY_NAMES.cs;
  const day = d.getDate();
  const month = d.getMonth() + 1;
  return `${days[d.getDay()]} ${day}.${month}.`;
}
