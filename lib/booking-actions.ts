'use server';

import crypto from 'crypto';
import { db } from './db';
import { requireBooking } from './auth';
import { safeEncrypt, encrypt, hmacSearch } from './crypto';
import { getSharedAccessToken } from './gcal';
import { normalizeNickname } from './gcal-client-match';

const BREAK_MINUTES = 15; // 15-min break between bookings

// ---------------------------------------------------------------------------
// Client lookup by phone HMAC or nickname
// ---------------------------------------------------------------------------

export interface ClientSearchResult {
  id: number;
  clientNumber: string;
  nickname: string;
  trustLevel: string;
  totalVisits: number;
  noShowCount: number;
  telegramId: string | null;
  lastVisitDate: string | null;
  lastVisitGirl: string | null;
}

/**
 * Real-time Google Contacts lookup. Searches People API, creates booking_client if found.
 * Returns the newly created client or null.
 */
async function lookupGoogleContact(query: string): Promise<ClientSearchResult | null> {
  const shared = await getSharedAccessToken();
  if (!shared) return null;

  const params = new URLSearchParams({
    query,
    readMask: 'names,phoneNumbers',
    pageSize: '5',
  });

  let res: Response;
  try {
    res = await fetch(
      `https://people.googleapis.com/v1/people:searchContacts?${params.toString()}`,
      { headers: { Authorization: `Bearer ${shared.token}` } },
    );
  } catch {
    return null;
  }

  if (!res.ok) return null;

  const data = await res.json() as {
    results?: Array<{
      person?: {
        names?: Array<{ displayName?: string }>;
        phoneNumbers?: Array<{ value?: string }>;
      };
    }>;
  };

  const match = data.results?.[0]?.person;
  if (!match) return null;

  const name = match.names?.[0]?.displayName?.trim();
  if (!name) return null;
  const phone = match.phoneNumbers?.[0]?.value?.trim() ?? null;

  // Check if this contact already exists in DB (by normalized name or phone HMAC)
  const norm = normalizeNickname(name);
  const existingByName = await db.execute({
    sql: `SELECT id, client_number FROM booking_clients WHERE nickname_normalized = ? LIMIT 1`,
    args: [norm],
  });
  if (existingByName.rows.length > 0) {
    // Already exists — just re-search to return full data
    return null; // Let the caller's DB query find it on retry
  }

  if (phone) {
    const hmac = hmacSearch(phone.replace(/[\s\-\(\)]/g, ''));
    const existingByPhone = await db.execute({
      sql: `SELECT id FROM booking_clients WHERE phone_hmac = ? LIMIT 1`,
      args: [hmac],
    });
    if (existingByPhone.rows.length > 0) return null;
  }

  // Create new client from Google Contact
  const maxRes = await db.execute(
    "SELECT MAX(CAST(REPLACE(client_number, 'LG-', '') AS INTEGER)) AS max_num FROM booking_clients WHERE client_number LIKE 'LG-%'"
  );
  const nextNum = Number(maxRes.rows[0]?.max_num ?? 0) + 1;
  const clientNumber = `LG-${nextNum}`;
  const deepLinkToken = crypto.randomBytes(8).toString('hex');

  let phoneEncrypted: string | null = null;
  let phoneHmac: string | null = null;
  if (phone) {
    const cleanPhone = phone.replace(/[\s\-\(\)]/g, '');
    phoneEncrypted = encrypt(cleanPhone);
    phoneHmac = hmacSearch(cleanPhone);
  }

  try {
    const result = await db.execute({
      sql: `INSERT INTO booking_clients (
        client_number, nickname, nickname_normalized, phone_encrypted, phone_hmac,
        deep_link_token, source, trust_level, trust_score,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'google_contacts', 'new', 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      args: [clientNumber, name, norm, phoneEncrypted, phoneHmac, deepLinkToken],
    });

    return {
      id: Number(result.lastInsertRowid),
      clientNumber,
      nickname: name,
      trustLevel: 'new',
      totalVisits: 0,
      noShowCount: 0,
      telegramId: null,
      lastVisitDate: null,
      lastVisitGirl: null,
    };
  } catch {
    return null;
  }
}

export async function searchClient(query: string): Promise<ClientSearchResult | null> {
  await requireBooking();

  if (!query.trim()) return null;

  // Try exact match first, then fuzzy (LIKE) match
  const q = query.trim();
  const result = await db.execute({
    sql: `
      SELECT
        bc.id, bc.client_number, bc.nickname, bc.trust_level,
        bc.total_visits, bc.no_show_count, bc.telegram_id,
        (SELECT b.date FROM bookings_v2 b WHERE b.client_id = bc.id ORDER BY b.date DESC LIMIT 1) AS last_date,
        (SELECT g.name FROM bookings_v2 b JOIN girls g ON g.id = b.girl_id WHERE b.client_id = bc.id ORDER BY b.date DESC LIMIT 1) AS last_girl
      FROM booking_clients bc
      WHERE bc.client_number = ? OR bc.nickname = ?
         OR bc.nickname LIKE ? OR bc.client_number LIKE ?
      ORDER BY
        CASE WHEN bc.client_number = ? OR bc.nickname = ? THEN 0 ELSE 1 END,
        bc.total_visits DESC
      LIMIT 1
    `,
    args: [q, q, `%${q}%`, `%${q}%`, q, q],
  });

  if (result.rows.length === 0) {
    // Fallback: real-time Google Contacts lookup
    if (q.length >= 3) {
      return lookupGoogleContact(q);
    }
    return null;
  }

  const r = result.rows[0];
  return {
    id: Number(r.id),
    clientNumber: String(r.client_number),
    nickname: String(r.nickname),
    trustLevel: String(r.trust_level),
    totalVisits: Number(r.total_visits),
    noShowCount: Number(r.no_show_count),
    telegramId: r.telegram_id ? String(r.telegram_id) : null,
    lastVisitDate: r.last_date ? String(r.last_date) : null,
    lastVisitGirl: r.last_girl ? String(r.last_girl) : null,
  };
}

export async function searchClients(query: string): Promise<ClientSearchResult[]> {
  await requireBooking();

  const q = query.trim();
  if (!q || q.length < 2) return [];

  const result = await db.execute({
    sql: `
      SELECT
        bc.id, bc.client_number, bc.nickname, bc.trust_level,
        bc.total_visits, bc.no_show_count, bc.telegram_id,
        (SELECT b.date FROM bookings_v2 b WHERE b.client_id = bc.id ORDER BY b.date DESC LIMIT 1) AS last_date,
        (SELECT g.name FROM bookings_v2 b JOIN girls g ON g.id = b.girl_id WHERE b.client_id = bc.id ORDER BY b.date DESC LIMIT 1) AS last_girl
      FROM booking_clients bc
      WHERE bc.nickname LIKE ? OR bc.client_number LIKE ?
      ORDER BY bc.total_visits DESC
      LIMIT 8
    `,
    args: [`%${q}%`, `%${q}%`],
  });

  const clients = result.rows.map((r) => ({
    id: Number(r.id),
    clientNumber: String(r.client_number),
    nickname: String(r.nickname),
    trustLevel: String(r.trust_level),
    totalVisits: Number(r.total_visits),
    noShowCount: Number(r.no_show_count),
    telegramId: r.telegram_id ? String(r.telegram_id) : null,
    lastVisitDate: r.last_date ? String(r.last_date) : null,
    lastVisitGirl: r.last_girl ? String(r.last_girl) : null,
  }));

  // Fallback: if no DB results, try Google Contacts
  if (clients.length === 0 && q.length >= 3) {
    const googleResult = await lookupGoogleContact(q);
    if (googleResult) return [googleResult];
  }

  return clients;
}

// ---------------------------------------------------------------------------
// Available girls for a given date
// ---------------------------------------------------------------------------

export interface AvailableGirl {
  id: number;
  name: string;
  photoUrl: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  locationName: string | null;
  isWorking: boolean;
  bookedSlots: string[]; // ["14:00-15:00", "17:00-18:00"]
  allowedDurations: number[] | null; // null = all durations, e.g. [60] = only 60min
  girlType: string; // 'apartment' | 'escort_only' | 'both'
}

export async function getAvailableGirls(date: string): Promise<AvailableGirl[]> {
  await requireBooking();

  const d = new Date(date + 'T12:00:00');
  const jsDay = d.getDay();
  const dayOfWeek = jsDay === 0 ? 6 : jsDay - 1;

  const result = await db.execute({
    sql: `
      SELECT
        g.id, g.name, g.girl_type, g.booking_allowed_durations,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url,
        gs.start_time AS shift_start, gs.end_time AS shift_end,
        l.display_name AS location_name,
        se.exception_type AS exception_type, se.start_time AS ex_start, se.end_time AS ex_end
      FROM girls g
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, location_id,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN locations l ON l.id = gs.location_id
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.status IN ('active', 'inactive')
      ORDER BY
        CASE WHEN gs.start_time IS NOT NULL THEN 0 ELSE 1 END,
        g.name
    `,
    args: [dayOfWeek, date, date],
  });

  // Get existing bookings for this date
  const bookingsRes = await db.execute({
    sql: `SELECT girl_id, start_time, end_time FROM bookings_v2 WHERE date = ? AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl')`,
    args: [date],
  });
  const bookedByGirl = new Map<number, string[]>();
  for (const r of bookingsRes.rows) {
    const gid = Number(r.girl_id);
    const slots = bookedByGirl.get(gid) ?? [];
    slots.push(`${String(r.start_time).substring(0, 5)}-${String(r.end_time).substring(0, 5)}`);
    bookedByGirl.set(gid, slots);
  }

  return result.rows.map((r) => {
    const exType = r.exception_type ? String(r.exception_type) : null;
    let shiftStart = r.shift_start ? String(r.shift_start).substring(0, 5) : null;
    let shiftEnd = r.shift_end ? String(r.shift_end).substring(0, 5) : null;

    if (exType === 'unavailable') { shiftStart = null; shiftEnd = null; }
    else if (exType === 'custom_hours') {
      shiftStart = r.ex_start ? String(r.ex_start).substring(0, 5) : shiftStart;
      shiftEnd = r.ex_end ? String(r.ex_end).substring(0, 5) : shiftEnd;
    }

    const gt = String(r.girl_type ?? 'apartment');
    return {
      id: Number(r.id),
      name: String(r.name),
      photoUrl: r.photo_url ? String(r.photo_url) : null,
      shiftStart,
      shiftEnd,
      locationName: gt === 'escort_only' ? 'Escort' : (r.location_name ? String(r.location_name) : null),
      isWorking: shiftStart !== null && shiftEnd !== null,
      girlType: gt,
      bookedSlots: bookedByGirl.get(Number(r.id)) ?? [],
      allowedDurations: r.booking_allowed_durations
        ? JSON.parse(String(r.booking_allowed_durations)) as number[]
        : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Available time slots for a girl on a date
// ---------------------------------------------------------------------------

export async function getAvailableSlots(
  girlId: number,
  date: string,
  durationMinutes: number,
): Promise<{ time: string; available: boolean }[]> {
  await requireBooking();

  const d = new Date(date + 'T12:00:00');
  const jsDay = d.getDay();
  const dayOfWeek = jsDay === 0 ? 6 : jsDay - 1;

  // Get girl's shift
  const shiftRes = await db.execute({
    sql: `
      SELECT gs.start_time, gs.end_time, se.exception_type AS ex_type, se.start_time AS ex_start, se.end_time AS ex_end
      FROM girls g
      LEFT JOIN (
        SELECT girl_id, start_time, end_time,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules WHERE girl_id = ? AND day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.id = ?
    `,
    args: [girlId, dayOfWeek, date, date, girlId],
  });

  if (shiftRes.rows.length === 0) return [];

  const row = shiftRes.rows[0];
  const exType = row.ex_type ? String(row.ex_type) : null;
  let shiftStart = row.start_time ? String(row.start_time).substring(0, 5) : null;
  let shiftEnd = row.end_time ? String(row.end_time).substring(0, 5) : null;

  if (exType === 'unavailable') return [];
  if (exType === 'custom_hours') {
    shiftStart = row.ex_start ? String(row.ex_start).substring(0, 5) : shiftStart;
    shiftEnd = row.ex_end ? String(row.ex_end).substring(0, 5) : shiftEnd;
  }

  if (!shiftStart || !shiftEnd) return [];

  // Per-girl booking config (Emily etc.)
  const configRes = await db.execute({
    sql: 'SELECT booking_start_offset, booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
    args: [girlId],
  });
  const configRow = configRes.rows[0];
  const startOffset = configRow?.booking_start_offset ? Number(configRow.booking_start_offset) : 0;
  const girlBreak = configRow?.booking_break_minutes ? Number(configRow.booking_break_minutes) : BREAK_MINUTES;

  // Get existing bookings + drafts + locks (matches TG bot)
  const [bookingsRes, draftsRes, locksRes] = await Promise.all([
    db.execute({
      sql: `SELECT start_time, end_time FROM bookings_v2 WHERE girl_id = ? AND date = ? AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl')`,
      args: [girlId, date],
    }),
    db.execute({
      sql: `SELECT start_time, end_time FROM booking_drafts WHERE girl_id = ? AND date = ? AND is_converted = 0 AND expires_at > datetime('now') AND start_time IS NOT NULL`,
      args: [girlId, date],
    }),
    db.execute({
      sql: `SELECT start_time, end_time FROM slot_locks WHERE girl_id = ? AND date = ? AND expires_at > datetime('now')`,
      args: [girlId, date],
    }),
  ]);

  // --- Slot generation (matches TG bot computeFreeSlots algorithm) ---
  const [sh, sm] = shiftStart.split(':').map(Number);
  const [eh, em] = shiftEnd.split(':').map(Number);
  const shiftStartMin = sh * 60 + sm + startOffset;
  const shiftEndMin = eh * 60 + em;

  // For today: skip slots that already passed (Prague timezone)
  const pragueNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  const todayStr = `${pragueNow.getFullYear()}-${String(pragueNow.getMonth() + 1).padStart(2, '0')}-${String(pragueNow.getDate()).padStart(2, '0')}`;
  const isToday = date === todayStr;
  const nowMin = isToday ? pragueNow.getHours() * 60 + pragueNow.getMinutes() : 0;

  // Parse all blocked ranges into numeric form (bookings + drafts + locks)
  const sortedBlocked = [...bookingsRes.rows, ...draftsRes.rows, ...locksRes.rows].map((r) => {
    const [bsh, bsm] = String(r.start_time).substring(0, 5).split(':').map(Number);
    const [beh, bem] = String(r.end_time).substring(0, 5).split(':').map(Number);
    return { start: bsh * 60 + bsm, end: beh * 60 + bem };
  }).sort((a, b) => a.start - b.start);

  // Build candidate times: regular 30min grid + post-booking gap slots
  const candidates = new Set<number>();
  const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
  for (let m = roundedShiftStart; m < shiftEndMin; m += 30) {
    candidates.add(m);
  }
  for (const b of sortedBlocked) {
    const afterBlock = Math.ceil((b.end + girlBreak) / 15) * 15;
    candidates.add(afterBlock);
  }

  const slots: { time: string; available: boolean }[] = [];

  for (const min of [...candidates].sort((a, b) => a - b)) {
    if (isToday && min < nowMin) continue;
    if (min >= shiftEndMin) continue;
    if (min < shiftStartMin) continue;

    const h = Math.floor(min / 60);
    const m = min % 60;
    const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const endMin = min + durationMinutes;

    // Check: does slot fit before shift end?
    if (endMin > shiftEndMin) continue;

    // Check overlap with existing bookings (including break buffer)
    const isBlocked = sortedBlocked.some((b) =>
      min < b.end + girlBreak && endMin > b.start
    );

    // Check: enough gap before next booking?
    const nextBlock = sortedBlocked.find((b) => b.start > min);
    const gapBlocked = nextBlock ? (min + durationMinutes + girlBreak > nextBlock.start) : false;

    const isAvailable = !isBlocked && !gapBlocked;

    slots.push({ time, available: isAvailable });
  }

  return slots;
}

// ---------------------------------------------------------------------------
// Create booking
// ---------------------------------------------------------------------------

export interface CreateBookingInput {
  clientId: number;
  girlId: number;
  date: string;
  startTime: string;
  durationMinutes: number;
  channel: string;
  notes?: string;
}

export async function createBooking(input: CreateBookingInput): Promise<{ id: number } | { error: string }> {
  const user = await requireBooking();

  // Calculate end time
  const [h, m] = input.startTime.split(':').map(Number);
  const endMin = h * 60 + m + input.durationMinutes;
  const endH = Math.floor(endMin / 60);
  const endM = endMin % 60;
  const endTime = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;

  // Buffered times for 10-min break check
  const bufStartMin = h * 60 + m - BREAK_MINUTES;
  const bufStart = `${String(Math.floor(bufStartMin / 60)).padStart(2, '0')}:${String(bufStartMin % 60).padStart(2, '0')}`;
  const bufEndMin2 = endMin + BREAK_MINUTES;
  const bufEnd = `${String(Math.floor(bufEndMin2 / 60)).padStart(2, '0')}:${String(bufEndMin2 % 60).padStart(2, '0')}`;

  // Check for conflicts (including BREAK_MINUTES buffer) — bookings + locks + drafts
  const conflicts = await db.execute({
    sql: `
      SELECT id FROM bookings_v2
      WHERE girl_id = ? AND date = ?
        AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
        AND start_time < ? AND end_time > ?
      UNION ALL
      SELECT id FROM slot_locks
      WHERE girl_id = ? AND date = ?
        AND expires_at > datetime('now')
        AND start_time < ? AND end_time > ?
      UNION ALL
      SELECT id FROM booking_drafts
      WHERE girl_id = ? AND date = ?
        AND is_converted = 0 AND expires_at > datetime('now')
        AND start_time IS NOT NULL
        AND start_time < ? AND end_time > ?
    `,
    args: [
      input.girlId, input.date, bufEnd, bufStart,
      input.girlId, input.date, bufEnd, bufStart,
      input.girlId, input.date, bufEnd, bufStart,
    ],
  });

  if (conflicts.rows.length > 0) {
    return { error: 'Casovy konflikt — termin je obsazeny.' };
  }

  // Get girl name for points calculation
  const girlRes = await db.execute({
    sql: 'SELECT name FROM girls WHERE id = ?',
    args: [input.girlId],
  });
  const girlName = girlRes.rows[0] ? String(girlRes.rows[0].name) : '?';

  // Get price from pricing_plans
  const priceRes = await db.execute({
    sql: 'SELECT price FROM pricing_plans WHERE duration = ? LIMIT 1',
    args: [input.durationMinutes],
  });
  const price = priceRes.rows[0] ? Number(priceRes.rows[0].price) : null;

  // Points based on duration
  const { getPointsForDuration } = await import('./booking-loyalty');
  const points = getPointsForDuration(input.durationMinutes);

  // Get location from girl's schedule for this date
  const d = new Date(input.date + 'T12:00:00');
  const jsDay = d.getDay();
  const dayOfWeek = jsDay === 0 ? 6 : jsDay - 1;
  const locRes = await db.execute({
    sql: `
      SELECT gs.location_id FROM girl_schedules gs
      WHERE gs.girl_id = ? AND gs.day_of_week = ? AND gs.is_active = 1
        AND (gs.effective_from IS NULL OR gs.effective_from <= ?)
      ORDER BY gs.effective_from DESC NULLS LAST LIMIT 1
    `,
    args: [input.girlId, dayOfWeek, input.date],
  });
  const locationId = locRes.rows[0] ? Number(locRes.rows[0].location_id) : null;

  // Location-level stagger: no two bookings at the same location
  // can start within BREAK_MINUTES of each other (clients must not meet)
  if (locationId) {
    const startMin = h * 60 + m;
    const staggerFromMin = Math.max(0, startMin - BREAK_MINUTES);
    const staggerToMin = startMin + BREAK_MINUTES;
    const staggerFrom = `${String(Math.floor(staggerFromMin / 60)).padStart(2, '0')}:${String(staggerFromMin % 60).padStart(2, '0')}`;
    const staggerTo = `${String(Math.floor(staggerToMin / 60)).padStart(2, '0')}:${String(staggerToMin % 60).padStart(2, '0')}`;

    const locationConflicts = await db.execute({
      sql: `
        SELECT b.id, g.name AS girl_name, b.start_time FROM bookings_v2 b
        JOIN girls g ON g.id = b.girl_id
        WHERE b.location_id = ? AND b.date = ? AND b.girl_id != ?
          AND b.status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
          AND b.start_time >= ? AND b.start_time < ?
      `,
      args: [locationId, input.date, input.girlId, staggerFrom, staggerTo],
    });

    if (locationConflicts.rows.length > 0) {
      const other = locationConflicts.rows[0];
      return { error: `Kolize na pobocce — ${String(other.girl_name)} ma rezervaci v ${String(other.start_time).substring(0, 5)}. Mezi rezervacemi na stejne pobocce musi byt alespon ${BREAK_MINUTES} min rozestup.` };
    }
  }

  const result = await db.execute({
    sql: `
      INSERT INTO bookings_v2 (
        client_id, girl_id, location_id, date, start_time, end_time,
        duration_minutes, price, points_earned, status, channel,
        source, notes_encrypted, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, 'manual', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `,
    args: [
      input.clientId, input.girlId, locationId, input.date,
      input.startTime, endTime, input.durationMinutes,
      price, points, input.channel,
      safeEncrypt(input.notes ?? null), user.id,
    ],
  });

  const bookingId = Number(result.lastInsertRowid);

  // Update client total_points (total_visits incremented when booking is completed)
  await db.execute({
    sql: 'UPDATE booking_clients SET total_points = total_points + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    args: [points, input.clientId],
  });

  // Get client info for notification + discount check
  const clientRes = await db.execute({
    sql: 'SELECT nickname, total_visits FROM booking_clients WHERE id = ?',
    args: [input.clientId],
  });
  const clientName = clientRes.rows[0] ? String(clientRes.rows[0].nickname) : 'Klient';
  const clientVisits = clientRes.rows[0] ? Number(clientRes.rows[0].total_visits) : 0;

  // Check if upcoming visit triggers a discount
  const { getUpcomingDiscount } = await import('./booking-loyalty');
  const upcoming = getUpcomingDiscount(clientVisits);
  const discountNote = upcoming.hasDiscount
    ? (upcoming.visitNumber === 1
        ? `NOVY KLIENT — sleva ${upcoming.amount} Kc`
        : `${upcoming.visitNumber}. navsteva — sleva ${upcoming.amount} Kc`)
    : undefined;

  // Send push + Telegram notification to the girl (fire and forget)
  import('./push').then(({ sendPushToGirl }) => {
    sendPushToGirl(input.girlId, {
      title: 'Nova rezervace',
      body: `${clientName} — ${input.date} ${input.startTime}–${endTime} (${input.durationMinutes} min)`,
      url: '/studio/dashboard',
      tag: `booking-${bookingId}`,
    }).catch(() => {});
  }).catch(() => {});

  // Telegram notification to girl
  try {
    const { notifyGirlNewBooking, getGirlLang } = await import('./telegram');
    const chatRes = await db.execute({
      sql: "SELECT telegram_chat_id FROM users WHERE girl_id = ? AND role = 'girl' AND telegram_chat_id IS NOT NULL LIMIT 1",
      args: [input.girlId],
    });
    if (chatRes.rows[0]?.telegram_chat_id) {
      const lang = await getGirlLang(input.girlId);
      await notifyGirlNewBooking(
        String(chatRes.rows[0].telegram_chat_id),
        bookingId, input.date, input.startTime, endTime, input.durationMinutes, lang,
        { clientName, discountNote },
      );
    }
  } catch (e) {
    console.error('[booking-actions] TG notification failed:', e);
  }

  // Add discount note to booking if applicable
  if (discountNote) {
    await db.execute({
      sql: `UPDATE bookings_v2 SET notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND (notes IS NULL OR notes = '')`,
      args: [`💰 ${discountNote}`, bookingId],
    }).catch(() => {});
  }

  // Push to girl's Google Calendar (if connected)
  import('./gcal').then(({ pushBookingToGCal }) => {
    pushBookingToGCal({
      girlId: input.girlId,
      bookingId,
      clientNickname: clientName,
      date: input.date,
      startTime: input.startTime,
      endTime,
      durationMinutes: input.durationMinutes,
    }).catch(() => {});
  }).catch(() => {});

  return { id: bookingId };
}

// ---------------------------------------------------------------------------
// Create break/pause (no client)
// ---------------------------------------------------------------------------

export async function createBreak(input: {
  girlId: number;
  date: string;
  startTime: string;
  durationMinutes: number;
  notes?: string;
}): Promise<{ id: number } | { error: string }> {
  const user = await requireBooking();

  // Calculate end time
  const [h, m] = input.startTime.split(':').map(Number);
  const endMin = h * 60 + m + input.durationMinutes;
  const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;

  // Buffered times for 10-min break check
  const bufStartMin = h * 60 + m - BREAK_MINUTES;
  const bufStart = `${String(Math.floor(Math.max(0, bufStartMin) / 60)).padStart(2, '0')}:${String(Math.max(0, bufStartMin) % 60).padStart(2, '0')}`;
  const bufEndMin2 = endMin + BREAK_MINUTES;
  const bufEnd = `${String(Math.floor(bufEndMin2 / 60)).padStart(2, '0')}:${String(bufEndMin2 % 60).padStart(2, '0')}`;

  // Check for conflicts (including BREAK_MINUTES buffer) — bookings + locks + drafts
  const conflicts = await db.execute({
    sql: `
      SELECT id FROM bookings_v2
      WHERE girl_id = ? AND date = ?
        AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
        AND start_time < ? AND end_time > ?
      UNION ALL
      SELECT id FROM slot_locks
      WHERE girl_id = ? AND date = ?
        AND expires_at > datetime('now')
        AND start_time < ? AND end_time > ?
      UNION ALL
      SELECT id FROM booking_drafts
      WHERE girl_id = ? AND date = ?
        AND is_converted = 0 AND expires_at > datetime('now')
        AND start_time IS NOT NULL
        AND start_time < ? AND end_time > ?
    `,
    args: [
      input.girlId, input.date, bufEnd, bufStart,
      input.girlId, input.date, bufEnd, bufStart,
      input.girlId, input.date, bufEnd, bufStart,
    ],
  });

  if (conflicts.rows.length > 0) {
    return { error: 'Casovy konflikt — termin je obsazeny.' };
  }

  // Get location from girl's schedule for this date
  const d = new Date(input.date + 'T12:00:00');
  const jsDay = d.getDay();
  const dayOfWeek = jsDay === 0 ? 6 : jsDay - 1;
  const locRes = await db.execute({
    sql: `
      SELECT gs.location_id FROM girl_schedules gs
      WHERE gs.girl_id = ? AND gs.day_of_week = ? AND gs.is_active = 1
        AND (gs.effective_from IS NULL OR gs.effective_from <= ?)
      ORDER BY gs.effective_from DESC NULLS LAST LIMIT 1
    `,
    args: [input.girlId, dayOfWeek, input.date],
  });
  const locationId = locRes.rows[0] ? Number(locRes.rows[0].location_id) : null;

  const result = await db.execute({
    sql: `
      INSERT INTO bookings_v2 (
        client_id, girl_id, location_id, date, start_time, end_time,
        duration_minutes, price, points_earned, status, channel,
        source, booking_type, needs_confirmation, confirmation_step,
        notes_encrypted, created_by, created_at, updated_at
      ) VALUES (0, ?, ?, ?, ?, ?, ?, 0, 0, 'confirmed', 'admin', 'manual', 'break', 0, 4,
        ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `,
    args: [
      input.girlId, locationId, input.date,
      input.startTime, endTime, input.durationMinutes,
      safeEncrypt(input.notes ?? 'Pauza'), user.id,
    ],
  });

  const breakId = Number(result.lastInsertRowid);

  // Push break/pause to girl's Google Calendar (if connected)
  import('./gcal').then(({ pushBookingToGCal }) => {
    pushBookingToGCal({
      girlId: input.girlId,
      bookingId: breakId,
      clientNickname: '⏸️ Pauza',
      date: input.date,
      startTime: input.startTime,
      endTime,
      durationMinutes: input.durationMinutes,
    }).catch(() => {});
  }).catch(() => {});

  return { id: breakId };
}

// ---------------------------------------------------------------------------
// Create new client (quick inline)
// ---------------------------------------------------------------------------

export async function createClient(
  nickname: string,
  channel: string,
): Promise<{ id: number; clientNumber: string; isExisting?: boolean }> {
  await requireBooking();

  // Dedup check: case-insensitive + normalized nickname match
  const normalized = normalizeNickname(nickname);

  const existing = await db.execute({
    sql: `SELECT id, client_number, nickname FROM booking_clients
          WHERE LOWER(nickname) = LOWER(?) OR nickname_normalized = ?
          LIMIT 1`,
    args: [nickname, normalized],
  });

  if (existing.rows.length > 0) {
    return {
      id: Number(existing.rows[0].id),
      clientNumber: String(existing.rows[0].client_number),
      isExisting: true,
    };
  }

  // Generate client number
  const countRes = await db.execute('SELECT COUNT(*) AS c FROM booking_clients');
  const count = Number(countRes.rows[0]?.c ?? 0);
  const clientNumber = `KLIENT${String(count + 1).padStart(4, '0')}`;

  const result = await db.execute({
    sql: `
      INSERT INTO booking_clients (client_number, nickname, nickname_normalized, source, trust_level, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'new', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `,
    args: [clientNumber, nickname, normalized, channel],
  });

  return {
    id: Number(result.lastInsertRowid),
    clientNumber,
  };
}

// ---------------------------------------------------------------------------
// Update booking status (confirm, complete, cancel, no-show, etc.)
// ---------------------------------------------------------------------------

export async function updateBookingStatus(
  bookingId: number,
  newStatus: string,
  cancelReason?: string,
): Promise<{ ok: true } | { error: string }> {
  const user = await requireBooking();
  const isAdmin = user.role === 'admin';

  const validStatuses = [
    'confirmed', 'completed', 'in_progress',
    'no_show', 'cancelled_client', 'cancelled_girl',
    'declined', 'rescheduled',
  ];
  if (!validStatuses.includes(newStatus)) {
    return { error: 'Neplatny status' };
  }

  // Operator must provide cancel reason
  if (!isAdmin && ['cancelled_client', 'cancelled_girl', 'declined'].includes(newStatus)) {
    if (!cancelReason || cancelReason.trim().length === 0) {
      return { error: 'Musis zadat duvod zruseni' };
    }
  }

  const current = await db.execute({
    sql: `SELECT b.id, b.status, b.client_id, b.price, b.date, b.start_time, b.end_time,
                 b.duration_minutes, g.name AS girl_name
          FROM bookings_v2 b
          LEFT JOIN girls g ON g.id = b.girl_id
          WHERE b.id = ?`,
    args: [bookingId],
  });
  if (current.rows.length === 0) {
    return { error: 'Rezervace nenalezena' };
  }

  const booking = current.rows[0];
  const oldStatus = String(booking.status);

  // Admin can change status from ANY state
  if (!isAdmin) {
    const allowedTransitions: Record<string, string[]> = {
      pending: ['confirmed', 'declined', 'cancelled_client'],
      confirmed: ['completed', 'in_progress', 'no_show', 'cancelled_client', 'cancelled_girl', 'rescheduled'],
      in_progress: ['completed', 'no_show'],
    };

    const allowed = allowedTransitions[oldStatus];
    if (!allowed || !allowed.includes(newStatus)) {
      return { error: `Nelze zmenit stav z "${oldStatus}" na "${newStatus}"` };
    }
  }

  const setClauses = ['status = ?', 'updated_at = CURRENT_TIMESTAMP'];
  const args: (string | number | null)[] = [newStatus];

  if (['cancelled_client', 'cancelled_girl', 'declined'].includes(newStatus)) {
    setClauses.push('cancel_reason = ?', 'cancel_reason_encrypted = ?', 'cancelled_at = CURRENT_TIMESTAMP');
    setClauses.push('girl_arrival_sent = 1', 'arrival_reminder_sent = 2');
    args.push(cancelReason ?? null, safeEncrypt(cancelReason ?? null));
  }

  if (newStatus === 'confirmed') {
    setClauses.push('needs_confirmation = 0', 'confirmation_step = 4', 'confirmed_at = CURRENT_TIMESTAMP');
  }

  if (newStatus === 'completed') {
    setClauses.push('completed_at = CURRENT_TIMESTAMP');
  }

  args.push(bookingId);

  await db.execute({
    sql: `UPDATE bookings_v2 SET ${setClauses.join(', ')} WHERE id = ?`,
    args,
  });

  // Sync status to Google Calendar
  if (['cancelled_client', 'cancelled_girl', 'declined'].includes(newStatus)) {
    import('./gcal').then(({ removeBookingFromGCal }) => {
      removeBookingFromGCal(bookingId).catch(() => {});
    }).catch(() => {});

    // Mark pending reminders as sent so cron doesn't send them
    db.execute({
      sql: 'UPDATE booking_reminders SET sent = 1 WHERE booking_id = ? AND sent = 0',
      args: [bookingId],
    }).catch(() => {});
  } else if (['in_progress', 'completed', 'no_show', 'confirmed'].includes(newStatus)) {
    import('./gcal').then(({ syncBookingStatusToGCal }) => {
      syncBookingStatusToGCal(bookingId, newStatus).catch(() => {});
    }).catch(() => {});
  }

  if (newStatus === 'no_show') {
    const clientId = Number(booking.client_id);
    await db.execute({
      sql: 'UPDATE booking_clients SET no_show_count = no_show_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [clientId],
    });
    // Trust score: -30
    const { updateTrustScore } = await import('./trust-score');
    await updateTrustScore(clientId, 'no_show', undefined, bookingId).catch(() => {});

    // Recalculate trust level (may demote)
    const { calculateTrustLevel } = await import('./booking-loyalty');
    const clientRes = await db.execute({
      sql: 'SELECT total_visits, no_show_count, trust_level FROM booking_clients WHERE id = ?',
      args: [clientId],
    });
    if (clientRes.rows.length > 0) {
      const c = clientRes.rows[0];
      const newTrust = calculateTrustLevel(Number(c.total_visits), Number(c.no_show_count));
      if (newTrust !== String(c.trust_level)) {
        await db.execute({
          sql: 'UPDATE booking_clients SET trust_level = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          args: [newTrust, clientId],
        });
      }
    }
  }

  // cancelled_girl: client showed up but girl cancelled — credit the visit
  if (newStatus === 'cancelled_girl') {
    const clientId = Number(booking.client_id);

    // If correcting a no_show → reverse penalty first
    if (oldStatus === 'no_show') {
      await db.execute({
        sql: `UPDATE booking_clients
              SET no_show_count = MAX(0, no_show_count - 1), updated_at = CURRENT_TIMESTAMP
              WHERE id = ?`,
        args: [clientId],
      });
      const { updateTrustScore } = await import('./trust-score');
      await updateTrustScore(clientId, 'no_show_reversal', undefined, bookingId).catch(() => {});
    }

    // Count visit (client showed up) but NOT revenue (booking didn't happen)
    await db.execute({
      sql: 'UPDATE booking_clients SET total_visits = total_visits + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [clientId],
    });

    // Trust score: +10 (same as completed visit)
    const { updateTrustScore } = await import('./trust-score');
    await updateTrustScore(clientId, 'completed_visit', undefined, bookingId).catch(() => {});

    // Recalculate trust level + loyalty discount
    const { calculateTrustLevel, checkLoyaltyDiscount } = await import('./booking-loyalty');
    const clientRes = await db.execute({
      sql: 'SELECT total_visits, no_show_count, trust_level, telegram_id FROM booking_clients WHERE id = ?',
      args: [clientId],
    });
    if (clientRes.rows.length > 0) {
      const c = clientRes.rows[0];
      const visits = Number(c.total_visits);
      const noShows = Number(c.no_show_count);
      const currentTrust = String(c.trust_level);
      const telegramId = c.telegram_id ? String(c.telegram_id) : null;

      const newTrust = calculateTrustLevel(visits, noShows);
      if (newTrust !== currentTrust) {
        await db.execute({
          sql: 'UPDATE booking_clients SET trust_level = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          args: [newTrust, clientId],
        });
      }

      const discount = checkLoyaltyDiscount(visits, newTrust);
      if (discount.eligible && telegramId) {
        const { sendMessage } = await import('./telegram');
        await sendMessage(telegramId, [
          `🎉 Gratulujeme! Toto byla vase ${discount.visitNumber}. navsteva!`,
          `💰 Ziskali jste slevu ${discount.amount} Kc na dalsi rezervaci.`,
          '',
          'Sleva bude automaticky aplikovana pri dalsi rezervaci.',
        ].join('\n')).catch(() => {});
      }
    }
  }

  if (newStatus === 'completed') {
    const clientId = Number(booking.client_id);
    await db.execute({
      sql: 'UPDATE booking_clients SET total_visits = total_visits + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [clientId],
    });
    if (booking.price) {
      await db.execute({
        sql: 'UPDATE booking_clients SET total_spent = total_spent + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        args: [Number(booking.price), clientId],
      });
    }

    // Trust score: +10
    const { updateTrustScore } = await import('./trust-score');
    await updateTrustScore(clientId, 'completed_visit', undefined, bookingId).catch(() => {});

    // Recalculate trust level + loyalty discount
    const { calculateTrustLevel, checkLoyaltyDiscount } = await import('./booking-loyalty');
    const clientRes = await db.execute({
      sql: 'SELECT total_visits, no_show_count, trust_level, telegram_id FROM booking_clients WHERE id = ?',
      args: [clientId],
    });
    if (clientRes.rows.length > 0) {
      const c = clientRes.rows[0];
      const visits = Number(c.total_visits);
      const noShows = Number(c.no_show_count);
      const currentTrust = String(c.trust_level);
      const telegramId = c.telegram_id ? String(c.telegram_id) : null;

      const newTrust = calculateTrustLevel(visits, noShows);
      if (newTrust !== currentTrust) {
        await db.execute({
          sql: 'UPDATE booking_clients SET trust_level = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          args: [newTrust, clientId],
        });
      }

      const discount = checkLoyaltyDiscount(visits, newTrust);
      if (discount.eligible && telegramId) {
        const { sendMessage } = await import('./telegram');
        await sendMessage(telegramId, [
          `🎉 Gratulujeme! Toto byla vase ${discount.visitNumber}. navsteva!`,
          `💰 Ziskali jste slevu ${discount.amount} Kc na dalsi rezervaci.`,
          '',
          'Sleva bude automaticky aplikovana pri dalsi rezervaci.',
        ].join('\n')).catch(() => {});
      }
    }
  }

  await db.execute({
    sql: `INSERT INTO booking_audit_log (booking_id, user_id, action, actor_type, details, severity, created_at)
          VALUES (?, ?, 'status_change', 'user', ?, 'info', CURRENT_TIMESTAMP)`,
    args: [bookingId, user.id, `${oldStatus} -> ${newStatus}${cancelReason ? ': ' + cancelReason : ''}`],
  });

  // Notify client via Telegram when admin cancels booking
  if (['cancelled_client', 'cancelled_girl', 'declined'].includes(newStatus) && booking.client_id) {
    notifyClientCancelled(Number(booking.client_id), {
      date: String(booking.date),
      startTime: String(booking.start_time).substring(0, 5),
      endTime: String(booking.end_time).substring(0, 5),
      duration: Number(booking.duration_minutes),
      girlName: booking.girl_name ? String(booking.girl_name) : '?',
      reason: cancelReason ?? null,
    }).catch(() => {});
  }

  return { ok: true };
}

async function notifyClientCancelled(
  clientId: number,
  info: { date: string; startTime: string; endTime: string; duration: number; girlName: string; reason: string | null },
): Promise<void> {
  const client = await db.execute({
    sql: 'SELECT telegram_id, language FROM booking_clients WHERE id = ? AND telegram_id IS NOT NULL LIMIT 1',
    args: [clientId],
  });
  if (client.rows.length === 0) return;

  const chatId = String(client.rows[0].telegram_id);
  const lang = String(client.rows[0].language ?? 'cs');

  const { sendMessage } = await import('./telegram');
  const { t } = await import('./telegram-i18n');

  const [y, m, d] = info.date.split('-');
  const dateLabel = `${d}.${m}.`;
  const lines = [
    t(lang as 'cs' | 'en' | 'uk', 'notif.booking_cancelled'),
    `${info.girlName}, ${dateLabel} ${info.startTime}–${info.endTime} (${info.duration} min)`,
  ];
  if (info.reason) {
    lines.push(t(lang as 'cs' | 'en' | 'uk', 'notif.reason', { reason: info.reason }));
  }

  await sendMessage(chatId, lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Week schedules for ALL active girls (for quick booking panel)
// ---------------------------------------------------------------------------

export interface DaySchedule {
  date: string;       // "2026-09-14"
  dayOfWeek: number;
  dayName: string;    // "NEDELE"
  dateLabel: string;  // "14.9 NEDELE"
  shiftStart: string | null;
  shiftEnd: string | null;
  locationName: string | null;
}

export interface GirlSummary {
  id: number;
  name: string;
  photoUrl: string | null;
  allowedDurations: number[] | null; // null = all durations, e.g. [60] = only 60min
}

const CZECH_DAYS = ['NEDELE', 'PONDELI', 'UTERY', 'STREDA', 'CTVRTEK', 'PATEK', 'SOBOTA'];

function formatDateLabel(date: string): string {
  const d = new Date(date + 'T12:00:00');
  return `${d.getDate()}.${d.getMonth() + 1} ${CZECH_DAYS[d.getDay()]}`;
}

export async function getWeekSchedulesForAll(): Promise<{
  girls: GirlSummary[];
  schedules: Record<number, DaySchedule[]>;
}> {
  await requireBooking();

  // Build day range: from today to Sunday of the current week (Prague timezone)
  // After midnight Sunday → shows next Mon-Sun
  const now = new Date();
  const pragueDate = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  const jsToday = pragueDate.getDay(); // 0=Sun..6=Sat
  // Days remaining until Sunday (inclusive): Sun=0, Mon=6, Tue=5, ..., Sat=1
  const daysUntilSunday = jsToday === 0 ? 0 : 7 - jsToday;
  // Include today + remaining days until Sunday
  const totalDays = daysUntilSunday + 1;
  const days: { date: string; dayOfWeek: number }[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(pragueDate);
    d.setDate(d.getDate() + i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const jsDay = d.getDay();
    days.push({ date: dateStr, dayOfWeek: jsDay === 0 ? 6 : jsDay - 1 });
  }

  // Get all active girls
  const girlsRes = await db.execute({
    sql: `
      SELECT g.id, g.name, g.booking_allowed_durations,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url
      FROM girls g WHERE g.status = 'active' ORDER BY g.name
    `,
    args: [],
  });

  const girls: GirlSummary[] = girlsRes.rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    photoUrl: r.photo_url ? String(r.photo_url) : null,
    allowedDurations: r.booking_allowed_durations
      ? JSON.parse(String(r.booking_allowed_durations)) as number[]
      : null,
  }));

  const girlIds = girls.map((g) => g.id);
  if (girlIds.length === 0) return { girls, schedules: {} };

  // Get all schedules for these girls for all 7 day_of_week values
  const schedulesRes = await db.execute({
    sql: `
      SELECT gs.girl_id, gs.day_of_week, gs.start_time, gs.end_time, l.display_name AS location_name
      FROM girl_schedules gs
      LEFT JOIN locations l ON l.id = gs.location_id
      WHERE gs.girl_id IN (${girlIds.map(() => '?').join(',')})
        AND gs.is_active = 1
      ORDER BY gs.girl_id, gs.day_of_week, gs.effective_from DESC NULLS LAST
    `,
    args: [...girlIds],
  });

  // Build lookup: girlId -> dayOfWeek -> first match (most recent effective_from)
  const shiftLookup = new Map<string, { start: string; end: string; location: string | null }>();
  for (const r of schedulesRes.rows) {
    const key = `${r.girl_id}_${r.day_of_week}`;
    if (!shiftLookup.has(key)) {
      shiftLookup.set(key, {
        start: String(r.start_time).substring(0, 5),
        end: String(r.end_time).substring(0, 5),
        location: r.location_name ? String(r.location_name) : null,
      });
    }
  }

  // Get exceptions for the 7-day range
  const dateStrs = days.map((d) => d.date);
  const exceptionsRes = await db.execute({
    sql: `
      SELECT girl_id, date, exception_type, start_time, end_time
      FROM schedule_exceptions
      WHERE girl_id IN (${girlIds.map(() => '?').join(',')})
        AND date IN (${dateStrs.map(() => '?').join(',')})
    `,
    args: [...girlIds, ...dateStrs],
  });

  const exceptionLookup = new Map<string, { type: string; start: string | null; end: string | null }>();
  for (const r of exceptionsRes.rows) {
    const key = `${r.girl_id}_${r.date}`;
    exceptionLookup.set(key, {
      type: String(r.exception_type),
      start: r.start_time ? String(r.start_time).substring(0, 5) : null,
      end: r.end_time ? String(r.end_time).substring(0, 5) : null,
    });
  }

  // Build per-girl schedules
  const schedules: Record<number, DaySchedule[]> = {};
  for (const girl of girls) {
    schedules[girl.id] = days.map((day) => {
      const shift = shiftLookup.get(`${girl.id}_${day.dayOfWeek}`);
      const exception = exceptionLookup.get(`${girl.id}_${day.date}`);

      let shiftStart = shift?.start ?? null;
      let shiftEnd = shift?.end ?? null;
      let locationName = shift?.location ?? null;

      if (exception?.type === 'unavailable') {
        shiftStart = null;
        shiftEnd = null;
      } else if (exception?.type === 'custom_hours') {
        shiftStart = exception.start ?? shiftStart;
        shiftEnd = exception.end ?? shiftEnd;
      }

      return {
        date: day.date,
        dayOfWeek: day.dayOfWeek,
        dayName: CZECH_DAYS[day.dayOfWeek],
        dateLabel: formatDateLabel(day.date),
        shiftStart,
        shiftEnd,
        locationName,
      };
    });
  }

  return { girls, schedules };
}

// ---------------------------------------------------------------------------
// Reschedule booking (move to new time/date)
// ---------------------------------------------------------------------------

export async function rescheduleBooking(
  bookingId: number,
  newDate: string,
  newStartTime: string,
  newDurationMinutes?: number,
): Promise<{ ok: true } | { error: string }> {
  const user = await requireBooking();

  const current = await db.execute({
    sql: `SELECT id, girl_id, date, start_time, end_time, duration_minutes, status, google_event_id
          FROM bookings_v2 WHERE id = ?`,
    args: [bookingId],
  });
  if (current.rows.length === 0) return { error: 'Rezervace nenalezena' };

  const booking = current.rows[0];
  const duration = newDurationMinutes ?? Number(booking.duration_minutes);

  // Calculate new end time
  const [h, m] = newStartTime.split(':').map(Number);
  const endMin = h * 60 + m + duration;
  const newEndTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;

  // Check conflicts at new time
  const conflicts = await db.execute({
    sql: `SELECT id FROM bookings_v2
          WHERE girl_id = ? AND date = ? AND id != ?
            AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
            AND start_time < ? AND end_time > ?`,
    args: [Number(booking.girl_id), newDate, bookingId, newEndTime, newStartTime],
  });
  if (conflicts.rows.length > 0) return { error: 'Casovy konflikt s jinou rezervaci' };

  await db.execute({
    sql: `UPDATE bookings_v2 SET date = ?, start_time = ?, end_time = ?,
                                  duration_minutes = ?, updated_at = CURRENT_TIMESTAMP,
                                  updated_by = ?
          WHERE id = ?`,
    args: [newDate, newStartTime, newEndTime, duration, user.id, bookingId],
  });

  // Update Google Calendar: remove old event, push new one
  if (booking.google_event_id) {
    import('./gcal').then(async ({ removeBookingFromGCal, pushBookingToGCal }) => {
      await removeBookingFromGCal(bookingId).catch(() => {});
      const clientRes = await db.execute({
        sql: `SELECT bc.nickname FROM bookings_v2 b LEFT JOIN booking_clients bc ON bc.id = b.client_id WHERE b.id = ?`,
        args: [bookingId],
      });
      const nickname = clientRes.rows[0]?.nickname ? String(clientRes.rows[0].nickname) : 'Klient';
      await pushBookingToGCal({
        girlId: Number(booking.girl_id), bookingId, clientNickname: nickname,
        date: newDate, startTime: newStartTime, endTime: newEndTime, durationMinutes: duration,
      }).catch(() => {});
    }).catch(() => {});
  }

  return { ok: true };
}
