# QA — Seniorita výběru směn (Task #30)

Datum: 2026-09-27
Kontrolor: agent/kontrolor
Výsledek: **PASS** (5/5 bodů, 1 drobný nález — není blocker)

---

## 1. lib/db.ts — 3 nové migrace

**Status: PASS**

Migrace přítomny (řádky 78–80):
```sql
ALTER TABLE shift_requests ADD COLUMN seniority_rank INTEGER
ALTER TABLE shift_requests ADD COLUMN override_by INTEGER
ALTER TABLE shift_requests ADD COLUMN override_reason TEXT
```
Všechny 3 sloupce přidány přes `_migrations` mechanismus (idempotentní) ✓

Bonus: `ALTER TABLE locations ADD COLUMN max_girls_per_shift INTEGER DEFAULT 3` (řádek 82) — připraveno pro kapacitní limit (Task #25) ✓

---

## 2. actions.ts — getSeniorityStatus() + submitShiftRequest()

**Status: PASS**

### getSeniorityStatus()
- Načte aktivní dívky seřazené `ORDER BY created_at ASC` — správná seniorita ✓
- Rank = 1-based index v tomto poli ✓
- Celkové okno: `SENIORITY_WINDOW_HOURS = 22` (22h / počet dívek) ✓
- `windowMinutes = Math.floor(1320 / totalGirls)` ✓
- Výpočet `effectiveWindowStart`: pokud senior dívka odeslala dříve nebo jí okno vypršelo, okno juniorky se posouvá dopředu ✓
- Edge cases: `totalGirls === 0` → `isOpen: true`, `rank === 0` (neaktivní) → `isOpen: true` ✓
- Vrací: `{ rank, totalGirls, isOpen, opensAt, windowMinutes }` ✓

### submitShiftRequest()
- Seniority check pouze pro `nextWeek` (tento týden vždy otevřený) ✓
- `if (!seniority.isOpen) return;` — tiché zamítnutí ✓
- `INSERT OR REPLACE` ukládá `seniority_rank` pro audit ✓
- Validace: past days, max 2 týdny dopředu — beze změny ✓

---

## 3. page.tsx — seniority banner, zamykání příštího týdne

**Status: PASS**

- `getSeniorityStatus(girlId, nextMonday)` voláno v `Promise.all` ✓
- Locked banner (šedý): `rank > 0 && !seniority.isOpen` → zobrazí rank + čas otevření ✓
- Open banner (zelený): `rank > 0 && seniority.isOpen` → „Tvůj výběr je otevřený!" ✓
- `isLocked = isNextWeek && !seniority.isOpen` — celý příští týden uzamčen ✓
- `isDayDisabled = isPast || isLocked` — správná aplikace na dny ✓
- `force-dynamic` + `revalidate = 0` ✓
- Server Component — žádný `'use client'` ✓

**NÁLEZ (drobný):** CSS je opět inlinováno přes `dangerouslySetInnerHTML` (stejný pattern jako v onboarding/page.tsx). Není blocker.

---

## 4. Logika: rank = created_at ASC, okno = 22h / počet dívek

**Status: PASS**

`ORDER BY created_at ASC` = nejstarší dívka = rank 1 = první volí ✓

Příklad pro 11 dívek:
- `windowMinutes = floor(1320 / 11) = 120` min (2h)
- Rank 1: otevřeno od Ne 00:00
- Rank 2: otevřeno od Ne 02:00
- Rank 11: otevřeno od Ne 20:00 (před deadline 22:00) ✓

Early-open logika: pokud senior odešle dříve nebo jí okno vyprší bez odeslání, juniorka se odemkne dříve. Loop prochází pouze bezprostředně předcházející rank (`break` po prvním nalezení) — efektivní ✓

---

## 5. TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047, pre-existující)
```
0 nových chyb z implementace seniorní logiky.

---

## Celkový souhrn

| Bod | Status |
|-----|--------|
| lib/db.ts — seniority_rank migrace | **PASS** |
| lib/db.ts — override_by migrace | **PASS** |
| lib/db.ts — override_reason migrace | **PASS** |
| getSeniorityStatus() — rank + okno logika | **PASS** |
| getSeniorityStatus() — early-open (senior odeslal/vypršel) | **PASS** |
| submitShiftRequest() — seniority gate | **PASS** |
| submitShiftRequest() — audit seniority_rank | **PASS** |
| page.tsx — seniority banner (locked/open) | **PASS** |
| page.tsx — zamykání příštího týdne | **PASS** |
| Server Component (no 'use client') | **PASS** |
| TypeScript | **PASS** |
| CSS inline (dangerouslySetInnerHTML) | **DROBNÝ NÁLEZ** (není blocker) |

**OVERALL: PASS** — implementace seniorní logiky odpovídá zadání.
