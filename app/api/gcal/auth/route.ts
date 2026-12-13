import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getGCalAuthUrl } from '@/lib/gcal';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const debug = url.searchParams.get('debug') === '1';

  // Read cookie directly for diagnostics
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('escx23_session');

  const user = await getCurrentUser();

  // Debug mode: always return JSON diagnostics
  if (debug) {
    const clientId = process.env.GOOGLE_CLIENT_ID?.replace(/\\n|\n/g, '').trim();
    const redirectUri = (process.env.GOOGLE_REDIRECT_URI ?? '').replace(/\\n|\n/g, '').trim();
    return NextResponse.json({
      step: 'auth-check',
      cookieExists: !!sessionCookie,
      cookieValuePreview: sessionCookie?.value ? sessionCookie.value.substring(0, 20) + '...' : null,
      user: user ? { id: user.id, role: user.role, email: user.email } : null,
      clientIdSet: !!clientId,
      clientIdPreview: clientId ? clientId.substring(0, 20) + '...' : null,
      redirectUri: redirectUri || '(not set)',
      sessionSecretSet: !!process.env.SESSION_SECRET,
      allCookieNames: cookieStore.getAll().map(c => c.name),
    });
  }

  if (!user || (user.role !== 'admin' && user.role !== 'manager' && user.role !== 'operator')) {
    // Return JSON error instead of silent redirect — helps diagnose
    return NextResponse.json({
      error: 'Not authenticated or wrong role',
      cookieExists: !!sessionCookie,
      userFound: !!user,
      userRole: user?.role ?? null,
      hint: 'Visit /api/gcal/auth?debug=1 for full diagnostics',
    }, { status: 401 });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.replace(/\\n|\n/g, '').trim();
  if (!clientId) {
    return NextResponse.json(
      { error: 'GOOGLE_CLIENT_ID not configured. Set it in Vercel Environment Variables.' },
      { status: 500 },
    );
  }

  const girlId = url.searchParams.get('girl_id');
  if (!girlId) {
    return NextResponse.json({ error: 'girl_id is required' }, { status: 400 });
  }

  const redirectTo = url.searchParams.get('redirect') ?? '/booking/settings';

  const state = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY, user_id INTEGER NOT NULL, girl_id INTEGER NOT NULL,
      redirect_to TEXT DEFAULT '/booking/settings', expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    // Table may already exist from before without these columns
    await db.execute(`ALTER TABLE oauth_states ADD COLUMN girl_id INTEGER DEFAULT 0`).catch(() => {});
    await db.execute(`ALTER TABLE oauth_states ADD COLUMN redirect_to TEXT DEFAULT '/booking/settings'`).catch(() => {});

    await db.execute({
      sql: `INSERT INTO oauth_states (state, user_id, girl_id, redirect_to, expires_at) VALUES (?, ?, ?, ?, ?)`,
      args: [state, user.id, Number(girlId), redirectTo, expiresAt],
    });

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
  return NextResponse.redirect(authUrl);
}
