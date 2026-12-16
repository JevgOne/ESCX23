# TASK-027: Šifrování — bookings_v2 provozní data + shift_requests

Datum: 2026-09-27
Autor: plánovač

---

## 1. Požadavek

Šifrovat provozní data v `bookings_v2` a `shift_requests` aby útočník s přístupem k DB nemohl zjistit:
- **KDY** se rezervace konala (datum, čas)
- **CO** se dělo (program, služby)
- **KDY** má dívka směnu (den, typ, časy)

---

## 2. Analýza — proč NELZE šifrovat date/time/day přímo

### 2.1 bookings_v2.date, start_time, end_time

Tyto sloupce jsou použity v **20+ WHERE clause** napříč 8 soubory:

| Soubor | Typ query | Příklad |
|--------|-----------|---------|
| `lib/booking-actions.ts` | Slot conflict detection | `WHERE date = ? AND start_time < ? AND end_time > ?` |
| `lib/booking-actions.ts` | Available slots | `WHERE girl_id = ? AND date = ? AND status NOT IN (...)` |
| `lib/studio-queries.ts` | Girl's day bookings | `WHERE girl_id = ? AND date = ?` |
| `lib/studio-queries.ts` | Week stats | `WHERE date >= ? AND date <= ?` |
| `lib/telegram-ai/booking-flow.ts` | Slot availability | `WHERE girl_id = ? AND date = ? AND start_time < ? AND end_time > ?` |
| `lib/telegram-ai/tool-handlers.ts` | Active bookings | `WHERE client_id = ? AND date >= ?` |
| `lib/client-queries.ts` | Last visit date | `ORDER BY b.date DESC LIMIT 1` |
| `lib/db.ts` | Index | `idx_bv2_girl_date ON bookings_v2(girl_id, date)` |
| `lib/db.ts` | Index | `idx_bv2_slot ON bookings_v2(girl_id, date, start_time, status)` |

**Problém:** HMAC funguje jen pro **equality** queries (`WHERE date_hmac = ?`). Ale booking systém potřebuje:
- **Range queries:** `date >= ?`, `date BETWEEN ? AND ?`
- **Ordering:** `ORDER BY date DESC`
- **Comparison:** `start_time < ? AND end_time > ?` (conflict detection)

Šifrování date/time by **rozbilo celý booking systém** — slot detection, kalendář, statistiky.

### 2.2 shift_requests — stejný problém

| Sloupec | Použití v WHERE | Typ |
|---------|----------------|-----|
| `week_start` | `WHERE week_start = ?` | Equality — HMAC by fungoval |
| `day_of_week` | `UNIQUE(girl_id, week_start, day_of_week)` | Equality — HMAC by fungoval |
| `shift_type` | `CHECK (shift_type IN (...))` | CHECK constraint — NELZE šifrovat |
| `start_time` | Cron aktivace → INSERT do `girl_schedules` | Plaintext potřeba pro cron |
| `end_time` | Cron aktivace → INSERT do `girl_schedules` | Plaintext potřeba pro cron |

`shift_type` má CHECK constraint — šifrovaná hodnota by constraint porušila.
`start_time`/`end_time` se při aktivaci kopírují do `girl_schedules` (plaintext).

---

## 3. Strategie — co šifrovat a jak

### 3.1 bookings_v2 — program_id, program_name (CO se dělo)

**Šifrovat ANO** — tyto sloupce se nepoužívají v WHERE/JOIN/INDEX:

| Sloupec | Současný stav | Šifrování |
|---------|---------------|-----------|
| `program_id` | INTEGER, FK na programs | → `program_id_encrypted` (AES-256-GCM) |
| `extras` | TEXT (JSON array) | → `extras_encrypted` (AES-256-GCM) |

**program_id** se nikde nefiltruje v WHERE — jen se čte pro zobrazení (jaký program si klient objednal).

**extras** (JSON se seznamem příplatků) — stejný pattern, jen zobrazení.

**Poznámka:** `notes_encrypted` a `girl_notes_encrypted` už existují (P1 šifrování hotové).

### 3.2 bookings_v2 — date, start_time, end_time (KDY)

**Šifrovat NELZE** kvůli range queries. Alternativní ochrana:

#### Varianta A: Date obfuscation (DOPORUČENÁ)

Místo šifrování přidat **date_offset** — posunout datum o náhodný offset (1-365 dní):
- `date_display = date + random_offset` — uložený v encrypted sloupci
- Útočník vidí nesmyslné datum, aplikace zná offset a přepočítá

**PROBLÉM:** Toto rozbije indexy, GROUP BY, a je architektonicky složité. **NEDOPORUČUJI.**

#### Varianta B: Encryption-at-rest na DB úrovni (DOPORUČENÁ)

Turso podporuje encryption-at-rest. S tím:
- Data na disku jsou šifrovaná (AES-256)
- Connection string = klíč k dešifrování
- Runtime queries fungují normálně (plaintext v paměti)
- Útočník s přístupem k disku vidí jen šifrovaná data
- Útočník s connection stringem vidí vše → ale to platí i pro app-level encryption

