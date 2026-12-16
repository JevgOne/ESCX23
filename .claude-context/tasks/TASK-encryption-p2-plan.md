# Šifrování P2 — bookings_v2 provozní data + shift_requests

Datum: 2026-09-27
Autor: plánovač

---

## 1. Cíl

Šifrovat provozní data v `bookings_v2` a `shift_requests` aby útočník s přístupem k DB nemohl zjistit:
- **KDY** se rezervace konala (datum, čas)
- **CO** se dělo (program, příplatky)
- **KDY** má dívka směnu (den, typ, časy)

---

## 2. Sloupce v bookings_v2 — rozhodnutí per sloupec

### 2.1 Celkový impact: 88 výskytů `bookings_v2` ve 13 souborech

| Sloupec | Typ | Šifrovat? | HMAC? | Důvod |
|---------|-----|-----------|-------|-------|
| `date` | TEXT (YYYY-MM-DD) | **NE** | — | Range queries, 4 indexy, 20+ WHERE |
| `start_time` | TEXT (HH:MM) | **NE** | — | Conflict detection `< ?`, `> ?` |
| `end_time` | TEXT (HH:MM) | **NE** | — | Conflict detection `< ?`, `> ?` |
| `program_id` | INTEGER | **ANO** | NE | Jen display, žádný WHERE/JOIN |
| `extras` | TEXT (JSON) | **ANO** | NE | Jen display, žádný WHERE |
| `duration_minutes` | INTEGER | **ANO** | NE | Display only v booking detailu |
| `price` | INTEGER | **ANO** | NE | Display + SUM v statistikách |
| `notes` | TEXT | ✅ HOTOVO | — | P1 šifrování (`notes_encrypted`) |
| `girl_notes` | TEXT | ✅ HOTOVO | — | P1 šifrování (`girl_notes_encrypted`) |
| `decline_reason` | TEXT | **ANO** | NE | Textové pole, může obsahovat PII |
| `cancel_reason` | TEXT | **ANO** | NE | Textové pole, může obsahovat PII |
| `booking_code` | TEXT | **NE** | — | Používá se pro lookup `WHERE booking_code = ?` |

### 2.2 Proč NELZE šifrovat date/start_time/end_time

**88 výskytů `bookings_v2` ve 13 souborech.** Z toho date/time se používá v:

| # | Soubor | Query | Sloupce v WHERE |
|---|--------|-------|-----------------|
| 1 | `lib/booking-actions.ts:145` | Slot conflict per day | `WHERE date = ?` |
| 2 | `lib/booking-actions.ts:241` | Girl's slots for day | `WHERE girl_id = ? AND date = ?` |
| 3 | `lib/booking-actions.ts:323` | Conflict check | `WHERE date = ? AND start_time < ? AND end_time > ?` |
| 4 | `lib/booking-actions.ts:371` | CREATE booking | INSERT `date, start_time, end_time` |
| 5 | `lib/booking-actions.ts:454` | Conflict check (break) | `WHERE date = ? AND start_time < ? AND end_time > ?` |
| 6 | `lib/booking-actions.ts:483` | CREATE break | INSERT `date, start_time, end_time` |
| 7 | `lib/studio-queries.ts:61` | Girl's day bookings | `WHERE girl_id = ? AND b.date = ?` |
| 8 | `lib/studio-queries.ts:184` | Count bookings/day | `WHERE girl_id = ? AND date = ?` |
| 9 | `lib/studio-queries.ts:217` | Day points | `WHERE girl_id = ? AND date = ?` |
| 10 | `lib/studio-queries.ts:238` | Week stats | `WHERE date >= ? AND date <= ?` |
| 11 | `lib/booking-queries.ts:148` | Calendar view | `WHERE b.date >= ? AND b.date <= ?` |
| 12 | `lib/client-queries.ts:160` | Last visit | `ORDER BY b.date DESC` |
| 13 | `lib/client-queries.ts:196` | Last visit (search) | `ORDER BY b.date DESC` |
| 14 | `lib/telegram-ai/booking-flow.ts:374` | Slot conflict | `WHERE date = ? AND start_time < ? AND end_time > ?` |
| 15 | `lib/telegram-ai/booking-flow.ts:470` | CREATE booking | INSERT `date, start_time, end_time` |
| 16 | `lib/telegram-ai/booking-flow.ts:1127` | Available slots | `WHERE date = ? AND start_time/end_time` |
| 17 | `lib/telegram-ai/booking-flow.ts:1217` | Next booking | `WHERE date = ? AND start_time > ?` |
| 18 | `lib/telegram-ai/tool-handlers.ts:393` | Active bookings | `WHERE date >= ?` |
| 19 | `lib/telegram-ai/tool-handlers.ts:418` | History | `WHERE date < ?` |
| 20 | `app/api/cron/booking-confirmations/route.ts:37` | Pending confirmations | `WHERE needs_confirmation = 1` (SELECT date) |
| 21 | `app/api/cron/booking-confirmations/route.ts:95` | Expired check | SELECT date |
| 22 | `app/api/cron/booking-confirmations/route.ts:139` | Reminder check | SELECT date |

