import { setRequestLocale } from 'next-intl/server';
import { requireGirl } from '@/lib/auth';
import { pragueDateISO, pragueDayOfWeek } from '@/lib/utils';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DAY_CS = ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'];
const MON_CS = ['ledna','února','března','dubna','května','června','července','srpna','září','října','listopadu','prosince'];

async function getDashboardData(girlId: number) {
  const today = pragueDateISO();
  const dow = pragueDayOfWeek();

  const [
    girlRes,
    photoRes,
    reviewRes,
    todayBookingsRes,
    schedExRes,
    schedRes,
  ] = await Promise.all([
    db.execute({ sql: `SELECT name, age, height, weight, bust, eyes, hair FROM girls WHERE id = ? LIMIT 1`, args: [girlId] }),
    db.execute({ sql: `SELECT url FROM girl_photos WHERE girl_id = ? ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1`, args: [girlId] }),
    db.execute({ sql: `SELECT COUNT(*) AS cnt, COALESCE(ROUND(AVG(rating), 1), 0) AS avg FROM reviews WHERE girl_id = ? AND status = 'approved'`, args: [girlId] }),
    db.execute({ sql: `SELECT COUNT(*) AS cnt FROM bookings_v2 WHERE girl_id = ? AND date = ? AND status IN ('confirmed', 'completed')`, args: [girlId, today] }),
    db.execute({ sql: `SELECT exception_type, start_time, end_time FROM schedule_exceptions WHERE girl_id = ? AND date = ? LIMIT 1`, args: [girlId, today] }),
    db.execute({ sql: `SELECT start_time, end_time FROM girl_schedules WHERE girl_id = ? AND day_of_week = ? AND is_active = 1 LIMIT 1`, args: [girlId, dow] }),
  ]);

  const girl = girlRes.rows[0];
  const photo = photoRes.rows[0]?.url ? String(photoRes.rows[0].url) : null;
  const reviewCount = Number(reviewRes.rows[0]?.cnt ?? 0);
  const reviewAvg = Number(reviewRes.rows[0]?.avg ?? 0);
  const todayBookings = Number(todayBookingsRes.rows[0]?.cnt ?? 0);

  // Today's shift
  const ex = schedExRes.rows[0] ?? null;
  const sch = schedRes.rows[0] ?? null;
  let shift: { online: boolean; time: string | null } = { online: false, time: null };

  if (ex && ex.exception_type === 'unavailable') {
    shift = { online: false, time: null };
  } else if (ex && ex.exception_type === 'custom_hours') {
    const f = ex.start_time ? String(ex.start_time).substring(0, 5) : null;
    const t = ex.end_time ? String(ex.end_time).substring(0, 5) : null;
    shift = { online: true, time: f && t ? `${f} – ${t}` : null };
  } else if (sch) {
    const f = sch.start_time ? String(sch.start_time).substring(0, 5) : null;
    const t = sch.end_time ? String(sch.end_time).substring(0, 5) : null;
    shift = { online: true, time: f && t ? `${f} – ${t}` : null };
  }

  return {
    name: girl ? String(girl.name ?? '') : '',
    age: girl?.age ? Number(girl.age) : null,
    height: girl?.height ? Number(girl.height) : null,
    weight: girl?.weight ? Number(girl.weight) : null,
    bust: girl?.bust ? String(girl.bust) : null,
    eyes: girl?.eyes ? String(girl.eyes) : null,
    hair: girl?.hair ? String(girl.hair) : null,
    photo,
    reviewCount,
    reviewAvg,
    todayBookings,
    shift,
  };
}

export default async function StudioDashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const user = await requireGirl();
  const girlId = user.girl_id!;
  const data = await getDashboardData(girlId);

  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  const dayLabel = DAY_CS[pragueDayOfWeek()];
  const dateStr = `${dayLabel} ${now.getDate()}. ${MON_CS[now.getMonth()]}`;

  return (
    <div className="sf-dashboard">
      {/* Hero photo */}
      <div className="sf-hero">
        {data.photo ? (
          <img src={data.photo} alt={data.name} className="sf-hero-img" />
        ) : (
          <div className="sf-hero-placeholder">📷</div>
        )}
        <div className="sf-hero-overlay">
          <h1 className="sf-hero-name">{data.name}{data.age ? `, ${data.age}` : ''}</h1>
        </div>
      </div>

      {/* Stats row */}
      <div className="sf-stats">
        <div className="sf-stat">
          <span className="sf-stat-num">{data.todayBookings}</span>
          <span className="sf-stat-label">Dnes rezervací</span>
        </div>
        <div className="sf-stat">
          <span className="sf-stat-num">{data.reviewAvg > 0 ? `${data.reviewAvg} ★` : '—'}</span>
          <span className="sf-stat-label">Hodnocení</span>
        </div>
        <div className="sf-stat">
          <span className="sf-stat-num">{data.reviewCount}</span>
          <span className="sf-stat-label">Recenzí</span>
        </div>
      </div>

      {/* Today's shift */}
      <div className="sf-shift">
        <div className="sf-shift-date">{dateStr}</div>
        <div className="sf-shift-status">
          <span className={`sf-dot ${data.shift.online ? 'sf-dot-on' : 'sf-dot-off'}`} />
          <span>{data.shift.online ? 'Online' : 'Volno'}</span>
          {data.shift.time && <span className="sf-shift-time">{data.shift.time}</span>}
        </div>
      </div>

      {/* Body info */}
      <div className="sf-body">
        {data.height && <span className="sf-body-tag">{data.height} cm</span>}
        {data.weight && <span className="sf-body-tag">{data.weight} kg</span>}
        {data.bust && <span className="sf-body-tag">Prsa {data.bust}</span>}
        {data.eyes && <span className="sf-body-tag">Oči {data.eyes}</span>}
        {data.hair && <span className="sf-body-tag">Vlasy {data.hair}</span>}
      </div>
    </div>
  );
}
