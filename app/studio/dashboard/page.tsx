import { requireGirl } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  getGirlDayBookings,
  getGirlDayPoints,
  getGirlShift,
  getGirlName,
} from '@/lib/studio-queries';
import StudioBookingActions from '@/components/studio/StudioBookingActions';
import GirlNoteEditor from '@/components/booking/GirlNoteEditor';
import { getGirlNoteForClient } from '@/lib/girl-notes-actions';

export const dynamic = 'force-dynamic';

const CZECH_DAYS = ['Nedele', 'Pondeli', 'Utery', 'Streda', 'Ctvrtek', 'Patek', 'Sobota'];
const CZECH_MONTHS = ['ledna', 'unora', 'brezna', 'dubna', 'kvetna', 'cervna', 'cervence', 'srpna', 'zari', 'rijna', 'listopadu', 'prosince'];
const ODVOD_MAP: Record<number, number> = { 30: 800, 45: 900, 60: 1000, 90: 1600, 120: 1800 };
function getOdvod(dur: number): number { return ODVOD_MAP[dur] ?? Math.round(dur * (1000 / 60)); }

function getPragueDate(): Date {
  return new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }),
  );
}

function formatCzechDate(d: Date): string {
  return `${CZECH_DAYS[d.getDay()]} ${d.getDate()}. ${CZECH_MONTHS[d.getMonth()]}`;
}

function getMinutesUntil(timeStr: string, now: Date): number {
  const [h, m] = timeStr.split(':').map(Number);
  const target = h * 60 + m;
  const current = now.getHours() * 60 + now.getMinutes();
  return target - current;
}

function formatCountdown(minutes: number): string {
  if (minutes <= 0) return 'ted';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0) return `za ${h}h ${m}min`;
  return `za ${m}min`;
}

type BookingState = 'done' | 'in_progress' | 'next' | 'later';

function classifyBooking(
  status: string,
  startTime: string,
  endTime: string,
  now: Date,
  isNext: boolean,
): BookingState {
  if (status === 'completed') return 'done';
  if (status === 'in_progress') return 'in_progress';
  if (isNext) return 'next';
  return 'later';
}

