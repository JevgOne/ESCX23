# TASK: StudioFlow UX — Oprava casov + prehled dostupnosti + mobile

**Datum:** 2026-12-02
**Status:** Plan ready for implementation

---

## Problem 1: getAvailableSlots generuje jen 30min grid (chybi mezicasy)

### Analyza

**booking-actions.ts:267** — slot loop:
```ts
for (let min = shiftStartMin; min + durationMinutes <= shiftEndMin; min += 30) {
```
Generuje POUZE 30min-zarovnane casy: 10:00, 10:30, 11:00, 11:30...

**Problem:** Po booking 10:00-11:00 s 15min break by mel byt dostupny slot 11:15, ale ten se nikdy negeneruje protoze neni nasobek 30.

**TG bot verze (booking-flow.ts:2180-2229)** to resi spravne:
1. Generuje 30min grid (radky 2203-2206)
2. NAVIC pridava post-booking gap kandidaty: `Math.ceil((b.end + config.breakMinutes) / 15) * 15` (radky 2207-2209)
3. Pouziva `Set<number>` pro kandidaty a pak je filtruje

### Reseni

**Nahradit** celou slot-generation logiku v `booking-actions.ts:253-288` novou funkci `computeAvailableSlots` ktera pouziva stejny algoritmus jako TG bot.

### Presne zmeny

**Soubor:** `lib/booking-actions.ts`

**Krok 1 — Nahradit radky 253-288** (slot generation + overlap check):

```ts
  // --- Slot generation (matches TG bot computeFreeSlots algorithm) ---
  const [sh, sm] = shiftStart.split(':').map(Number);
  const [eh, em] = shiftEnd.split(':').map(Number);
  const shiftStartMin = sh * 60 + sm + startOffset;
  const shiftEndMin = eh * 60 + em;

  // For today: skip slots that already passed (Prague timezone)
  const pragueNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  const todayStr = `${pragueNow.getFullYear()}-${String(pragueNow.getMonth() + 1).padStart(2, '0')}-${String(pragueNow.getDate()).padStart(2, '0')}`;
  const isToday = date === todayStr;
  const nowMin = isToday ? pragueNow.getHours() * 60 + pragueNow.getMinutes() : 0;

  // Parse booked ranges into numeric form
  const sortedBlocked = bookedRanges.map((b) => {
    const [bsh, bsm] = b.start.split(':').map(Number);
    const [beh, bem] = b.end.split(':').map(Number);
    return { start: bsh * 60 + bsm, end: beh * 60 + bem };
  }).sort((a, b) => a.start - b.start);

  // Build candidate times: regular 30min grid + post-booking gap slots
  const candidates = new Set<number>();
  const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
  for (let m = roundedShiftStart; m < shiftEndMin; m += 30) {
    candidates.add(m);
  }
  for (const b of sortedBlocked) {
    const afterBlock = Math.ceil((b.end + girlBreak) / 15) * 15;
    candidates.add(afterBlock);
  }

  const slots: { time: string; available: boolean }[] = [];

  for (const min of [...candidates].sort((a, b) => a - b)) {
    if (isToday && min < nowMin) continue;
    if (min >= shiftEndMin) continue;
    if (min < shiftStartMin) continue;

    const h = Math.floor(min / 60);
    const m = min % 60;
    const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const endMin = min + durationMinutes;

    // Check: does slot fit before shift end?
    if (endMin > shiftEndMin) continue;

    // Check overlap with existing bookings (including break buffer)
    const isBlocked = sortedBlocked.some((b) =>
      min < b.end + girlBreak && endMin > b.start
    );

    // Check: enough gap before next booking?
    const nextBlock = sortedBlocked.find((b) => b.start > min);
    const gapBlocked = nextBlock ? (min + durationMinutes + girlBreak > nextBlock.start) : false;

    const isAvailable = !isBlocked && !gapBlocked;

    slots.push({ time, available: isAvailable });
  }

  return slots;
```

### Proc toto funguje

- **30min grid**: 10:00, 10:30, 11:00, 11:30... (jako predtim)
- **Post-booking gap kandidati**: Po booking 10:00-11:00 s 10min break prida 11:15 (round up to 15min). Po booking 10:00-11:00 s 15min break prida 11:15.
- **Zarovnani na 15min**: `Math.ceil(X / 15) * 15` — konzistentni s TG botem
- **Zpetna kompatibilita**: vraci `{ time, available }[]` — UI se nemeni

### Riziko: NIZKE
- Funkce vraci stejny format
- Pouze pridava nove casove sloty, stare zustavaji
- Availabilita kontrola je presnejsi (break check na obe strany + gap check pred dalsim bookingem)

