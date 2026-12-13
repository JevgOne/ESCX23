import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getGCalAuthUrl } from '@/lib/gcal';

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || (user.role !== 'admin' && user.role !== 'manager' && user.role !== 'operator')) {
    return NextResponse.redirect(new URL('/booking', request.url));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.replace(/\\n|\n/g, '').trim();
  if (!clientId) {
    return NextResponse.json(
      { error: 'GOOGLE_CLIENT_ID not configured. Set it in Vercel Environment Variables.' },
      { status: 500 },
    );
  }

  const url = new URL(request.url);
  const debug = url.searchParams.get('debug') === '1';
  const girlId = url.searchParams.get('girl_id');
  if (!girlId) {
    return NextResponse.json({ error: 'girl_id is required' }, { status: 400 });
  }

  const redirectTo = url.searchParams.get('redirect') ?? '/booking/settings';
  const redirectUri = (process.env.GOOGLE_REDIRECT_URI ?? '').replace(/\\n|\n/g, '').trim();

  const state = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  try {
    // Ensure table exists (migration may not have completed on cold start)
    await db.execute(`CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY, user_id INTEGER NOT NULL, girl_id INTEGER NOT NULL,
      redirect_to TEXT DEFAULT '/booking/settings', expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    await db.execute({
      sql: `INSERT INTO oauth_states (state, user_id, girl_id, redirect_to, expires_at) VALUES (?, ?, ?, ?, ?)`,
      args: [state, user.id, Number(girlId), redirectTo, expiresAt],
    });

    // Clean up expired states opportunistically
    await db.execute({
      sql: `DELETE FROM oauth_states WHERE expires_at < datetime('now')`,
      args: [],
    });
  } catch (e) {
    console.error('[gcal/auth] OAuth state save failed:', e);
    return NextResponse.json(
      { error: 'OAuth state save failed', detail: String(e) },
      { status: 500 },
    );
  }

  const authUrl = getGCalAuthUrl(state);

  // Debug mode: return diagnostic JSON instead of redirecting
  if (debug) {
    return NextResponse.json({
      ok: true,
      user: { id: user.id, role: user.role, email: user.email },
      clientIdPreview: clientId.substring(0, 20) + '...',
      redirectUri,
      redirectUriConfigured: !!redirectUri,
      authUrlPreview: authUrl.substring(0, 150) + '...',
      authUrlFull: authUrl,
      girlId,
      state: state.substring(0, 8) + '...',
    });
  }

  console.log('[gcal/auth] Redirecting to Google OAuth:', authUrl.substring(0, 100) + '...');
  return NextResponse.redirect(authUrl);
}
