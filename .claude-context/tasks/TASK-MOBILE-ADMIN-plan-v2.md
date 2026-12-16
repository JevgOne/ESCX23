# TASK: Admin panel mobile responsiveness — plán v2

**Datum:** 2026-12-13
**Status:** Analýza hotová, plán připraven

---

## Kontext — co už bylo opraveno (prosinec 2026)

Předchozí plán (`TASK-FIX-ADMIN-MOBILE-plan.md` a `TASK-MOBILE-ADMIN-plan.md`) identifikoval a opravil:

1. **girl-detail-grid stacking breakpoint** — přesunuto z 768px na 900px (sjednoceno se sidebar hide) — HOTOVO
2. **DataTable CSS konflikty** — odstraněny Block A (min-width:600px), Block C (overhaul data-table rules), Block D (duplicitní card layout) — HOTOVO
3. **white-space:nowrap** — selector změněn na `table:not(.data-table)` — HOTOVO
4. **admin-main min-width:0** — přidáno — HOTOVO
5. **admin-topbar h1 truncation** — overflow/ellipsis přidáno — HOTOVO
6. **admin-shell max-width:100vw** — přidáno v 900px breakpointu — HOTOVO

QA z 2. prosince 2026 potvrdilo: všechny fixy implementovány, build prošel.

---

## Aktuální stav CSS pro problémové stránky

### 1. Girl detail page (`admin/divky/[id]/page.tsx`)

**Layout:**
- Base: `girl-detail-grid { grid-template-columns: 200px 1fr }` (řádek 2345)
- `@media (max-width: 900px)`: stackuje na `1fr` (řádek 15907) — FUNGUJE

**Zbývající problémy na mobilu:**

#### P1: Fotka při stacknutí zabírá celý viewport
Když grid stackne na 1fr, fotka s `aspectRatio: '3/4'` a `width: 100%` na 375px telefonu = 375×500px fotka. To zabírá celou obrazovku, uživatel musí scrollovat dolů k datům.

**Fix:** Na mobile omezit šířku fotky (max ~150-200px, centrovat) nebo změnit aspect ratio na čtverec.

```css
@media (max-width: 900px) {
  .girl-detail-grid > div:first-child {
    max-width: 200px;
    margin: 0 auto;
  }
  .girl-detail-grid > div:first-child img {
    aspect-ratio: 1 / 1;
    border-radius: 50%;
  }
}
```

#### P2: Inline `fontSize: '14px'` na inputech
Soubor `page.tsx` řádek 101: `inputStyle` má `fontSize: '14px'`. Na iOS Safari input s font-size < 16px způsobí auto-zoom při focusu.

**Fix:** Změnit inline `fontSize` na `'16px'` v `inputStyle`, nebo lépe: přidat CSS class místo inline stylů.

```tsx
// page.tsx řádek 101 — změnit:
const inputStyle = { ..., fontSize: '16px', ... };
```

#### P3: Inline styly neumožňují responsive override
Celá stránka používá inline `style` props (cardStyle, sectionTitle, inputStyle). CSS media queries NEMOHOU overridovat inline styly (inline má nejvyšší specificitu). To je architektonický problém — ale pro minimální fix stačí `!important` v media queries nebo přechod na CSS classes.

**Doporučení:** Extrahovat inline styly do CSS tříd v `globals.css`:
- `.gd-card` (card wrapper)
- `.gd-section-title` (section heading)
- `.gd-input` (input fields)

Pak media query snadno overriduje.

#### P4: Tlačítka "Akce" na mobilu
Řádek 260: `display: 'flex', gap: '10px', flexWrap: 'wrap'` — inline styl. Tlačítka (`admin-btn-primary`) se na 480px mění na `width: 100%` (řádek 17969), ale protože jsou v inline flex kontejneru, `width: 100%` nemusí fungovat správně.

**Fix:** Přidat CSS class na action buttons wrapper, nastavit `flex-direction: column` na mobilu.

---

### 2. Girls list page (`admin/divky/page.tsx`)

**Layout:**
- Base: `adg-grid { grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)) }` (řádek 2995)
- `@media (max-width: 768px)`: `repeat(auto-fill, minmax(220px, 1fr))` (řádek 17947)
- `@media (max-width: 480px)`: `repeat(2, 1fr)` (řádek 18034)
- Photo aspect ratio mění se na `1:1` pod 768px (řádek 17951)