**Typy queries které šifrování rozbije:**
- **Range:** `date >= ?`, `date BETWEEN ? AND ?`, `date < ?` → HMAC nefunguje
- **Ordering:** `ORDER BY date DESC` → encrypted hodnota nemá pořadí
- **Comparison:** `start_time < ? AND end_time > ?` → conflict detection
- **Index:** `idx_bv2_girl_date`, `idx_bv2_slot` → encrypted data = neefektivní index

### 2.3 Sloupce co JDOU šifrovat — žádný WHERE/JOIN/INDEX

| Sloupec | Výskyt v SELECT | Výskyt v WHERE | Šifrovatelný |
|---------|----------------|----------------|--------------|
| `program_id` | ~5x (display) | 0x | ANO |
| `extras` | ~2x (display) | 0x | ANO |
| `duration_minutes` | ~8x (display) | 0x | ANO |
| `price` | ~6x (display, SUM) | 0x | ANO* |
| `decline_reason` | ~1x (display) | 0x | ANO |
| `cancel_reason` | ~1x (display) | 0x | ANO |

*`price` se používá v SUM/COALESCE pro statistiky — šifrování znemožní DB-level agregaci. Nutno aggregovat v app vrstvě.

---

## 3. Sloupce v shift_requests — rozhodnutí per sloupec

### 3.1 Celkový impact: 19 výskytů ve 6 souborech

| Sloupec | Typ | Šifrovat? | HMAC? | Důvod |
|---------|-----|-----------|-------|-------|
| `week_start` | TEXT (YYYY-MM-DD) | **NE** | — | UNIQUE constraint, cron equality query |
| `day_of_week` | INTEGER (0-6) | **NE** | — | UNIQUE constraint |
| `shift_type` | TEXT (enum) | **NE** | — | CHECK constraint `IN ('morning','afternoon','fullday')` |
| `start_time` | TEXT (HH:MM) | **NE** | — | Cron kopíruje plaintext → `girl_schedules` |
| `end_time` | TEXT (HH:MM) | **NE** | — | Cron kopíruje plaintext → `girl_schedules` |
| `reject_reason` | TEXT | **ANO** | NE | Volný text, může obsahovat PII |

### 3.2 Proč NELZE šifrovat provozní sloupce

| Sloupec | Constraint/Query | Problém |
|---------|-----------------|---------|
| `week_start` | `UNIQUE(girl_id, week_start, day_of_week)` | UNIQUE na encrypted = nefunkční |
| `week_start` | `WHERE week_start = ?` (3x: crony) | HMAC by fungoval, ale UNIQUE ne |
| `day_of_week` | `UNIQUE(girl_id, week_start, day_of_week)` | Stejný problém |
| `shift_type` | `CHECK (shift_type IN (...))` | CHECK na encrypted = porušení |
| `start_time` | cron `shift-activate` → INSERT girl_schedules | Potřebuje plaintext pro zápis |
| `end_time` | cron `shift-activate` → INSERT girl_schedules | Potřebuje plaintext pro zápis |

