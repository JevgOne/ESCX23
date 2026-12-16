# TASK: GSC 404 Fix — QA Kontrola

**Datum:** 2026-10-13
**Status:** PASSED (s jednou poznámkou)

---

## 1. TypeScript build — OK

```
npx tsc --noEmit --project tsconfig.json
```
Žádné chyby v produkčním kódu. (3 pre-existující chyby v `e2e/tests/full-test.spec.ts` — nesouvisejí s touto změnou.)

---

## 2. Syntaktická správnost redirectů — OK

- Všechna pravidla používají `permanent: true` (301)
- IIFE v sekci G kompiluje bez chyb
- Celkem 90 statických redirect pravidel (extrahováno node scriptem)

---

## 3. Redirect loops — OK

Automatická kontrola (node script):
- **Přímé loops** (source === destination): **0**
- **Chain loops** (A→B→A): **0**

---

## 4. Pořadí pravidel (specifické před catch-all) — OK

**Interview sekce:**
```
/interview-cs/rozhovor-s-emou  → /cs/blog/ema---...  (specifické)
/interview-cs/rozhovor-s-naty  → /cs/blog/naty-...   (specifické)
/interview-cs/:slug             → /cs/blog            (catch-all)
/interview/:slug                → /blog               (catch-all)
```
Pořadí správné — specifické před catch-all.

**Blog sekce:**
```
/blog-cs/jak-si-vybrat-...     → /cs/blog/jak-vybrat-... (specifické)
/blog-cs/:slug                  → /cs/blog/:slug          (catch-all)
```
Pořadí správné.

---

## 5. Sitemap — OK

- `admin/*` a `studio/*` nejsou v sitemap (jsou jen v `headers()` s X-Robots-Tag: noindex)
- `/join` je definovaný v PATHS ale **není** v STATIC_KEYS → nepřidává se do sitemap
- Sitemap obsahuje: homepage, divky, static pages, profily, pobočky, služby, blog, hashtags
- Žádné noindex URL v sitemap

---

## 6. Reverzní kontrola vs. TASK-GSC-FIX-plan.md — OK

| Plán | Implementace | Status |
|------|-------------|--------|
| P0: `/interview-cs/rozhovor-s-emou` → specifický blog slug | ✓ line 99 | SPLNĚNO |
| P0: `/interview-cs/rozhovor-s-naty` → specifický blog slug | ✓ line 100 | SPLNĚNO |
| P0: `/interview-cs/:slug` → `/cs/blog` (ne `:slug` passthrough) | ✓ line 102 | SPLNĚNO |
| P0: `/interview/:slug` → `/blog` (ne `:slug` passthrough) | ✓ line 103 | SPLNĚNO |
| P0: Location aliases cs/apartment/de/uk (20 pravidel) | ✓ lines 118-137 | SPLNĚNO |
| P1: `/profily/:slug/opengraph-image` → `/girl/:slug` | ✓ line 140 | SPLNĚNO |
| P1: `/:locale/soukromi/opengraph-image` → `/:locale/` | ✓ line 141 | SPLNĚNO |

---

## 7. Poznámka — `/escort-prague` redirect

`{ source: '/escort-prague', destination: '/en/hashtag/escort-prague', permanent: true }`

EN locale je bez prefixu (`localePrefix: as-needed`). Redirect na `/en/hashtag/escort-prague`
způsobí mezikrok: next-intl stripuje `/en/` prefix (307) → výsledek `/hashtag/escort-prague` (200).
Celkový řetěz: `/escort-prague` → 301 → `/en/hashtag/escort-prague` → 307 → `/hashtag/escort-prague`.

**Doporučení pro budoucnost:** Změnit destination na `/hashtag/escort-prague` (bez `/en/` prefixu) — ušetří jeden hop.
Není blocking issue, redirecty fungují správně.

---

## 8. GirlCard (Task #8) — OK

**Soubory:** `components/girl/GirlCard.tsx`, `app/globals.css`

### TypeScript
- `GirlCard` interface v `lib/queries.ts` má `height: number | null`, `weight: number | null`, `bust: number | null` (lines 38-40)
- SQL queries explicitně selectují `g.height, g.weight, g.bust` a mapují na `Number()` nebo `null`
- Komponenta renderuje pomocí podmíněného `!= null` — nezobrazí se pokud data chybí

### Překlady cs/en/de/uk
| Klíč | cs | en | de | uk |
|------|----|----|----|----|
| věk | `let` | `yrs` | `J.` | `р.` |
| výška | `cm` | `cm` | `cm` | `см` |
| váha | `kg` | `kg` | `kg` | `кг` |
| prsa | `prsa` | `bust` | `Brust` | `груди` |

Všechny 4 locale pokryty, fallback na EN (`?? YRS_LABEL.en` atd.).

### CSS styly
- `.girl-statline` — flex, gap 16px
- `.girl-stat-cell` — row, baseline align, gap 4px
- `.girl-stat-cell .num` — font-size 13px, coral color
- `.girl-stat-cell .label` — font-size 12px, muted color
- Responzivní: `@media (max-width: 768px)` snižuje font na 12px/11px, gap na 10px

### Výsledek: OK

---

## 9. Rozvrh layout (Task #7) — OK

**Soubory:** `app/[locale]/rozvrh/page.tsx`, `app/globals.css`

### ShiftGroupedGrid odstraněna
- Žádný `.tsx` soubor neobsahuje `ShiftGroupedGrid` — komponenta kompletně pryč
- `rozvrh/page.tsx` importuje `GirlCardGrid` (flat grid) a volá `sortByShift()` (line 227)
- Žádný import `ShiftGroupedGrid` v produkčním kódu

### sortByShift() — logika správná
- `SHIFT_ORDER`: `morning=0, afternoon=1, allday=2, allevening=3, night=4`
- Pokrývá všech 5 hodnot `ShiftCategory` (`morning | afternoon | allday | allevening | night`)
- Fallback `?? 99` pro `null` shiftCategory — bezpečné
- `escort_only` dívky posunuty na konec (priority sort)

### CSS třídy — smazány správně
Grep výsledek: `.rozvrh-shift-group`, `.rozvrh-group-heading`, `.rozvrh-group-count`, `.rozvrh-moon` — **nenalezeny v globals.css**. Zmínky existují pouze v `.claude-context/tasks/` dokumentech (historické plány, ne kód).

### TypeScript — OK
`npx tsc --noEmit` — 0 chyb v produkčním kódu.

### Výsledek: OK

---

## ZÁVĚR

**PASSED.** Všechny změny z Tasků #2, #7 a #8 jsou implementovány správně. Build projde bez chyb, žádné redirect loops, sitemap čistá. GirlCard má korektní typy a překlady. Rozvrh používá flat grid s `sortByShift()`, staré CSS skupin smazáno.
