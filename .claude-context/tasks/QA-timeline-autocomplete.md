# QA Report: Timeline grid + Autocomplete + Zdrobněliny

**Datum:** 2026-09-28  
**Kontrolor:** kontrolor  
**Tasky:** #25 (Timeline grid), #24 (Autocomplete), #22 (Zdrobněliny)

---

## VÝSLEDEK: PASS — vše implementováno správně

---

## 1. TypeScript + Build

`npx tsc --noEmit` — PASS (3 pre-existující chyby pouze v e2e/full-test.spec.ts)

`npm run build` — PASS, žádné errory ani varování

---

## 2. TASK #25 — Timeline grid na /booking/dashboard

### Server Component + force-dynamic

Soubor: app/booking/dashboard/page.tsx

- `export const dynamic = 'force-dynamic'` — PASS (řádek 12)
- Žádný `'use client'` — Pure Server Component: PASS
- Data načtena přes `Promise.all([...])` — paralelní DB queries: PASS

### CSS Grid

```ts
const TOTAL_SLOTS = ((23 - 10) * 60) / 30; // = 26 slotů (10:00–23:00)
gridTemplateColumns: `120px repeat(26, 48px)`
```

- Výpočet: 13h × 2 sloty/h = 26 — PASS
- Display contents na řádky: `style={{ display: 'contents' }}` — PASS (umožní subgrid)
- Scrollovatelný wrapper `.tl-scroll` pro horizontální overflow: PASS

### Booking bloky

- `slotSpan()` správně clampuje start na 0 a end na TOTAL_SLOTS: PASS
- `span Math.max(1, ...)` — minimum 1 slot, nikdy 0: PASS
- Multi-slot booking: `style={{ gridColumn: \`span \${span}\` }}` — PASS
- `occupiedSlots` Set zabrání překrytí buněk: PASS
- isDraft: gray style (`tl-st-draft`): PASS
- bookingType='break': `tl-st-break` class: PASS

### Quick-add link

```tsx
href={`/booking/calendar/new?date=${today}&girl=${girl.id}&time=${slotTime}`}
```

- Odkaz na existující `/booking/calendar/new` route: PASS
- Předává date, girl, time jako query params: PASS
- Slot mimo směnu = `tl-off` (neklicatelný div): PASS

### Mobilní fallback

`.tl-mobile` sekce zobrazuje lineární seznam bookingů bez gridu: PASS

### Edge case — přetečení přes půlnoc

`timeToSlot('24:00')` = slot 28, clampováno na TOTAL_SLOTS=26 v slotSpan(). Booking který přesahuje 23:00 bude vizuálně oříznut na konec gridu. Akceptovatelné chování.

---

## 3. TASK #24 — Autocomplete klientů

### Architektura

- `ClientSearchAutocomplete` — `'use client'` komponenta: PASS
- API route: `app/api/booking/clients/search/route.ts` — Server route: PASS
- Autorizace v API: `user.role === 'girl'` → 401: PASS
- Debounce 300ms: PASS

### Fetch logika

- Endpoint: `GET /api/booking/clients/search?q=&filter=&sort=`: PASS
- pageSize=10 pro dropdown: PASS
- Total vrácen → "Zobrazit vsech N výsledků" odkaz: PASS

### UX

- Klik mimo dropdown → `setIsOpen(false)`: PASS (mousedown listener, cleanup v useEffect)
- Timer cleanup v useEffect: PASS (no memory leak)
- Prázdný query → `setResults([])`, zavřít dropdown: PASS
- Fallback: form submit = full-page search `/booking/clients?q=...`: PASS
- "Zadny klient nenalezen" stav: PASS

### Bezpečnost

- API autorizace: PASS
- Input je předáván do `getClientList({ search: q })` — parametrizované SQL: PASS
- `autoComplete="off"` na inputu — browser autocomplete vypnutý: PASS

### WARN: handleSubmit jako MouseEventHandler

```tsx
onClick={handleSubmit as unknown as React.MouseEventHandler}
```

Double-cast přes `unknown` — TypeScript obcházení. Funkce očekává `FormEvent`, dostane `MouseEvent`. Funguje runtime (event.preventDefault() selže na MouseEvent ale navigace proběhne), ale typ je nesprávný. Nekritické — alternativa: extrahovat navigaci do samostatné funkce.

---

## 4. TASK #22 — České zdrobněliny v fuzzy aliasech

### Pokrytí

Přidáno k existujícím aliasům pro jména relevantní pro agenturu:

| Jméno | Zdrobněliny |
|-------|-------------|
| Katy/Caty | katka, katuska |
| Viktoria | viky, vikca |
| Emily | emca, emicka |
| Nicole/Nika | niky, nikca, nikuska |
| Kim | kimca, kimicka, kimmy |
| Anna | anicka, anka, aninka, anecka, anulka |
| Natalie | natka, natuska |
| Barbora | bara, barca, baruska |
| Veronika | veruse, verca |
| Dominika | dominicka |
| Daniela | danka, danecka |
| Petra | petricka, petruse |
| Simona | simonka |
| Lucie | lucinka |
| Tereza | terezka |
| Aneta | anetka |
| Andrea | andulka |
| Kristyna | kristynka |
| Sara | sarka, saruska |
| + nová jména: Dana, Eliska, Jessica, Luna, Lyra, Rebeca | |

Obousměrné aliasy (zdrobněliny jako klíče i hodnoty): PASS — např. `emca: ['emily', ...]`

### Test cases (klíčové)

- emca → emily: score=0 (alias match) — PASS
- viky → viktoria: score=0 (alias match) — PASS
- kimca → kim: score=0 (alias match) — PASS
- nika → nicole/nikola: score=0 (alias match) — PASS

---

## Závěr

| Check | Status |
|-------|--------|
| TSC --noEmit | PASS |
| npm run build | PASS |
| Timeline: Server Component + force-dynamic | PASS |
| Timeline: CSS Grid výpočet (26 slotů) | PASS |
| Timeline: booking bloky span, clamping | PASS |
| Timeline: quick-add link s params | PASS |
| Timeline: isDraft + break typy | PASS |
| Timeline: mobilní fallback | PASS |
| Autocomplete: Client Component + API route | PASS |
| Autocomplete: autorizace (girl → 401) | PASS |
| Autocomplete: debounce, cleanup, close | PASS |
| Autocomplete: fallback form submit | PASS |
| Autocomplete: handleSubmit double-cast | WARN (nekritické) |
| Zdrobněliny: 20+ jmen pokryto obousměrně | PASS |
| Zdrobněliny: obousměrné aliasy | PASS |

APPROVE.