**Toto funguje správně.** Girls list page NEPOUŽÍVÁ tabulku — je to card grid. Na mobilu karty responsivně reagují.

**Drobné vylepšení:**

#### P5: Toolbar na mobilu — "+ Nova divka" tlačítko
Na 480px se `admin-btn-primary` rozšíří na 100% width, ale v `.adg-toolbar` (který je `flex-direction: column` na 768px) to funguje. Nicméně na 768px+ je toolbar flex-row a tlačítko má `whiteSpace: 'nowrap'` inline — OK.

#### P6: Filter pills na velmi úzkých telefonech
Filters mají `overflow-x: auto` s hidden scrollbar (řádky 17938-17945). Funguje, ale uživatel nevidí indikaci scrollu.

**Nice-to-have:** Přidat jemný gradient fade na pravém okraji pro indikaci dalšího obsahu.

---

## Implementační plán

### Priorita 1: Kritické fixy (P2)

**Soubor:** `app/[locale]/(admin)/admin/divky/[id]/page.tsx`

```diff
- const inputStyle = { width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', padding: '9px 12px', color: '#fff', fontSize: '14px', boxSizing: 'border-box' as const };
+ const inputStyle = { width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', padding: '9px 12px', color: '#fff', fontSize: '16px', boxSizing: 'border-box' as const };
```

### Priorita 2: Mobile photo sizing (P1)

**Soubor:** `app/globals.css`

Přidat do existujícího `@media (max-width: 900px)` bloku:

```css
/* Girl detail — compact photo when stacked */
.girl-detail-grid > div:first-child {
  max-width: 180px;
}
```

### Priorita 3: Inline styly → CSS classes (P3, P4) — OPTIONAL

Tohle je větší refactor. Pro minimální MVP stačí P1+P2. Extrakce inline stylů do CSS classes by ale umožnila plnohodnotný responsive design na girl detail page.

**Nové CSS třídy:**

```css
.gd-card {
  background: var(--color-bg-card);
  border: 1px solid var(--color-line);
  border-radius: 12px;
  padding: 20px;
  margin-bottom: 20px;
}
.gd-section-title {
  font-size: 12px;
  color: var(--color-coral);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  margin-bottom: 16px;
}
.gd-input {
  width: 100%;
  background: rgba(0,0,0,0.3);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 8px;
  padding: 9px 12px;
  color: #fff;
  font-size: 16px;
  box-sizing: border-box;
}
.gd-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

@media (max-width: 768px) {
  .gd-card { padding: 16px; }
  .gd-actions { flex-direction: column; }
  .gd-actions > * { width: 100%; text-align: center; }
}
@media (max-width: 480px) {
  .gd-card { padding: 12px; margin-bottom: 12px; }
}
```

Pak v TSX nahradit inline styly za className: `cardStyle` → `className="gd-card"`, atd.

---

## Soubory k editaci

| Soubor | Priorita | Změna |
|--------|----------|-------|
| `app/[locale]/(admin)/admin/divky/[id]/page.tsx` | P1 | fontSize 14px → 16px |
| `app/globals.css` | P2 | girl-detail photo max-width na mobile |
| `app/globals.css` + `page.tsx` | P3 (optional) | inline styly → CSS classes |

## Riziková úroveň

- **P1 (fontSize):** NÍZKÁ — 1 řádek, žádný visual impact kromě prevence iOS zoom
- **P2 (photo size):** NÍZKÁ — čistě CSS, snadno revertovatelné
- **P3 (refactor):** STŘEDNÍ — mění JSX strukturu, vyžaduje pozorný review

## Závěr

Většina mobile responsiveness problémů v admin panelu byla vyřešena v prosincovém fixu. Zbývající problémy jsou:
1. iOS zoom na inputech (P1 — jednoduchý fix)
2. Velká fotka na stacknutém girl detail (P2 — CSS fix)
3. Architektonický problém s inline styly (P3 — větší refactor, optional)

Girls list page (adg-grid) **funguje na mobilu správně** — není tam tabulka, je to card grid s responsivními breakpointy.
