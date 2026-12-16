# Task 2: Mobile layout pro operátorku — PLÁN (QA reference)

## Status: UŽ IMPLEMENTOVÁNO

Všechny 4 požadované změny z task description jsou v kódu. Tento plán slouží jako QA reference.

---

## Implementované komponenty

### 1. Hamburger menu v topbaru
**Soubor:** `app/booking/layout.tsx` (řádky 110-136, 214-224)

**Implementace:**
- CSS checkbox toggle pattern (`.sf-sidebar-toggle-input`)
- Na mobilu (<=768px): hamburger ikona se zobrazí v topbaru (`.sf-hamburger`)
- Klik togglene sidebar overlay přes CSS `:checked` selektor
- Overlay (`.sf-sidebar-overlay`) kliknutím zavře sidebar
- Sidebar (`BookingSidebar.tsx`) má na mobilu `left: -260px` defaultně, po `:checked` se zobrazí

**QA checklist:**
- [ ] Na mobilu je vidět hamburger ikona (3 čáry) v topbaru vlevo
- [ ] Klik na hamburger otevře sidebar jako overlay s tmavým pozadím
- [ ] Klik na overlay (tmavé pozadí) zavře sidebar
- [ ] Na desktopu hamburger NENÍ vidět, sidebar je permanentně vlevo
- [ ] Sidebar na mobilu přejede z levé strany (transition 0.28s)

**Pozn.:** Sidebar na mobilu má `left: -260px` (layout.tsx:160-163), ale nikde nevidím transition na `left: 0` po `:checked`. CSS selektor na řádku 133-135 nastaví `display: flex`, ale sidebar stále má `left: -260px`. **POTENCIÁLNÍ BUG** — sidebar se sice zobrazí, ale bude mimo viewport. Viz sekce "Nalezené problémy".

---

### 2. Bottom navigace
**Soubor:** `app/booking/layout.tsx` (řádky 138-175, 239-260)

**Implementace:**
- Fixní bottom bar na mobilu (`.sf-bottom-nav`)
- 5 položek: Rychlá, Kalendář, Klienti, Směny, Více
- "Více" = `<label>` pro hamburger toggle → otevře sidebar
- `padding-bottom: max(6px, env(safe-area-inset-bottom))` pro safe area
- `.sf-content` má `padding-bottom: 72px` na mobilu

**QA checklist:**
- [ ] Na mobilu se zobrazí bottom nav s 5 položkami
- [ ] Každá položka má ikonu + text
- [ ] Aktivní stránka je zvýrazněna coral barvou
- [ ] "Více" otevře sidebar (přes hamburger toggle)
- [ ] Obsah stránky nekončí za bottom nav (padding-bottom 72px)
- [ ] Safe area na iPhone je respektována (env safe-area-inset-bottom)
- [ ] Na desktopu bottom nav NENÍ vidět

---

### 3. Mobile denní seznam (CalendarMobileList)
**Soubor:** `components/booking/CalendarMobileList.tsx` (celý soubor, 240 řádků)

**Implementace:**
- Server Component (žádné `'use client'`)
- Na mobilu (<=768px): zobrazí se `.cal-mobile-list`, skryje se `.cal-day-wrapper`
- Bookings seskupené podle dívky (avatar + jméno + směna + počet)
- Každý booking: čas, délka, klient, status badge
- "Volné dívky" sekce pro ty co pracují ale nemají bookings
- Klik na booking → detail overlay (`?detail=ID`)

**QA checklist:**
- [ ] Na mobilu v day view se zobrazí vertikální seznam (NE time grid)
- [ ] Dívky s bookings jsou první, pak abecedně
- [ ] Každá dívka má: avatar/iniciálu, jméno, směnu (zelená), počet rez.
- [ ] Bookings pod dívkou: čas (tabular), délka, jméno klienta
- [ ] Pending bookings mají žlutý border + "Ceka" badge
- [ ] Draft bookings mají dashed border + opacity
- [ ] Completed bookings mají šedý border + opacity
- [ ] "Volné dívky" sekce se zobrazí pod bookings
- [ ] Klik na booking otevře detail overlay
- [ ] Na desktopu je tento seznam SKRYTÝ, zobrazí se time grid

**Integrace v page.tsx (řádky 209-213):**
```tsx
<CalendarDayView ... />
<CalendarMobileList ... />
```
Obě komponenty se renderují, CSS media query rozhodne co je vidět.

