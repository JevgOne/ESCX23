# QA Report — Task #1: Kalendář default view = Den

**Datum:** 2026-10-17  
**Soubor:** `app/booking/calendar/page.tsx`  
**Status:** SCHVALEN

---

## 1. Build

```
npx next build
✓ Compiled successfully in 5.5s
✓ TypeScript OK
✓ Generating static pages (383/383)
```

Build prošel bez chyb ani varování.

---

## 2. Default view = 'day'

**Řádek 58:**
```ts
const view = params.view === 'day' ? 'day' : params.view === 'week' ? 'week' : 'day';
```

- Pokud není URL param `?view=...`: fallback = `'day'` — SPRÁVNĚ
- `?view=day` → `'day'`
- `?view=week` → `'week'`
- Jakákoli jiná hodnota → `'day'`

**Výsledek: OK**

---

## 3. Filtrování workingGirls v day view

**Řádek 108:**
```ts
const workingGirls = girls.filter((g) => g.isWorking);
```

- `isWorking` typován v `lib/booking-queries.ts:21`
- Vypočítán na řádku 118: `isWorking: shiftStart !== null && shiftEnd !== null`
- `CalendarDayView` (řádek 209) dostává `girls={workingGirls}` — SPRÁVNĚ
- `CalendarMobileList` (řádek 216) dostává `girls={workingGirls}` — SPRÁVNĚ
- Dívky bez směny nejsou zobrazeny

**Výsledek: OK**

---

## 4. Stats bar — počítá ze všech girls (ne jen workingGirls)

**Řádek 109:**
```ts
const stats = computeDayStats(dayBookings, girls);
```

Stats bar dostává `girls` (všechny), nikoli `workingGirls` — SPRÁVNĚ, celkový počet není filtrován.

Stats bar zobrazuje (řádky 186–204):
- `stats.totalBookings` — všechny rezervace dne
- `stats.workingGirls` — počet pracujících (z `girls`, ne z `workingGirls`)
- `stats.pending` — čekající na potvrzení
- `stats.confirmed` — potvrzené

**Výsledek: OK**

---

## 5. Regrese

- Week view: `CalendarWeekView` (řádek 223) stále dostává `girls` (všechny) — správné chování zachováno
- URL toggle tlačítka (Den/Týden, řádky 145–156) fungují správně, zachovávají `?date=` param

---

## Závěr

Všechny 3 požadavky splněny:
1. Default view = `'day'` — ANO
2. Day view zobrazuje jen pracující dívky — ANO  
3. Stats bar počítá ze všech girls — ANO

Build: PASS, TypeScript: PASS, žádné regrese.
