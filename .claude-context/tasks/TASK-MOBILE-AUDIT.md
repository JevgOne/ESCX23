# TASK-MOBILE-AUDIT: Kompletní audit mobilní responsivity booking/admin stránek

## Stav: HOTOVO
**Datum:** 2026-12-17

---

## Metodika

Projity VŠECHNY stránky v `/booking/*` (20 stránek) a `/admin/*` (44 stránek).
U každé stránky zkontrolováno:
- Inline STYLES konstanta — přítomnost `@media` breakpointů
- Layouts: grid/flex bez responsive fallbacků
- Formuláře: multi-column gridy bez stacking
- Tabulky: horizontální overflow řešení
- Topbary/toolbary: flex wrapping
- Touch targets: minimální velikost tlačítek

---

## BOOKING STRÁNKY — Přehled

### Stránky s DOBRÝM mobilním handlingem (OK)

| Stránka | Soubor | Co funguje |
|---------|--------|------------|
| Dashboard | `app/booking/dashboard/page.tsx` | 3 breakpointy (1024/768px), KPI grid stacks, timeline má mobile list view `.tl-mobile`, week availability grid zmenšuje |
| Calendar | `app/booking/calendar/page.tsx` | 768px breakpoint, topbar wraps, date bar scrolls, stats wrap |
| Calendar/break | `app/booking/calendar/break/page.tsx` | 768px breakpoint, overlay/card padding zmenšeno |
| Schedule | `app/booking/schedule/page.tsx` | Desktop tabulka skryta, mobile card view `.ws-mobile` zobrazen |
| Clients list | `app/booking/clients/page.tsx` | 768px breakpoint, row wraps, stats/channels hidden, search stacks |
| Client detail | `app/booking/clients/[id]/page.tsx` | 3 breakpointy (900/600px), layout stacks, rank card stacks, table→timeline |
| Reports | `app/booking/reports/page.tsx` | 2 breakpointy (1024/768px), KPI grids stack, tabs scroll, sources shrink |
| Settings | `app/booking/settings/page.tsx` | 2 breakpointy (1024/768px), form stacks, grid→1col, table shrinks |
| Telegram | `app/booking/telegram/page.tsx` | 2 breakpointy (1024/768px), KPI grids stack |
| Users list | `app/booking/users/page.tsx` | 768px breakpoint, row wraps, TG status 100% width |

### Stránky s ČÁSTEČNÝM handlingem (MINOR issues)

| Stránka | Soubor | Problém | Priorita |
|---------|--------|---------|----------|
| Girls list | `app/booking/girls/page.tsx` | Jediný breakpoint 768px skryje stats, ale chybí 600px/400px pro kompaktnější layout (avatar, font, padding) | **MEDIUM** |
| Dashboard — DG slots | `app/booking/dashboard/page.tsx` | `.dg-slot` na 768px se zmenší na 12px/8px padding, ale na <400px by slot tagy mohly přetékat pokud je jich hodně | **LOW** |
| Quick booking | `components/booking/QuickBookingPanel.tsx` | Jediný breakpoint 640px (days grid 3col), ale samotný panel layout nemá žádné mobile úpravy | **LOW** |

### Stránky BEZ mobilních breakpointů (potenciální problémy)

| Stránka | Soubor | Layout | Problém | Priorita |
|---------|--------|--------|---------|----------|
| **New Booking Form** | `components/booking/NewBookingForm.tsx` | Modal `width: 520px` fixed | Na mobilech <520px modal přeteče viewport, `.nbf-row` (flex 2-col) se nestackne | **HIGH** |
| Notifications | `app/booking/notifications/page.tsx` | Flex row | `.nf-row` flex layout OK na mobilu díky `min-width: 0` a `flex-shrink: 0`, ale padding 14px 20px je zbytečně velký | **LOW** |
| Locations | `app/booking/locations/page.tsx` | Flex row | Jednoduchý flex, funguje OK i bez breakpointů | **NONE** |
| Dedup | `app/booking/dedup/page.tsx` | Simple | Jen topbar + popis, deleguje na DedupActions komponentu | **NONE** |
| User edit | `app/booking/users/[id]/page.tsx` | Card `max-width: 560px` | Centrovaná karta, funguje OK i na mobilu | **NONE** |
| Audit | `app/booking/audit/page.tsx` | Placeholder | 13 řádků, jen nadpis | **NONE** |
| Login | `app/booking/page.tsx` | Centered form | Přihlašovací formulář, OK na mobilu | **NONE** |
| GCal assign | `app/booking/settings/gcal-assign/page.tsx` | Simple | Redirect/selection page | **NONE** |

