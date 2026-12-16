# TASK: Kalendar default view = Den (ne Tyden) + filtr jen pracujici

## Popis
Kalendar `/booking/calendar` ma defaultne zobrazovat DENNI view misto tydenni.
V dennim view zobrazit POUZE divky ktere dnes pracuji (isWorking === true).

## Analyza

### Aktualni stav
- Soubor: `app/booking/calendar/page.tsx`, radek 58
- Aktualni logika:
  ```ts
  const view = params.view === 'day' ? 'day' : params.view === 'week' ? 'week' : (isMobile ? 'day' : 'week');
  ```
- Na mobilu uz je default `'day'`, na desktopu je default `'week'`
- Vsechny divky (vcetne nepracujicich) se posilaji do `CalendarDayView` a `CalendarMobileList`

### Komponenty
- `CalendarDayView` (radek 99): iteruje pres `girls` prop — zobrazuje VSECHNY predane divky
- `CalendarMobileList` (radek 15): iteruje pres `girls` prop — zobrazuje VSECHNY (ale skryva ty bez bookings)

## Plan implementace

### Zmena 1: Default view na 'day' (radek 58)
**Soubor:** `app/booking/calendar/page.tsx`  
**Radek:** 58

Zmenit z:
```ts
const view = params.view === 'day' ? 'day' : params.view === 'week' ? 'week' : (isMobile ? 'day' : 'week');
```

Na:
```ts
const view = params.view === 'day' ? 'day' : params.view === 'week' ? 'week' : 'day';
```

Vysledek: Default je vzdycky `'day'`, uzivatel muze explicitne prepnout na `'week'` pres toggle.

### Zmena 2: Filtrovat divky v day view (za radek 108)
**Soubor:** `app/booking/calendar/page.tsx`  
**Za radek:** 108 (za `const stats = computeDayStats(dayBookings, girls);`)

Pridat:
```ts
// In day view, show only girls who are working today
const dayGirls = girls.filter(g => g.isWorking);
```

### Zmena 3: Pouzit `dayGirls` misto `girls` v day view renderingu
**Soubor:** `app/booking/calendar/page.tsx`

Na radku 209 zmenit:
```tsx
<CalendarDayView
  girls={girls}        // <-- zmenit na dayGirls
```

Na:
```tsx
<CalendarDayView
  girls={dayGirls}     // jen pracujici
```

Na radku 216 zmenit:
```tsx
<CalendarMobileList
  girls={girls}        // <-- zmenit na dayGirls
```

Na:
```tsx
<CalendarMobileList
  girls={dayGirls}     // jen pracujici
```

### POZOR — stats zustavaji z `girls` (vsechny)
`computeDayStats(dayBookings, girls)` na radku 108 musi zustat s `girls` (ne `dayGirls`), protoze stats ukazuji celkovy prehled (kolik pracuje, kolik celkem). Stats bar radek 192 ukazuje `stats.workingGirls` — to je pocitano z `isWorking` uvnitr `computeDayStats`, takze to bude spravne i bez zmeny.

## Shrnutí zmen

| Soubor | Radek | Zmena |
|--------|-------|-------|
| `app/booking/calendar/page.tsx` | 58 | Default `'week'` -> `'day'` |
| `app/booking/calendar/page.tsx` | ~109 | Pridat `const dayGirls = girls.filter(g => g.isWorking)` |
| `app/booking/calendar/page.tsx` | ~209 | `girls={girls}` -> `girls={dayGirls}` v CalendarDayView |
| `app/booking/calendar/page.tsx` | ~216 | `girls={girls}` -> `girls={dayGirls}` v CalendarMobileList |

## Rizika
- Zadna — zmena je ciste v page.tsx, komponenty zustavi beze zmeny
- Week view neni ovlivnen (pouziva `girls` beze zmeny)
- Pokud zadna divka nepracuje, CalendarDayView bude prazdny — to je spravne chovani
