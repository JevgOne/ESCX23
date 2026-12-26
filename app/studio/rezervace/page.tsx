import { requireGirl } from '@/lib/auth';
import { db } from '@/lib/db';
import { getGirlName, getGirlShift } from '@/lib/studio-queries';

export const dynamic = 'force-dynamic';

const CZECH_DAYS = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];

function getPragueDate(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
}

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return formatDate(d);
}

function formatDateLabel(dateStr: string, todayStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  const diff = Math.round((new Date(dateStr + 'T12:00:00').getTime() - new Date(todayStr + 'T12:00:00').getTime()) / 86400000);
  const dateLabel = `${d.getDate()}.${d.getMonth() + 1}.`;
  if (diff === 0) return `Dnes ${dateLabel}`;
  if (diff === 1) return `Zitra ${dateLabel}`;
  if (diff === -1) return `Vcera ${dateLabel}`;
  return `${CZECH_DAYS[d.getDay()]} ${dateLabel}`;
}

function formatTime(t: string): string {
  return t.substring(0, 5);
}

interface Props {
  searchParams: Promise<{ day?: string; view?: string }>;
}

export default async function StudioReservacePage({ searchParams }: Props) {
  const sp = await searchParams;
  const user = await requireGirl();
  if (!user.girl_id) {
    return <div style={{ padding: 20, color: 'var(--red)' }}>Ucet neni propojen s profilem.</div>;
  }

  const now = getPragueDate();
  const todayStr = formatDate(now);
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  // Parse day param — allow past 7 days and future 7 days
  const minDay = addDays(todayStr, -7);
  const maxDay = addDays(todayStr, 7);
  let dayStr = todayStr;
  if (sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day)) {
    if (sp.day >= minDay && sp.day <= maxDay) dayStr = sp.day;
  }
  const isToday = dayStr === todayStr;

  // Build day tabs: 7 days forward from today
  const dayTabs: Array<{ date: string; label: string; isActive: boolean }> = [];
  for (let i = 0; i < 8; i++) {
    const d = addDays(todayStr, i);
    const dd = new Date(d + 'T12:00:00');
    const label = i === 0 ? 'DNES' : `${CZECH_DAYS[dd.getDay()]} ${dd.getDate()}.`;
    dayTabs.push({ date: d, label, isActive: d === dayStr });
  }

  const girlName = await getGirlName(user.girl_id);
  const shift = await getGirlShift(user.girl_id, dayStr);

  // Fetch bookings for this day
  const bookingsResult = await db.execute({
    sql: `
      SELECT
        b.id, b.date, b.start_time, b.end_time, b.duration_minutes,
        b.status, b.girl_notes, b.channel,
        bc.nickname AS client_nickname,
        bc.trust_level AS client_trust,
        bc.total_visits AS client_visits,
        l.display_name AS location_name
      FROM bookings_v2 b
      LEFT JOIN booking_clients bc ON bc.id = b.client_id
      LEFT JOIN locations l ON l.id = b.location_id
      WHERE b.girl_id = ? AND b.date = ?
        AND b.status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
      ORDER BY b.start_time
    `,
    args: [user.girl_id, dayStr],
  });

  // Week stats
  const dayOfWeek = now.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const weekStart = addDays(todayStr, mondayOffset);
  const weekEnd = addDays(weekStart, 6);
  const monthStart = todayStr.slice(0, 7) + '-01';

  const [weekStatsRes, monthStatsRes, upcomingRes] = await Promise.all([
    db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM bookings_v2
            WHERE girl_id = ? AND date >= ? AND date <= ?
            AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')`,
      args: [user.girl_id, weekStart, weekEnd],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM bookings_v2
            WHERE girl_id = ? AND date >= ? AND date <= ?
            AND status IN ('completed', 'confirmed', 'in_progress')`,
      args: [user.girl_id, monthStart, todayStr],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM bookings_v2
            WHERE girl_id = ? AND date >= ? AND status IN ('confirmed', 'pending')
            AND (date > ? OR (date = ? AND start_time > ?))`,
      args: [user.girl_id, todayStr, todayStr, todayStr, currentTime],
    }),
  ]);

  const weekCount = Number(weekStatsRes.rows[0]?.cnt ?? 0);
  const monthCount = Number(monthStatsRes.rows[0]?.cnt ?? 0);
  const upcomingCount = Number(upcomingRes.rows[0]?.cnt ?? 0);

  const bookings = bookingsResult.rows;

  const statusColors: Record<string, string> = {
    confirmed: 'var(--green)',
    completed: '#2dd4bf',
    in_progress: 'var(--blue)',
    pending: 'var(--yellow)',
    no_show: 'var(--red)',
  };

  const statusLabels: Record<string, string> = {
    confirmed: 'Potvrzeno',
    completed: 'Dokonceno',
    in_progress: 'Probiha',
    pending: 'Ceka',
    no_show: 'Neprisel',
  };

  const channelLabels: Record<string, string> = {
    phone: 'Tel',
    telegram: 'TG',
    whatsapp: 'WA',
    admin: 'Admin',
    web: 'Web',
  };

  const trustClasses: Record<string, string> = {
    vip: 'sr-trust sr-trust--vip',
    regular: 'sr-trust sr-trust--regular',
    verified: 'sr-trust sr-trust--verified',
  };
  const trustLabels: Record<string, string> = {
    vip: 'VIP',
    regular: 'Staly',
    verified: 'Overeny',
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      <div className="sr-page">
        {/* Header */}
        <div className="sr-header">
          <a href="/studio/dashboard" className="sr-back">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20">
              <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
          </a>
          <h1 className="sr-title">Rezervace</h1>
          <div className="sr-header-right">
            {shift && (
              <span className="sr-shift-pill">{shift.startTime}-{shift.endTime}</span>
            )}
          </div>
        </div>

        {/* KPI strip */}
        <div className="sr-kpi-strip">
          <div className="sr-kpi">
            <span className="sr-kpi-value">{upcomingCount}</span>
            <span className="sr-kpi-label">Nadchazejici</span>
          </div>
          <div className="sr-kpi">
            <span className="sr-kpi-value">{weekCount}</span>
            <span className="sr-kpi-label">Tento tyden</span>
          </div>
          <div className="sr-kpi">
            <span className="sr-kpi-value">{monthCount}</span>
            <span className="sr-kpi-label">Tento mesic</span>
          </div>
        </div>

        {/* Day tabs */}
        <div className="sr-tabs">
          {dayTabs.map((tab) => (
            <a
              key={tab.date}
              href={tab.date === todayStr ? '/studio/rezervace' : `/studio/rezervace?day=${tab.date}`}
              className={`sr-tab${tab.isActive ? ' sr-tab--active' : ''}`}
            >
              {tab.label}
            </a>
          ))}
        </div>

        {/* Day label + shift info */}
        <div className="sr-day-header">
          <span className="sr-day-label">{formatDateLabel(dayStr, todayStr)}</span>
          <span className="sr-day-count">{bookings.length} rezervaci</span>
        </div>

        {/* Booking list */}
        {bookings.length === 0 ? (
          <div className="sr-empty">
            <div className="sr-empty-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="32" height="32">
                <rect x="3" y="4" width="18" height="18" rx="2"/>
                <line x1="16" y1="2" x2="16" y2="6"/>
                <line x1="8" y1="2" x2="8" y2="6"/>
                <line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
            </div>
            <div className="sr-empty-text">Zadne rezervace</div>
            <div className="sr-empty-sub">{isToday ? 'Na dnes nemas zadne bookings' : 'Na tento den nemas zadne bookings'}</div>
          </div>
        ) : (
          <div className="sr-list">
            {bookings.map((b) => {
              const status = String(b.status);
              const startTime = formatTime(String(b.start_time));
              const endTime = formatTime(String(b.end_time));
              const isNow = isToday && currentTime >= startTime && currentTime < endTime && (status === 'confirmed' || status === 'in_progress');
              const isPast = isToday ? (currentTime >= endTime || status === 'completed') : dayStr < todayStr;
              const clientTrust = String(b.client_trust ?? 'new');
              const clientVisits = Number(b.client_visits ?? 0);
              const durationMin = Number(b.duration_minutes);

              return (
                <a
                  key={Number(b.id)}
                  href={`/studio/dashboard?detail=${Number(b.id)}${isToday ? '' : `&day=${dayStr}`}`}
                  className={`sr-booking${isNow ? ' sr-booking--now' : ''}${isPast ? ' sr-booking--past' : ''}`}
                >
                  {/* Time column */}
                  <div className="sr-booking-time">
                    <span className="sr-booking-start">{startTime}</span>
                    <span className="sr-booking-end">{endTime}</span>
                  </div>

                  {/* Status bar */}
                  <div className="sr-booking-bar" style={{ background: statusColors[status] ?? 'var(--dim)' }} />

                  {/* Info */}
                  <div className="sr-booking-info">
                    <div className="sr-booking-top-row">
                      <span className="sr-booking-client">{String(b.client_nickname ?? 'Klient')}</span>
                      {clientTrust !== 'new' && (
                        <span className={trustClasses[clientTrust] ?? 'sr-trust sr-trust--new'}>
                          {trustLabels[clientTrust] ?? 'Novy'}
                        </span>
                      )}
                      {clientTrust === 'new' && clientVisits <= 1 && (
                        <span className="sr-trust sr-trust--new">Novy</span>
                      )}
                    </div>
                    <div className="sr-booking-meta">
                      <span>{durationMin} min</span>
                      {b.location_name && (
                        <span className="sr-booking-loc">{String(b.location_name)}</span>
                      )}
                      {b.channel && (
                        <span>{channelLabels[String(b.channel)] ?? String(b.channel)}</span>
                      )}
                      <span>{clientVisits === 0 ? '1. navsteva' : `${clientVisits}x`}</span>
                    </div>
                    {b.girl_notes && (
                      <div className="sr-booking-note">{String(b.girl_notes)}</div>
                    )}
                  </div>

                  {/* Status */}
                  <div className="sr-booking-status" style={{ color: statusColors[status] ?? 'var(--dim)' }}>
                    {isNow ? 'Probiha' : (statusLabels[status] ?? status)}
                  </div>

                  <span className="sr-chevron">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
                      <path d="M9 18l6-6-6-6"/>
                    </svg>
                  </span>
                </a>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

const STYLES = `
  .sr-page {
    padding-bottom: 80px;
  }

  /* Header */
  .sr-header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 18px;
    border-bottom: 1px solid rgba(255,255,255,0.06);
  }
  .sr-back {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: rgba(255,255,255,0.05);
    color: var(--muted);
    text-decoration: none;
    flex-shrink: 0;
    transition: all 0.15s;
  }
  .sr-back:hover {
    color: var(--text);
    background: rgba(255,255,255,0.08);
  }
  .sr-title {
    font-size: 18px;
    font-weight: 700;
    flex: 1;
  }
  .sr-header-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .sr-shift-pill {
    padding: 4px 10px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    background: rgba(74,222,128,0.1);
    color: var(--green);
    border: 1px solid rgba(74,222,128,0.15);
  }

  /* KPI strip */
  .sr-kpi-strip {
    display: flex;
    padding: 16px 18px;
    gap: 12px;
    border-bottom: 1px solid rgba(255,255,255,0.06);
  }
  .sr-kpi {
    flex: 1;
    text-align: center;
    padding: 12px 8px;
    background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.06);
    border-radius: 12px;
  }
  .sr-kpi-value {
    display: block;
    font-size: 22px;
    font-weight: 800;
    color: var(--text);
    line-height: 1.1;
  }
  .sr-kpi-label {
    display: block;
    font-size: 10px;
    color: var(--muted);
    margin-top: 4px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }

  /* Day tabs */
  .sr-tabs {
    display: flex;
    gap: 4px;
    padding: 14px 18px 0;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }
  .sr-tabs::-webkit-scrollbar { display: none; }
  .sr-tab {
    flex-shrink: 0;
    padding: 7px 14px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    color: var(--muted);
    background: rgba(255,255,255,0.04);
    border: 1px solid transparent;
    transition: all 0.15s;
    white-space: nowrap;
  }
  .sr-tab:hover {
    background: rgba(255,255,255,0.08);
    color: var(--text);
  }
  .sr-tab--active {
    background: rgba(242,125,141,0.12);
    color: var(--coral);
    border-color: rgba(242,125,141,0.25);
    font-weight: 700;
  }

  /* Day header */
  .sr-day-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 16px 18px 8px;
  }
  .sr-day-label {
    font-size: 15px;
    font-weight: 700;
  }
  .sr-day-count {
    font-size: 12px;
    color: var(--dim);
  }

  /* Booking list */
  .sr-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 14px;
  }

  .sr-booking {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 14px;
    background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.06);
    border-radius: 12px;
    text-decoration: none;
    color: var(--text);
    transition: background 0.15s;
  }
  .sr-booking:hover {
    background: rgba(255,255,255,0.06);
  }
  .sr-booking--now {
    background: rgba(96,165,250,0.08);
    border-color: rgba(96,165,250,0.2);
  }
  .sr-booking--past {
    opacity: 0.45;
  }

  /* Time column */
  .sr-booking-time {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 44px;
    flex-shrink: 0;
  }
  .sr-booking-start {
    font-size: 15px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }
  .sr-booking-end {
    font-size: 11px;
    color: var(--dim);
    font-variant-numeric: tabular-nums;
  }

  /* Status bar */
  .sr-booking-bar {
    width: 3px;
    min-height: 36px;
    align-self: stretch;
    border-radius: 2px;
    flex-shrink: 0;
  }

  /* Info */
  .sr-booking-info {
    flex: 1;
    min-width: 0;
  }
  .sr-booking-top-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .sr-booking-client {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sr-booking-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--muted);
    margin-top: 3px;
    flex-wrap: wrap;
  }
  .sr-booking-loc {
    color: var(--blue);
    font-weight: 600;
    background: rgba(96,165,250,0.1);
    padding: 1px 6px;
    border-radius: 4px;
  }
  .sr-booking-note {
    font-size: 10px;
    color: var(--yellow);
    margin-top: 4px;
  }

  /* Trust badges */
  .sr-trust {
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .sr-trust--vip { background: rgba(251,191,36,0.15); color: var(--yellow); }
  .sr-trust--regular { background: rgba(74,222,128,0.15); color: var(--green); }
  .sr-trust--verified { background: rgba(167,139,250,0.15); color: #a78bfa; }
  .sr-trust--new { background: rgba(96,165,250,0.15); color: var(--blue); }

  /* Status */
  .sr-booking-status {
    font-size: 11px;
    font-weight: 700;
    flex-shrink: 0;
    white-space: nowrap;
  }

  .sr-chevron {
    color: rgba(255,255,255,0.15);
    flex-shrink: 0;
  }

  /* Empty state */
  .sr-empty {
    padding: 48px 20px;
    text-align: center;
  }
  .sr-empty-icon {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: 1px solid rgba(255,255,255,0.08);
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 auto 14px;
    color: var(--dim);
  }
  .sr-empty-text {
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .sr-empty-sub {
    font-size: 12px;
    color: var(--dim);
  }
`;
