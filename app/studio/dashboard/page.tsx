import { requireGirl } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  getGirlDayBookings,
  getGirlDayPoints,
  getGirlShift,
  getGirlName,
  getGirlWeekTotals,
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
  /* ===== MASSAGEHALL-STYLE DASHBOARD ===== */

  /* Base wrapper */
  .mh-page {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
  }

  /* Top greeting bar */
  .mh-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 20px 24px;
  }
  .mh-greeting {
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
  }
  .mh-topbar-right {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .mh-bell {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: rgba(255,255,255,0.06);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    flex-shrink: 0;
  }
  .mh-bell svg {
    width: 18px;
    height: 18px;
  }
  .mh-topbar-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    object-fit: cover;
    object-position: center top;
    border: 2px solid rgba(255,255,255,0.1);
    flex-shrink: 0;
  }
  .mh-topbar-avatar-placeholder {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--bg-elev);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    font-weight: 700;
    color: var(--muted);
    border: 2px solid rgba(255,255,255,0.1);
    flex-shrink: 0;
  }

  /* Bottom sheet card */
  .mh-sheet {
    flex: 1;
    background: linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.01) 100%);
    border-radius: 24px 24px 0 0;
    padding-top: 12px;
    padding-bottom: 32px;
  }
  .mh-grab {
    width: 40px;
    height: 4px;
    border-radius: 2px;
    background: rgba(255,255,255,0.18);
    margin: 0 auto 20px;
  }

  /* Profile row */
  /* Profile row — Instagram style */
  .mh-profile-row {
    padding: 8px 18px 20px;
    border-bottom: 1px solid rgba(255,255,255,0.06);
    margin: 0 0 4px;
  }
  .mh-profile-top {
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .mh-profile-photo-wrap {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--coral), #d63384, #9333ea);
    padding: 3px;
    flex-shrink: 0;
  }
  .mh-profile-photo {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
    object-position: center top;
    border: 2.5px solid var(--bg-soft);
  }
  .mh-profile-photo-placeholder {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: var(--bg-elev);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 24px;
    font-weight: 800;
    color: var(--muted);
    border: 2.5px solid var(--bg-soft);
  }
  .mh-profile-stats {
    flex: 1;
    display: flex;
    justify-content: space-around;
    text-align: center;
  }
  .mh-profile-stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  .mh-profile-stat-value {
    font-size: 19px;
    font-weight: 800;
    color: var(--text);
    line-height: 1.1;
  }
  .mh-profile-stat-label {
    font-size: 11px;
    color: var(--muted);
    font-weight: 500;
  }
  .mh-profile-bottom {
    margin-top: 12px;
    padding-left: 2px;
  }
  .mh-profile-name {
    font-size: 16px;
    font-weight: 700;
    color: var(--text);
    line-height: 1.2;
  }
  .mh-profile-status {
    font-size: 12px;
    color: var(--dim);
    margin-top: 3px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .mh-profile-status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .mh-profile-status-dot--on {
    background: var(--green);
    box-shadow: 0 0 8px rgba(74,222,128,0.6);
    animation: mh-pulse 2s ease-in-out infinite;
  }
  .mh-profile-status-dot--off {
    background: rgba(255,255,255,0.2);
  }
  @keyframes mh-pulse {
    0%, 100% { box-shadow: 0 0 4px rgba(74,222,128,0.4); }
    50% { box-shadow: 0 0 12px rgba(74,222,128,0.8); }
  }

  /* Section header (outside card) */
  .mh-section-header {
    padding: 28px 18px 10px;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--muted);
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mh-section-header::before {
    content: '';
    width: 3px;
    height: 14px;
    border-radius: 2px;
    background: var(--coral);
    flex-shrink: 0;
  }
  .mh-section-header--blue::before { background: var(--blue); }
  .mh-section-header--yellow::before { background: var(--yellow); }
  .mh-section-header--green::before { background: var(--green); }

  /* Card group */
  .mh-card {
    margin: 0 14px;
    background: linear-gradient(135deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.02) 100%);
    border: 1px solid rgba(255,255,255,0.07);
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 2px 12px rgba(0,0,0,0.3), 0 1px 3px rgba(0,0,0,0.15);
  }
  .mh-card--coral { background: linear-gradient(135deg, rgba(242,125,141,0.04) 0%, rgba(255,255,255,0.02) 100%); }
  .mh-card--blue { background: linear-gradient(135deg, rgba(96,165,250,0.04) 0%, rgba(255,255,255,0.02) 100%); }
  .mh-card--yellow { background: linear-gradient(135deg, rgba(251,191,36,0.04) 0%, rgba(255,255,255,0.02) 100%); }
  .mh-card--green { background: linear-gradient(135deg, rgba(74,222,128,0.04) 0%, rgba(255,255,255,0.02) 100%); }

  /* Card row */
  .mh-row {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 15px 18px;
    text-decoration: none;
    color: var(--text);
    transition: background 0.15s ease;
  }
  a.mh-row:hover {
    background: rgba(255,255,255,0.04);
  }
  .mh-row + .mh-row {
    border-top: 1px solid rgba(255,255,255,0.05);
  }

  /* Icon circle — colored backgrounds per context */
  .mh-icon {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    background: rgba(242,125,141,0.12);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .mh-icon svg {
    width: 18px;
    height: 18px;
    stroke: var(--coral);
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .mh-icon--green { background: rgba(74,222,128,0.12); }
  .mh-icon--green svg { stroke: var(--green); }
  .mh-icon--yellow { background: rgba(251,191,36,0.12); }
  .mh-icon--yellow svg { stroke: var(--yellow); }
  .mh-icon--blue { background: rgba(96,165,250,0.12); }
  .mh-icon--blue svg { stroke: var(--blue); }
  .mh-icon--red { background: rgba(239,68,68,0.12); }
  .mh-icon--red svg { stroke: var(--red); }

  /* Row label + value */
  .mh-row-label {
    flex: 1;
    font-size: 15px;
    font-weight: 500;
    min-width: 0;
  }
  .mh-row-value {
    font-size: 15px;
    color: var(--muted);
    font-weight: 700;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mh-row-value--yellow {
    color: var(--yellow);
    font-size: 16px;
    font-weight: 800;
  }
  .mh-row-value--green {
    color: var(--green);
    font-size: 16px;
    font-weight: 800;
  }
  .mh-row-value--dim {
    color: var(--dim);
    font-size: 13px;
    font-weight: 600;
  }

  /* Red badge */
  .mh-badge {
    min-width: 20px;
    height: 20px;
    border-radius: 10px;
    background: linear-gradient(135deg, var(--red), #dc2626);
    color: #fff;
    font-size: 11px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 6px;
    flex-shrink: 0;
    box-shadow: 0 1px 4px rgba(239,68,68,0.3);
  }

  /* Shift badge (green pill) */
  .mh-shift-pill {
    padding: 3px 10px;
    border-radius: 8px;
    font-size: 11px;
    font-weight: 600;
    background: rgba(74,222,128,0.1);
    color: var(--green);
    border: 1px solid rgba(74,222,128,0.15);
  }
  .mh-shift-pill--off {
    background: rgba(255,255,255,0.04);
    color: var(--dim);
    border-color: rgba(255,255,255,0.06);
  }

  /* Chevron */
  .mh-chevron {
    color: rgba(255,255,255,0.15);
    font-size: 18px;
    font-weight: 300;
    flex-shrink: 0;
    margin-left: 2px;
  }

  /* Day navigation (compact) */
  .mh-day-nav {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 20px 18px 8px;
    background: rgba(255,255,255,0.02);
    border-radius: 14px;
    margin: 0 14px;
  }
  .mh-day-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 11px;
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.08);
    color: var(--text);
    font-size: 15px;
    cursor: pointer;
    text-decoration: none;
    font-family: inherit;
    transition: all 0.2s ease;
  }
  .mh-day-btn:hover {
    border-color: var(--coral);
    color: var(--coral);
    background: rgba(242,125,141,0.08);
  }
  .mh-day-btn--disabled {
    opacity: 0.2;
    pointer-events: none;
  }
  .mh-day-label {
    font-size: 15px;
    font-weight: 700;
    min-width: 140px;
    text-align: center;
    color: var(--text);
    letter-spacing: -0.01em;
  }
  .mh-day-today-btn {
    padding: 7px 16px;
    border-radius: 9px;
    background: linear-gradient(135deg, var(--coral), #d63384);
    color: #fff;
    border: none;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
    font-family: inherit;
    box-shadow: 0 2px 8px rgba(242,125,141,0.3);
    transition: opacity 0.15s;
  }
  .mh-day-today-btn:hover { opacity: 0.9; }
  .mh-day-today-btn--hidden {
    visibility: hidden;
  }

  /* Booking list inside card */
  .mh-booking-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 18px;
    text-decoration: none;
    color: var(--text);
    transition: background 0.15s ease;
  }
  a.mh-booking-row:hover {
    background: rgba(255,255,255,0.03);
  }
  .mh-booking-row + .mh-booking-row {
    border-top: 1px solid rgba(255,255,255,0.06);
  }
  .mh-booking-row--next {
    background: rgba(242,125,141,0.04);
  }
  .mh-booking-row--progress {
    background: rgba(74,222,128,0.04);
  }
  .mh-booking-row--done {
    opacity: 0.4;
  }

  .mh-booking-time {
    width: 48px;
    text-align: center;
    flex-shrink: 0;
  }
  .mh-booking-time-h {
    font-size: 15px;
    font-weight: 700;
  }
  .mh-booking-time-dur {
    font-size: 10px;
    color: var(--dim);
    margin-top: 1px;
  }
  .mh-booking-info {
    flex: 1;
    min-width: 0;
  }
  .mh-booking-client {
    font-size: 14px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .mh-booking-meta {
    font-size: 11px;
    color: var(--muted);
    margin-top: 2px;
  }
  .mh-booking-note {
    font-size: 10px;
    color: var(--yellow);
    margin-top: 3px;
  }
  .mh-booking-countdown {
    font-size: 11px;
    color: var(--coral);
    font-weight: 700;
    margin-top: 3px;
  }
  .mh-booking-status {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 600;
  }
  .mh-booking-status--done { color: var(--green); }
  .mh-booking-status--next { color: var(--coral); }
  .mh-booking-status--later { color: var(--dim); }
  .mh-booking-status--progress { color: var(--green); }

  /* Trust badges */
  .mh-trust {
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .mh-trust--vip { background: rgba(251,191,36,0.15); color: var(--yellow); }
  .mh-trust--regular { background: rgba(74,222,128,0.15); color: var(--green); }
  .mh-trust--verified { background: rgba(167,139,250,0.15); color: #a78bfa; }
  .mh-trust--new { background: rgba(96,165,250,0.15); color: var(--blue); }

  /* Empty state */
  .mh-empty {
    padding: 40px 20px;
    text-align: center;
  }
  .mh-empty-circle {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: 1px solid rgba(255,255,255,0.08);
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 auto 14px;
  }
  .mh-empty-dash {
    width: 18px;
    height: 2px;
    background: rgba(255,255,255,0.12);
    border-radius: 1px;
  }
  .mh-empty-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
    margin-bottom: 4px;
  }
  .mh-empty-sub {
    font-size: 12px;
    color: var(--dim);
  }

  /* Detail view */
  .mh-detail {
    padding: 20px;
  }
  .mh-detail-back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 16px;
    font-size: 12px;
    color: var(--muted);
    text-decoration: none;
    padding: 6px 12px;
    border-radius: 8px;
    background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.06);
    transition: all 0.2s ease;
  }
  .mh-detail-back:hover {
    color: var(--text);
    background: rgba(255,255,255,0.06);
  }
  .mh-detail-label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--dim);
    font-weight: 700;
    margin-bottom: 14px;
  }
  .mh-detail-countdown {
    font-size: 36px;
    font-weight: 900;
    color: var(--coral);
    text-align: center;
    margin-bottom: 20px;
    letter-spacing: -0.02em;
  }
  .mh-detail-countdown-sub {
    font-size: 12px;
    color: var(--muted);
    font-weight: 400;
  }
  .mh-detail-card {
    background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.06);
    border-radius: 16px;
    padding: 4px 18px;
    overflow: hidden;
  }
  .mh-detail-row {
    display: flex;
    justify-content: space-between;
    padding: 12px 0;
    font-size: 13px;
  }
  .mh-detail-row + .mh-detail-row {
    border-top: 1px solid rgba(255,255,255,0.06);
  }
  .mh-detail-row-label {
    color: var(--muted);
  }
  .mh-detail-row-value {
    font-weight: 600;
  }
  .mh-detail-note {
    margin-top: 14px;
    padding: 12px 14px;
    background: rgba(251,191,36,0.06);
    border: 1px solid rgba(251,191,36,0.15);
    border-radius: 12px;
    font-size: 12px;
    color: var(--yellow);
  }
