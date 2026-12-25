# Client Dedup — Analysis & Implementation Plan

**Date:** 2026-12-16  
**Task:** #6 — Automatic deduplication + future prevention  
**Context:** ~7613 clients, ~6371 Google Contacts, ~1200 suspected duplicates from GCal imports  

---

## Part A: How Duplicates Get Created (Root Cause Analysis)

### A1. ALL Client Creation Paths (8 total)

| # | Path | File | client_number format | Dedup check before INSERT? |
|---|------|------|---------------------|---------------------------|
| 1 | **GCal cron sync** | `app/api/cron/gcal-sync/route.ts:155` | `GCAL-{ts}-{rand}` | `findClientFuzzy()` — exact nick + exact code + prefix 5+ chars |
| 2 | **GCal webhook** | `app/api/webhooks/gcal/route.ts:134` | `GCAL-{ts}-{rand}` | `findClientFuzzy()` — same as above |
| 3 | **Google Contacts sync** | `app/api/contacts/sync/route.ts:168` | `LG-{N}` | Normalized nickname map + phone HMAC set |
| 4 | **Quick Booking (admin)** | `lib/booking-actions.ts:633` | `KLIENT{NNNN}` | **NONE** — always creates new |
| 5 | **TG bot registration** | `lib/telegram-ai/booking-flow.ts:1528` | `LG-{N}` | `telegram_id` check in `buildClientContext()` before flow starts |
| 6 | **TG tool handler** | `lib/telegram-ai/tool-handlers.ts:543` | `LG-{N}` | `telegram_id` check (`ctx.isRegistered`) before INSERT |
| 7 | **ICS import script** | `scripts/import-ics-bookings.ts:133` | `ICS-{N}` | Exact nickname match only |
| 8 | **Admin import** | `app/api/admin/import-contacts/route.ts:227` | Custom | Phone HMAC dedup |

### A2. Root Causes of Duplicates

