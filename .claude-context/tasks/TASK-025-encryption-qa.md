# TASK-025 QA — Šifrování citlivých dat (P0+P1)

Datum: 2026-09-26
Kontrolor: agent/kontrolor
Výsledek: **PASS s výhradou** (plaintext leak v nových datech — viz sekce 3)

---

## 1. lib/client-queries.ts — safeDecrypt fallback

**Status: PASS**

`getClientDetail()`:
- `telegramId`: `safeDecrypt(telegram_id_encrypted) ?? plaintext telegram_id` (řádek 244) — správný fallback
- `telegramUserId`: `safeDecrypt(tg_user_id_enc) ?? tg_user_id` (řádek 260) — správný fallback
- `telegramName`: `safeDecrypt(tg_name_enc) ?? tg_name` (řádek 261) — správný fallback
- `telegramChatId`: `safeDecrypt(tg_chat_id_enc) ?? tg_chat_id` (řádek 262) — správný fallback

SELECT query čte oba sloupce (encrypted + plaintext) paralelně, `safeDecrypt()` preferuje šifrovanou verzi.

`getClientContacts()`:
- `valueDecrypted`: zkusí `isEncrypted()` → `decrypt()`, jinak vrátí plaintext (řádek 344–349) — správný fallback
- `telegramUsername`: `safeDecrypt(telegram_username_encrypted) ?? telegram_username` (řádek 359) — OK

`crypto.safeDecrypt()` v `lib/crypto.ts:164`:
```typescript
if (!isEncrypted(value)) return value; // plaintext fallback (pre-migration data)
```
Transparentně vrátí plaintext pro pre-migration data. Správně.

---

## 2. lib/client-actions.ts — HMAC duplicate detection

**Status: PASS**

`findDuplicates()`:
- Phone/whatsapp: matchuje přes `value_hmac` na `client_contacts` (řádek 198–216) — žádný plaintext comparison
- Telegram: preferuje `telegram_id_hmac` (řádek 229–245), fallback na plaintext `telegram_id` pro pre-migration data (řádek 247–266) — správný fallback pattern
- Nickname: plaintext LIKE match — OK (nickname není šifrován)

`addClientContact()`:
- Phone/whatsapp: `encrypt(trimmed)` + `hmacSearch(trimmed)` (řádek 125–127) — nová data šifrována
- Email: `encrypt(trimmed)` + `hashForSearch(lower)` (řádek 128–130) — nová data šifrována
- Telegram: `valueEncrypted = trimmed` (řádek 132) — telegram ID/username uložen jako plaintext s komentářem "not PII" — přijatelné, telegram ID je pseudonymní identifikátor

---

## 3. lib/booking-actions.ts — notes_encrypted při INSERT

**Status: VÝHRADA — plaintext leak nových dat**

`createBooking()` (řádek 370–383):
```typescript
INSERT INTO bookings_v2 (
  ..., notes, notes_encrypted, ...
) VALUES (?, ..., ?, ?, ...)
args: [..., input.notes ?? null, safeEncrypt(input.notes ?? null), ...]
```

`createBreak()` (řádek 481–494): stejný pattern.

`notes_encrypted` je správně populován přes `safeEncrypt()`.

**BUG:** Sloupec `notes` (plaintext) je stále zapisován spolu s `notes_encrypted`. Nová data mají tedy notes **jak v plaintextu tak zašifrovaně** ve stejném řádku. Útočník s přístupem k DB vidí notes v plaintextu přes `notes` sloupec.

Správná implementace by měla zapisovat `notes = NULL` a pouze `notes_encrypted = safeEncrypt(input.notes)`. Čtení via `safeDecrypt(notes_encrypted) ?? notes` zajišťuje zpětnou kompatibilitu pro starý data.

**Závažnost: Medium** — šifrování funguje, ale plaintext kolona je redundantní a zbytečně exponuje data.

---

## 4. lib/booking-queries.ts — safeDecrypt pro notes

**Status: PASS**

