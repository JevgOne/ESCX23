import { requireGirl } from '@/lib/auth';
import { pragueDateISO } from '@/lib/utils';
import { db } from '@/lib/db';
import { getSchedulesForGirl, getActiveLocations } from '@/lib/queries';
import { safeDecrypt } from '@/lib/crypto';
import { submitShiftRequest, cancelShiftRequest, getSeniorityStatus, getShiftCapacity } from './actions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DAY_LABELS = ['Pondeli', 'Utery', 'Streda', 'Ctvrtek', 'Patek', 'Sobota', 'Nedele'];
const DAY_SHORT = ['Po', 'Ut', 'St', 'Ct', 'Pa', 'So', 'Ne'];

const SHIFT_PRESETS = [
  { type: 'morning', label: 'Ranni', time: '10:00 - 16:00' },
  { type: 'afternoon', label: 'Odpoledni', time: '16:30 - 22:30' },
  { type: 'fullday', label: 'Cely den', time: '10:00 - 22:00' },
] as const;

function getMonday(date: Date): string {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatDateShort(dateStr: string): string {
  const d = new Date(dateStr);
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

export default async function StudioSmenyPage() {
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const today = pragueDateISO();
  const nowPrague = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));

  const thisMonday = getMonday(nowPrague);
  const nextMonday = addDays(thisMonday, 7);

  const [schedules, locations, shiftRes, seniority, girlTypeRes] = await Promise.all([
    getSchedulesForGirl(girlId),
    getActiveLocations(),
    db.execute({
      sql: `SELECT * FROM shift_requests WHERE girl_id = ? AND week_start IN (?, ?) ORDER BY week_start, day_of_week`,
      args: [girlId, thisMonday, nextMonday],
    }),
    getSeniorityStatus(girlId, nextMonday),
    db.execute({ sql: 'SELECT girl_type FROM girls WHERE id = ? LIMIT 1', args: [girlId] }),
  ]);

  const girlType = String(girlTypeRes.rows[0]?.girl_type ?? 'apartment');
  const isEscort = girlType === 'escort_only';

  type ShiftRow = { id: number; weekStart: string; dayOfWeek: number; shiftType: string; status: string; startTime: string; endTime: string; locationId: number | null; rejectReason: string | null };
  const shiftMap = new Map<string, ShiftRow>();
  for (const r of shiftRes.rows) {
    const key = `${r.week_start}_${r.day_of_week}`;
    shiftMap.set(key, {
      id: Number(r.id),
      weekStart: String(r.week_start),
      dayOfWeek: Number(r.day_of_week),
      shiftType: String(r.shift_type),
      status: String(r.status),
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      locationId: r.location_id ? Number(r.location_id) : null,
      rejectReason: r.reject_reason_encrypted ? safeDecrypt(String(r.reject_reason_encrypted)) : (r.reject_reason ? String(r.reject_reason) : null),
    });
  }

  const weeks = [
    { label: 'Tento tyden', monday: thisMonday },
    { label: 'Pristi tyden', monday: nextMonday },
  ];

  function countActiveShifts(monday: string): number {
    let count = 0;
    for (let d = 0; d < 7; d++) {
      const shift = shiftMap.get(`${monday}_${d}`);
      if (shift && (shift.status === 'pending' || shift.status === 'approved')) count++;
    }
    return count;
  }

  const defaultLocationId = locations.find(l => l.isPrimary)?.id ?? locations[0]?.id ?? null;

  const [capacityThisWeek, capacityNextWeek] = await Promise.all([
    getShiftCapacity(thisMonday, defaultLocationId),
    getShiftCapacity(nextMonday, defaultLocationId),
  ]);
  const capacityMap: Record<string, Record<number, { morning: { taken: number; max: number }; afternoon: { taken: number; max: number } }>> = {
    [thisMonday]: capacityThisWeek,
    [nextMonday]: capacityNextWeek,
  };

  const schedMap: Record<number, { from: string; to: string }> = {};
  for (const s of schedules) {
    const d = Number(s.day_of_week);
    if (s.is_active) {
      schedMap[d] = {
        from: s.start_time ? String(s.start_time).substring(0, 5) : '10:00',
        to: s.end_time ? String(s.end_time).substring(0, 5) : '22:00',
      };
    }
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        .shift-status-banner {
          padding: 14px 18px;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 600;
          margin-bottom: 20px;
        }
        .shift-status-banner.ok {
          background: rgba(34,197,94,0.1);
          border: 1px solid rgba(34,197,94,0.3);
          color: #86efac;
        }
        .shift-status-banner.warn {
          background: rgba(251,191,36,0.1);
          border: 1px solid rgba(251,191,36,0.3);
          color: #fde68a;
        }

        .shift-week-title {
          font-size: 14px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: var(--coral);
          margin-bottom: 12px;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .shift-week-count {
          font-size: 11px;
          font-weight: 500;
          padding: 2px 8px;
          border-radius: 999px;
          background: var(--bg-elev);
          color: var(--dim);
        }

        .shift-grid {
          display: grid;
          grid-template-columns: repeat(7, 1fr);
          gap: 8px;
          margin-bottom: 24px;
        }

        .shift-day {
          background: var(--bg-elev);
          border: 1px solid var(--line);
          border-radius: 12px;
          padding: 10px 6px;
          text-align: center;
          display: flex;
          flex-direction: column;
          gap: 6px;
          align-items: center;
        }
        .shift-day.past {
          opacity: 0.3;
          pointer-events: none;
        }
        .shift-day-label {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          color: var(--dim);
        }
        .shift-day-date {
          font-size: 11px;
          color: var(--muted);
          font-family: ui-monospace, monospace;
        }

        .shift-btn {
          display: block;
          width: 100%;
          padding: 6px 2px;
          border-radius: 8px;
          font-size: 10px;
          font-weight: 600;
          text-align: center;
          border: 1px solid var(--line);
          background: var(--bg-elev);
          color: var(--muted);
          cursor: pointer;
          transition: all 0.15s;
        }
        .shift-btn:hover {
          border-color: var(--coral);
          color: var(--text);
        }

        .shift-badge {
          display: inline-block;
          padding: 4px 8px;
          border-radius: 6px;
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .shift-badge.pending {
          background: rgba(251,191,36,0.15);
          color: #fbbf24;
          border: 1px solid rgba(251,191,36,0.3);
        }
        .shift-badge.approved {
          background: rgba(34,197,94,0.15);
          color: #22c55e;
          border: 1px solid rgba(34,197,94,0.3);
        }
        .shift-badge.rejected {
          background: rgba(239,68,68,0.15);
          color: #ef4444;
          border: 1px solid rgba(239,68,68,0.3);
        }

        .shift-type-label {
          font-size: 10px;
          color: var(--dim);
          margin-top: 2px;
        }

        .shift-cancel-btn {
          background: none;
          border: 1px solid rgba(239,68,68,0.3);
          color: rgba(239,68,68,0.8);
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 9px;
          font-weight: 600;
          cursor: pointer;
          margin-top: 4px;
        }
        .shift-cancel-btn:hover {
          background: rgba(239,68,68,0.1);
        }

        .shift-loc-select {
          margin-bottom: 20px;
        }
        .shift-loc-select label {
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--dim);
          display: block;
          margin-bottom: 6px;
        }
        .shift-loc-pills {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .shift-loc-pill {
          padding: 8px 14px;
          border-radius: 8px;
          border: 1px solid var(--line);
          background: var(--bg-elev);
          color: var(--muted);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s;
        }
        .shift-loc-pill:hover {
          border-color: var(--coral);
          color: var(--text);
        }
        .shift-loc-pill.active {
          background: linear-gradient(135deg, var(--coral), #d63384);
          border-color: transparent;
          color: #fff;
        }

        .shift-current-schedule {
          margin-top: 8px;
        }
        .shift-current-title {
          font-size: 12px;
          font-weight: 600;
          color: var(--dim);
          margin-bottom: 8px;
        }

        .shift-select-form {
          display: flex;
          gap: 4px;
          flex-direction: column;
          align-items: center;
        }

        @media (max-width: 640px) {
          .shift-grid {
            grid-template-columns: repeat(7, 1fr);
            gap: 4px;
          }
          .shift-day {
            padding: 8px 3px;
            border-radius: 8px;
          }
          .shift-day-label { font-size: 9px; }
          .shift-day-date { font-size: 9px; }
          .shift-btn { font-size: 9px; padding: 5px 1px; }
          .shift-badge { font-size: 8px; padding: 3px 5px; }
          .shift-type-label { font-size: 8px; }
          .shift-cancel-btn { font-size: 8px; padding: 2px 6px; }
          .shift-seniority-banner { font-size: 12px; padding: 10px 14px; }
        }

        .shift-seniority-banner {
          padding: 14px 18px;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 600;
          margin-bottom: 20px;
        }
        .shift-seniority-banner.locked {
          background: rgba(148,163,184,0.1);
          border: 1px solid rgba(148,163,184,0.3);
          color: #94a3b8;
        }
        .shift-seniority-banner.open {
          background: rgba(34,197,94,0.1);
          border: 1px solid rgba(34,197,94,0.3);
          color: #86efac;
        }

        .shift-btn.full {
          opacity: 0.35;
          cursor: not-allowed;
          pointer-events: none;
          border-color: rgba(239,68,68,0.2);
        }
        .shift-cap {
          display: inline;
          font-size: 9px;
          font-weight: 500;
          opacity: 0.7;
        }
        .shift-cap.cap-full {
          color: #ef4444;
          opacity: 1;
        }
        .shift-cap.cap-last {
          color: #fbbf24;
          opacity: 1;
        }

        .studio-content-inner { padding: 16px 20px; }
        .studio-readonly-card {
          background: var(--bg-elev);
          border: 1px solid var(--line);
          border-radius: 12px;
          overflow: hidden;
        }
        .studio-readonly-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 10px 14px;
          border-bottom: 1px solid var(--line);
        }
        .studio-readonly-row:last-child { border-bottom: none; }
        .studio-readonly-label {
          font-size: 13px;
          font-weight: 600;
          color: var(--text);
        }
        .studio-readonly-value {
          font-size: 13px;
          color: var(--muted);
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .studio-sched-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          display: inline-block;
        }
        .studio-sched-dot.dot-on { background: var(--green); }
        .studio-sched-dot.dot-off { background: var(--dim); }
      `}} />

      <div className="studio-content-inner">
        {!isEscort && locations.length > 1 && (
          <div className="shift-loc-select">
            <label>Pobocka</label>
            <div className="shift-loc-pills">
              {locations.map(loc => (
                <a
                  key={loc.id}
                  href={`/studio/smeny?loc=${loc.id}`}
                  className={`shift-loc-pill${loc.id === defaultLocationId ? ' active' : ''}`}
                >
                  {loc.displayName}
                </a>
              ))}
            </div>
          </div>
        )}
        {isEscort && (
          <div className="shift-status-banner ok" style={{ marginBottom: '20px' }}>
            Escort — zadej vlastni casy pro kazdy den. Pobocku nevybiras.
          </div>
        )}

        {seniority.rank > 0 && !seniority.isOpen && (
          <div className="shift-seniority-banner locked">
            Cekas na vyber senior kolezyne (seniorita #{seniority.rank}/{seniority.totalGirls})
            {seniority.opensAt && (() => {
              const opensDate = new Date(seniority.opensAt);
              const h = opensDate.getHours().toString().padStart(2, '0');
              const m = opensDate.getMinutes().toString().padStart(2, '0');
              return <span> — otevre se v {h}:{m}</span>;
            })()}
          </div>
        )}
        {seniority.rank > 0 && seniority.isOpen && (
          <div className="shift-seniority-banner open">
            Tvuj vyber je otevreny! (seniorita #{seniority.rank}/{seniority.totalGirls})
          </div>
        )}

        {weeks.map(week => {
          const activeCount = countActiveShifts(week.monday);
          const isMinMet = activeCount >= 2;
          const isNextWeek = week.monday === nextMonday;
          const isLocked = isNextWeek && !seniority.isOpen;

          return (
            <div key={week.monday}>
              <div className={`shift-status-banner ${isMinMet ? 'ok' : 'warn'}`}>
                {isMinMet
                  ? `Minimum splneno (${activeCount} smen)`
                  : `Zbyva vybrat ${2 - activeCount} ${2 - activeCount === 1 ? 'smenu' : 'smeny'} tento tyden`
                }
              </div>

              <div className="shift-week-title">
                {week.label}
                <span className="shift-week-count">{activeCount}/7</span>
              </div>

              <div className="shift-grid">
                {DAY_LABELS.map((dayLabel, i) => {
                  const dateStr = addDays(week.monday, i);
                  const isPast = dateStr <= today;
                  const key = `${week.monday}_${i}`;
                  const existing = shiftMap.get(key);
                  const isDayDisabled = isPast || isLocked;

                  return (
                    <div key={i} className={`shift-day${isDayDisabled ? ' past' : ''}`}>
                      <span className="shift-day-label">{DAY_SHORT[i]}</span>
                      <span className="shift-day-date">{formatDateShort(dateStr)}</span>

                      {existing ? (
                        <>
                          <span className={`shift-badge ${existing.status}`}>
                            {existing.status === 'pending' && 'Ceka'}
                            {existing.status === 'approved' && 'OK'}
                            {existing.status === 'rejected' && 'Zamitnuto'}
                          </span>
                          <span className="shift-type-label">
                            {existing.shiftType === 'custom' && `${existing.startTime}-${existing.endTime}`}
                            {existing.shiftType === 'morning' && 'Ranni'}
                            {existing.shiftType === 'afternoon' && 'Odpoledni'}
                            {existing.shiftType === 'fullday' && 'Cely den'}
                          </span>
                          {existing.status === 'pending' && !isLocked && (
                            <form action={cancelShiftRequest}>
                              <input type="hidden" name="request_id" value={existing.id} />
                              <button type="submit" className="shift-cancel-btn">Zrusit</button>
                            </form>
                          )}
                          {existing.status === 'rejected' && existing.rejectReason && (
                            <span className="shift-type-label" style={{ color: '#ef4444' }}>
                              {existing.rejectReason}
                            </span>
                          )}
                        </>
                      ) : !isDayDisabled ? (
                        isEscort ? (
                          <form action={submitShiftRequest} className="shift-select-form">
                            <input type="hidden" name="shift_type" value="custom" />
                            <input type="hidden" name="day_of_week" value={i} />
                            <input type="hidden" name="week_start" value={week.monday} />
                            <label style={{ fontSize: '9px', color: 'var(--dim)' }}>
                              Od
                              <input type="time" name="start_time" defaultValue="12:00" min="08:00" max="23:00" step={1800} style={{ width: '100%', padding: '4px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--bg-elev)', color: 'var(--text)', fontSize: '10px' }} />
                            </label>
                            <label style={{ fontSize: '9px', color: 'var(--dim)' }}>
                              Do
                              <input type="time" name="end_time" defaultValue="20:00" min="10:00" max="23:59" step={1800} style={{ width: '100%', padding: '4px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--bg-elev)', color: 'var(--text)', fontSize: '10px' }} />
                            </label>
                            <button type="submit" className="shift-btn">OK</button>
                          </form>
                        ) : (
                        <div className="shift-select-form">
                          {SHIFT_PRESETS.map(preset => {
                            const cap = capacityMap[week.monday]?.[i];
                            let isFull = false;
                            let capacityLabel = '';
                            if (cap) {
                              if (preset.type === 'morning') {
                                isFull = cap.morning.taken >= cap.morning.max;
                                capacityLabel = `${cap.morning.taken}/${cap.morning.max}`;
                              } else if (preset.type === 'afternoon') {
                                isFull = cap.afternoon.taken >= cap.afternoon.max;
                                capacityLabel = `${cap.afternoon.taken}/${cap.afternoon.max}`;
                              } else if (preset.type === 'fullday') {
                                isFull = cap.morning.taken >= cap.morning.max || cap.afternoon.taken >= cap.afternoon.max;
                                const morningLabel = `${cap.morning.taken}/${cap.morning.max}`;
                                const afternoonLabel = `${cap.afternoon.taken}/${cap.afternoon.max}`;
                                capacityLabel = morningLabel === afternoonLabel ? morningLabel : `${morningLabel}+${afternoonLabel}`;
                              }
                            }

                            return (
                              <form key={preset.type} action={submitShiftRequest}>
                                <input type="hidden" name="shift_type" value={preset.type} />
                                <input type="hidden" name="day_of_week" value={i} />
                                <input type="hidden" name="week_start" value={week.monday} />
                                <input type="hidden" name="location_id" value={defaultLocationId ?? ''} />
                                <button
                                  type="submit"
                                  className={`shift-btn${isFull ? ' full' : ''}`}
                                  disabled={isFull}
                                  title={isFull ? 'Plna smena' : `${preset.label} (${capacityLabel})`}
                                >
                                  {preset.label}
                                  {capacityLabel && <span className={`shift-cap${isFull ? ' cap-full' : cap && (preset.type === 'fullday' ? (cap.morning.max - cap.morning.taken <= 1 || cap.afternoon.max - cap.afternoon.taken <= 1) : (preset.type === 'morning' ? cap.morning.max - cap.morning.taken <= 1 : cap.afternoon.max - cap.afternoon.taken <= 1)) ? ' cap-last' : ''}`}> ({capacityLabel})</span>}
                                </button>
                              </form>
                            );
                          })}
                        </div>
                        )
                      ) : (
                        <span className="shift-type-label">—</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        <div className="shift-current-schedule">
          <div className="shift-current-title">Aktualni schvaleny rozvrh</div>
          <div className="studio-readonly-card">
            {DAY_LABELS.map((dayLbl, i) => {
              const s = schedMap[i];
              return (
                <div key={i} className="studio-readonly-row">
                  <span className="studio-readonly-label">{dayLbl}</span>
                  <span className="studio-readonly-value">
                    {s ? (
                      <>
                        <span className="studio-sched-dot dot-on" />
                        {s.from} — {s.to}
                      </>
                    ) : (
                      <>
                        <span className="studio-sched-dot dot-off" />
                        Volno
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
