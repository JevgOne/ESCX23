import { NextResponse, after } from 'next/server';
import { db } from '@/lib/db';
import { exchangeCodeForTokens, watchCalendar, pushBookingToGCal } from '@/lib/gcal';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const debug = url.searchParams.get('debug') === '1';

  // User denied consent
  if (error) {
    if (debug) return NextResponse.json({ step: 'consent', error });
    return NextResponse.redirect(new URL('/booking/settings?gcal=denied', request.url));
  }

  if (!code || !state) {
    return NextResponse.json({ error: 'Missing code or state', code: !!code, state: !!state }, { status: 400 });
  }

  // Verify state — ensure columns exist first
  try {
    await db.execute(`ALTER TABLE oauth_states ADD COLUMN girl_id INTEGER DEFAULT 0`).catch(() => {});
    await db.execute(`ALTER TABLE oauth_states ADD COLUMN redirect_to TEXT DEFAULT '/booking/settings'`).catch(() => {});
  } catch { /* ignore */ }

  let stateResult;
  try {
    stateResult = await db.execute({
      sql: `SELECT user_id, girl_id, redirect_to FROM oauth_states WHERE state = ? AND expires_at > datetime('now')`,
      args: [state],
    });
  } catch (e) {
    return NextResponse.json({ error: 'State lookup failed', detail: String(e) }, { status: 500 });
  }

  if (stateResult.rows.length === 0) {
    return NextResponse.json({ error: 'State expired or not found', state: state.substring(0, 8) + '...' }, { status: 400 });
  }

  const userId = Number(stateResult.rows[0].user_id);
  const girlId = Number(stateResult.rows[0].girl_id);
  const redirectTo = String(stateResult.rows[0].redirect_to || '/booking/settings');

  // Delete used state
  await db.execute({ sql: `DELETE FROM oauth_states WHERE state = ?`, args: [state] }).catch(() => {});

  // Exchange code for tokens
  let tokens;
  try {
    tokens = await exchangeCodeForTokens(code);
  } catch (e) {
    return NextResponse.json({
      error: 'Token exchange failed',
      detail: String(e),
      hint: 'Check GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in Vercel env vars',
    }, { status: 500 });
  }

  if (debug) {
    return NextResponse.json({
      step: 'token-exchange-ok',
      hasAccessToken: !!tokens.access_token,
      hasRefreshToken: !!tokens.refresh_token,
      expiresIn: tokens.expires_in,
      scope: tokens.scope,
      girlId,
      userId,
    });
  }

  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

  // Save token — shared account (girl_id=0) goes to separate table (no FK issues)
  try {
    if (girlId === 0) {
      // Shared account token — no FK to girls table
      await db.execute(`CREATE TABLE IF NOT EXISTS gcal_shared_token (
        id INTEGER PRIMARY KEY DEFAULT 1,
        user_id INTEGER,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        token_type TEXT DEFAULT 'Bearer',
        expires_at DATETIME NOT NULL,
        scope TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`);

      await db.execute({
        sql: `INSERT INTO gcal_shared_token (id, user_id, access_token, refresh_token, token_type, expires_at, scope)
              VALUES (1, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                user_id = excluded.user_id,
                access_token = excluded.access_token,
                refresh_token = excluded.refresh_token,
                token_type = excluded.token_type,
                expires_at = excluded.expires_at,
                scope = excluded.scope,
                updated_at = CURRENT_TIMESTAMP`,
        args: [userId, tokens.access_token, tokens.refresh_token, tokens.token_type, expiresAt, tokens.scope],
      });
    } else {
      // Per-girl token
      await db.execute(`CREATE TABLE IF NOT EXISTS google_calendar_tokens (
        girl_id INTEGER NOT NULL UNIQUE, access_token TEXT NOT NULL, refresh_token TEXT NOT NULL,
        token_type TEXT DEFAULT 'Bearer', expires_at DATETIME NOT NULL,
        scope TEXT, calendar_id TEXT DEFAULT 'primary',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`);
      await db.execute(`ALTER TABLE google_calendar_tokens ADD COLUMN user_id INTEGER`).catch(() => {});
      await db.execute(`ALTER TABLE google_calendar_tokens ADD COLUMN scope TEXT`).catch(() => {});

      await db.execute({
        sql: `INSERT INTO google_calendar_tokens (girl_id, user_id, access_token, refresh_token, token_type, expires_at, scope)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(girl_id) DO UPDATE SET
                user_id = excluded.user_id,
                access_token = excluded.access_token,
                refresh_token = excluded.refresh_token,
                token_type = excluded.token_type,
                expires_at = excluded.expires_at,
                scope = excluded.scope,
                updated_at = CURRENT_TIMESTAMP`,
        args: [girlId, userId, tokens.access_token, tokens.refresh_token, tokens.token_type, expiresAt, tokens.scope],
      });
    }
  } catch (e) {
    return NextResponse.json({
      error: 'Token save to DB failed',
      detail: String(e),
      girlId,
    }, { status: 500 });
  }

  // Setup push notifications (webhook) for real-time sync
  watchCalendar(tokens.access_token, girlId).catch((e) => {
    console.error(`[gcal] Watch setup after OAuth failed for girl ${girlId}:`, e);
  });

  // Auto-backfill: push all future bookings without google_event_id to GCal
  // Uses after() to ensure backfill completes even after response is sent (Vercel serverless)
  after(async () => {
    await backfillBookingsToGCal();
  });

  return NextResponse.redirect(new URL(`${redirectTo}?gcal=connected`, request.url));
}

/** Push all future bookings (without google_event_id) to GCal — runs in background after OAuth */
async function backfillBookingsToGCal() {
  const today = new Date().toISOString().substring(0, 10);
  const bookings = await db.execute({
    sql: `SELECT b.id, b.girl_id, b.date, b.start_time, b.end_time, b.duration_minutes,
                 COALESCE(c.nickname, 'Klient') AS client_nickname,
                 l.name AS location_name
          FROM bookings_v2 b
          LEFT JOIN booking_clients c ON c.id = b.client_id
          LEFT JOIN locations l ON l.id = b.location_id
          WHERE b.date >= ?
            AND b.status IN ('pending', 'confirmed')
            AND b.google_event_id IS NULL
            AND b.booking_type != 'break'
          ORDER BY b.date, b.start_time`,
    args: [today],
  });

  for (const row of bookings.rows) {
    await pushBookingToGCal({
      girlId: Number(row.girl_id),
      bookingId: Number(row.id),
      clientNickname: String(row.client_nickname),
      date: String(row.date),
      startTime: String(row.start_time),
      endTime: String(row.end_time),
      durationMinutes: Number(row.duration_minutes),
      locationName: row.location_name ? String(row.location_name) : undefined,
    }).catch((e) => {
      console.error(`[gcal-backfill] Failed booking #${row.id}:`, e);
    });
  }
  console.log(`[gcal] Auto-backfill: pushed ${bookings.rows.length} bookings to GCal`);
}
