# TASK-FIX-REVIEW-MOBILE: Veřejný web — recenze + horizontal scroll

## Stav: ANALYZOVÁNO
**Datum:** 2026-12-01

---

## Dva oddělené problémy

Uživatel hlásí dva věci:
1. **Po napsání recenze se web "rozhodí"**
2. **Horizontální scroll na mobilu (doleva/doprava)**

---

## Problém 1: "Po napsání recenze se web rozhodí"

### Flow po odeslání recenze:
1. Uživatel vyplní form na `/recenze/nova/{slug}`
2. Server action `submitReview()` vloží do DB, pošle admin notifikaci
3. **Redirect na `/recenze/nova/{slug}?sent=1`** (řádek 94)
4. Stránka zobrazí success view: `<main className="qr-page">` s `.qr-success` kartou
5. Odkaz "Zpět na profil" směřuje na `/profil/{slug}`

### Analýza:
- `.qr-page` má `overflow: hidden` a `min-height: 100vh` — nemůže přetéct
- `.qr-success` je jednoduchá karta s textem — žádný overflow
- `.qr-bg` je `position: fixed; inset: -40px` s `transform: scale(1.05)` — blurred background
- `.qr-veil` je `position: fixed; inset: 0` — gradient overlay

**ALE:** Stránka se renderuje UVNITŘ public layoutu (SiteHeader + SiteFooter + MobileBottomBar), protože `/recenze/nova/[slug]/page.tsx` nemá vlastní layout override. To znamená:
- Header (s navigation) je NAD `.qr-page`
- Footer je POD ním
- MobileBottomBar (fixed bottom) je tam taky

**POTENCIÁLNÍ PROBLÉM:** Po submitu a redirectu na `?sent=1`:
- Header + footer jsou stále viditelné
- `.qr-page` s `min-height: 100vh` + header výška = stránka je vyšší než viewport
- Na mobilu `.qr-bg` s `position: fixed; inset: -40px` sahá 40px MIMO viewport na všech stranách
- S `overflow-x: clip` na body to by mělo být OK, ale některé mobile Safari verze mají bug s `clip` + `position: fixed` kombinací

### DOPORUČENÝ FIX:
Varianta A (preferovaná): Skrýt header/footer na QR review page podobně jako na admin loginu:
```tsx
// V layout nebo přímo v page:
<style dangerouslySetInnerHTML={{ __html: '.topbar, header.header, footer.footer, .mobile-bottom-bar { display: none !important; }' }} />
```

Varianta B: Přidat `overflow-x: clip` přímo na `.qr-page` wrapper (už má `overflow: hidden`).

---

## Problém 2: Horizontální scroll na mobilu (celý web)

### Globální ochrana:
- `html, body { overflow-x: clip; }` (globals.css řádek 68) — EXISTUJE
- `.container { max-width: var(--container-max); padding: 0 24px; }` — OK

### Nalezené potenciální zdroje overflow:

#### 2a. TranslateButton bubble na /recenze
- `.rev-item-translated-bubble` je `position: absolute; width: 320px; right: 0;`
- Anchored k `.rev-translate-wrap` (relative)
- **`.rev-item` NEMÁ `overflow: hidden`** — bubble může přesáhnout kartu
- Na mobile kde rev-grid je 1 sloupec, karta je ~100vw - 32px wide. Bubble s `right: 0; width: 320px` by měl být OK s `max-width: calc(100vw - 56px)`, ale pokud translate wrap je blízko pravého okraje karty a bubble otevírá doprava...
- **FIX:** Přidat `.rev-item { overflow: hidden; }` nebo `.rev-item { overflow: clip; }` — pozor na oříznutí bubble! Lepší: přidat na bubble `max-width: min(320px, calc(100vw - 56px)); right: auto; left: auto;`

#### 2b. `.qr-bg` background na recenze formuláři
- `position: fixed; inset: -40px;` — sahá 40px mimo viewport na VŠECH stranách
- Na většině prohlížečů `position: fixed` nepřidává scroll, ale v kombinaci s dalšími elementy to může být problém
- **FIX:** Změnit `inset: -40px` na `inset: 0` a zvětšit `transform: scale(1.1)` pro blur efekt místo záporného insetu

#### 2c. `.rev-filters` — horizontální scroll chips
- `display: flex; flex-wrap: wrap;` — OK, chips se zalamují
- Ale chip s `white-space: nowrap` a dlouhým jménem dívky může být široký
- **Není problém** díky flex-wrap

#### 2d. Obecný `overflow-x: clip` browser support
- `clip` hodnota je podporována od Safari 16+ (2022), Chrome 90+ (2021)
- Starší iOS Safari (< 16, tzn. iOS < 16) NEPODPORUJE `overflow-x: clip`
- **FIX:** Přidat fallback:
```css
html, body {
  overflow-x: hidden; /* fallback pro staré browsery */
  overflow-x: clip;   /* moderní browsery — neruší position:sticky */
}
```
- Na starém Safari `hidden` se aplikuje (ruší sticky, ale aspoň neroluje), na novém `clip` overriduje

---

## IMPLEMENTAČNÍ PLÁN

### Priorita 1: Globální overflow fallback
**Soubor:** `app/globals.css`, řádek ~57-69

```css
html, body {
  /* ... existing ... */
  overflow-x: hidden; /* fallback pro staré Safari */
  overflow-x: clip;
}
```

### Priorita 2: QR review page — skrýt layout chrome
**Soubor:** `app/[locale]/recenze/nova/[slug]/page.tsx`

Přidat na začátek return JSX:
```tsx
<style dangerouslySetInnerHTML={{ __html: `
  .topbar, header.header, footer.footer, .mobile-bottom-bar { display: none !important; }
` }} />
```

### Priorita 3: QR background — bezpečný inset
**Soubor:** `app/globals.css`, řádek ~13293-13301

```css
.qr-bg {
  position: fixed;
  inset: 0;              /* ZMĚNA: bylo -40px */
  transform: scale(1.15); /* ZMĚNA: zvětšit pro blur efekt */
  /* rest unchanged */
}
```

### Priorita 4: Review translated bubble overflow
**Soubor:** `app/globals.css`, řádek ~15860

```css
.rev-item {
  /* existing */
  overflow: clip; /* PŘIDAT — zabrání bubble přesahu */
}
```
POZOR: Tím se ořízne i translated bubble. Alternativně přesunout bubble mimo rev-item (Portal pattern), nebo přidat na bubble:
```css
.rev-item-translated-bubble {
  /* existing */
  max-width: min(320px, calc(100vw - 48px));
  right: 0;
  /* Pokud bubble přesáhne vpravo: */
  transform: translateX(min(0px, calc(100vw - 100% - 48px)));
}
```

---

## SOUBORY K EDITACI

| Soubor | Priorita | Změna |
|--------|----------|-------|
| `app/globals.css` ~58 | P1 | `overflow-x: hidden` fallback |
| `app/[locale]/recenze/nova/[slug]/page.tsx` | P2 | Skrýt header/footer na QR page |
| `app/globals.css` ~13294 | P3 | `.qr-bg { inset: 0; scale: 1.15 }` |
| `app/globals.css` ~15860 | P4 | `.rev-item { overflow: clip }` nebo bubble fix |

## RIZIKOVÁ ÚROVEŇ
**NÍZKÁ** — CSS changes + 1 inline style tag. Žádná funkční logika, žádné DB.
