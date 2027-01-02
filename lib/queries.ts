import { db } from './db';
import { unstable_cache } from 'next/cache';
import { pragueDateISO, pragueDayOfWeek, formatPragueTime, isWithinShift, isBeforeShift, isShiftEnded, displayTime, classifyShift, type ShiftCategory } from './utils';

/* =========================================================
 *  Sprint 1 query helpers — čte přímo z importovaného Secretstory schema
 *  (girls, girl_photos, girl_schedules, services, pricing_plans, …)
 *
 *  V Sprint 2 se schema přejmenuje (companions, photos, …) podle ZADANI.
 *  Tehdy se tyhle helpery aktualizují / přepíšou na Prisma.
 * ========================================================= */

export type GirlStatus = 'working' | 'later' | 'off';

/** is_new=1 OR badge_type='new' — flag is authoritative, no time expiry. */
function computeIsNew(dbIsNew: unknown, _createdAt: unknown, badgeType?: unknown): boolean {
  return String(badgeType ?? '') === 'new' || Number(dbIsNew) === 1;
}

/** SQL expression: "address - district" for public location display, falls back to display_name. */
const LOC_DISPLAY = (alias: string) =>
  `CASE WHEN ${alias}.address IS NOT NULL AND ${alias}.address != '' THEN ${alias}.address || ' - ' || COALESCE(${alias}.district, ${alias}.display_name) ELSE ${alias}.display_name END`;

function parseLangs(raw: unknown): string[] {
  if (!raw) return ['cs', 'en'];
  const s = String(raw).trim();
  if (s.startsWith('[')) {
    try { return JSON.parse(s) as string[]; } catch { /* fall through */ }
  }
  return s.split(',').map((l) => l.trim()).filter(Boolean);
}

export interface GirlCard {
  id: number;
  slug: string;
  name: string;
  age: number;
  height: number | null;
  weight: number | null;
  bust: number | null;
  location: string | null;
  primaryPhoto: string | null;
  secondaryPhoto: string | null;
  photoCount: number;
  videoCount: number;
  status: GirlStatus;
  shiftFrom: string | null;
  shiftTo: string | null;
  tomorrowFrom: string | null;
  tomorrowTo: string | null;
  isVip: boolean;
  isPaused: boolean;
  isNew: boolean;
  badgeType: string | null;
  ethnicity: string | null;
  languages: string[];
  rating: number;
  reviewsCount: number;
  hashtags: string[];
  shiftCategory: ShiftCategory | null;
  girlType: string;
  isEscortToday: boolean;
}

/** Dívky nabízející konkrétní službu (pro /sluzba/[slug]). */
export async function getGirlsForService(serviceSlug: string): Promise<GirlCard[]> {
  const dayOfWeek = pragueDayOfWeek();
  const today = pragueDateISO();
  const now = formatPragueTime();

  const result = await db.execute({
    sql: `
      SELECT
        g.id, g.slug, g.name, g.age, g.height, g.weight, g.bust, g.location, g.girl_type,
        g.created_at, g.is_new, g.badge_type, g.ethnicity, g.languages, g.hashtags, (SELECT COALESCE(ROUND(AVG(rv.rating), 1), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS rating, (SELECT COUNT(*) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS reviews_count, g.status,
        gs.start_time AS shift_from, gs.end_time AS shift_to,
        se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to,
        ${LOC_DISPLAY('l')} AS schedule_location,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
        COALESCE(
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND is_secondary = 1 LIMIT 1),
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND (is_primary = 0 OR is_primary IS NULL) ORDER BY display_order ASC, id ASC LIMIT 1)
        ) AS secondary_photo,
        (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count,
        (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count
      FROM girls g
      INNER JOIN girl_services gsvc ON gsvc.girl_id = g.id
      INNER JOIN services svc ON svc.id = gsvc.service_id AND svc.slug = ?
      LEFT JOIN (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN locations l ON l.id = gs.location_id
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.status IN ('active', 'inactive') AND (g.vip = 0 OR g.vip IS NULL)
        AND gsvc.is_included != 0
      ORDER BY g.name
    `,
    args: [serviceSlug, dayOfWeek, today, today],
  });

  return result.rows
    .map((r): GirlCard | null => {
      const isPaused = String(r.status ?? '') === 'inactive';

      // Raw DB times (may be +24h for cross-midnight)
      let rawFrom: string | null = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
      let rawTo: string | null = r.shift_to ? String(r.shift_to).substring(0, 5) : null;
      let status: GirlStatus = 'off';
      const scheduleLoc = r.schedule_location ? String(r.schedule_location) : null;
      const isEscortToday = scheduleLoc === 'Escort';

      if (r.exception_type === 'unavailable') {
        if (!isPaused) return null;
      }
      if (r.exception_type === 'custom_hours') {
        rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
        rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
      }

      if (rawFrom && rawTo) {
        if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
        else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
        else status = 'off';
      }

      if (status === 'off' && !isPaused && !isEscortToday) return null;

      const isNew = computeIsNew(r.is_new, r.created_at, r.badge_type);
      const category = rawFrom && rawTo ? classifyShift(rawFrom, rawTo) : null;

      return {
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        location: scheduleLoc,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
        secondaryPhoto: r.secondary_photo ? String(r.secondary_photo) : null,
        photoCount: Number(r.photo_count),
        videoCount: Number(r.video_count),
        status: isPaused ? 'off' : status,
        shiftFrom: rawFrom ? displayTime(rawFrom) : null,
        shiftTo: rawTo ? displayTime(rawTo) : null,
        tomorrowFrom: null,
        tomorrowTo: null,
        isVip: false,
        isPaused,
        isNew,
        badgeType: r.badge_type ? String(r.badge_type) : null,
        ethnicity: r.ethnicity ? String(r.ethnicity) : null,
        languages: parseLangs(r.languages),
        rating: r.rating != null ? Number(r.rating) : 0,
        reviewsCount: r.reviews_count != null ? Number(r.reviews_count) : 0,
        hashtags: parseLangs(r.hashtags),
        shiftCategory: category,
        girlType: String(r.girl_type ?? 'apartment'),
        isEscortToday,
      };
    })
    .filter((g): g is GirlCard => g !== null)
    .sort((a, b) => {
      const rank = { working: 0, later: 1, off: 2 } as const;
      const ra = rank[a.status] ?? 2;
      const rb = rank[b.status] ?? 2;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });
}

