# TASK-FIX-ADMIN-MOBILE: Admin panel mobilní responsivita

## Stav: ANALYZOVÁNO
**Datum:** 2026-12-01

---

## Současný stav mobilní podpory

Admin panel (/admin/) již má **základní mobilní podporu** implementovanou v `app/globals.css`:

### Co UŽ funguje:
1. **Sidebar** — hamburger menu s overlay (< 900px), slide-in animace, checkbox toggle
2. **Topbar** — zmenšený font, skrytý pill na mobile
3. **DataTable** — card layout na mobile (< 768px), `data-label` atributy
4. **Girl detail** — `girl-detail-grid` stackuje na 1 sloupec (< 768px)
5. **Girl edit form** — `gf2-row` stackuje na 1 sloupec
6. **Rezervace** — card layout pod 820px (`rez-card-row`)
7. **Admin forms** — full width inputs, 16px font size (iOS zoom prevention)
8. **Admin main** — `overflow-x: clip` na `< 900px`

### Breakpointy (existující):
- `< 900px` — sidebar hamburger, layout clip
- `< 820px` — rezervace card layout
- `< 768px` — DataTable card layout, girl detail stack, form stack
- `< 480px` — extra compact (font sizes, sidebar width 85vw)

---

## Nalezené problémy — zdroje horizontálního overflow

### PROBLÉM 1: `.admin-main` padding na desktop se neoznačí jako "clip" na > 900px
- Na **desktop** (`> 900px`): `padding: 24px 32px`, **bez overflow-x kontejnmentu**
- Na **< 900px**: má `overflow-x: clip` a `max-width: 100%`
- Ale `.admin-shell` (desktop) je `display: flex` bez `overflow: hidden`
- **Pokud sidebar + content přesahuje viewport** (sidebar 230px + content), může to způsobit horizontální scroll

**FIX:** Přidat `.admin-main { min-width: 0; }` pro flex shrink chování a `overflow-x: clip` i na desktop.

### PROBLÉM 2: SEO stránka — `min-width: 1200px` na tabulku
- `/admin/seo/page.tsx` řádek 736: na `< 1400px` se tabulka scrolluje horizontálně uvnitř `.seo-table` containeru
- To je **záměrné** (wide table needs scroll), ALE pokud `.seo-table` nemá `max-width: 100%`, může to prolomit layout

**FIX:** Ověřit že `.seo-table` wrapper má `overflow-x: auto; max-width: 100%;`

### PROBLÉM 3: OG Images grid — `minmax(360px, 1fr)`
- `/admin/og/page.tsx`: `.og2-grid` má `minmax(360px, 1fr)` — na mobile < 360px to vytlačí content ven
- CSS fixuje na `< 768px`: `grid-template-columns: 1fr !important` — OK
- ALE mezi 360-768px může grid item být přesně 360px a nemusí se vejít s paddingem

**FIX:** Snížit minmax na `minmax(280px, 1fr)` nebo přidat breakpoint.

### PROBLÉM 4: `admin-main table` mobile — `white-space: nowrap`
- Na `< 768px` (`app/globals.css` řádek 15635): `white-space: nowrap` pro `th` a `td`
- Tohle platí pro **všechny tabulky** v admin-main (ne jen DataTable)
- Pokud tabulka nemá scroll wrapper, bude přesahovat

**FIX:** Tento rule je OK protože výše na řádku 15629 je `display: block; overflow-x: auto` pro `admin-main table`. Nicméně inline tables (jako v rezervace) nemusí tento selector chytnout pokud mají `display: block` override jinde.

### PROBLÉM 5: Topbar — `flex-wrap: nowrap` na < 900px
- Řádek 15521: `.admin-topbar { flex-wrap: nowrap; }` — hamburger + h1 + user pill v jedné řadě
- Pokud h1 je dlouhý a user section wide, může přesáhnout
- Má `min-width: 0` na h1, ale nemá `overflow: hidden; text-overflow: ellipsis`

**FIX:** Přidat na `.admin-topbar h1`:
```css
overflow: hidden;
text-overflow: ellipsis;
white-space: nowrap;
```

### PROBLÉM 6: Stat cards grid na 480px — `repeat(2, 1fr)` i na velmi úzkém
- Řádek 15707: `< 480px` stále drží 2 sloupce stat cards
- Na < 360px (starší telefony) jsou karty moc úzké

**FIX:** Přidat `< 360px` breakpoint: `grid-template-columns: 1fr`

---

## ROOT CAUSE horizontálního scrollu

Nejpravděpodobnější příčina "hýbe se doleva/doprava" je **kombinace**:

1. **`.admin-main` bez `min-width: 0`** — jako flex child nesmí přesáhnout parenta, ale bez `min-width: 0` se neshrinkne pod content size
2. **Inline table elements** (bez overflow wrapper) — jednotlivé stránky s tabulkami co nemají DataTable
3. **SEO stránka** s `min-width: 1200px` — pokud se nezabalí do scroll containeru správně

---

## IMPLEMENTAČNÍ PLÁN

### Krok 1: Globální CSS fix (app/globals.css)

```css
/* ZMĚNA — .admin-main: přidat min-width: 0 pro flex shrink */
.admin-main {
  flex: 1;
  min-width: 0;        /* <-- PŘIDAT */
  padding: 24px 32px;
  overflow-x: hidden;  /* už tam je */
}

/* ZMĚNA — .admin-topbar h1: truncate dlouhé názvy */
.admin-topbar h1 {
  /* existing */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

### Krok 2: Mobile breakpoint < 900px
```css
@media (max-width: 900px) {
  /* PŘIDAT: celý admin-shell nesmí přesáhnout viewport */
  .admin-shell {
    max-width: 100vw;  /* <-- PŘIDAT (doplnit k existujícím) */
  }
}
```

### Krok 3: SEO stránka scroll container
V `app/[locale]/(admin)/admin/seo/page.tsx`, ověřit že `.seo-table` wrapper má:
```css
.seo-table { overflow-x: auto; max-width: 100%; }
```

### Krok 4: OG Images minmax
V `app/[locale]/(admin)/admin/og/page.tsx`:
```css
.og2-grid { grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
```

---

## SOUBORY K EDITACI

| Soubor | Řádky | Změna |
|--------|-------|-------|
| `app/globals.css` | ~2337 | `.admin-main { min-width: 0; }` |
| `app/globals.css` | ~2366 | `.admin-topbar h1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }` |
| `app/globals.css` | ~15464 | `.admin-shell { max-width: 100vw; }` v < 900px breakpointu |
| `app/[locale]/(admin)/admin/og/page.tsx` | ~35 | minmax 360→280 |

## RIZIKOVÁ ÚROVEŇ
**NÍZKÁ** — čistě CSS změny, žádná funkční logika, žádné DB změny. Bezpečné pro deploy.
