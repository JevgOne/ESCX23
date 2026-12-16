# TASK-022 QA — Směny v Studio PWA

Datum: 2026-09-26
Kontrolor: agent/kontrolor
Výsledek: **PARTIAL PASS — 3 kritické bloky chybí (viz sekce 7)**

---

## 1. lib/db.ts — tabulka shift_requests

**Status: PASS s výhradou**

Tabulka `shift_requests` existuje (řádek 1133).

Schéma:
- `girl_id`, `week_start`, `day_of_week`, `shift_type`, `start_time`, `end_time`, `location_id` — OK
- `status CHECK (status IN ('pending', 'approved', 'rejected'))` — přítomno
- `UNIQUE(girl_id, week_start, day_of_week)` — OK (jedna směna na den)

**VÝHRADA (non-bloker pro UI, bloker pro cron):** Plán specifikuje status `'activated'` jako 4. stav (po půlnoční aktivaci), ale CHECK constraint v `db.ts` povoluje pouze `'pending', 'approved', 'rejected'`. Status `'activated'` chybí. Půlnoční aktivační cron by selhal při pokusu o `UPDATE SET status='activated'`.

---

## 2. app/[locale]/studio/dostupnost/ — formulář, validace, min 2 směny

**Status: PASS**

`page.tsx`:
- Zobrazuje 2 týdny (tento + příští) — OK
- Status banner: zelený "Minimum splněno (X směn)" / žlutý "Zbývá vybrat X směny" — OK
- Counter `countActiveShifts()` počítá `pending + approved` — OK
- Minimum 2 (`isMinMet = activeCount >= 2`) — OK
- Tlačítka Ranní/Odpolední/Celý den pro každý den — OK
- Zrušit button pouze pro `pending` (ne pro `approved`) — OK
- Minulé dny jsou `past` (opacity 0.3, pointer-events: none) — OK

`actions.ts`:
- `submitShiftRequest`: validace shiftType, dayOfWeek (0–6), weekStart — OK
- Validace: den nesmí být v minulosti ani dnes — OK
- Validace: pouze thisMonday nebo nextMonday — OK
- `cancelShiftRequest`: DELETE pouze pro `status='pending'` — OK

**POZOR:** Formulář neumožňuje zrušení `approved` směn (tlačítko se nezobrazí) — odpovídá zadání "Rušit schválené nelze".

**Výhrada (UX):** Plán specifikuje "Aktuální týden read-only, Příští týden editovatelný" — implementace zobrazuje OBĚ týdny jako editovatelné (past days jsou disabled, ale není vizuální distinkcecezí "aktuální" vs "příští" sekce). Plán říká "Aktuální týden zobrazuje schválené směny (read-only), editace jen příštího." — UI toto nerozlišuje. Non-bloker pro funkčnost, vizuální nesoulad se zadáním.

---

## 3. lib/admin-actions.ts — approve/reject actions

**Status: KRITICKÝ BUG — nesoulad s plánem**

### approveShiftRequest (řádek 1235)

Implementace **zapíše přímo do `girl_schedules`**:
```
UPDATE shift_requests SET status='approved' ...  ← OK
DELETE FROM girl_schedules WHERE girl_id=? AND day_of_week=?  ← NESOULAD S PLÁNEM!
INSERT INTO girl_schedules ...  ← NESOULAD S PLÁNEM!
```

**Plán (TASK-studio-shifts-plan.md, sekce 1.6 a 1.7):**
> Admin schválí → `UPDATE shift_requests SET status='approved'`
> **⚠ Zatím se NEZAPISUJE do girl_schedules — jen se označí jako schválený**
> Zápis do girl_schedules proběhne až při půlnoční aktivaci (cron)

Implementace ignoruje toto pravidlo a okamžitě zapisuje do `girl_schedules`. Efekt:
- Dívka se zobrazí na /rozvrh okamžitě po schválení (ne až od pondělí po půlnoci)
- Pokud admin schválí v neděli, dívka se zobrazí na veřejném /rozvrh ještě ten den
- Narušuje celou logiku "aktivace po půlnoci"

### bulkApproveShifts (řádek 1297)

Stejný problém — také zapisuje přímo do `girl_schedules` pro každý pending request.

### rejectShiftRequest (řádek 1280)

Status: PASS — správně pouze `UPDATE status='rejected'`, nezapisuje do `girl_schedules`.

---

## 4. admin/schedules — tab "Ke schválení"

**Status: PASS**

- Tab "Ke schválení" existuje (řádek 474–503)
- Badge s počtem pending requestů — OK
- Skupování requestů podle dívky — OK
- Akce: Schválit / Zamítnout pro každý request — OK
- Bulk "Schválit vše" pro dívku — OK
- Reject form umožňuje odůvodnění (input `reason`) — OK

