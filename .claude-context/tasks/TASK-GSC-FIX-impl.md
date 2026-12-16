# TASK: GSC 404 Fix — Implementation

**Date:** 2026-10-13
**Status:** DONE

## Changes Made

### File: `next.config.ts`

#### 1. Interview slug redirects (P0 — fixes 7 URLs)

**Section C (Blog old URLs), lines 98-103:**
- Added 2 specific interview→blog post redirects BEFORE catch-all:
  - `/interview-cs/rozhovor-s-emou` → `/cs/blog/ema---young-blonde-escort-prague-for-sensual-gfe-experience`
  - `/interview-cs/rozhovor-s-naty` → `/cs/blog/naty-otevrene-nezna-a-hrava`
- Changed generic catch-alls from `:slug` passthrough to blog index:
  - `/interview-cs/:slug` → `/cs/blog` (was `/cs/blog/:slug`)
  - `/interview/:slug` → `/blog` (was `/blog/:slug`)

#### 2. Location neighborhood aliases (P0 — fixes 5+ URLs)

**New section D2 (lines 117-137):**
- Added 20 static redirects for neighborhood aliases across all 4 locales:
  - vinohrady → praha-2 (cs, en, de, uk)
  - nove-mesto → praha-2 (cs, en)
  - zizkov → praha-3 (cs, en, de, uk)
  - smichov → praha-5 (cs, en, de, uk)
  - stare-mesto → praha-2 (cs, en, de, uk)
  - praha-1 → praha-2 (cs, en)

#### 3. OG image old paths (P1 — fixes 2 URLs)

**Section E (lines 140-141):**
- `/profily/:slug/opengraph-image` → `/girl/:slug`
- `/:locale/soukromi/opengraph-image` → `/:locale/`

## Verification

- TypeScript: compiles without new errors
- All redirect rules use `permanent: true` (301)
- Specific overrides placed BEFORE catch-alls (correct Next.js priority)
- Total new redirects: 24
