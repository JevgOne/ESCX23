# QA — Šifrování P2 (#27) + LG fix (#32) (Task #37)

Datum: 2026-09-27
Kontrolor: agent/kontrolor
Výsledek: **PASS** (re-check po opravách implementátorem — 10/10 bodů)

---

## LG fix (#32)

### 1. lib/admin-actions.ts:463 — „Vitej ve StudioFlow!"

**Status: PASS**

Řádek 463 po opravě:
```typescript
'Vitej ve StudioFlow! Tvuj ucet je pripraveny.',
```
Branding správný ✓. „LovelyGirls" odstraněno.

---

## Šifrování P2 + P2b

### 2. lib/db.ts — ALTER TABLE migrace (5 sloupců)

**Status: PASS**

Přítomno (řádky 84–88):
```sql
ALTER TABLE bookings_v2 ADD COLUMN program_id_encrypted TEXT
ALTER TABLE bookings_v2 ADD COLUMN extras_encrypted TEXT
ALTER TABLE bookings_v2 ADD COLUMN decline_reason_encrypted TEXT
ALTER TABLE bookings_v2 ADD COLUMN cancel_reason_encrypted TEXT
ALTER TABLE shift_requests ADD COLUMN reject_reason_encrypted TEXT
```
Všechny 5 sloupců přidány přes `_migrations` mechanismus (idempotentní) ✓

### 3. lib/db.ts — P2 migrace existujících dat

**Status: PASS**

- Idempotentní guard `_migrations WHERE name = 'encrypt_pii_p2'` ✓
- `program_id → program_id_encrypted` ✓
- `extras → extras_encrypted` ✓
- `reject_reason → reject_reason_encrypted` ✓

### 4. lib/db.ts — P2b migrace existujících dat

**Status: PASS**

- Idempotentní guard `_migrations WHERE name = 'encrypt_pii_p2b'` ✓
- `decline_reason → decline_reason_encrypted` ✓
- `cancel_reason → cancel_reason_encrypted` ✓

### 5. lib/admin-actions.ts — rejectShiftRequest() dual-write

**Status: PASS**

```typescript
UPDATE shift_requests SET status = 'rejected', reject_reason = ?, reject_reason_encrypted = ?
args: [reason, safeEncrypt(reason), requestId]
```
Dual-write ✓. `safeEncrypt` importován ✓.

### 6. lib/booking-actions.ts — cancel_reason dual-write

**Status: PASS**

```typescript
setClauses.push('cancel_reason = ?', 'cancel_reason_encrypted = ?', 'cancelled_at = CURRENT_TIMESTAMP');
args.push(cancelReason ?? null, safeEncrypt(cancelReason ?? null));
```
Dual-write pro `cancelled_client`, `cancelled_girl`, `declined` ✓

### 7. lib/telegram-ai/booking-flow.ts — cancel dual-write

**Status: PASS**

```sql
SET status = 'cancelled_client', cancel_reason = 'Klient zrusil pred potvrzenim',
    cancel_reason_encrypted = ?, ...
```
`safeEncrypt(...)` v args ✓

### 8. lib/telegram-ai/tool-handlers.ts — cancel dual-write

**Status: PASS**

```sql
SET status = 'cancelled_client', cancel_reason = 'Klient zrusil pres AI bota',
    cancel_reason_encrypted = ?, ...
```
`safeEncrypt(...)` v args ✓

### 9. app/api/cron/booking-confirmations/route.ts — cancel dual-write

**Status: PASS**

Oba UPDATE příkazy (expired pending + expired confirmed) obsahují `cancel_reason_encrypted = ?` s `safeEncrypt(...)` v args ✓

### 10. app/api/admin/fix-data/route.ts — cancel dual-write

**Status: PASS**

```sql
SET status = 'expired', cancel_reason = 'Auto-expired: old pending',
    cancel_reason_encrypted = ?, ...
```
`safeEncrypt(...)` v args ✓

### 11. decline_reason — stav

**Status: PASS (dormantní)**

Sloupec `decline_reason_encrypted` přidán, P2b migrace naplnila existující data. Žádný aplikační kód zatím nepíše `decline_reason` (status `declined` existuje v CHECK constraint ale není aktivně používán). Migrace připravena pro budoucí použití — záměrný stav ✓.

### 12. app/[locale]/studio/dostupnost/page.tsx — safeDecrypt + fallback

**Status: PASS**

```typescript
rejectReason: r.reject_reason_encrypted
  ? safeDecrypt(String(r.reject_reason_encrypted))
  : (r.reject_reason ? String(r.reject_reason) : null),
```
Decrypt encrypted, fallback na plaintext ✓

---

## TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047, pre-existující)
```
0 nových chyb.

---

## Celkový souhrn

| Bod | Status |
|-----|--------|
| LG → StudioFlow branding fix (admin-actions.ts:463) | **PASS** |
| db.ts — 5 ALTER TABLE migrací | **PASS** |
| db.ts — P2 migrace (program_id, extras, reject_reason) | **PASS** |
| db.ts — P2b migrace (decline_reason, cancel_reason) | **PASS** |
| rejectShiftRequest() dual-write | **PASS** |
| booking-actions.ts — cancel_reason dual-write | **PASS** |
| booking-flow.ts — cancel_reason dual-write | **PASS** |
| tool-handlers.ts — cancel_reason dual-write | **PASS** |
| booking-confirmations/route.ts — cancel_reason dual-write | **PASS** |
| fix-data/route.ts — cancel_reason dual-write | **PASS** |
| decline_reason dormantní (připraveno) | **PASS** |
| dostupnost/page.tsx safeDecrypt + fallback | **PASS** |
| TypeScript | **PASS** |

**OVERALL: PASS** — všechny body čisté po re-checku.
