import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { getCurrentUser } from '@/lib/auth';
import { getGirlName } from '@/lib/studio-queries';
import { db } from '@/lib/db';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'Studio · STUDIOFLOW', template: '%s · Studio' },
  robots: { index: false, follow: false, nocache: true },
  manifest: '/studio-manifest.json',
  icons: {
    icon: [
      { url: '/sf-favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    title: 'STUDIOFLOW',
    statusBarStyle: 'black-translucent',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#0c0a0e',
};

const STUDIO_STYLES = `
  :root {
    --bg: #0c0a0e;
    --bg-soft: #15101a;
    --bg-elev: #1f1726;
    --line: #2a2230;
    --text: #f4eef4;
    --muted: #a89cb0;
    --dim: #6a5e72;
    --coral: #f27d8d;
    --green: #4ade80;
    --blue: #60a5fa;
    --yellow: #fbbf24;
    --red: #ef4444;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html {
    overflow: hidden;
    height: 100%;
    height: 100dvh;
  }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    height: 100%;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: none;
    -webkit-overflow-scrolling: touch;
  }
  .studio-shell {
    max-width: 430px;
    margin: 0 auto;
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--bg-soft);
    position: relative;
  }
  @media (min-width: 768px) {
    .studio-shell { max-width: 700px; }
  }
  .studio-header {
    padding: 12px 20px;
    border-bottom: 1px solid var(--line);
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .studio-logo {
    font-size: 16px;
    font-weight: 800;
    color: var(--coral);
    letter-spacing: -0.02em;
  }
  .studio-user {
    font-size: 12px;
    color: var(--muted);
  }
  .studio-header-right {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .studio-bell {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    color: var(--muted);
    text-decoration: none;
  }
  .studio-bell:hover { color: var(--text); }
  .studio-bell svg { width: 20px; height: 20px; }
  .studio-bell-badge {
    position: absolute;
    top: 1px;
    right: 0;
    min-width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--coral);
    color: #fff;
    font-size: 9px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 3px;
  }
  .studio-content {
    flex: 1;
    overflow-y: auto;
    padding-bottom: 72px;
    -webkit-overflow-scrolling: touch;
  }
  .studio-bottom-nav {
    position: fixed;
    bottom: 0;
    left: 50%;
    transform: translateX(-50%);
    width: 100%;
    max-width: 430px;
    display: flex;
    border-top: 1px solid var(--line);
    background: var(--bg-soft);
    padding-bottom: env(safe-area-inset-bottom, 8px);
    z-index: 50;
  }
  @media (min-width: 768px) {
    .studio-bottom-nav { max-width: 700px; }
  }
  .studio-nav-item {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 10px 0 4px;
    gap: 3px;
    font-size: 10px;
    color: var(--dim);
    font-weight: 600;
    text-decoration: none;
    position: relative;
  }
  .studio-nav-item.active { color: var(--coral); }
  .studio-nav-icon { width: 22px; height: 22px; }
  .studio-nav-badge {
    position: absolute;
    top: 4px;
    right: calc(50% - 18px);
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--coral);
    color: #fff;
    font-size: 9px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
  }
`;

const SVG_ICONS = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  sluzby: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  smeny: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  uklid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  stories: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>',
};

const NAV_ITEMS = [
  { label: 'Dashboard', href: '/studio/dashboard', icon: SVG_ICONS.dashboard },
  { label: 'Stories', href: '/studio/stories', icon: SVG_ICONS.stories },
  { label: 'Sluzby', href: '/studio/sluzby', icon: SVG_ICONS.sluzby },
  { label: 'Smeny', href: '/studio/smeny', icon: SVG_ICONS.smeny },
  { label: 'Uklid', href: '/studio/uklid', icon: SVG_ICONS.uklid },
];

export default async function StudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const hdrs = await headers();
  const pathname = hdrs.get('x-pathname') ?? '';

  // Login page — render without auth shell (no header/nav)
  const isPublicRoute = pathname === '/studio/login' || pathname.startsWith('/studio/login/');
  if (isPublicRoute) {
    return (
      <html lang="cs">
        <body>
          <style dangerouslySetInnerHTML={{ __html: STUDIO_STYLES }} />
          {children}
        </body>
      </html>
    );
  }

  const user = await getCurrentUser();

  if (!user) {
    redirect('/studio/login');
  }
  // Admin/manager → booking system
  if (user.role === 'admin' || user.role === 'manager') {
    redirect('/booking/calendar');
  }
  if (user.role !== 'girl') {
    redirect('/studio/login');
  }

  // Check if girl must change password — redirect to onboarding wizard
  if (!pathname.startsWith('/studio/onboarding')) {
    const pwCheck = await db.execute({
      sql: 'SELECT force_password_change FROM users WHERE id = ?',
      args: [user.id],
    }).catch(() => ({ rows: [{ force_password_change: 0 }] }));
    if (Number(pwCheck.rows[0]?.force_password_change) === 1) {
      redirect('/studio/onboarding');
    }
  }

  // Get girl name + unread notifications count
  let girlName = user.email.split('@')[0];
  let unreadCount = 0;

  if (user.girl_id) {
    const [name, notifs] = await Promise.all([
      getGirlName(user.girl_id),
      db.execute({
        sql: 'SELECT COUNT(*) as cnt FROM girl_notifications WHERE girl_id = ? AND is_read = 0',
        args: [user.girl_id],
      }).catch(() => ({ rows: [{ cnt: 0 }] })),
    ]);
    girlName = name;
    unreadCount = Number(notifs.rows[0]?.cnt ?? 0);
  }

  return (
    <html lang="cs">
      <body>
        <style dangerouslySetInnerHTML={{ __html: STUDIO_STYLES }} />
        <div className="studio-shell">
          <div className="studio-header">
            <div className="studio-logo">STUDIOFLOW</div>
            <div className="studio-header-right">
              <a href="/studio/notifications" className="studio-bell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                  <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                </svg>
                {unreadCount > 0 && (
                  <span className="studio-bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
                )}
              </a>
              <div className="studio-user">{girlName}</div>
            </div>
          </div>

          <div className="studio-content">
            {children}
          </div>

          <nav className="studio-bottom-nav">
            {NAV_ITEMS.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
              return (
                <a
                  key={item.href}
                  href={item.href}
                  className={`studio-nav-item${isActive ? ' active' : ''}`}
                >
                  <span className="studio-nav-icon" dangerouslySetInnerHTML={{ __html: item.icon }} />
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>
      </body>
    </html>
  );
}
