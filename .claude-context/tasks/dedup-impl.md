# Client Dedup — Implementation Report

**Date:** 2026-12-17  
**Task:** #7 — Implement dedup prevention + cleanup page  

---

## Changes Made (6 steps)

### KROK 1: `nickname_normalized` column + backfill migration
**File:** `lib/db.ts`
- Added `ALTER TABLE booking_clients ADD COLUMN nickname_normalized TEXT`
- Added index `idx_bc_nick_norm ON booking_clients(nickname_normalized)`
- Added migration `nickname_normalized_backfill` — iterates all clients, computes `normalizeNickname()` in JS (lowercase + strip diacritics + strip spaces), writes back to DB
- Uses `_migrations` table to run only once

### KROK 2: Improved `findClientFuzzy()`
**File:** `lib/gcal-client-match.ts`
- Added exported `normalizeNickname(name)` function: `lowercase → NFD strip diacritics → strip spaces → trim`
- Added 2 new match steps between exact and fuzzy prefix:
  - Step 3: Case-insensitive exact match (`LOWER(nickname) = LOWER(?)`)
  - Step 4: Normalized match (`nickname_normalized = ?`, min 3 chars)
- Original prefix match (step 5) unchanged

### KROK 3: Dedup check in `createClient()`
**File:** `lib/booking-actions.ts`
- Before INSERT: checks `LOWER(nickname)` and `nickname_normalized` for existing match
- If match found: returns `{ id, clientNumber, isExisting: true }` instead of creating duplicate
- New clients get `nickname_normalized` set on INSERT
- Return type updated: `{ id; clientNumber; isExisting?: boolean }`

### KROK 4: QuickBookingPanel dedup warning
**File:** `components/booking/QuickBookingPanel.tsx`
- Added `dedupWarning` state
- `handleCreateClient()` now checks `isExisting` flag from `createClient()`
- When existing client found: loads full client data via `searchClient()`, shows yellow warning bar
- Warning: "Klient 'X' (LG-42) uz existuje — pouzit?"
- Warning clears on input change and reset

### KROK 5: Dedup API endpoint
**File:** `app/api/admin/dedup/route.ts` (NEW)
- `GET` — detects duplicate groups in 3 phases:
  - Phase 1 (DEFINITE): same `phone_hmac` in `client_contacts` + `booking_clients.phone_hmac` + `telegram_id_hmac`
  - Phase 2 (HIGH): GCAL-/ICS-/KLIENT clients with same `nickname_normalized` as LG- client + shared girl
  - Phase 3 (MEDIUM): GCAL- clients with similar `nickname_normalized` prefix + single LG- match
- `POST { keepId, mergeId }` — executes merge via existing `mergeClients()`
- Keep priority: has_telegram > has_phone > LG- prefix > more visits > earliest ID
- Admin-only auth check

### KROK 6: Dedup admin page
**Files:**
- `app/booking/dedup/page.tsx` (NEW) — Server Component, admin-only redirect
- `components/booking/DedupActions.tsx` (NEW) — Client Component:
  - Loads dedup data via `GET /api/admin/dedup`
  - Summary cards: total / definite / high / medium counts
  - Filter chips: All / Definite / High / Medium
  - "Sloucit vsechny Definite" bulk merge button with confirm dialog
  - Per-group: merge + skip buttons
  - Merged groups shown as faded with "Slouceno" label
  - Mobile responsive

### Bonus: `nickname_normalized` on GCal INSERT
**Files:**
- `app/api/cron/gcal-sync/route.ts` — imports `normalizeNickname`, sets `nickname_normalized` on new client INSERT
- `app/api/webhooks/gcal/route.ts` — same

---

## Safety Guardrails Implemented

1. **No auto-merge on name alone** — only phone/TG HMAC is DEFINITE
2. **Admin-only** — dedup API + page require `role === 'admin'`
3. **Merge uses existing `mergeClients()`** — audit-logged, moves bookings/contacts/TG users
4. **Bulk merge requires `confirm()` dialog**
5. **Skip button** — dismiss false positives without merging

## Files Summary

| File | Action |
|------|--------|
| `lib/db.ts` | Modified — nickname_normalized column + backfill migration + CHECK constraint update |
| `lib/gcal-client-match.ts` | Modified — normalizeNickname export + 2 new match steps |
| `lib/booking-actions.ts` | Modified — dedup check in createClient() |
| `components/booking/QuickBookingPanel.tsx` | Modified — dedupWarning state + UI |
| `app/api/admin/dedup/route.ts` | **NEW** — dedup detection + merge API |
| `app/booking/dedup/page.tsx` | **NEW** — dedup admin page |
| `components/booking/DedupActions.tsx` | **NEW** — dedup UI component |
| `app/api/cron/gcal-sync/route.ts` | Modified — normalizeNickname on INSERT |
| `app/api/webhooks/gcal/route.ts` | Modified — normalizeNickname on INSERT |

## TypeScript Check
Passed — only pre-existing e2e test errors (unrelated).

---

## Addendum: Google Contacts Sync Fixes (ROOT CAUSE 5)

**File:** `app/api/contacts/sync/route.ts`

### Fix 1: Remove harmful `o→0` normalization
- Replaced local `normalize()` with `normalizeNickname()` from `lib/gcal-client-match.ts`
- Old: `o→0` transformation (caused "Novotny" → "n0v0tny", breaking matches)
- New: simple lowercase + strip diacritics + strip spaces (consistent with all other matching)

### Fix 2: Multi-step fallback matching before creating new client
Added 3 fallback steps when `clientMap.get(norm)` returns no match:
1. **`normMap` lookup** — checks `nickname_normalized` column (catches slightly different spellings)
2. **Prefix match** — if `norm.length >= 4`, checks if any existing client's normalized name starts with or is a prefix of the contact name. Catches "Mustafa B." matching existing "Mustafa".
3. **Phone cross-check via `client_contacts`** — if contact has phone, checks `client_contacts.value_hmac`. Catches TG-created clients who have no `booking_clients.phone_hmac` but have phone in `client_contacts` from a different channel.

### Fix 3: `nickname_normalized` on INSERT
New clients from Google Contacts sync now get `nickname_normalized` set on creation.

### Fix 4: Load `client_contacts` phone HMACs
Loads all phone/whatsapp HMACs from `client_contacts` table into `contactPhoneMap` for cross-channel dedup.

---

## NOT committed — awaiting lead approval.