**shift_requests nejsou PII** — obsahují pracovní rozvrhy (typ směny, den), ne osobní údaje klientů. Útočník vidí "dívka #46 má ranní směnu v pondělí" — bez jména, kontaktu, nic identifikovatelného.

---

## 4. HMAC analýza — kde by byl potřeba

### 4.1 bookings_v2

| Sloupec | Query typ | HMAC použitelný? |
|---------|-----------|-----------------|
| `date` | `= ?` (equality) | ANO — ale taky `>= ?`, `<= ?`, `BETWEEN` | 
| `date` | `>= ?` (range) | **NE** — HMAC nefunguje pro range |
| `start_time` | `< ?` (comparison) | **NE** |
| `end_time` | `> ?` (comparison) | **NE** |
| `program_id` | nikdy v WHERE | Nepotřeba |
| `booking_code` | `= ?` | HMAC by fungoval, ale booking_code není PII |

**Verdikt:** I kdyby existoval HMAC pro `date`, polovina queries jsou range — musely by se přepsat na full table scan + app-level filter. Nereálné pro produkci.

### 4.2 shift_requests

| Sloupec | Query typ | HMAC použitelný? |
|---------|-----------|-----------------|
| `week_start` | `= ?` (equality) | ANO — ale UNIQUE constraint na plaintext |
| `day_of_week` | UNIQUE | NE — UNIQUE na HMAC = collision risk |
| `shift_type` | CHECK | NE |

**Verdikt:** I s HMAC by UNIQUE + CHECK constrainty zůstaly broken.

---

## 5. Implementační plán — co šifrujeme

### 5.1 DB změny (lib/db.ts)

```sql
-- bookings_v2: P2 šifrování
ALTER TABLE bookings_v2 ADD COLUMN program_id_encrypted TEXT;
ALTER TABLE bookings_v2 ADD COLUMN extras_encrypted TEXT;
ALTER TABLE bookings_v2 ADD COLUMN duration_encrypted TEXT;
ALTER TABLE bookings_v2 ADD COLUMN price_encrypted TEXT;
ALTER TABLE bookings_v2 ADD COLUMN decline_reason_encrypted TEXT;
ALTER TABLE bookings_v2 ADD COLUMN cancel_reason_encrypted TEXT;

-- shift_requests: P2 šifrování
ALTER TABLE shift_requests ADD COLUMN reject_reason_encrypted TEXT;
```

### 5.2 Migrace existujících dat

Idempotentní migrace v `initializeDatabase()` pod `encrypt_pii_p2`:

