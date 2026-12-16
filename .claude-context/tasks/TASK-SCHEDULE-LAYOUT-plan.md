# TASK: Rozvrh layout — odstranit shift group nadpisy

**Date:** 2026-10-13
**Request:** Uživatel chce na `/rozvrh` odstranit labely "Ranní směna" / "Odpolední směna" (a další). Chce dívky zobrazit "normálně vedle sebe" — nejprve ty s ranní směnou (10:00-16:00), pak odpolední (16:30-22:30), ale BEZ oddělujících nadpisů.

---

## ANALÝZA — Současný stav

### Soubor: `app/[locale]/rozvrh/page.tsx`

**Komponenta `ShiftGroupedGrid` (řádky 251–307)** seskupuje dívky do skupin podle `shiftCategory`:
- `morning` → "Ranní směna" / "Morning shift"
- `afternoon` → "Odpolední směna" / "Afternoon shift"
- `allday` → "Celodenní směna"
- `allevening` → "Celovečerní směna"
- `night` → "Noční směna"
- `escort` → "Escort"

Každá skupina má:
- `<h2 class="rozvrh-group-heading">` s labelem a počtem (badge)
- `<GirlCardGrid>` s kartičkami

**Důležité:** Řádky 267–271 — pokud má jen JEDNA skupina dívky, renderuje se flat grid bez nadpisů. Problém nastává, když jsou 2+ skupiny.

### CSS: `app/globals.css` (řádky 5877–5888)
```css
.rozvrh-shift-group { margin-bottom: 32px; }
.rozvrh-group-heading { display: flex; align-items: center; gap: 8px; ... }
```

### Řazení dívek
Dívky z `getGirlsForDay()` přicházejí s `shiftCategory` z `classifyShift()` v `lib/utils.ts`. Řazení: morning → afternoon → allday → allevening → night → escort.

---

## PLÁN IMPLEMENTACE

### Krok 1: Zrušit `ShiftGroupedGrid`, nahradit flat gridem se správným řazením

**Soubor:** `app/[locale]/rozvrh/page.tsx`

**Změna na řádcích 226–228:**
```tsx
// STARÉ:
{girls.length > 0 ? (
  <ShiftGroupedGrid girls={girls} locale={locale} />
) : (
  <EmptyState message={NO_ONE[locale] ?? NO_ONE.cs} />
)}

// NOVÉ:
{girls.length > 0 ? (
  <GirlCardGrid girls={sortByShift(girls)} priorityCount={4} />
) : (
  <EmptyState message={NO_ONE[locale] ?? NO_ONE.cs} />
)}
```

### Krok 2: Přidat helper `sortByShift` (ve stejném souboru)

```tsx
const SHIFT_ORDER: Record<ShiftCategory, number> = {
  morning: 0,
  afternoon: 1,
  allday: 2,
  allevening: 3,
  night: 4,
};

function sortByShift(girls: GirlCard[]): GirlCard[] {
  return [...girls].sort((a, b) => {
    // Escort girls always last
    if (a.girlType === 'escort_only' && b.girlType !== 'escort_only') return 1;
    if (b.girlType === 'escort_only' && a.girlType !== 'escort_only') return -1;
    // Sort by shift category
    const aOrder = a.shiftCategory ? SHIFT_ORDER[a.shiftCategory] ?? 99 : 99;
    const bOrder = b.shiftCategory ? SHIFT_ORDER[b.shiftCategory] ?? 99 : 99;
    return aOrder - bOrder;
  });
}
```

### Krok 3: Smazat nepoužívaný kód

Odstranit z `app/[locale]/rozvrh/page.tsx`:
- Konstantu `GROUP_ORDER` (řádek 237)
- Konstantu `GROUP_LABELS` (řádky 239–245)
- Konstantu `ESCORT_GROUP_LABEL` (řádky 247–249)
- Celou funkci `ShiftGroupedGrid` (řádky 251–307)

### Krok 4: Vyčistit CSS (volitelné)

Odstranit z `app/globals.css` (řádky 5876–5888):
```css
.rozvrh-shift-group { ... }
.rozvrh-group-heading { ... }
.rozvrh-group-count { ... }
.rozvrh-moon { ... }
```
Tyto třídy se po změně nikde nepoužívají.

---

## CO SE NEZMĚNÍ

- `ShiftCategory` typ a `classifyShift()` v `lib/utils.ts` — zůstanou, protože je používají i jiné stránky (GirlCard moon badge, admin schedules)
- `getGirlsForDay()` — zůstane beze změny, stále vrací `shiftCategory` pro každou dívku
- GirlCard komponenta — stále zobrazuje čas směny na kartičce (např. "Dnes 10:00 — 16:00")
- DayTabs a LocationFilter — beze změny

## VIZUÁLNÍ VÝSLEDEK

**Před:** 
```
=== Ranní směna (1) ===
[Kim 10:00-16:00]

=== Odpolední směna (1) ===  
[Katy 16:30-22:30]
```

**Po:**
```
[Kim 10:00-16:00] [Katy 16:30-22:30]
```

Dívky ve standardní `girls-grid` (CSS grid, 4 sloupce desktop / 2 mobile), seřazené: ranní → odpolední → celodenní → celovečerní → noční → escort. Bez nadpisů, bez dělicích čar.

---

## SOUBORY K EDITACI

| Soubor | Změna |
|--------|-------|
| `app/[locale]/rozvrh/page.tsx` | Nahradit `ShiftGroupedGrid` za `sortByShift` + flat `GirlCardGrid`, smazat staré konstanty/funkci |
| `app/globals.css` | Smazat `.rozvrh-shift-group`, `.rozvrh-group-heading`, `.rozvrh-group-count`, `.rozvrh-moon` (4 pravidla) |

## RIZIKA

- **Žádná** — čistě vizuální změna, žádná logika se nemění
- Moon badge na kartičkách zůstane (je v `GirlCard` komponentě, ne v rozvrh page)
- Řazení je zaručeno helperem `sortByShift`
