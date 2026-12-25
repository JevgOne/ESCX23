# Contacts — Implementation Report (FIX-4B)

**Date:** 2026-12-17  
**Task:** #2 — Implement contact fixes per plan  

---

## Changes Made

### FIX-4B: Set correct `source` for GCal-imported clients

**Problem:** When GCal sync creates new `booking_clients` records (clients not found by fuzzy match), the `source` column was set to `'web'` instead of `'gcal_import'`. This made it impossible for admins to distinguish GCal-auto-created clients from web bookings.

**Files changed:**

1. **`app/api/cron/gcal-sync/route.ts`** (line 158)
   - Changed: `'web'` → `'gcal_import'` in the INSERT INTO booking_clients statement
   - This is the cron job that runs every 15 minutes

2. **`app/api/webhooks/gcal/route.ts`** (line 137)
   - Changed: `'web'` → `'gcal_import'` in the INSERT INTO booking_clients statement
   - This is the Google Calendar push notification webhook

3. **`lib/db.ts`** (line 578-579)
   - Added `'gcal_import'` and `'google_contacts'` to the CHECK constraint on `booking_clients.source`
   - Previous constraint: `CHECK (source IN ('phone', 'telegram', 'whatsapp', 'walkin', 'web'))`
   - New constraint: `CHECK (source IN ('phone', 'telegram', 'whatsapp', 'walkin', 'web', 'gcal_import', 'google_contacts'))`
   - Note: `'google_contacts'` was already used by `/api/contacts/sync` but missing from the CHECK

**Risk:** Low — only affects new imports going forward. Existing `'web'` records are unchanged.

**TypeScript check:** Passed (only pre-existing e2e test errors, unrelated).

---

## NOT implemented (per task instructions)

- **FIX-4A** (admin tool for GCAL- client review) — deferred, nice-to-have
- No commit made — awaiting lead approval
