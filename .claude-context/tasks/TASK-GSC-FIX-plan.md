# TASK: GSC 404 Fix Plan — Comprehensive Production Crawl

**Date:** 2026-10-13
**Source:** Production crawl test + TASKS-404.md analysis (original 85 URLs from Aug 2026)

## CRAWL RESULTS SUMMARY

Tested 60+ URL patterns against production `https://www.lovelygirls.cz`.
Most original 404s from August are **already fixed**. Remaining issues fall into 5 categories below.

---

## STILL 404: Complete List

### Category A: Interview slugs → non-existent blog posts (6 URLs)

The generic redirect `interview-cs/:slug → /cs/blog/:slug` and `interview/:slug → /blog/:slug` works, but the target blog slugs don't exist. The actual blog posts have different slugs.

| 404 URL | Redirects to | Actual blog post slug | Fix |
|---------|-------------|----------------------|-----|
| `/interview-cs/rozhovor-s-emily` | `/cs/blog/rozhovor-s-emily` (404) | No Emily interview exists | Redirect → `/cs/blog` (blog index) |
| `/interview-cs/rozhovor-s-emou` | `/cs/blog/rozhovor-s-emou` (404) | `/cs/blog/ema---young-blonde-escort-prague-for-sensual-gfe-experience` | Specific redirect |
| `/interview-cs/rozhovor-s-naty` | `/cs/blog/rozhovor-s-naty` (404) | `/cs/blog/naty-otevrene-nezna-a-hrava` | Specific redirect |
| `/interview-cs/rozhovor-s-luna` | `/cs/blog/rozhovor-s-luna` (404) | No Luna interview exists | Redirect → `/cs/blog` (blog index) |
| `/interview-cs/rozhovor-s-jessica` | `/cs/blog/rozhovor-s-jessica` (404) | No Jessica interview exists | Redirect → `/cs/blog` (blog index) |
| `/interview/interview-with-luna` | `/blog/interview-with-luna` (404) | No Luna interview exists | Redirect → `/blog` (blog index) |
| `/interview/interview-with-emily` | `/blog/interview-with-emily` (404) | No Emily interview exists | Redirect → `/blog` (blog index) |

**Fix approach:**
1. Add specific redirects in `next.config.ts` section C (Blog old URLs) BEFORE the generic catch-all:
```ts
// Interview slug overrides — MUST come before generic interview-cs/:slug catch-all
{ source: '/interview-cs/rozhovor-s-emou', destination: '/cs/blog/ema---young-blonde-escort-prague-for-sensual-gfe-experience', permanent: true },
{ source: '/interview-cs/rozhovor-s-naty', destination: '/cs/blog/naty-otevrene-nezna-a-hrava', permanent: true },
```
2. The remaining interview slugs (emily, luna, jessica) still 404 via the generic `/cs/blog/:slug` redirect. To fix ALL unknown interview slugs, replace the generic catch-all:
```ts
// OLD:
{ source: '/interview-cs/:slug', destination: '/cs/blog/:slug', permanent: true },
// NEW (keep specific ones above, then catch-all to blog index):
{ source: '/interview-cs/:slug', destination: '/cs/blog', permanent: true },
{ source: '/interview/:slug', destination: '/blog', permanent: true },
```
**But wait** — this would break any future interview-to-blog redirects where the slug matches. Since we've already added specific overrides for the known matches, changing the catch-all to point to blog index is safe for remaining unknown slugs.

**Recommended approach:** Add the 2 specific redirects, then change both catch-alls to redirect to blog index instead of `/cs/blog/:slug` and `/blog/:slug`.

### Category B: Location aliases → 404 (5 URLs)

The `pobocka/[slug]` page queries `locations WHERE name = ?` directly. DB only has `praha-2`, `praha-3`, `praha-5`. Aliases like `vinohrady`, `smichov`, `stare-mesto`, `nove-mesto`, `zizkov`, `praha-1` don't exist in DB.

| 404 URL | Should redirect to | Why |
|---------|-------------------|-----|
| `/cs/pobocka/vinohrady` | `/cs/pobocka/praha-2` | Vinohrady is the neighborhood name for Praha 2 |
| `/cs/pobocka/stare-mesto` | `/cs/pobocka/praha-1` → 404 too! | Staré Město = Praha 1, but praha-1 isn't in DB either |
| `/cs/pobocka/smichov` | `/cs/pobocka/praha-5` | Smíchov = Praha 5 |
| `/cs/pobocka/nove-mesto` | `/cs/pobocka/praha-2` | Nové Město is part of Praha 2 |
| `/cs/pobocka/zizkov` | `/cs/pobocka/praha-3` | Žižkov = Praha 3 |
| `/cs/pobocka/praha-1` | N/A | **Praha 1 location doesn't exist in DB!** Landing content exists but no physical location |

