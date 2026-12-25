# Real-time Google Contacts Lookup — Implementation Report

**Date:** 2026-12-17
**Task:** #9 — Real-time Google Contacts lookup pri hledani klienta

---

## What was done

### Added `lookupGoogleContact()` helper in `lib/booking-actions.ts`

New private async function that:
1. Gets shared OAuth token via `getSharedAccessToken()`
2. Calls `people.googleapis.com/v1/people:searchContacts` with the query
3. Takes first match — extracts name + phone
4. Dedup checks: `nickname_normalized` match and `phone_hmac` match
5. If no existing client found: creates new `booking_client` with:
   - `LG-{N}` client number
   - `nickname_normalized` via `normalizeNickname()`
   - Encrypted phone (`encrypt()` + `hmacSearch()`)
   - `deep_link_token` (random 16-char hex)
   - `source: 'google_contacts'`, `trust_level: 'new'`, `trust_score: 100`
6. Returns `ClientSearchResult` for the new client

### Modified `searchClient()` (line ~157)

Added fallback after DB search returns 0 results:
```typescript
if (result.rows.length === 0) {
  if (q.length >= 3) {
    return lookupGoogleContact(q);
  }
  return null;
}
```

### Modified `searchClients()` (line ~200)

Same fallback for the multi-result autocomplete search:
```typescript
if (clients.length === 0 && q.length >= 3) {
  const googleResult = await lookupGoogleContact(q);
  if (googleResult) return [googleResult];
}
```

### Cleaned up imports

- Added static imports at top: `crypto`, `encrypt`, `hmacSearch`, `getSharedAccessToken`, `normalizeNickname`
- Removed redundant dynamic import `await import('./gcal-client-match')` in `createClient()`

---

## Flow (operator perspective)

1. Operator types "Mustafa" in quick booking search
2. `searchClient("Mustafa")` queries DB — no match
3. `lookupGoogleContact("Mustafa")` calls Google People API
4. Finds "Mustafa Bayraktar" with phone +420 777 123 456
5. Creates new client LG-247 with encrypted phone
6. Returns the new client to the operator
7. Operator sees: "Mustafa Bayraktar (LG-247) — Novy klient"

## Safety guards

- Min query length 3 chars (prevents broad API calls)
- Dedup: checks `nickname_normalized` and `phone_hmac` before INSERT
- Graceful failure: returns null on any API/DB error (operator can still create manually)
- No duplicate creation: if contact already exists in DB, returns null and lets DB query handle it

---

## Files changed

| File | Change |
|------|--------|
| `lib/booking-actions.ts` | Added `lookupGoogleContact()`, fallbacks in `searchClient()` + `searchClients()`, cleaned imports |

---

## Verification

- TypeScript compiles cleanly (`npx tsc --noEmit --project tsconfig.json` — no errors in booking-actions)
- All existing function signatures unchanged
- `ClientSearchResult` interface unchanged — no downstream breakage
