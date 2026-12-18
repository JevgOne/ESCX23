import { Link } from '@/i18n/navigation';
import type { WeekDaySchedule } from '@/lib/queries';

interface ProfilWeekScheduleProps {
  days: WeekDaySchedule[];
  locale: string;
}

const LABEL: Record<string, string> = {
  cs: 'Tento týden',
  en: 'This week',
  de: 'Diese Woche',
  uk: 'Цього тижня',
};

const LINK_LABEL: Record<string, string> = {
  cs: 'Celý rozvrh',
  en: 'Full schedule',
  de: 'Vollständiger Zeitplan',
  uk: 'Повний розклад',
};

const DAY_NAMES: Record<string, string[]> = {
  cs: ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'],
  en: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
  de: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
  uk: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'],
};

export default function ProfilWeekSchedule({ days, locale }: ProfilWeekScheduleProps) {
  if (days.length === 0) return null;
  const allOff = days.every(d => d.isOff && !d.isEscort);
  if (allOff) return null;

  const dayNames = DAY_NAMES[locale] ?? DAY_NAMES.en;

  return (
    <div className="profile-mini-block">
      <div className="profile-mini-label-row">
        <span className="profile-mini-label">{LABEL[locale] ?? 'This week'}</span>
        <Link href="/rozvrh" className="profile-mini-action">{LINK_LABEL[locale] ?? 'Full schedule'} →</Link>
      </div>
      <div className="ws7">
        {days.map((d) => (
          <div key={d.date} className={`ws7-d${d.isToday ? ' ws7-now' : ''}${d.isOff && !d.isEscort ? ' ws7-off' : ''}${d.isEscort ? ' ws7-escort' : ''}`}>
            <span className="ws7-label">{dayNames[d.dayOfWeek]}</span>
            {(!d.isOff || d.isEscort) && <span className="ws7-dot" style={d.isEscort ? { background: '#a855f7', boxShadow: '0 0 6px rgba(168,85,247,0.5)' } : undefined} />}
            {d.isEscort ? (
              <span className="ws7-t" style={{ color: '#c084fc', fontSize: '10px' }}>Escort</span>
            ) : !d.isOff ? (
              <>
                <span className="ws7-t">{d.from}–{d.to}</span>
                {d.location && (
                  <span className="ws7-loc">
                    <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    {d.location.replace(/,\s*Praha\s*\d+/i, '')}
                  </span>
                )}
              </>
            ) : (
              <span className="ws7-t ws7-t-off">—</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
