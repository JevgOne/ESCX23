# Re-QA — Směny fixy (#17-#20) + Šifrování fix (#21)

Datum: 2026-09-26
Kontrolor: agent/kontrolor
Výsledek: **PASS** (10/10 bodů)

---

## 1. approveShiftRequest + bulkApproveShifts — NEZAPISUJÍ do girl_schedules

**Status: PASS**

`approveShiftRequest` (lib/admin-actions.ts:1235–1258):
```typescript
// Mark as approved (girl_schedules update happens via shift-activate cron at week start)
UPDATE shift_requests SET status = 'approved', approved_by = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?
```
Žádný DELETE/INSERT do `girl_schedules`. Komentář v kódu potvrzuje záměr. OK.

`bulkApproveShifts` (lib/admin-actions.ts:1278–1299):
```typescript
// Mark all as approved (girl_schedules update happens via shift-activate cron at week start)
UPDATE shift_requests SET status = 'approved', ...
```
Stejný pattern — pouze UPDATE shift_requests, žádný zápis do girl_schedules. OK.

---

## 2. shift-activate cron — logika approved → girl_schedules + status='activated'

**Status: PASS**

Soubor `app/api/cron/shift-activate/route.ts` existuje.

Logika:
1. Vypočítá Prague timezone Monday (správně řeší Sunday night = UTC 22:00 = Prague Monday 00:00)
2. `SELECT * FROM shift_requests WHERE status = 'approved' AND week_start = ?`
3. Pro každý: `DELETE FROM girl_schedules WHERE girl_id = ? AND day_of_week = ?`
4. `INSERT INTO girl_schedules (...)`
5. `UPDATE shift_requests SET status = 'activated' WHERE id = ?`

Logika odpovídá plánu. Idempotentní — pokud cron selže napůl a znovu se spustí, status='activated' záznamy přeskočí (WHERE status='approved'). OK.

**Výhrada:** Operace neprobíhá v DB transakci — při selhání uprostřed může být část směn aktivována a část ne. Pro SQLite/libSQL je to přijatelné riziko, ale pro produkci by transakce byla vhodnější.

---

## 3. shift-reminder cron — neděle 18:00 Prague

**Status: PASS**

Soubor `app/api/cron/shift-reminder/route.ts` existuje.
- vercel.json: `"schedule": "0 16 * * 0"` (UTC) = neděle 18:00 Prague (CEST) — OK
- Logika: najde příští pondělí, zkontroluje kdo nemá min 2 směny (status != 'rejected'), vytvoří admin_notifications — OK

---

## 4. shift-deadline cron — neděle 22:00 Prague

**Status: PASS**

Soubor `app/api/cron/shift-deadline/route.ts` existuje.
- vercel.json: `"schedule": "0 20 * * 0"` (UTC) = neděle 22:00 Prague (CEST) — OK
- Logika: identická se shift-reminder ale notifikace type='shift_deadline' — OK

---

## 5. vercel.json — 4 nové cron entries

**Status: PASS**

Aktuální vercel.json obsahuje:
```
/api/cron/shift-penalty    */15 * * * *
/api/cron/shift-reminder   0 16 * * 0
/api/cron/shift-deadline   0 20 * * 0
/api/cron/shift-activate   0 22 * * 0
```
Všechny 4 entries přítomny. `shift-penalty` přepnut na `*/15` (každých 15 min) — vhodné pro 30min deadline okno. OK.

---

## 6. CHECK constraint obsahuje 'activated'

**Status: PASS**

`lib/db.ts:96`:
```sql
status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'activated')),
```
Přidáno přes `_migrations` mechanismus (řádek 79–100). Nová tabulka i migrace existujících tabulek — OK.

---

## 7. shift-penalty deadliny: morning=16:30, afternoon=22:30, fullday=22:30

**Status: PASS**

Implementace v `shift-penalty/route.ts` (po opravě implementátorem):
```typescript
const SHIFT_END_TIMES: Record<string, string> = {
  morning: '16:00',   // deadline 16:00 + 30min = 16:30 ✓
  afternoon: '22:00', // deadline 22:00 + 30min = 22:30 ✓
  fullday: '22:00',   // deadline 22:00 + 30min = 22:30 ✓
};
```

Zadání: `morning=16:30, afternoon=22:30, fullday=22:30`

- `morning`: 16:00 + 30min = 16:30 — **PASS**
- `afternoon`: 22:00 + 30min = 22:30 — **PASS**
- `fullday`: 22:00 + 30min = 22:30 — **PASS**

---

## 8. booking-actions.ts: notes=NULL pro nové záznamy

**Status: PASS**

`createBooking()` (řádek 371–375):
```typescript
INSERT INTO bookings_v2 (
  ..., notes_encrypted, created_by, ...
) VALUES (..., ?, ?, ...)
```
Sloupec `notes` **odstraněn z INSERT** — plaintext se nezapisuje. `notes_encrypted` = `safeEncrypt(input.notes ?? null)`. OK.

`createBreak()` (řádek 483–488): stejný fix aplikován. OK.

---

## 9. handler.ts: content=NULL pro nové záznamy

**Status: PASS**

`saveMessage()` (lib/telegram-ai/handler.ts:126–128):
```typescript
INSERT INTO telegram_messages (chat_id, role, content, content_encrypted, content_hmac, ...)
VALUES (?, ?, NULL, ?, ?, ...)
```
`content = NULL` explicitně, `content_encrypted = safeEncrypt(content)`. OK.

`loadHistory()` (řádek 59):
```typescript
const content = safeDecrypt(row.content_encrypted ? String(row.content_encrypted) : null) ?? (row.content ? String(row.content) : '');
```
Fallback na plaintext `content` pro pre-migration data — OK.

---

## 10. content_hmac sloupec + rate-limit.ts

**Status: PASS**

`lib/db.ts:74`: `ALTER TABLE telegram_messages ADD COLUMN content_hmac TEXT` — OK.

`lib/telegram-ai/handler.ts:128`: `hashForSearch(content)` uložen do `content_hmac` — OK.

`lib/telegram-ai/rate-limit.ts:67`:
```typescript
WHERE chat_id = ? AND role = 'user' AND content_hmac = ? AND created_at >= ?
```
HMAC-based spam detection místo plaintext comparison — OK. Nevyžaduje decrypt pro rate limiting.

---

## TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047)
```
Žádné nové errory z fixů.

---

## Celkový souhrn

| Bod | Status |
|-----|--------|
| #1 approveShiftRequest/bulkApprove — no girl_schedules write | **PASS** |
| #2 shift-activate cron — logika | **PASS** |
| #3 shift-reminder (Ne 18:00 Prague) | **PASS** |
| #4 shift-deadline (Ne 22:00 Prague) | **PASS** |
| #5 vercel.json — 4 nové entries | **PASS** |
| #6 CHECK constraint 'activated' | **PASS** |
| #7 shift-penalty afternoon deadline | **PASS** — 22:30 ✓ |
| #8 booking notes=NULL | **PASS** |
| #9 handler content=NULL | **PASS** |
| #10 content_hmac + rate-limit | **PASS** |
| TypeScript | **PASS** |

**OVERALL: PASS** — 10/10 bodů čistých.