/** Vše live dívky (homepage / /divky listing / /rozvrh) s dnešním + zítřejším rozvrhem a stavem. */
export async function getGirlsWithToday(): Promise<GirlCard[]> {
  const dayOfWeek = pragueDayOfWeek();
  const today = pragueDateISO();
  const now = formatPragueTime();

  const tomorrowD = new Date(today + 'T12:00:00Z');
  tomorrowD.setUTCDate(tomorrowD.getUTCDate() + 1);
  const tomorrowDow = pragueDayOfWeek(tomorrowD);
  const tomorrowDate = tomorrowD.toISOString().slice(0, 10);

  const result = await db.execute({
    sql: `
      SELECT
        g.id, g.slug, g.name, g.age, g.height, g.weight, g.bust, g.location, g.girl_type,
        g.created_at, g.is_new, g.badge_type, g.ethnicity, g.languages, g.hashtags, (SELECT COALESCE(ROUND(AVG(rv.rating), 1), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS rating, (SELECT COUNT(*) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS reviews_count, g.status,
        gs.start_time AS shift_from, gs.end_time AS shift_to,
        se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to,
        ${LOC_DISPLAY('l')} AS schedule_location,
        gs2.start_time AS tmrw_from, gs2.end_time AS tmrw_to,
        se2.exception_type AS tmrw_ex_type,
        l2.display_name AS tmrw_location,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
        COALESCE(
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND is_secondary = 1 LIMIT 1),
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND (is_primary = 0 OR is_primary IS NULL) ORDER BY display_order ASC, id ASC LIMIT 1)
        ) AS secondary_photo,
        (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count,
        (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count
      FROM girls g
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, is_active, location_id,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules
        WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN locations l ON l.id = gs.location_id
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, is_active, location_id,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules
        WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs2 ON gs2.girl_id = g.id AND gs2.rn = 1
      LEFT JOIN locations l2 ON l2.id = gs2.location_id
      LEFT JOIN schedule_exceptions se2 ON se2.girl_id = g.id AND se2.date = ?
      WHERE g.status IN ('active', 'inactive') AND (g.vip = 0 OR g.vip IS NULL)
      ORDER BY g.name
    `,
    args: [dayOfWeek, today, today, tomorrowDow, tomorrowDate, tomorrowDate],
  });

  return result.rows
    .map((r): GirlCard | null => {
      const isPaused = String(r.status ?? '') === 'inactive';

      // Raw DB times (may be +24h for cross-midnight)
      let rawFrom: string | null = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
      let rawTo: string | null = r.shift_to ? String(r.shift_to).substring(0, 5) : null;
      let status: GirlStatus = 'off';
      const scheduleLocRaw = r.schedule_location ? String(r.schedule_location) : null;

      // Today exceptions
      if (r.exception_type === 'unavailable') {
        rawFrom = null;
        rawTo = null;
      }
      if (r.exception_type === 'custom_hours') {
        rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
        rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
      }

      if (rawFrom && rawTo) {
        if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
        else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
        else status = 'off';
      }

      // Escort badge only while shift is active or upcoming, not after it ends
      const isEscortToday = scheduleLocRaw === 'Escort' && (status === 'working' || status === 'later');

      // Tomorrow shift
      let tmrwFrom: string | null = r.tmrw_from ? String(r.tmrw_from).substring(0, 5) : null;
      let tmrwTo: string | null = r.tmrw_to ? String(r.tmrw_to).substring(0, 5) : null;
      if (r.tmrw_ex_type === 'unavailable') {
        tmrwFrom = null;
        tmrwTo = null;
      }

      // Has a tomorrow shift?
      const hasTomorrow = tmrwFrom !== null && tmrwTo !== null;

      // Skip girls with no active/upcoming shift today, unless paused or has tomorrow shift
      if (status === 'off' && !isPaused && !hasTomorrow) return null;

      const isNew = computeIsNew(r.is_new, r.created_at, r.badge_type);

      // Today's apartment only, same rule as getGirlsForListing — tomorrow's
      // district belongs on /rozvrh, not on a card that means "available now".
      const scheduleLoc = (status === 'working' || status === 'later') && r.schedule_location
        ? String(r.schedule_location)
        : null;
      const category = rawFrom && rawTo ? classifyShift(rawFrom, rawTo) : null;

      return {
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        location: scheduleLoc,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
        secondaryPhoto: r.secondary_photo ? String(r.secondary_photo) : null,
        photoCount: Number(r.photo_count),
        videoCount: Number(r.video_count),
        status: isPaused ? 'off' : status,
        shiftFrom: rawFrom ? displayTime(rawFrom) : null,
        shiftTo: rawTo ? displayTime(rawTo) : null,
        tomorrowFrom: tmrwFrom ? displayTime(tmrwFrom) : null,
        tomorrowTo: tmrwTo ? displayTime(tmrwTo) : null,
        isVip: false,
        isPaused,
        isNew,
        badgeType: r.badge_type ? String(r.badge_type) : null,
        ethnicity: r.ethnicity ? String(r.ethnicity) : null,
        languages: parseLangs(r.languages),
        rating: r.rating != null ? Number(r.rating) : 0,
        reviewsCount: r.reviews_count != null ? Number(r.reviews_count) : 0,
        hashtags: parseLangs(r.hashtags),
        shiftCategory: category,
        girlType: String(r.girl_type ?? 'apartment'),
        isEscortToday,
      };
    })
    .filter((g): g is GirlCard => g !== null)
    .sort((a, b) => {
      // Priority: apartment working > apartment later > escort working > escort later > tomorrow > off
      // Within same rank: earlier shift time first, then A-Z
      const rank = (g: GirlCard) => {
        if (g.status === 'working' && !g.isEscortToday) return 0;
        if (g.status === 'later' && !g.isEscortToday) return 1;
        if (g.status === 'working' && g.isEscortToday) return 2;
        if (g.status === 'later' && g.isEscortToday) return 3;
        if (g.tomorrowFrom) return 4;
        return 5;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      const timeA = a.shiftFrom ?? a.tomorrowFrom ?? 'ZZ';
      const timeB = b.shiftFrom ?? b.tomorrowFrom ?? 'ZZ';
      if (timeA !== timeB) return timeA.localeCompare(timeB);
      return a.name.localeCompare(b.name);
    });
}

/** Profil podle slug (pro /profil/{slug}). Vrací aktivní i pauzované i vip. */
export async function getGirlBySlug(slug: string) {
  const result = await db.execute({
    sql: `SELECT g.*,
            (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count,
            (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count
          FROM girls g WHERE slug = ? AND status IN ('active','inactive') LIMIT 1`,
    args: [slug],
  });
  return result.rows[0] ?? null;
}

/**
 * Whether `slug` used to belong to a girl who was deleted or archived — used to 308
 * an old profile URL to the girls listing instead of 404ing it (Google keeps crawling
 * removed profiles long after they're gone). Wrapped in try/catch so a production DB
 * that hasn't run the `removed_girl_slugs` migration yet still just falls through to 404.
 */
export async function wasGirlSlugRemoved(slug: string): Promise<boolean> {
  try {
    const result = await db.execute({
      sql: `SELECT 1 FROM removed_girl_slugs WHERE slug = ? LIMIT 1`,
      args: [slug],
    });
    return result.rows.length > 0;
  } catch {
    return false;
  }
}

/** Aktivní pricing plans (programy 30/45/60/90/120 min). */
async function getActivePricingPlans_uncached() {
  const result = await db.execute(
    `SELECT id, duration, price, night_price, is_popular, title_cs, title_en, title_de, title_uk
     FROM pricing_plans WHERE is_active = 1
     ORDER BY duration ASC`
  );
  return result.rows;
}

/** Aktivní slevy. */
async function getActiveDiscounts_uncached() {
  const result = await db.execute(
    `SELECT * FROM discounts WHERE is_active = 1 ORDER BY display_order ASC`
  );
  return result.rows;
}

/** FAQ položky. */
async function getFaqItems_uncached() {
  const result = await db.execute(
    `SELECT * FROM faq_items WHERE is_active = 1 ORDER BY display_order ASC`
  );
  return result.rows;
}

/** Recenze pro konkrétní dívku. */
export async function getReviewsForGirl(girlId: number, limit = 10) {
  const result = await db.execute({
    sql: `SELECT id, girl_id, author_name, rating, content, created_at,
            vibe, tags, reply, reply_at, reply_by
          FROM reviews WHERE girl_id = ? AND status = 'approved'
          ORDER BY created_at DESC LIMIT ?`,
    args: [girlId, limit],
  });
  return result.rows;
}

/** Živý průměr a počet schválených recenzí dívky (denormalizované sloupce na girls
 *  přepočítává až cron, takže by čerstvá recenze jinak nebyla vidět v souhrnu). */
export async function getReviewStatsForGirl(
  girlId: number
): Promise<{ count: number; avg: number; buckets: number[]; recommendPct: number | null }> {
  const empty = { count: 0, avg: 0, buckets: [0, 0, 0, 0, 0], recommendPct: null };
  if (!girlId) return empty;

  // Count and average come from columns that have always existed, so this query is the
  // one that must not fail — the profile summary would otherwise fall back to zero and
  // contradict the reviews listed right below it.
  let result;
  try {
    result = await db.execute({
      sql: `SELECT CAST(rating AS INTEGER) AS stars, COUNT(*) AS cnt
            FROM reviews WHERE girl_id = ? AND status = 'approved'
            GROUP BY stars`,
      args: [girlId],
    });
  } catch {
    return empty;
  }

  // buckets[0] = 1 star … buckets[4] = 5 stars
  const buckets = [0, 0, 0, 0, 0];
  let count = 0;
  let sum = 0;
  for (const row of result.rows as unknown as Record<string, unknown>[]) {
    const stars = Math.min(5, Math.max(1, Number(row.stars ?? 0)));
    const n = Number(row.cnt ?? 0);
    buckets[stars - 1] += n;
    count += n;
    sum += stars * n;
  }

  // "recommends" is a newer column; on a database where the migration has not landed yet
  // this query throws, and the rest of the summary must still render.
  let recommendPct: number | null = null;
  if (count >= 3) {
    try {
      // The `recommends` migration backfilled 1 on every historical row, so relying on it
      // alone would count old 1★ reviews as recommendations. Historical rows (no explicit
      // 👍/👎) fall back to "4★ and up = recommends", matching the fallback in
      // ProfilReviews.tsx so both code paths agree.
      const rec = await db.execute({
        sql: `SELECT SUM(CASE WHEN COALESCE(recommends, 1) = 1 AND rating >= 4 THEN 1 ELSE 0 END) AS rec
              FROM reviews WHERE girl_id = ? AND status = 'approved'`,
        args: [girlId],
      });
      const recommended = Number((rec.rows[0] as Record<string, unknown> | undefined)?.rec ?? 0);
      recommendPct = Math.round((recommended / count) * 100);
    } catch {
      recommendPct = null;
    }
  }

  return {
    count,
    avg: count > 0 ? Math.round((sum / count) * 10) / 10 : 0,
    buckets,
    recommendPct,
  };
}

/** Všechny fotky dívky. */
export async function getPhotosForGirl(girlId: number) {
  const result = await db.execute({
    sql: `SELECT * FROM girl_photos WHERE girl_id = ? ORDER BY display_order ASC, id ASC`,
    args: [girlId],
  });
  return result.rows;
}

/** Mapa slug → seznam photo URL (až 5 fotek) pro image sitemap. Pouze aktivní dívky. */
export async function getPhotosBySlug(maxPerGirl = 5): Promise<Record<string, string[]>> {
  try {
    const result = await db.execute(`
      SELECT g.slug, p.url, p.is_primary, p.display_order
      FROM girls g
      INNER JOIN girl_photos p ON p.girl_id = g.id
      WHERE g.status = 'active'
      ORDER BY g.slug, p.is_primary DESC, p.display_order ASC, p.id ASC
    `);
    const map: Record<string, string[]> = {};
    for (const r of result.rows) {
      const slug = String(r.slug ?? '');
      const url = r.url ? String(r.url) : null;
      if (!slug || !url) continue;
      if (!map[slug]) map[slug] = [];
      if (map[slug].length < maxPerGirl) map[slug].push(url);
    }
    return map;
  } catch (err) {
    console.error('[sitemap] getPhotosBySlug failed', err);
    return {};
  }
}

/** Týdenní rozvrh dívky (pro studio editor). */
export async function getSchedulesForGirl(girlId: number) {
  const result = await db.execute({
    sql: `SELECT day_of_week, start_time, end_time, is_active, location_id
          FROM girl_schedules WHERE girl_id = ?
          ORDER BY day_of_week ASC`,
    args: [girlId],
  });
  return result.rows;
}

export interface HomepageStats {
  totalLive: number;
  workingNow: number;
  totalReviews: number;
  avgRating: number;
}

export async function getHomepageStats(): Promise<HomepageStats> {
  const dayOfWeek = (await import('./utils')).pragueDayOfWeek();
  const now = (await import('./utils')).formatPragueTime();
  const today = (await import('./utils')).pragueDateISO();

  const [liveRes, reviewsRes] = await Promise.all([
    db.execute({
      sql: `SELECT
              COUNT(*) AS total_live,
              SUM(CASE
                WHEN gs.start_time IS NOT NULL AND gs.end_time IS NOT NULL
                  AND (
                    CASE
                      WHEN CAST(SUBSTR(gs.end_time,1,2) AS INTEGER) >= 24
                      THEN (
                        CASE
                          WHEN ? < SUBSTR(gs.start_time,1,5)
                          THEN PRINTF('%02d', CAST(SUBSTR(?,1,2) AS INTEGER) + 24) || SUBSTR(?,3)
                          ELSE ?
                        END
                      ) >= SUBSTR(gs.start_time,1,5)
                      AND (
                        CASE
                          WHEN ? < SUBSTR(gs.start_time,1,5)
                          THEN PRINTF('%02d', CAST(SUBSTR(?,1,2) AS INTEGER) + 24) || SUBSTR(?,3)
                          ELSE ?
                        END
                      ) <= SUBSTR(gs.end_time,1,5)
                      ELSE ? >= SUBSTR(gs.start_time,1,5)
                       AND ? <= SUBSTR(gs.end_time,1,5)
                    END
                  )
                THEN 1 ELSE 0
              END) AS working_now
            FROM girls g
            LEFT JOIN (
              SELECT *, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
              FROM girl_schedules WHERE day_of_week = ? AND is_active = 1
                AND (effective_from IS NULL OR effective_from <= ?)
            ) gs ON gs.girl_id = g.id AND gs.rn = 1
            WHERE g.status = 'active'`,
      args: [now, now, now, now, now, now, now, now, now, now, dayOfWeek, today],
    }),
    db.execute(
      `SELECT COUNT(*) AS total, AVG(rating) AS avg_rating
       FROM reviews WHERE status = 'approved'`
    ),
  ]);

  const liveRow = liveRes.rows[0];
  const revRow = reviewsRes.rows[0];

  return {
    totalLive: Number(liveRow?.total_live ?? 0),
    workingNow: Number(liveRow?.working_now ?? 0),
    totalReviews: Number(revRow?.total ?? 0),
    avgRating: revRow?.avg_rating != null ? Math.round(Number(revRow.avg_rating) * 10) / 10 : 0,
  };
}

export interface ActivityItem {
  kind: 'photo' | 'review' | 'video' | 'profile_update' | 'apartment_review';
  girlSlug: string;
  girlName: string;
  girlPhoto: string | null;
  when: string;
  photoCount?: number;
  videoCount?: number;
  rating?: number;
  locationSlug?: string;
  locationName?: string;
}

export async function getRecentActivity(limit = 5): Promise<ActivityItem[]> {
  const [photoRes, reviewRes, videoRes, profileRes, aptReviewRes] = await Promise.all([
    db.execute({
      sql: `SELECT
              g.slug, g.name,
              (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo,
              DATE(p.created_at) AS day,
              COUNT(*) AS cnt,
              MAX(p.created_at) AS last_at
            FROM girl_photos p
            JOIN girls g ON g.id = p.girl_id
            WHERE g.status = 'active'
            GROUP BY g.id, DATE(p.created_at)
            ORDER BY last_at DESC
            LIMIT ?`,
      args: [limit],
    }),
    db.execute({
      sql: `SELECT
              g.slug, g.name,
              (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo,
              r.rating, r.created_at
            FROM reviews r
            JOIN girls g ON g.id = r.girl_id
            WHERE r.status = 'approved'
            ORDER BY r.created_at DESC
            LIMIT ?`,
      args: [limit],
    }),
    db.execute({
      sql: `SELECT
              g.slug, g.name,
              (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo,
              DATE(v.created_at) AS day,
              COUNT(*) AS cnt,
              MAX(v.created_at) AS last_at
            FROM girl_videos v
            JOIN girls g ON g.id = v.girl_id
            WHERE g.status = 'active'
            GROUP BY g.id, DATE(v.created_at)
            ORDER BY last_at DESC
            LIMIT ?`,
      args: [limit],
    }),
    db.execute({
      sql: `SELECT
              g.slug, g.name,
              (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo,
              g.updated_at
            FROM girls g
            WHERE g.status = 'active'
              AND g.updated_at > g.created_at
              AND g.updated_at > datetime('now', '-30 days')
              AND NOT EXISTS (
                SELECT 1 FROM girl_photos p
                WHERE p.girl_id = g.id AND DATE(p.created_at) = DATE(g.updated_at)
              )
              AND NOT EXISTS (
                SELECT 1 FROM girl_videos v
                WHERE v.girl_id = g.id AND DATE(v.created_at) = DATE(g.updated_at)
              )
            ORDER BY g.updated_at DESC
            LIMIT ?`,
      args: [limit],
    }),
    db.execute({
      sql: `SELECT
              ar.author_name, ar.rating, ar.created_at,
              l.name AS loc_slug, l.display_name AS loc_name
            FROM apartment_reviews ar
            JOIN locations l ON l.id = ar.location_id
            WHERE ar.status = 'approved'
            ORDER BY ar.created_at DESC
            LIMIT ?`,
      args: [limit],
    }),
  ]);

  const photos: ActivityItem[] = photoRes.rows.map((r) => ({
    kind: 'photo' as const,
    girlSlug: String(r.slug),
    girlName: String(r.name),
    girlPhoto: r.photo ? String(r.photo) : null,
    when: String(r.last_at),
    photoCount: Number(r.cnt),
  }));

  const reviews: ActivityItem[] = reviewRes.rows.map((r) => ({
    kind: 'review' as const,
    girlSlug: String(r.slug),
    girlName: String(r.name),
    girlPhoto: r.photo ? String(r.photo) : null,
    when: String(r.created_at),
    rating: r.rating != null ? Number(r.rating) : undefined,
  }));

  const videos: ActivityItem[] = videoRes.rows.map((r) => ({
    kind: 'video' as const,
    girlSlug: String(r.slug),
    girlName: String(r.name),
    girlPhoto: r.photo ? String(r.photo) : null,
    when: String(r.last_at),
    videoCount: Number(r.cnt),
  }));

  const profileUpdates: ActivityItem[] = profileRes.rows.map((r) => ({
    kind: 'profile_update' as const,
    girlSlug: String(r.slug),
    girlName: String(r.name),
    girlPhoto: r.photo ? String(r.photo) : null,
    when: String(r.updated_at),
  }));

  const aptReviews: ActivityItem[] = aptReviewRes.rows.map((r) => ({
    kind: 'apartment_review' as const,
    girlSlug: '',
    girlName: String(r.author_name),
    girlPhoto: null,
    when: String(r.created_at),
    rating: r.rating != null ? Number(r.rating) : undefined,
    locationSlug: String(r.loc_slug),
    locationName: String(r.loc_name),
  }));

  return [...photos, ...reviews, ...videos, ...profileUpdates, ...aptReviews]
    .sort((a, b) => new Date(b.when).getTime() - new Date(a.when).getTime())
    .slice(0, limit);
}

export interface ReviewWithGirl {
  id: number;
  rating: number;
  text: string;
  clientNickname: string | null;
  girlSlug: string;
  girlName: string;
  girlPhoto: string | null;
  createdAt: string;
  vibe: string | null;
  tags: string[];
  reply: string | null;
  replyAt: string | null;
}

export async function getRecentApprovedReviews(limit = 4): Promise<ReviewWithGirl[]> {
  const result = await db.execute({
    sql: `SELECT
            r.id, r.rating, r.content AS text, r.author_name AS client_nickname,
            g.slug, g.name,
            (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo,
            r.created_at, r.vibe, r.tags, r.reply, r.reply_at
          FROM reviews r
          JOIN girls g ON g.id = r.girl_id
          WHERE r.status = 'approved'
          ORDER BY r.created_at DESC
          LIMIT ?`,
    args: [limit],
  });

  return result.rows.map((r) => {
    let tags: string[] = [];
    try { tags = r.tags ? JSON.parse(String(r.tags)) : []; } catch { /* */ }
    return {
      id: Number(r.id),
      rating: Number(r.rating),
      text: String(r.text),
      clientNickname: r.client_nickname ? String(r.client_nickname) : null,
      girlSlug: String(r.slug),
      girlName: String(r.name),
      girlPhoto: r.photo ? String(r.photo) : null,
      createdAt: String(r.created_at),
      vibe: r.vibe ? String(r.vibe) : null,
      tags,
      reply: r.reply ? String(r.reply) : null,
      replyAt: r.reply_at ? String(r.reply_at) : null,
    };
  });
}

/** Review page stats + girls with review counts. */
export async function getReviewPageData() {
  const [statsRes, girlsRes] = await Promise.all([
    db.execute(`SELECT COUNT(*) as cnt, ROUND(AVG(rating),1) as avg FROM reviews WHERE status = 'approved'`),
    db.execute(`SELECT g.name, g.slug,
                  (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS photo,
                  COUNT(r.id) as cnt
                FROM reviews r JOIN girls g ON g.id = r.girl_id
                WHERE r.status = 'approved'
                GROUP BY g.id ORDER BY cnt DESC`),
  ]);
  return {
    totalReviews: Number(statsRes.rows[0]?.cnt ?? 0),
    avgRating: Number(statsRes.rows[0]?.avg ?? 0),
    girlsWithReviews: girlsRes.rows.map((r) => ({
      name: String(r.name),
      slug: String(r.slug),
      photo: r.photo ? String(r.photo) : null,
      reviewCount: Number(r.cnt),
    })),
  };
}

export interface Location {
  id: number;
  name: string;
  displayName: string;
  district: string | null;
  city?: string | null;
  isPrimary: boolean;
  openingDate: string | null;
  status: string; // 'active' | 'reconstruction' | 'closed'
}

export interface FooterStats {
  companionsCount: number;
  locationsCount: number;
}

export async function getFooterStats(): Promise<FooterStats> {
  try {
    const [g, l] = await Promise.all([
      db.execute(`SELECT COUNT(*) AS c FROM girls WHERE status IN ('active','inactive')`),
      db.execute(`SELECT COUNT(*) AS c FROM locations WHERE is_active = 1`),
    ]);
    return {
      companionsCount: Number(g.rows[0]?.c ?? 0),
      locationsCount: Number(l.rows[0]?.c ?? 0),
    };
  } catch {
    return { companionsCount: 0, locationsCount: 0 };
  }
}

export async function getLocationBySlug(slug: string, locale = 'cs') {
  const result = await db.execute({
    sql: `SELECT * FROM locations WHERE name = ? AND is_active = 1 LIMIT 1`,
    args: [slug],
  });
  if (!result.rows[0]) return null;
  const r = result.rows[0] as Record<string, unknown>;
  const suffix = locale === 'cs' ? '' : `_${locale}`;
  const localized = (base: string): string | null => {
    const v = r[`${base}${suffix}`] ?? r[base];
    return v ? String(v) : null;
  };
  return {
    id: Number(r.id),
    slug: String(r.name),
    displayName: String(r.display_name ?? r.name),
    district: r.district ? String(r.district) : null,
    city: String(r.city ?? 'Praha'),
    address: r.address ? String(r.address) : null,
    postalCode: r.postal_code ? String(r.postal_code) : null,
    phone: r.phone ? String(r.phone) : null,
    email: r.email ? String(r.email) : null,
    description: localized('description'),
    transportText: localized('transport_text'),
    paymentText: localized('payment_text'),
    parkingText: localized('parking_text'),
    featuresText: localized('features_text'),
    hoursText: localized('hours_text') ?? 'Denně 10:00 — 22:30',
    isPrimary: Number(r.is_primary) === 1,
    openingDate: r.opening_date ? String(r.opening_date) : null,
    status: r.status ? String(r.status) : 'active',
  };
}

/** Girls with remaining shifts this week at a location, with today's live status. */
export async function getGirlsAtLocation(locationId: number) {
  const today = pragueDateISO();
  const now = formatPragueTime();
  const dayOfWeek = pragueDayOfWeek();

  const result = await db.execute({
    sql: `
      SELECT DISTINCT g.id, g.slug, g.name, g.age,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
        today_gs.start_time AS shift_from, today_gs.end_time AS shift_to,
        se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to
      FROM girls g
      JOIN girl_schedules gs ON gs.girl_id = g.id AND gs.location_id = ? AND gs.is_active = 1
        AND gs.day_of_week >= ?
        AND (gs.effective_from IS NULL OR gs.effective_from <= ?)
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, location_id,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules
        WHERE day_of_week = ? AND is_active = 1 AND location_id = ?
          AND (effective_from IS NULL OR effective_from <= ?)
      ) today_gs ON today_gs.girl_id = g.id AND today_gs.rn = 1
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.status IN ('active', 'inactive')
      ORDER BY g.name
    `,
    args: [locationId, dayOfWeek, today, dayOfWeek, locationId, today, today],
  });
  return result.rows.map((r) => {
    let rawFrom = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
    let rawTo = r.shift_to ? String(r.shift_to).substring(0, 5) : null;
    if (r.exception_type === 'unavailable') { rawFrom = null; rawTo = null; }
    if (r.exception_type === 'custom_hours') {
      rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
      rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
    }
    let status: 'working' | 'later' | 'off' = 'off';
    if (rawFrom && rawTo) {
      if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
      else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
    }
    return {
      id: Number(r.id),
      slug: String(r.slug),
      name: String(r.name),
      age: Number(r.age),
      primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
      status,
    };
  });
}

async function getActiveLocations_uncached(): Promise<Location[]> {
  const result = await db.execute(
    `SELECT * FROM locations WHERE is_active = 1 ORDER BY is_primary DESC, id ASC`
  );
  return result.rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    displayName: String(r.display_name ?? r.name),
    district: r.district ? String(r.district) : null,
    city: (r as Record<string, unknown>).city ? String((r as Record<string, unknown>).city) : null,
    isPrimary: Number((r as Record<string, unknown>).is_primary ?? 0) === 1,
    openingDate: (r as Record<string, unknown>).opening_date ? String((r as Record<string, unknown>).opening_date) : null,
    status: (r as Record<string, unknown>).status ? String((r as Record<string, unknown>).status) : 'active',
  }));
}