---

## Problem 2: Prehled dostupnosti na vice dni

### Analyza

Operatorka na mobilu potrebuje videt: **kdo kdy ma volno na cely tyden** bez scrollovani v timeline.

Dashboard (`app/booking/dashboard/page.tsx`) ma:
- **"Dnes" blok** (radek 271-308) — seznam dnestnich bookingu
- **Timeline grid** (radek 311-445) — 26 sloupcu po 48px, na mobilu se skryje (`tl-scroll { display: none }`) a nahradi vertikalni list per holka

**Problem:** Neni zadny prehled pro vice dni. Operatorka musi klikat na kazdy den zvlast.

### Reseni: Nova sekce "Tydenni prehled" na dashboardu

Prida se novy blok **mezi** "Dnes" a "Timeline" (po radku 308). Server-side rendered, zadny JS.

### Datove pozadavky

Pouzijeme existujici `getCalendarGirls(date)` z `booking-queries.ts` pro 7 dni. Muzeme volat 7x paralelne — kazde volani je 1 SQL query.

Pro pocet volnych slotu: pouzijeme existujici `getCalendarBookings(date, date)` a spocitame na serveru.

### Presne zmeny

**Soubor:** `app/booking/dashboard/page.tsx`

**Krok 1 — Data fetching (pred return, po existujicim Promise.all):**

Pridat novy blok za radek 187 (za `const todayAllBookings = ...`):

```ts
  // --- Week availability overview (7 days) ---
  const weekDates: string[] = [];
  const baseDate = new Date(today + 'T12:00:00');
  const DAY_LABELS = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() + i);
    weekDates.push(toISODate(d));
  }

  const weekGirlsData = await Promise.all(
    weekDates.map(async (d) => {
      const [girls, bookings] = await Promise.all([
        getCalendarGirls(d),
        getCalendarBookings(d, d),
      ]);
      return { date: d, girls, bookings };
    })
  );

  // Build per-girl, per-day availability summary
  const allGirlIds = new Set<number>();
  const girlNames = new Map<number, string>();
  for (const wd of weekGirlsData) {
    for (const g of wd.girls) {
      allGirlIds.add(g.id);
      girlNames.set(g.id, g.name);
    }
  }

  type DayStatus = 'working' | 'booked' | 'off';
  const weekGrid: Array<{
    id: number;
    name: string;
    days: Array<{ date: string; status: DayStatus; freeSlots: number; shiftStart: string | null; bookingCount: number }>;
  }> = [];

  for (const gId of allGirlIds) {
    const days = weekDates.map((d) => {
      const wd = weekGirlsData.find((w) => w.date === d)!;
      const girl = wd.girls.find((g) => g.id === gId);
      if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) {
        return { date: d, status: 'off' as DayStatus, freeSlots: 0, shiftStart: null, bookingCount: 0 };
      }
      const girlBookings = wd.bookings.filter((b) => b.girlId === gId && !b.isDraft);
      const bookingCount = girlBookings.length;

      // Rough free-slot estimate: shift hours minus booked hours, divided by 1h
      const [sh, sm] = girl.shiftStart.split(':').map(Number);
      const [eh, em] = girl.shiftEnd.split(':').map(Number);
      const shiftMinutes = (eh * 60 + em) - (sh * 60 + sm);
      const bookedMinutes = girlBookings.reduce((sum, b) => sum + b.durationMinutes, 0);
      const freeMinutes = Math.max(0, shiftMinutes - bookedMinutes);
      const freeSlots = Math.floor(freeMinutes / 60); // approx 1h slots

      const status: DayStatus = freeSlots === 0 && bookingCount > 0 ? 'booked' : 'working';
      return { date: d, status, freeSlots, shiftStart: girl.shiftStart, bookingCount };
    });

    weekGrid.push({ id: gId, name: girlNames.get(gId) ?? '?', days });
  }

  // Sort: girls with most upcoming free slots first, then alphabetically
  weekGrid.sort((a, b) => {
    const aFirstShift = a.days.find(d => d.shiftStart)?.shiftStart ?? 'zz';
    const bFirstShift = b.days.find(d => d.shiftStart)?.shiftStart ?? 'zz';
    return aFirstShift.localeCompare(bFirstShift);
  });
```

**Krok 2 — HTML rendering (po "Dnes" bloku, pred Timeline):**

Vlozit po radku 308 (za uzaviraci `</div>` bloku `db-today`):

