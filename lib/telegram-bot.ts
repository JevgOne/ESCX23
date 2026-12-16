/**
 * Telegram bot update handler — delegates to AI operator.
 * Preserves TelegramUpdate type and handleUpdate export for webhook + polling.
 */

import { answerCallbackQuery, editMessageReplyMarkup, sendMessage, verifyLinkToken, verifyUserLinkToken } from './telegram';
import { handleAICallback } from './telegram-ai/handler';
import { handleBookingCallback, handlePromoCodeInput, showAvailableGirlsMenu, handlePendingRegistration, handlePendingPhone } from './telegram-ai/booking-flow';
import { db } from './db';
import { safeEncrypt, hashForSearch } from './crypto';
import { type Lang, t, detectLanguage, getClientLang, updateClientLang } from './telegram-i18n';

// ---------------------------------------------------------------------------
// Telegram Update type
// ---------------------------------------------------------------------------

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string; username?: string; language_code?: string };
    chat: { id: number };
    text?: string;
    contact?: { phone_number: string; first_name?: string; user_id?: number };
  };
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string; username?: string; language_code?: string };
    message?: { message_id: number; chat: { id: number } };
    data?: string;
  };
}

// ---------------------------------------------------------------------------
// Main update handler — used by both webhook and polling
// ---------------------------------------------------------------------------

