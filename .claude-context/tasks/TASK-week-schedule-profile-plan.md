# TASK: Kompaktní týdenní rozvrh na profilu dívky

## Problém
Klient na profilu vidí jen dnešní status (pracuje teď / začíná v 18:00 / nepracuje). Aby zjistil, kdy dívka pracuje zítra nebo přes víkend, musí jít na /rozvrh a projít každý den zvlášť. To je zbytečná friction.

## Cíl
Přidat na profil kompaktní 7-dní widget (dnes + 6 dní dopředu), který na jednom řádku ukáže, kdy dívka pracuje v celém týdnu.

---

## 1. Nová query: `getGirlWeekSchedule(girlId: number)`

**Soubor:** `lib/queries.ts`  
**Umístění:** Za existující `getGirlScheduleForToday()` (řádek ~1816)

### Logika
Funkce musí pro 7 dní (dnes + 6) zjistit:
1. Default rozvrh z `girl_schedules` pro daný `day_of_week`
2. Override z `schedule_exceptions` pro konkrétní datum
3. Merge: exception `unavailable` → volno, `custom_hours` → přepsat čas

### Implementace — 7 single-row queries vs 1 bulk query

**Doporučení: 1 bulk query** — 7 dní se dá vyřešit jedním SQL dotazem s JOIN na všechny day_of_week najednou + WHERE exception date IN (7 dat). Ale SQL bude komplikovaný. Alternativa:

**Přístup A (jednodušší, 2 queries):**
```ts
export interface WeekDaySchedule {
  date: string;        // YYYY-MM-DD
  dayOfWeek: number;   // Mon=0..Sun=6
  shiftFrom: string | null;  // displayTime formát (HH:MM)
  shiftTo: string | null;
  status: 'working' | 'later' | 'off';
  locationName: string | null;
}

export async function getGirlWeekSchedule(girlId: number): Promise<WeekDaySchedule[]> {
  const today = pragueDateISO();
  const now = formatPragueTime();
  
  // Generuj 7 dní: today .. today+6
  const days: { date: string; dow: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(today + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const dow = pragueDayOfWeek(d);
    days.push({ date: iso, dow });
  }
  
  // Query 1: Všechny default rozvrhy dívky (max 7 řádků, 1 per day_of_week)
  const defaults = await db.execute({
    sql: `SELECT day_of_week, start_time, end_time, location_id, l.display_name AS location_name
          FROM girl_schedules gs
          LEFT JOIN locations l ON l.id = gs.location_id
          WHERE gs.girl_id = ? AND gs.is_active = 1
            AND (gs.effective_from IS NULL OR gs.effective_from <= ?)
          ORDER BY gs.day_of_week, gs.effective_from DESC NULLS LAST`,
    args: [girlId, today],
  });
  
  // Query 2: Exceptions pro těchto 7 dní
  const dateList = days.map(d => d.date);
  const exceptions = await db.execute({
    sql: `SELECT date, exception_type, start_time, end_time
          FROM schedule_exceptions
          WHERE girl_id = ? AND date IN (${dateList.map(() => '?').join(',')})`,
    args: [girlId, ...dateList],
  });
  
  // Merge: pro každý den najdi default + exception override
  // ... (viz implementační detail níže)
}
```

**Pozor na ROW_NUMBER() pattern** — existující queries používají `ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST)` pro výběr nejnovějšího platného rozvrhu. Nová query to musí udělat per day_of_week:

```sql
SELECT day_of_week, start_time, end_time, location_id
FROM (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY day_of_week 
    ORDER BY effective_from DESC NULLS LAST
  ) AS rn
  FROM girl_schedules 
  WHERE girl_id = ? AND is_active = 1
    AND (effective_from IS NULL OR effective_from <= ?)
) sub
WHERE rn = 1
```

Toto vrátí max 7 řádků (1 per aktivní den). Exceptions query vrátí max 7 řádků. Celkem 2 DB calls, velmi efektivní.

### Status logika
- **Dnes (i=0):** Použít `isWithinShift()` / `isBeforeShift()` z `lib/utils.ts` → `working` / `later` / `off`
- **Budoucí dny (i>0):** Pokud má směnu → `later`, jinak `off` (nelze být `working` v budoucnosti)
- **Exception `unavailable`** → vždy `off`
- **Exception `custom_hours`** → přepsat start/end time

### Return type
```ts
WeekDaySchedule[] // vždy 7 prvků, index 0 = dnes
```

