# TASK: Fix chybějících avatarů (is_primary fallback)

## Problém

Některé dívky (např. Kristýna, Mia) mají fotky v DB, ale **žádná nemá `is_primary = 1`**. Queries které filtrují `AND is_primary = 1` pak vrátí NULL a místo fotky se zobrazí jen iniciály.

**Správný vzor** (již používaný v `lib/queries.ts` → `getAllGirlsForAdmin` a dalších):
```sql
ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1
```
Tento vzor vrátí primární fotku pokud existuje, jinak první fotku podle display_order/id.

## Data z DB dumpu

V `docs/secretstory-export/girl_photos.sql` jsou dívky s **girl_id = 20** (5 fotek z 2025-12, 3 z 2026-01) kde **VŠECHNY mají `is_primary = 0`** kromě id=116 (is_primary=1). Ale nové dívky přidané přes upload mohou mít situaci kde admin nenastavil primární fotku.

Fotky se přidávají přes `lib/photo-actions.ts` a `lib/fotky-actions.ts` s `is_primary = 0` — primární se nastavuje ručně přes setPrimary akci. Pokud admin/dívka toto neudělá, žádná fotka není primary.

## Soubory k opravě (8 míst s chybným SQL)

### 1. `app/booking/girls/page.tsx:23`
**Kontext:** STUDIOFLOW admin — seznam dívek
```sql
-- CHYBNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id AND is_primary = 1 LIMIT 1) AS photo_url
-- SPRÁVNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url
```

### 2. `lib/booking-actions.ts:123`
**Kontext:** `getScheduleForDate()` — rozvrh na den
```sql
-- CHYBNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id AND is_primary = 1 LIMIT 1) AS photo_url,
-- SPRÁVNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url,
```

### 3. `lib/booking-actions.ts:841`
**Kontext:** `getWeekScheduleForAllGirls()` — týdenní rozvrh
```sql
-- CHYBNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id AND is_primary = 1 LIMIT 1) AS photo_url
-- SPRÁVNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url
```

### 4. `lib/telegram-ai/tool-handlers.ts:125`
**Kontext:** Telegram bot — girl detail
```sql
-- CHYBNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id AND is_primary = 1 LIMIT 1) AS photo_url
-- SPRÁVNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url
```

### 5. `lib/telegram-ai/tool-handlers.ts:600`
**Kontext:** Telegram bot — story publication
```sql
-- CHYBNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id AND is_primary = 1 LIMIT 1) AS photo_url
-- SPRÁVNĚ:
(SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo_url
```

### 6. `app/[locale]/(admin)/admin/divky/[id]/page.tsx:32`
**Kontext:** Admin detail dívky — avatar v hlavičce
```sql
-- CHYBNĚ:
SELECT url FROM girl_photos WHERE girl_id = ? AND is_primary = 1 LIMIT 1
-- SPRÁVNĚ:
SELECT url FROM girl_photos WHERE girl_id = ? ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1
```

### 7. `app/[locale]/recenze/nova/[slug]/page.tsx:106`
**Kontext:** Nová recenze — fotka dívky
```sql
-- CHYBNĚ:
(SELECT url FROM girl_photos WHERE girl_id=g.id AND is_primary=1 LIMIT 1) as photo
-- SPRÁVNĚ:
(SELECT url FROM girl_photos WHERE girl_id=g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) as photo
```

### 8. `lib/client-queries.ts:344-345`
**Kontext:** Client stats — oblíbené dívky klienta
```sql
-- CHYBNĚ:
(SELECT gp.url FROM girl_photos gp WHERE gp.girl_id = g.id
 AND gp.is_primary = 1 LIMIT 1) AS photo_url
-- SPRÁVNĚ:
(SELECT gp.url FROM girl_photos gp WHERE gp.girl_id = g.id
 ORDER BY gp.is_primary DESC, gp.display_order ASC, gp.id ASC LIMIT 1) AS photo_url
```