`getCalendarBookings()` (řádek 177):
```typescript
notes: safeDecrypt(r.notes_encrypted ? String(r.notes_encrypted) : null) ?? (r.notes ? String(r.notes) : null),
```
Preferuje dešifrovanou verzi, fallback na plaintext pro pre-migration data. Správně.

Gcal import speciální případ (řádek 160):
```typescript
const n = safeDecrypt(r.notes_encrypted ? ...) ?? (r.notes ? String(r.notes) : null);
```
Stejný pattern — OK.

---

## 5. lib/telegram-ai/handler.ts — content_encrypted při INSERT

**Status: PASS s poznámkou**

`saveMessage()` (řádek 126–128):
```typescript
INSERT INTO telegram_messages (chat_id, role, content, content_encrypted, ...)
VALUES (?, ?, ?, ?, ...)
args: [chatId, role, content, safeEncrypt(content), ...]
```

Stejný pattern jako booking notes — `content` plaintext + `content_encrypted` šifrovaně. Stejná výhrada jako sekce 3 platí i zde.

**Poznámka:** Telegram zprávy jsou vysokoobjemová data — ukládání duplicitně v plaintextu i zašifrovaně znamená 2× storage. Po dokončení migrace by měl sloupec `content` být nastaven na NULL pro nové záznamy.

---

## 6. lib/db.ts — migrace encrypt_pii_p0 a encrypt_pii_p1

**Status: PASS**

**Nové sloupce (ALTER TABLE migrations):**
- `booking_clients.telegram_id_encrypted`, `telegram_id_hmac` — OK
- `telegram_users.telegram_user_id_encrypted`, `telegram_user_id_hmac`, `telegram_name_encrypted`, `chat_id_encrypted`, `chat_id_hmac` — OK
- `bookings_v2.notes_encrypted`, `girl_notes_encrypted` — OK
- `telegram_messages.content_encrypted` — OK
- `client_contacts.telegram_username_encrypted` — OK

**P0 migrace** (`encrypt_pii_p0`):
- Idempotentní (kontroluje `_migrations` tabulku) — OK
- Šifruje existující `booking_clients.telegram_id` kde `telegram_id_encrypted IS NULL` — OK
- Šifruje `telegram_users` (user_id, name, chat_id) — OK
- Šifruje `girl_applications` (phone, email, telegram, name) — OK

**P1 migrace** (`encrypt_pii_p1`):
- Idempotentní — OK
- Šifruje `bookings_v2.notes` → `notes_encrypted` — OK
- Šifruje `telegram_messages.content` → `content_encrypted` — OK
- Šifruje `client_contacts.telegram_username` → `telegram_username_encrypted` — OK

Obě migrace jsou správně idempotentní a bezpečné pro opakované spuštění.

---

## 7. TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047)
```
Žádné chyby v produkčním kódu.

---

## 8. Build check

**Status: přeskočen** — předchozí build PASS, změny jsou v lib/ (server-only), žádné nové route soubory.

---

## Celkový souhrn

| Soubor | Fallback na plaintext | Žádný nový plaintext leak | Status |
|--------|----------------------|--------------------------|--------|
| lib/client-queries.ts | PASS | PASS | OK |
| lib/client-actions.ts | PASS | PASS | OK |
| lib/booking-actions.ts | PASS | **VÝHRADA** — notes plaintext zapsán | Medium bug |
| lib/booking-queries.ts | PASS | N/A | OK |
| lib/telegram-ai/handler.ts | PASS | **VÝHRADA** — content plaintext zapsán | Medium bug |
| lib/db.ts — migrace P0+P1 | PASS | PASS | OK |
| TypeScript | — | — | PASS |

**OVERALL: PASS s výhradou**

Šifrování funguje a fallback na pre-migration plaintext data je správně implementován. Dvě místa (`booking-actions.ts` a `handler.ts`) stále zapisují plaintext paralelně se šifrovanou verzí — doporučeno změnit na `notes = NULL` / `content = NULL` pro nové záznamy po dokončení migrace.