/** Dívky pracující v daný den (pro /rozvrh). */
export async function getGirlsForDay(
  date: string,
  locationFilter?: string
): Promise<GirlCard[]> {
  const dayOfWeek = (() => {
    const d = new Date(date + 'T12:00:00Z');
    const jsDay = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Prague' })).getDay();
    return jsDay === 0 ? 6 : jsDay - 1;
  })();
  const prevDayOfWeek = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const prevDate = (() => {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  })();
  const today = pragueDateISO();
  const isToday = date === today;
  const tomorrowDate = (() => {
    const d = new Date(today + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  })();
  const isTomorrow = date === tomorrowDate;
  const now = isToday ? formatPragueTime() : null;

  const result = await db.execute({
    sql: `
      SELECT
        g.id, g.slug, g.name, g.age, g.height, g.weight, g.bust, g.location, g.girl_type,
        g.created_at, g.is_new, g.badge_type, g.ethnicity, g.languages, (SELECT COALESCE(ROUND(AVG(rv.rating), 1), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS rating, (SELECT COUNT(*) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS reviews_count,
        gs.start_time AS shift_from, gs.end_time AS shift_to, gs.is_active AS gs_active,
        se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to,
        ${LOC_DISPLAY('l')} AS schedule_location, l.district AS schedule_district,
        gs_prev.start_time AS prev_shift_from, gs_prev.end_time AS prev_shift_to,
        ${LOC_DISPLAY('l_prev')} AS prev_schedule_location,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
        COALESCE(
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND is_secondary = 1 LIMIT 1),
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND (is_primary = 0 OR is_primary IS NULL) ORDER BY display_order ASC, id ASC LIMIT 1)
        ) AS secondary_photo,
        (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count,
        (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count
      FROM girls g
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, is_active, location_id,
               ROW_NUMBER() OVER (
                 PARTITION BY girl_id
                 ORDER BY effective_from DESC NULLS LAST
               ) AS rn
        FROM girl_schedules
        WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN locations l ON l.id = gs.location_id
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, location_id,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules
        WHERE day_of_week = ? AND is_active = 1
          AND CAST(SUBSTR(end_time,1,2) AS INTEGER) >= 24
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs_prev ON gs_prev.girl_id = g.id AND gs_prev.rn = 1
      LEFT JOIN locations l_prev ON l_prev.id = gs_prev.location_id
      WHERE g.status = 'active' AND (g.vip = 0 OR g.vip IS NULL)
      ORDER BY g.name
    `,
    args: [dayOfWeek, date, date, prevDayOfWeek, prevDate],
  });

  return result.rows
    .map((r): GirlCard | null => {
      if (r.exception_type === 'unavailable') return null;

      // Raw DB times (may be +24h for cross-midnight)
      let rawFrom: string | null = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
      let rawTo: string | null = r.shift_to ? String(r.shift_to).substring(0, 5) : null;

      if (r.exception_type === 'custom_hours') {
        rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
        rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
      }

      // Check previous day's cross-midnight shift (morning portion on this day)
      const prevFrom = r.prev_shift_from ? String(r.prev_shift_from).substring(0, 5) : null;
      const prevTo = r.prev_shift_to ? String(r.prev_shift_to).substring(0, 5) : null;
      let usePrevDay = false;

      if (!rawFrom || !rawTo) {
        // No same-day shift — check if prev day's cross-midnight extends into this day
        if (prevFrom && prevTo && parseInt(prevTo.split(':')[0]) >= 24) {
          // Use the morning portion: 00:00 to displayTime(prevTo)
          const morningEnd = displayTime(prevTo);
          if (!isToday || !now || now <= morningEnd) {
            usePrevDay = true;
          } else {
            return null; // morning portion already ended
          }
        } else {
          return null;
        }
      }

      const scheduleLoc = usePrevDay
        ? (r.prev_schedule_location ? String(r.prev_schedule_location) : null)
        : (r.schedule_location ? String(r.schedule_location) : null);
      const loc = scheduleLoc;
      const isEscortToday = loc === 'Escort';
      const gt = String(r.girl_type ?? 'apartment');
      if (locationFilter && locationFilter !== 'all') {
        if (locationFilter === 'escort') {
          // Show escort_only girls + girls with escort location today
          if (gt !== 'escort_only' && !isEscortToday) return null;
        } else {
          // Apartment filter — skip escort girls
          if (gt === 'escort_only' || isEscortToday) return null;
          if (!loc) return null;
          const locSlug = loc.toLowerCase().replace(/\s/g, '-').replace(/\./g, '');
          if (!locSlug.includes(locationFilter.toLowerCase())) return null;
        }
      }

      const isNew = computeIsNew(r.is_new, r.created_at, r.badge_type);

      let status: GirlStatus = 'working';
      let cardFrom: string | null;
      let cardTo: string | null;
      let category: ShiftCategory;
      let tmrwFrom: string | null = null;
      let tmrwTo: string | null = null;

      if (usePrevDay) {
        // Morning portion of prev day's cross-midnight shift
        const morningEnd = displayTime(prevTo!);
        cardFrom = '00:00';
        cardTo = morningEnd;
        category = classifyShift(prevFrom!, prevTo!);

        if (isToday && now) {
          if (now <= morningEnd) status = 'working';
          else return null; // morning portion ended
        } else {
          status = 'off';
        }
      } else {
        cardFrom = displayTime(rawFrom!);
        cardTo = displayTime(rawTo!);
        category = classifyShift(rawFrom!, rawTo!);

        if (isToday) {
          if (now && rawFrom && rawTo) {
            if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
            else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
            else if (isShiftEnded(now, rawFrom, rawTo)) return null;
            else return null;
          }
        } else {
          // Future day (tomorrow or later) — show shift times normally
          status = 'off';
        }
      }

      return {
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        location: loc,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
        secondaryPhoto: r.secondary_photo ? String(r.secondary_photo) : null,
        photoCount: Number(r.photo_count),
        videoCount: Number(r.video_count),
        status,
        shiftFrom: cardFrom,
        shiftTo: cardTo,
        tomorrowFrom: tmrwFrom,
        tomorrowTo: tmrwTo,
        isVip: false,
        isPaused: false,
        isNew,
        badgeType: r.badge_type ? String(r.badge_type) : null,
        ethnicity: r.ethnicity ? String(r.ethnicity) : null,
        languages: parseLangs(r.languages),
        rating: r.rating != null ? Number(r.rating) : 0,
        reviewsCount: r.reviews_count != null ? Number(r.reviews_count) : 0,
        hashtags: parseLangs(r.hashtags),
        shiftCategory: category,
        girlType: gt,
        isEscortToday,
      };
    })
    .filter((g): g is GirlCard => g !== null)
    .sort((a, b) => {
      const rank = { working: 0, later: 1, off: 2 } as const;
      const ra = rank[a.status] ?? 2;
      const rb = rank[b.status] ?? 2;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });
}

/* =========================================================
 *  Admin queries
 * ========================================================= */

export interface AdminDashboardStats {
  activeGirls: number;
  totalGirls: number;
  pendingPhotos: number;
  pendingReviews: number;
  pendingApplications: number;
  totalReviews: number;
  totalPhotos: number;
  newGirls: number;
}

export async function getAdminDashboardStats(): Promise<AdminDashboardStats> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [girlsRes, photosRes, reviewsRes, appsRes] = await Promise.all([
    db.execute({
      sql: `
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_girls
        FROM girls
      `,
      args: [thirtyDaysAgo],
    }),
    db.execute(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN is_primary = 0 THEN 1 ELSE 0 END) AS pending FROM girl_photos`
    ),
    db.execute(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending FROM reviews`
    ),
    db.execute(`SELECT COUNT(*) AS cnt FROM girl_applications`),
  ]);

  const gr = girlsRes.rows[0];
  const pr = photosRes.rows[0];
  const rr = reviewsRes.rows[0];
  const ar = appsRes.rows[0];

  return {
    activeGirls: Number(gr?.active ?? 0),
    totalGirls: Number(gr?.total ?? 0),
    newGirls: Number(gr?.new_girls ?? 0),
    pendingPhotos: Number(pr?.pending ?? 0),
    totalPhotos: Number(pr?.total ?? 0),
    pendingReviews: Number(rr?.pending ?? 0),
    totalReviews: Number(rr?.total ?? 0),
    pendingApplications: Number(ar?.cnt ?? 0),
  };
}

export interface AdminGirlRow {
  id: number;
  slug: string;
  name: string;
  age: number;
  status: string;
  primaryPhoto: string | null;
  photoCount: number;
  createdAt: string;
  updatedAt: string | null;
  isNew: boolean;
  isTop: boolean;
  isFeatured: boolean;
}