### 9. `lib/queries.ts:2426`
**Kontext:** Batch photo fetch pro více dívek
```sql
-- CHYBNĚ:
SELECT girl_id, url FROM girl_photos WHERE is_primary = 1 AND girl_id IN (...) GROUP BY girl_id
-- SPRÁVNĚ (s COALESCE subquery pattern nelze jednoduše, ale můžeme přepsat):
SELECT girl_id, url FROM girl_photos WHERE girl_id IN (...)
  AND id = (
    SELECT id FROM girl_photos gp2
    WHERE gp2.girl_id = girl_photos.girl_id
    ORDER BY gp2.is_primary DESC, gp2.display_order ASC, gp2.id ASC LIMIT 1
  )
```
**Alternativa** (jednodušší, proven pattern):
```sql
SELECT p.girl_id, p.url
FROM girl_photos p
INNER JOIN (
  SELECT girl_id, MIN(id) AS best_id
  FROM (
    SELECT girl_id, id, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY is_primary DESC, display_order ASC, id ASC) AS rn
    FROM girl_photos WHERE girl_id IN (...)
  ) ranked WHERE rn = 1
) best ON best.girl_id = p.girl_id AND best.best_id = p.id
```
**Nejjednodušší alternativa** (libSQL/SQLite supports this):
```sql
SELECT girl_id, url FROM girl_photos
WHERE girl_id IN (${placeholders})
GROUP BY girl_id
HAVING id = MIN(CASE WHEN is_primary = 1 THEN id END)
   OR (MIN(CASE WHEN is_primary = 1 THEN id END) IS NULL AND id = MIN(id))
```
**Doporučená nejčistší varianta:**
```sql
SELECT girl_id, url FROM (
  SELECT girl_id, url, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY is_primary DESC, display_order ASC, id ASC) AS rn
  FROM girl_photos WHERE girl_id IN (${placeholders})
) WHERE rn = 1
```

## Soubory které jsou SPRÁVNĚ (nepotřebují úpravu)

| Soubor | Řádek | Vzor | Stav |
|--------|-------|------|------|
| `lib/queries.ts:78` | getAllGirlsForAdmin | `ORDER BY is_primary DESC, display_order ASC, id ASC` | OK |
| `lib/queries.ts:194` | getAllGirls | `ORDER BY is_primary DESC, display_order ASC, id ASC` | OK |
| `lib/queries.ts:584,599,611,626,728,763` | Various | `ORDER BY is_primary DESC, ...` | OK |
| `lib/queries.ts:898,1140,2138,2297,2481,2507,2531` | Various | `ORDER BY is_primary DESC, ...` | OK |
| `lib/story-schedule.ts:269` | Story schedule | `ORDER BY is_primary DESC, id ASC` | OK |
| `lib/booking-queries.ts:68-70` | getBookableGirls | `COALESCE(primary, any)` | OK |
| `app/api/feed/paramour/route.ts:96-98` | Paramour feed | `ORDER BY is_primary DESC, display_order ASC` | OK |

## Důvod problému

Fotky se uploadují přes `lib/photo-actions.ts` (řádek 67) vždy s `is_primary = 0`. Primární fotka se nastavuje manuálně přes `setPrimary` akci. Pokud admin toto pro danou dívku nikdy neudělal, **žádná fotka nemá `is_primary = 1`** a všechny queries s `AND is_primary = 1` vrátí NULL.

## Doporučení

Jednoduchý fix — nahradit `AND is_primary = 1 LIMIT 1` vzorem `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` ve všech 9 místech. Toto je proven pattern již používaný na 15+ místech v `lib/queries.ts`.

Případně navíc: v `uploadPhoto` akci automaticky nastavit `is_primary = 1` pokud je to první fotka dívky (žádná jiná neexistuje). Toto by řešilo root cause, ale fallback v SQL je stále potřeba jako pojistka.