```typescript
const { encrypt: enc } = await import('./crypto');

// 1. bookings_v2.program_id → program_id_encrypted
const progRows = await client.execute(
  `SELECT id, program_id FROM bookings_v2
   WHERE program_id IS NOT NULL AND program_id_encrypted IS NULL`
);
for (const r of progRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET program_id_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.program_id)), Number(r.id)],
  });
}

// 2. bookings_v2.extras → extras_encrypted
const extRows = await client.execute(
  `SELECT id, extras FROM bookings_v2
   WHERE extras IS NOT NULL AND extras != '[]' AND extras_encrypted IS NULL`
);
for (const r of extRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET extras_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.extras)), Number(r.id)],
  });
}

// 3. bookings_v2.duration_minutes → duration_encrypted
const durRows = await client.execute(
  `SELECT id, duration_minutes FROM bookings_v2
   WHERE duration_minutes IS NOT NULL AND duration_encrypted IS NULL`
);
for (const r of durRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET duration_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.duration_minutes)), Number(r.id)],
  });
}

// 4. bookings_v2.price → price_encrypted
const priceRows = await client.execute(
  `SELECT id, price FROM bookings_v2
   WHERE price IS NOT NULL AND price_encrypted IS NULL`
);
for (const r of priceRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET price_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.price)), Number(r.id)],
  });
}

// 5. bookings_v2.decline_reason → decline_reason_encrypted
const decRows = await client.execute(
  `SELECT id, decline_reason FROM bookings_v2
   WHERE decline_reason IS NOT NULL AND decline_reason_encrypted IS NULL`
);
for (const r of decRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET decline_reason_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.decline_reason)), Number(r.id)],
  });
}

// 6. bookings_v2.cancel_reason → cancel_reason_encrypted
const canRows = await client.execute(
  `SELECT id, cancel_reason FROM bookings_v2
   WHERE cancel_reason IS NOT NULL AND cancel_reason_encrypted IS NULL`
);
for (const r of canRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET cancel_reason_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.cancel_reason)), Number(r.id)],
  });
}

// 7. shift_requests.reject_reason → reject_reason_encrypted
const rejRows = await client.execute(
  `SELECT id, reject_reason FROM shift_requests
   WHERE reject_reason IS NOT NULL AND reject_reason_encrypted IS NULL`
);
for (const r of rejRows.rows) {
  await client.execute({
    sql: `UPDATE shift_requests SET reject_reason_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.reject_reason)), Number(r.id)],
  });
}