`;

function colorTagStyle(value: string): React.CSSProperties {
  const v = value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  switch (v) {
    case 'modre': case 'modra': return { background: 'rgba(96,165,250,0.15)', color: '#60a5fa', borderColor: 'rgba(96,165,250,0.3)' };
    case 'zelene': case 'zelena': return { background: 'rgba(74,222,128,0.15)', color: '#4ade80', borderColor: 'rgba(74,222,128,0.3)' };
    case 'hnede': case 'hneda': return { background: 'rgba(180,130,80,0.15)', color: '#c8a46e', borderColor: 'rgba(180,130,80,0.3)' };
    case 'cerne': case 'cerna': return { background: 'rgba(140,140,160,0.15)', color: '#a0a0b0', borderColor: 'rgba(140,140,160,0.3)' };
    case 'blond': case 'zlate': return { background: 'rgba(251,191,36,0.15)', color: '#fbbf24', borderColor: 'rgba(251,191,36,0.3)' };
    case 'sede': case 'seda': return { background: 'rgba(156,163,175,0.15)', color: '#9ca3af', borderColor: 'rgba(156,163,175,0.3)' };
    case 'rude': case 'ruda': case 'zrzave': return { background: 'rgba(239,68,68,0.15)', color: '#f87171', borderColor: 'rgba(239,68,68,0.3)' };
    default: return {};
  }
}

function trustBadgeClass(level: string): string {
  switch (level) {
    case 'vip': return 'mh-trust mh-trust--vip';
    case 'regular': return 'mh-trust mh-trust--regular';
    case 'verified': return 'mh-trust mh-trust--verified';
    default: return 'mh-trust mh-trust--new';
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

/* ---- SVG Icon Components (inline, stroke style) ---- */

function IconCalendar() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M3 6v14a2 2 0 002 2h14a2 2 0 002-2V6M3 6V4a2 2 0 012-2h2m10 0h2a2 2 0 012 2v2M8 2v4M16 2v4"/>
    </svg>
  );
}

function IconUsers() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/>
    </svg>
  );
}

function IconWallet() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="4" width="22" height="16" rx="2"/><path d="M1 10h22"/>
    </svg>
  );
}

function IconWrench() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/>
    </svg>
  );
}

function IconCheckbox() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>
    </svg>
  );
}

function IconStar() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
    </svg>
  );
}

function IconChat() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>
    </svg>
  );
}

function IconRuler() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 3H3v18h18V3zM3 9h4M3 15h4"/>
    </svg>
  );
}

function IconBell() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"/>
    </svg>
  );
}

export default async function StudioDashboardPage({ searchParams }: Props) {
  const sp = await searchParams;
  const user = await requireGirl();
  if (!user.girl_id) {
    // Admin/manager overview — show all girls and today's summary
    const now = getPragueDate();
    const todayStr = formatDateParam(now);
    const dow = now.getDay() === 0 ? 6 : now.getDay() - 1; // Mon=0
    const nowTime = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;

    const [girlsRes, bookingsRes, shiftsRes] = await Promise.all([
      db.execute(`SELECT id, name, slug, status FROM girls WHERE status IN ('active','inactive') ORDER BY name`),
      db.execute({ sql: `SELECT b.id, b.girl_id, b.start_time, b.end_time, b.program_duration, b.status, b.total_price, g.name as girl_name FROM bookings b JOIN girls g ON g.id = b.girl_id WHERE b.date = ? AND b.status IN ('confirmed','in_progress','completed') ORDER BY b.start_time`, args: [todayStr] }),
      db.execute({ sql: `SELECT gs.girl_id, gs.start_time, gs.end_time, g.name as girl_name, (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC LIMIT 1) AS photo FROM girl_schedules gs JOIN girls g ON g.id = gs.girl_id WHERE gs.day_of_week = ? AND gs.is_active = 1 AND g.status IN ('active','inactive') AND (gs.effective_from IS NULL OR gs.effective_from <= ?) ORDER BY gs.start_time`, args: [dow, todayStr] }),
    ]);

    const totalBookings = bookingsRes.rows.length;
    const completedBookings = bookingsRes.rows.filter(b => b.status === 'completed').length;
    const totalRevenue = bookingsRes.rows.filter(b => b.status === 'completed').reduce((sum, b) => sum + Number(b.total_price ?? 0), 0);
    const activeGirls = girlsRes.rows.filter(r => r.status === 'active').length;

    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
        <div className="mh-page">
          <div className="mh-topbar">
            <div className="mh-greeting">Admin prehled</div>
            <div className="mh-topbar-right">
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{formatCzechDate(now)}</div>
            </div>
          </div>

          <div className="mh-sheet">
            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '12px 20px 20px' }}>
              <div style={{ background: 'var(--bg-elev)', borderRadius: 14, padding: '14px 16px', border: '1px solid var(--line)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>Aktivni divky</div>
                <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--coral)', marginTop: 4 }}>{activeGirls}</div>
              </div>
              <div style={{ background: 'var(--bg-elev)', borderRadius: 14, padding: '14px 16px', border: '1px solid var(--line)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>Smeny dnes</div>
                <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--green)', marginTop: 4 }}>{shiftsRes.rows.length}</div>
              </div>
              <div style={{ background: 'var(--bg-elev)', borderRadius: 14, padding: '14px 16px', border: '1px solid var(--line)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>Bookings dnes</div>
                <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--blue)', marginTop: 4 }}>{completedBookings}/{totalBookings}</div>
              </div>
              <div style={{ background: 'var(--bg-elev)', borderRadius: 14, padding: '14px 16px', border: '1px solid var(--line)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>Trzba dnes</div>
                <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--yellow)', marginTop: 4 }}>{totalRevenue > 0 ? `${(totalRevenue / 1000).toFixed(1)}k` : '0'}</div>
              </div>
            </div>

            {/* Today's shifts */}
            <div style={{ padding: '0 20px' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12 }}>Dnesni smeny</div>
              {shiftsRes.rows.length === 0 ? (
                <div style={{ color: 'var(--dim)', fontSize: 13, padding: '12px 0' }}>Zadne smeny dnes</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {shiftsRes.rows.map((s, i) => {
                    const from = String(s.start_time ?? '').substring(0, 5);
                    const to = String(s.end_time ?? '').substring(0, 5);
                    const isNow = nowTime >= from && nowTime < to;
                    return (
                      <div key={i} style={{
                        display: 'flex', alignItems: 'center', gap: 12,
                        background: isNow ? 'rgba(74,222,128,0.08)' : 'var(--bg-elev)',
                        border: isNow ? '1px solid rgba(74,222,128,0.25)' : '1px solid var(--line)',
                        borderRadius: 12, padding: '10px 14px',
                      }}>
                        {s.photo ? (
                          <img src={String(s.photo)} style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }} alt="" />
                        ) : (
                          <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>
                            {String(s.girl_name ?? '').charAt(0)}
                          </div>
                        )}
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{String(s.girl_name)}</div>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{from} – {to}</div>
                        </div>
                        {isNow && <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Pracuje</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Today's bookings */}
            {bookingsRes.rows.length > 0 && (
              <div style={{ padding: '24px 20px 0' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12 }}>Bookings dnes</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {bookingsRes.rows.map((b, i) => {
                    const st = b.status as string;
                    const statusColor = st === 'completed' ? 'var(--green)' : st === 'in_progress' ? 'var(--coral)' : 'var(--blue)';
                    const statusLabel = st === 'completed' ? 'Hotovo' : st === 'in_progress' ? 'Probiha' : 'Ceka';
                    return (
                      <div key={i} style={{
                        display: 'flex', alignItems: 'center', gap: 12,
                        background: 'var(--bg-elev)', border: '1px solid var(--line)',
                        borderRadius: 12, padding: '10px 14px',
                      }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{String(b.girl_name)}</div>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{String(b.start_time ?? '').substring(0, 5)} – {String(b.end_time ?? '').substring(0, 5)} · {String(b.program_duration)} min</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{Number(b.total_price ?? 0).toLocaleString('cs-CZ')} Kc</div>
                          <div style={{ fontSize: 10, fontWeight: 700, color: statusColor, textTransform: 'uppercase' }}>{statusLabel}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </>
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

  // Week boundaries (Monday-Sunday) for weekly earnings
  const dayOfWeek = now.getDay(); // 0=Sun
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const weekStartStr = addDays(todayStr, mondayOffset);
  const weekEndStr = addDays(weekStartStr, 6);

  const [bookings, shift, points, girlName, girlTypeRes, photoRes, reviewRes, bodyRes, notifRes, photoCountRes, serviceCountRes, girlProfileRes, weekTotals, storyCountRes, monthBookingsRes] = await Promise.all([
    getGirlDayBookings(user.girl_id, dayStr),
    getGirlShift(user.girl_id, dayStr),
    getGirlDayPoints(user.girl_id, dayStr),
    getGirlName(user.girl_id),
    db.execute({ sql: 'SELECT girl_type FROM girls WHERE id = ? LIMIT 1', args: [user.girl_id] }),
    db.execute({ sql: 'SELECT url FROM girl_photos WHERE girl_id = ? ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1', args: [user.girl_id] }),
    db.execute({ sql: `SELECT COUNT(*) AS cnt, COALESCE(ROUND(AVG(rating), 1), 0) AS avg FROM reviews WHERE girl_id = ? AND status = 'approved'`, args: [user.girl_id] }),
    db.execute({ sql: 'SELECT height, weight, bust, eyes, hair, age FROM girls WHERE id = ? LIMIT 1', args: [user.girl_id] }),
    db.execute({ sql: `SELECT COUNT(*) AS cnt FROM girl_notifications WHERE girl_id = ? AND is_read = 0`, args: [user.girl_id] }),
    db.execute({ sql: 'SELECT COUNT(*) AS cnt FROM girl_photos WHERE girl_id = ?', args: [user.girl_id] }),
    db.execute({ sql: 'SELECT COUNT(*) AS cnt FROM girl_services WHERE girl_id = ?', args: [user.girl_id] }),
    db.execute({ sql: 'SELECT description_cs, languages, nationality FROM girls WHERE id = ? LIMIT 1', args: [user.girl_id] }),
    getGirlWeekTotals(user.girl_id, weekStartStr, weekEndStr),
    db.execute({ sql: `SELECT COUNT(*) AS cnt FROM stories WHERE girl_id = ? AND is_active = 1 AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)`, args: [user.girl_id] }),
    db.execute({ sql: `SELECT COUNT(*) AS cnt FROM bookings WHERE girl_id = ? AND status IN ('completed','confirmed','in_progress') AND date >= ? AND date <= ?`, args: [user.girl_id, todayStr.slice(0, 7) + '-01', todayStr] }),
  ]);

  const heroPhoto = photoRes.rows[0]?.url ? String(photoRes.rows[0].url) : null;
  const reviewCount = Number(reviewRes.rows[0]?.cnt ?? 0);
  const reviewAvg = Number(reviewRes.rows[0]?.avg ?? 0);
  const body = bodyRes.rows[0] ?? null;
  const unreadNotifs = Number(notifRes.rows[0]?.cnt ?? 0);

  // Profile completeness
  const photoCount = Number(photoCountRes.rows[0]?.cnt ?? 0);
  const serviceCount = Number(serviceCountRes.rows[0]?.cnt ?? 0);
  const profile = girlProfileRes.rows[0] ?? {};
  const completenessChecks = [
    photoCount > 0,
    photoCount >= 3,
    serviceCount > 0,
    !!body?.height && !!body?.weight,
    !!profile.description_cs,
    !!profile.languages,
    !!profile.nationality,
    !!body?.bust,
  ];
  const completenessScore = Math.round((completenessChecks.filter(Boolean).length / completenessChecks.length) * 100);
  const activeStoryCount = Number(storyCountRes.rows[0]?.cnt ?? 0);
  const monthBookings = Number(monthBookingsRes.rows[0]?.cnt ?? 0);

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
        <div className="mh-detail">
          <a href={`/studio/dashboard${isToday ? '' : `?day=${dayStr}`}`} className="mh-detail-back">&larr; Zpet na prehled</a>
          <div className="mh-detail-label">
            {detailBooking.state === 'in_progress' ? 'Probihajici rezervace' : 'Detail rezervace'}
          </div>
          <div className="mh-detail-countdown">
            {countdown}
            {detailBooking.state !== 'in_progress' && minutesUntil > 0 && (
              <div className="mh-detail-countdown-sub">do bookingu</div>
            )}
          </div>
          <div className="mh-detail-card">
            <div className="mh-detail-row">
              <span className="mh-detail-row-label">Klient</span>
              <span className="mh-detail-row-value">
                {detailBooking.clientNickname}{' '}
                <span className={trustBadgeClass(detailBooking.clientTrustLevel)} style={{ fontSize: 9 }}>
                  {trustLabel(detailBooking.clientTrustLevel)}
                </span>
              </span>
            </div>
            <div className="mh-detail-row">
              <span className="mh-detail-row-label">Navstevy</span>
              <span className="mh-detail-row-value">{detailBooking.clientVisits}</span>
            </div>
            <div className="mh-detail-row">
              <span className="mh-detail-row-label">Cas</span>
              <span className="mh-detail-row-value">{detailBooking.startTime} - {detailBooking.endTime}</span>
            </div>
            <div className="mh-detail-row">
              <span className="mh-detail-row-label">Delka</span>
              <span className="mh-detail-row-value">{detailBooking.durationMinutes} min</span>
            </div>
            {shift?.locationName && (
              <div className="mh-detail-row">
                <span className="mh-detail-row-label">Lokace</span>
                <span className="mh-detail-row-value">{shift.locationName}</span>
              </div>
            )}
          </div>

          {detailBooking.girlNotes && (
            <div className="mh-detail-note">{detailBooking.girlNotes}</div>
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

  // Body info compact string
  const bodyCompact = body
    ? [
        body.height ? `${String(body.height)}cm` : null,
        body.weight ? `${String(body.weight)}kg` : null,
        body.bust ? `Prsa ${String(body.bust)}` : null,
      ].filter(Boolean).join(' \u00B7 ')
    : '';

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      <div className="mh-page">

        {/* Bottom sheet card */}
        <div className="mh-sheet">
          <div className="mh-grab" />

          {/* Profile row — Instagram style */}
          <div className="mh-profile-row">
            <div className="mh-profile-top">
              <div className="mh-profile-photo-wrap">
                {heroPhoto ? (
                  <img src={heroPhoto} alt={girlName} className="mh-profile-photo" />
                ) : (
                  <div className="mh-profile-photo-placeholder">{girlName.charAt(0)}</div>
                )}
              </div>
              <div className="mh-profile-stats">
                <div className="mh-profile-stat">
                  <span className="mh-profile-stat-value">{monthBookings}</span>
                  <span className="mh-profile-stat-label">Bookings</span>
                </div>
                <div className="mh-profile-stat">
                  <span className="mh-profile-stat-value">{reviewCount}</span>
                  <span className="mh-profile-stat-label">Recenze</span>
                </div>
                <div className="mh-profile-stat">
                  <span className="mh-profile-stat-value">{reviewAvg > 0 ? `${reviewAvg}\u2605` : '\u2014'}</span>
                  <span className="mh-profile-stat-label">Hodnoceni</span>
                </div>
              </div>
            </div>
            <div className="mh-profile-bottom">
              <div className="mh-profile-name">{girlName}{body?.age ? `, ${body.age}` : ''}</div>
              <div className="mh-profile-status">
                <span className={`mh-profile-status-dot ${shift ? 'mh-profile-status-dot--on' : 'mh-profile-status-dot--off'}`} />
                {shift ? (
                  <span>Online &middot; {shift.startTime}-{shift.endTime}</span>
                ) : (
                  <span>Volno</span>
                )}
              </div>
            </div>
          </div>

          {/* Day navigation */}
          <div className="mh-day-nav">
            {isToday ? (
              <span className="mh-day-btn mh-day-btn--disabled">&lsaquo;</span>
            ) : (
              <a href={prevDay === todayStr ? '/studio/dashboard' : `/studio/dashboard?day=${prevDay}`} className="mh-day-btn">&lsaquo;</a>
            )}
            <div className="mh-day-label">{formatNavLabel(dayStr, todayStr)}</div>
            {isMaxDay ? (
              <span className="mh-day-btn mh-day-btn--disabled">&rsaquo;</span>
            ) : (
              <a href={`/studio/dashboard?day=${nextDay}`} className="mh-day-btn">&rsaquo;</a>
            )}
            {isToday ? (
              <span className="mh-day-today-btn mh-day-today-btn--hidden">Dnes</span>
            ) : (
              <a href="/studio/dashboard" className="mh-day-today-btn">Dnes</a>
            )}
          </div>

          {/* Section: DNES */}
          <div className="mh-section-header">Dnes</div>
          <div className="mh-card mh-card--coral">
            {/* Smena row */}
            <div className="mh-row">
              <div className="mh-icon mh-icon--green"><IconCalendar /></div>
              <div className="mh-row-label">Dnesni smena</div>
              <div className="mh-row-value">
                {shift ? (
                  <span className="mh-shift-pill">{shift.startTime} - {shift.endTime}</span>
                ) : (
                  <span className="mh-shift-pill mh-shift-pill--off">Volno</span>
                )}
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </div>

            {/* Rezervace row */}
            <a href="/studio/rezervace" className="mh-row">
              <div className="mh-icon mh-icon--blue"><IconUsers /></div>
              <div className="mh-row-label">Rezervace</div>
              <div className="mh-row-value">
                {todayBookingCount > 0 && (
                  <span className="mh-badge">{todayBookingCount}</span>
                )}
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>

            {/* K odevzdani row */}
            <div className="mh-row">
              <div className="mh-icon mh-icon--yellow"><IconWallet /></div>
              <div className="mh-row-label">K odevzdani</div>
              <div className="mh-row-value mh-row-value--yellow">
                {odvod > 0 ? `${odvod.toLocaleString('cs-CZ')} Kc` : '0 Kc'}
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </div>

            {/* Notifikace row */}
            <a href="/studio/notifications" className="mh-row">
              <div className="mh-icon mh-icon--red"><IconBell /></div>
              <div className="mh-row-label">Notifikace</div>
              <div className="mh-row-value">
                {unreadNotifs > 0 && (
                  <span className="mh-badge">{unreadNotifs}</span>
                )}
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
          </div>

          {/* Section: TYDEN */}
          <div className="mh-section-header mh-section-header--green">Tento tyden</div>
          <div className="mh-card mh-card--green">
            <a href="/studio/rezervace" className="mh-row">
              <div className="mh-icon mh-icon--blue"><IconWallet /></div>
              <div className="mh-row-label">Rezervace</div>
              <div className="mh-row-value">{weekTotals.bookings}</div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
            <div className="mh-row">
              <div className="mh-icon mh-icon--green"><IconStar /></div>
              <div className="mh-row-label">Body</div>
              <div className="mh-row-value mh-row-value--green">
                {weekTotals.points > 0 ? weekTotals.points : '0'}
              </div>
            </div>
            <a href="/studio/stories" className="mh-row">
              <div className="mh-icon"><IconChat /></div>
              <div className="mh-row-label">Aktivni stories</div>
              <div className="mh-row-value">
                {activeStoryCount > 0 ? activeStoryCount : '0'}
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
          </div>

          {/* Section: PRACE */}
          <div className="mh-section-header mh-section-header--blue">Prace</div>
          <div className="mh-card mh-card--blue">
            <a href="/studio/sluzby" className="mh-row">
              <div className="mh-icon mh-icon--blue"><IconWrench /></div>
              <div className="mh-row-label">Sluzby</div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
            <a href="/studio/smeny" className="mh-row">
              <div className="mh-icon mh-icon--blue"><IconCalendar /></div>
              <div className="mh-row-label">Smeny</div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
            <a href="/studio/uklid" className="mh-row">
              <div className="mh-icon mh-icon--blue"><IconCheckbox /></div>
              <div className="mh-row-label">Uklid</div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
          </div>

          {/* Section: INFO */}
          <div className="mh-section-header mh-section-header--yellow">Info</div>
          <div className="mh-card mh-card--yellow">
            <div className="mh-row">
              <div className="mh-icon mh-icon--yellow"><IconStar /></div>
              <div className="mh-row-label">Hodnoceni</div>
              <div className="mh-row-value mh-row-value--yellow">
                {reviewAvg > 0 ? `${reviewAvg} \u2605` : '\u2014'}
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </div>
            <div className="mh-row">
              <div className="mh-icon mh-icon--blue"><IconChat /></div>
              <div className="mh-row-label">Recenze</div>
              <div className="mh-row-value">{reviewCount}</div>
              <span className="mh-chevron">&rsaquo;</span>
            </div>
            <a href="/studio/settings" className="mh-row">
              <div className="mh-icon mh-icon--green"><IconRuler /></div>
              <div className="mh-row-label">Profil</div>
              <div className="mh-row-value" style={{ gap: 6 }}>
                <span style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: completenessScore === 100 ? 'var(--green)' : completenessScore >= 75 ? 'var(--yellow)' : 'var(--red)',
                }}>{completenessScore}%</span>
                <span style={{
                  display: 'inline-block',
                  width: 40,
                  height: 4,
                  borderRadius: 2,
                  background: 'rgba(255,255,255,0.08)',
                  overflow: 'hidden',
                  position: 'relative',
                }}>
                  <span style={{
                    display: 'block',
                    width: `${completenessScore}%`,
                    height: '100%',
                    borderRadius: 2,
                    background: completenessScore === 100 ? 'var(--green)' : completenessScore >= 75 ? 'var(--yellow)' : 'var(--red)',
                  }} />
                </span>
              </div>
              <span className="mh-chevron">&rsaquo;</span>
            </a>
          </div>

          {/* Active booking highlight (today only) */}
          {isToday && activeBooking && (
            <>
              <div className="mh-section-header">Probiha</div>
              <div className="mh-card">
                <a
                  href={`/studio/dashboard?detail=${activeBooking.id}`}
                  className="mh-booking-row mh-booking-row--progress"
                >
                  <div className="mh-booking-time">
                    <div className="mh-booking-time-h">{activeBooking.startTime}</div>
                    <div className="mh-booking-time-dur">{activeBooking.durationMinutes} min</div>
                  </div>
                  <div className="mh-booking-info">
                    <div className="mh-booking-client">
                      {activeBooking.clientNickname}
                      <span className={trustBadgeClass(activeBooking.clientTrustLevel)}>
                        {trustLabel(activeBooking.clientTrustLevel)}
                      </span>
                    </div>
                    <div className="mh-booking-meta">{activeBooking.clientVisits} navstev</div>
                  </div>
                  <div className="mh-booking-status mh-booking-status--progress">Probiha</div>
                </a>
              </div>
            </>
          )}

          {/* Booking list */}
          <div className="mh-section-header">
            {isToday ? `Dnesni rezervace (${bookings.length})` : `Rezervace (${bookings.length})`}
          </div>

          {classified.length === 0 ? (
            <div className="mh-empty">
              <div className="mh-empty-circle">
                <div className="mh-empty-dash" />
              </div>
              <div className="mh-empty-title">Zadne rezervace</div>
              <div className="mh-empty-sub">{isToday ? 'Na dnes nemas zadne bookings.' : 'Na tento den nemas zadne bookings.'}</div>
            </div>
          ) : (
            <div className="mh-card">
              {classified.map((b) => {
                const minutesUntil = getMinutesUntil(b.startTime, now);
                const stateClass = b.state === 'done' ? 'mh-booking-row--done'
                  : b.state === 'next' ? 'mh-booking-row--next'
                  : b.state === 'in_progress' ? 'mh-booking-row--progress'
                  : '';

                return (
                  <a
                    key={b.id}
                    href={`/studio/dashboard?detail=${b.id}${isToday ? '' : `&day=${dayStr}`}`}
                    className={`mh-booking-row ${stateClass}`}
                  >
                    <div className="mh-booking-time">
                      <div className="mh-booking-time-h">{b.startTime}</div>
                      <div className="mh-booking-time-dur">{b.durationMinutes} min</div>
                    </div>
                    <div className="mh-booking-info">
                      <div className="mh-booking-client">
                        {b.clientNickname}
                        <span className={trustBadgeClass(b.clientTrustLevel)}>
                          {trustLabel(b.clientTrustLevel)}
                        </span>
                      </div>
                      <div className="mh-booking-meta">
                        {b.clientVisits === 0 ? '1. navsteva' : `${b.clientVisits} navstev`}
                      </div>
                      {b.clientTrustLevel === 'new' && b.clientVisits <= 1 && (
                        <div className="mh-booking-note">&#9888; Prvni navsteva, overit</div>
                      )}
                      {b.girlNotes && (
                        <div className="mh-booking-note">{b.girlNotes}</div>
                      )}
                      {isToday && b.state === 'next' && minutesUntil > 0 && (
                        <div className="mh-booking-countdown">{formatCountdown(minutesUntil)}</div>
                      )}
                    </div>
                    <div className={`mh-booking-status ${
                      b.state === 'done' ? 'mh-booking-status--done'
                      : b.state === 'in_progress' ? 'mh-booking-status--progress'
                      : b.state === 'next' ? 'mh-booking-status--next'
                      : 'mh-booking-status--later'
                    }`}>
                      {b.state === 'done' ? '\u2713 Hotovo'
                        : b.state === 'in_progress' ? 'Probiha'
                        : b.state === 'next' ? 'Dalsi'
                        : b.startTime}
                    </div>
                  </a>
                );
              })}
            </div>
          )}

        </div>
      </div>
    </>
  );
}