**Výhrada:** Chybí tlačítko "Aktivovat teď" (manuální spuštění aktivační logiky), které plán specifikuje jako zálohu pro případ selhání cronu (sekce 1.6: "Manuální aktivace — tlačítko 'Aktivovat teď'"). Non-bloker pokud cron funguje.

---

## 5. TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047)
```
Žádné chyby v produkčním kódu. Nové soubory (`dostupnost/page.tsx`, `dostupnost/actions.ts`, admin actions) jsou type-correct.

---

## 6. Build check

**Status: PASS**

```
npx next build → úspěšný
```
`/studio/dostupnost` stránka se builduje správně (ƒ Dynamic). Žádné build errors.

---

## 7. Reverzní kontrola — seniorita, kapacitní limit, neděle deadline, aktivace po půlnoci

### 7A. Seniorita

Plán nezmiňuje senioritu jako součást implementace (ČÁST 1). **Status: N/A** — neimplementováno dle plánu.

### 7B. Kapacitní limit

Plán nezmiňuje kapacitní limit (max dívek na směnu). **Status: N/A** — neimplementováno dle plánu.

### 7C. Neděle deadline (22:00)

**Status: CHYBÍ — blokující**

Plán specifikuje:
- Cron neděle 18:00 — připomínka dívkám které nemají min 2 směny
- Cron neděle 22:00 — deadline report pro admina

Implementace: **ani jeden cron neexistuje**. `app/api/cron/shift-reminder/` ani `app/api/cron/shift-deadline/` nebyly vytvořeny. `vercel.json` neobsahuje tyto cron entries.

Dívky nedostávají připomínky. Admin nedostává upozornění o nezadaných směnách.

### 7D. Aktivace po půlnoci

**Status: CHYBÍ — blokující**

Plán specifikuje:
- Cron pondělí 00:00 Prague — `shift-activate` — přepíše `girl_schedules` z approved requestů
- `vercel.json` entry: `"path": "/api/cron/shift-activate", "schedule": "0 22 * * 0"`

Implementace:
- Soubor `app/api/cron/shift-activate/route.ts` **neexistuje**
- `vercel.json` neobsahuje cron entry pro `shift-activate`
- `status='activated'` chybí v CHECK constraintu v `db.ts`

Aktivace po půlnoci jako celek **není implementována**. Kompenzováno tím, že `approveShiftRequest` zapisuje přímo do `girl_schedules` (viz sekce 3) — ale to je přímý rozpor s plánem.

---

## 8. Celkový souhrn

| Bod | Status | Závažnost |
|-----|--------|-----------|
| DB: tabulka shift_requests | PASS s výhradou (`'activated'` chybí v CHECK) | Low |
| Studio UI: formulář, 7 dní, typy směn | PASS | — |
| Studio: min 2 směny validace | PASS | — |
| Studio: zrušit pouze pending | PASS | — |
| admin-actions: approveShiftRequest | **BUG** — zapisuje do girl_schedules okamžitě | **High** |
| admin-actions: rejectShiftRequest | PASS | — |
| admin-actions: bulkApproveShifts | **BUG** — zapisuje do girl_schedules okamžitě | **High** |
| Admin tab "Ke schválení" | PASS | — |
| TypeScript check | PASS | — |
| Build check | PASS | — |
| Cron shift-reminder (neděle 18:00) | **CHYBÍ** | High |
| Cron shift-deadline (neděle 22:00) | **CHYBÍ** | High |
| Cron shift-activate (pondělí 00:00) | **CHYBÍ** | High |
| vercel.json cron entries | **CHYBÍ** (3 entries) | High |
| `status='activated'` v DB CHECK | **CHYBÍ** | Medium |
| Manuální aktivace tlačítko v admin | **CHYBÍ** | Low |

**OVERALL: PARTIAL PASS**

UI a základní workflow (dívka zadává → admin schvaluje) fungují správně.
Celá půlnoční aktivační logika a cron notifikace chybí — to je záměrný odklad nebo chyba implementace?

---

## Doporučení pro implementátora

1. **Rozhodni s leaderem:** Je chybění cron+aktivace záměrné (MVP bez cronu) nebo má být implementováno?
2. Pokud ANO → vytvořit `app/api/cron/shift-activate/route.ts` + `shift-reminder/` + `shift-deadline/`, přidat do `vercel.json`, přidat `'activated'` do CHECK constraintu
3. Pokud NE (okamžitá aktivace je OK pro MVP) → aktualizovat plán aby reflektoval změnu designu
4. V každém případě: sjednotit `approveShiftRequest` se zadáním (buď cron nebo okamžitý zápis — ale musí být konzistentní s dokumentací)
