# QA — Admin Override směn (Task #35)

Datum: 2026-09-27
Kontrolor: agent/kontrolor
Výsledek: **PASS** (7/7 bodů, 1 nález — není blocker)

---

## 1. lib/admin-actions.ts — adminOverrideShift()

**Status: PASS**

- `requireAdmin()` ✓ — pouze admin/manager
- Bypass kapacity a seniority: žádný `getShiftCapacity()` ani `getSeniorityStatus()` volání — přímý INSERT/UPDATE ✓
- `override_by = user.id`, `override_reason = overrideReason` uloženy v obou větvích ✓
- **UPDATE větev** (existing shift): `UPDATE shift_requests SET ..., status = 'approved', approved_by = ?, override_by = ?, override_reason = ?` ✓
- **INSERT větev** (nový shift): `INSERT INTO shift_requests (..., status, approved_by, override_by, override_reason) VALUES (..., 'approved', ...)` — přímý INSERT jako `'approved'` ✓
- `girl_notifications` INSERT `type = 'shift_override'` — obaleno try/catch (best-effort) ✓
- Redirect na `?tab=override` po dokončení ✓

---

## 2. lib/admin-actions.ts — adminDeleteShift()

**Status: PASS**

- `requireAdmin()` ✓
- Načte girl_id, day_of_week, shift_type před DELETE (pro notifikaci) ✓
- `DELETE FROM shift_requests WHERE id = ?` ✓
- `girl_notifications` INSERT `type = 'shift_deleted'` — obaleno try/catch ✓
- `void user;` — přítomno (suppress unused variable warning) ✓
- Redirect na `?tab=override` ✓

---

## 3. page.tsx — tab "Override směn"

**Status: PASS**

- 3 taby přítomny: "Rozvrhy", "Ke schválení", "Override směn" (řádky 549–583) ✓
- Tab `override` se zobrazí při `tab === 'override'` ✓
- Link `href="...?tab=override"` správný ✓

---

## 4. page.tsx — formulář pro override

**Status: PASS**

Formulář `action={adminOverrideShift}` obsahuje:
- `girl_id` (select z aktivních dívek) ✓
- `week_start` (tento týden / příští týden) ✓
- `day_of_week` (select Pondělí–Neděle) ✓
- `shift_type` (Ranní / Odpolední / Celý den) ✓
- `location_id` (select poboček, volitelný) ✓
- `override_reason` (text input, volitelný) ✓
- Submit button "Přidat / přepsat směnu" ✓

---

## 5. page.tsx — přehled existujících směn

**Status: PASS**

- SQL query: `WHERE sr.week_start >= date('now', '-7 days')` — zobrazí posledních ~14 dní ✓
- `LEFT JOIN users u ON u.id = sr.override_by` — zobrazí email admina kdo overridoval ✓
- Override badge: `{req.overrideBy && <span> · Override{req.overrideByEmail}...` ✓
- Status barevné labely (pending/approved/rejected/activated) ✓

---

## 6. page.tsx — smazat tlačítko

**Status: PASS**

```tsx
<form action={adminDeleteShift}>
  <input type="hidden" name="request_id" value={req.id} />
  <button type="submit" className="admin-action-btn danger">Smazat</button>
</form>
```
Přítomno pro každou směnu v přehledu ✓

---

## 7. TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047, pre-existující)
```
0 nových chyb.

---

## Nález (není blocker)

**Script v `dangerouslySetInnerHTML`** (řádek 1144): Add-schedule modal obsahuje inline `<script>` přes `dangerouslySetInnerHTML` pro preset→čas synchronizaci. Funguje s JS zapnutým, ale nevyžaduje ho (form posílá `start_X`/`end_X` přímo). Preexistující pattern, nesouvisí s override implementací.

---

## Celkový souhrn

| Bod | Status |
|-----|--------|
| adminOverrideShift() — bypass kapacity+seniority | **PASS** |
| adminOverrideShift() — UPDATE existující shift | **PASS** |
| adminOverrideShift() — INSERT jako 'approved' | **PASS** |
| adminOverrideShift() — override_by/override_reason audit | **PASS** |
| adminDeleteShift() — DELETE + girl_notifications | **PASS** |
| page.tsx — tab "Override směn" + formulář | **PASS** |
| page.tsx — přehled směn + smazat tlačítko | **PASS** |
| TypeScript | **PASS** |

**OVERALL: PASS** — implementace admin override odpovídá zadání.
