# Contacts & Clients System — Analysis & Fix Plan

**Date:** 2026-12-16  
**Task:** #1 — Analyze contacts/clients system end-to-end, create repair plan  

---

## 1. Google Contacts Sync (`/api/contacts/sync`)

### Current State: OK — needs minor hardening

**What was fixed:** Encryption (`encrypt()` + `hmacSearch()`) properly applied to phone numbers during sync.

**Verified end-to-end flow:**
1. `ContactsSyncButton.tsx` → `POST /api/contacts/sync` (correctly paginated loop with `pageToken`)
2. Route uses `getSharedAccessToken()` to get OAuth token for Google People API
3. Fetches max 1000 contacts per page, paginated
4. Dedup logic: normalizes nickname, checks phone HMAC against `existingHmacs` set
5. New clients get `LG-{N}` client_number, `source: 'google_contacts'`, proper encryption
6. Existing clients get phone_encrypted + phone_hmac UPDATE (only if `phone_hmac IS NULL`)

**Issues found:**
- **[LOW]** `ContactsSyncButton` has no "last synced" indicator — user can't tell when last sync ran
- **[NONE]** Encryption flow is correct. `encrypt()`, `hmacSearch()`, `deep_link_token` all properly set.

**Action needed:** NONE — working correctly.

---

## 2. `searchClient()` in `booking-actions.ts`

### Current State: OK

**Verified:** Lines 25-64 — searches by exact `client_number` / `nickname`, then fuzzy `LIKE %q%` on both. Returns 1 result max (best match). Order: exact matches first, then by `total_visits DESC`.

**`searchClients()` (plural):** Lines 66-98 — returns up to 8 fuzzy matches for multi-result UIs (NewBookingForm autocomplete). Min query length: 2 chars.

**Used by:**
- `QuickBookingPanel.tsx` → `searchClient()` (single result)
- `NewBookingForm.tsx` → `searchClients()` (autocomplete) + `searchClient()` (final selection)

**Issues found:** NONE — fuzzy LIKE search works correctly.

**Action needed:** NONE.

---

## 3. GCal Client Matching (`gcal-client-match.ts`)

### Current State: OK — min 5 chars guard in place

**Verified:** `findClientFuzzy()` lines 22-55:
1. Exact nickname match
2. Exact client_number match
3. Fuzzy prefix: `nickname LIKE ? || '%'` or `? LIKE nickname || '%'` — BUT only when string is 5+ chars

**Comment on line 41-43 explains the fix:**
> `"Novy1612"` should NOT match stored `"Novy"` (4 chars, too short)  
> `"Cizinec140301"` matches stored `"Cizinec"` (7 chars, OK)

**Called from:**
- `app/api/cron/gcal-sync/route.ts` line 149 — cron sync
- `app/api/webhooks/gcal/route.ts` line 6 — webhook push sync

**Issues found:** NONE — guard works as intended.

**Action needed:** NONE.

---

## 4. Stale "Novy" Clients in DB (from GCal imports)

### Current State: NEEDS MANUAL DB CLEANUP

**Problem:** When GCal creates bookings and can't match a client, it creates a new one with:
- `client_number: 'GCAL-{timestamp}-{random}'`
- `nickname:` extracted from event summary (e.g. "Kristyna Novy1612" → "Novy1612" after stripping girl name)
- `source: 'web'` (should ideally be `'gcal_import'`)

There's a **one-time cleanup** in `gcal-sync/route.ts` (lines 32-44) that strips girl names from GCAL- nicknames. This runs on every cron execution. It works for prefixed names.

**However:** The fundamental problem is that many GCAL-imported clients have generic nicknames like "Novy", "Novy1612", "Klient", "Google Calendar". These should be identified and either:
- Merged with real clients (if phone/TG match exists)
- Renamed to something meaningful

**Action needed:**

```
FIX-4A: Create a one-time admin tool/script to:
  1. List all booking_clients WHERE client_number LIKE 'GCAL-%'
  2. For each: check if bookings_v2 has matching client by date/time/girl
  3. Flag duplicates for admin merge via existing merge UI

FIX-4B: Consider changing source to 'gcal_import' in both:
  - gcal-sync/route.ts line 158 (currently 'web')
  - webhooks/gcal/route.ts (currently no source set)
  This helps admins filter GCAL-created clients.
```

**Priority:** MEDIUM — data quality issue, not a functional bug

---

## 5. `booking_reminders` Cleanup on Cancellation

### Current State: OK — recently fixed

**Verified in `booking-actions.ts` line 732-736:**
```ts
// Mark pending reminders as sent so cron doesn't send them
db.execute({
  sql: 'UPDATE booking_reminders SET sent = 1 WHERE booking_id = ? AND sent = 0',
  args: [bookingId],
}).catch(() => {});
```

This runs inside `updateBookingStatus()` when new status is `cancelled_client`, `cancelled_girl`, or `declined`.

**How reminders are created:** `telegram-ai/booking-flow.ts` line 900 — `INSERT INTO booking_reminders` with `send_at` = 30 minutes after booking creation.

**How reminders are sent:** `booking-confirmations/route.ts` Step 5 (lines 462-512) — cron picks up `WHERE sent = 0 AND send_at <= ?`.

**Flow:** Cancel booking → `UPDATE booking_reminders SET sent = 1` → cron skips them. Correct.

**Issues found:** NONE.

**Action needed:** NONE.

---

## 6. Cancellation Notification (`notifyClientCancelled`)