**Fix approach — static redirects in `next.config.ts`:**
```ts
// Location neighborhood aliases → canonical district slugs
// (All locales — /cs/pobocka/, /apartment/, /de/standort/, /uk/lokatsiya/)
...(['vinohrady', 'nove-mesto'].map(alias => ({
  source: '/:locale(cs|de|uk)/pobocka/${alias}',
  destination: '/:locale/pobocka/praha-2',
  permanent: true,
}))),
// etc for smichov → praha-5, zizkov → praha-3
```

Actually, simpler — add to section G's locale loop or as a dedicated block:
```ts
// Location aliases
{ source: '/cs/pobocka/vinohrady', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/cs/pobocka/nove-mesto', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/cs/pobocka/smichov', destination: '/cs/pobocka/praha-5', permanent: true },
{ source: '/cs/pobocka/zizkov', destination: '/cs/pobocka/praha-3', permanent: true },
{ source: '/apartment/vinohrady', destination: '/apartment/praha-2', permanent: true },
{ source: '/apartment/nove-mesto', destination: '/apartment/praha-2', permanent: true },
{ source: '/apartment/smichov', destination: '/apartment/praha-5', permanent: true },
{ source: '/apartment/zizkov', destination: '/apartment/praha-3', permanent: true },
{ source: '/de/standort/vinohrady', destination: '/de/standort/praha-2', permanent: true },
{ source: '/de/standort/smichov', destination: '/de/standort/praha-5', permanent: true },
{ source: '/de/standort/zizkov', destination: '/de/standort/praha-3', permanent: true },
{ source: '/uk/lokatsiya/vinohrady', destination: '/uk/lokatsiya/praha-2', permanent: true },
{ source: '/uk/lokatsiya/smichov', destination: '/uk/lokatsiya/praha-5', permanent: true },
{ source: '/uk/lokatsiya/zizkov', destination: '/uk/lokatsiya/praha-3', permanent: true },
```

**Re: praha-1 / stare-mesto** — Praha 1 location has SEO content in `landing-content.ts` but NO physical location in DB. Options:
- a) Add `praha-1` location to DB (if they plan to open one there)
- b) Redirect `/pobocka/praha-1` and `/pobocka/stare-mesto` to `/cs/pobocka/praha-2` (nearest)
- c) Redirect to homepage or divky listing

**Recommendation:** Redirect stare-mesto and praha-1 to praha-2 (nearest active location):
```ts
{ source: '/cs/pobocka/stare-mesto', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/cs/pobocka/praha-1', destination: '/cs/pobocka/praha-2', permanent: true },
```

### Category C: OG image old paths (2 URLs)

| 404 URL | Fix |
|---------|-----|
| `/profily/luna/opengraph-image` | Old profile path OG image. The `/profily/:slug` redirect goes to `/girl/:slug` but the appended `/opengraph-image` segment breaks the match. |
| `/uk/soukromi/opengraph-image` | Old privacy page OG image path. |

**Fix:** These are low-priority — Google re-crawls will pick up the new OG images. But if we want to fix:
```ts
{ source: '/profily/:slug/opengraph-image', destination: '/girl/:slug', permanent: true },
{ source: '/:locale/soukromi/opengraph-image', destination: '/:locale/', permanent: true },
```
**Recommendation:** Low priority. These will self-resolve as Google stops requesting them. Add if quick.

### Category D: Blog posts not in sitemap (FINDING, not 404)

The sitemap DOES include blog posts (confirmed in `app/sitemap.ts` lines 214-248), but WebFetch's summary missed them initially. Blog URLs are working correctly.

**However:** Hashtag pages ARE in sitemap (8 slugs × 4 locales = 32 URLs). Blog list + individual posts are generated. All confirmed working.

---

## ALREADY FIXED (Verified Working)

The following categories from TASKS-404.md are **confirmed working** on production:

