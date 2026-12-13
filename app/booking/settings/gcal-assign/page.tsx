/**
 * STUDIOFLOW — Assign Google Calendar to a girl
 * Server-side page: fetches calendars, shows them, assigns via server action.
 */

import { redirect } from 'next/navigation';
import { requireBookingAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSharedAccessToken, listCalendars } from '@/lib/gcal';

export const dynamic = 'force-dynamic';

async function assignCalendar(formData: FormData) {
  'use server';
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
  .gcal-assign {
    max-width: 480px;
  }
  .gcal-assign h2 {
    font-size: 18px;
    font-weight: 700;
    margin-bottom: 4px;
  }
  .gcal-assign .subtitle {
    font-size: 13px;
    color: var(--muted);
    margin-bottom: 24px;
  }
  .gcal-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .gcal-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: var(--bg-elev);
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .gcal-item-info {
    min-width: 0;
  }
  .gcal-item-name {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gcal-item-id {
    font-size: 11px;
    color: var(--dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gcal-item-primary {
    font-size: 10px;
    color: var(--coral);
    font-weight: 700;
  }
  .gcal-assign-btn {
    flex-shrink: 0;
    padding: 6px 14px;
    background: var(--coral);
    color: #fff;
    border: none;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
  }
  .gcal-assign-btn:hover {
    background: #e06a7a;
  }
  .gcal-back {
    display: inline-block;
    margin-top: 20px;
    font-size: 13px;
    color: var(--muted);
    text-decoration: none;
  }
  .gcal-back:hover { color: var(--text); }
  .gcal-error {
    padding: 16px;
    background: rgba(239, 68, 68, 0.1);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: 10px;
    color: #fca5a5;
    font-size: 13px;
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

  // Get girl name
  const girlResult = await db.execute({
    sql: `SELECT name FROM girls WHERE id = ?`,
    args: [girlId],
  });
  const girlName = girlResult.rows[0]?.name ? String(girlResult.rows[0].name) : `#${girlId}`;

  // Get shared token
  const shared = await getSharedAccessToken();
  if (!shared) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
        <div className="gcal-assign">
          <h2>Prirazeni kalendare</h2>
          <div className="gcal-error">
            Google ucet neni propojen. Nejdriv propoj Google ucet v nastaveni.
          </div>
          <a href="/booking/settings" className="gcal-back">Zpet na nastaveni</a>
        </div>
      </>
    );
  }

  // Fetch calendars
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
      <div className="gcal-assign">
        <h2>Prirazeni kalendare — {girlName}</h2>
        <div className="subtitle">Vyber kalendar ktery se bude synchronizovat s rozvrhem teto divky.</div>

        {error ? (
          <div className="gcal-error">{error}</div>
        ) : calendars.length === 0 ? (
          <div className="gcal-error">Zadne kalendare nenalezeny v Google uctu.</div>
        ) : (
          <div className="gcal-list">
            {calendars.map((cal) => (
              <div key={cal.id} className="gcal-item">
                <div className="gcal-item-info">
                  <div className="gcal-item-name">{cal.summary}</div>
                  <div className="gcal-item-id">{cal.id}</div>
                  {cal.primary && <span className="gcal-item-primary">Hlavni kalendar</span>}
                </div>
                <form action={assignCalendar}>
                  <input type="hidden" name="girlId" value={girlId} />
                  <input type="hidden" name="calendarId" value={cal.id} />
                  <button type="submit" className="gcal-assign-btn">Prirazit</button>
                </form>
              </div>
            ))}
          </div>
        )}

        <a href="/booking/settings" className="gcal-back">Zpet na nastaveni</a>
      </div>
    </>
  );
}
