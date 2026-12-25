# QA Report — Mobilní fixes round 2 (modal + forms + videa)

**Datum:** 2026-12-18
**Kontrolor:** KONTROLOR
**Task:** #13

---

## Build

**BUILD: OK** — `npx next build` → ✓ Compiled successfully in 5.7s. Žádné chyby.

---

## Fix 1: NewBookingForm modal — max-width + 540px breakpoint

**Soubor:** `components/booking/NewBookingForm.tsx`

**CSS syntaxe:**
Všechny bloky mají párové závorky. Základní definice `.nbf-modal` i 540px block syntakticky správně. Template literal uzavřen. ✓

**Kontroly:**

| Položka | Hodnota | Stav |
|---|---|---|
| `.nbf-modal` základní definice | `width: 520px; max-width: 100%; max-height: 90vh` | ✓ |
| `@media (max-width: 540px)` přítomno | ✓ | ✓ |
| `.nbf-modal` v breakpointu | `margin: 0 8px; border-radius: 12px` | ✓ |
| `.nbf-row` stacking | `flex-direction: column; gap: 0` | ✓ |
| Padding zmenšen | body/header/footer: `16px` / `14px 16px` | ✓ |
| `.nbf-channels` wrap | `flex-wrap: wrap` | ✓ |
| `.nbf-steps` scroll | `overflow-x: auto` | ✓ |
| `.nbf-step` | `font-size: 10px; white-space: nowrap` | ✓ |

**Desktop nezasažen:** Všechny nové styly uvnitř `@media (max-width: 540px)`. Základní `.nbf-modal` jen dostala `max-width: 100%` — na desktopu `width: 520px` vítězí nad `100%` pokud je viewport > 520px. ✓

**Breakpoint konflikt:** Žádný — jediný breakpoint v celém souboru. ✓

---

## Fix 2: globals.css — .gf2-new-row v 700px breakpointu

**Soubor:** `app/globals.css:8772`

**CSS syntaxe:** Blok správně uzavřen. ✓

```css
@media (max-width: 700px) {
  .gf2-row,
  .gf2-row-3,
  .gf2-new-row,
  .gf2-new-row-2,
  .gf2-new-row-3 {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .gf2-lang-grid { grid-template-columns: repeat(3, 1fr); }
  .ad-svc-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
}
```

**Kontroly:**

| Položka | Stav |
|---|---|
| `.gf2-new-row` v selektoru | ✓ |
| `.gf2-new-row-2` v selektoru (bonus) | ✓ |
| `.gf2-new-row-3` v selektoru | ✓ |
| `.gf2-row` a `.gf2-row-3` zachovány | ✓ |
| `grid-template-columns: 1fr` | ✓ |

**Cascade analýza — bez konfliktu:**
- Nový 700px breakpoint: L8772, `grid-template-columns: 1fr` (bez `!important`)
- Existující 768px breakpoint: L16074 (`@media (max-width: 768px)`), L16197: `grid-template-columns: 1fr !important`
- Na viewportu ≤700px: platí oba. 768px blok je níže v CSS a má `!important` → vítězí, ale obě hodnoty jsou `1fr` — identický výsledek. ✓
- Na viewportu 701–768px: platí pouze 768px blok (L16074) → `1fr !important`. ✓
- Na viewportu >768px: žádný z obou neplatí → základní definice (desktop). ✓

**Desktop nezasažen.** ✓

---

## Fix 3: Admin videa page — 600px breakpoint

**Soubor:** `app/[locale]/(admin)/admin/divky/[id]/videa/page.tsx:116`

**CSS syntaxe:** Blok správně uzavřen v template literal. ✓

```css
@media (max-width: 600px) {
  .gv-form-row { flex-direction: column; }
  .gv-item { flex-direction: column; align-items: stretch; }
  .gv-thumb { width: 100%; }
  .gv-btn-del { align-self: flex-start; }
  .gv-card { padding: 14px; }
}
```

**Kontroly:**

| Položka | Stav |
|---|---|
| Form row stacking | `flex-direction: column` ✓ |
| Video item stacking | `flex-direction: column; align-items: stretch` ✓ |
| Thumb full width | `width: 100%` ✓ |
| Delete tlačítko align | `align-self: flex-start` ✓ |
| Padding zmenšen | `padding: 14px` (z 20px) ✓ |

**Desktop nezasažen:** Základní `.gv-thumb { width: 160px }` a `.gv-item { display: flex; gap: 14px }` nezměněny. ✓

**Breakpoint konflikt:** Jediný breakpoint v souboru. ✓

---

## Závěr

**QA PROŠLO.** Všechny 3 fixy mají správnou CSS syntaxi, breakpointy nekonfliktují s existujícím kódem, desktop layout nezasažen.
