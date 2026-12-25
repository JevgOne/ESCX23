# QA Report — Studio dashboard day navigation

**Datum:** 2026-12-18
**Kontrolor:** KONTROLOR
**Task:** #14

---

## Build

**BUILD: OK** — `npx next build` → ✓ Compiled successfully in 5.5s. Žádné chyby.

---

## Kontrola 1: ?day param → getGirlDayBookings()

**Řádky 238–247:**
```ts
const maxDayStr = addDays(todayStr, 7);
const dayStr = parseDateParam(sp.day, todayStr, maxDayStr);
...
getGirlDayBookings(user.girl_id, dayStr)
```

`sp.day` z `searchParams` je zpracován přes `parseDateParam` a výsledný `dayStr` předán do `getGirlDayBookings`. Stejně tak `getGirlShift` a `getGirlDayPoints` používají `dayStr`. ✓

---

## Kontrola 2: Prev/next šipky jako `<a>` tagy (Server Component)

**Řádky 348–361:**
```tsx
{isToday ? (
  <span className="day-nav-btn day-nav-disabled">‹</span>
) : (
  <a href={prevDay === todayStr ? '/studio/dashboard' : `/studio/dashboard?day=${prevDay}`} className="day-nav-btn">‹</a>
)}
...
{isMaxDay ? (
  <span className="day-nav-btn day-nav-disabled">›</span>
) : (
  <a href={`/studio/dashboard?day=${nextDay}`} className="day-nav-btn">›</a>
)}
```

Aktivní šipky jsou `<a href>` — žádný `onClick`, žádný JS. ✓
Disabled šipky jsou `<span>` bez href. ✓

---

## Kontrola 3: Žádná navigace do minulosti (prev disabled pro dnešek)

**Server guard v `parseDateParam` (řádek 205):**
```ts
if (dateStr < today) return today;
```

**UI guard (řádek 348):**
```tsx
{isToday ? (
  <span className="day-nav-btn day-nav-disabled">‹</span>  // <span>, žádný href
) : (
  <a href="...">‹</a>
)}
```

**CSS (řádek 160):**
```css
.day-nav-disabled { opacity: 0.25; cursor: default; pointer-events: none; }
```

Na dnešním dnu je prev šipka `<span>` s `pointer-events: none` → neklikatelná. Server guard navíc clampuje na today. Dvojitá ochrana. ✓

**Bonus — prev link na zítřek:** Pokud prevDay === todayStr (tj. jsme na zítřku), href je `/studio/dashboard` bez ?day param — čistá URL pro dnešek. ✓

---

## Kontrola 4: Max 7 dní dopředu (next disabled po 7. dni)

**Výpočet (řádky 238–241):**
```ts
const maxDayStr = addDays(todayStr, 7);
const dayStr = parseDateParam(sp.day, todayStr, maxDayStr);
const isMaxDay = dayStr === maxDayStr;
```

**UI guard (řádek 357):**
```tsx
{isMaxDay ? (
  <span className="day-nav-btn day-nav-disabled">›</span>  // <span>, žádný href
) : (
  <a href={`/studio/dashboard?day=${nextDay}`} className="day-nav-btn">›</a>
)}
```

Na maxDay (today+7) je next šipka `<span>` neklikatelná. Server guard v parseDateParam clampuje. ✓

---

## Kontrola 5: Default na dnešek — chybí ?day nebo nevalidní

**`parseDateParam` (řádky 202–207):**
```ts
if (!dateStr) return today;                              // chybí
if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return today; // nevalidní formát
if (dateStr < today) return today;                       // minulost
if (dateStr > maxDay) return maxDay;                     // přes limit
return dateStr;
```

Všechny edge cases pokryty. ✓

---

## Kontrola 6: Detail linky zachovávají &day= param

**Booking list (řádek 442):**
```tsx
href={`/studio/dashboard?detail=${b.id}${isToday ? '' : `&day=${dayStr}`}`}
```
→ Dnes: `?detail=123` / Jiný den: `?detail=123&day=2026-12-20` ✓

**Active booking highlight (řádek 400):**
```tsx
href={`/studio/dashboard?detail=${activeBooking.id}${isToday ? '' : `&day=${dayStr}`}`}
```
✓

**Back link z detailu (řádek 286):**
```tsx
href={`/studio/dashboard${isToday ? '' : `?day=${dayStr}`}`}
```
✓

Všechny detail linky zachovávají `day` param. ✓

---

## Kontrola 7: UI labels se mění podle dne

**`formatNavLabel` (řádky 218–224):**
```ts
function formatNavLabel(dayStr: string, todayStr: string): string {
  const diff = daysBetween(todayStr, dayStr);
  const dateLabel = `${d.getDate()}. ${d.getMonth() + 1}.`;
  if (diff === 0) return `Dnes, ${dateLabel}`;
  if (diff === 1) return `Zitra, ${dateLabel}`;
  return `${CZECH_DAYS[d.getDay()]} ${dateLabel}`;
}
```

Použito v `.day-nav-label` (řádek 356): `{formatNavLabel(dayStr, todayStr)}` ✓

| Den | Label |
|---|---|
| Dnes (diff=0) | `Dnes, 18. 12.` |
| Zítřek (diff=1) | `Zitra, 19. 12.` |
| Ostatní | `Patek 20. 12.` |

Sekce label (řádek 420): `Dnesni rezervace (N)` vs `Rezervace (N)` ✓
Empty state (řádek 428): `Na dnes nemas zadne bookings.` vs `Na tento den nemas zadne bookings.` ✓
Shift off text (řádek 383): `Dnes nemas smenu` vs `Zadna smena` ✓

---

## Závěr

**QA PROŠLO.** Všech 8 bodů splněno bez výhrad.

- ?day param zpracován a předán do queries ✓
- Šipky jsou `<a>` tagy bez JS, disabled jsou `<span>` ✓
- Prev disabled na dnešku (UI + server guard + pointer-events: none) ✓
- Next disabled na maxDay (today+7, UI + server guard) ✓
- Default na dnešek pro chybějící/nevalidní ?day ✓
- Detail linky zachovávají &day= param ✓
- UI labels: formatNavLabel (Dnes/Zitra/název dne), sekce label, empty state, shift text ✓
- Build OK ✓