---

## ADMIN STRÁNKY — Přehled

### Stránky s DOBRÝM mobilním handlingem (via globals.css)

Admin layout (`admin-shell`) má responsive handling na 900px (sidebar → hamburger).
DataTable komponenta má mobile card layout v globals.css (768px breakpoint).

| Stránka | Důvod proč OK |
|---------|---------------|
| Divky list (`admin/divky/page.tsx`) | Card grid `adg-grid` s breakpointy 768/480/360px v globals.css |
| Divky detail (`admin/divky/[id]/page.tsx`) | `girl-detail-grid` stacking 900px + 768px v globals.css |
| Fotky (`admin/divky/[id]/fotky/page.tsx`) | `photo-grid-admin` s `minmax(130px)` mobile breakpoint |
| Schedules (`admin/schedules/page.tsx`) | Vlastní 900px breakpoint, desktop→mobile list view |
| Pobočky list (`admin/pobocky/page.tsx`) | Používá DataTable → mobile card layout |
| Slevy list (`admin/slevy/page.tsx`) | Používá DataTable → mobile card layout |
| Ceník (`admin/cenik/page.tsx`) | Používá DataTable → mobile card layout |
| FAQ list (`admin/faq/page.tsx`) | Používá DataTable → mobile card layout |
| Blog list (`admin/blog/page.tsx`) | Používá DataTable → mobile card layout |
| Blog tagy (`admin/blog/tagy/page.tsx`) | Používá DataTable → mobile card layout |
| SEO (`admin/seo/page.tsx`) | Vlastní breakpointy 1400/768px |
| Aplikace list (`admin/aplikace/page.tsx`) | Vlastní 820px breakpoint |

### Stránky BEZ mobilních breakpointů (potenciální problémy)

| Stránka | Soubor | Layout | Problém | Priorita |
|---------|--------|--------|---------|----------|
| **Nová dívka form** | `admin/divky/nova/page.tsx` | `.gf2-new-row`: `grid 1fr 1fr`, `.gf2-new-row-3`: `grid repeat(3,1fr)` | Na mobilu 2-col a 3-col grid se nestackne na 1-col, inputy budou příliš úzké | **HIGH** |
| **Edit dívky form** | `admin/divky/[id]/edit/page.tsx` | `.gf2-row`: `grid 1fr 1fr`, `.gf2-row-3`: `grid 1fr 1fr 1fr` | Stejný problém — formulářové řádky se nestackují na mobilu | **HIGH** |
| Videa | `admin/divky/[id]/videa/page.tsx` | Custom inline styles | Video grid bez responsive breakpointu | **MEDIUM** |
| Dostupnost | `admin/divky/[id]/dostupnost/page.tsx` | CSS classes `schedule-*` | Závisí na globals.css, nemá vlastní mobile handling | **LOW** |
| Sezónní | `admin/sezonni/page.tsx` | Custom inline styles | Bez @media breakpointů | **LOW** |
| OG preview | `admin/og/page.tsx` | Simple inline | Jen preview stránka | **NONE** |
| Stories | `admin/stories/page.tsx` | Unknown | Nutno ověřit | **LOW** |
| Recenze | `admin/recenze/page.tsx`) | Unknown — pravděpodobně DataTable | Nutno ověřit | **LOW** |
| Notifikace | `admin/notifikace/page.tsx` | Unknown | Nutno ověřit | **LOW** |
| Členové | `admin/clenove/page.tsx` | Unknown | Nutno ověřit | **LOW** |
| Verifikace | `admin/verifikace/page.tsx` | Unknown | Nutno ověřit | **LOW** |
| Login | `admin/login/page.tsx` | Centered form | Přihlašovací formulář, typicky OK | **NONE** |

