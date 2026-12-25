# TASK-MOBILE: Mobile responsivita admin booking stránek

## Stav: PLAN READY
**Datum:** 2026-12-17

---

## Kontext

Uživatel nahlásil DVA problémy s mobilní responsivitou v admin booking oblasti:
1. **Girl detail page** — dvousloupcový layout se nestačí na mobilu
2. **Girls list page** — tabulka/seznam je na mobilu nepoužitelná

V projektu existují DVĚ sady stránek pro správu dívek:
- **Booking (StudioFlow)**: `/booking/girls/page.tsx` — inline styly `.gp-*`
- **Admin**: `/app/[locale]/(admin)/admin/divky/[id]/page.tsx` a `.../divky/page.tsx` — třídy v `globals.css`

---

## ISSUE 1: Girl Detail Page — dvousloupcový layout

### Soubor: `app/[locale]/(admin)/admin/divky/[id]/page.tsx`

**Současný stav:**
- Používá třídu `girl-detail-grid` (řádek 113)
- CSS definice (`globals.css:2361`): `grid-template-columns: 200px 1fr; gap: 32px;`
- Obsahuje pole `girl-detail-fields` (řádek 246): `grid-template-columns: 160px 1fr;`

**Existující mobilní fix (`globals.css:16001`, breakpoint `max-width: 900px`):**
```css
.girl-detail-grid { grid-template-columns: 1fr; gap: 16px; }
.girl-detail-grid > div:first-child { max-width: 180px; }
.girl-detail-fields { grid-template-columns: 1fr; gap: 4px 0; }
.girl-detail-fields dt { margin-top: 8px; }
```

**Problém:** Existující fix JIŽ stackuje na 1 sloupec pod 900px. Pokud to stále nefunguje, pravděpodobné příčiny:
1. **Inline styly** na elementech v page.tsx (řádek 99-101) — `cardStyle`, `sectionTitle`, `inputStyle` jsou definovány jako inline `style={}`, což má vyšší specificitu než CSS class
2. **Fotka** je omezená na `max-width: 180px` — na mobilu by měla být centrovaná a možná širší
3. Layout funguje ALE fotka + info sloupec se sice stacknou, ale vizuálně to nevypadá dobře (fotka je moc malá)

**Navrhované řešení:**

V `globals.css`, v rámci `@media (max-width: 768px)` bloku (kolem řádku 17883):

```css
/* Girl detail — better mobile layout */
.girl-detail-grid {
  grid-template-columns: 1fr;
  gap: 16px;
}
.girl-detail-grid > div:first-child {
  max-width: 50%;
  margin: 0 auto;
}
.girl-detail-fields {
  grid-template-columns: 1fr 1fr;
  gap: 6px 12px;
}
```

A v `@media (max-width: 480px)`:
```css
.girl-detail-grid > div:first-child {
  max-width: 60%;
}
.girl-detail-fields {
  grid-template-columns: 1fr;
}
```

---

## ISSUE 2: Girls List Page — seznam nepoužitelný na mobilu

### Existují DVĚ stránky se seznamem dívek:

### A) Booking Girls List: `app/booking/girls/page.tsx`

**Současný stav:**
- Styly jsou INLINE v konstantě `STYLES` (řádky 87-123)
- Layout: `.gp-row` = `display: flex; align-items: center; gap: 12px; padding: 12px 20px;`
- Obsahuje: avatar (40px) + main (name+meta) + stats (3 items) + badge
- Jediný breakpoint (`max-width: 768px`): `.gp-stats { display: none; }` — skryje statistiky

**Problém:**
- Na úzkém mobilu (<400px) je řádek příliš stísněný — avatar + jméno + badge se mačkají
- Skrytí stats je jediná úprava — chybí zmenšení paddingu, fontu, nebo přeskládání do card layoutu
- **Topbar** (`.gp-topbar`) má `margin: -24px -24px 0` — na mobilu kde `.sf-content` má `padding: 24px` to funguje, ale na užších může přetékat

