# Contacts Sync Cron — Implementation Report

**Date:** 2026-12-16
**Task:** #8 — Automatický Google Contacts sync cron každých 15 minut

---

## What was done

### 1. Created `app/api/cron/contacts-sync/route.ts`

New cron endpoint that automatically syncs ALL Google Contacts every 15 minutes.

**Key differences from manual `/api/contacts/sync`:**
- `GET` handler (not POST) — standard for Vercel cron
- `CRON_SECRET` Bearer auth (not `requireBooking()`)
- Processes ALL pages in a single run (loops on `nextPageToken`)
- `maxDuration = 120` (2 min, vs 60s for manual sync)
- Returns aggregate stats across all pages

**Matching logic (identical to improved manual sync):**
1. Exact normalized nickname match via `clientMap`
2. `nickname_normalized` column match via `normMap`
3. Prefix match (4+ chars) — catches "Mustafa B." → "Mustafa"
4. Phone cross-check via `client_contacts.value_hmac` — catches TG clients
5. Phone HMAC dedup — skips contacts whose phone already exists

**On match:** Updates phone (encrypted) if client has no phone yet
**No match:** Creates new client with `LG-{N}`, `source: 'google_contacts'`, `nickname_normalized`

### 2. Updated `vercel.json`

Added cron entry:
```json
{
  "path": "/api/cron/contacts-sync",
  "schedule": "*/15 * * * *"
}
```

---

## Files changed

| File | Change |
|------|--------|
| `app/api/cron/contacts-sync/route.ts` | **NEW** — cron route |
| `vercel.json` | Added cron entry |

---

## Verification

- TypeScript compiles cleanly with project tsconfig (`npx tsc --noEmit --project tsconfig.json` — no new errors)
- JSON valid in vercel.json
- Auth pattern matches existing gcal-sync cron
- All imports verified (`normalizeNickname`, `encrypt`, `hmacSearch`, `getSharedAccessToken`, `db`)