---

### 4. Default day view na mobilu
**Soubor:** `app/booking/calendar/page.tsx` (řádky 55-57)

**Implementace:**
```ts
const ua = hdrs.get('user-agent') ?? '';
const isMobile = /iPhone|Android|Mobile/i.test(ua);
const view = params.view === 'day' ? 'day' : params.view === 'week' ? 'week' : (isMobile ? 'day' : 'week');
```
- User-agent detekce pro mobilní zařízení
- Default view = `day` na mobilu, `week` na desktopu
- `overflow-x: hidden` na body (layout.tsx:41)
- `maximum-scale=1` na viewport meta (layout.tsx:210)

**QA checklist:**
- [ ] Na mobilu (iPhone/Android) bez query parametru se zobrazí day view
- [ ] Na desktopu bez query parametru se zobrazí week view
- [ ] `?view=week` na mobilu přepne na week view (explicitní override)
- [ ] `?view=day` na desktopu přepne na day view (explicitní override)
- [ ] Žádný horizontální scroll na mobilu
- [ ] Zoom na mobilu je zakázaný (maximum-scale=1)

---

## Nalezené problémy

### BUG 1: Sidebar slide-in animace nefunguje na mobilu
**Soubor:** `components/booking/BookingSidebar.tsx` (řádky 158-164)

Sidebar má na mobilu:
```css
.sf-sidebar {
  left: -260px;
  transition: left 0.28s ease;
  height: 100dvh;
}
```

Ale v `layout.tsx` (řádek 133-135):
```css
.sf-sidebar-toggle-input:checked ~ .sf-shell .sf-sidebar {
  display: flex;
}
```

Toto nastaví `display: flex`, ale **NEOPRAVUJE** `left` na `0`. Sidebar se zobrazí (display: flex), ale zůstane na `left: -260px` = mimo viewport.

**Fix:** Přidat `left: 0` do `:checked` selektoru:
```css
.sf-sidebar-toggle-input:checked ~ .sf-shell .sf-sidebar {
  display: flex;
  left: 0;
}
```

**Alternativně:** Sidebar na mobilu defaultně má `display: none` (implicitně přes media query v BookingSidebar.tsx?). Ale v SIDEBAR_STYLES řádek 158-164 vidím jen `left: -260px`, ne `display: none`. Takže sidebar je technicky viditelný ale mimo viewport. Checked state pak změní `display: flex` (zbytečné, už je flex) ale `left` zůstane `-260px`.

**Doporučení:** QA by měla ověřit toto na reálném mobilu. Pokud sidebar se neotevře, fix je přidat `left: 0`.

### BUG 2 (minor): Den/Týden toggle na mobilu zbytečný
V day view na mobilu se zobrazuje "Den | Tyden" toggle (calendar page.tsx řádky 140-153). Week view je na mobilu nečitelný (to je důvod celého tasku). Zvážit skrytí toggleru na mobilu nebo alespoň warning.

---

## Architektura (pro QA context)

```
app/booking/layout.tsx
├── <input checkbox> (hamburger toggle)
├── .sf-shell
│   ├── <label> overlay (close sidebar)
│   ├── BookingSidebar.tsx (fixed left)
│   └── .sf-main-area
│       ├── .sf-topbar (hamburger label, user info)
│       ├── .sf-content
│       │   └── {children} ← calendar page
│       └── .sf-bottom-nav (5 items)

app/booking/calendar/page.tsx
├── Day view → CalendarDayView + CalendarMobileList
│              ├── Desktop: shows DayView, hides MobileList
│              └── Mobile: shows MobileList, hides DayView
└── Week view → CalendarWeekView (nečitelný na mobilu)
```

## Soubory k testování

| Soubor | Co testovat |
|--------|-------------|
| `app/booking/layout.tsx` | Hamburger, sidebar overlay, bottom nav, safe area, padding |
| `components/booking/BookingSidebar.tsx` | Slide-in animace, z-index |
| `app/booking/calendar/page.tsx` | Default view detekce, UA parsing, view toggle |
| `components/booking/CalendarMobileList.tsx` | Seznam, grouping, status barvy, klik na detail |
| `components/booking/CalendarDayView.tsx` | Skrytí na mobilu (CSS `.cal-day-wrapper`) |
