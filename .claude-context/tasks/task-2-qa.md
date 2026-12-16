# QA Report — Task #2: Mobile layout pro operátorku

**Datum:** 2026-09-19  
**Kontrolor:** kontrolor  
**Typ kontroly:** Reverzní kontrola (zadání vs. výsledek) + Debug

---

## TypeScript / Build

- **TypeScript:** PASS — 0 chyb v produkčním kódu (3 chyby v e2e/tests/ — nesouvisí s task #2)
- **Build:** FAIL — LibsqlError: URL_INVALID (prázdné TURSO_URL env var) — NESOUVISÍ s task #2, je to infrastrukturní problém prostředí bez .env.production.local

---

## Reverzní kontrola — bod po bodu

### 1. Hamburger menu v topbaru (app/booking/layout.tsx)
- ✅ Checkbox toggle pattern implementován (`<input type="checkbox" id="sf-sidebar-toggle">`)
- ✅ Na mobilu (≤768px) se zobrazí hamburger (`display: none` → `display: flex`)
- ✅ Klik otevře sidebar jako overlay (`.sf-sidebar-overlay` + `.sf-sidebar-toggle-input:checked ~ ...`)
- ✅ Sidebar checkbox selector funguje správně

### 2. Bottom navigace (app/booking/layout.tsx)
- ✅ Fixní bottom bar na mobilu implementován (`position: fixed; bottom: 0`)
- ✅ Položky: Rychla, Kalendar, Klienti, Smeny, Vice — všechny přítomny
- ✅ Vice = `<label htmlFor="sf-sidebar-toggle">` — otevře sidebar
- ✅ padding-bottom na .sf-content: 72px na mobilu
- ✅ safe-area-inset-bottom: `padding-bottom: max(6px, env(safe-area-inset-bottom))`
- ⚠️ DROBNOST: "Rychla"/"Kalendar"/"Smeny"/"Vice" — chybí diakritika (Rychlá/Kalendář/Směny/Více). Funkčně OK, vizuálně nedokonalé.

### 3. Mobile denní seznam (components/booking/CalendarMobileList.tsx)
- ✅ Soubor existuje
- ✅ Groupování rezervací podle dívky
- ✅ Zobrazení formátu: jméno dívky + směna, čas + délka + klient
- ✅ Volné dívky (isWorking bez rezervací) zobrazeny dole
- ✅ CSS: na desktopu skryt (`display: none`), na mobilu viditelný
- ✅ `.cal-day-wrapper { display: none !important }` skryje time grid na mobilu
- ✅ Barevné statusy: pending/confirmed/completed/draft
- ⚠️ PROBLÉM: Komponenta se renderuje POUZE při `view === 'day'` (calendar/page.tsx line ~209). Při `view === 'week'` se CalendarMobileList nevykreslí vůbec — ale CSS `.cal-mobile-list { display: none }` by stejně skrylo week view. Logicky OK, ale operátorka uvidí week grid bez mobilního listu — to je správně, protože week view je pro desktop.

### 4. Default day view na mobilu (app/booking/calendar/page.tsx)
- ✅ User-agent detekce: `/iPhone|Android|Mobile/i.test(ua)` (line 56)
- ✅ Default na "day" view: `(isMobile ? 'day' : 'week')` (line 57)
- ✅ overflow-x: hidden na body: implementováno v layout.tsx (SHELL_STYLES, line 41)
- ✅ meta viewport s maximum-scale=1: `<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />` (layout.tsx line 210)

---

## Konflikty mezi layout.tsx a BookingSidebar.tsx

BookingSidebar.tsx má vlastní `.sf-mobile-nav` bottom navigaci (line 167-205 v sidebar) která se **duplikuje** s novou `.sf-bottom-nav` v layout.tsx. Na mobilu budou zobrazeny **dvě** bottom navigation bary.

- ❌ DUPLIKACE: BookingSidebar.tsx renderuje `<nav className="sf-mobile-nav">` s identickými položkami (Rychlá, Kalendář, Klienti, Směny)
- ❌ Sidebar `.sf-mobile-nav` má `@media (max-width: 768px) { display: block }` — bude viditelná zároveň s novou `.sf-bottom-nav` z layout.tsx
- Sidebar je skrytý na mobilu (left: -260px), ale `sf-mobile-nav` je mimo sidebar element — renderuje se vždy

---

## Celkové shrnutí

| Bod | Status |
|-----|--------|
| Hamburger menu | ✅ OK |
| Bottom nav — struktura a safe area | ✅ OK |
| Bottom nav — diakritika v labelech | ⚠️ Drobnost |
| CalendarMobileList — nová komponenta | ✅ OK |
| CalendarMobileList — CSS show/hide | ✅ OK |
| Default day view na mobilu | ✅ OK |
| overflow-x: hidden + viewport meta | ✅ OK |
| **DUPLIKACE bottom nav** (layout.tsx vs BookingSidebar.tsx) | ❌ BUG |

---

## Doporučené opravy

1. **Kritické:** Odebrat `<nav className="sf-mobile-nav">` blok z BookingSidebar.tsx (řádky ~231-248) — nahrazeno novou `.sf-bottom-nav` v layout.tsx
2. **Drobnost:** Opravit diakritiku v bottom nav labelech (Rychlá, Kalendář, Směny, Více)