**ROOT CAUSE 1: GCal imports (paths #1, #2) — BIGGEST SOURCE**
- `findClientFuzzy()` tries: exact nickname → exact client_number → prefix match (5+ chars)
- **Problem:** Client is in DB as "Novy1612" (from GCal) but also as "Petr Novak" (from Google Contacts or TG). `findClientFuzzy("Novy1612")` does NOT match "Petr Novak" → creates duplicate.
- **Problem:** Girl enters "K Novy" in GCal. After stripping girl name "Kristyna", we get " Novy". `findClientFuzzy("Novy")` — only 4 chars, skips fuzzy. Creates new GCAL- client.
- **Problem:** Girl enters "Novy1612" one day and "novy1612" another. Exact match is case-sensitive → might miss.
- **Problem:** One-time cleanup in gcal-sync strips girl names from GCAL- nicknames, but only if `nickname LIKE g.name || ' %'` — doesn't cover all formats.

**ROOT CAUSE 2: Quick Booking admin panel (path #4) — NO DEDUP AT ALL**
- `createClient(nickname, channel)` creates blindly with `KLIENT{N}` number
- Admin types "Novy" → creates `KLIENT0231` even if LG-42 "Novy" already exists
- The UI does `searchClient()` first and shows "Klient nenalezen — kliknete '+ Novy'", but operator might misspell or not search at all

**ROOT CAUSE 3: ICS import script (path #7) — EXACT MATCH ONLY**
- `findOrCreateClient()` does `WHERE nickname = ?` — exact match only
- "Novy 1612" vs "Novy1612" vs "novy1612" → all different clients

**ROOT CAUSE 4: Google Contacts sync (path #3) — GOOD BUT INCOMPLETE**
- Has normalized nickname matching + phone HMAC dedup
- But normalize converts `o→0` which is aggressive (Novak → N0vak)
- Does NOT check against GCAL- or ICS- clients (only checks existing normalized nicknames)

---

## Part A3: Cross-Channel Duplicate Flow — TG → Google Contacts

**Real scenario (from user):**  
1. Client "Mustafa" writes to TG bot yesterday → system creates `LG-456` with `nickname: "Mustafa"`, `telegram_id: "123456"`, `source: 'telegram'`
2. Operator adds "Mustafa" (or "Mustafa B.") to Google Contacts with phone number
3. Next Google Contacts sync runs → must match existing `LG-456`, NOT create duplicate

**Current behavior of `/api/contacts/sync` (line 100-148):**
1. Loads ALL existing clients into `clientMap`: `normalize(nickname) → id` and `normalize(client_number) → id`
2. For each Google Contact: `normalize(contact.name)` → check `clientMap`
3. If match found: update phone on existing client (good!)
4. If no match: create new client (bad if name differs!)

**Where it breaks:**
- TG nick: `"Mustafa"` → `normalize()` = `"mustafa"` → in clientMap
- Google Contact: `"Mustafa"` → `normalize()` = `"mustafa"` → **MATCH** → updates phone ✓
- Google Contact: `"Mustafa B."` → `normalize()` = `"mustafab."` → **NO MATCH** → creates duplicate ✗
- Google Contact: `"Мустафа"` (cyrillic) → `normalize()` = `"мустафа"` → **NO MATCH** ✗
- Google Contact: `"Nový klient"` → `normalize()` = `"n0vyklient"` → **NO MATCH** (TG has `"Novy"` = `"n0vy"`) ✗

**The `o→0` normalization in contacts/sync is harmful:**
- It's trying to handle "O" vs "0" confusion in handwritten notes
- But it makes "Novotný" → "n0v0tny" and "Obrovský" → "0br0vsky"
- This doesn't help matching and can cause false negatives

**ROOT CAUSE 5: Google Contacts → System matching is nickname-only, no phone cross-check**

The sync checks `clientMap` (nickname) first. If the name in Google differs from TG nickname even slightly, it falls through to "create new". The phone HMAC check (`existingHmacs`) only skips contacts whose phone is ALREADY in `booking_clients.phone_hmac`. But TG-created clients have NO phone — they only have `telegram_id`. So the phone HMAC check doesn't help.

**Fix needed (included in STEP 5b below):**
Before creating a new client from Google Contact, also check:
1. Does this contact's phone match any `client_contacts.value_hmac`?
2. Is there a client with a similar normalized nickname (Levenshtein ≤ 2)?
3. If the Google Contact has no phone, do a broader nickname search

---

## Part B: Existing Merge Infrastructure

### B1. `findDuplicates()` in `lib/client-actions.ts`
Checks for one client at a time:
1. Phone HMAC match (via `client_contacts` join)
2. Telegram ID HMAC match (via `booking_clients.telegram_id_hmac`)
3. Similar nickname (`LIKE %name%`, min 3 chars)

**Strength:** Phone and TG matches are 100% reliable.  
**Weakness:** Nickname match is too broad (`%Novy%` matches "Novy", "Novy1612", "NovyKlient", "StaryNovy").

### B2. `mergeClients()` in `lib/client-actions.ts`
Properly moves: bookings, contacts, telegram_users, booking_drafts.  
Recomputes stats from actual bookings. Audit-logged. Admin-only.

**Strength:** Complete, correct, production-tested.  
**Weakness:** Manual — admin must approve each merge. No batch mode.

---

## Part C: Dedup Algorithm Design

### C1. Safety Principle: NEVER auto-merge without human review

False positive (merging two different people) = **CATASTROPHE**:
- Wrong person's bookings appear on someone else's card
- Trust score / ban status gets mixed
- Privacy violation (phone/TG leak)

**Decision:** Auto-detect + suggest → admin reviews and approves → merge.

### C2. Match Confidence Tiers

| Tier | Confidence | Match criteria | Action |
|------|-----------|----------------|--------|
| **DEFINITE** | 99%+ | Same phone HMAC OR same telegram_id/HMAC | Auto-merge (safe) |
| **HIGH** | 85%+ | Same normalized nickname + same girl + overlapping date range | Present to admin, pre-select "merge" |
| **MEDIUM** | 60%+ | Similar nickname (Levenshtein ≤ 2) + same girl | Present to admin, no pre-selection |
| **LOW** | <60% | Only nickname substring match | Show in "possible" list, skip by default |

### C3. Dedup Script Algorithm

```
Phase 1: Find DEFINITE matches (safe to auto-merge)
  - Group clients by phone_hmac → merge groups
  - Group clients by telegram_id_hmac → merge groups
  - Within each group: keep the one with more visits or LG- prefix

Phase 2: Find HIGH matches (GCAL- vs LG- with same nickname)
  FOR each GCAL-/ICS-/KLIENT client:
    1. Normalize nickname (lowercase, strip diacritics, collapse spaces)
    2. Find LG- clients with same normalized nickname
    3. If exactly 1 match AND they share a girl (from bookings_v2): HIGH match
    4. If multiple matches: skip (needs human review)

Phase 3: Find MEDIUM matches (fuzzy name similarity)
  FOR each GCAL- client with no match from Phase 1-2:
    1. Compute Levenshtein distance to all LG- nicknames
    2. If distance ≤ 2 AND same girl: MEDIUM match
    
Phase 4: Orphan cleanup
  - GCAL- clients with 0 bookings (booking was cancelled/deleted) → DELETE
  - GCAL- clients with nickname = "Google Calendar" → flag for manual review
```

### C4. Merge Priority Rules

When merging group of duplicates, **keep** the client that:
1. Has `telegram_id` set (highest priority — TG bot depends on it)
2. Has `phone_hmac` set
3. Has `LG-` prefix (from Google Contacts import — real data)
4. Has more `total_visits`
5. Was created earliest

The **merge target** (to be deleted) is the one with:
- `GCAL-` or `ICS-` prefix
- No phone/TG data
- Fewer visits

---

## Part D: Prevention — Stop Future Duplicates

### D1. Improve `findClientFuzzy()` for GCal imports

**Current:** Exact nick → exact code → prefix 5+ chars  
**Proposed:** Add steps:

```typescript
// After step 2 (exact client_number), before step 3 (prefix):

// 2b. Case-insensitive exact match
const ciMatch = await db.execute({
  sql: 'SELECT id FROM booking_clients WHERE LOWER(nickname) = LOWER(?) LIMIT 1',
  args: [clientName],
});
if (ciMatch.rows.length > 0) return Number(ciMatch.rows[0].id);

// 2c. Normalized match (strip diacritics, lowercase)
const normalized = clientName.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normMatch = await db.execute({
  sql: `SELECT id FROM booking_clients
        WHERE LOWER(REPLACE(REPLACE(REPLACE(nickname, 'á','a'), 'é','e'), 'í','i'))
          = ? LIMIT 1`,
  args: [normalized],
});
// (In practice: add a nickname_normalized column to avoid runtime computation)
```

**Better approach:** Add `nickname_normalized` column to `booking_clients`, computed on INSERT/UPDATE. Index it. Match against it.

### D2. Add dedup check to Quick Booking `createClient()`

**Current:** No check at all.  
**Proposed:**

```typescript
export async function createClient(nickname, channel) {
  // Check if client with same/similar nickname exists
  const existing = await db.execute({
    sql: `SELECT id, client_number, nickname FROM booking_clients
          WHERE nickname = ? OR LOWER(nickname) = LOWER(?)
          LIMIT 1`,
    args: [nickname, nickname],
  });
  
  if (existing.rows.length > 0) {
    // Return existing instead of creating duplicate
    return {
      id: Number(existing.rows[0].id),
      clientNumber: String(existing.rows[0].client_number),
      isExisting: true,  // new flag for UI to show warning
    };
  }
  
  // ... create as before
}
```

**UI change in QuickBookingPanel:** When `isExisting: true`, show:
"Klient s timto jmenem uz existuje — pouzit existujiciho?"

### D3. Add `nickname_normalized` column

```sql
ALTER TABLE booking_clients ADD COLUMN nickname_normalized TEXT;
CREATE INDEX idx_bc_nick_norm ON booking_clients(nickname_normalized);
```

Compute on every INSERT/UPDATE:
```typescript
function normalizeNickname(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '')
    .trim();
}
```

Then `findClientFuzzy()` can do:
```sql
SELECT id FROM booking_clients WHERE nickname_normalized = ? LIMIT 1
```

### D4. Improve GCal event name extraction

**Current problem:** Girl enters "Kristyna Novy1612" in GCal. After stripping "Kristyna": "Novy1612". But the same client might be "Petr Novak" in contacts.

**Solution:** When creating a GCAL- client, also store the original GCal summary in notes. This helps admin during manual review.

### D5. Source tracking — already partially done

Both GCal paths now use `source: 'gcal_import'` (verified in webhook, cron uses `'web'` — this is the FIX-4B from contacts-plan.md that needs fixing).

---

## Part E: Implementation Plan (Priority Order)

### STEP 1: Fix `source` in gcal-sync cron (5 min)
**File:** `app/api/cron/gcal-sync/route.ts` line 158  
**Change:** `'web'` → `'gcal_import'`  
**Why first:** Needed for dedup script to identify GCAL-created clients.

### STEP 2: Add `nickname_normalized` column (30 min)
**File:** `lib/db.ts` — add migration  
**File:** New migration script to backfill existing rows  
**Purpose:** Enables reliable matching across all paths.

### STEP 3: Create dedup admin API endpoint (2h)
**File:** New `app/api/admin/dedup/route.ts`  
**GET:** Returns list of suspected duplicate groups with confidence tier  
**POST:** Executes merge for a specific pair (calls existing `mergeClients()`)  

Algorithm:
1. Phase 1: Group by phone_hmac, telegram_id_hmac → DEFINITE
2. Phase 2: Group GCAL-/ICS- by nickname_normalized → match to LG- → HIGH
3. Phase 3: Return results as JSON: `{ groups: [{ keep: Client, merge: Client[], confidence: string }] }`

### STEP 4: Create dedup admin UI page (2h)
**File:** New `app/booking/dedup/page.tsx`  
**Features:**
- Shows duplicate groups with confidence badges
- "Merge" button per pair (calls POST above)
- "Skip" button to dismiss false positives
- "Merge All Definite" bulk button for phone/TG matches
- Summary: "X groups found, Y definite, Z high, W medium"

### STEP 5: Improve `findClientFuzzy()` (30 min)
**File:** `lib/gcal-client-match.ts`  
**Changes:**
- Add case-insensitive match step
- Add `nickname_normalized` match step
- Lower the min-length guard from 5 → 4 (catches "Novy") BUT only when matching against normalized column

### STEP 5b: Fix Google Contacts sync matching (1h)
**File:** `app/api/contacts/sync/route.ts`  
**Changes:**

1. **Remove `o→0` from normalize()** — it causes more harm than good. Replace with simple `lowercase + strip diacritics + strip spaces`.

2. **Add fuzzy nickname matching before creating new client:**
```typescript
// After clientMap lookup fails (line 145-147), before toCreate.push:
// Try fuzzy match: does any existing client have a similar nickname?
const fuzzyMatch = findBestFuzzyMatch(norm, clientMap);
if (fuzzyMatch) {
  if (contact.phone) {
    toUpdatePhone.push({ id: fuzzyMatch, phone: contact.phone });
  } else {
    skipped++;
  }
  continue;
}
```

3. **Add phone cross-check against `client_contacts` table:**
```typescript
// If contact has phone, check client_contacts.value_hmac too
// (catches TG clients who later got phone added via different channel)
if (contact.phone) {
  const hmac = hmacSearch(cleanPhone);
  const contactMatch = await db.execute({
    sql: 'SELECT client_id FROM client_contacts WHERE value_hmac = ? LIMIT 1',
    args: [hmac],
  });
  if (contactMatch.rows.length > 0) {
    // Phone exists in client_contacts but not in booking_clients.phone_hmac
    // → Update the main record too
    toUpdatePhone.push({ id: Number(contactMatch.rows[0].client_id), phone: contact.phone });
    continue;
  }
}
```

4. **Add broader matching for phoneless contacts:**
When a Google Contact has no phone and normalize doesn't match, try:
- `LOWER(nickname)` search (without the aggressive `o→0`)
- Prefix match: Google "Mustafa B." → check if any client starts with "Mustafa"

### STEP 6: Add dedup check to `createClient()` (30 min)
**File:** `lib/booking-actions.ts`  
**Changes:**
- Before INSERT: check nickname_normalized match
- Return `isExisting` flag
- Update QuickBookingPanel to handle the flag

### STEP 7: One-time cleanup run (admin action)
- Admin opens `/booking/dedup`
- Reviews DEFINITE matches → bulk merge
- Reviews HIGH matches one by one
- Cleans up orphan GCAL- clients with 0 bookings

---

## Part F: Safety Guardrails

1. **Merge is irreversible** — existing audit log captures all details before DELETE
2. **No auto-merge for nickname-only matches** — always require admin review
3. **Phone/TG matches CAN be auto-merged** — these are unique identifiers
4. **Merge always keeps the richer record** (more visits, has TG, has phone)
5. **Dry-run mode** in dedup API — `GET /api/admin/dedup?dry=true` returns matches without executing
6. **Rate limit** — max 100 merges per request to avoid timeout
7. **Backup before bulk merge** — log all merge pairs to audit_log before execution

---

## Part G: Estimated Impact

| Metric | Before | After |
|--------|--------|-------|
| Total clients | ~7613 | ~6400 (estimated after dedup) |
| GCAL- orphans | ~1200 | ~0 |
| Duplicate bookings per client | Scattered | Consolidated |
| New duplicates/week (prevention) | ~20-30 | ~0-2 |

---

## Files to Create/Modify

| File | Action | Effort |
|------|--------|--------|
| `app/api/cron/gcal-sync/route.ts` | Fix source: 'web' → 'gcal_import' | 1 line |
| `lib/db.ts` | Add nickname_normalized column + migration | 15 min |
| `lib/gcal-client-match.ts` | Improve findClientFuzzy with normalized match | 30 min |
| `lib/booking-actions.ts` | Add dedup check to createClient() | 20 min |
| `app/api/admin/dedup/route.ts` | **NEW** — dedup detection + merge API | 2h |
| `app/booking/dedup/page.tsx` | **NEW** — admin dedup review page | 2h |
| `app/api/contacts/sync/route.ts` | Fix normalize(), add fuzzy match + phone cross-check | 1h |
| `components/booking/QuickBookingPanel.tsx` | Handle isExisting flag | 15 min |
| Backfill script | Populate nickname_normalized for all existing rows | 15 min |

**Total estimated effort:** ~7 hours
