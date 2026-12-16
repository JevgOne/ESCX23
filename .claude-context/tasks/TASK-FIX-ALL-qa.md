# QA Report — TASK #10 (admin mobile + review fix + trust bug fix)

Datum: 2026-12-01
Kontrolor: kontrolor agent

---

## 1. TypeScript check (`npx tsc --noEmit`)

**PASS** — 0 chyb v produkčním kódu.

Jediná chyba je v e2e testovacím souboru:
```
e2e/tests/full-test.spec.ts(26,31): error TS18047: 'sidebarText' is possibly 'null'.
e2e/tests/full-test.spec.ts(26,66): error TS18047: 'sidebarText' is possibly 'null'.
e2e/tests/full-test.spec.ts(26,102): error TS18047: 'sidebarText' is possibly 'null'.
```
Tyto chyby jsou v e2e test souboru, ne v aplikačním kódu. Neblokují build.

---

## 2. CSS — `app/globals.css`

### `.admin-main` min-width:0
**PASS** — řádek 2340: `min-width: 0;` je přítomno.

### Topbar truncation (`.admin-topbar h1` overflow)
**PASS** — řádky 2372-2376:
```css
.admin-topbar h1 {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

### Stat cards 360px
**PARTIAL** — `.stat-cards-grid` (řádek 2622) používá `minmax(200px, 1fr)`, NE 360px.
Existuje `.og-images-grid` (řádek 14882) s `minmax(360px, 1fr)`, ale to je pro OG images, ne obecné stat karty.
Zadání říká "stat cards 360px" — není implementováno na `.stat-cards-grid`. Mohlo se to týkat OG gridu (ten je OK).

### `html`/`body` `overflow-x`
**PASS** — řádky 65-69:
```css
overflow-x: hidden; /* fallback for older Safari < 16 */
overflow-x: clip;
```
Dvojí deklarace: `hidden` jako fallback pro starší Safari, pak `clip` pro moderní prohlížeče. Správně.

### `.rev-item` overflow:clip
**PASS** — řádek 15880: `overflow: clip;` je přítomno.

### `.qr-bg` inset:0
**PASS** — řádek 13300: `inset: 0;` je přítomno.

---

## 3. `app/[locale]/(admin)/admin/og/page.tsx` — grid minmax 280px

**PASS** — řádek 35:
```css
.og2-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); ... }
```
Správně 280px.

---

## 4. `app/[locale]/recenze/nova/[slug]/page.tsx` — `hideLayoutChrome` style tag

**PASS** — řádek 200:
```tsx
const hideLayoutChrome = <style dangerouslySetInnerHTML={{ __html: '.topbar, header.header, footer.footer, .mobile-bottom-bar { display: none !important; }' }} />;
```
Používá se na řádcích 205 a 224 (v obou větvích — `sent` i formulář).

---

## 5. `lib/booking-actions.ts` — trust/loyalty volání

### `completed` path: `updateTrustScore` + `calculateTrustLevel` + `checkLoyaltyDiscount`
**PASS** — řádky 637-675:
- `updateTrustScore(clientId, 'completed_visit', ...)` — řádek 652
- `calculateTrustLevel(visits, noShows)` — řádek 667
- `checkLoyaltyDiscount(visits, newTrust)` — řádek 675

Všechny tři funkce jsou volány v `completed` větvi.

### `no_show` path: `calculateTrustLevel`
**PASS** — řádky 609-634:
- `updateTrustScore(clientId, 'no_show', ...)` — řádek 617
- `calculateTrustLevel(...)` — řádek 627

Obě funkce volány v `no_show` větvi.

---

## 6. `lib/client-queries.ts` — `regularSince` threshold 5 (ne 3)

**PASS** — řádek 287:
```ts
regularSince: Number(r.total_visits) >= 5 ? 5 : null,
```
Threshold je 5. Správně.

---

## Souhrn

| Check | Stav |
|---|---|
| TypeScript (produkční kód) | PASS |
| `.admin-main` min-width:0 | PASS |
| Topbar truncation | PASS |
| `html`/`body` overflow-x (clip + hidden fallback) | PASS |
| `.rev-item` overflow:clip | PASS |
| `.qr-bg` inset:0 | PASS |
| OG grid minmax 280px | PASS |
| `hideLayoutChrome` style tag | PASS |
| `completed` path — updateTrustScore + calculateTrustLevel + checkLoyaltyDiscount | PASS |
| `no_show` path — calculateTrustLevel | PASS |
| `regularSince` threshold = 5 | PASS |
| Stat cards 360px | POZOR — viz níže |

### Jediná nejasnost

**`.stat-cards-grid` minmax** — zadání uvádí "stat cards 360px", ale `.stat-cards-grid` stále používá `minmax(200px, 1fr)`. Jestli se tím myslel OG images grid (ten má `minmax(360px, 1fr)` v `.og-images-grid`), pak je vše OK. Pokud se to mělo změnit na obecných stat kartách, nebyl tento fix implementován.

### TypeScript e2e error

3 TS chyby v `e2e/tests/full-test.spec.ts` — neblokují build aplikace, ale e2e testy by měly být opraveny (nullable check pro `sidebarText`).

---

**Celkový verdikt: PASS s jednou otázkou ke stat-cards-grid a e2e TS chybami.**
