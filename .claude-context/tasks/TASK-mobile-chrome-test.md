# TASK-7: Chrome Test — Mobile Admin Responsiveness

**Datum:** 2026-12-13  
**Tester:** TEST-CHROME  
**Viewport:** 375px × 812px (iPhone SE / standardní mobile)  
**URL:** https://www.lovelygirls.cz

---

## Výsledky

### Login

**BLOCKER — Credentials nefungují na produkci**

- Testovací účet `testchrome@hairland.cz / Test123!` je určen pro hairland.cz, **ne** pro lovelygirls.cz admin panel
- Pokus o login na `/cs/admin/login` → redirect zpět na `/cs/admin/login?error=invalid`
- Pokus o StudioFlow login na `/booking` → stejná chyba `?error=invalid`
- Admin panel a StudioFlow mají vlastní databázi uživatelů

**Důsledek:** Přímé testování admin stránek na produkci nebylo možné.  
Testování provedeno statickou analýzou CSS kódu (globals.css).

---

## Statická analýza CSS — admin/divky (card grid)

**Soubor:** `/app/globals.css`

### Výsledek: PASS

`.adg-grid` (card grid na admin/divky):

| Breakpoint | CSS grid-template-columns |
|------------|--------------------------|
| Default (desktop) | `repeat(auto-fill, minmax(280px, 1fr))` |
| `≤768px` | `repeat(auto-fill, minmax(220px, 1fr))` |
| **`≤480px` (375px sem patří)** | **`repeat(2, 1fr)`** ✓ |

Na 375px viewportu se grid přepne na 2 sloupce — to je správné chování pro phone.  
Každá karta bude mít `~177px` šířku `((375 - 16×2 - 10) / 2)` — OK.

---

## Statická analýza CSS — admin/divky/[ID] (detail)

### Test A: Two-column layout stacking — PASS

`.girl-detail-grid`:

| Breakpoint | CSS |
|------------|-----|
| Default (desktop) | `grid-template-columns: 200px 1fr` — dva sloupce |
| **`≤900px` (375px sem patří)** | **`grid-template-columns: 1fr`** ✓ — stackuje se |

Stackování funguje od 900px dolů — správné.

### Test B: Fotka max-width — PASS

`.girl-detail-grid > div:first-child` při `≤900px`:
```css
max-width: 180px;
```
Fotka je omezena na `180px` na mobile — přesně splňuje požadavek.  
(globálně: `img` v `.girl-detail-grid` má `width: 100%` uvnitř bloku s `max-width: 180px`)

### Test C: Input fontSize — KRITICKÝ BUG — FAIL

**admin-search input (vyhledávání):**
- Default: `font-size: 13px`
- `≤768px`: `font-size: 13px` (nezměněno)
- `≤480px`: `font-size: 16px !important` ✓ — opraveno pro 480px

**Problem:** Breakpoint `≤768px` stále nastavuje `13px`, ale je přepsán až na `≤480px`.  
Na 375px je výsledná hodnota **16px** (díky `≤480px` rule) — **PASS pro 375px**.

**Detail stránky — inputy (email/heslo v `.girl-detail-grid`):**

Inputy v sekci "Přihlašovací údaje" mají inline styl:
```tsx
const inputStyle = {
  fontSize: '16px',  // ← správně nastaveno inline
  ...
};
```
→ **PASS** — oba inputy (email, password) mají `fontSize: 16px` → bez auto-zoom na iOS.

---

## Souhrn

| Test | Výsledek | Poznámka |
|------|----------|----------|
| Login credentials na produkci | BLOCKER | testchrome@hairland.cz nefunguje pro LG admin |
| admin/divky card grid na 375px | PASS | 2 sloupce, správně |
| Two-column stacking (detail) | PASS | Stackuje se na `≤900px` |
| Fotka max-width 180px | PASS | Správně omezeno CSS |
| Input fontSize ≥ 16px (search) | PASS | 16px platí na ≤480px |
| Input fontSize ≥ 16px (detail form) | PASS | Inline `fontSize: '16px'` |

---

## Závěry

**CSS implementace je správná.** Všechny tři požadované body (stacking, input zoom prevence, foto max-width) jsou korektně implementovány v globals.css a zdrojovém kódu.

**Jediný problém:** Chybí funkční test účet pro lovelygirls.cz admin panel.  
Je potřeba vytvořit admin uživatele v produkční databázi nebo sdělit credentials team leaderovi.

---

## Screenshoty

- `mobile-admin-01-login.png` — login stránka 375px
- `mobile-admin-02-after-login.png` — po odmítnutém loginu