const STYLES = `
  .hero-section {
    position: relative;
    height: 200px;
    overflow: hidden;
    background: var(--bg-elev);
  }
  .hero-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
  }
  .hero-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 48px;
    background: linear-gradient(135deg, var(--bg-elev), var(--bg));
  }
  .hero-overlay {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    padding: 12px 20px;
    background: linear-gradient(transparent, rgba(12,10,14,0.85));
  }
  .hero-name {
    font-size: 20px;
    font-weight: 800;
    color: var(--text);
  }
  .hero-stats {
    display: flex;
    border-bottom: 1px solid var(--line);
  }
  .hero-stat {
    flex: 1;
    text-align: center;
    padding: 12px 8px;
    border-right: 1px solid var(--line);
  }
  .hero-stat:last-child { border-right: none; }
  .hero-stat-num {
    display: block;
    font-size: 18px;
    font-weight: 800;
    color: var(--text);
  }
  .hero-stat-label {
    font-size: 10px;
    color: var(--dim);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }
  .hero-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 10px 20px;
    border-bottom: 1px solid var(--line);
  }
  .hero-tag {
    padding: 3px 10px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 600;
    background: var(--bg-elev);
    color: var(--muted);
    border: 1px solid var(--line);
  }

  .shift-banner {
    background: var(--bg-elev);
    padding: 14px 20px;
    border-bottom: 1px solid var(--line);
  }
  .shift-date { font-size: 18px; font-weight: 800; }
  .shift-info { font-size: 12px; color: var(--muted); margin-top: 4px; display: flex; gap: 12px; flex-wrap: wrap; }
  .shift-tag { padding: 2px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; }
  .shift-tag-time { background: rgba(74,222,128,0.15); color: var(--green); }
  .shift-tag-loc { background: rgba(96,165,250,0.15); color: var(--blue); }
  .shift-off { padding: 14px 20px; background: var(--bg-elev); border-bottom: 1px solid var(--line); }
  .shift-off-text { font-size: 14px; color: var(--dim); }

  .points-bar {
    padding: 12px 20px;
    border-bottom: 1px solid var(--line);
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .points-track { flex: 1; height: 8px; border-radius: 4px; background: var(--bg-elev); overflow: hidden; }
  .points-fill { height: 100%; border-radius: 4px; background: var(--yellow); }
  .points-label { font-size: 13px; font-weight: 700; color: var(--yellow); white-space: nowrap; }
  .points-goal { font-size: 10px; color: var(--dim); white-space: nowrap; }

  .section-label {
    padding: 12px 20px 6px;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--dim);
    font-weight: 700;
  }

  .booking-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 20px;
    border-bottom: 1px solid var(--line);
    text-decoration: none;
    color: var(--text);
  }
  .booking-item.st-next { background: rgba(242,125,141,0.06); border-left: 3px solid var(--coral); }
  .booking-item.st-done { opacity: 0.45; }
  .booking-item.st-in-progress { background: rgba(74,222,128,0.06); border-left: 3px solid var(--green); }

  .bi-time { width: 52px; text-align: center; flex-shrink: 0; }
  .bi-time-h { font-size: 16px; font-weight: 800; }
  .bi-time-dur { font-size: 10px; color: var(--dim); }

  .bi-info { flex: 1; min-width: 0; }
  .bi-client { font-weight: 700; font-size: 14px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .bi-meta { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .bi-note { font-size: 10px; color: var(--yellow); margin-top: 3px; }
  .bi-countdown { font-size: 11px; color: var(--coral); font-weight: 700; margin-top: 2px; }

  .bi-badge { padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; text-transform: uppercase; }
  .bi-badge-vip { background: rgba(251,191,36,0.2); color: var(--yellow); }
  .bi-badge-regular { background: rgba(74,222,128,0.2); color: var(--green); }
  .bi-badge-verified { background: rgba(167,139,250,0.2); color: #a78bfa; }
  .bi-badge-new { background: rgba(96,165,250,0.2); color: var(--blue); }

  .bi-status { flex-shrink: 0; font-size: 10px; font-weight: 600; }
  .bi-status-done { color: var(--green); }
  .bi-status-next { color: var(--coral); }
  .bi-status-later { color: var(--dim); }
  .bi-status-progress { color: var(--green); }

  /* Detail panel */
  .next-detail { padding: 20px; }
  .nd-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--dim); font-weight: 700; margin-bottom: 12px; }
  .nd-countdown { font-size: 32px; font-weight: 900; color: var(--coral); text-align: center; margin-bottom: 16px; }
  .nd-countdown-sub { font-size: 12px; color: var(--muted); font-weight: 400; }
  .nd-card { background: var(--bg-elev); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
  .nd-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; }
  .nd-row-label { color: var(--muted); }
  .nd-row-value { font-weight: 600; }
  .nd-note-box { margin-top: 12px; padding: 10px 12px; background: rgba(251,191,36,0.08); border: 1px solid rgba(251,191,36,0.2); border-radius: 8px; font-size: 12px; color: var(--yellow); }
  .nd-back { display: inline-block; margin-bottom: 12px; font-size: 12px; color: var(--muted); text-decoration: none; }
  .nd-back:hover { color: var(--text); }

  .empty-state { padding: 40px 20px; text-align: center; }
  .empty-icon { font-size: 32px; margin-bottom: 8px; }
  .empty-title { font-size: 16px; font-weight: 700; margin-bottom: 4px; }
  .empty-sub { font-size: 12px; color: var(--dim); }

  .day-nav {
    display: flex; align-items: center; justify-content: center; gap: 8px;
    padding: 10px 20px; border-bottom: 1px solid var(--line);
    background: var(--bg-soft);
  }
  .day-nav-btn {
    display: flex; align-items: center; justify-content: center;
    width: 36px; height: 36px; border-radius: 8px;
    background: var(--bg-elev); border: 1px solid var(--line);
    color: var(--text); font-size: 16px; cursor: pointer;
    text-decoration: none; font-family: inherit;
  }
  .day-nav-btn:hover { border-color: var(--coral); color: var(--coral); }
  .day-nav-disabled { opacity: 0.25; cursor: default; pointer-events: none; }
  .day-nav-disabled:hover { border-color: var(--line); color: var(--text); }
  .day-nav-today {
    padding: 6px 14px; border-radius: 8px;
    background: var(--coral); color: #fff; border: none;
    font-size: 12px; font-weight: 700; cursor: pointer;
    text-decoration: none; font-family: inherit;
  }
  .day-nav-label { font-size: 14px; font-weight: 700; min-width: 140px; text-align: center; }
  .day-nav-today-hidden { visibility: hidden; }
`;

function trustBadgeClass(level: string): string {
  switch (level) {
    case 'vip': return 'bi-badge bi-badge-vip';
    case 'regular': return 'bi-badge bi-badge-regular';
    case 'verified': return 'bi-badge bi-badge-verified';
    default: return 'bi-badge bi-badge-new';
  }
}