### 1. Removed girls (~45 URLs) — ALL WORKING ✓
Tested: `anhel`, `anna`, `diana`, `christina`, `ema`, `karin`, `lara`, `sophie`, `sammy`, `nikol`, `niky`, `jessica`, `rebeca`, `lucka`, `marie`, `bibi`, `jennifer`, `samantha`

All redirect to the girls listing page (`/cs/divky` or `/girls`). The `removed_girl_slugs` mechanism + generic profile redirects are working.

### 2. `/girls/:slug` and `/girls-cz/:slug` patterns — ALL WORKING ✓
- `/girls/emily` → `/girl/emily` → profile page (200) ✓
- `/girls/nika` → `/girl/nika` → profile page (200) ✓
- `/girls-cz/lyra` → `/cs/profil/lyra` → listing (200, she's removed) ✓
- `/girl/linda`, `/girl/bibi`, etc. → listing (removed girls handled) ✓

### 3. Dead hashtags — ALL WORKING ✓
Tested: `atleticke-telo`, `bujne-tvary`, `polykani`, `tipy`
All redirect to girls listing. Dead hashtag list in `next.config.ts` section G is complete.

### 4. Czech service slugs under new path — ALL WORKING ✓
Tested: `/cs/sluzba/eroticka-masaz`, `/cs/sluzba/mazleni`, `/cs/sluzba/masaz-prostaty`, `/cs/sluzba/nataceni-bez-obliceje`, `/cs/sluzba/pansky-anal`, `/cs/sluzba/piss-active`, `/cs/sluzba/rimming-passive`, `/cs/sluzba/rollenspiel`
All redirect to correct service pages. SERVICE_SLUG mapping in section G covers these.

### 5. Old blog URLs — ALL WORKING ✓
- `/blog-cs/ceny-escortu-v-praze-co-ovlivnuje-cenu` → `/cs/blog/...` (200) ✓
- `/blog-cs/outcall-do-hotelu-v-praze-prakticky-pruvodce` → (200) ✓
- `/blog-cs/kalendar-dostupnosti-jak-ho-cist-a-rychle-domluvit` → (200) ✓
- `/blog-cs/eroticka-povidka-vytah-za-soumraku` → (200) ✓
- `/blog-cs/eroticke-povidky-balkon-nad-vltavou` → (200) ✓
- `/blog-cs/eroticke-pribehy-hodina-navic-u-staromaku` → (200) ✓
- `/blog-cs/jak-si-vybrat-spolecnici-v-praze-elegantne-a-bez-stresu` → `/cs/blog/jak-vybrat-spolecnici-praha` (200) ✓
- `/blog/discreet-incall-prague-how-it-works` → `/blog/soukrome-apartmany-escort-praha` (200) ✓
- `/blog/escort-outcall-prague-a-calm-hotel-guide` → (200) ✓
- `/blog/escort-prague-availability-how-to-read-todays-shifts` → (200) ✓
- `/blog/erotic-stories-elevator-at-dusk` → (200) ✓
- `/en/blog/proc-volit-overenou-escort-agenturu...` → (200) ✓

### 6. Structural/misc URLs — ALL WORKING ✓
- `/home` → `/` (200) ✓
- `/en/home` → `/` (200) ✓
- `/cz/main` → `/cs/` (200) ✓
- `/escort-praha` → `/cs/hashtag/escort-praha` (200) ✓
- `/bdsm` → `/blog` (200) ✓
- `/author/admin` → `/cs/` (200) ✓
- `/cs/landing/escort-prague` → `/cs/hashtag/escort-praha` (200) ✓

### 7. German service slugs (from GSC report) — ALL WORKING ✓
- `/de/leistung/classic` (200) ✓
- `/de/leistung/cuddling` (200) ✓
- `/de/leistung/licking` (200) ✓
- `/de/leistung/massage` (200) ✓
- `/de/leistung/deepthroat` (200) ✓
- `/de/leistung/cim` (200) ✓
- `/de/leistung/light_sm` (200) ✓
- `/de/leistung/shared_shower` (200) ✓
- `/en/praktiky/bdsm` → `/service/bdsm` (200) ✓
- `/sluzby/oral-bez-ochrany` → `/service/blowjob_no_condom` (200) ✓

### 8. Profile old paths — ALL WORKING ✓
- `/profily/luna` → `/girl/luna` (200) ✓
- `/cs/profil/luna` → `/cs/divka/luna` (200) ✓

---

## IMPLEMENTATION PLAN

### Priority P0 — Interview slug redirects (fixes 7 URLs)

**File:** `next.config.ts` — section C (Blog old URLs)

**Changes:**
1. Add specific interview→blog overrides BEFORE the generic catch-all (around line 98-100):
```ts
// Interview slug → actual blog post redirects
{ source: '/interview-cs/rozhovor-s-emou', destination: '/cs/blog/ema---young-blonde-escort-prague-for-sensual-gfe-experience', permanent: true },
{ source: '/interview-cs/rozhovor-s-naty', destination: '/cs/blog/naty-otevrene-nezna-a-hrava', permanent: true },
```

2. Change the generic interview catch-alls from `:slug` passthrough to blog index:
```ts
// OLD:
{ source: '/interview-cs/:slug', destination: '/cs/blog/:slug', permanent: true },
{ source: '/interview/:slug', destination: '/blog/:slug', permanent: true },
// NEW:
{ source: '/interview-cs/:slug', destination: '/cs/blog', permanent: true },
{ source: '/interview/:slug', destination: '/blog', permanent: true },
```

### Priority P0 — Location alias redirects (fixes 5+ URLs)

**File:** `next.config.ts` — new section between D and E, or in section G's locale loop

**Add:**
```ts
// === Location neighborhood aliases ===
{ source: '/cs/pobocka/vinohrady', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/cs/pobocka/nove-mesto', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/cs/pobocka/zizkov', destination: '/cs/pobocka/praha-3', permanent: true },
{ source: '/cs/pobocka/smichov', destination: '/cs/pobocka/praha-5', permanent: true },
{ source: '/cs/pobocka/stare-mesto', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/cs/pobocka/praha-1', destination: '/cs/pobocka/praha-2', permanent: true },
{ source: '/apartment/vinohrady', destination: '/apartment/praha-2', permanent: true },
{ source: '/apartment/nove-mesto', destination: '/apartment/praha-2', permanent: true },
{ source: '/apartment/zizkov', destination: '/apartment/praha-3', permanent: true },
{ source: '/apartment/smichov', destination: '/apartment/praha-5', permanent: true },
{ source: '/apartment/stare-mesto', destination: '/apartment/praha-2', permanent: true },
{ source: '/apartment/praha-1', destination: '/apartment/praha-2', permanent: true },
{ source: '/de/standort/vinohrady', destination: '/de/standort/praha-2', permanent: true },
{ source: '/de/standort/zizkov', destination: '/de/standort/praha-3', permanent: true },
{ source: '/de/standort/smichov', destination: '/de/standort/praha-5', permanent: true },
{ source: '/de/standort/stare-mesto', destination: '/de/standort/praha-2', permanent: true },
{ source: '/uk/lokatsiya/vinohrady', destination: '/uk/lokatsiya/praha-2', permanent: true },
{ source: '/uk/lokatsiya/zizkov', destination: '/uk/lokatsiya/praha-3', permanent: true },
{ source: '/uk/lokatsiya/smichov', destination: '/uk/lokatsiya/praha-5', permanent: true },
{ source: '/uk/lokatsiya/stare-mesto', destination: '/uk/lokatsiya/praha-2', permanent: true },
```

### Priority P1 — OG image old paths (2 URLs)

**File:** `next.config.ts` — section A or E

```ts
{ source: '/profily/:slug/opengraph-image', destination: '/girl/:slug', permanent: true },
{ source: '/:locale/soukromi/opengraph-image', destination: '/:locale/', permanent: true },
```

---

## TOTAL REMAINING 404s: ~14 URLs

| # | URL Pattern | Count | Fix | Priority |
|---|------------|-------|-----|----------|
| 1 | Interview slugs → non-existent blog posts | 7 | Specific redirects + catch-all to blog index | P0 |
| 2 | Location neighborhood aliases | 5+ | Static redirects in next.config.ts | P0 |
| 3 | OG image old paths | 2 | Redirect to profile/homepage | P1 |

## NOTES

- The vast majority of the original 85 URLs from August 2026 are now **fully resolved**
- All removed girl profiles redirect correctly
- All old service/praktiky/sluzby paths redirect correctly
- All old blog paths redirect correctly (except interview slugs)
- Dead hashtags redirect correctly
- Structural URLs (/home, /cz/main, etc.) redirect correctly
- Blog and hashtag pages are in the sitemap and working
- After fixing the ~14 remaining URLs, submit sitemap refresh in GSC