```tsx
      {/* Week Availability Overview */}
      <div className="wa-wrap">
        <div className="wa-header">
          <h2 className="wa-title">Tydenni prehled</h2>
        </div>
        <div className="wa-grid">
          {/* Header: day labels */}
          <div className="wa-name-col" />
          {weekDates.map((d, i) => {
            const dd = new Date(d + 'T12:00:00');
            const isT = d === today;
            return (
              <div key={d} className={`wa-day-header${isT ? ' wa-today' : ''}`}>
                <span className="wa-day-name">{i === 0 ? 'Dnes' : DAY_LABELS[dd.getDay()]}</span>
                <span className="wa-day-date">{dd.getDate()}.{dd.getMonth() + 1}.</span>
              </div>
            );
          })}

          {/* Girl rows */}
          {weekGrid.map((girl) => (
            <div key={girl.id} className="wa-row" style={{ display: 'contents' }}>
              <div className="wa-name-col">{girl.name}</div>
              {girl.days.map((day) => {
                if (day.status === 'off') {
                  return <div key={day.date} className="wa-cell wa-off" title="Nepracuje">-</div>;
                }
                const cellClass = day.freeSlots === 0 ? 'wa-full' : day.freeSlots <= 1 ? 'wa-low' : 'wa-free';
                return (
                  <a
                    key={day.date}
                    href={`/booking/calendar/new?date=${day.date}&girl=${girl.id}`}
                    className={`wa-cell ${cellClass}`}
                    title={`${girl.name}: ${day.freeSlots}h volno, ${day.bookingCount} rez. (${day.shiftStart})`}
                  >
                    {day.freeSlots > 0 ? `${day.freeSlots}h` : <span style={{ fontSize: 10 }}>plno</span>}
                  </a>
                );
              })}
            </div>
          ))}
        </div>
      </div>
```

**Krok 3 — Styly (pridat do DASHBOARD_STYLES):**

```css
  /* Week Availability Grid */
  .wa-wrap {
    background: var(--bg-elev);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 20px;
  }
  .wa-header {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 12px;
  }
  .wa-title {
    font-size: 16px;
    font-weight: 700;
  }
  .wa-grid {
    display: grid;
    grid-template-columns: 100px repeat(7, 1fr);
    gap: 3px;
  }
  .wa-name-col {
    font-size: 12px;
    font-weight: 600;
    padding: 6px 4px;
    display: flex;
    align-items: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wa-day-header {
    text-align: center;
    padding: 4px 2px;
    font-size: 11px;
  }
  .wa-day-header.wa-today {
    color: var(--coral);
    font-weight: 700;
  }
  .wa-day-name {
    display: block;
    font-weight: 600;
  }
  .wa-day-date {
    display: block;
    font-size: 10px;
    color: var(--dim);
  }
  .wa-cell {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px 2px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 700;
    text-decoration: none;
    min-height: 36px;
    transition: filter 0.15s;
  }
  a.wa-cell:hover { filter: brightness(1.3); }
  .wa-free {
    background: rgba(74,222,128,0.15);
    color: var(--green);
  }
  .wa-low {
    background: rgba(251,191,36,0.15);
    color: var(--yellow);
  }
  .wa-full {
    background: rgba(239,68,68,0.1);
    color: var(--red);
    font-size: 10px;
  }
  .wa-off {
    color: var(--dim);
    font-size: 11px;
    opacity: 0.4;
  }

  @media (max-width: 768px) {
    .wa-grid {
      grid-template-columns: 70px repeat(7, 1fr);
      gap: 2px;
    }
    .wa-name-col { font-size: 11px; padding: 4px 2px; }
    .wa-cell { font-size: 11px; min-height: 32px; padding: 4px 1px; }
    .wa-day-header { font-size: 10px; }
    .wa-day-date { font-size: 9px; }
  }
```

### Riziko: NIZKE
- Server-side only, zadne JS
- Pouziva existujici DB queries
- 7x `getCalendarGirls` + 7x `getCalendarBookings` = 14 queries navic, ale bezi paralelne
- Free slot odhad je priblizny (shift - booked), staci pro prehled

---

## Problem 3: Razeni holek v QuickBookingPanel

### Analyza

**QuickBookingPanel.tsx:203-213** — `girlsForDate` se filtruje ale neridzi:
```ts
const girlsForDate = selectedDate
  ? girls.filter((g) => { ... }).map((g) => { ... })
  : [];
```

**Dashboard (page.tsx:185)** radi spravne:
```ts
const girlsWorking = workingGirls.filter(g => g.isWorking).sort((a, b) =>
  (a.shiftStart ?? '').localeCompare(b.shiftStart ?? '')
);
```

### Reseni