function trustLabel(level: string): string {
  switch (level) {
    case 'vip': return 'VIP';
    case 'regular': return 'Staly';
    case 'verified': return 'Overeny';
    default: return 'Novy';
  }
}

interface Props {
  searchParams: Promise<{ detail?: string; day?: string }>;
}

function formatDateParam(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return formatDateParam(d);
}

function parseDateParam(dateStr: string | undefined, today: string, maxDay: string): string {
  if (!dateStr) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return today;
  if (dateStr < today) return today;
  if (dateStr > maxDay) return maxDay;
  return dateStr;
}

function daysBetween(a: string, b: string): number {
  const da = new Date(a + 'T12:00:00');
  const db = new Date(b + 'T12:00:00');
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}

function formatNavLabel(dayStr: string, todayStr: string): string {
  const diff = daysBetween(todayStr, dayStr);
  const d = new Date(dayStr + 'T12:00:00');
  const dateLabel = `${d.getDate()}. ${d.getMonth() + 1}.`;
  if (diff === 0) return `Dnes, ${dateLabel}`;
  if (diff === 1) return `Zitra, ${dateLabel}`;
  return `${CZECH_DAYS[d.getDay()]} ${dateLabel}`;
}

export default async function StudioDashboardPage({ searchParams }: Props) {
  const sp = await searchParams;
  const user = await requireGirl();
  if (!user.girl_id) {
    return (
      <div style={{ padding: 20 }}>
        <p style={{ color: 'var(--red)' }}>Ucet neni propojen s profilem.</p>
      </div>
    );
  }

  const now = getPragueDate();
  const todayStr = formatDateParam(now);
  const maxDayStr = addDays(todayStr, 7);
  const dayStr = parseDateParam(sp.day, todayStr, maxDayStr);
  const isToday = dayStr === todayStr;
  const isMaxDay = dayStr === maxDayStr;
  const viewDate = new Date(dayStr + 'T12:00:00');

  const prevDay = addDays(dayStr, -1);
  const nextDay = addDays(dayStr, 1);

  const [bookings, shift, points, girlName, girlTypeRes, photoRes, reviewRes, bodyRes] = await Promise.all([
    getGirlDayBookings(user.girl_id, dayStr),
    getGirlShift(user.girl_id, dayStr),
    getGirlDayPoints(user.girl_id, dayStr),
    getGirlName(user.girl_id),
    db.execute({ sql: 'SELECT girl_type FROM girls WHERE id = ? LIMIT 1', args: [user.girl_id] }),
    db.execute({ sql: 'SELECT url FROM girl_photos WHERE girl_id = ? ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1', args: [user.girl_id] }),
    db.execute({ sql: `SELECT COUNT(*) AS cnt, COALESCE(ROUND(AVG(rating), 1), 0) AS avg FROM reviews WHERE girl_id = ? AND status = 'approved'`, args: [user.girl_id] }),
    db.execute({ sql: 'SELECT height, weight, bust, eyes, hair, age FROM girls WHERE id = ? LIMIT 1', args: [user.girl_id] }),
  ]);

  const heroPhoto = photoRes.rows[0]?.url ? String(photoRes.rows[0].url) : null;
  const reviewCount = Number(reviewRes.rows[0]?.cnt ?? 0);
  const reviewAvg = Number(reviewRes.rows[0]?.avg ?? 0);
  const body = bodyRes.rows[0] ?? null;

  const girlType = String(girlTypeRes.rows[0]?.girl_type ?? 'apartment');
  const isEscort = girlType === 'escort_only';

  const odvod = bookings
    .filter((b) => ['completed', 'confirmed', 'in_progress'].includes(b.status))
    .reduce((sum, b) => sum + getOdvod(b.durationMinutes), 0);

  // Classify bookings
  let foundNext = false;
  const classified = bookings.map((b) => {
    const state = classifyBooking(b.status, b.startTime, b.endTime, now, !foundNext && b.status === 'confirmed');
    if (state === 'next') foundNext = true;
    return { ...b, state };
  });

  const nextBooking = classified.find((b) => b.state === 'next');
  const activeBooking = classified.find((b) => b.state === 'in_progress');

  // Detail view
  const detailId = sp.detail ? Number(sp.detail) : null;
  const detailBooking = detailId ? classified.find((b) => b.id === detailId) : null;

  if (detailBooking) {
    const minutesUntil = getMinutesUntil(detailBooking.startTime, now);
    const countdown = detailBooking.state === 'in_progress' ? 'Probiha' : formatCountdown(minutesUntil);
    const myClientNote = await getGirlNoteForClient(detailBooking.clientId, user.girl_id!).catch(() => null);

    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
        <div className="next-detail">
          <a href={`/studio/dashboard${isToday ? '' : `?day=${dayStr}`}`} className="nd-back">&larr; Zpet na prehled</a>
          <div className="nd-label">
            {detailBooking.state === 'in_progress' ? 'Probihajici rezervace' : 'Detail rezervace'}
          </div>
          <div className="nd-countdown">
            {countdown}
            {detailBooking.state !== 'in_progress' && minutesUntil > 0 && (
              <div className="nd-countdown-sub">do bookingu</div>
            )}
          </div>
          <div className="nd-card">
            <div className="nd-row">
              <span className="nd-row-label">Klient</span>
              <span className="nd-row-value">
                {detailBooking.clientNickname}{' '}
                <span className={trustBadgeClass(detailBooking.clientTrustLevel)} style={{ fontSize: 9 }}>
                  {trustLabel(detailBooking.clientTrustLevel)}
                </span>
              </span>
            </div>
            <div className="nd-row">
              <span className="nd-row-label">Navstevy</span>
              <span className="nd-row-value">{detailBooking.clientVisits}</span>
            </div>
            <div className="nd-row">
              <span className="nd-row-label">Cas</span>
              <span className="nd-row-value">{detailBooking.startTime} - {detailBooking.endTime}</span>
            </div>
            <div className="nd-row">
              <span className="nd-row-label">Delka</span>
              <span className="nd-row-value">{detailBooking.durationMinutes} min</span>
            </div>
            {shift?.locationName && (
              <div className="nd-row">
                <span className="nd-row-label">Lokace</span>
                <span className="nd-row-value">{shift.locationName}</span>
              </div>
            )}
          </div>

          {detailBooking.girlNotes && (
            <div className="nd-note-box">{detailBooking.girlNotes}</div>
          )}

          {/* Girl's private note for this client */}
          <GirlNoteEditor clientId={detailBooking.clientId} initialNote={myClientNote} />

          {(detailBooking.state === 'next' || detailBooking.state === 'in_progress' || detailBooking.state === 'later') && (
            <StudioBookingActions
              bookingId={detailBooking.id}
              status={detailBooking.status}
            />
          )}
        </div>
      </>
    );
  }

  // Main dashboard
  const todayBookingCount = isToday ? bookings.filter(b => ['confirmed', 'completed', 'in_progress'].includes(b.status)).length : 0;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      {/* Hero section — today only */}
      {isToday && (
        <>
          <div className="hero-section">
            {heroPhoto ? (
              <img src={heroPhoto} alt={girlName} className="hero-img" />
            ) : (
              <div className="hero-placeholder">{girlName.charAt(0)}</div>
            )}
            <div className="hero-overlay">
              <div className="hero-name">{girlName}{body?.age ? `, ${body.age}` : ''}</div>
            </div>
          </div>
          <div className="hero-stats">
            <div className="hero-stat">
              <span className="hero-stat-num">{todayBookingCount}</span>
              <span className="hero-stat-label">Dnes</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat-num">{reviewAvg > 0 ? `${reviewAvg}` : '\u2014'}</span>
              <span className="hero-stat-label">Hodnoceni</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat-num">{reviewCount}</span>
              <span className="hero-stat-label">Recenzi</span>
            </div>
          </div>
          {body && (
            <div className="hero-tags">
              {body.height && <span className="hero-tag">{String(body.height)} cm</span>}
              {body.weight && <span className="hero-tag">{String(body.weight)} kg</span>}
              {body.bust && <span className="hero-tag">Prsa {String(body.bust)}</span>}
              {body.eyes && <span className="hero-tag">Oci {String(body.eyes)}</span>}
              {body.hair && <span className="hero-tag">Vlasy {String(body.hair)}</span>}
            </div>
          )}
        </>
      )}

      {/* Day navigation */}
      <div className="day-nav">
        {isToday ? (
          <span className="day-nav-btn day-nav-disabled">&lsaquo;</span>
        ) : (
          <a href={prevDay === todayStr ? '/studio/dashboard' : `/studio/dashboard?day=${prevDay}`} className="day-nav-btn">&lsaquo;</a>
        )}
        <div className="day-nav-label">{formatNavLabel(dayStr, todayStr)}</div>
        {isMaxDay ? (
          <span className="day-nav-btn day-nav-disabled">&rsaquo;</span>
        ) : (
          <a href={`/studio/dashboard?day=${nextDay}`} className="day-nav-btn">&rsaquo;</a>
        )}
        {isToday ? (
          <span className="day-nav-today day-nav-today-hidden">Dnes</span>
        ) : (
          <a href="/studio/dashboard" className="day-nav-today">Dnes</a>
        )}
      </div>

      {/* Shift banner */}
      {shift ? (
        <div className="shift-banner">
          <div className="shift-date">{formatCzechDate(viewDate)}</div>
          <div className="shift-info">
            <span className="shift-tag shift-tag-time">{shift.startTime} - {shift.endTime}</span>
            <span className="shift-tag shift-tag-loc">{isEscort ? 'Escort' : (shift.locationName ?? '')}</span>
          </div>
        </div>
      ) : (
        <div className="shift-off">
          <div className="shift-date" style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>
            {formatCzechDate(viewDate)}
          </div>
          <div className="shift-off-text">{isToday ? 'Dnes nemas smenu' : 'Zadna smena'}</div>
        </div>
      )}

      {/* K odevzdání */}
      <div className="points-bar">
        <div className="points-label">K odevzdani: {odvod.toLocaleString('cs-CZ')}</div>
      </div>

      {/* Active booking highlight (today only) */}
      {isToday && activeBooking && (
        <>
          <div className="section-label">Probiha</div>
          <a href={`/studio/dashboard?detail=${activeBooking.id}${isToday ? '' : `&day=${dayStr}`}`} className="booking-item st-in-progress">
            <div className="bi-time">
              <div className="bi-time-h">{activeBooking.startTime}</div>
              <div className="bi-time-dur">{activeBooking.durationMinutes} min</div>
            </div>
            <div className="bi-info">
              <div className="bi-client">
                {activeBooking.clientNickname}
                <span className={trustBadgeClass(activeBooking.clientTrustLevel)}>
                  {trustLabel(activeBooking.clientTrustLevel)}
                </span>
              </div>
              <div className="bi-meta">{activeBooking.clientVisits} navstev</div>
            </div>
            <div className="bi-status bi-status-progress">Probiha</div>
          </a>
        </>
      )}

      {/* Booking list */}
      <div className="section-label">
        {isToday ? `Dnesni rezervace (${bookings.length})` : `Rezervace (${bookings.length})`}
      </div>

      {classified.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">&#128198;</div>
          <div className="empty-title">Zadne rezervace</div>
          <div className="empty-sub">{isToday ? 'Na dnes nemas zadne bookings.' : 'Na tento den nemas zadne bookings.'}</div>
        </div>
      )}

      {classified.map((b) => {
        const minutesUntil = getMinutesUntil(b.startTime, now);
        const stateClass = b.state === 'done' ? 'st-done'
          : b.state === 'next' ? 'st-next'
          : b.state === 'in_progress' ? 'st-in-progress'
          : '';

        return (
          <a
            key={b.id}
            href={`/studio/dashboard?detail=${b.id}${isToday ? '' : `&day=${dayStr}`}`}
            className={`booking-item ${stateClass}`}
          >
            <div className="bi-time">
              <div className="bi-time-h">{b.startTime}</div>
              <div className="bi-time-dur">{b.durationMinutes} min</div>
            </div>
            <div className="bi-info">
              <div className="bi-client">
                {b.clientNickname}
                <span className={trustBadgeClass(b.clientTrustLevel)}>
                  {trustLabel(b.clientTrustLevel)}
                </span>
              </div>
              <div className="bi-meta">
                {b.clientVisits === 0 ? '1. navsteva' : `${b.clientVisits} navstev`}
              </div>
              {b.clientTrustLevel === 'new' && b.clientVisits <= 1 && (
                <div className="bi-note">&#9888; Prvni navsteva, overit</div>
              )}
              {b.girlNotes && (
                <div className="bi-note">{b.girlNotes}</div>
              )}
              {isToday && b.state === 'next' && minutesUntil > 0 && (
                <div className="bi-countdown">{formatCountdown(minutesUntil)}</div>
              )}
            </div>
            <div className={`bi-status ${
              b.state === 'done' ? 'bi-status-done'
              : b.state === 'in_progress' ? 'bi-status-progress'
              : b.state === 'next' ? 'bi-status-next'
              : 'bi-status-later'
            }`}>
              {b.state === 'done' ? '\u2713 Hotovo'
                : b.state === 'in_progress' ? 'Probiha'
                : b.state === 'next' ? 'Dalsi'
                : b.startTime}
            </div>
          </a>
        );
      })}
    </>
  );
}
