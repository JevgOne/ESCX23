import { setRequestLocale } from 'next-intl/server';
import { getAllGirlsForAdmin, type AdminGirlRow } from '@/lib/queries';
import { relativeTime } from '@/lib/utils';
import { restoreGirl } from '@/lib/admin-actions';
import AdminTopbar from '@/components/admin/AdminTopbar';
import StatCard from '@/components/admin/StatCard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function StatusBadge({ status }: { status: string }) {
  const LABEL: Record<string, string> = {
    active: 'Aktivni', inactive: 'Nedostupna', pending: 'Cekajici',
    archived: 'Archiv', draft: 'Draft', paused: 'Paused',
  };
  return <span className={`status-badge ${status}`}>{LABEL[status] ?? status}</span>;
}

const STATUSES = ['all', 'active', 'inactive', 'pending', 'archived'];

function GirlCard({ girl, locale }: { girl: AdminGirlRow; locale: string }) {
  const isArchived = girl.status === 'archived';

  return (
    <div className="adg-card">
      <a href={`/${locale}/admin/divky/${girl.id}`} className="adg-card-link">
        <div className="adg-card-photo">
          {girl.primaryPhoto ? (
            <img src={girl.primaryPhoto} alt={girl.name} />
          ) : (
            <div className="adg-card-nophoto">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </div>
          )}
          <div className="adg-card-badges">
            {girl.isNew && <span className="girl-badge new">NOVA</span>}
            {girl.isTop && <span className="girl-badge top">TOP</span>}
            {girl.isFeatured && <span className="girl-badge featured">VIP</span>}
          </div>
        </div>
        <div className="adg-card-body">
          <div className="adg-card-header">
            <span className="adg-card-name">{girl.name}</span>
            <StatusBadge status={girl.status} />
          </div>
          <div className="adg-card-meta">
            <span>{girl.age} let</span>
            <span className="adg-card-sep" />
            <span>{girl.photoCount} fotek</span>
            <span className="adg-card-sep" />
            <span>{girl.updatedAt ? relativeTime(girl.updatedAt) : relativeTime(girl.createdAt)}</span>
          </div>
          <div className="adg-card-slug">/{girl.slug}</div>
        </div>
      </a>
      <div className="adg-card-actions">
        {isArchived ? (
          <form action={restoreGirl} style={{ display: 'inline' }}>
            <input type="hidden" name="id" value={girl.id} />
            <button type="submit" className="admin-action-btn edit">Obnovit</button>
          </form>
        ) : (
          <>
            <a href={`/${locale}/admin/divky/${girl.id}/edit`} className="admin-action-btn edit">Edit</a>
            <a href={`/${locale}/admin/divky/${girl.id}/dostupnost`} className="admin-action-btn">Rozvrh</a>
            <a href={`/${locale}/admin/divky/${girl.id}/fotky`} className="admin-action-btn">Fotky</a>
          </>
        )}
      </div>
    </div>
  );
}

export default async function AdminDivkyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const { q, status } = await searchParams;
  const hasFilters = !!(q || (status && status !== 'all'));
  const allGirls = await getAllGirlsForAdmin();
  const girls = hasFilters ? await getAllGirlsForAdmin(q, status) : allGirls;

  const activeStatus = status ?? 'all';

  const counts = {
    total: allGirls.length,
    active: allGirls.filter(g => g.status === 'active').length,
    pending: allGirls.filter(g => g.status === 'pending').length,
    inactive: allGirls.filter(g => g.status === 'inactive').length,
    archived: allGirls.filter(g => g.status === 'archived').length,
  };

  return (
    <>
      <AdminTopbar title="Divky" />

      {/* Stat cards */}
      <div className="stat-cards-grid">
        <StatCard
          title="Celkem"
          value={counts.total}
          svgIcon="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
        />
        <StatCard
          title="Aktivni"
          value={counts.active}
          tone="good"
          svgIcon="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3"
        />
        <StatCard
          title="Cekajici"
          value={counts.pending}
          tone={counts.pending > 0 ? 'warn' : 'default'}
          svgIcon="M12 2a10 10 0 1 0 10 10M12 6v6l4 2"
        />
        <StatCard
          title="Archiv"
          value={counts.archived}
          svgIcon="M21 8v13H3V8M1 3h22v5H1zM10 12h4"
        />
      </div>

      {/* Filter bar */}
      <div className="adg-toolbar">
        <form method="GET" className="adg-search-form">
          {activeStatus !== 'all' && <input type="hidden" name="status" value={activeStatus} />}
          <div className="adg-search-wrap">
            <svg className="adg-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="search"
              name="q"
              defaultValue={q ?? ''}
              placeholder="Hledat podle jmena..."
              className="admin-search"
            />
          </div>
        </form>
        <div className="adg-filters">
          {STATUSES.map((s) => {
            const count = s === 'all' ? counts.total : counts[s as keyof typeof counts] ?? 0;
            return (
              <a
                key={s}
                href={s === 'all' ? `/${locale}/admin/divky` : `/${locale}/admin/divky?status=${s}`}
                className={`admin-filter-pill${activeStatus === s ? ' active' : ''}`}
              >
                {s === 'all' ? 'Vse' : s === 'active' ? 'Aktivni' : s === 'inactive' ? 'Nedostupne' : s === 'pending' ? 'Cekajici' : 'Archiv'}
                <span className="adg-pill-count">{count}</span>
              </a>
            );
          })}
        </div>
        <a href={`/${locale}/admin/divky/nova`} className="admin-btn-primary" style={{ whiteSpace: 'nowrap' }}>
          + Nova divka
        </a>
      </div>

      {/* Results count */}
      <div className="adg-results-count">
        {girls.length} {girls.length === 1 ? 'zaznam' : girls.length < 5 ? 'zaznamy' : 'zaznamu'}
        {q && <> pro &quot;{q}&quot;</>}
      </div>

      {/* Card grid */}
      {girls.length === 0 ? (
        <div className="adg-empty">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <p>Zadne divky nenalezeny</p>
        </div>
      ) : (
        <div className="adg-grid">
          {girls.map((girl) => (
            <GirlCard key={girl.id} girl={girl} locale={locale} />
          ))}
        </div>
      )}
    </>
  );
}
