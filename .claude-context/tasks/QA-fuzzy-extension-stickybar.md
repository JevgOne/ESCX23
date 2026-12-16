# QA Report: Fuzzy rozšíření do všech toolů + sticky bar fix

**Datum:** 2026-09-28  
**Kontrolor:** kontrolor

---

## VÝSLEDEK: PASS — obě změny implementovány správně

---

## 1. TypeScript + Build

`npx tsc --noEmit` — **PASS** (3 pre-existující chyby pouze v e2e/full-test.spec.ts, nesouvisí)

`npm run build` — **PASS**, žádné errory ani varování

---

## 2. SIMPLIFY

**Verdikt: OK — výborné zjednodušení kódu**

`resolveGirlId` je centrální helper v `fuzzy-match.ts` — eliminuje duplikaci kódu. Před rozšířením měl každý tool vlastní inline fuzzy fallback logiku (kopii). Po rozšíření: jeden call `resolveGirlId(db, input)` + check `resolved.ok`.

Vzor je konzistentní ve všech 6 místech:
```ts
const resolved = await resolveGirlId(db, input);
if (!resolved.ok) return JSON.stringify({ error: resolved.error, suggestions: resolved.suggestions });
```

---

## 3. REVERZNÍ KONTROLA — Fuzzy rozšíření do všech toolů

### Zadání: `resolveGirlId` helper + `girlName` parametr v 5 toolech

| Tool | resolveGirlId | girlName v tools.ts | Status |
|------|---------------|---------------------|--------|
| `getGirlProfile` | ✅ řádek 173 | ✅ (description: "case-insensitive match") | OK |
| `checkAvailability` | ✅ řádek 280 | ✅ (description: "fuzzy match — pouzij kdyz nemas ID") | OK |
| `getWeekSchedule` | ✅ řádek 306 | ✅ | OK |
| `sendGirlPhoto` | ✅ řádek 556 | ✅ | OK |
| `startBookingFlow` | ✅ řádek 603 | ✅ | OK |
| `subscribeToGirl` | ✅ řádek 628 | ✅ | OK |

**Počet toolů s `resolveGirlId`:** 6 (zadání říkalo 5 — je jich 6, `subscribeToGirl` taky dostalo helper — správně)

**Poznámka:** `getGirlProfile` má v tools.ts description "case-insensitive match" místo "fuzzy match". Drobná nekonzistence v popisu — funkčně ekvivalentní, protože `resolveGirlId` dělá oboje (exact + fuzzy). Nekritické.

### resolveGirlId logika (fuzzy-match.ts:124–176)

Správné pořadí:
1. girlId → verify existence → return
2. girlName → exact LOWER match → return
3. girlName → fuzzy fallback → single/score=0 → auto-pick
4. girlName → fuzzy → více výsledků → disambiguation se `suggestions`
5. girlName → 0 výsledků → error

Identická logika jako v předchozím QA reportu — PASS.

---

## 4. REVERZNÍ KONTROLA — Sticky bar hidden na mobilu

### Zadání: `profile-sticky-bar-desktop` skrýt na mobilu

**CSS (globals.css:16173–16176):**
```css
@media (max-width: 768px) {
  .profile-sticky-bar-desktop {
    display: none !important;
  }
}
```

**PASS** — `display: none !important` uvnitř `@media (max-width: 768px)`.

`!important` je opodstatněné — `.profile-sticky-bar-desktop` má základní definici na řádku 9855 bez display:none, `!important` zajistí že ji mobilní media query přebije spolehlivě i přes případné specificity konflikty.

**Kontrola konfliktu s lightbox:**
```css
/* řádek 4531 */
html.lightbox-active .profile-sticky-bar-desktop {
  z-index: 0 !important;
  position: relative !important;
}
```
Lightbox pravidlo pouze mění `z-index` a `position`, neřeší `display`. Na mobilu: lightbox-active neobnoví `display: flex` (mobil má `display: none !important` z výše — specificity lightbox pravidla je vyšší, ale mění jiné vlastnosti). **Žádný konflikt.**

**Kontrola `.profile-sticky-bar` (mobilní varianta) — stále funguje:**
- Základní definice: `display: none` (skrytý default)
- `@media (max-width: 968px)`: `display: flex` — zobrazí se na mobilu
- `@media (max-width: 768px)` v sekci sticky CTA: `display: flex`, `left:0`, `right:0`, `bottom:0` — mobilní styl
Mobilní `.profile-sticky-bar` tedy zůstává funkční. Fixnuto bylo pouze `.profile-sticky-bar-desktop` (desktop sidebar varianta).

---

## 5. Pokrytí — tools.ts schema

`girlName` parametr přidán do 6 toolů:
- `getGirlProfile`: ✅
- `checkAvailability`: ✅ (`required: ['date']` — girlId/girlName obojí optional)
- `getWeekSchedule`: ✅ (`required: []`)
- `subscribeToGirl`: ✅
- `sendGirlPhoto`: ✅
- `startBookingFlow`: ✅ (`required: ['date']`)

`searchGirls`, `getPricing`, `getClientBookings`, `cancelBooking`, `registerNewClient` — správně bez girlName (nepotřebují).

---

## Závěr

| Check | Status |
|-------|--------|
| TSC --noEmit | PASS |
| npm run build | PASS |
| resolveGirlId helper v fuzzy-match.ts | PASS |
| resolveGirlId použit v 6 toolech | PASS |
| girlName parametr v tools.ts (6 toolů) | PASS |
| profile-sticky-bar-desktop hidden na mobilu | PASS |
| Mobilní .profile-sticky-bar zachován | PASS |
| Lightbox conflict | PASS (žádný konflikt) |
| Drobná nekonzistence v getGirlProfile description | WARN (nekritické) |

**APPROVE.**