export async function getAllGirlsForAdmin(q?: string, status?: string): Promise<AdminGirlRow[]> {
  let sql = `
    SELECT
      g.id, g.slug, g.name, g.age, g.status, g.created_at, g.updated_at,
      g.is_new, g.is_top, g.is_featured,
      (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
      (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count
    FROM girls g
    WHERE 1=1
  `;
  const args: (string | number)[] = [];

  if (q) {
    sql += ` AND g.name LIKE ?`;
    args.push(`%${q}%`);
  }
  if (status && status !== 'all') {
    sql += ` AND g.status = ?`;
    args.push(status);
  }

  sql += ` ORDER BY g.updated_at DESC, g.name ASC`;

  const result = await db.execute({ sql, args });
  return result.rows.map((r) => ({
    id: Number(r.id),
    slug: String(r.slug),
    name: String(r.name),
    age: Number(r.age),
    status: String(r.status),
    primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
    photoCount: Number(r.photo_count),
    createdAt: String(r.created_at),
    updatedAt: r.updated_at ? String(r.updated_at) : null,
    isNew: Boolean(Number(r.is_new)),
    isTop: Boolean(Number(r.is_top)),
    isFeatured: Boolean(Number(r.is_featured)),
  }));
}

export async function getGirlById(id: number) {
  const result = await db.execute({
    sql: `SELECT * FROM girls WHERE id = ? LIMIT 1`,
    args: [id],
  });
  return result.rows[0] ?? null;
}

export interface GirlUpdateData {
  name: string;
  slug: string;
  age: number;
  height: number | null;
  weight: number | null;
  bust: string | null;
  bust_natural: number;
  eyes: string | null;
  hair: string | null;
  tattoo_percentage: number;
  tattoo_description: string | null;
  piercing: number;
  piercing_description: string | null;
  bio: string | null;
  status: string;
  online: number;
  badge_type: string | null;
  ethnicity: string | null;
  location: string | null;
  nationality: string | null;
  telegram: string | null;
  email: string | null;
  phone: string | null;
  languages: string | null;
  is_new: number;
  is_top: number;
  is_featured: number;
  verified: number;
  hashtags: string | null;
  vip: number;
  description_cs?: string | null;
  description_en?: string | null;
  description_de?: string | null;
  description_uk?: string | null;
  subtitle_cs?: string | null;
  subtitle_en?: string | null;
  subtitle_de?: string | null;
  subtitle_uk?: string | null;
  meta_title_cs?: string | null;
  meta_title_en?: string | null;
  meta_title_de?: string | null;
  meta_title_uk?: string | null;
  meta_description_cs?: string | null;
  meta_description_en?: string | null;
  meta_description_de?: string | null;
  meta_description_uk?: string | null;
  og_title_cs?: string | null;
  og_title_en?: string | null;
  og_title_de?: string | null;
  og_title_uk?: string | null;
  og_description_cs?: string | null;
  og_description_en?: string | null;
  og_description_de?: string | null;
  og_description_uk?: string | null;
  calendar_embed_url?: string | null;
  style_wardrobe?: string | null;
  girl_type?: string | null;
}

export async function updateGirlById(id: number, data: GirlUpdateData): Promise<void> {
  await db.execute({
    sql: `UPDATE girls SET
      name=?, slug=?, age=?, height=?, weight=?, bust=?, bust_natural=?,
      eyes=?, hair=?, tattoo_percentage=?, tattoo_description=?, piercing=?, piercing_description=?,
      bio=?, status=?, online=?, badge_type=?, ethnicity=?, location=?, nationality=?,
      telegram=?, email=?, phone=?, languages=?,
      is_new=?, is_top=?, is_featured=?, verified=?, hashtags=?, vip=?,
      description_cs=?, description_en=?, description_de=?, description_uk=?,
      subtitle_cs=?, subtitle_en=?, subtitle_de=?, subtitle_uk=?,
      meta_title_cs=?, meta_title_en=?, meta_title_de=?, meta_title_uk=?,
      meta_description_cs=?, meta_description_en=?, meta_description_de=?, meta_description_uk=?,
      og_title_cs=?, og_title_en=?, og_title_de=?, og_title_uk=?,
      og_description_cs=?, og_description_en=?, og_description_de=?, og_description_uk=?,
      calendar_embed_url=?,
      style_wardrobe=?,
      girl_type=?,
      updated_at=CURRENT_TIMESTAMP
    WHERE id=?`,
    args: [
      data.name, data.slug, data.age, data.height, data.weight, data.bust, data.bust_natural,
      data.eyes, data.hair, data.tattoo_percentage, data.tattoo_description, data.piercing, data.piercing_description,
      data.bio, data.status, data.online, data.badge_type, data.ethnicity ?? null, data.location, data.nationality,
      data.telegram, data.email, data.phone, data.languages,
      data.is_new, data.is_top, data.is_featured, data.verified, data.hashtags, data.vip,
      data.description_cs ?? null, data.description_en ?? null, data.description_de ?? null, data.description_uk ?? null,
      data.subtitle_cs ?? null, data.subtitle_en ?? null, data.subtitle_de ?? null, data.subtitle_uk ?? null,
      data.meta_title_cs ?? null, data.meta_title_en ?? null, data.meta_title_de ?? null, data.meta_title_uk ?? null,
      data.meta_description_cs ?? null, data.meta_description_en ?? null, data.meta_description_de ?? null, data.meta_description_uk ?? null,
      data.og_title_cs ?? null, data.og_title_en ?? null, data.og_title_de ?? null, data.og_title_uk ?? null,
      data.og_description_cs ?? null, data.og_description_en ?? null, data.og_description_de ?? null, data.og_description_uk ?? null,
      data.calendar_embed_url ?? null,
      data.style_wardrobe ?? null,
      data.girl_type ?? 'apartment',
      id,
    ],
  });
}