**Navrhované řešení — přidat do INLINE `STYLES` konstanty:**

```css
@media (max-width: 600px) {
  .gp-row {
    padding: 10px 14px;
    gap: 10px;
  }
  .gp-topbar {
    margin: -24px -24px 0;
    padding: 10px 14px;
  }
  .gp-topbar-title { font-size: 16px; }
  .gp-avatar { width: 36px; height: 36px; font-size: 12px; }
  .gp-name { font-size: 13px; }
  .gp-meta { font-size: 11px; }
  .gp-badge { font-size: 9px; padding: 2px 6px; }
}
@media (max-width: 400px) {
  .gp-row {
    flex-wrap: wrap;
    padding: 10px 12px;
  }
  .gp-main { flex: 1; min-width: calc(100% - 48px - 10px); }
  .gp-badge { margin-left: auto; }
}
```

### B) Admin Divky List: `app/[locale]/(admin)/admin/divky/page.tsx`

**Současný stav:**
- Používá card grid layout (NE tabulku) — `adg-grid` class
- CSS (`globals.css:3011`): `grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));`
- Každá karta: fotka + body (name, age, slug) + action buttons

**Existující mobilní fixy:**
- `@media (max-width: 768px)` (`globals.css:18044`): `minmax(220px, 1fr)`, menší fotka
- `@media (max-width: 480px)` (`globals.css:18131`): `repeat(2, 1fr)`, menší texty

**Toolbar (`adg-toolbar`):**
- `@media (max-width: 768px)` (`globals.css:18031`): `flex-direction: column; align-items: stretch;`
- Filtry scrollovatelné horizontálně

**Problém:** Tato stránka JIŽ má solidní mobilní podporu! Karty se zmenšují, toolbar se stackuje. Jediné drobnosti:
1. Na <360px by se 2-col grid mohl přepnout na 1-col
2. Action buttons (Edit, Rozvrh, Fotky) mohou být moc malé na dotek

**Navrhované řešení — přidat do `globals.css`:**

V `@media (max-width: 360px)`:
```css
.adg-grid {
  grid-template-columns: 1fr;
}
```

V `@media (max-width: 480px)`:
```css
.adg-card-actions {
  display: flex;
  gap: 6px;
}
.adg-card-actions .admin-action-btn {
  flex: 1;
  text-align: center;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
}
```

---

## Souhrnný přehled souborů k editaci

| # | Soubor | Řádky | Co změnit |
|---|--------|-------|-----------|
| 1 | `app/globals.css` ~L16001 | 900px breakpoint | Vylepšit `girl-detail-grid` mobile stacking (fotka centrovaná, větší) |
| 2 | `app/globals.css` ~L17883 | 768px breakpoint | Přidat `girl-detail-fields` responsive layout |
| 3 | `app/globals.css` ~L18131 | 480px breakpoint | Přidat `adg-card-actions` touch-friendly buttons |
| 4 | `app/globals.css` ~L16231 | 360px breakpoint | Přidat `adg-grid { grid-template-columns: 1fr }` |
| 5 | `app/booking/girls/page.tsx` L87-123 | STYLES konstanta | Přidat 600px a 400px breakpointy pro `.gp-*` třídy |

---

## Priorita implementace

1. **HIGH** — `app/booking/girls/page.tsx` inline styly (STYLES) — přidat mobilní breakpointy (momentálně má jen jedno pravidlo `@media (max-width: 768px)`)
2. **MEDIUM** — `globals.css` girl-detail-grid — vylepšit existující 900px breakpoint (fotka centrovaná, ne max-width 180px)
3. **LOW** — `globals.css` adg-grid 360px breakpoint (edge case pro staré malé telefony)
4. **LOW** — `globals.css` adg-card-actions touch targets (nice to have)
