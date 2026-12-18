/**
 * STUDIOFLOW — Reporty (admin only)
 * 8 sections: Business points, Top clients, Cancellations, Sources,
 * Utilization (peak hours, days, occupancy), Client stats, Girl details, Locations.
 * All from real bookings_v2 + booking_clients + girls data.
 */

import { db } from '@/lib/db';
import { requireBookingAdmin } from '@/lib/auth';
import { decrypt } from '@/lib/crypto';

export const dynamic = 'force-dynamic';

const BUSINESS_RATES: Record<number, number> = {
  30: 800, 45: 900, 60: 1000, 90: 1600, 120: 1800,
};

const DAY_NAMES = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];
const MONTH_NAMES = ['Leden', 'Unor', 'Brezen', 'Duben', 'Kveten', 'Cerven', 'Cervenec', 'Srpen', 'Zari', 'Rijen', 'Listopad', 'Prosinec'];

function getPragueNow(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
}
function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function getWeekMonday(d: Date): Date {
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setDate(d.getDate() + diff);
  return mon;
}
function formatCZK(n: number): string {
  return n.toLocaleString('cs-CZ') + ' Kc';
}

type Period = 'today' | 'week' | 'month' | 'custom';

interface Props {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}

export default async function ReportsPage({ searchParams }: Props) {
  await requireBookingAdmin();
  const params = await searchParams;

  const now = getPragueNow();
  const today = toISODate(now);

  // Determine period
  let period: Period = 'month';
  if (params.period === 'today' || params.period === 'week' || params.period === 'month' || params.period === 'custom') {
    period = params.period;
  }

  let dateFrom: string;
  let dateTo: string;
  let periodLabel: string;

  if (period === 'today') {
    dateFrom = today;
    dateTo = today;
    periodLabel = `Dnes (${now.getDate()}.${now.getMonth() + 1}.)`;
  } else if (period === 'week') {
    const monday = getWeekMonday(now);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    dateFrom = toISODate(monday);
    dateTo = toISODate(sunday);
    periodLabel = `Tento tyden (${monday.getDate()}.${monday.getMonth() + 1}. - ${sunday.getDate()}.${sunday.getMonth() + 1}.)`;
  } else if (period === 'custom' && params.from && params.to) {
    dateFrom = params.from;
    dateTo = params.to;
    periodLabel = `${params.from} — ${params.to}`;
  } else {
    // month (default)
    period = 'month';
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    dateFrom = toISODate(monthStart);
    dateTo = today;
    periodLabel = `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()} (do ${now.getDate()}.${now.getMonth() + 1}.)`;
  }

  // ─── All queries in parallel via Promise.all ────────────────────────
  const [
    girlDateStats, topClients, cancelStats, cancelDetails,
    cancelByClientTop, cancelByGirlTop, sourceStats,
    hourStats, dayStats, occupancy, clientStats, girlDetails, locationStats,
  ] = await Promise.all([
    // SECTION 1: Body podniku per girl + date
    db.execute({
      sql: `SELECT g.id AS girl_id, g.name, b.date,
              COUNT(*) AS bookings,
              SUM(CASE b.duration_minutes
                WHEN 30 THEN 800 WHEN 45 THEN 900 WHEN 60 THEN 1000
                WHEN 90 THEN 1600 WHEN 120 THEN 1800 ELSE 0
              END) AS points
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            WHERE b.date >= ? AND b.date <= ?
              AND b.status IN ('pending','confirmed','completed','in_progress')
              AND COALESCE(b.booking_type, 'booking') = 'booking'
            GROUP BY g.id, b.date
            ORDER BY b.date DESC, points DESC`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 2: Top klienti
    db.execute({
      sql: `SELECT bc.nickname, bc.client_number, bc.trust_level,
              bc.total_visits, bc.no_show_count,
              COUNT(*) AS period_visits,
              GROUP_CONCAT(DISTINCT g.name) AS girls
            FROM booking_clients bc
            JOIN bookings_v2 b ON b.client_id = bc.id
            JOIN girls g ON g.id = b.girl_id
            WHERE b.date >= ? AND b.date <= ?
              AND b.status IN ('pending','confirmed','completed','in_progress','no_show')
              AND COALESCE(b.booking_type, 'booking') = 'booking'
            GROUP BY bc.id
            ORDER BY period_visits DESC
            LIMIT 20`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 3a: Cancel summary
    db.execute({
      sql: `SELECT
              SUM(CASE WHEN status='cancelled_client' THEN 1 ELSE 0 END) AS by_client,
              SUM(CASE WHEN status='cancelled_girl' THEN 1 ELSE 0 END) AS by_girl,
              SUM(CASE WHEN status='no_show' THEN 1 ELSE 0 END) AS no_shows,
              SUM(CASE WHEN status='declined' THEN 1 ELSE 0 END) AS declined,
              COUNT(*) AS total
            FROM bookings_v2
            WHERE date >= ? AND date <= ? AND COALESCE(booking_type, 'booking') = 'booking'`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 3b: Cancel details
    db.execute({
      sql: `SELECT b.id, b.date, b.start_time, b.status, b.cancel_reason_encrypted,
              g.name AS girl_name, bc.nickname AS client_name
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            LEFT JOIN booking_clients bc ON bc.id = b.client_id
            WHERE b.date >= ? AND b.date <= ?
              AND b.status IN ('cancelled_client','cancelled_girl','no_show')
              AND COALESCE(b.booking_type, 'booking') = 'booking'
            ORDER BY b.date DESC, b.start_time DESC
            LIMIT 50`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 3c: Per-client top cancellers
    db.execute({
      sql: `SELECT bc.nickname, bc.client_number,
              SUM(CASE WHEN b.status='cancelled_client' THEN 1 ELSE 0 END) AS cancels,
              SUM(CASE WHEN b.status='no_show' THEN 1 ELSE 0 END) AS no_shows,
              COUNT(*) AS total_bookings
            FROM bookings_v2 b
            JOIN booking_clients bc ON bc.id = b.client_id
            WHERE b.date >= ? AND b.date <= ?
              AND b.status IN ('cancelled_client','no_show')
              AND COALESCE(b.booking_type, 'booking') = 'booking'
            GROUP BY bc.id
            ORDER BY (cancels + no_shows) DESC
            LIMIT 10`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 3d: Per-girl cancellation breakdown
    db.execute({
      sql: `SELECT g.name,
              SUM(CASE WHEN b.status='cancelled_girl' THEN 1 ELSE 0 END) AS cancelled_by_girl,
              SUM(CASE WHEN b.status='cancelled_client' THEN 1 ELSE 0 END) AS cancelled_by_client,
              SUM(CASE WHEN b.status='no_show' THEN 1 ELSE 0 END) AS no_shows,
              COUNT(*) AS total_bookings
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            WHERE b.date >= ? AND b.date <= ?
              AND COALESCE(b.booking_type, 'booking') = 'booking'
            GROUP BY g.id
            HAVING cancelled_by_girl > 0 OR cancelled_by_client > 0 OR no_shows > 0
            ORDER BY (cancelled_by_girl + cancelled_by_client + no_shows) DESC`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 4: Sources
    db.execute({
      sql: `SELECT
              CASE
                WHEN channel = 'telegram' AND source = 'booking_flow' THEN 'tg_bot'
                WHEN channel = 'admin' AND source = 'manual' THEN 'quick_booking'
                WHEN source = 'gcal_import' THEN 'gcal'
                WHEN source = 'ics_import' THEN 'ics'
                WHEN channel = 'phone' AND source = 'manual' THEN 'phone'
                ELSE COALESCE(source, 'unknown')
              END AS src_key,
              COUNT(*) AS cnt
            FROM bookings_v2
            WHERE date >= ? AND date <= ? AND COALESCE(booking_type, 'booking') = 'booking'
            GROUP BY src_key
            ORDER BY cnt DESC`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 5a: Peak hours
    db.execute({
      sql: `SELECT CAST(SUBSTR(start_time, 1, 2) AS INTEGER) AS hour, COUNT(*) AS cnt
            FROM bookings_v2
            WHERE date >= ? AND date <= ? AND COALESCE(booking_type, 'booking') = 'booking'
              AND status IN ('pending','confirmed','completed','in_progress','no_show')
            GROUP BY hour ORDER BY hour`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 5b: Day of week
    db.execute({
      sql: `SELECT CAST(strftime('%w', date) AS INTEGER) AS dow, COUNT(*) AS cnt
            FROM bookings_v2
            WHERE date >= ? AND date <= ? AND COALESCE(booking_type, 'booking') = 'booking'
              AND status IN ('pending','confirmed','completed','in_progress','no_show')
            GROUP BY dow ORDER BY dow`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 5c: Occupancy per girl
    db.execute({
      sql: `SELECT g.id, g.name,
              SUM(b.duration_minutes) AS booked_minutes,
              COUNT(DISTINCT b.date) AS work_days
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            WHERE b.date >= ? AND b.date <= ? AND COALESCE(b.booking_type, 'booking') = 'booking'
              AND b.status IN ('pending','confirmed','completed','in_progress')
            GROUP BY g.id ORDER BY booked_minutes DESC`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 6: Client stats
    db.execute({
      sql: `SELECT
              COUNT(DISTINCT CASE WHEN bc.total_visits <= 1 THEN bc.id END) AS new_clients,
              COUNT(DISTINCT CASE WHEN bc.total_visits > 1 THEN bc.id END) AS returning_clients,
              AVG(b.duration_minutes) AS avg_duration,
              COUNT(DISTINCT bc.id) AS unique_clients
            FROM bookings_v2 b
            JOIN booking_clients bc ON bc.id = b.client_id
            WHERE b.date >= ? AND b.date <= ? AND COALESCE(b.booking_type, 'booking') = 'booking'
              AND b.status IN ('pending','confirmed','completed','in_progress','no_show')`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 7: Girl details
    db.execute({
      sql: `SELECT g.id, g.name,
              COUNT(*) AS total_bookings,
              SUM(CASE WHEN b.status = 'cancelled_girl' THEN 1 ELSE 0 END) AS cancelled_by_girl,
              SUM(CASE WHEN b.status = 'no_show' THEN 1 ELSE 0 END) AS girl_no_shows,
              COUNT(DISTINCT b.client_id) AS unique_clients,
              AVG(b.duration_minutes) AS avg_duration,
              SUM(b.duration_minutes) AS total_minutes,
              SUM(CASE b.duration_minutes
                WHEN 30 THEN 800 WHEN 45 THEN 900 WHEN 60 THEN 1000
                WHEN 90 THEN 1600 WHEN 120 THEN 1800 ELSE 0
              END) AS points
            FROM bookings_v2 b
            JOIN girls g ON g.id = b.girl_id
            WHERE b.date >= ? AND b.date <= ? AND COALESCE(b.booking_type, 'booking') = 'booking'
            GROUP BY g.id ORDER BY points DESC`,
      args: [dateFrom, dateTo],
    }),
    // SECTION 8: Locations
    db.execute({
      sql: `SELECT COALESCE(l.display_name, 'Neuvedeno') AS loc_name,
              COUNT(*) AS bookings,
              SUM(CASE b.duration_minutes
                WHEN 30 THEN 800 WHEN 45 THEN 900 WHEN 60 THEN 1000
                WHEN 90 THEN 1600 WHEN 120 THEN 1800 ELSE 0
              END) AS points
            FROM bookings_v2 b
            LEFT JOIN locations l ON l.id = b.location_id
            WHERE b.date >= ? AND b.date <= ? AND COALESCE(b.booking_type, 'booking') = 'booking'
              AND b.status IN ('pending','confirmed','completed','in_progress')
            GROUP BY b.location_id ORDER BY points DESC`,
      args: [dateFrom, dateTo],
    }),
  ]);

  // ─── Post-process results ──────────────────────────────────────────

  // Section 1: aggregate per-girl totals
  const girlTotals = new Map<number, { name: string; bookings: number; points: number }>();
  let grandTotalPoints = 0;
  let grandTotalBookings = 0;
  for (const row of girlDateStats.rows) {
    const gid = Number(row.girl_id);
    const pts = Number(row.points);
    const bk = Number(row.bookings);
    grandTotalPoints += pts;
    grandTotalBookings += bk;
    const existing = girlTotals.get(gid);
    if (existing) {
      existing.bookings += bk;
      existing.points += pts;
    } else {
      girlTotals.set(gid, { name: String(row.name), bookings: bk, points: pts });
    }
  }
  const girlTotalsSorted = [...girlTotals.entries()]
    .sort((a, b) => b[1].points - a[1].points);

  // Section 3: cancel stats
  const cs = cancelStats.rows[0] ?? {};
  const cancelByClient = Number(cs.by_client ?? 0);
  const cancelByGirl = Number(cs.by_girl ?? 0);
  const noShows = Number(cs.no_shows ?? 0);
  const totalAll = Number(cs.total ?? 0);

  // Section 4: source labels
  const sourceMax = sourceStats.rows.length > 0 ? Math.max(...sourceStats.rows.map(r => Number(r.cnt))) : 1;
  const SOURCE_LABELS: Record<string, string> = {
    tg_bot: 'TG Bot',
    quick_booking: 'Quick Booking',
    gcal: 'Google Calendar',
    ics: 'ICS Import',
    phone: 'Telefon',
    manual: 'Manual',
    web: 'Web',
  };

  // Section 5: chart maxes
  const hourMax = hourStats.rows.length > 0 ? Math.max(...hourStats.rows.map(r => Number(r.cnt))) : 1;
  const dayMax = dayStats.rows.length > 0 ? Math.max(...dayStats.rows.map(r => Number(r.cnt))) : 1;

  // Section 6: client stats
  const cst = clientStats.rows[0] ?? {};
  const newClients = Number(cst.new_clients ?? 0);
  const returningClients = Number(cst.returning_clients ?? 0);
  const avgDuration = Math.round(Number(cst.avg_duration ?? 0));
  const uniqueClients = Number(cst.unique_clients ?? 0);

  // ═══════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════

  return (
    <div>
      <style dangerouslySetInnerHTML={{ __html: RPT_CSS }} />

      {/* Header + period selector */}
      <div className="rpt-header">
        <h1 className="rpt-title">Reporty</h1>
        <span className="rpt-period-label">{periodLabel}</span>
      </div>

      <div className="rpt-tabs">
        {(['today', 'week', 'month'] as Period[]).map(p => (
          <a key={p} href={`/booking/reports?period=${p}`}
             className={`rpt-tab${period === p ? ' rpt-tab-active' : ''}`}>
            {p === 'today' ? 'Dnes' : p === 'week' ? 'Tento tyden' : 'Tento mesic'}
          </a>
        ))}
        {/* Custom range form */}
        <form className="rpt-custom-form" method="GET" action="/booking/reports">
          <input type="hidden" name="period" value="custom" />
          <input type="date" name="from" defaultValue={period === 'custom' ? dateFrom : ''} className="rpt-date-input" />
          <span className="rpt-date-sep">{'\u2014'}</span>
          <input type="date" name="to" defaultValue={period === 'custom' ? dateTo : ''} className="rpt-date-input" />
          <button type="submit" className="rpt-date-btn">Zobrazit</button>
        </form>
      </div>

      {/* KPI summary row */}
      <div className="rpt-kpi-grid">
        <div className="rpt-kpi">
          <div className="rpt-kpi-label">Rezervace</div>
          <div className="rpt-kpi-value">{grandTotalBookings}</div>
        </div>
        <div className="rpt-kpi">
          <div className="rpt-kpi-label">Body podniku</div>
          <div className="rpt-kpi-value" style={{ color: 'var(--green)' }}>{formatCZK(grandTotalPoints)}</div>
        </div>
        <div className="rpt-kpi">
          <div className="rpt-kpi-label">No-show</div>
          <div className="rpt-kpi-value" style={{ color: noShows > 0 ? 'var(--red)' : 'var(--green)' }}>{noShows}</div>
          <div className="rpt-kpi-sub">{totalAll > 0 ? `${((noShows / totalAll) * 100).toFixed(1)}%` : '0%'}</div>
        </div>
        <div className="rpt-kpi">
          <div className="rpt-kpi-label">Unikatni klienti</div>
          <div className="rpt-kpi-value">{uniqueClients}</div>
          <div className="rpt-kpi-sub">{newClients} novych, {returningClients} vracejicich</div>
        </div>
      </div>

      {/* Rate legend */}
      <div className="rpt-legend">
        <span className="rpt-legend-title">Sazby:</span>
        {Object.entries(BUSINESS_RATES).map(([dur, rate]) => (
          <span key={dur} className="rpt-legend-item">{dur}m = {rate} Kc</span>
        ))}
      </div>

      {/* ── SECTION 1: Body podniku per girl ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">1. Body podniku podle divek</h2>
        {girlDateStats.rows.length === 0 ? (
          <div className="rpt-empty">Zadne rezervace v tomto obdobi</div>
        ) : (
          <>
            {/* Summary per girl */}
            <div className="rpt-table-wrap">
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="rpt-th rpt-th-left">Divka</th>
                    <th className="rpt-th">Rez.</th>
                    <th className="rpt-th rpt-th-right">Body</th>
                    <th className="rpt-th" style={{ width: '30%' }}>Podil</th>
                  </tr>
                </thead>
                <tbody>
                  {girlTotalsSorted.map(([, g]) => {
                    const pct = grandTotalPoints > 0 ? Math.round((g.points / grandTotalPoints) * 100) : 0;
                    return (
                      <tr key={g.name} className="rpt-tr">
                        <td className="rpt-td rpt-td-name">{g.name}</td>
                        <td className="rpt-td">{g.bookings}</td>
                        <td className="rpt-td rpt-td-revenue">{formatCZK(g.points)}</td>
                        <td className="rpt-td">
                          <div className="rpt-bar-wrap">
                            <div className="rpt-bar" style={{ width: `${pct}%` }} />
                            <span className="rpt-bar-label">{pct}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="rpt-tr-total">
                    <td className="rpt-td rpt-td-name">Celkem</td>
                    <td className="rpt-td">{grandTotalBookings}</td>
                    <td className="rpt-td rpt-td-revenue">{formatCZK(grandTotalPoints)}</td>
                    <td className="rpt-td" />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Detail per girl+date */}
            <details className="rpt-details">
              <summary className="rpt-details-summary">Rozpad po dnech</summary>
              <div className="rpt-table-wrap">
                <table className="rpt-table">
                  <thead>
                    <tr>
                      <th className="rpt-th rpt-th-left">Divka</th>
                      <th className="rpt-th">Datum</th>
                      <th className="rpt-th">Rez.</th>
                      <th className="rpt-th rpt-th-right">Body</th>
                    </tr>
                  </thead>
                  <tbody>
                    {girlDateStats.rows.map((row, i) => (
                      <tr key={i} className="rpt-tr">
                        <td className="rpt-td rpt-td-name">{String(row.name)}</td>
                        <td className="rpt-td">{String(row.date)}</td>
                        <td className="rpt-td">{Number(row.bookings)}</td>
                        <td className="rpt-td rpt-td-revenue">{formatCZK(Number(row.points))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </div>

      {/* ── SECTION 2: Top klienti ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">2. Top klienti</h2>
        {topClients.rows.length === 0 ? (
          <div className="rpt-empty">Zadni klienti v tomto obdobi</div>
        ) : (
          <div className="rpt-table-wrap">
            <table className="rpt-table">
              <thead>
                <tr>
                  <th className="rpt-th">#</th>
                  <th className="rpt-th rpt-th-left">Klient</th>
                  <th className="rpt-th">Obdobi</th>
                  <th className="rpt-th">Celkem</th>
                  <th className="rpt-th">No-show</th>
                  <th className="rpt-th rpt-th-left">Divky</th>
                </tr>
              </thead>
              <tbody>
                {topClients.rows.map((row, i) => (
                  <tr key={i} className="rpt-tr">
                    <td className="rpt-td rpt-td-rank">{i + 1}.</td>
                    <td className="rpt-td rpt-td-name">
                      {String(row.nickname)}
                      <span className="rpt-sub">{String(row.client_number)}</span>
                      {String(row.trust_level) !== 'new' && (
                        <span className={`rpt-trust rpt-trust-${String(row.trust_level)}`}>
                          {String(row.trust_level)}
                        </span>
                      )}
                    </td>
                    <td className="rpt-td">{Number(row.period_visits)}</td>
                    <td className="rpt-td">{Number(row.total_visits)}</td>
                    <td className="rpt-td" style={{ color: Number(row.no_show_count) > 0 ? 'var(--red)' : 'var(--dim)' }}>
                      {Number(row.no_show_count)}
                    </td>
                    <td className="rpt-td rpt-td-girls">{String(row.girls ?? '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── SECTION 3: Zrusene rezervace ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">3. Zrusene rezervace</h2>
        <div className="rpt-cancel-grid">
          <div className="rpt-cancel-card">
            <div className="rpt-cancel-num">{cancelByClient}</div>
            <div className="rpt-cancel-label">Zruseno klientem</div>
          </div>
          <div className="rpt-cancel-card">
            <div className="rpt-cancel-num">{cancelByGirl}</div>
            <div className="rpt-cancel-label">Zruseno divkou</div>
          </div>
          <div className="rpt-cancel-card">
            <div className="rpt-cancel-num" style={{ color: noShows > 0 ? 'var(--red)' : undefined }}>{noShows}</div>
            <div className="rpt-cancel-label">Neprisel (no-show)</div>
          </div>
        </div>

        {/* Per-client: who cancels the most */}
        {cancelByClientTop.rows.length > 0 && (
          <>
            <h3 className="rpt-subsection">Klienti s nejvice rusenim</h3>
            <div className="rpt-table-wrap">
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="rpt-th rpt-th-left">Klient</th>
                    <th className="rpt-th">Zrusil</th>
                    <th className="rpt-th">No-show</th>
                    <th className="rpt-th">Celkem rez.</th>
                  </tr>
                </thead>
                <tbody>
                  {cancelByClientTop.rows.map((row, i) => (
                    <tr key={i} className="rpt-tr">
                      <td className="rpt-td rpt-td-name">
                        {String(row.nickname)}
                        <span className="rpt-sub">{String(row.client_number)}</span>
                      </td>
                      <td className="rpt-td" style={{ color: Number(row.cancels) > 0 ? 'var(--orange)' : 'var(--dim)' }}>
                        {Number(row.cancels)}
                      </td>
                      <td className="rpt-td" style={{ color: Number(row.no_shows) > 0 ? 'var(--red)' : 'var(--dim)' }}>
                        {Number(row.no_shows)}
                      </td>
                      <td className="rpt-td">{Number(row.total_bookings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Per-girl: cancellation breakdown */}
        {cancelByGirlTop.rows.length > 0 && (
          <>
            <h3 className="rpt-subsection">Ruseni podle divek</h3>
            <div className="rpt-table-wrap">
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="rpt-th rpt-th-left">Divka</th>
                    <th className="rpt-th">Zrus. divkou</th>
                    <th className="rpt-th">Zrus. klientem</th>
                    <th className="rpt-th">No-show</th>
                    <th className="rpt-th">Celkem rez.</th>
                  </tr>
                </thead>
                <tbody>
                  {cancelByGirlTop.rows.map((row, i) => (
                    <tr key={i} className="rpt-tr">
                      <td className="rpt-td rpt-td-name">{String(row.name)}</td>
                      <td className="rpt-td" style={{ color: Number(row.cancelled_by_girl) > 0 ? 'var(--orange)' : 'var(--dim)' }}>
                        {Number(row.cancelled_by_girl)}
                      </td>
                      <td className="rpt-td" style={{ color: Number(row.cancelled_by_client) > 0 ? '#fbbf24' : 'var(--dim)' }}>
                        {Number(row.cancelled_by_client)}
                      </td>
                      <td className="rpt-td" style={{ color: Number(row.no_shows) > 0 ? 'var(--red)' : 'var(--dim)' }}>
                        {Number(row.no_shows)}
                      </td>
                      <td className="rpt-td">{Number(row.total_bookings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {cancelDetails.rows.length > 0 && (
          <details className="rpt-details">
            <summary className="rpt-details-summary">Vsechny detaily ({cancelDetails.rows.length})</summary>
            <div className="rpt-table-wrap">
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="rpt-th">Datum</th>
                    <th className="rpt-th">Cas</th>
                    <th className="rpt-th rpt-th-left">Divka</th>
                    <th className="rpt-th rpt-th-left">Klient</th>
                    <th className="rpt-th">Status</th>
                    <th className="rpt-th rpt-th-left">Duvod</th>
                  </tr>
                </thead>
                <tbody>
                  {cancelDetails.rows.map((row, i) => {
                    const statusLabels: Record<string, string> = {
                      cancelled_client: 'Klient',
                      cancelled_girl: 'Divka',
                      no_show: 'No-show',
                    };
                    return (
                      <tr key={i} className="rpt-tr">
                        <td className="rpt-td">{String(row.date)}</td>
                        <td className="rpt-td">{String(row.start_time)}</td>
                        <td className="rpt-td rpt-td-name">{String(row.girl_name)}</td>
                        <td className="rpt-td">{String(row.client_name ?? '\u2014')}</td>
                        <td className="rpt-td">
                          <span className={`rpt-status rpt-status-${String(row.status)}`}>
                            {statusLabels[String(row.status)] ?? String(row.status)}
                          </span>
                        </td>
                        <td className="rpt-td rpt-td-dim">{row.cancel_reason_encrypted ? (() => { try { return decrypt(String(row.cancel_reason_encrypted)); } catch { return '\u2014'; } })() : '\u2014'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>

      {/* ── SECTION 4: Zdroj rezervaci ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">4. Zdroj rezervaci</h2>
        {sourceStats.rows.length === 0 ? (
          <div className="rpt-empty">Zadna data</div>
        ) : (
          <div className="rpt-source-list">
            {sourceStats.rows.map((row, i) => {
              const cnt = Number(row.cnt);
              const pct = Math.round((cnt / sourceMax) * 100);
              const src = String(row.src_key ?? 'unknown');
              return (
                <div key={i} className="rpt-source-row">
                  <div className="rpt-source-name">{SOURCE_LABELS[src] ?? src}</div>
                  <div className="rpt-source-bar-wrap">
                    <div className="rpt-source-bar" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="rpt-source-cnt">{cnt}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── SECTION 5: Vytizenost ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">5. Vytizenost</h2>

        {/* Peak hours histogram */}
        <h3 className="rpt-subsection">Peak hodiny</h3>
        {hourStats.rows.length === 0 ? (
          <div className="rpt-empty">Zadna data</div>
        ) : (
          <div className="rpt-hour-chart">
            {hourStats.rows.map((row, i) => {
              const cnt = Number(row.cnt);
              const pct = Math.round((cnt / hourMax) * 100);
              return (
                <div key={i} className="rpt-hour-col">
                  <div className="rpt-hour-bar-outer">
                    <div className="rpt-hour-bar-inner" style={{ height: `${pct}%` }} />
                  </div>
                  <div className="rpt-hour-label">{Number(row.hour)}h</div>
                  <div className="rpt-hour-cnt">{cnt}</div>
                </div>
              );
            })}
          </div>
        )}

        {/* Day of week breakdown */}
        <h3 className="rpt-subsection">Nejsilnejsi dny</h3>
        {dayStats.rows.length === 0 ? (
          <div className="rpt-empty">Zadna data</div>
        ) : (
          <div className="rpt-source-list">
            {dayStats.rows.map((row, i) => {
              const cnt = Number(row.cnt);
              const pct = Math.round((cnt / dayMax) * 100);
              const dow = Number(row.dow);
              return (
                <div key={i} className="rpt-source-row">
                  <div className="rpt-source-name" style={{ width: 36, minWidth: 36 }}>{DAY_NAMES[dow]}</div>
                  <div className="rpt-source-bar-wrap">
                    <div className="rpt-source-bar" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="rpt-source-cnt">{cnt}</div>
                </div>
              );
            })}
          </div>
        )}

        {/* Occupancy per girl */}
        <h3 className="rpt-subsection">Obsazenost per divka</h3>
        {occupancy.rows.length === 0 ? (
          <div className="rpt-empty">Zadna data</div>
        ) : (
          <div className="rpt-table-wrap">
            <table className="rpt-table">
              <thead>
                <tr>
                  <th className="rpt-th rpt-th-left">Divka</th>
                  <th className="rpt-th">Pracovni dny</th>
                  <th className="rpt-th">Hodiny bookingu</th>
                  <th className="rpt-th">Prumer/den</th>
                </tr>
              </thead>
              <tbody>
                {occupancy.rows.map((row, i) => {
                  const mins = Number(row.booked_minutes);
                  const days = Number(row.work_days);
                  const avgPerDay = days > 0 ? Math.round(mins / days) : 0;
                  return (
                    <tr key={i} className="rpt-tr">
                      <td className="rpt-td rpt-td-name">{String(row.name)}</td>
                      <td className="rpt-td">{days}</td>
                      <td className="rpt-td">{(mins / 60).toFixed(1)}h</td>
                      <td className="rpt-td">{avgPerDay}m</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── SECTION 6: Klientske statistiky ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">6. Klientske statistiky</h2>
        <div className="rpt-stat-grid">
          <div className="rpt-stat">
            <div className="rpt-stat-label">Novi klienti</div>
            <div className="rpt-stat-value">{newClients}</div>
          </div>
          <div className="rpt-stat">
            <div className="rpt-stat-label">Vracejici se</div>
            <div className="rpt-stat-value">{returningClients}</div>
          </div>
          <div className="rpt-stat">
            <div className="rpt-stat-label">Prumerna delka</div>
            <div className="rpt-stat-value">{avgDuration}m</div>
          </div>
          <div className="rpt-stat">
            <div className="rpt-stat-label">Unikatni klienti</div>
            <div className="rpt-stat-value">{uniqueClients}</div>
          </div>
        </div>
        {/* Visual: new vs returning */}
        {(newClients + returningClients) > 0 && (
          <div className="rpt-ratio-bar">
            <div className="rpt-ratio-new" style={{ width: `${Math.round((newClients / (newClients + returningClients)) * 100)}%` }}>
              {newClients > 0 && <span>Novi {Math.round((newClients / (newClients + returningClients)) * 100)}%</span>}
            </div>
            <div className="rpt-ratio-ret" style={{ width: `${Math.round((returningClients / (newClients + returningClients)) * 100)}%` }}>
              {returningClients > 0 && <span>Vracejici {Math.round((returningClients / (newClients + returningClients)) * 100)}%</span>}
            </div>
          </div>
        )}
      </div>

      {/* ── SECTION 7: Divky detailne ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">7. Divky detailne</h2>
        {girlDetails.rows.length === 0 ? (
          <div className="rpt-empty">Zadna data</div>
        ) : (
          <div className="rpt-table-wrap">
            <table className="rpt-table">
              <thead>
                <tr>
                  <th className="rpt-th rpt-th-left">Divka</th>
                  <th className="rpt-th">Rez.</th>
                  <th className="rpt-th">Zrus. divkou</th>
                  <th className="rpt-th">No-show</th>
                  <th className="rpt-th">Unik. klientu</th>
                  <th className="rpt-th">Prum. delka</th>
                  <th className="rpt-th">Hodiny</th>
                  <th className="rpt-th rpt-th-right">Body</th>
                </tr>
              </thead>
              <tbody>
                {girlDetails.rows.map((row, i) => {
                  const total = Number(row.total_bookings);
                  const cancelledGirl = Number(row.cancelled_by_girl);
                  const cancelRate = total > 0 ? ((cancelledGirl / total) * 100).toFixed(1) : '0';
                  return (
                    <tr key={i} className="rpt-tr">
                      <td className="rpt-td rpt-td-name">{String(row.name)}</td>
                      <td className="rpt-td">{total}</td>
                      <td className="rpt-td" style={{ color: cancelledGirl > 0 ? 'var(--orange)' : 'var(--dim)' }}>
                        {cancelledGirl} <span className="rpt-pct">({cancelRate}%)</span>
                      </td>
                      <td className="rpt-td" style={{ color: Number(row.girl_no_shows) > 0 ? 'var(--red)' : 'var(--dim)' }}>
                        {Number(row.girl_no_shows)}
                      </td>
                      <td className="rpt-td">{Number(row.unique_clients)}</td>
                      <td className="rpt-td">{Math.round(Number(row.avg_duration))}m</td>
                      <td className="rpt-td">{(Number(row.total_minutes) / 60).toFixed(1)}h</td>
                      <td className="rpt-td rpt-td-revenue">{formatCZK(Number(row.points))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── SECTION 8: Lokality ── */}
      <div className="rpt-section">
        <h2 className="rpt-section-title">8. Lokality</h2>
        {locationStats.rows.length === 0 ? (
          <div className="rpt-empty">Zadna data</div>
        ) : (
          <div className="rpt-table-wrap">
            <table className="rpt-table">
              <thead>
                <tr>
                  <th className="rpt-th rpt-th-left">Lokace</th>
                  <th className="rpt-th">Rez.</th>
                  <th className="rpt-th rpt-th-right">Body</th>
                </tr>
              </thead>
              <tbody>
                {locationStats.rows.map((row, i) => (
                  <tr key={i} className="rpt-tr">
                    <td className="rpt-td rpt-td-name">{String(row.loc_name)}</td>
                    <td className="rpt-td">{Number(row.bookings)}</td>
                    <td className="rpt-td rpt-td-revenue">{formatCZK(Number(row.points))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// CSS
// ═══════════════════════════════════════════════════════════════════════

const RPT_CSS = `
/* Header */
.rpt-header { display: flex; align-items: baseline; gap: 12px; margin-bottom: 20px; }
.rpt-title { font-size: 20px; font-weight: 700; }
.rpt-period-label { font-size: 13px; color: var(--muted); }

/* Tabs + custom range */
.rpt-tabs {
  display: flex; gap: 4px; align-items: center; flex-wrap: wrap; margin-bottom: 20px;
}
.rpt-tab {
  padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 600;
  text-decoration: none; color: var(--muted);
  background: rgba(255,255,255,0.04); border: 1px solid transparent;
  transition: background 0.15s, color 0.15s;
}
.rpt-tab:hover { background: rgba(255,255,255,0.08); color: var(--text); }
.rpt-tab-active {
  background: rgba(96,165,250,0.15); color: var(--blue);
  border-color: rgba(96,165,250,0.3); font-weight: 700;
}
.rpt-custom-form {
  display: flex; align-items: center; gap: 6px; margin-left: 8px;
}
.rpt-date-input {
  padding: 6px 10px; border-radius: 6px; border: 1px solid var(--line);
  background: var(--bg-elev); color: var(--text); font-size: 12px;
  color-scheme: dark;
}
.rpt-date-sep { color: var(--dim); font-size: 13px; }
.rpt-date-btn {
  padding: 6px 14px; border-radius: 6px; border: 1px solid var(--blue);
  background: rgba(96,165,250,0.15); color: var(--blue);
  font-size: 12px; font-weight: 600; cursor: pointer;
}
.rpt-date-btn:hover { background: rgba(96,165,250,0.25); }

/* KPI grid */
.rpt-kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 16px; }
.rpt-kpi { background: var(--bg-elev); border: 1px solid var(--line); border-radius: 10px; padding: 16px; }
.rpt-kpi-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); margin-bottom: 6px; }
.rpt-kpi-value { font-size: 28px; font-weight: 700; line-height: 1.1; margin-bottom: 4px; }
.rpt-kpi-sub { font-size: 12px; color: var(--dim); }

/* Legend */
.rpt-legend {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 10px 16px; margin-bottom: 20px;
  background: var(--bg-soft); border-radius: 8px; font-size: 12px; color: var(--muted);
}
.rpt-legend-title { font-weight: 600; color: var(--dim); }
.rpt-legend-item { padding: 2px 8px; border-radius: 4px; background: rgba(255,255,255,0.05); font-variant-numeric: tabular-nums; }

/* Sections */
.rpt-section { background: var(--bg-elev); border: 1px solid var(--line); border-radius: 10px; padding: 16px; margin-bottom: 20px; }
.rpt-section-title { font-size: 16px; font-weight: 700; margin-bottom: 16px; }
.rpt-subsection { font-size: 13px; font-weight: 600; color: var(--muted); margin: 16px 0 10px; text-transform: uppercase; letter-spacing: 0.5px; }
.rpt-empty { font-size: 13px; color: var(--dim); padding: 12px 0; }

/* Tables */
.rpt-table-wrap { overflow-x: auto; }
.rpt-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.rpt-th {
  padding: 8px 10px; text-align: center; font-size: 11px;
  font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;
  color: var(--dim); border-bottom: 2px solid var(--line);
}
.rpt-th-left { text-align: left; }
.rpt-th-right { text-align: right; }
.rpt-tr { transition: background 0.1s; }
.rpt-tr:hover { background: rgba(255,255,255,0.03); }
.rpt-td { padding: 10px 10px; text-align: center; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }
.rpt-td-rank { color: var(--dim); font-weight: 700; width: 36px; }
.rpt-td-name { text-align: left; font-weight: 600; }
.rpt-td-dim { color: var(--dim); }
.rpt-td-revenue { text-align: right; font-weight: 700; color: var(--green); white-space: nowrap; }
.rpt-td-girls { text-align: left; font-size: 12px; color: var(--muted); max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rpt-pct { font-size: 11px; font-weight: 500; color: var(--dim); }
.rpt-sub { display: block; font-size: 11px; font-weight: 400; color: var(--dim); }
.rpt-tr-total { font-weight: 700; }
.rpt-tr-total .rpt-td { border-top: 2px solid var(--line); border-bottom: none; }

/* Bar chart (inline CSS bars) */
.rpt-bar-wrap { display: flex; align-items: center; gap: 8px; }
.rpt-bar { height: 18px; background: rgba(74,222,128,0.3); border-radius: 4px; min-width: 2px; transition: width 0.3s; }
.rpt-bar-label { font-size: 11px; color: var(--dim); white-space: nowrap; }

/* Source bars */
.rpt-source-list { display: flex; flex-direction: column; gap: 8px; }
.rpt-source-row { display: flex; align-items: center; gap: 10px; }
.rpt-source-name { font-size: 13px; font-weight: 600; min-width: 160px; }
.rpt-source-bar-wrap { flex: 1; height: 22px; background: rgba(255,255,255,0.04); border-radius: 4px; overflow: hidden; }
.rpt-source-bar { height: 100%; background: rgba(96,165,250,0.4); border-radius: 4px; transition: width 0.3s; }
.rpt-source-cnt { font-size: 13px; font-weight: 700; min-width: 36px; text-align: right; font-variant-numeric: tabular-nums; }

/* Hour histogram */
.rpt-hour-chart { display: flex; align-items: flex-end; gap: 4px; height: 140px; padding-bottom: 32px; position: relative; }
.rpt-hour-col { display: flex; flex-direction: column; align-items: center; flex: 1; height: 100%; justify-content: flex-end; }
.rpt-hour-bar-outer { width: 100%; flex: 1; display: flex; align-items: flex-end; }
.rpt-hour-bar-inner { width: 100%; background: rgba(167,139,250,0.4); border-radius: 3px 3px 0 0; min-height: 2px; transition: height 0.3s; }
.rpt-hour-label { font-size: 10px; color: var(--dim); margin-top: 4px; }
.rpt-hour-cnt { font-size: 10px; color: var(--muted); font-weight: 600; }

/* Cancel cards */
.rpt-cancel-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 16px; }
.rpt-cancel-card { background: rgba(255,255,255,0.03); border: 1px solid var(--line); border-radius: 8px; padding: 16px; text-align: center; }
.rpt-cancel-num { font-size: 32px; font-weight: 700; line-height: 1.1; margin-bottom: 4px; }
.rpt-cancel-label { font-size: 12px; color: var(--muted); }

/* Trust level badges */
.rpt-trust { display: inline-block; font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 3px; margin-left: 6px; vertical-align: middle; text-transform: uppercase; letter-spacing: 0.3px; }
.rpt-trust-verified { background: rgba(96,165,250,0.15); color: #60a5fa; }
.rpt-trust-regular { background: rgba(74,222,128,0.15); color: #4ade80; }
.rpt-trust-vip { background: rgba(251,191,36,0.15); color: #fbbf24; }

/* Status badges */
.rpt-status { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 4px; white-space: nowrap; }
.rpt-status-cancelled_client { background: rgba(251,191,36,0.15); color: #fbbf24; }
.rpt-status-cancelled_girl { background: rgba(251,146,60,0.15); color: #fb923c; }
.rpt-status-no_show { background: rgba(248,113,113,0.15); color: #f87171; }

/* Details/collapsible */
.rpt-details { margin-top: 12px; }
.rpt-details-summary {
  cursor: pointer; font-size: 13px; font-weight: 600; color: var(--blue);
  padding: 8px 0; user-select: none;
}
.rpt-details-summary:hover { text-decoration: underline; }

/* Stat grid */
.rpt-stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 16px; }
.rpt-stat { background: rgba(255,255,255,0.03); border: 1px solid var(--line); border-radius: 8px; padding: 14px; text-align: center; }
.rpt-stat-label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
.rpt-stat-value { font-size: 24px; font-weight: 700; }

/* Ratio bar (new vs returning) */
.rpt-ratio-bar { display: flex; height: 28px; border-radius: 6px; overflow: hidden; font-size: 11px; font-weight: 600; }
.rpt-ratio-new { background: rgba(96,165,250,0.4); display: flex; align-items: center; justify-content: center; color: var(--blue); white-space: nowrap; padding: 0 8px; }
.rpt-ratio-ret { background: rgba(74,222,128,0.3); display: flex; align-items: center; justify-content: center; color: var(--green); white-space: nowrap; padding: 0 8px; }

/* Responsive */
@media (max-width: 1024px) {
  .rpt-kpi-grid, .rpt-stat-grid { grid-template-columns: repeat(2, 1fr); }
  .rpt-cancel-grid { grid-template-columns: repeat(3, 1fr); }
  .rpt-source-name { min-width: 100px; }
}
@media (max-width: 768px) {
  .rpt-kpi-grid, .rpt-stat-grid { grid-template-columns: 1fr; }
  .rpt-cancel-grid { grid-template-columns: 1fr; }
  .rpt-tabs { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .rpt-tab { white-space: nowrap; padding: 6px 12px; font-size: 12px; }
  .rpt-custom-form { margin-left: 0; margin-top: 8px; width: 100%; flex-wrap: wrap; }
  .rpt-legend { font-size: 11px; gap: 8px; }
  .rpt-hour-chart { height: 100px; }
  .rpt-source-name { min-width: 80px; font-size: 12px; }
}
`;