export async function createGirl(data: {
  name: string;
  slug: string;
  age: number;
  email: string | null;
  phone: string | null;
}): Promise<number> {
  const result = await db.execute({
    sql: `INSERT INTO girls (name, slug, age, email, phone, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    args: [data.name, data.slug, data.age, data.email, data.phone],
  });
  return Number(result.lastInsertRowid);
}

export async function deleteGirlById(id: number): Promise<void> {
  // Track the slug before the row disappears, so its old profile URL 308s instead of
  // 404ing. Best-effort — never block the delete itself if this fails.
  try {
    await db.execute({
      sql: `INSERT OR REPLACE INTO removed_girl_slugs (slug, reason)
            SELECT slug, 'deleted' FROM girls WHERE id = ?`,
      args: [id],
    });
  } catch (err) {
    console.error('[queries] deleteGirlById slug tracking failed:', { id, error: String(err) });
  }
  await db.execute({ sql: `DELETE FROM girls WHERE id=?`, args: [id] });
}

export async function getGirlProfileCompletion(girlId: number): Promise<number> {
  const result = await db.execute({
    sql: `SELECT name, age, bio, height, weight, bust, eyes, hair, nationality, location FROM girls WHERE id = ? LIMIT 1`,
    args: [girlId],
  });
  if (result.rows.length === 0) return 0;
  const row = result.rows[0] as Record<string, unknown>;
  const fields = ['name', 'age', 'bio', 'height', 'weight', 'bust', 'eyes', 'hair', 'nationality', 'location'];
  const filled = fields.filter((f) => row[f] != null && String(row[f]).trim() !== '').length;
  return Math.round((filled / fields.length) * 100);
}

export interface PendingPhoto {
  id: number;
  girlId: number;
  girlName: string;
  girlSlug: string;
  url: string;
  thumbnailUrl: string | null;
  createdAt: string;
}

export async function getPendingPhotos(): Promise<PendingPhoto[]> {
  const result = await db.execute(`
    SELECT p.id, p.girl_id, p.url, p.thumbnail_url, p.created_at,
           g.name AS girl_name, g.slug AS girl_slug
    FROM girl_photos p
    JOIN girls g ON g.id = p.girl_id
    WHERE p.is_primary = 0
    ORDER BY p.created_at DESC
  `);
  return result.rows.map((r) => ({
    id: Number(r.id),
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name),
    girlSlug: String(r.girl_slug),
    url: String(r.url),
    thumbnailUrl: r.thumbnail_url ? String(r.thumbnail_url) : null,
    createdAt: String(r.created_at),
  }));
}

export interface StudioReview {
  id: number;
  authorName: string;
  rating: number;
  content: string;
  createdAt: string;
  vibe: string | null;
  reply: string | null;
  replyAt: string | null;
}

export async function getReviewsForStudio(girlId: number): Promise<StudioReview[]> {
  const result = await db.execute({
    sql: `SELECT id, author_name, rating, content, created_at, vibe, reply, reply_at
          FROM reviews WHERE girl_id = ? AND status = 'approved'
          ORDER BY created_at DESC`,
    args: [girlId],
  });
  return result.rows.map((r) => ({
    id: Number(r.id),
    authorName: String(r.author_name ?? ''),
    rating: Number(r.rating ?? 5),
    content: String(r.content ?? ''),
    createdAt: String(r.created_at),
    vibe: r.vibe ? String(r.vibe) : null,
    reply: r.reply ? String(r.reply) : null,
    replyAt: r.reply_at ? String(r.reply_at) : null,
  }));
}

export async function saveReviewReply(reviewId: number, girlId: number, replyText: string): Promise<boolean> {
  try {
    await db.execute({
      sql: `UPDATE reviews SET reply = ?, reply_at = CURRENT_TIMESTAMP, reply_by = 'girl'
            WHERE id = ? AND girl_id = ?`,
      args: [replyText, reviewId, girlId],
    });
    return true;
  } catch (err) {
    console.error('[studio] saveReviewReply failed', err);
    return false;
  }
}

export interface PendingReview {
  id: number;
  girlId: number;
  girlName: string;
  girlSlug: string;
  girlPhoto: string | null;
  authorName: string;
  rating: number | null;
  content: string;
  status: string;
  createdAt: string;
}

export async function getPendingReviews(): Promise<PendingReview[]> {
  const result = await db.execute(`
    SELECT r.id, r.girl_id, r.author_name, r.rating, r.content, r.status, r.created_at,
           g.name AS girl_name, g.slug AS girl_slug,
           (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS girl_photo
    FROM reviews r
    JOIN girls g ON g.id = r.girl_id
    WHERE r.status IS NULL OR r.status = 'pending'
    ORDER BY r.created_at DESC
  `);
  return result.rows.map((r) => ({
    id: Number(r.id),
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name),
    girlSlug: String(r.girl_slug),
    girlPhoto: r.girl_photo ? String(r.girl_photo) : null,
    authorName: String(r.author_name),
    rating: r.rating != null ? Number(r.rating) : null,
    content: String(r.content),
    status: String(r.status ?? 'pending'),
    createdAt: String(r.created_at),
  }));
}

/* =========================================================
 *  Listing /divky
 * ========================================================= */

export interface GirlListingFilters {
  status?: string;
  q?: string;
  sort?: string;
  service?: string;
  type?: string;
  page?: number;
  pageSize?: number;
}

// ─── STORIES ─────────────────────────────────────────────────────────────────

export interface AdminStoryRow {
  id: number;
  girlId: number;
  girlName: string | null;
  mediaUrl: string;
  mediaType: string;
  bgType: string | null;
  caption: string | null;
  category: string | null;
  status: string;
  viewsCount: number;
  expiresAt: string | null;
  createdAt: string;
}

export async function getStoriesForAdmin(statusFilter?: string): Promise<AdminStoryRow[]> {
  let sql = `
    SELECT
      s.id, s.girl_id, s.media_url, s.media_type,
      s.is_active, s.views_count, s.expires_at, s.created_at,
      g.name AS girl_name
    FROM stories s
    LEFT JOIN girls g ON g.id = s.girl_id AND s.girl_id != 0
    WHERE 1=1
  `;
  const args: string[] = [];

  if (statusFilter && statusFilter !== 'all') {
    if (statusFilter === 'live') {
      sql += ` AND s.is_active = 1 AND (s.expires_at IS NULL OR s.expires_at > CURRENT_TIMESTAMP)`;
    } else if (statusFilter === 'expired') {
      sql += ` AND (s.is_active = 0 OR (s.expires_at IS NOT NULL AND s.expires_at <= CURRENT_TIMESTAMP))`;
    }
  }

  sql += ` ORDER BY s.created_at DESC LIMIT 100`;

  const result = await db.execute({ sql, args });
  return result.rows.map((r) => ({
    id: Number(r.id),
    girlId: Number(r.girl_id),
    girlName: r.girl_name ? String(r.girl_name) : null,
    mediaUrl: String(r.media_url),
    mediaType: String(r.media_type),
    bgType: null,
    caption: null,
    category: null,
    status: Number(r.is_active) === 1
      ? (r.expires_at && String(r.expires_at) <= new Date().toISOString() ? 'expired' : 'live')
      : 'expired',
    viewsCount: Number(r.views_count ?? 0),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    createdAt: String(r.created_at),
  }));
}

export interface PublicStory {
  id: number;
  girlId: number;
  girlName: string;
  girlSlug: string;
  girlPhoto: string | null;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string | null;
  createdAt: string;
}

/**
 * Returns active (live, not expired) stories grouped by girl — one preview per girl,
 * showing the most recent live story. Used on the homepage stories row.
 */
export async function getPublicStories(): Promise<PublicStory[]> {
  const res = await db.execute(`
    SELECT
      s.id, s.girl_id, s.media_url, s.media_type, s.created_at,
      COALESCE(g.name, 'LovelyGirls') AS girl_name,
      COALESCE(g.slug, '') AS girl_slug,
      (SELECT url FROM girl_photos WHERE girl_id=g.id ORDER BY is_primary DESC, id ASC LIMIT 1) AS girl_photo
    FROM stories s
    LEFT JOIN girls g ON g.id = s.girl_id AND g.status = 'active'
    WHERE s.is_active = 1
      AND (s.expires_at IS NULL OR s.expires_at > CURRENT_TIMESTAMP)
      AND (s.girl_id = 0 OR g.id IS NOT NULL)
    ORDER BY s.created_at DESC
    LIMIT 20
  `);
  return res.rows.map((r) => ({
    id: Number(r.id),
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name ?? 'LovelyGirls'),
    girlSlug: String(r.girl_slug ?? ''),
    girlPhoto: r.girl_photo ? String(r.girl_photo) : null,
    mediaUrl: String(r.media_url),
    mediaType: (String(r.media_type) === 'video' ? 'video' : 'image') as 'image' | 'video',
    caption: null,
    createdAt: String(r.created_at),
  }));
}

/**
 * Returns ALL active (live, not expired) stories, ordered by created_at DESC.
 * Includes girl info (name, slug, photo). Used by the fullscreen story viewer
 * to navigate between stories.
 */
export async function getAllPublicStories(): Promise<PublicStory[]> {
  const res = await db.execute(`
    SELECT
      s.id, s.girl_id, s.media_url, s.media_type, s.created_at,
      COALESCE(g.name, 'LovelyGirls') AS girl_name,
      COALESCE(g.slug, '') AS girl_slug,
      (SELECT url FROM girl_photos WHERE girl_id=g.id ORDER BY is_primary DESC, id ASC LIMIT 1) AS girl_photo
    FROM stories s
    LEFT JOIN girls g ON g.id = s.girl_id AND g.status = 'active'
    WHERE s.is_active = 1
      AND (s.expires_at IS NULL OR s.expires_at > CURRENT_TIMESTAMP)
      AND (s.girl_id = 0 OR g.id IS NOT NULL)
    ORDER BY s.created_at DESC
    LIMIT 100
  `);
  return res.rows.map((r) => ({
    id: Number(r.id),
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name ?? 'LovelyGirls'),
    girlSlug: String(r.girl_slug ?? ''),
    girlPhoto: r.girl_photo ? String(r.girl_photo) : null,
    mediaUrl: String(r.media_url),
    mediaType: (String(r.media_type) === 'video' ? 'video' : 'image') as 'image' | 'video',
    caption: null,
    createdAt: String(r.created_at),
  }));
}

/**
 * Returns a single active story by ID with girl info, or null if not found / expired.
 */
export async function getStoryById(id: number): Promise<PublicStory | null> {
  const res = await db.execute({
    sql: `
      SELECT
        s.id, s.girl_id, s.media_url, s.media_type, s.created_at,
        COALESCE(g.name, 'LovelyGirls') AS girl_name,
        COALESCE(g.slug, '') AS girl_slug,
        (SELECT url FROM girl_photos WHERE girl_id=g.id ORDER BY is_primary DESC, id ASC LIMIT 1) AS girl_photo
      FROM stories s
      LEFT JOIN girls g ON g.id = s.girl_id AND g.status = 'active'
      WHERE s.id = ?
        AND s.is_active = 1
        AND (s.expires_at IS NULL OR s.expires_at > CURRENT_TIMESTAMP)
        AND (s.girl_id = 0 OR g.id IS NOT NULL)
      LIMIT 1
    `,
    args: [id],
  });
  const r = res.rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name ?? 'LovelyGirls'),
    girlSlug: String(r.girl_slug ?? ''),
    girlPhoto: r.girl_photo ? String(r.girl_photo) : null,
    mediaUrl: String(r.media_url),
    mediaType: (String(r.media_type) === 'video' ? 'video' : 'image') as 'image' | 'video',
    caption: null,
    createdAt: String(r.created_at),
  };
}

export interface ServiceItem {
  id: number;
  slug: string | null;
  name: string;
  category: string;
  default_extra_price: number | null;
}

export interface ServicesByCategory {
  included: ServiceItem[];
  extra: ServiceItem[];
  on_request: ServiceItem[];
  not_offered: ServiceItem[];
}

export async function getServicesForGirl(girlId: number, locale: string = 'cs'): Promise<ServicesByCategory> {
  const nameCol = ['cs', 'en', 'de', 'uk'].includes(locale) ? `name_${locale}` : 'name_cs';

  const result = await db.execute(
    `SELECT id, slug, ${nameCol} AS name, category, base_price FROM services ORDER BY id ASC`
  );

  const girlOverrides = await db.execute({
    sql: `SELECT service_id, is_included, extra_price FROM girl_services WHERE girl_id = ?`,
    args: [girlId],
  });

  const overrideMap = new Map<number, { is_included: number; extra_price: number | null }>();
  for (const row of girlOverrides.rows) {
    overrideMap.set(Number(row.service_id), {
      is_included: Number(row.is_included),
      extra_price: row.extra_price != null ? Number(row.extra_price) : null,
    });
  }

  const out: ServicesByCategory = { included: [], extra: [], on_request: [], not_offered: [] };

  for (const row of result.rows) {
    const sid = Number(row.id);
    const override = overrideMap.get(sid);
    const cat = String(row.category);
    const basePrice = row.base_price != null ? Number(row.base_price) : null;

    const item: ServiceItem = {
      id: sid,
      slug: row.slug ? String(row.slug) : null,
      name: row.name ? String(row.name) : String(row.id),
      category: cat,
      default_extra_price: override?.extra_price ?? basePrice,
    };

    if (override) {
      if (override.is_included === 0) {
        out.not_offered.push(item);
      } else if (cat === 'extras' || cat === 'special' || cat === 'oral' || cat === 'massage' || cat === 'types') {
        out.extra.push(item);
      } else {
        out.included.push(item);
      }
    } else {
      if (cat === 'basic') {
        out.included.push(item);
      } else if (cat === 'extras' || cat === 'types') {
        out.extra.push(item);
      } else {
        out.on_request.push(item);
      }
    }
  }

  return out;
}

export interface ServiceRow {
  id: number;
  slug: string | null;
  name_cs: string | null;
  name_en: string | null;
  name_de: string | null;
  name_uk: string | null;
  category: string;
  description_cs?: string | null;
  description_en?: string | null;
  description_de?: string | null;
  description_uk?: string | null;
  content_cs?: string | null;
  content_en?: string | null;
  content_de?: string | null;
  content_uk?: string | null;
  seo_title_cs?: string | null;
  seo_title_en?: string | null;
  seo_title_de?: string | null;
  seo_title_uk?: string | null;
  seo_description_cs?: string | null;
  seo_description_en?: string | null;
  seo_description_de?: string | null;
  seo_description_uk?: string | null;
}

export async function getAllServices(): Promise<ServiceRow[]> {
  const result = await db.execute(
    `SELECT id, slug, name_cs, name_en, name_de, name_uk, category FROM services ORDER BY category, id ASC`
  );
  return result.rows.map((r) => ({
    id: Number(r.id),
    slug: r.slug ? String(r.slug) : null,
    name_cs: r.name_cs ? String(r.name_cs) : null,
    name_en: r.name_en ? String(r.name_en) : null,
    name_de: r.name_de ? String(r.name_de) : null,
    name_uk: r.name_uk ? String(r.name_uk) : null,
    category: String(r.category),
  }));
}

async function getServiceBySlug_uncached(slug: string): Promise<ServiceRow | null> {
  const result = await db.execute({
    sql: `SELECT * FROM services WHERE slug = ? LIMIT 1`,
    args: [slug],
  });
  if (result.rows.length === 0) return null;
  return result.rows[0] as unknown as ServiceRow;
}

export async function getRelatedServices(currentSlug: string, category: string, limit = 6): Promise<ServiceRow[]> {
  const result = await db.execute({
    sql: `SELECT * FROM services WHERE category = ? AND slug != ? LIMIT ?`,
    args: [category, currentSlug, limit],
  });
  return result.rows as unknown as ServiceRow[];
}

export interface GirlTodaySchedule {
  shiftFrom: string | null;
  shiftTo: string | null;
  status: GirlStatus;
  scheduleLocation: string | null;
  scheduleLocationSlug: string | null;
  scheduleAddress: string | null;
  isEscortToday: boolean;
}

export async function getGirlScheduleForToday(girlId: number): Promise<GirlTodaySchedule> {
  const dayOfWeek = pragueDayOfWeek();
  const today = pragueDateISO();

  const result = await db.execute({
    sql: `
      SELECT
        gs.start_time AS shift_from, gs.end_time AS shift_to,
        se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to,
        ${LOC_DISPLAY('l')} AS schedule_location,
        l.name AS schedule_location_slug,
        l.address AS schedule_address
      FROM girls g
      LEFT JOIN (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN locations l ON l.id = gs.location_id
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.id = ?
      LIMIT 1
    `,
    args: [dayOfWeek, today, today, girlId],
  });

  const r = result.rows[0];
  const empty: GirlTodaySchedule = { shiftFrom: null, shiftTo: null, status: 'off', scheduleLocation: null, scheduleLocationSlug: null, scheduleAddress: null, isEscortToday: false };
  if (!r) return empty;
  if (r.exception_type === 'unavailable') return empty;

  let rawFrom: string | null = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
  let rawTo: string | null = r.shift_to ? String(r.shift_to).substring(0, 5) : null;

  if (r.exception_type === 'custom_hours') {
    rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
    rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
  }

  // Compute status the same way as GirlCard
  let status: GirlStatus = 'off';
  if (rawFrom && rawTo) {
    const now = formatPragueTime();
    if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
    else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
    else status = 'off';
  }

  // Same rule as the girl cards (getGirlsForListing): today's apartment only
  // while she is still working or due later. Tomorrow lives on /rozvrh.
  const showToday = status === 'working' || status === 'later';
  const scheduleLocation = showToday && r.schedule_location ? String(r.schedule_location) : null;
  const scheduleLocationSlug = scheduleLocation && r.schedule_location_slug ? String(r.schedule_location_slug) : null;
  const scheduleAddress = scheduleLocation && r.schedule_address ? String(r.schedule_address) : null;
  const isEscortToday = scheduleLocationSlug === 'escort';

  return { shiftFrom: rawFrom ? displayTime(rawFrom) : null, shiftTo: rawTo ? displayTime(rawTo) : null, status, scheduleLocation, scheduleLocationSlug, scheduleAddress, isEscortToday };
}

/**
 * Check if a girl has a shift on a specific date (not cancelled by exception).
 * Used to decide whether to show pricing on profile.
 */
export async function girlHasShiftOnDate(girlId: number, date: Date): Promise<boolean> {
  const dow = pragueDayOfWeek(date);
  const dateISO = pragueDateISO(date);

  const result = await db.execute({
    sql: `
      SELECT
        gs.start_time AS shift_from,
        se.exception_type
      FROM girls g
      LEFT JOIN (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.id = ?
      LIMIT 1
    `,
    args: [dow, dateISO, dateISO, girlId],
  });

  const r = result.rows[0];
  if (!r) return false;
  if (r.exception_type === 'unavailable') return false;
  return !!r.shift_from;
}

/** Weekly schedule for a girl (next 7 days) — for profile widget. */
export interface WeekDaySchedule {
  date: string;          // YYYY-MM-DD
  dayOfWeek: number;     // 0=Mon … 6=Sun
  from: string | null;   // display time "10:00"
  to: string | null;     // display time "22:00"
  location: string | null;
  isOff: boolean;
  isToday: boolean;
  isEscort: boolean;
}

export async function getGirlWeeklySchedule(girlId: number): Promise<WeekDaySchedule[]> {
  const today = pragueDateISO();
  const days: WeekDaySchedule[] = [];

  // Build 7 dates starting from today
  const dates: { date: string; dow: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(today + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const jsDay = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Prague' })).getDay();
    const dow = jsDay === 0 ? 6 : jsDay - 1;
    dates.push({ date: iso, dow });
  }

  // Fetch all default schedules for this girl (active, latest effective_from wins)
  const schedResult = await db.execute({
    sql: `SELECT day_of_week, start_time, end_time, location_id,
                 ROW_NUMBER() OVER (PARTITION BY day_of_week ORDER BY effective_from DESC NULLS LAST) AS rn
          FROM girl_schedules
          WHERE girl_id = ? AND is_active = 1
            AND (effective_from IS NULL OR effective_from <= ?)`,
    args: [girlId, today],
  });
  const defaults = new Map<number, { from: string; to: string; locId: number | null }>();
  for (const r of schedResult.rows) {
    if (Number(r.rn) === 1) {
      defaults.set(Number(r.day_of_week), {
        from: String(r.start_time).substring(0, 5),
        to: String(r.end_time).substring(0, 5),
        locId: r.location_id != null ? Number(r.location_id) : null,
      });
    }
  }

  // Fetch exceptions for the next 7 days
  const dateList = dates.map(d => d.date);
  const placeholders = dateList.map(() => '?').join(',');
  const excResult = await db.execute({
    sql: `SELECT date, exception_type, start_time, end_time
          FROM schedule_exceptions
          WHERE girl_id = ? AND date IN (${placeholders})`,
    args: [girlId, ...dateList],
  });
  const exceptions = new Map<string, { type: string; from: string | null; to: string | null }>();
  for (const r of excResult.rows) {
    exceptions.set(String(r.date), {
      type: String(r.exception_type),
      from: r.start_time ? String(r.start_time).substring(0, 5) : null,
      to: r.end_time ? String(r.end_time).substring(0, 5) : null,
    });
  }

  // Fetch location names
  const locIds = [...new Set([...defaults.values()].filter(d => d.locId).map(d => d.locId!))];
  const locMap = new Map<number, string>();
  if (locIds.length > 0) {
    const locPlaceholders = locIds.map(() => '?').join(',');
    const locResult = await db.execute({
      sql: `SELECT id, display_name FROM locations WHERE id IN (${locPlaceholders})`,
      args: locIds,
    });
    for (const r of locResult.rows) {
      locMap.set(Number(r.id), String(r.display_name ?? ''));
    }
  }

  for (const { date, dow } of dates) {
    const exc = exceptions.get(date);
    const def = defaults.get(dow);
    const isToday = date === today;

    if (exc?.type === 'unavailable') {
      days.push({ date, dayOfWeek: dow, from: null, to: null, location: null, isOff: true, isToday, isEscort: false });
      continue;
    }

    let from = def?.from ?? null;
    let to = def?.to ?? null;
    let locName = def?.locId ? (locMap.get(def.locId) ?? null) : null;

    if (exc?.type === 'custom_hours') {
      from = exc.from ?? from;
      to = exc.to ?? to;
    }

    if (!from || !to) {
      days.push({ date, dayOfWeek: dow, from: null, to: null, location: null, isOff: true, isToday, isEscort: false });
      continue;
    }

    const isEscort = locName === 'Escort';
    days.push({
      date,
      dayOfWeek: dow,
      from: displayTime(from),
      to: displayTime(to),
      location: locName,
      isOff: false,
      isToday,
      isEscort,
    });
  }

  return days;
}

/* =========================================================
 *  Blog queries
 * ========================================================= */

export interface BlogTag {
  id: number;
  slug: string;
  name: string;
}

export interface BlogPost {
  id: number;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string | null;
  metaDescription: string | null;
  coverUrl: string | null;
  author: string;
  readingTime: number;
  createdAt: string;
  publishedAt: string | null;
  tags: BlogTag[];
}

type BlogLocale = 'cs' | 'en';
function blogLang(locale: string): BlogLocale {
  return locale === 'cs' ? 'cs' : 'en';
}

export async function getBlogPosts(locale: string, limit = 20, offset = 0): Promise<BlogPost[]> {
  // `lang` is normalized by blogLang() to the literal 'cs' | 'en', never raw user input,
  // so interpolating it into the column name below cannot introduce SQL injection.
  const lang = blogLang(locale);
  try {
    const result = await db.execute({
      sql: `SELECT id, slug,
              title_cs, title_en, excerpt_cs, excerpt_en,
              meta_description_cs, meta_description_en,
              cover_url, author, reading_time_min,
              created_at, published_at
            FROM blog_posts WHERE status = 'published'
              AND title_${lang} IS NOT NULL AND TRIM(title_${lang}) <> ''
            ORDER BY published_at DESC, created_at DESC LIMIT ? OFFSET ?`,
      args: [limit, offset],
    });
    const posts = result.rows.map((r) => ({
      id: Number(r.id),
      slug: String(r.slug),
      title: String(r[`title_${lang}`] ?? ''),
      excerpt: r[`excerpt_${lang}`] ? String(r[`excerpt_${lang}`]) : null,
      content: null as string | null,
      metaDescription: r[`meta_description_${lang}`] ? String(r[`meta_description_${lang}`]) : null,
      coverUrl: r.cover_url ? String(r.cover_url) : null,
      author: String(r.author ?? 'LovelyGirls Praha'),
      readingTime: Number(r.reading_time_min ?? 3),
      createdAt: String(r.created_at),
      publishedAt: r.published_at ? String(r.published_at) : null,
      tags: [] as BlogTag[],
    }));

    // Fetch tags for all posts in one query
    if (posts.length > 0) {
      const ids = posts.map((p) => p.id);
      const placeholders = ids.map(() => '?').join(',');
      const tagResult = await db.execute({
        sql: `SELECT bpt.post_id, bt.id, bt.slug, bt.name_cs, bt.name_en
              FROM blog_post_tags bpt
              JOIN blog_tags bt ON bt.id = bpt.tag_id
              WHERE bpt.post_id IN (${placeholders})`,
        args: ids,
      });
      const tagMap = new Map<number, BlogTag[]>();
      for (const tr of tagResult.rows) {
        const postId = Number(tr.post_id);
        if (!tagMap.has(postId)) tagMap.set(postId, []);
        tagMap.get(postId)!.push({
          id: Number(tr.id),
          slug: String(tr.slug),
          name: String(tr[`name_${lang}`] || tr.name_cs || ''),
        });
      }
      for (const p of posts) {
        p.tags = tagMap.get(p.id) ?? [];
      }
    }

    return posts;
  } catch (err) {
    console.error('[blog] getBlogPosts failed', err);
    return [];
  }
}

export async function getBlogPostBySlug(slug: string, locale: string): Promise<BlogPost | null> {
  // `lang` is normalized by blogLang() to the literal 'cs' | 'en', never raw user input,
  // so interpolating it into the column name below cannot introduce SQL injection.
  const lang = blogLang(locale);
  try {
    const result = await db.execute({
      sql: `SELECT id, slug,
              title_cs, title_en, excerpt_cs, excerpt_en,
              content_cs, content_en,
              meta_description_cs, meta_description_en,
              cover_url, author, reading_time_min,
              created_at, published_at
            FROM blog_posts
            WHERE slug = ? AND status = 'published'
              AND title_${lang} IS NOT NULL AND TRIM(title_${lang}) <> ''
            LIMIT 1`,
      args: [slug],
    });
    if (!result.rows[0]) return null;
    const r = result.rows[0];

    // Fetch tags
    const tagResult = await db.execute({
      sql: `SELECT bt.id, bt.slug, bt.name_cs, bt.name_en
            FROM blog_post_tags bpt
            JOIN blog_tags bt ON bt.id = bpt.tag_id
            WHERE bpt.post_id = ?`,
      args: [Number(r.id)],
    });
    const tags: BlogTag[] = tagResult.rows.map((tr) => ({
      id: Number(tr.id),
      slug: String(tr.slug),
      name: String(tr[`name_${lang}`] || tr.name_cs || ''),
    }));

    return {
      id: Number(r.id),
      slug: String(r.slug),
      title: String(r[`title_${lang}`] ?? ''),
      excerpt: r[`excerpt_${lang}`] ? String(r[`excerpt_${lang}`]) : null,
      content: r[`content_${lang}`] ? String(r[`content_${lang}`]) : null,
      metaDescription: r[`meta_description_${lang}`] ? String(r[`meta_description_${lang}`]) : null,
      coverUrl: r.cover_url ? String(r.cover_url) : null,
      author: String(r.author ?? 'LovelyGirls Praha'),
      readingTime: Number(r.reading_time_min ?? 3),
      createdAt: String(r.created_at),
      publishedAt: r.published_at ? String(r.published_at) : null,
      tags,
    };
  } catch (err) {
    console.error('[blog] getBlogPostBySlug failed', err);
    return null;
  }
}

/** All published blog slugs (for sitemap), with the locales each one actually has content in. */
export async function getBlogPostSlugs(): Promise<
  { slug: string; updatedAt: string | null; locales: BlogLocale[] }[]
> {
  try {
    const result = await db.execute({
      sql: `SELECT slug, updated_at, title_cs, title_en
            FROM blog_posts WHERE status = 'published' ORDER BY published_at DESC`,
      args: [],
    });
    return result.rows
      .map((r) => {
        const locales: BlogLocale[] = [];
        if (r.title_cs && String(r.title_cs).trim() !== '') locales.push('cs');
        if (r.title_en && String(r.title_en).trim() !== '') locales.push('en');
        return {
          slug: String(r.slug),
          updatedAt: r.updated_at ? String(r.updated_at) : null,
          locales,
        };
      })
      .filter((p) => p.locales.length > 0);
  } catch (err) {
    console.error('[blog] getBlogPostSlugs failed', err);
    return [];
  }
}

/** Which locales a given post slug actually has content in (for hreflang alternates). */
export async function getBlogPostLocales(slug: string): Promise<BlogLocale[]> {
  try {
    const result = await db.execute({
      sql: `SELECT title_cs, title_en FROM blog_posts WHERE slug = ? LIMIT 1`,
      args: [slug],
    });
    const r = result.rows[0];
    if (!r) return [];
    const locales: BlogLocale[] = [];
    if (r.title_cs && String(r.title_cs).trim() !== '') locales.push('cs');
    if (r.title_en && String(r.title_en).trim() !== '') locales.push('en');
    return locales;
  } catch (err) {
    console.error('[blog] getBlogPostLocales failed', err);
    return [];
  }
}

/** Posts sharing any tag with the given post. */
export async function getRelatedBlogPosts(postId: number, locale: string, limit = 3): Promise<BlogPost[]> {
  // `lang` is normalized by blogLang() to the literal 'cs' | 'en', never raw user input,
  // so interpolating it into the column name below cannot introduce SQL injection.
  const lang = blogLang(locale);
  try {
    const result = await db.execute({
      sql: `SELECT DISTINCT bp.id, bp.slug,
              bp.title_cs, bp.title_en, bp.excerpt_cs, bp.excerpt_en,
              bp.meta_description_cs, bp.meta_description_en,
              bp.cover_url, bp.author, bp.reading_time_min,
              bp.created_at, bp.published_at
            FROM blog_posts bp
            JOIN blog_post_tags bpt ON bpt.post_id = bp.id
            WHERE bpt.tag_id IN (SELECT tag_id FROM blog_post_tags WHERE post_id = ?)
              AND bp.id != ? AND bp.status = 'published'
              AND bp.title_${lang} IS NOT NULL AND TRIM(bp.title_${lang}) <> ''
            ORDER BY bp.published_at DESC LIMIT ?`,
      args: [postId, postId, limit],
    });
    return result.rows.map((r) => ({
      id: Number(r.id),
      slug: String(r.slug),
      title: String(r[`title_${lang}`] ?? ''),
      excerpt: r[`excerpt_${lang}`] ? String(r[`excerpt_${lang}`]) : null,
      content: null,
      metaDescription: null,
      coverUrl: r.cover_url ? String(r.cover_url) : null,
      author: String(r.author ?? 'LovelyGirls Praha'),
      readingTime: Number(r.reading_time_min ?? 3),
      createdAt: String(r.created_at),
      publishedAt: r.published_at ? String(r.published_at) : null,
      tags: [],
    }));
  } catch (err) {
    console.error('[blog] getRelatedBlogPosts failed', err);
    return [];
  }
}

export async function getTopServicesForFilter(limit = 12) {
  const result = await db.execute({
    sql: `SELECT s.slug, s.name_cs, s.name_en, s.name_de, s.name_uk, s.category,
            COUNT(gs.girl_id) AS girl_count
          FROM services s
          LEFT JOIN girl_services gs ON gs.service_id = s.id
          GROUP BY s.id
          ORDER BY girl_count DESC, s.id ASC
          LIMIT ?`,
    args: [limit],
  });
  return result.rows.map((r) => ({
    slug: String(r.slug),
    name_cs: String(r.name_cs ?? r.slug),
    name_en: String(r.name_en ?? r.name_cs ?? r.slug),
    name_de: String(r.name_de ?? r.name_en ?? r.slug),
    name_uk: String(r.name_uk ?? r.name_en ?? r.slug),
    category: String(r.category ?? ''),
    count: Number(r.girl_count ?? 0),
  }));
}

export async function getGirlsForListing(
  f: GirlListingFilters
): Promise<{ girls: GirlCard[]; total: number }> {
  const dayOfWeek = pragueDayOfWeek();
  const today = pragueDateISO();
  const now = formatPragueTime();
  const tomorrowD = new Date(today + 'T12:00:00Z');
  tomorrowD.setUTCDate(tomorrowD.getUTCDate() + 1);
  const tomorrowDow = pragueDayOfWeek(tomorrowD);
  const tomorrowDate = tomorrowD.toISOString().slice(0, 10);
  const pageSize = f.pageSize ?? 12;
  const page = f.page ?? 1;
  const offset = (page - 1) * pageSize;

  let whereClauses = [`g.status IN ('active','inactive')`, `(g.vip = 0 OR g.vip IS NULL)`];
  const args: (string | number)[] = [dayOfWeek, today];

  if (f.q) {
    whereClauses.push(`(g.name LIKE ? OR g.slug LIKE ?)`);
    args.push(`%${f.q}%`, `%${f.q}%`);
  }

  if (f.service) {
    whereClauses.push(`EXISTS (SELECT 1 FROM girl_services gss
      JOIN services s ON s.id = gss.service_id
      WHERE gss.girl_id = g.id AND s.slug = ?)`);
    args.push(f.service);
  }

  if (f.type === 'escort_only') {
    whereClauses.push(`(g.girl_type = 'escort_only' OR l.is_escort = 1)`);
  } else if (f.type === 'apartment') {
    whereClauses.push(`(g.girl_type = 'apartment' OR g.girl_type IS NULL)`);
    whereClauses.push(`(l.is_escort IS NULL OR l.is_escort != 1)`);
  }

  const whereSQL = whereClauses.join(' AND ');

  // Default: priority by status (working → later → tomorrow → off → paused),
  // then by shift start time (morning before afternoon), then A-Z
  let orderSQL = 'status_rank ASC, COALESCE(COALESCE(se.start_time, gs.start_time), gs2.start_time, \'ZZ\') ASC, g.name ASC';
  if (f.sort === 'newest') orderSQL = 'g.created_at DESC';
  else if (f.sort === 'name') orderSQL = 'g.name ASC';
  else if (f.sort === 'available_first') orderSQL = 'status_rank ASC, COALESCE(COALESCE(se.start_time, gs.start_time), gs2.start_time, \'ZZ\') ASC, g.name ASC';

  // Helper SQL expression: adjust `now` for +24h cross-midnight shifts
  // If end_time hour >= 24 and now < start_time, add 24 to now for comparison
  const adjNowExpr = (startCol: string, endCol: string) =>
    `CASE WHEN CAST(SUBSTR(${endCol},1,2) AS INTEGER) >= 24 AND ? < SUBSTR(${startCol},1,5) THEN PRINTF('%02d', CAST(SUBSTR(?,1,2) AS INTEGER) + 24) || SUBSTR(?,3) ELSE ? END`;
  const effStart = `COALESCE(se.start_time, gs.start_time)`;
  const effEnd = `COALESCE(se.end_time, gs.end_time)`;
  const adjNow = adjNowExpr(effStart, effEnd);

  const baseSql = `
    SELECT
      g.id, g.slug, g.name, g.age, g.height, g.weight, g.bust, g.location, g.girl_type,
      g.created_at, g.is_new, g.languages, (SELECT COALESCE(ROUND(AVG(rv.rating), 1), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS rating, (SELECT COUNT(*) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS reviews_count, g.status,
      gs.start_time AS shift_from, gs.end_time AS shift_to,
      se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to,
      ${LOC_DISPLAY('l')} AS schedule_location,
      gs2.start_time AS tmrw_from, gs2.end_time AS tmrw_to,
      se2.exception_type AS tmrw_ex_type,
      l2.display_name AS tmrw_schedule_location,
      (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
      (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count,
      (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count,
      CASE
        WHEN se.exception_type = 'unavailable' THEN 0
        WHEN (${effStart}) IS NOT NULL
          AND (${adjNow}) >= SUBSTR(${effStart},1,5)
          AND (${adjNow}) <= SUBSTR(${effEnd},1,5)
        THEN 1
        ELSE 0
      END AS working_now,
      CASE
        WHEN g.status = 'inactive' THEN 5
        WHEN se.exception_type = 'unavailable' THEN 4
        WHEN (${effStart}) IS NOT NULL
          AND (${adjNow}) >= SUBSTR(${effStart},1,5)
          AND (${adjNow}) <= SUBSTR(${effEnd},1,5)
        THEN 1
        WHEN (${effStart}) IS NOT NULL
          AND (${adjNow}) < SUBSTR(${effStart},1,5)
        THEN 2
        WHEN gs2.start_time IS NOT NULL AND (se2.exception_type IS NULL OR se2.exception_type != 'unavailable')
        THEN 3
        ELSE 4
      END AS status_rank
    FROM girls g
    LEFT JOIN (
      SELECT girl_id, start_time, end_time, is_active, location_id,
             ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
      FROM girl_schedules
      WHERE day_of_week = ? AND is_active = 1
        AND (effective_from IS NULL OR effective_from <= ?)
    ) gs ON gs.girl_id = g.id AND gs.rn = 1
    LEFT JOIN locations l ON l.id = gs.location_id
    LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
    LEFT JOIN (
      SELECT girl_id, start_time, end_time, is_active, location_id,
             ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
      FROM girl_schedules
      WHERE day_of_week = ? AND is_active = 1
        AND (effective_from IS NULL OR effective_from <= ?)
    ) gs2 ON gs2.girl_id = g.id AND gs2.rn = 1
    LEFT JOIN locations l2 ON l2.id = gs2.location_id
    LEFT JOIN schedule_exceptions se2 ON se2.girl_id = g.id AND se2.date = ?
    WHERE ${whereSQL}
  `;

  // Each ${adjNow} expands to a CASE with 4 `?` params.
  // working_now: 2x adjNow = 8 params
  // status_rank: 3x adjNow = 12 params
  // Total: 20 `now` params
  const nowArgs = Array(20).fill(now);
  const allArgs = [
    ...nowArgs,
    // JOINs
    ...args.slice(0, 2), today, tomorrowDow, tomorrowDate, tomorrowDate,
    // WHERE
    ...args.slice(2),
  ];

  const countResult = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM (${baseSql}) sub`,
    args: allArgs,
  });
  const total = Number(countResult.rows[0]?.cnt ?? 0);

  const dataResult = await db.execute({
    sql: `${baseSql} ORDER BY ${orderSQL} LIMIT ? OFFSET ?`,
    args: [...allArgs, pageSize, offset],
  });

  const girls: GirlCard[] = dataResult.rows
    .filter((r) => {
      const isPaused = String(r.status ?? '') === 'inactive';
      if (r.exception_type === 'unavailable' && !isPaused) return false;
      if (f.status === 'available') {
        return Number(r.working_now) === 1;
      }
      return true;
    })
    .map((r): GirlCard => {
      const isPaused = String(r.status ?? '') === 'inactive';
      let rawFrom: string | null = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
      let rawTo: string | null = r.shift_to ? String(r.shift_to).substring(0, 5) : null;
      if (r.exception_type === 'custom_hours') {
        rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
        rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
      }
      const scheduleLoc = r.schedule_location ? String(r.schedule_location) : null;
      let status: GirlStatus = 'off';
      if (rawFrom && rawTo) {
        if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
        else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
        else {
          // Shift ended — clear times so no stale badge shows
          rawFrom = null;
          rawTo = null;
        }
      }
      // Escort badge only while shift is active or upcoming, not after it ends
      const isEscortToday = scheduleLoc === 'Escort' && (status === 'working' || status === 'later');
      // Tomorrow shift
      let tmrwFrom: string | null = r.tmrw_from ? String(r.tmrw_from).substring(0, 5) : null;
      let tmrwTo: string | null = r.tmrw_to ? String(r.tmrw_to).substring(0, 5) : null;
      if (r.tmrw_ex_type === 'unavailable') { tmrwFrom = null; tmrwTo = null; }

      const isNew = computeIsNew(r.is_new, r.created_at, r.badge_type);
      // /divky answers "who is available today". Tomorrow's apartment belongs
      // on /rozvrh, which lists every day with its own times and district.
      const todayLoc = (status === 'working' || status === 'later') ? scheduleLoc : null;
      const category = rawFrom && rawTo ? classifyShift(rawFrom, rawTo) : null;
      return {
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        location: todayLoc,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
        secondaryPhoto: r.secondary_photo ? String(r.secondary_photo) : null,
        photoCount: Number(r.photo_count),
        videoCount: Number(r.video_count),
        status: isPaused ? 'off' : status,
        shiftFrom: rawFrom ? displayTime(rawFrom) : null,
        shiftTo: rawTo ? displayTime(rawTo) : null,
        tomorrowFrom: tmrwFrom ? displayTime(tmrwFrom) : null,
        tomorrowTo: tmrwTo ? displayTime(tmrwTo) : null,
        isVip: false,
        isPaused,
        isNew,
        badgeType: r.badge_type ? String(r.badge_type) : null,
        ethnicity: r.ethnicity ? String(r.ethnicity) : null,
        languages: parseLangs(r.languages),
        rating: r.rating != null ? Number(r.rating) : 0,
        reviewsCount: r.reviews_count != null ? Number(r.reviews_count) : 0,
        hashtags: parseLangs(r.hashtags),
        shiftCategory: category,
        girlType: String(r.girl_type ?? 'apartment'),
        isEscortToday,
      };
    });

  return { girls, total };
}

/** Slugs that show ALL active girls instead of filtering by hashtag. */
const ALL_GIRLS_HASHTAGS = ['escort-prague', 'escort-praha', 'sex-praha', 'vip-escort-praha', 'luxusni-spolecnice-praha'];

export async function getGirlsForHashtag(slug: string): Promise<GirlCard[]> {
  const dayOfWeek = pragueDayOfWeek();
  const today = pragueDateISO();

  const result = await db.execute({
    sql: `
      SELECT
        g.id, g.slug, g.name, g.age, g.height, g.weight, g.bust, g.location, g.girl_type,
        g.created_at, g.is_new, g.languages, g.hashtags, (SELECT COALESCE(ROUND(AVG(rv.rating), 1), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS rating, (SELECT COUNT(*) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS reviews_count,
        gs.start_time AS shift_from, gs.end_time AS shift_to,
        se.exception_type, se.start_time AS ex_from, se.end_time AS ex_to,
        ${LOC_DISPLAY('l')} AS schedule_location,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
        COALESCE(
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND is_secondary = 1 LIMIT 1),
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND (is_primary = 0 OR is_primary IS NULL) ORDER BY display_order ASC, id ASC LIMIT 1)
        ) AS secondary_photo,
        (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count,
        (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count
      FROM girls g
      LEFT JOIN (
        SELECT girl_id, start_time, end_time, is_active, location_id,
               ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY effective_from DESC NULLS LAST) AS rn
        FROM girl_schedules
        WHERE day_of_week = ? AND is_active = 1
          AND (effective_from IS NULL OR effective_from <= ?)
      ) gs ON gs.girl_id = g.id AND gs.rn = 1
      LEFT JOIN locations l ON l.id = gs.location_id
      LEFT JOIN schedule_exceptions se ON se.girl_id = g.id AND se.date = ?
      WHERE g.status = 'active' AND (g.vip = 0 OR g.vip IS NULL)
        ${ALL_GIRLS_HASHTAGS.includes(slug)
          ? ''
          : `AND g.hashtags IS NOT NULL AND g.hashtags != '[]' AND g.hashtags != ''`}
      ORDER BY g.name
    `,
    args: [dayOfWeek, today, today],
  });

  return result.rows
    .map((r): GirlCard | null => {
      if (r.exception_type === 'unavailable') return null;

      // Generic landing slugs show ALL active girls (no hashtag filter)
      const tags = parseLangs(r.hashtags);
      if (!ALL_GIRLS_HASHTAGS.includes(slug) && !tags.includes(slug)) return null;

      let rawFrom: string | null = r.shift_from ? String(r.shift_from).substring(0, 5) : null;
      let rawTo: string | null = r.shift_to ? String(r.shift_to).substring(0, 5) : null;

      if (r.exception_type === 'custom_hours') {
        rawFrom = r.ex_from ? String(r.ex_from).substring(0, 5) : rawFrom;
        rawTo = r.ex_to ? String(r.ex_to).substring(0, 5) : rawTo;
      }
      const scheduleLoc = r.schedule_location ? String(r.schedule_location) : null;
      const isEscortToday = scheduleLoc === 'Escort';

      let status: GirlStatus = 'off';
      if (rawFrom && rawTo) {
        const now = formatPragueTime();
        if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
        else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
      }

      if (status === 'off' && !isEscortToday) return null;

      const isNew = computeIsNew(r.is_new, r.created_at, r.badge_type);
      const category = rawFrom && rawTo ? classifyShift(rawFrom, rawTo) : null;

      return {
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        location: scheduleLoc,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
        secondaryPhoto: r.secondary_photo ? String(r.secondary_photo) : null,
        photoCount: Number(r.photo_count),
        videoCount: Number(r.video_count),
        status,
        shiftFrom: rawFrom ? displayTime(rawFrom) : null,
        shiftTo: rawTo ? displayTime(rawTo) : null,
        tomorrowFrom: null,
        tomorrowTo: null,
        isVip: false,
        isPaused: false,
        isNew,
        badgeType: r.badge_type ? String(r.badge_type) : null,
        ethnicity: r.ethnicity ? String(r.ethnicity) : null,
        languages: parseLangs(r.languages),
        rating: r.rating != null ? Number(r.rating) : 0,
        reviewsCount: r.reviews_count != null ? Number(r.reviews_count) : 0,
        hashtags: tags,
        shiftCategory: category,
        girlType: String(r.girl_type ?? 'apartment'),
        isEscortToday,
      };
    })
    .filter((g): g is GirlCard => g !== null);
}

/* =========================================================
 * ADMIN — Schedules grouped by girl
 * ========================================================= */

export interface ScheduleEntry {
  id: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
  location_name: string | null;
  effective_from: string | null;
}

export interface GirlScheduleGroup {
  girlId: number;
  girlName: string;
  girlSlug: string;
  girlColor: string | null;
  girlPhoto: string | null;
  schedules: ScheduleEntry[];
}

export async function getAllSchedulesGrouped(): Promise<GirlScheduleGroup[]> {
  const girlsRes = await db.execute(
    `SELECT id, name, slug, color FROM girls WHERE status IN ('active','inactive','pending') ORDER BY name`
  );

  if (girlsRes.rows.length === 0) return [];

  const girlIds = girlsRes.rows.map((r) => Number(r.id));

  const schedRes = await db.execute({
    sql: `SELECT gs.id, gs.girl_id, gs.day_of_week, gs.start_time, gs.end_time,
                 l.display_name AS location_name, gs.effective_from
          FROM girl_schedules gs
          LEFT JOIN locations l ON l.id = gs.location_id
          WHERE gs.girl_id IN (${girlIds.map(() => '?').join(',')})
          ORDER BY gs.girl_id, gs.day_of_week`,
    args: girlIds,
  });

  const photoRes = await db.execute({
    sql: `SELECT girl_id, url FROM (
        SELECT girl_id, url, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY is_primary DESC, display_order ASC, id ASC) AS rn
        FROM girl_photos WHERE girl_id IN (${girlIds.map(() => '?').join(',')})
      ) WHERE rn = 1`,
    args: girlIds,
  });

  const photoMap = new Map<number, string>();
  for (const r of photoRes.rows) {
    photoMap.set(Number(r.girl_id), String(r.url));
  }

  const schedMap = new Map<number, ScheduleEntry[]>();
  for (const r of schedRes.rows) {
    const gid = Number(r.girl_id);
    if (!schedMap.has(gid)) schedMap.set(gid, []);
    schedMap.get(gid)!.push({
      id: Number(r.id),
      day_of_week: Number(r.day_of_week),
      start_time: String(r.start_time ?? ''),
      end_time: String(r.end_time ?? ''),
      location_name: r.location_name ? String(r.location_name) : null,
      effective_from: r.effective_from ? String(r.effective_from) : null,
    });
  }

  return girlsRes.rows.map((r) => ({
    girlId: Number(r.id),
    girlName: String(r.name),
    girlSlug: String(r.slug),
    girlColor: r.color ? String(r.color) : null,
    girlPhoto: photoMap.get(Number(r.id)) ?? null,
    schedules: schedMap.get(Number(r.id)) ?? [],
  }));
}

export interface FeaturedGirlForHero {
  id: number;
  name: string;
  age: number;
  location: string;
  photo: string;
}

export interface NewGirl {
  slug: string;
  name: string;
  age: number;
  height: number | null;
  weight: number | null;
  bust: number | null;
  primaryPhoto: string | null;
}

/** Get ALL active girls with is_new=1 (or badge_type='new') within 14 days. */
export async function getNewGirls(): Promise<NewGirl[]> {
  const res = await db.execute(
    `SELECT g.slug, g.name, g.age, g.height, g.weight, g.bust, g.is_new, g.badge_type, g.ethnicity, g.created_at,
            (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo
     FROM girls g
     WHERE g.status = 'active' AND (g.vip = 0 OR g.vip IS NULL)
     ORDER BY g.is_new DESC, g.badge_type = 'new' DESC, g.created_at DESC
     LIMIT 10`
  );
  const girls: NewGirl[] = [];
  for (const r of res.rows) {
    if (computeIsNew(r.is_new, r.created_at, r.badge_type)) {
      girls.push({
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
      });
    }
  }
  return girls;
}

export async function getFeaturedGirlForHero(): Promise<FeaturedGirlForHero | null> {
  const res = await db.execute(
    `SELECT g.id, g.name, g.age, g.location,
            (SELECT url FROM girl_photos WHERE girl_id=g.id ORDER BY is_primary DESC, id ASC LIMIT 1) AS photo
     FROM girls g
     WHERE g.status='active' AND g.vip IS NOT 1
     ORDER BY g.is_featured DESC, (SELECT COALESCE(AVG(rv.rating), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') DESC, g.id DESC
     LIMIT 1`
  );
  const r = res.rows[0];
  if (!r || !r.photo) return null;
  return {
    id: Number(r.id),
    name: String(r.name ?? ''),
    age: Number(r.age ?? 0),
    location: r.location ? String(r.location) : 'Praha',
    photo: String(r.photo),
  };
}

/** Get active girls (no schedule filter) for fallback display (e.g. SimilarGirls when nobody is scheduled). */
export async function getActiveGirlCards(excludeSlug?: string, limit = 4): Promise<GirlCard[]> {
  const result = await db.execute({
    sql: `
      SELECT
        g.id, g.slug, g.name, g.age, g.height, g.weight, g.bust, g.girl_type,
        g.created_at, g.is_new, g.badge_type, g.ethnicity, g.languages, g.hashtags, (SELECT COALESCE(ROUND(AVG(rv.rating), 1), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS rating, (SELECT COUNT(*) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') AS reviews_count, g.status,
        (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo,
        COALESCE(
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND is_secondary = 1 LIMIT 1),
          (SELECT url FROM girl_photos WHERE girl_id = g.id AND (is_primary = 0 OR is_primary IS NULL) ORDER BY display_order ASC, id ASC LIMIT 1)
        ) AS secondary_photo,
        (SELECT COUNT(*) FROM girl_photos WHERE girl_id = g.id) AS photo_count,
        (SELECT COUNT(*) FROM girl_videos WHERE girl_id = g.id) AS video_count
      FROM girls g
      WHERE g.status = 'active' AND (g.vip = 0 OR g.vip IS NULL)
      ORDER BY (SELECT COALESCE(AVG(rv.rating), 0) FROM reviews rv WHERE rv.girl_id = g.id AND rv.status = 'approved') DESC, g.name ASC
      LIMIT ?
    `,
    args: [limit + 1],
  });
  return result.rows
    .filter((r) => !excludeSlug || String(r.slug) !== excludeSlug)
    .slice(0, limit)
    .map((r): GirlCard => ({
      id: Number(r.id),
      slug: String(r.slug),
      name: String(r.name),
      age: Number(r.age),
      height: r.height != null ? Number(r.height) : null,
      weight: r.weight != null ? Number(r.weight) : null,
      bust: r.bust != null ? Number(r.bust) : null,
      location: null,
      primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
      secondaryPhoto: r.secondary_photo ? String(r.secondary_photo) : null,
      photoCount: Number(r.photo_count),
      videoCount: Number(r.video_count),
      status: 'off',
      shiftFrom: null,
      shiftTo: null,
      tomorrowFrom: null,
      tomorrowTo: null,
      isVip: false,
      isPaused: false,
      isNew: computeIsNew(r.is_new, r.created_at, r.badge_type),
      badgeType: r.badge_type ? String(r.badge_type) : null,
        ethnicity: r.ethnicity ? String(r.ethnicity) : null,
      languages: parseLangs(r.languages),
      rating: r.rating != null ? Number(r.rating) : 0,
      reviewsCount: r.reviews_count != null ? Number(r.reviews_count) : 0,
      hashtags: parseLangs(r.hashtags),
      shiftCategory: null,
      girlType: String(r.girl_type ?? 'apartment'),
      isEscortToday: false,
    }));
}

export interface GirlVideo {
  id: number;
  girl_id: number;
  url: string;
  vimeo_id: string;
  display_order: number;
  created_at: string | null;
}

export async function getGirlVideos(girlId: number): Promise<GirlVideo[]> {
  const res = await db.execute({
    sql: `SELECT id, girl_id, url, display_order, created_at FROM girl_videos WHERE girl_id = ? ORDER BY display_order ASC, id ASC`,
    args: [girlId],
  });
  return res.rows.map((r) => {
    const url = String(r.url ?? '');
    const match = url.match(/(?:vimeo\.com\/(?:video\/)?|player\.vimeo\.com\/video\/)(\d+)/);
    return {
      id: Number(r.id),
      girl_id: Number(r.girl_id),
      url,
      vimeo_id: match ? match[1] : '',
      display_order: Number(r.display_order ?? 0),
      created_at: r.created_at != null ? String(r.created_at) : null,
    };
  });
}

export async function getGirlServices(girlId: number): Promise<number[]> {
  const res = await db.execute({
    sql: `SELECT service_id FROM girl_services WHERE girl_id = ?`,
    args: [girlId],
  });
  return res.rows.map((r) => Number(r.service_id));
}

export interface ApplicationRow {
  id: number;
  name: string;
  age: number;
  height: number | null;
  weight: number | null;
  bust: number | null;
  bust_natural: number | null;
  waist: number | null;
  hips: number | null;
  email: string | null;
  phone: string;
  telegram: string | null;
  experience: string | null;
  languages: string | null;
  availability: string | null;
  bio_cs: string | null;
  bio_en: string | null;
  services: string | null;
  hair: string | null;
  eyes: string | null;
  tattoo: number | null;
  tattoo_description: string | null;
  tattoo_percentage: number;
  piercing: number | null;
  nationality: string | null;
  status: string;
  rejection_reason: string | null;
  notes: string | null;
  created_at: string | null;
  reviewed_at: string | null;
  converted_to_girl_id: number | null;
  style_wardrobe: string | null;
}

function mapApplicationRow(r: Record<string, unknown>): ApplicationRow {
  return {
    id: Number(r.id),
    name: String(r.name ?? ''),
    age: Number(r.age ?? 0),
    height: r.height != null ? Number(r.height) : null,
    weight: r.weight != null ? Number(r.weight) : null,
    bust: r.bust != null ? Number(r.bust) : null,
    bust_natural: r.bust_natural != null ? Number(r.bust_natural) : null,
    waist: r.waist != null ? Number(r.waist) : null,
    hips: r.hips != null ? Number(r.hips) : null,
    email: r.email != null ? String(r.email) : null,
    phone: String(r.phone ?? ''),
    telegram: r.telegram != null ? String(r.telegram) : null,
    experience: r.experience != null ? String(r.experience) : null,
    languages: r.languages != null ? String(r.languages) : null,
    availability: r.availability != null ? String(r.availability) : null,
    bio_cs: r.bio_cs != null ? String(r.bio_cs) : null,
    bio_en: r.bio_en != null ? String(r.bio_en) : null,
    services: r.services != null ? String(r.services) : null,
    hair: r.hair != null ? String(r.hair) : null,
    eyes: r.eyes != null ? String(r.eyes) : null,
    tattoo: r.tattoo != null ? Number(r.tattoo) : null,
    tattoo_description: r.tattoo_description != null ? String(r.tattoo_description) : null,
    tattoo_percentage: Number(r.tattoo_percentage ?? 0),
    piercing: r.piercing != null ? Number(r.piercing) : null,
    nationality: r.nationality != null ? String(r.nationality) : null,
    status: String(r.status ?? 'pending'),
    rejection_reason: r.rejection_reason != null ? String(r.rejection_reason) : null,
    notes: r.notes != null ? String(r.notes) : null,
    created_at: r.created_at != null ? String(r.created_at) : null,
    reviewed_at: r.reviewed_at != null ? String(r.reviewed_at) : null,
    converted_to_girl_id: r.converted_to_girl_id != null ? Number(r.converted_to_girl_id) : null,
    style_wardrobe: r.style_wardrobe != null ? String(r.style_wardrobe) : null,
  };
}

export async function getApplications(status?: 'pending' | 'approved' | 'rejected'): Promise<ApplicationRow[]> {
  const sql = status
    ? `SELECT * FROM girl_applications WHERE status = ? ORDER BY created_at DESC`
    : `SELECT * FROM girl_applications ORDER BY created_at DESC`;
  const res = await db.execute({ sql, args: status ? [status] : [] });
  return res.rows.map((r) => mapApplicationRow(r as unknown as Record<string, unknown>));
}

export async function getApplicationById(id: number): Promise<ApplicationRow | null> {
  const res = await db.execute({
    sql: `SELECT * FROM girl_applications WHERE id = ? LIMIT 1`,
    args: [id],
  });
  if (res.rows.length === 0) return null;
  return mapApplicationRow(res.rows[0] as unknown as Record<string, unknown>);
}

export async function getApplicationCounts(): Promise<{ pending: number; approved: number; rejected: number }> {
  const res = await db.execute(
    `SELECT status, COUNT(*) AS cnt FROM girl_applications GROUP BY status`
  );
  const out = { pending: 0, approved: 0, rejected: 0 };
  for (const r of res.rows) {
    const s = String(r.status ?? '');
    const c = Number(r.cnt ?? 0);
    if (s === 'pending') out.pending = c;
    else if (s === 'approved') out.approved = c;
    else if (s === 'rejected') out.rejected = c;
  }
  return out;
}

/* =========================================================
 *  Apartment reviews
 * ========================================================= */

export interface ApartmentReview {
  id: number;
  locationId: number;
  authorName: string;
  rating: number;
  content: string;
  cleanliness: number | null;
  discretion: number | null;
  comfort: number | null;
  status: string;
  createdAt: string;
}

export async function getApartmentReviews(locationId: number): Promise<ApartmentReview[]> {
  const result = await db.execute({
    sql: `SELECT id, location_id, author_name, rating, content, cleanliness, discretion, comfort, status, created_at
          FROM apartment_reviews
          WHERE location_id = ? AND status = 'approved'
          ORDER BY created_at DESC`,
    args: [locationId],
  });
  return result.rows.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      id: Number(row.id),
      locationId: Number(row.location_id),
      authorName: String(row.author_name),
      rating: Number(row.rating),
      content: String(row.content),
      cleanliness: row.cleanliness != null ? Number(row.cleanliness) : null,
      discretion: row.discretion != null ? Number(row.discretion) : null,
      comfort: row.comfort != null ? Number(row.comfort) : null,
      status: String(row.status),
      createdAt: String(row.created_at),
    };
  });
}

export async function getApartmentRatingStats(locationId: number): Promise<{
  avgRating: number;
  totalReviews: number;
  avgCleanliness: number | null;
  avgDiscretion: number | null;
  avgComfort: number | null;
}> {
  const result = await db.execute({
    sql: `SELECT
            AVG(rating) AS avg_rating,
            COUNT(*) AS total,
            AVG(cleanliness) AS avg_cleanliness,
            AVG(discretion) AS avg_discretion,
            AVG(comfort) AS avg_comfort
          FROM apartment_reviews
          WHERE location_id = ? AND status = 'approved'`,
    args: [locationId],
  });
  const row = (result.rows[0] ?? {}) as Record<string, unknown>;
  const total = Number(row.total ?? 0);
  return {
    avgRating: total > 0 ? Number(Number(row.avg_rating).toFixed(1)) : 0,
    totalReviews: total,
    avgCleanliness: row.avg_cleanliness != null && total > 0 ? Number(Number(row.avg_cleanliness).toFixed(1)) : null,
    avgDiscretion: row.avg_discretion != null && total > 0 ? Number(Number(row.avg_discretion).toFixed(1)) : null,
    avgComfort: row.avg_comfort != null && total > 0 ? Number(Number(row.avg_comfort).toFixed(1)) : null,
  };
}

export interface PendingApartmentReview {
  id: number;
  locationId: number;
  locationName: string;
  authorName: string;
  rating: number;
  content: string;
  cleanliness: number | null;
  discretion: number | null;
  comfort: number | null;
  status: string;
  createdAt: string;
}

export async function getPendingApartmentReviews(statusFilter?: string): Promise<PendingApartmentReview[]> {
  const validStatuses = ['pending', 'approved', 'rejected'];
  const filterByStatus = statusFilter && validStatuses.includes(statusFilter);

  const result = filterByStatus
    ? await db.execute({
        sql: `SELECT ar.id, ar.location_id, ar.author_name, ar.rating, ar.content,
               ar.cleanliness, ar.discretion, ar.comfort, ar.status, ar.created_at,
               l.display_name AS location_name
          FROM apartment_reviews ar
          LEFT JOIN locations l ON l.id = ar.location_id
          WHERE ar.status = ?
          ORDER BY ar.created_at DESC`,
        args: [statusFilter],
      })
    : await db.execute(`
        SELECT ar.id, ar.location_id, ar.author_name, ar.rating, ar.content,
               ar.cleanliness, ar.discretion, ar.comfort, ar.status, ar.created_at,
               l.display_name AS location_name
        FROM apartment_reviews ar
        LEFT JOIN locations l ON l.id = ar.location_id
        ORDER BY CASE ar.status WHEN 'pending' THEN 0 ELSE 1 END, ar.created_at DESC
      `);

  return result.rows.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      id: Number(row.id),
      locationId: Number(row.location_id),
      locationName: String(row.location_name ?? 'Neznámá'),
      authorName: String(row.author_name),
      rating: Number(row.rating),
      content: String(row.content),
      cleanliness: row.cleanliness != null ? Number(row.cleanliness) : null,
      discretion: row.discretion != null ? Number(row.discretion) : null,
      comfort: row.comfort != null ? Number(row.comfort) : null,
      status: String(row.status),
      createdAt: String(row.created_at),
    };
  });
}


/* ============================================================
   Cached reads

   Every page on this site renders dynamically — the age gate reads a cookie in
   the root layout, which opts the whole tree out of static rendering — so the
   `revalidate` values on individual pages never applied. Until the gate is
   restructured, the way to stop paying for a database round trip on every
   request is to cache at this layer instead.

   These are the slow-moving reads. Each carries a tag so an admin save can
   drop it immediately rather than waiting the window out.
============================================================ */

export const getActiveLocations = unstable_cache(getActiveLocations_uncached, ['getActiveLocations'], { revalidate: 3600, tags: ['locations'] });

export const getActivePricingPlans = unstable_cache(getActivePricingPlans_uncached, ['getActivePricingPlans'], { revalidate: 3600, tags: ['pricing'] });

export const getActiveDiscounts = unstable_cache(getActiveDiscounts_uncached, ['getActiveDiscounts'], { revalidate: 300, tags: ['discounts'] });

export const getFaqItems = unstable_cache(getFaqItems_uncached, ['getFaqItems'], { revalidate: 3600, tags: ['faq'] });

export const getServiceBySlug = (slug: string) =>
  unstable_cache(getServiceBySlug_uncached, ['getServiceBySlug'], { revalidate: 3600, tags: ['services'] })(slug);