export async function handleUpdate(update: TelegramUpdate): Promise<{
  type: string;
  from?: string;
  text?: string;
  response: string;
}> {
  // Contact share → phone collection (contact messages may have no text)
  if (update.message?.contact && update.message.chat?.id) {
    const from = update.message.from;
    const displayName = from?.username ? `@${from.username}` : from?.first_name ?? 'unknown';
    const chatId = String(update.message.chat.id);
    const langCode = from?.language_code;
    const dbLang = await getClientLang(chatId);
    const lang: Lang = dbLang ?? detectLanguage(langCode);

    try {
      const phoneHandled = await handlePendingPhone(chatId, update.message.contact.phone_number, lang);
      if (phoneHandled) {
        return { type: 'phone_collected', from: displayName, text: '[contact shared]', response: 'done' };
      }
    } catch (err) {
      console.error('[telegram-bot] Phone collection error:', err);
    }
  }

  // Text message → AI handler
  if (update.message?.text && update.message.chat?.id) {
    const from = update.message.from;
    const username = from?.username ?? null;
    const displayName = from?.username ? `@${from.username}` : from?.first_name ?? 'unknown';
    const chatId = String(update.message.chat.id);
    const text = update.message.text;
    const langCode = from?.language_code;

    // Resolve client language: DB preference wins; detection only for new clients
    const dbLang = await getClientLang(chatId);
    let lang: Lang = dbLang ?? detectLanguage(langCode, text);
    if (!dbLang && lang !== 'cs') {
      // New client without DB preference — persist detected language
      updateClientLang(chatId, lang).catch(() => {});
    }

    // ---- GIRL GUARD: girls linked via telegram_links CANNOT use booking flow ----
    const girlLink = await db.execute({
      sql: 'SELECT tl.girl_id, g.name FROM telegram_links tl JOIN girls g ON g.id = tl.girl_id WHERE tl.chat_id = ? AND tl.is_active = 1 LIMIT 1',
      args: [chatId],
    }).catch(() => ({ rows: [] }));
    if (girlLink.rows.length > 0) {
      const girlName = String(girlLink.rows[0].name);
      // Girl can only use /start and receive notifications — no booking, no menu
      if (text === '/start') {
        await sendMessage(chatId, t(lang, 'deeplink.girl_welcome', { name: girlName }));
      } else {
        await sendMessage(chatId, `Ahoj ${girlName} 👋\n\nTento chat slouží pouze pro tvé notifikace o rezervacích. Rezervace vytváří operátor nebo klienti.`);
      }
      return { type: 'girl_blocked', from: displayName, text, response: 'girls_cannot_book' };
    }
    // ---- END GIRL GUARD ----

    // Deep-link activation: /start LG_{token}
    if (text.startsWith('/start LG_')) {
      const token = text.replace('/start LG_', '');
      try {
        await handleDeepLinkActivation(chatId, token, lang);
      } catch (err) {
        console.error('[telegram-bot] Deep link error:', err);
      }
      return { type: 'deep_link', from: displayName, text, response: 'done' };
    }

    // Girl deep-link activation: /start GIRL_{token}
    if (text.startsWith('/start GIRL_')) {
      const token = text.replace('/start GIRL_', '');
      try {
        await handleGirlDeepLinkActivation(chatId, token, username, lang);
      } catch (err) {
        console.error('[telegram-bot] Girl deep link error:', err);
      }
      return { type: 'deep_link_girl', from: displayName, text, response: 'done' };
    }

    // User (admin/operator) deep-link activation: /start USER_{token}
    if (text.startsWith('/start USER_')) {
      const token = text.replace('/start USER_', '');
      try {
        await handleUserDeepLinkActivation(chatId, token, lang);
      } catch (err) {
        console.error('[telegram-bot] User deep link error:', err);
      }
      return { type: 'deep_link_user', from: displayName, text, response: 'done' };
    }

    // Pasted activation link (Telegram strips deep-link param for existing chats)
    const linkMatch = text.match(/GIRL_([a-f0-9]+)/i) ?? text.match(/LG_([a-f0-9]+)/i) ?? text.match(/USER_([a-f0-9]+)/i);
    if (linkMatch) {
      const fullToken = linkMatch[0]; // e.g. "GIRL_dc0d7291c6d6ab30"
      try {
        if (fullToken.startsWith('GIRL_')) {
          await handleGirlDeepLinkActivation(chatId, fullToken.replace('GIRL_', ''), username, lang);
        } else if (fullToken.startsWith('LG_')) {
          await handleDeepLinkActivation(chatId, fullToken.replace('LG_', ''), lang);
        } else if (fullToken.startsWith('USER_')) {
          await handleUserDeepLinkActivation(chatId, fullToken.replace('USER_', ''), lang);
        }
      } catch (err) {
        console.error('[telegram-bot] Pasted link activation error:', err);
      }
      return { type: 'pasted_link', from: displayName, text, response: 'done' };
    }

    // Plain /start without token — check if already linked, otherwise ask for link
    if (text === '/start') {
      const linked = await db.execute({
        sql: 'SELECT g.name FROM telegram_links tl JOIN girls g ON g.id = tl.girl_id WHERE tl.chat_id = ? AND tl.is_active = 1 LIMIT 1',
        args: [chatId],
      });
      if (linked.rows.length > 0) {
        await sendMessage(chatId, t(lang, 'deeplink.girl_welcome', { name: String(linked.rows[0].name) }));
      } else {
        // Check if known client
        const client = await db.execute({
          sql: 'SELECT id FROM booking_clients WHERE telegram_id = ? LIMIT 1',
          args: [chatId],
        });
        if (client.rows.length === 0) {
          // Unknown user — might be a girl whose deep-link param was stripped
          await sendMessage(chatId, 'Posli mi svuj aktivacni odkaz (zkopiruj ho sem do chatu).');
          return { type: 'start_no_token', from: displayName, text, response: 'ask_link' };
        }
      }
      // Known client → fall through to showAvailableGirlsMenu below
    }

    // Check if user is entering a promo code (active draft in enter_promo step)
    try {
      const promoHandled = await handlePromoCodeInput(chatId, text, lang);
      if (promoHandled) {
        return { type: 'promo_code', from: displayName, text, response: 'done' };
      }
    } catch (err) {
      console.error('[telegram-bot] Promo code error:', err);
    }

    // Check if user is completing registration (awaiting_name step)
    try {
      const regHandled = await handlePendingRegistration(chatId, text, lang);
      if (regHandled) {
        return { type: 'registration', from: displayName, text, response: 'done' };
      }
    } catch (err) {
      console.error('[telegram-bot] Registration error:', err);
    }

    // Check if user is in awaiting_phone step (typed phone or pressed skip)
    try {
      const isPhone = /^\+?\d[\d\s\-]{6,14}$/.test(text);
      const phoneHandled = await handlePendingPhone(chatId, isPhone ? text.trim() : null, lang);
      if (phoneHandled) {
        return { type: 'phone_collected', from: displayName, text, response: 'done' };
      }
    } catch (err) {
      console.error('[telegram-bot] Phone collection error:', err);
    }

    // Default: show available girls menu (button-driven, no AI)
    try {
      await showAvailableGirlsMenu(chatId, lang);
    } catch (err) {
      console.error('[telegram-bot] Menu error:', err);
    }

    return {
      type: 'message',
      from: displayName,
      text,
      response: 'done',
    };
  }

  // Callback query → translate to text and send to AI
  if (update.callback_query) {
    const cq = update.callback_query;
    const from = cq.from;
    const username = from?.username ?? null;
    const displayName = from?.username ? `@${from.username}` : from?.first_name ?? 'unknown';
    const chatId = cq.message?.chat?.id ? String(cq.message.chat.id) : null;
    const data = cq.data ?? '';

    // Always acknowledge the callback to remove loading state
    answerCallbackQuery(cq.id).catch(() => {});

    if (chatId && data) {
      // Resolve language for callback
      const cbLang: Lang = await getClientLang(chatId) ?? 'cs';

      // ---- GIRL GUARD for callbacks: girls cannot interact with booking buttons ----
      if (data.startsWith('bk_')) {
        const girlCb = await db.execute({
          sql: 'SELECT 1 FROM telegram_links WHERE chat_id = ? AND is_active = 1 LIMIT 1',
          args: [chatId],
        }).catch(() => ({ rows: [] }));
        if (girlCb.rows.length > 0) {
          await sendMessage(chatId, 'Tento chat slouží pouze pro notifikace. Rezervace vytváří operátor nebo klienti.');
          return { type: 'girl_blocked_callback', from: displayName, text: data, response: 'girls_cannot_book' };
        }
      }
      // ---- END GIRL GUARD ----

      // Booking flow callbacks (bk_*) — handle directly, no Claude API
      if (data.startsWith('bk_')) {
        const msgId = cq.message?.message_id;
        // For slot_no, we edit the message in-place (offerSlot handles it)
        // For other callbacks, remove inline keyboard to prevent re-clicks
        if (msgId && !data.startsWith('bk_slot_no:')) {
          editMessageReplyMarkup(chatId, msgId).catch(() => {});
        }

        try {
          const handled = await handleBookingCallback(chatId, data, cbLang, msgId);
          if (handled) {
            return {
              type: 'booking_callback',
              from: displayName,
              text: data,
              response: 'done',
            };
          }
        } catch (err) {
          console.error('[telegram-bot] Booking callback error:', err);
          await sendMessage(chatId, t(cbLang, 'flow.booking_error')).catch(() => {});
          return {
            type: 'booking_callback_error',
            from: displayName,
            text: data,
            response: 'error',
          };
        }
      }

      // All other callbacks → AI handler
      try {
        await handleAICallback(chatId, username, data);
      } catch (err) {
        console.error('[telegram-bot] AI callback error:', err);
      }
    }

    return {
      type: 'callback',
      from: displayName,
      text: data,
      response: 'done',
    };
  }

  return { type: 'unknown', response: 'ignored' };
}