### Current State: OK

**Verified in `booking-actions.ts` lines 839-866:**
1. Called at line 826 when status changes to `cancelled_client|cancelled_girl|declined`
2. Looks up `telegram_id` and `language` from `booking_clients`
3. Uses `telegram-i18n.ts` for localized messages (cs/en/uk all present — lines 192, 333, 474)
4. Sends via Telegram `sendMessage()` with formatted date + reason

**i18n keys verified:**
- `notif.booking_cancelled` — "Zrušená rezervace" / "Cancelled booking" / "Скасоване бронювання"
- `notif.reason` — "Důvod: {reason}" / "Reason: {reason}" / "Причина: {reason}"

**Issues found:** NONE — works end-to-end.

**Action needed:** NONE.

---

## 7. Admin Client Card (`/booking/clients` + `/booking/clients/[id]`)

### Current State: OK — full-featured

**Client List (`/booking/clients/page.tsx`):**
- Paginated (50/page), URL-param based filters (q, filter, sort, page)
- Filter chips: Vsichni / VIP / Stali / Novi / Neduveryh.
- Sort: Vychozi / Jmeno / Navstevy / Posledni / Utrata
- Autocomplete search via `ClientSearchAutocomplete.tsx` → `GET /api/booking/clients/search`
- Shows: avatar, nickname, code, visits, no-shows, channels, trust badge, last visit

**Client Detail (`/booking/clients/[id]/page.tsx`):**
- Full hero header with avatar, trust badge, TG status, source
- Stats: visits, no-shows, points
- Trust Rank Card with gauges (trust score + reliability)
- Loyalty discount progress (5-visit cycle)
- Contacts section (multi-channel: phone/WA/TG/email, encrypted, decrypted for admin)
- Favorite girls ranking
- Girl notes
- Trust/ban admin actions
- Duplicate detection + merge (via `ClientDuplicates` component)
- Full booking history with desktop table + mobile timeline

**Search API (`/api/booking/clients/search/route.ts`):**
- Calls `getClientList()` from `client-queries.ts`
- Supports phone HMAC search, nickname/code LIKE, telegram username LIKE
- Returns max 10 results for autocomplete

**Issues found:**
- **[NONE]** Feature-complete, all data flowing correctly
- **[COSMETIC]** The `source: 'web'` label for GCAL-imported clients is misleading on the detail page (shows "web" instead of "gcal_import" in hero meta)

**Action needed:** See FIX-4B above.

---

## 8. `ContactsSyncButton` — API Call Verification

### Current State: OK

**Verified in `ContactsSyncButton.tsx`:**
- Calls `POST /api/contacts/sync` correctly
- Handles pagination via `nextPageToken` loop
- Shows progressive status ("Stranka N... (X kontaktu)")
- Handles non-JSON responses gracefully
- Displays final count: "X novych, Y aktualizovanych (z Z kontaktu)"

**Issues found:** NONE.

**Action needed:** NONE.

---

## 9. `QuickBookingPanel` — Client Search Step

### Current State: OK

**Verified in `QuickBookingPanel.tsx` lines 257-284:**
1. Text input with Enter → `handleSearchClient()` calls `searchClient(query)`
2. If not found: "Klient nenalezen — kliknete '+ Novy'" with create button
3. `handleCreateClient()` calls `createClient(nickname, 'phone')` → creates `KLIENT{NNNN}` numbered client
4. Found client shows: nickname, code, trust level, visits, last girl
5. Notes textarea optional
6. All data passed to `createBooking()` correctly

**Issues found:** NONE — flow is complete.

**Action needed:** NONE.

---

## Summary of Findings

| Area | Status | Action Required |
|------|--------|----------------|
| Google Contacts Sync | **OK** | None |
| searchClient / searchClients | **OK** | None |
| GCal client matching (5-char min) | **OK** | None |
| "Novy" clients in DB | **NEEDS WORK** | FIX-4A + FIX-4B |
| booking_reminders cleanup | **OK** | None |
| notifyClientCancelled | **OK** | None |
| Admin client list + detail | **OK** | None (cosmetic only) |
| ContactsSyncButton | **OK** | None |
| QuickBookingPanel client search | **OK** | None |

---

## Recommended Fixes (Priority Order)

### FIX-4B: Set correct `source` for GCal-imported clients
**Files:**
- `app/api/cron/gcal-sync/route.ts` line 158: change `'web'` → `'gcal_import'`
- `app/api/webhooks/gcal/route.ts`: add `source` to INSERT if missing

**Effort:** 5 min  
**Risk:** Low — only affects new imports going forward

### FIX-4A: Admin tool to review GCAL- clients
**Approach:** Add a section to `/booking/clients` page or a separate admin page that:
1. Lists all `GCAL-%` clients (count + list)
2. Shows each one's bookings
3. Suggests merge candidates (by `findDuplicates()`)
4. Allows bulk rename or merge

**Effort:** ~1-2 hours  
**Risk:** Low — read-only view + existing merge API

---

## Conclusion

The contacts/clients system is **production-ready**. The recent fixes (encryption in sync, 5-char min in GCal match, reminders cleanup on cancel) are all correctly implemented and verified.

The only remaining issue is **data quality** — GCAL-imported clients have `source: 'web'` (should be `'gcal_import'`) and some have generic/meaningless nicknames. This is a data hygiene issue, not a functional bug. The existing merge UI + duplicate detection can handle cleanup once admins are made aware of the GCAL-prefixed clients.