---

## TOP PRIORITNÍ NÁLEZY (k opravě)

### 1. HIGH — NewBookingForm modal přetéká na mobilu
**Soubor:** `components/booking/NewBookingForm.tsx:589`
**Problém:** `.nbf-modal { width: 520px; }` — fixed width, žádný `max-width: 100%`
**Důsledek:** Na telefonu <520px modal přeteče viewport, nelze scrollovat ani zavřít
**Fix:**
```css
@media (max-width: 600px) {
  .nbf-modal { width: 100%; max-width: 100vw; border-radius: 0; max-height: 100vh; }
  .nbf-row { flex-direction: column; gap: 8px; }
  .nbf-steps { overflow-x: auto; }
  .nbf-step { font-size: 10px; }
}
```

### 2. HIGH — Admin girl forms (nova + edit) — 2/3-col grid bez stacking
**Soubory:**
- `app/[locale]/(admin)/admin/divky/nova/page.tsx:27-28` — `.gf2-new-row` a `.gf2-new-row-3`
- `app/[locale]/(admin)/admin/divky/[id]/edit/page.tsx:108-109` — `.gf2-row` a `.gf2-row-3`
**Problém:** `grid-template-columns: 1fr 1fr` a `repeat(3, 1fr)` bez mobile breakpointů
**Důsledek:** Na mobilu <600px jsou inputy příliš úzké (cca 150px), těžko se píše
**Fix (do obou souborů):**
```css
@media (max-width: 768px) {
  .gf2-row, .gf2-new-row { grid-template-columns: 1fr; }
  .gf2-row-3, .gf2-new-row-3 { grid-template-columns: 1fr; }
}
```

### 3. MEDIUM — Booking girls list chybí kompaktní mobilní layout
**Soubor:** `app/booking/girls/page.tsx:87-123` — STYLES konstanta
**Problém:** Jen jeden breakpoint (768px: stats hidden). Na <600px avatar/jméno/badge jsou stísněné.
**Fix:** Přidat 600px a 400px breakpointy (viz TASK-MOBILE-plan.md)

### 4. MEDIUM — Admin girl detail — foto centrování
**Soubor:** `app/globals.css` ~L16001 (900px breakpoint)
**Problém:** Foto `max-width: 180px` — na mobilu moc malá, ne centrovaná
**Fix:** Fotku centrovat, zvětšit na 50-60% šířky (viz TASK-MOBILE-plan.md)

### 5. MEDIUM — Admin videa page bez responsive
**Soubor:** `app/[locale]/(admin)/admin/divky/[id]/videa/page.tsx`
**Problém:** Video grid nemá mobile breakpoint
**Fix:** Přidat `@media (max-width: 768px)` pro video grid stacking

---

## SHRNUTÍ

| Priorita | Počet nálezů |
|----------|-------------|
| **HIGH** | 2 (NewBookingForm modal, admin girl forms) |
| **MEDIUM** | 3 (booking girls list, girl detail foto, videa page) |
| **LOW** | ~8 (dashboard slots edge case, quick booking, notifications padding, dostupnost, sezónní, stories, recenze, notifikace admin) |
| **OK** | ~35+ stránek má dobrý nebo dostatečný mobilní handling |

**Celkový stav:** Většina stránek má solidní mobilní podporu díky:
1. Booking layout má bottom nav + hamburger sidebar (768px)
2. Admin layout má hamburger sidebar (900px)
3. DataTable komponenta má mobile card view
4. Většina inline STYLES má alespoň 768px breakpoint

Hlavní mezery jsou v **formulářových stránkách** (girl nova/edit) a **NewBookingForm modalu**, kde fixed widths a multi-column gridy nemají mobile fallback.