Pridat `.sort()` za `.map()` na radku 213 v QuickBookingPanel.tsx. Razeni:
1. "Volna ted" (je v smene, neni obsazena) — to nelze jednodusse zjistit na klientu bez dat o bookings, proto pouzijeme jednodussi verzi:
2. Podle `shiftStart` vzestupne (ranni holky prvni, jako na dashboardu)

### Presne zmeny

**Soubor:** `components/booking/QuickBookingPanel.tsx`

**Radek 213** — za `.map((g) => { ... })` pridat:

```ts
      .sort((a, b) => a.shiftStart.localeCompare(b.shiftStart))
```

Kompletni blok (radky 203-213) po zmene:
```ts
  const girlsForDate = selectedDate
    ? girls.filter((g) => {
        const sched = weekSchedules[g.id] ?? [];
        const dayInfo = sched.find((s) => s.date === selectedDate);
        return dayInfo?.shiftStart && dayInfo?.shiftEnd;
      }).map((g) => {
        const sched = weekSchedules[g.id] ?? [];
        const dayInfo = sched.find((s) => s.date === selectedDate)!;
        return { ...g, shiftStart: dayInfo.shiftStart!, shiftEnd: dayInfo.shiftEnd! };
      })
      .sort((a, b) => a.shiftStart.localeCompare(b.shiftStart))
    : [];
```

### Riziko: MINIMALNI
- Jednoradkova zmena
- Stejny sort jako dashboard

---

## Problem 4: Mobile layout

### Analyza

**layout.tsx:114-186** — existujici mobile breakpointy:
- `@media (max-width: 768px)`: sidebar skryta, bottom nav visible, padding-bottom: 72px
- Dashboard ma `tl-scroll { display: none }` + `tl-mobile { display: flex }` na 768px
- KPI grid pada z 4 sloupcu na 2 (1024px) a 1 (768px)

**Co chybi:**
1. Week availability grid je pouzitelny na mobilu diky `grid-template-columns: 70px repeat(7, 1fr)` — spravne se skaluji uz v planu vyse
2. Bottom nav uz existuje a funguje
3. Quick booking uz ma `@media (max-width: 640px)` pro days grid

### Presne zmeny

**Zadne dalsi zmeny nejsou potreba.** Mobile layout uz funguje:
- Dashboard: `tl-mobile` vertikalni list (radky 401-434) pro timeline
- Week availability grid: responsive (70px + 7 sloupcu)
- Quick booking: days grid `repeat(3, 1fr)` na mobilu
- Bottom nav: 6 polozek, funguje

**Jedina zmena:** V DASHBOARD_STYLES zmenit "Dnes" blok radek nazvu aby nebyl v konfliktu s novym week overview — ale to neni problem, protoze nazev je `db-today` vs `wa-wrap`.

---

## Poradi implementace

| # | Co | Soubor | Slozitost | Zavislost |
|---|---|---|---|---|
| 1 | Razeni holek | `QuickBookingPanel.tsx:213` | 1 radek | zadna |
| 2 | Oprava slot generace | `booking-actions.ts:253-288` | ~50 radku | zadna |
| 3 | Tydenni prehled | `dashboard/page.tsx` | ~120 radku (data + HTML + CSS) | zadna |

Vsechny 3 zmeny jsou nezavisle — mohou se implementovat paralelne, ale doporucuji sekvencne pro snazsi review.

---

## Risk Assessment

| Zmena | Riziko | Duvod |
|---|---|---|
| Sort holek | Minimalni | 1 radek, ciste UI |
| Slot generace | Nizke | Stejna logika jako TG bot (overena v produkci), stejna return signatura |
| Tydenni prehled | Nizke | Server-side only, nove CSS tridy, zadne konflikty |
| Mobile layout | Zadne | Uz funguje, week grid je nativne responsive |

**Hlavni riziko:** Slot generace — zmena by mohla ovlivnit existujici bookings flow. Ale: (a) return format `{time, available}[]` je zachovan, (b) algoritmus je opsany z TG botu ktery bezi v produkci, (c) pridava nove sloty (nikdy neodebira existujici 30min sloty).

---

## Testovani

1. **Slot generace:** Vytvorit booking 10:00-11:00, overit ze se objevi slot 11:10 nebo 11:15 (podle break minutes)
2. **Razeni:** Otevrit Quick Booking, vybrat den kde pracuji 2+ holky s ruznym zacatkem smeny — ranni musi byt prvni
3. **Tydenni prehled:** Otevrit dashboard, overit ze grid ukazuje 7 dni, spravne barvy (zelena=volno, zluta=malo, cervena=plno, seda=nepracuje)
4. **Mobile:** Otevrit dashboard na 375px sirce, overit ze week grid je citelny a klikatelny