await client.execute({
  sql: `INSERT INTO _migrations (name) VALUES (?)`,
  args: ['encrypt_pii_p2'],
});
```

### 5.3 Write path — encrypt při zápisu

| Soubor | Funkce | Řádek | Změna |
|--------|--------|-------|-------|
| `lib/booking-actions.ts` | `createBooking()` | ~370 | INSERT: `program_id_encrypted`, `extras_encrypted`, `duration_encrypted`, `price_encrypted` |
| `lib/booking-actions.ts` | `createBreakBooking()` | ~480 | INSERT: `duration_encrypted`, `price_encrypted` (0) |
| `lib/booking-actions.ts` | `cancelBooking()` | ~597 | UPDATE: `cancel_reason_encrypted`, `decline_reason_encrypted` |
| `lib/telegram-ai/booking-flow.ts` | `confirmBooking()` | ~470 | INSERT: `program_id_encrypted`, `extras_encrypted`, `duration_encrypted`, `price_encrypted` |
| `lib/admin-actions.ts` | `rejectShiftRequest()` | ~1264 | UPDATE: `reject_reason_encrypted` |

### 5.4 Read path — decrypt při čtení

| Soubor | Funkce | Řádek | Změna |
|--------|--------|-------|-------|
| `lib/studio-queries.ts` | `getGirlDayBookings()` | ~54 | SELECT `duration_encrypted`, `price_encrypted` → `safeDecrypt()` |
| `lib/studio-queries.ts` | `getGirlDayPoints()` | ~214 | Pozor: `SUM(points_earned)` zůstává plaintext (není PII) |
| `lib/studio-queries.ts` | `getGirlWeekStats()` | ~235 | `SUM(points_earned)` — plaintext |
| `lib/booking-queries.ts` | `getCalendarBookings()` | ~128 | SELECT `duration_encrypted`, `price_encrypted` → decrypt |
| `lib/telegram-ai/tool-handlers.ts` | `handleListBookings()` | ~390 | SELECT `duration_encrypted`, `price_encrypted` → decrypt |
| `lib/booking-actions.ts` | `cancelBooking()` | ~558 | SELECT `price` → read from `price_encrypted` |
| `app/api/cron/booking-confirmations/route.ts` | confirm/expire | ~34,95,139 | SELECT `price` → decrypt |
| `app/[locale]/(admin)/admin/schedules/page.tsx` | pending tab | ~41 | SELECT `reject_reason_encrypted` → decrypt |

### 5.5 Dual-write pattern

Stejně jako P0/P1: zapisovat do OBOU sloupců (`price` plaintext + `price_encrypted`). Číst preferenčně z `_encrypted` přes `safeDecrypt()` s fallback na plaintext.

**Poučení z #21:** Předchozí implementace zapomněla na encrypted v nových INSERT — vždy přidat oba sloupce do INSERT/UPDATE.

### 5.6 Speciální případ: price v SUM/aggregaci

`lib/studio-queries.ts:238`:
```sql
SELECT COUNT(*) AS cnt, COALESCE(SUM(points_earned), 0) AS pts
FROM bookings_v2 WHERE ...
```

`points_earned` zůstává plaintext (není PII — interní herní body). `price` se v SUM nepoužívá (jen `points_earned`). Pokud by se někde `SUM(price)` objevil, musela by se agregace přesunout do app vrstvy.

---

## 6. Soubory ke změně — kompletní seznam

| Soubor | Výskytů `bookings_v2` | Změna | Impact |
|--------|----------------------|-------|--------|
| `lib/db.ts` | 32 | ALTER TABLE (7 sloupců) + migrace | DB schema |
| `lib/booking-actions.ts` | 12 | Encrypt na INSERT/UPDATE (3 funkce) | Write path |
| `lib/telegram-ai/booking-flow.ts` | 8 | Encrypt na INSERT (1 funkce) | Write path |
| `lib/booking-queries.ts` | 3 | Decrypt na SELECT (1 funkce) | Read path |
| `lib/studio-queries.ts` | 4 | Decrypt na SELECT (2 funkce) | Read path |
| `lib/studio-booking-actions.ts` | 4 | Decrypt price v status check | Read path |
| `lib/telegram-ai/tool-handlers.ts` | 3 | Decrypt na SELECT (1 funkce) | Read path |
| `lib/client-queries.ts` | 5 | Beze změny (čte jen date — plaintext) | — |
| `lib/client-actions.ts` | 1 | Beze změny (UPDATE client_id) | — |
| `lib/telegram-ai/context.ts` | 1 | Beze změny (GROUP BY girl_id) | — |
| `app/api/cron/booking-confirmations/route.ts` | 7 | Decrypt price v notifikacích | Read path |
| `app/api/telegram/health/route.ts` | 3 | Beze změny (COUNT queries) | — |
| `app/api/admin/fix-data/route.ts` | 5 | Beze změny (admin utility) | — |
| `lib/admin-actions.ts` | 5 (shift) | Encrypt reject_reason | Write path |
| `app/[locale]/(admin)/admin/schedules/page.tsx` | 1 (shift) | Decrypt reject_reason | Read path |

**Celkem: 8 souborů ke změně** (write+read paths), 5 beze změny.

---

## 7. Co NELZE šifrovat — kompletní přehled s důvody

### 7.1 bookings_v2

| Sloupec | WHERE výskytů | Index? | Constraint? | Proč NE |
|---------|--------------|--------|-------------|---------|
| `date` | 22x | `idx_bv2_girl_date`, `idx_bv2_slot` | — | Range `>=`, `<=`, `BETWEEN`, `ORDER BY` |
| `start_time` | 12x | `idx_bv2_slot` | — | Comparison `< ?`, `> ?` (conflict) |
| `end_time` | 10x | — | — | Comparison `< ?`, `> ?` (conflict) |
| `girl_id` | 18x | `idx_bv2_girl_date` | FK | JOIN, GROUP BY, FK constraint |
| `client_id` | 8x | `idx_bv2_client` | FK | JOIN, FK constraint |
| `status` | 20x | `idx_bv2_status` | CHECK | `IN (...)`, `NOT IN (...)` |
| `booking_code` | 2x | — | — | Equality lookup (ale ne PII) |
| `points_earned` | 4x | — | — | SUM agregace |
| `needs_confirmation` | 3x | `idx_bv2_confirmation` | — | WHERE filter |
| `booking_type` | 2x | — | CHECK | `IN ('booking', 'break')` |

### 7.2 shift_requests

| Sloupec | WHERE výskytů | Constraint? | Proč NE |
|---------|--------------|-------------|---------|
| `week_start` | 5x | UNIQUE | UNIQUE na encrypted = nefunkční |
| `day_of_week` | 1x | UNIQUE | UNIQUE constraint |
| `shift_type` | 1x | CHECK | CHECK `IN (...)` |
| `start_time` | 0x v WHERE | — | Cron kopíruje plaintext → girl_schedules |
| `end_time` | 0x v WHERE | — | Cron kopíruje plaintext → girl_schedules |
| `status` | 7x | CHECK | `IN ('pending','approved','rejected','activated')` |
| `girl_id` | 5x | FK, UNIQUE | FK + UNIQUE constraint |

---

## 8. Alternativní ochrana pro nešifrovatelná data

| Vrstva | Opatření | Chrání před |
|--------|----------|-------------|
| **DB disk** | Turso encryption-at-rest | Fyzický přístup k disku |
| **Síť** | IP whitelist na Turso (jen Vercel edge) | Neautorizovaný přístup z jiné IP |
| **Credentials** | Connection string v env vars, ne v kódu | Únik přes git |
| **Rotace** | Connection string rotace každých 90 dní | Kompromitované credentials |
| **Audit** | `booking_audit_log` — kdo co dělal | Post-incident forensics |
| **App** | Role-based access (girl/operator/admin) | Privilege escalation |

---

## 9. Rizika

| Riziko | Mitigace |
|--------|----------|
| Dual-write nesoulad | Vždy oba sloupce v jednom SQL |
| `safeDecrypt()` selhání | Fallback na plaintext (pre-migration) |
| `program_id` INTEGER → encrypted TEXT | `Number(safeDecrypt(...))` |
| `extras` JSON → encrypted TEXT | `JSON.parse(safeDecrypt(...) ?? '[]')` |
| `price` v SUM — encrypted nelze sčítat | `points_earned` zůstává plaintext; price SUM se nikde nepoužívá |
| Migrace uprostřed padne | Idempotentní (`WHERE _encrypted IS NULL`) |
| Nové INSERT zapomene encrypt | Review checklist — hledat `INSERT INTO bookings_v2` |

---

## 10. Akceptační kritéria

1. **Nové bookings:** `program_id_encrypted`, `extras_encrypted`, `duration_encrypted`, `price_encrypted` vyplněné
2. **Nové cancel/decline:** `cancel_reason_encrypted`, `decline_reason_encrypted` vyplněné
3. **Nové reject:** `reject_reason_encrypted` vyplněné
4. **Migrace:** Všechny existující řádky mají `_encrypted` verze
5. **Čtení:** Všechny display paths čtou z `_encrypted` přes `safeDecrypt()`
6. **Plaintext sloupce:** Stále vyplněné (dual-write) — smazat v budoucí fázi
7. **Build + TypeScript:** Bez chyb
8. **date/time zůstávají plaintext:** Aplikace funguje bez regrese
9. **Žádné nové `'use client'`**

---

## 11. Souhrn rozhodnutí

### Šifrujeme (app-level AES-256-GCM):

**bookings_v2:** `program_id`, `extras`, `duration_minutes`, `price`, `decline_reason`, `cancel_reason`
(+ existující P1: `notes`, `girl_notes`)

**shift_requests:** `reject_reason`

### Nešifrujeme (technicky nemožné bez přepisu engine):

**bookings_v2:** `date`, `start_time`, `end_time`, `girl_id`, `client_id`, `status`, `booking_code`, `points_earned`, `needs_confirmation`, `booking_type`

**shift_requests:** `week_start`, `day_of_week`, `shift_type`, `start_time`, `end_time`, `status`, `girl_id`

### Alternativní ochrana nešifrovatelných dat:

Turso encryption-at-rest + IP whitelist + credential rotace + audit log
