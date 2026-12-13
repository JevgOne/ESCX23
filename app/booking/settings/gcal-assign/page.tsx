/**
 * STUDIOFLOW — Assign Google Calendar to a girl
 * Server-side page: fetches calendars, assigns via server action.
 */

import { redirect } from 'next/navigation';
import { requireBookingAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSharedAccessToken, listCalendars } from '@/lib/gcal';

export const dynamic = 'force-dynamic';

async function assignCalendar(formData: FormData) {
  'use server';
  await requireBookingAdmin();
  const girlId = Number(formData.get('girlId'));
  const calendarId = String(formData.get('calendarId') || '');
  if (!girlId || !calendarId) redirect('/booking/settings?gcal=error');

  await db.execute({
    sql: `UPDATE girls SET gcal_calendar_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    args: [calendarId, girlId],
  });

  redirect('/booking/settings?gcal=assigned');
}

const STYLES = `
.ga-wrap { max-width: 520px; }
.ga-section {
  background: var(--bg-elev);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 16px;
}
.ga-head {
  display: flex; align-items: center; gap: 8px;
  margin-bottom: 4px;
}
.ga-title { font-size: 16px; font-weight: 700; }
.ga-girl { color: var(--coral); }
.ga-sub {
  font-size: 13px; color: var(--muted); margin-bottom: 16px;
}
.ga-list { display: flex; flex-direction: column; gap: 6px; }
.ga-item {
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  transition: border-color 0.15s;
}
.ga-item:hover { border-color: rgba(242,125,141,0.3); }
.ga-info { min-width: 0; flex: 1; }
.ga-name {
  font-size: 13px; font-weight: 600;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ga-id {
  font-size: 11px; color: var(--dim);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ga-primary {
  display: inline-block; margin-top: 2px;
  font-size: 10px; font-weight: 700; text-transform: uppercase;
  color: var(--coral);
}
.ga-btn {
  flex-shrink: 0;
  padding: 6px 14px;
  background: var(--coral); color: #fff;
  border: none; border-radius: 6px;
  font-size: 12px; font-weight: 700;
  cursor: pointer; font-family: inherit;
  transition: background 0.15s;
}
.ga-btn:hover { background: #e06a7a; }
.ga-back {
  display: inline-flex; align-items: center; gap: 4px;
  margin-top: 16px;
  font-size: 13px; font-weight: 600;
  color: var(--muted); text-decoration: none;
}
.ga-back:hover { color: var(--text); }
.ga-error {
  padding: 14px 16px;
  background: rgba(239, 68, 68, 0.08);
  border: 1px solid rgba(239, 68, 68, 0.2);
  border-radius: 8px;
  color: #fca5a5; font-size: 13px;
}
`;

export default async function GcalAssignPage({
  searchParams,
}: {
  searchParams: Promise<{ girl_id?: string }>;
}) {
  await requireBookingAdmin();
  const { girl_id } = await searchParams;
  const girlId = Number(girl_id);

  if (!girlId) {
    redirect('/booking/settings');
  }

  const girlResult = await db.execute({
    sql: `SELECT name FROM girls WHERE id = ?`,
    args: [girlId],
  });
  const girlName = girlResult.rows[0]?.name ? String(girlResult.rows[0].name) : `#${girlId}`;

  const shared = await getSharedAccessToken();
  if (!shared) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
        <div className="ga-wrap">
          <div className="ga-section">
            <div className="ga-title">Prirazeni kalendare</div>
            <div className="ga-error" style={{ marginTop: 12 }}>
              Google ucet neni propojen. Nejdriv propoj Google ucet v nastaveni.
            </div>
          </div>
          <a href="/booking/settings" className="ga-back">Zpet na nastaveni</a>
        </div>
      </>
    );
  }

  let calendars: { id: string; summary: string; primary: boolean }[] = [];
  let error = '';
  try {
    calendars = await listCalendars(shared.token);
  } catch (e) {
    error = String(e);
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      <div className="ga-wrap">
        <div className="ga-section">
          <div className="ga-head">
            <span className="ga-title">Prirazeni kalendare</span>
          </div>
          <div className="ga-sub">
            Vyber kalendar pro <span className="ga-girl">{girlName}</span>
          </div>

          {error ? (
            <div className="ga-error">{error}</div>
          ) : calendars.length === 0 ? (
            <div className="ga-error">Zadne kalendare nenalezeny v Google uctu.</div>
          ) : (
            <div className="ga-list">
              {calendars.map((cal) => (
                <div key={cal.id} className="ga-item">
                  <div className="ga-info">
                    <div className="ga-name">{cal.summary}</div>
                    <div className="ga-id">{cal.id}</div>
                    {cal.primary && <span className="ga-primary">Hlavni kalendar</span>}
                  </div>
                  <form action={assignCalendar}>
                    <input type="hidden" name="girlId" value={girlId} />
                    <input type="hidden" name="calendarId" value={cal.id} />
                    <button type="submit" className="ga-btn">Prirazit</button>
                  </form>
                </div>
              ))}
            </div>
          )}
        </div>

        <a href="/booking/settings" className="ga-back">Zpet na nastaveni</a>
      </div>
    </>
  );
}