---

## 2. Nová komponenta: `ProfilWeekSchedule`

**Soubor:** `components/profil/ProfilWeekSchedule.tsx` (nový)  
**Typ:** Server Component (žádný `'use client'`)

### Props
```ts
interface ProfilWeekScheduleProps {
  schedule: WeekDaySchedule[];  // 7 dní
  locale: string;
  girlSlug?: string;  // pro link na /rozvrh
}
```

### Vizuální design — kompaktní řádkový widget

Styl shodný s ostatními "profile-mini-block" sekcemi (jako pricing). Horizontální strip 7 buněk.

```
📅 Rozvrh                                  Celý rozvrh →
┌────┬────┬────┬────┬────┬────┬────┐
│ Dne│ Út │ St │ Čt │ Pá │ So │ Ne │
│10-22│ — │14-02│10-22│10-02│ — │ — │
│ 🟢 │    │ 🟡 │ 🟡 │ 🟡 │    │    │
└────┴────┴────┴────┴────┴────┴────┘
```

### HTML struktura
```tsx
<div className="profile-mini-block">
  <div className="profile-mini-label-row">
    <span className="profile-mini-label">{LABEL[locale]}</span>
    <Link href="/rozvrh" className="profile-mini-action">{FULL_LINK[locale]} →</Link>
  </div>
  <div className="profile-week-strip">
    {schedule.map((day, i) => (
      <div key={day.date} className={`week-day-cell ${day.status !== 'off' ? 'week-day-active' : ''} ${i === 0 ? 'week-day-today' : ''}`}>
        <span className="week-day-name">{dayNameShort}</span>
        {day.shiftFrom && day.shiftTo ? (
          <span className="week-day-time">{day.shiftFrom}–{displayTime(day.shiftTo)}</span>
        ) : (
          <span className="week-day-off">—</span>
        )}
        {i === 0 && day.status === 'working' && <span className="week-day-dot week-day-dot-live" />}
        {day.status === 'later' && <span className="week-day-dot week-day-dot-later" />}
      </div>
    ))}
  </div>
</div>
```

### Lokalizace
```ts
const LABEL: Record<string, string> = {
  cs: 'Rozvrh', en: 'Schedule', de: 'Zeitplan', uk: 'Розклад'
};
const FULL_LINK: Record<string, string> = {
  cs: 'Celý rozvrh', en: 'Full schedule', de: 'Gesamtplan', uk: 'Повний розклад'
};
const DAY_NAMES: Record<string, string[]> = {
  cs: ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  de: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
  uk: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'],
};
```

**Pozn.:** Dny se vypisují od dnešního dne, ne od pondělí. Tj. pokud je dnes středa, pořadí bude: St, Čt, Pá, So, Ne, Po, Út. To je intuitivnější — klient vidí "kdy pracuje od teď".

---

## 3. CSS styly

**Soubor:** `app/globals.css`  
**Umístění:** Za `.pricing-rows` sekci (kolem řádku 10700)

```css
/* ── Week schedule strip (profile) ── */
.profile-week-strip {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-top: 8px;
}

.week-day-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 6px 2px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  min-width: 0;
  position: relative;
}

.week-day-today {
  border-color: var(--color-coral);
  background: rgba(242, 125, 141, 0.08);
}

.week-day-active {
  background: rgba(34, 197, 94, 0.06);
}

.week-day-today.week-day-active {
  background: rgba(242, 125, 141, 0.1);
}

.week-day-name {
  font-size: 0.65rem;
  font-weight: 600;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.5);
  letter-spacing: 0.03em;
}

.week-day-today .week-day-name {
  color: var(--color-coral);
}

.week-day-time {
  font-size: 0.6rem;
  color: rgba(255, 255, 255, 0.7);
  margin-top: 2px;
  white-space: nowrap;
}

.week-day-off {
  font-size: 0.65rem;
  color: rgba(255, 255, 255, 0.2);
  margin-top: 2px;
}

.week-day-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  margin-top: 3px;
}

.week-day-dot-live {
  background: var(--color-green);
  box-shadow: 0 0 4px var(--color-green);
  animation: pulse-green 2s ease-in-out infinite;
}

.week-day-dot-later {
  background: #f59e0b; /* amber — same as "later" indicator elsewhere */
}

/* Mobile: slightly tighter */
@media (max-width: 640px) {
  .profile-week-strip {
    gap: 3px;
  }
  .week-day-cell {
    padding: 4px 1px;
  }
  .week-day-time {
    font-size: 0.55rem;
  }
}
```