**DOPORUČENÍ:** Pro date/time/status sloupce použít **Turso encryption-at-rest** místo app-level encryption. App-level encryption je pro PII (jména, telefony), ne pro provozní data která systém potřebuje pro queries.

#### Varianta C: Žádné šifrování date/time + audit trail

Přijmout že date/time musí být plaintext pro funkčnost. Kompenzovat:
- **Audit log** kdo přistupoval k datům
- **IP whitelisting** na Turso (jen Vercel IP)
- **Connection string rotace** každých 90 dní
- **Monitoring** přístupů k DB

### 3.3 shift_requests — co šifrovat

| Sloupec | Šifrovat? | Důvod |
|---------|-----------|-------|
| `week_start` | **NE** | Equality queries OK pro HMAC, ale cron `shift-activate` potřebuje plaintext pro INSERT do `girl_schedules` |
| `day_of_week` | **NE** | UNIQUE constraint + cron potřebuje pro INSERT |
| `shift_type` | **NE** | CHECK constraint (`IN ('morning', 'afternoon', 'fullday')`) |
| `start_time` | **NE** | Cron kopíruje do `girl_schedules` plaintext |
| `end_time` | **NE** | Cron kopíruje do `girl_schedules` plaintext |
| `reject_reason` | **ANO** | Textové pole, může obsahovat osobní info |

**shift_requests jsou provozní data, ne PII.** Obsahují:
- Kdy má dívka (identifikovaná `girl_id`) směnu
- Typ směny (ranní/odpolední/celý den)
- Časy (fixní: 10:00-16:00, 16:30-22:30, 10:00-22:00)

Tyto informace **nejsou osobní údaje** — jsou to pracovní rozvrhy interního systému. Útočník by z nich nezjistil nic o klientech.

---

## 4. Implementační plán

### 4.1 DB změny (lib/db.ts)

```sql
-- bookings_v2: šifrování programu a extras
ALTER TABLE bookings_v2 ADD COLUMN program_id_encrypted TEXT;
ALTER TABLE bookings_v2 ADD COLUMN extras_encrypted TEXT;

-- shift_requests: šifrování reject_reason
ALTER TABLE shift_requests ADD COLUMN reject_reason_encrypted TEXT;
```

### 4.2 Migrace existujících dat

```typescript
// V initializeDatabase() — P2 migration block:

// bookings_v2.program_id → program_id_encrypted
const progRows = await client.execute(
  `SELECT id, program_id FROM bookings_v2 WHERE program_id IS NOT NULL AND program_id_encrypted IS NULL`
);
for (const r of progRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET program_id_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.program_id)), Number(r.id)],
  });
}

// bookings_v2.extras → extras_encrypted
const extRows = await client.execute(
  `SELECT id, extras FROM bookings_v2 WHERE extras IS NOT NULL AND extras != '[]' AND extras_encrypted IS NULL`
);
for (const r of extRows.rows) {
  await client.execute({
    sql: `UPDATE bookings_v2 SET extras_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.extras)), Number(r.id)],
  });
}

