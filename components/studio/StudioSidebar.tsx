import { headers } from 'next/headers';
import { logoutAction } from '@/lib/auth-actions';

interface NavItem {
  href: string;
  label: string;
  emoji: string;
}

const NAV: NavItem[] = [
  { href: '/studio/dashboard',  label: 'Dashboard',  emoji: '📊' },
  { href: '/studio/sluzby',     label: 'Služby',     emoji: '💋' },
  { href: '/studio/smeny',      label: 'Směny',      emoji: '📅' },
  { href: '/studio/uklid',      label: 'Úklid',      emoji: '🧹' },
];

export default async function StudioSidebar() {
  const hdrs = await headers();
  const pathname = hdrs.get('x-invoke-path') ?? hdrs.get('next-url') ?? '';

  return (
    <aside className="studio-sidebar">
      <div className="studio-sidebar-logo">
        <span>SF</span>
        <span className="studio-sidebar-logo-text">STUDIOFLOW</span>
      </div>
      <nav className="studio-sidebar-nav">
        {NAV.map((item) => {
          const isActive = item.href === '/studio/dashboard'
            ? pathname === '/studio/dashboard' || pathname === '/studio'
            : pathname.startsWith(item.href);
          return (
            <a
              key={item.href}
              href={item.href}
              className={isActive ? 'active' : ''}
            >
              <span className="studio-nav-emoji">{item.emoji}</span>
              {item.label}
            </a>
          );
        })}
      </nav>
      <div className="studio-sidebar-footer">
        <form action={logoutAction}>
          <button type="submit" className="studio-logout-btn">
            ← Odhlásit
          </button>
        </form>
      </div>
    </aside>
  );
}
