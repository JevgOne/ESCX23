# PLÁN: StudioFlow (/booking/) mobilní responsivita — horizontal scroll fix

**Datum:** 2026-12-01
**Typ:** CSS bug fix
**Priorita:** HIGH
**Scope:** Pouze `/booking/*` (StudioFlow panel), NE `/admin/`

---

## Popis problému

Admin panel ve StudioFlow se na mobilu hýbe doleva/doprava (horizontal scroll). Problém je stejného typu jako v `/admin/` panelu (task #2), ale je ve ZCELA odděleném kódu — StudioFlow má vlastní layout v `app/booking/layout.tsx` s inline `SHELL_STYLES`.

---

## Nalezené problémy

### BUG 1 (KRITICKÝ): Chybí `min-width: 0` na `.sf-main-area`

**Soubor:** `app/booking/layout.tsx`, řádek ~55-61

```css
.sf-main-area {
  flex: 1;
  margin-left: var(--sidebar-w);
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  /* CHYBÍ: min-width: 0; */
}
```

**Problém:** Stejný flex child overflow bug jako v `/admin/`. Flex potomek s `flex: 1` defaultně dostane `min-width: auto`, což znamená, že se roztáhne přes viewport pokud jeho obsah (tabulky, gridy, timeline) je širší. `overflow-x: hidden` na tomto elementu nepomůže, protože `min-width: auto` to přebije.

**Fix:**
```css
.sf-main-area {
  flex: 1;
  margin-left: var(--sidebar-w);
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-width: 0;  /* PŘIDAT */
}
```

### BUG 2 (STŘEDNÍ): Klient list (`/booking/clients`) — ŽÁDNÉ mobilní breakpointy

**Soubor:** `app/booking/clients/page.tsx`, řádek 200-388

Celá stránka `.cl-*` CSS nemá ani jeden `@media` breakpoint. Na mobilu:

- `.cl-row` je flexbox s 6 potomky (avatar, main, stats, channels, badge, last) — nevejde se na 375px
- `.cl-search-bar` s `flex-wrap: wrap` by se mohla zalamovat, ale `.cl-filters` a `.cl-sort` nemají `overflow` ani `flex-wrap`
- `.cl-topbar` s `justify-content: space-between` je OK, ale tlačítko "+Nový klient" může přetéct
- `.cl-stats { display: flex; gap: 16px; }` — dvě statistiky vedle sebe bez zalamování
- `.cl-last { min-width: 80px; flex-shrink: 0; }` — trvá na 80px, nepustí

**Fix:** Přidat mobilní breakpoint:
```css
@media (max-width: 768px) {
  .cl-row { flex-wrap: wrap; gap: 8px; padding: 10px 16px; }
  .cl-stats { display: none; }  /* nebo flex-wrap */
  .cl-channels { display: none; }
  .cl-last { min-width: auto; }
  .cl-search-bar { flex-direction: column; }
  .cl-filters { flex-wrap: wrap; }
  .cl-sort { flex-wrap: wrap; }
}
```

### BUG 3 (NÍZKÝ): CalendarWeekView nemá mobilní adaptaci

**Soubor:** `components/booking/CalendarWeekView.tsx`

Styl: `gridTemplateColumns: 100px repeat(7, 1fr) 70px` — celkem 9 sloupců. Na mobilu (375px - 48px padding = 327px) je to 100 + 70 + 7*22px = 324px, extrémně stísněné ale technicky se vejde.

**Ale:** Na rozdíl od DayView (kde existuje CalendarMobileList jako náhrada), WeekView NEMÁ mobilní alternativu. Uživatel může kliknout "Týden" na mobilu a uvidí mini grid.

**Doporučení:** Tento problém je nízké priority — většina operátorek používá denní pohled. Případně:
- Přidat horizontální scroll wrapper (`.overflow-x: auto`)
- Nebo skrýt přepínač "Týden" na mobilu (jen "Den")

### BUG 4 (KOSMETICKÝ): Topbar elementy na stránkách bez mobile wrapping

Několik stránek používá `.X-topbar` pattern s `display: flex; justify-content: space-between;` bez `flex-wrap: wrap`:
- `app/booking/clients/page.tsx` — `.cl-topbar` (řádek 202-210)
- `app/booking/girls/page.tsx` — `.gp-topbar` (řádek 87-93)
- `app/booking/notifications/page.tsx` — topbar

Tyto fungují většinou OK protože obsah je krátký, ale na velmi úzkém viewportu (320px) mohou přetéct.

**Fix:** Přidat `flex-wrap: wrap` a menší padding na mobilu.

### BUG 5 (INFORMAČNÍ): Dashboard timeline grid je OK

Dashboard (`app/booking/dashboard/page.tsx`):
- Timeline grid (`.tl-grid`) s `120px + repeat(26, 48px)` = 1368px je zabalený v `.tl-scroll { overflow-x: auto }` — OK, scrolluje
- Na mobilu (768px) se `.tl-scroll` skryje a `.tl-mobile` se zobrazí — **SPRÁVNĚ implementováno**
- KPI grid `.db-grid-4` má breakpointy na 1024px (2 sloupce) a 768px (1 sloupec) — OK
- `.db-grid-2` na 768px se přepne na 1 sloupec — OK

Dashboard je dobře ošetřený.

### BUG 6 (INFORMAČNÍ): Schedule page je OK

`app/booking/schedule/page.tsx`:
- Desktop tabulka `.ws-table` se na 768px schovává (`display: none`)
- Mobilní karty `.ws-mobile` se zobrazí — **SPRÁVNĚ implementováno**
- Filtry `.ws-filters` mají `overflow-x: auto` na mobilu — OK

---

## Souhrn fixů

| # | Soubor | Fix | Priorita |
|---|--------|-----|----------|
| 1 | `app/booking/layout.tsx` | Přidat `min-width: 0` na `.sf-main-area` | KRITICKÝ |
| 2 | `app/booking/clients/page.tsx` | Přidat mobilní breakpoint `@media (max-width: 768px)` pro `.cl-*` | STŘEDNÍ |
| 3 | `components/booking/CalendarWeekView.tsx` | Obalit grid ve scroll wrapper nebo skrýt "Týden" na mobilu | NÍZKÝ |
| 4 | `app/booking/clients/page.tsx` + `girls/page.tsx` | `flex-wrap: wrap` na topbar | KOSMETICKÝ |

---

## Implementační postup

1. **Fix 1** — `app/booking/layout.tsx`: přidat `min-width: 0` do SHELL_STYLES pro `.sf-main-area`
2. **Fix 2** — `app/booking/clients/page.tsx`: přidat `@media (max-width: 768px)` blok do STYLES
3. **Fix 4** — kosmetické `flex-wrap: wrap` na topbar elementech
4. Fix 3 (volitelný) — CalendarWeekView mobilní adaptace

## Co je SPRÁVNĚ (neměnit)

- Dashboard timeline: scroll + mobile list alternativa
- CalendarDayView: CalendarMobileList nahrazuje grid na mobilu
- CalendarMobileList: správně skrytý na desktopu, viditelný na mobilu
- Schedule page: desktop tabulka → mobilní karty
- Girls page: `.gp-stats { display: none }` na 768px — OK
- BookingSidebar: slide-in s overlay na mobilu — OK
- Bottom nav bar: správně zobrazena na mobilu — OK
- Client detail page: mc-layout → single column na 900px — OK

## Soubory k editaci

1. `app/booking/layout.tsx` — SHELL_STYLES, `.sf-main-area` selector
2. `app/booking/clients/page.tsx` — STYLES, přidat `@media` blok na konec
3. `app/booking/girls/page.tsx` — STYLES, topbar wrap (volitelně)
4. `components/booking/CalendarWeekView.tsx` — obalit v scroll wrapper (volitelně)
