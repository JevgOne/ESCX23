import crypto from 'crypto';
import { db } from './db';
import { type Lang, t } from './telegram-i18n';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '';
const LINK_SECRET = process.env.TELEGRAM_LINK_SECRET ?? 'default-link-secret';
const API = `https://api.telegram.org/bot${BOT_TOKEN}`;

// ---------------------------------------------------------------------------
// Girl language helper
// ---------------------------------------------------------------------------

export async function getGirlLang(girlId: number): Promise<Lang> {
  try {
    const res = await db.execute({
      sql: 'SELECT telegram_lang FROM telegram_links WHERE girl_id = ? AND is_active = 1 LIMIT 1',
      args: [girlId],
    });
    const lang = res.rows[0]?.telegram_lang ? String(res.rows[0].telegram_lang) : null;
    if (lang === 'cs' || lang === 'en' || lang === 'uk') return lang;
  } catch { /* no link record */ }
  return 'cs';
}

// ---------------------------------------------------------------------------
// Telegram Bot API — low-level
// ---------------------------------------------------------------------------

export async function sendMessage(
  chatId: string | number,
  text: string,
  opts?: { parseMode?: 'HTML' | 'Markdown'; replyMarkup?: unknown },
): Promise<boolean> {
  const res = await fetch(`${API}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: opts?.parseMode ?? 'HTML',
      ...(opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
    }),
  });
  if (!res.ok) {
    console.error('[telegram] sendMessage failed:', await res.text());
    return false;
  }
  return true;
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string,
): Promise<boolean> {
  const res = await fetch(`${API}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
  });
  return res.ok;
}

export async function sendPhoto(
  chatId: string | number,
  photoUrl: string,
  opts?: { caption?: string; parseMode?: 'HTML' | 'Markdown'; replyMarkup?: unknown },
): Promise<boolean> {
  const res = await fetch(`${API}/sendPhoto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      photo: photoUrl,
      ...(opts?.caption ? { caption: opts.caption, parse_mode: opts?.parseMode ?? 'HTML' } : {}),
      ...(opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
    }),
  });
  if (!res.ok) {
    console.error('[telegram] sendPhoto failed:', await res.text());
    return false;
  }
  return true;
}

export async function sendPhotoBuffer(
  chatId: string | number,
  photoBuffer: Buffer,
  opts?: { caption?: string; parseMode?: 'HTML' | 'Markdown'; replyMarkup?: unknown },
): Promise<boolean> {
  const formData = new FormData();
  formData.append('chat_id', String(chatId));
  formData.append('photo', new Blob([new Uint8Array(photoBuffer)], { type: 'image/png' }), 'girls.png');
  if (opts?.caption) {
    formData.append('caption', opts.caption);
    formData.append('parse_mode', opts.parseMode ?? 'HTML');
  }
  if (opts?.replyMarkup) {
    formData.append('reply_markup', JSON.stringify(opts.replyMarkup));
  }

  const res = await fetch(`${API}/sendPhoto`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    console.error('[telegram] sendPhotoBuffer failed:', await res.text());
    return false;
  }
  return true;
}

export async function editMessageText(
  chatId: string | number,
  messageId: number,
  text: string,
  parseMode = 'HTML',
  replyMarkup?: unknown,
): Promise<boolean> {
  const res = await fetch(`${API}/editMessageText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: parseMode,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  });
  return res.ok;
}

export async function editMessageReplyMarkup(
  chatId: string | number,
  messageId: number,
  replyMarkup?: unknown,
): Promise<boolean> {
  const res = await fetch(`${API}/editMessageReplyMarkup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup ?? { inline_keyboard: [] },
    }),
  });
  return res.ok;
}

// ---------------------------------------------------------------------------
// Deep-link token generation & verification (HMAC-SHA256)
// ---------------------------------------------------------------------------

export function generateLinkToken(girlId: number): string {
  return crypto.createHmac('sha256', LINK_SECRET).update(`girl:${girlId}`).digest('hex').slice(0, 16);
}

export function verifyLinkToken(girlId: number, token: string): boolean {
  return generateLinkToken(girlId) === token;
}

export function generateUserLinkToken(userId: number): string {
  return crypto.createHmac('sha256', LINK_SECRET).update(`user:${userId}`).digest('hex').slice(0, 16);
}

export function verifyUserLinkToken(userId: number, token: string): boolean {
  return generateUserLinkToken(userId) === token;
}

// ---------------------------------------------------------------------------
// Outgoing notifications (called from booking actions / cron)
// ---------------------------------------------------------------------------

export async function notifyGirlNewBooking(
  chatId: string,
  bookingId: number,
  date: string,
  startTime: string,
  endTime: string,
  duration: number,
  lang: Lang = 'cs',
  extra?: { clientName?: string; discountNote?: string },
): Promise<boolean> {
  const lines = [
    t(lang, 'notif.new_booking'),
    '',
    t(lang, 'notif.date_label', { date }),
    t(lang, 'notif.time_label', { start: startTime, end: endTime, duration }),
  ];
  if (extra?.clientName) {
    lines.push('', `👤 ${extra.clientName}`);
  }
  if (extra?.discountNote) {
    lines.push('', `💰 ${extra.discountNote}`);
  }
  lines.push('', t(lang, 'notif.booking_id', { id: bookingId }));
  return sendMessage(chatId, lines.join('\n'));
}

export async function notifyGirlBookingRescheduled(
  chatId: string,
  bookingId: number,
  date: string,
  newStartTime: string,
  newEndTime: string,
  lang: Lang = 'cs',
): Promise<boolean> {
  return sendMessage(chatId, [
    t(lang, 'notif.booking_rescheduled'),
    '',
    t(lang, 'notif.date_label', { date }),
    t(lang, 'notif.new_time_label', { start: newStartTime, end: newEndTime }),
    '',
    t(lang, 'notif.booking_id', { id: bookingId }),
  ].join('\n'));
}

export async function notifyGirlBookingCancelled(
  chatId: string,
  bookingId: number,
  reason?: string,
  lang: Lang = 'cs',
): Promise<boolean> {
  return sendMessage(chatId, [
    t(lang, 'notif.booking_cancelled'),
    '',
    t(lang, 'notif.booking_id', { id: bookingId }),
    reason ? t(lang, 'notif.reason', { reason }) : '',
  ].filter(Boolean).join('\n'));
}

export async function sendBookingReminder(
  chatId: string,
  bookingId: number,
  startTime: string,
  endTime: string,
  location?: string,
  lang: Lang = 'cs',
): Promise<boolean> {
  return sendMessage(chatId, [
    t(lang, 'notif.reminder_1h'),
    '',
    `${startTime} — ${endTime}`,
    location ? t(lang, 'notif.location', { location }) : '',
    '',
    t(lang, 'notif.booking_id', { id: bookingId }),
  ].filter(Boolean).join('\n'));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
