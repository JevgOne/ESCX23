import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getGirlById } from '@/lib/queries';
import { db } from '@/lib/db';
import { setTodayOff, setEscortDay, removeEscortDay } from '@/app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions';
import AdminTopbar from '@/components/admin/AdminTopbar';

export const dynamic = 'force-dynamic';

export default async function AdminDenEditPage({
  params,
}: {
  params: Promise<{ locale: string; id: string; date: string }>;
}) {
  const { locale, id, date } = await params;
  setRequestLocale(locale);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();

  const girl = await getGirlById(Number(id));
  if (!girl) notFound();

  const girlId = Number(girl.id);
  const girlName = String(girl.name);

  const [year, mon, day] = date.split('-');
  const dateLabel = `${Number(day)}. ${Number(mon)}. ${year}`;

  // Fetch current exception for this date
  const exRes = await db.execute({
    sql: `SELECT exception_type FROM schedule_exceptions WHERE girl_id = ? AND date = ? LIMIT 1`,
    args: [girlId, date],
  });
  const currentException = exRes.rows[0]?.exception_type ? String(exRes.rows[0].exception_type) : null;

  return (
    <>
      <AdminTopbar title={`${girlName} — ${dateLabel}`} />

      <div className="schedule-page">
        <div className="schedule-back-row">
          <a
            href={`/${locale}/admin/divky/${girlId}/dostupnost`}
            className="schedule-back-link"
          >
            ← Zpět na dostupnost
          </a>
        </div>

        <div style={{ background: 'var(--color-bg-card)', border: '1px solid var(--color-line-mid)', borderRadius: '16px', padding: '24px', maxWidth: '480px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '8px' }}>Override pro {dateLabel}</h2>
          <p style={{ fontSize: '14px', color: 'var(--color-text-muted)', marginBottom: '20px' }}>
            Aktuální stav: <strong>{currentException === 'escort' ? 'Escort' : currentException === 'unavailable' ? 'Volno' : currentException === 'custom_hours' ? 'Vlastní hodiny' : 'Výchozí rozvrh'}</strong>
          </p>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            {currentException === 'escort' ? (
              <form action={removeEscortDay}>
                <input type="hidden" name="girl_id" value={girlId} />
                <input type="hidden" name="date" value={date} />
                <button type="submit" className="today-btn today-btn-danger">
                  Zrušit escort
                </button>
              </form>
            ) : (
              <form action={setEscortDay}>
                <input type="hidden" name="girl_id" value={girlId} />
                <input type="hidden" name="date" value={date} />
                <button type="submit" className="today-btn today-btn-escort">
                  Nastavit Escort
                </button>
              </form>
            )}

            <form action={setTodayOff}>
              <input type="hidden" name="girl_id" value={girlId} />
              <input type="hidden" name="date" value={date} />
              <button type="submit" className="today-btn today-btn-danger">
                Volno
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