// shift_requests.reject_reason → reject_reason_encrypted
const rejRows = await client.execute(
  `SELECT id, reject_reason FROM shift_requests WHERE reject_reason IS NOT NULL AND reject_reason_encrypted IS NULL`
);
for (const r of rejRows.rows) {
  await client.execute({
    sql: `UPDATE shift_requests SET reject_reason_encrypted = ? WHERE id = ?`,
    args: [enc(String(r.reject_reason)), Number(r.id)],
  });
}
```

### 4.3 Write path — encrypt při zápisu

| Soubor | Funkce | Změna |
|--------|--------|-------|
| `lib/booking-actions.ts` | `createBooking()` ř. ~370 | INSERT: `program_id_encrypted = encrypt(program_id)` |
| `lib/booking-actions.ts` | `createBreakBooking()` ř. ~480 | Nemá program_id (break) — skip |
| `lib/telegram-ai/booking-flow.ts` | `confirmBooking()` ř. ~470 | INSERT: `program_id_encrypted = encrypt(...)` |
| `lib/admin-actions.ts` | `rejectShiftRequest()` ř. ~1264 | UPDATE: `reject_reason_encrypted = encrypt(reason)` |

### 4.4 Read path — decrypt při čtení

| Soubor | Funkce | Změna |
|--------|--------|-------|
| `lib/studio-queries.ts` | `getGirlDayBookings()` | SELECT `program_id_encrypted` → `safeDecrypt()` |
| `lib/telegram-ai/tool-handlers.ts` | `handleListBookings()` | SELECT `program_id_encrypted` → `safeDecrypt()` |
| Admin booking detail (pokud existuje) | — | SELECT → decrypt |
| `app/[locale]/(admin)/admin/schedules/page.tsx` | Ke schválení tab | SELECT `reject_reason_encrypted` → decrypt |

### 4.5 Dual-write pattern (přechodné období)

Stejně jako u P0/P1 šifrování: zapisovat do OBÉ sloupců (`program_id` plaintext + `program_id_encrypted`), číst preferenčně z `_encrypted`. Po ověření migrace → plaintext sloupce vymazat.

**POZOR na bug z TASK-025 (#21):** Předchozí implementace zapisovala plaintext I encrypted — to je správné chování pro dual-write. Ale je třeba zajistit že nové záznamy VŽDY mají encrypted verzi.

---

## 5. Soubory ke změně

| Soubor | Změna | Priorita |
|--------|-------|----------|
| `lib/db.ts` | ALTER TABLE + migrace | P0 |
| `lib/booking-actions.ts` | Encrypt program_id při INSERT | P0 |
| `lib/telegram-ai/booking-flow.ts` | Encrypt program_id při INSERT | P0 |
| `lib/admin-actions.ts` | Encrypt reject_reason při UPDATE | P0 |
| `lib/studio-queries.ts` | Decrypt program_id při SELECT | P0 |
| `lib/telegram-ai/tool-handlers.ts` | Decrypt program_id při SELECT | P1 |

---

## 6. Co NEDOPORUČUJI šifrovat (a proč)

| Sloupec | Proč NE |
|---------|---------|
| `bookings_v2.date` | 20+ range queries, 4 indexy, slot detection → rozbije booking systém |
| `bookings_v2.start_time` | Conflict detection `start_time < ? AND end_time > ?` — HMAC nefunguje pro range |
| `bookings_v2.end_time` | Stejný důvod jako start_time |
| `bookings_v2.girl_id` | FK constraint, JOIN, GROUP BY — interní ID bez PII hodnoty |
| `bookings_v2.status` | CHECK constraint, WHERE filtr, index |
| `shift_requests.week_start` | Cron queries, UNIQUE constraint |
| `shift_requests.day_of_week` | UNIQUE constraint, cron INSERT |
| `shift_requests.shift_type` | CHECK constraint |
| `shift_requests.start_time/end_time` | Cron kopíruje plaintext do girl_schedules |

**Alternativní ochrana pro date/time:**
1. Turso encryption-at-rest (disk-level šifrování)
2. IP whitelisting na Turso connection (jen Vercel edge)
3. Connection string v env vars (ne v kódu)
4. Rotace connection stringu každých 90 dní

---

## 7. Rizika

| Riziko | Mitigace |
|--------|----------|
| Dual-write nesoulad (plaintext ≠ encrypted) | Vždy zapisovat obě hodnoty atomicky v jednom SQL |
| Decrypt selhání (corrupted data) | `safeDecrypt()` s fallback na plaintext |
| program_id je INTEGER, encrypted je TEXT | Při čtení: `Number(safeDecrypt(row.program_id_encrypted))` |
| extras je JSON array, encrypted je TEXT | Při čtení: `JSON.parse(safeDecrypt(row.extras_encrypted) ?? '[]')` |
| Migration selže uprostřed | Idempotentní migrace (`WHERE ... _encrypted IS NULL`) |

---

## 8. Akceptační kritéria

1. **Nové bookings:** `program_id_encrypted` a `extras_encrypted` jsou vyplněné (šifrovaný text, ne plaintext)
2. **Existující bookings:** Migrace proběhla — všechny řádky s `program_id IS NOT NULL` mají `program_id_encrypted`
3. **Nové reject:** `reject_reason_encrypted` je vyplněné
4. **Čtení:** Studio dashboard, admin panel, TG bot čtou z `_encrypted` sloupců
5. **Plaintext sloupce:** Stále vyplněné (dual-write) — smazat v budoucí fázi
6. **Build + TypeScript:** Bez chyb
7. **Žádné nové `'use client'`** komponenty

---

## 9. Upřímné zhodnocení

Šifrování `date`, `start_time`, `end_time` v `bookings_v2` a provozních dat v `shift_requests` je **technicky nerealizovatelné** bez kompletního přepisu booking engine (slot detection, conflict resolution, kalendář, statistiky, cron jobs).

Realistická ochrana těchto dat:
1. **App-level encryption** pro data která se nepoužívají v queries (program_id, extras, reject_reason) → **implementováno v tomto tasku**
2. **Turso encryption-at-rest** pro celou DB → disk-level ochrana
3. **Network-level ochrana** (IP whitelist, env vars, rotace)

Pokud uživatel trvá na šifrování date/time, je potřeba **architektonický redesign** — všechny queries přesunout do aplikační vrstvy (načíst vše, filtrovat v paměti), což by:
- Zhoršilo performance (full table scans)
- Vyžadovalo přepis ~20 souborů
- Znemožnilo DB indexy
- Porušilo UNIQUE constrainty

**DOPORUČENÍ:** Implementovat P2 šifrování (program_id, extras, reject_reason) + Turso encryption-at-rest pro zbytek.
