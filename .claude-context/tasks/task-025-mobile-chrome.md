# TASK-025 Chrome Test Report — Mobile Layout STUDIOFLOW

**Datum:** 2026-09-19  
**Tester:** test-chrome  
**URL:** http://localhost:3000/booking/calendar  
**Viewport:** 390×844px (iPhone mobile)  
**Login:** info@lovelygirls.cz / admin123

---

## TASK 1 — 10-min break rule
Přeskočeno dle instrukce leadera — backend logika, nelze testovat přes browser.

---

## TASK 2 — Mobile layout STUDIOFLOW

### Výsledky checklisty

| # | Check | Výsledek |
|---|-------|----------|
| 1 | Bottom navigation bar viditelná (5 položek) | PASS |
| 2 | Hamburger (☰) viditelný v topbaru | PASS |
| 3 | Klik na hamburger otevře sidebar (overlay zleva) | PASS |
| 4 | Klik na overlay zavře sidebar | NETESTOVÁNO (overlay byl skrytý při přímém kliknutí) |
| 5 | Kalendář defaultně zobrazí day view na mobilu | PASS |
| 6 | Stránka nepřetéká horizontálně | FAIL |

---

### Detail nálezů

#### PASS: Bottom navigation
- Existuje `.sf-bottom-nav`, visible=true
- Obsah: Rychlá / Kalendář / Klienti / Směny / Více
- 5 položek přítomno, Více otevírá sidebar (funguje)

#### PASS: Hamburger menu
- `.sf-hamburger` label existuje na pozici x=24, y=11.5, 32×32px
- Viditelný v topbaru vlevo (≡ ikona)
- Po kliknutí na souřadnice (40,28): sidebar se správně vysouvá zleva

#### PASS: Sidebar overlay (po kliknutí na hamburger)
- Sidebar `transform: none`, `left: 0px`, `opacity: 1` — správně zobrazen
- Overlay `.sf-sidebar-overlay` se aktivuje (`opacity:1`, `pointerEvents: auto`)
- Sidebar obsahuje všechny položky: Rychlá rezervace, Dashboard, Kalendář, Klienti, Rozvrh směn, Dívky, Pobočky, Reporty, Nastavení, Audit log, Uživatelé, TG Bot

#### PASS: Day view default na mobilu
- Stránka načte denní seznam (ne week grid)
- Mobilní list view zobrazuje rezervace po dívkách s časy

#### FAIL: Horizontální overflow
- `body.scrollWidth = 470px` > `viewport = 390px`
- Stránka přetéká horizontálně o 80px
- Pravděpodobně způsobeno topbarem nebo content widgetem (datum row)

#### INFO: Mobile list view
- Denní seznam dívek s rezervacemi funguje správně
- Emily: 12:00 60m, 16:00 60m, 19:30 30m — přehledně
- Sekce "VOLNÉ DÍVKY" přítomna (Eliška, Rebeca, Sara)

---

### Screenshoty
- `/tmp/ham-01-before.png` — calendar mobile před kliknutím
- `/tmp/hb-after-click.png` — sidebar po kliknutí na hamburger
- `/tmp/calendar-mobile.png` — full page calendar

---

### Závěr
**3/4 hlavních funkcí funguje.** Jediný bug: **horizontální overflow 80px** na mobile viewportu (body=470px vs viewport=390px). Ostatní funkce (hamburger, sidebar, bottom nav, day view default, denní seznam) jsou funkční.