// ---------------------------------------------------------------------------
// Deep-link activation — /start LG_{token}
// ---------------------------------------------------------------------------

async function handleDeepLinkActivation(chatId: string, token: string, lang: Lang): Promise<void> {
  const result = await db.execute({
    sql: 'SELECT id, nickname, telegram_id FROM booking_clients WHERE deep_link_token = ? LIMIT 1',
    args: [token],
  });

  if (result.rows.length === 0) {
    await sendMessage(chatId, t(lang, 'deeplink.invalid'), { parseMode: 'HTML' });
    return;
  }

  const client = result.rows[0];
  const clientId = Number(client.id);
  const existingTgId = client.telegram_id ? String(client.telegram_id) : null;

  if (existingTgId && existingTgId !== chatId) {
    await sendMessage(chatId, t(lang, 'deeplink.already_linked'), { parseMode: 'HTML' });
    return;
  }

  // Link telegram_id to client (plaintext + encrypted + HMAC)
  await db.execute({
    sql: `UPDATE booking_clients SET telegram_id = ?, telegram_id_encrypted = ?, telegram_id_hmac = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    args: [chatId, safeEncrypt(chatId), hashForSearch(chatId), clientId],
  });

  // Upsert telegram_users (plaintext + encrypted + HMAC)
  try {
    await db.execute({
      sql: `INSERT INTO telegram_users (telegram_user_id, client_id, chat_id, activation_token, is_active, activated_at,
              telegram_user_id_encrypted, telegram_user_id_hmac, chat_id_encrypted, chat_id_hmac)
            VALUES (?, ?, ?, ?, 1, CURRENT_TIMESTAMP, ?, ?, ?, ?)
            ON CONFLICT(telegram_user_id) DO UPDATE SET client_id = ?, chat_id = ?, activated_at = CURRENT_TIMESTAMP,
              chat_id_encrypted = ?, chat_id_hmac = ?`,
      args: [
        chatId, clientId, chatId, token,
        safeEncrypt(chatId), hashForSearch(chatId), safeEncrypt(chatId), hashForSearch(chatId),
        clientId, chatId,
        safeEncrypt(chatId), hashForSearch(chatId),
      ],
    });
  } catch { /* telegram_users table might not exist yet */ }

  const nickname = client.nickname ? String(client.nickname) : 'klient';
  await sendMessage(chatId, [
    `<b>${t(lang, 'deeplink.success_title')}</b>`,
    '',
    t(lang, 'deeplink.welcome', { name: nickname }),
    t(lang, 'deeplink.features'),
    '',
    t(lang, 'deeplink.hint'),
  ].join('\n'), { parseMode: 'HTML' });
}

// ---------------------------------------------------------------------------
// Girl deep-link activation: /start GIRL_{token}
// ---------------------------------------------------------------------------

async function handleGirlDeepLinkActivation(chatId: string, token: string, username: string | null, lang: Lang): Promise<void> {
  // Verify token by iterating active girls (HMAC is deterministic)
  const girls = await db.execute({
    sql: "SELECT id, name FROM girls WHERE status = 'active'",
    args: [],
  });

  let matchedGirl: { id: number; name: string } | null = null;
  for (const row of girls.rows) {
    const girlId = Number(row.id);
    if (verifyLinkToken(girlId, token)) {
      matchedGirl = { id: girlId, name: String(row.name) };
      break;
    }
  }

  if (!matchedGirl) {
    await sendMessage(chatId, t(lang, 'deeplink.admin_invalid'));
    return;
  }

  // Check if already linked to a different chat
  const existing = await db.execute({
    sql: 'SELECT chat_id FROM telegram_links WHERE girl_id = ? AND is_active = 1 LIMIT 1',
    args: [matchedGirl.id],
  });

  if (existing.rows.length > 0 && String(existing.rows[0].chat_id) !== chatId) {
    await sendMessage(chatId, t(lang, 'deeplink.already_linked'));
    return;
  }

  // Upsert into telegram_links (store detected language for notifications)
  await db.execute({
    sql: `INSERT INTO telegram_links (girl_id, chat_id, username, is_active, linked_at, telegram_lang)
          VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, ?)
          ON CONFLICT(girl_id) DO UPDATE SET
            chat_id = ?, username = ?, is_active = 1, linked_at = CURRENT_TIMESTAMP, telegram_lang = ?`,
    args: [matchedGirl.id, chatId, username, lang, chatId, username, lang],
  });

  // Also update users table if girl has a user account
  await db.execute({
    sql: `UPDATE users SET telegram_chat_id = ?, updated_at = CURRENT_TIMESTAMP WHERE girl_id = ? AND is_active = 1`,
    args: [chatId, matchedGirl.id],
  }).catch(() => {});

  await sendMessage(chatId, [
    `<b>${t(lang, 'deeplink.girl_success')}</b>`,
    '',
    t(lang, 'deeplink.girl_welcome', { name: matchedGirl.name }),
  ].join('\n'));
}

// ---------------------------------------------------------------------------
// User (admin/operator) deep-link activation: /start USER_{token}
// ---------------------------------------------------------------------------

async function handleUserDeepLinkActivation(chatId: string, token: string, lang: Lang): Promise<void> {
  // Iterate active users and find match via HMAC verification
  const users = await db.execute({
    sql: `SELECT id, display_name, email, telegram_chat_id FROM users WHERE is_active = 1`,
    args: [],
  });

  let matchedUser: { id: number; name: string } | null = null;
  for (const row of users.rows) {
    const userId = Number(row.id);
    if (verifyUserLinkToken(userId, token)) {
      matchedUser = { id: userId, name: row.display_name ? String(row.display_name) : String(row.email) };
      break;
    }
  }

  if (!matchedUser) {
    await sendMessage(chatId, t(lang, 'deeplink.admin_invalid'));
    return;
  }

  // Check if already linked to a different chat
  const existing = await db.execute({
    sql: 'SELECT telegram_chat_id FROM users WHERE id = ? LIMIT 1',
    args: [matchedUser.id],
  });
  const existingChatId = existing.rows[0]?.telegram_chat_id ? String(existing.rows[0].telegram_chat_id) : '';
  if (existingChatId && existingChatId !== chatId) {
    await sendMessage(chatId, t(lang, 'deeplink.already_linked'));
    return;
  }

  // Save chat_id to users table
  await db.execute({
    sql: `UPDATE users SET telegram_chat_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    args: [chatId, matchedUser.id],
  });

  await sendMessage(chatId, [
    `<b>${t(lang, 'deeplink.girl_success')}</b>`,
    '',
    t(lang, 'deeplink.user_welcome', { name: matchedUser.name }),
  ].join('\n'));
}
