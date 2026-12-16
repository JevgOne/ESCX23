# QA Report: Escort Fáze 1 — DB migrace + admin girl_type

**Datum:** 2026-09-28
**Task:** TASK-035
**Kontrolor:** kontrolor

---

## Výsledek: PASS

Build OK, TSC OK, všechny 4 soubory zkontrolovány.

---

## Checklist

### 1. lib/db.ts — DB migrace

- [x] `ALTER TABLE girls ADD COLUMN girl_type TEXT DEFAULT 'apartment'` — přítomno
- [x] `ALTER TABLE girl_applications ADD COLUMN girl_type TEXT DEFAULT 'apartment'` — přítomno
- [x] NULL location_id guard správně vylučuje `girl_type IN ('escort_only', 'both')` — přítomno
- [x] Migrace jsou v flat array chráněné `_migrations` guard tabulkou — OK

### 2. lib/queries.ts — GirlUpdateData + updateGirlById

- [x] `GirlUpdateData` interface: `girl_type?: string | null` (řádek 1222) — přítomno
- [x] `updateGirlById` SQL: `girl_type=?` v SET klauzuli — přítomno
- [x] Args: `data.girl_type ?? 'apartment'` — správný fallback — přítomno

### 3. lib/admin-actions.ts — updateGirl, createGirl, createGirlFromApplication

- [x] `updateGirl`: `girl_type: getStr('girl_type') ?? 'apartment'` (řádek 110) — přítomno
- [x] `createGirl`: `girl_type` v INSERT columns (řádek 180), `getStr('girl_type') ?? 'apartment'` v args (řádek 232) — přítomno
- [x] `createGirlFromApplication`: `const girlType = app.girl_type ? String(app.girl_type) : 'apartment'` (řádek 346), použito v INSERT (řádek 357) — přítomno

### 4. app/[locale]/(admin)/admin/divky/[id]/edit/page.tsx — select pro girl_type

- [x] `GIRL_TYPE_OPTIONS` konstanta definována (řádky 20–24): apartment / escort_only / both — přítomno
- [x] `g.girl_type` mapován z DB: `gr.girl_type ? String(gr.girl_type) : 'apartment'` (řádek 434) — přítomno
- [x] `<select id="girl_type" name="girl_type" defaultValue={g.girl_type}>` (řádky 542–547) — přítomno
- [x] Select je v Sekci 1 (Základní info), hned vedle status selectu — správné umístění

---

## Build & TSC

- `next build` — PASS
- `tsc --noEmit` — PASS (3 pre-existing chyby v e2e/tests/full-test.spec.ts nesouvisí s tímto taskem)

---

## Závěr

Implementace Escort Fáze 1 je kompletní a správná. Žádné blokkery.

- DB migrace přidávají `girl_type` s defaultem `apartment` na obou tabulkách
- NULL location guard korektně vynechává escort dívky
- Admin formulář zobrazuje select se všemi 3 možnostmi a správně preselektuje hodnotu z DB
- Server action `updateGirl` i `createGirl` i `createGirlFromApplication` předávají `girl_type` s fallbackem na `'apartment'`

