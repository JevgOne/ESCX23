# Telegram Bot Audit Report — 2026-11-28

## Severity Legend
- **P0 BUG** — data corruption / security issue, fix immediately
- **P1 BUG** — broken user-facing flow, fix soon
- **P2 BUG** — edge case / inconsistency
- **P3 CLEANUP** — dead code, duplication, minor inconsistency

---

## P0 — Critical / Security

### 1. `client_contacts.value_encrypted` stores plaintext chatId
**File:** `lib/telegram-ai/tool-handlers.ts:571-574`
```
INSERT OR IGNORE INTO client_contacts
  (client_id, channel, value_encrypted, telegram_username, is_primary, verified)
VALUES (?, 'telegram', ?, ?, 1, 1)
```
The `value_encrypted` column receives `ctx.chatId` (plaintext) instead of `safeEncrypt(ctx.chatId)`. Every other place that writes to `*_encrypted` columns uses `safeEncrypt()`. This stores PII in plaintext in a column expected to be encrypted.

**Fix:** Change `ctx.chatId` to `safeEncrypt(ctx.chatId)` in the args array.

### 2. `handlePendingRegistration` creates incomplete client record
**File:** `lib/telegram-ai/booking-flow.ts:1365-1370`
When a new client registers via the button flow (types their name), the INSERT into `booking_clients` is **missing**:
- `telegram_id_encrypted` column (set in tool-handlers registration)
- `telegram_id_hmac` column (set in tool-handlers registration)
- No `telegram_users` record created
- No `client_contacts` record created

Compare with `tool-handlers.ts:544-574` which does all of these.

**Impact:** Clients registered via the button flow have incomplete records. The `telegram_id` is stored as plaintext but the encrypted/HMAC variants are NULL. The `telegram_users` table lacks the row, so lookups via that table fail.

**Fix:** After the INSERT, add the same `telegram_users` and `client_contacts` inserts as in `handleRegisterNewClient`, and add `telegram_id_encrypted` + `telegram_id_hmac` to the booking_clients INSERT.

---

## P1 — Broken User Flow

### 3. AI-initiated booking flow always uses Czech (`lang` not passed)
**File:** `lib/telegram-ai/tool-handlers.ts:653`
```ts
const result = await startBookingFlow(ctx.chatId, ctx, girlId, date);
```
The `lang` parameter is not passed — defaults to `'cs'`. When an English or Ukrainian user books through the AI chat, all booking flow buttons and messages appear in Czech.

**Fix:** `ClientContext` needs a `lang` field, or the AI handler must resolve and pass the client's language.

### 4. `handleAIMessage` imported but never called (AI chat disabled?)
**File:** `lib/telegram-bot.ts:7`
```ts
import { handleAIMessage, handleAICallback } from './telegram-ai/handler';
```
`handleAIMessage` is imported but never used. The default text handler (line 115-119) calls `showAvailableGirlsMenu()` instead. `handleAICallback` is called on line 177 for non-booking callbacks.

**Impact:** The entire AI conversational flow for text messages is dead. Users can only interact via buttons. This may be intentional (pure button-driven flow), but the AI handler code (handler.ts, tools.ts, tool-handlers.ts, system-prompt.ts) is all unused for text messages.

**Question for user:** Is this intentional? If so, the `handleAIMessage` import can be removed. If not, text messages should be routed to `handleAIMessage` for at least some scenarios.

---

## P2 — Edge Cases / Inconsistencies

### 5. Dead code in `callbackDataToText` — redundant bk_ checks
**File:** `lib/telegram-ai/handler.ts:148-150`
```ts
if (data.startsWith('bk_remind_ok:')) return null;
if (data.startsWith('bk_remind_cancel:')) return null;
if (data.startsWith('schedule_remind:')) return null;
```
Lines 148-149 are dead code — `bk_remind_ok:` and `bk_remind_cancel:` both start with `bk_`, so they are already caught by line 141 (`if (data.startsWith('bk_')) return null;`).

### 6. German (`de`) mentioned but not supported in i18n
**Files:**
- `lib/telegram-ai/tools.ts:40` — searchGirls description says "Jazyk: cs, en, **de**, uk, ru"
- `lib/telegram-ai/system-prompt.ts:29` — "Odpovez v jazyce klienta (cs/en/**de**/uk/ru)"
- `lib/telegram-i18n.ts` — only defines `cs`, `en`, `uk`. No `de` translations exist.

**Impact:** If Claude tries to respond in German, it works for free-form text (Claude can speak German), but all i18n strings (buttons, flow messages, cron reminders) fall back to Czech. German Telegram users get `detectLanguage()` → `'en'` (line 37), so they're treated as English.

**Fix:** Either add `de` translations, or remove the `de` mention from tool descriptions and system prompt to avoid confusion.

### 7. `detectLanguage` logic gap — German users mapped to English
**File:** `lib/telegram-i18n.ts:30-47`
The function doesn't explicitly handle `de` language code. German users hit the fallback at line 37 (`if (lc !== 'cs' && lc !== 'uk') return 'en';`) which returns `'en'`. This is correct behavior given only 3 languages, but inconsistent with promises made in the system prompt.