### Barevný systém (konzistence s profilem)
- Dnešek: coral border (shodné s profilem)
- Pracuje teď: zelený pulsující dot (shodný s `pulse-green` animací)
- Přijde později: amber dot (shodný se `profile-meta-later`)
- Volno: poloprůhledný dash (—)
- Aktivní den (má směnu): jemné zelené pozadí

---

## 4. Integrace do profilu

### 4a. `app/[locale]/profil/[slug]/page.tsx`

**Import nové query:**
```ts
import { ..., getGirlWeekSchedule } from '@/lib/queries';
```

**Přidat do Promise.all** (řádek ~174):
```ts
const [..., weekSchedule] = await Promise.all([
  ...,
  girlRaw ? getGirlWeekSchedule(Number(girlRaw.id)).catch(() => []) : Promise.resolve([]),
]);
```

**Předat do ProfilDetails** novou prop `weekSchedule`:
```tsx
<ProfilDetails
  ...
  weekSchedule={weekSchedule}
/>
```

### 4b. `components/profil/ProfilDetails.tsx`

**Import:**
```ts
import ProfilWeekSchedule from './ProfilWeekSchedule';
import type { WeekDaySchedule } from '@/lib/queries';
```

**Přidat prop do interface:**
```ts
interface ProfilDetailsProps {
  ...
  weekSchedule?: WeekDaySchedule[];
}
```

**Render** — umístit **ZA** status/meta line a **PŘED** stat hero (řádek ~320). Důvod: schedule logicky patří k "kdy pracuje" info, ne ke službám/cenám.

```tsx
{/* Week schedule mini-strip */}
{weekSchedule && weekSchedule.length > 0 && (
  <ProfilWeekSchedule schedule={weekSchedule} locale={locale} girlSlug={String(girl.slug ?? '')} />
)}
```

**Alternativní umístění:** Za pricing (řádek 511), jako poslední mini-block. Záleží na preferenci uživatele — oba mají smysl. Doporučuji PŘED pricing, protože "kdy pracuje" je důležitější info než ceník.

---

## 5. Cross-midnight shifts

**Kritický edge case.** Dívky pracující přes půlnoc mají `end_time` v +24h formátu (např. `26:00` = 02:00 ráno).

**Řešení:**
- Pro buňku daného dne zobrazit `displayTime()` formát: `22:00–02:00`
- Neřešit overlap do dalšího dne v mini-widgetu — to řeší /rozvrh
- `displayTime()` z `lib/utils.ts` už konverzi +24h → normální čas dělá

---

## 6. Performance

- 2 extra DB queries na profil page (defaults + exceptions) — obě velmi lehké (max 7+7 řádků)
- Přidává se do existujícího `Promise.all`, takže paralelně s ostatními queries
- Žádný nový network request na klientovi (Server Component)
- Stránka je `force-dynamic`, takže žádný cache problém

---

## 7. Bez JS funkčnost (pravidlo z CLAUDE.md)

Widget je čistě serverově renderovaný HTML. Žádný JavaScript potřeba. Link "Celý rozvrh →" je standardní `<a>` tag.

---

## 8. Souhrn souborů ke změně

| Soubor | Akce |
|--------|------|
| `lib/queries.ts` | Přidat `WeekDaySchedule` interface + `getGirlWeekSchedule()` funkci |
| `components/profil/ProfilWeekSchedule.tsx` | **Nový** — Server Component |
| `components/profil/ProfilDetails.tsx` | Přidat import + prop + render |
| `app/[locale]/profil/[slug]/page.tsx` | Přidat import + query call + prop passing |
| `app/globals.css` | Přidat `.profile-week-strip` a `.week-day-*` styly |

---

## 9. Akceptační kritéria

1. Na profilu dívky se zobrazí 7-dní strip s rozvrhem
2. Dnes = zvýrazněný coral border, aktivní pracuje = zelený dot
3. Budoucí dny se směnou ukazují čas (HH:MM–HH:MM)
4. Dny bez směny ukazují "—"
5. Cross-midnight směny zobrazují správně (22:00–02:00, ne 22:00–26:00)
6. Exception `unavailable` = den se zobrazí jako volno
7. Exception `custom_hours` = přepsaný čas
8. Widget funguje bez JS
9. Link "Celý rozvrh →" naviguje na /rozvrh
10. Mobilní zobrazení je kompaktní a čitelné