### 8. Language detection always overrides DB preference
**File:** `lib/telegram-bot.ts:53-59`
```ts
let lang: Lang = await getClientLang(chatId);
const detected = detectLanguage(langCode, text);
if (detected !== lang) {
  lang = detected;
  updateClientLang(chatId, lang).catch(() => {});
}
```
Every message triggers language re-detection. If a Czech client writes one English word (e.g. "ok"), `detectLanguage` returns `'en'` (no Czech chars detected, Telegram might report `cs` though). The bigger issue: `detectLanguage` checks Telegram `language_code` first (which is static per-user), so the DB value from `getClientLang` is immediately overwritten. The DB preference mechanism is effectively useless — Telegram's `language_code` always wins.

**Fix:** Only update lang if the DB has no preference stored (i.e. new client). Or add an explicit `/lang` command for user override.

### 9. Cron endpoint uses both `getPragueNow()` and `new Date().toISOString()` inconsistently
**File:** `app/api/cron/booking-confirmations/route.ts`
- Line 26: `const now = getPragueNow();` for local time calculations
- Line 73: `args: [new Date().toISOString()]` for `confirmation_due_at` comparison (UTC)
- Line 262: `args: [new Date().toISOString()]` for `booking_reminders.send_at` comparison (UTC)

The `confirmation_due_at` is stored as UTC ISO in booking-flow.ts:654, so comparing with `new Date().toISOString()` is correct. However, the mix of Prague-local and UTC within the same function is confusing and error-prone. The `cutoffTime` (line 121-122) is computed from Prague time but compared against `start_time` which is stored in Prague local time — this is correct but fragile.

### 10. Race condition: client number generation
**Files:** `lib/telegram-ai/tool-handlers.ts:533-537`, `lib/telegram-ai/booking-flow.ts:1356-1360`
Both use:
```sql
SELECT MAX(CAST(REPLACE(client_number, 'LG-', '') AS INTEGER)) AS mx FROM booking_clients
```
No transaction wrapping or unique constraint enforcement on the generated number. Two concurrent registrations could get the same `LG-N` number. With libSQL/Turso this is less likely (single-writer), but still a theoretical risk.

### 11. `empty catch` blocks without logging in deep link activation
**File:** `lib/telegram-bot.ts:239`
```ts
} catch { /* telegram_users table might not exist yet */ }
```
The `telegram_users` table was created long ago — this catch is likely stale. If the upsert fails for any other reason (constraint violation, DB outage), the error is silently swallowed.

---

## P3 — Cleanup / Code Quality

### 12. Duplicated `getPragueNow()` / `getPragueToday()` helpers
**Files:**
- `lib/telegram-ai/tool-handlers.ts:14-21`
- `lib/telegram-ai/booking-flow.ts:65-72`
- `app/api/cron/booking-confirmations/route.ts:312-317`

Same function copy-pasted 3 times. Should be extracted to a shared util.

### 13. Duplicated `formatDate` / `formatDisplayDate` helpers
- `booking-flow.ts:2080` — `formatDate(date, lang)` with i18n day names
- `cron/booking-confirmations/route.ts:320-324` — `formatDisplayDate(date)` without i18n, always Czech

The cron uses Czech day names for all users regardless of language.

### 14. `ConversationMessage` type unused
**File:** `lib/telegram-ai/types.ts:14-19`
The `ConversationMessage` interface is defined but never used anywhere in the codebase.

### 15. Legacy callback handlers still present
**File:** `lib/telegram-ai/booking-flow.ts:343-419` (handleTimeSelected), `booking-flow.ts:425-473` (handleDurationSelected — old flow)
Comments say "Legacy: kept for bk_time callback compat" and "Legacy: kept for backward compat". The `bk_time:` callback is still routed in `handleBookingCallback` (line 1444-1454). If no active drafts use the old flow, this code is dead.

### 16. `searchGirls` service filter not implemented
**File:** `lib/telegram-ai/tool-handlers.ts:257-310`
The `searchGirls` tool accepts a `services` parameter (tool definition line 44-48 in tools.ts) but the handler never uses `input.services` — it's completely ignored in the query construction.

---

## Summary by Priority

| Priority | Count | Key Issues |
|----------|-------|-----------|
| P0 | 2 | Plaintext in encrypted column, incomplete registration records |
| P1 | 2 | Missing lang in AI booking flow, unused AI message handler |
| P2 | 7 | Dead code, language detection issues, race condition, inconsistent i18n |
| P3 | 5 | Code duplication, unused types, legacy code, unimplemented filter |

---

## Recommended Fix Order
1. **P0-1** — `safeEncrypt` for client_contacts.value_encrypted
2. **P0-2** — Complete the booking-flow registration (encrypted fields + telegram_users + client_contacts)
3. **P1-3** — Pass `lang` to `startBookingFlow` from tool-handlers
4. **P1-4** — Decide: remove `handleAIMessage` import or restore AI text routing
5. **P2-6** — Remove `de` from tool descriptions and system prompt (or add translations)
6. **P2-8** — Fix language detection to respect DB preference
7. **P2-16** — Implement `services` filter in searchGirls or remove from tool definition
8. **P3** — Cleanup at leisure
