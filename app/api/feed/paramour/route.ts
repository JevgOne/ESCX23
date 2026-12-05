import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Paramour field mappings
const HAIR_MAP: Record<string, string> = {
  blond: 'blonde', blonde: 'blonde', tmavé: 'dark', dark: 'dark',
  hnědé: 'brown', brown: 'brown', zrzavé: 'red', red: 'red',
  černé: 'dark', black: 'dark',
};
const EYE_MAP: Record<string, string> = {
  modré: 'blue', blue: 'blue', hnědé: 'brown', brown: 'brown',
  zelené: 'green', green: 'green', 'šedo-zelené': 'hazel', hazel: 'hazel',
  šedé: 'grey', grey: 'grey', gray: 'grey',
};
const ETHNICITY_MAP: Record<string, string> = {
  caucasian: 'caucasian', european: 'caucasian', czech: 'caucasian',
  black: 'black', african: 'black', asian: 'asian',
  latina: 'latina', mixed: 'mixed',
};
const NATIONALITY_MAP: Record<string, string> = {
  česká: 'czech', český: 'czech', czech: 'czech',
  slovenská: 'slovak', slovenka: 'slovak', slovak: 'slovak',
  ukrajinská: 'ukrainian', ukrainian: 'ukrainian',
  ruská: 'russian', russian: 'russian',
  polská: 'polish', polish: 'polish',
  rumunská: 'romanian', romanian: 'romanian',
  kolumbijská: 'colombian', colombian: 'colombian',
  brazilská: 'brazilian', brazilian: 'brazilian',
};
const DAY_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function mapTattoo(percentage: number | null): string {
  if (!percentage || percentage === 0) return 'no';
  if (percentage <= 30) return 'discreet';
  return 'yes';
}

function mapPiercing(val: number | null): string {
  if (!val || val === 0) return 'no';
  return 'yes';
}

function mapGirlType(girlType: string | null): { meeting_type: string; incall_type: string; outcall_type: string } {
  switch (girlType) {
    case 'escort_only': return { meeting_type: 'outcall', incall_type: 'no', outcall_type: 'hotel_home' };
    case 'both': return { meeting_type: 'both', incall_type: 'apartment', outcall_type: 'hotel_home' };
    default: return { meeting_type: 'incall', incall_type: 'apartment', outcall_type: 'no' };
  }
}

function mapLanguages(raw: string | null): string[] {
  if (!raw) return ['cs:native'];
  try {
    const langs = JSON.parse(raw) as string[];
    return langs.map((l, i) => {
      const code = l.toLowerCase().trim();
      if (i === 0 || code === 'cs') return `${code}:native`;
      return `${code}:fluent`;
    });
  } catch {
    return ['cs:native'];
  }
}

function displayTime(t: string): string {
  const h = parseInt(t.substring(0, 2), 10);
  if (h >= 24) {
    return `${String(h - 24).padStart(2, '0')}${t.substring(2)}`;
  }
  return t.substring(0, 5);
}

export async function GET() {
  try {
    // Fetch all active girls
    const girlsRes = await db.execute(
      `SELECT id, slug, name, age, height, weight, bust, bust_natural,
              hair, eyes, ethnicity, nationality, languages, bio_cs, bio, description_cs,
              tattoo_percentage, piercing, girl_type, phone, email, location
       FROM girls WHERE status = 'active' ORDER BY id`
    );

    const girlIds = girlsRes.rows.map(g => Number(g.id));
    if (girlIds.length === 0) {
      return NextResponse.json({ profiles: [] });
    }

    // Fetch photos, schedules, services, pricing in parallel
    const placeholders = girlIds.map(() => '?').join(',');

    const [photosRes, schedulesRes, girlServicesRes, servicesRes, pricingRes, locationsRes] = await Promise.all([
      db.execute({
        sql: `SELECT girl_id, url FROM girl_photos
              WHERE girl_id IN (${placeholders})
              ORDER BY girl_id, is_primary DESC, display_order ASC`,
        args: girlIds,
      }),
      db.execute({
        sql: `SELECT gs.girl_id, gs.day_of_week, gs.start_time, gs.end_time, gs.is_active
              FROM girl_schedules gs
              INNER JOIN (
                SELECT girl_id, day_of_week, MAX(COALESCE(effective_from, '0000-00-00')) as max_ef
                FROM girl_schedules WHERE is_active = 1 GROUP BY girl_id, day_of_week
              ) latest ON gs.girl_id = latest.girl_id
                AND gs.day_of_week = latest.day_of_week
                AND COALESCE(gs.effective_from, '0000-00-00') = latest.max_ef
              WHERE gs.girl_id IN (${placeholders}) AND gs.is_active = 1
              ORDER BY gs.girl_id, gs.day_of_week`,
        args: girlIds,
      }),
      db.execute({
        sql: `SELECT girl_id, service_id, is_included, extra_price
              FROM girl_services WHERE girl_id IN (${placeholders})`,
        args: girlIds,
      }),
      db.execute(`SELECT id, slug FROM services ORDER BY id`),
      db.execute(`SELECT duration, price FROM pricing_plans WHERE is_active = 1 ORDER BY duration`),
      db.execute({
        sql: `SELECT gs.girl_id, l.city, l.district
              FROM girl_schedules gs
              JOIN locations l ON l.id = gs.location_id
              WHERE gs.girl_id IN (${placeholders}) AND gs.location_id IS NOT NULL
              LIMIT ${girlIds.length}`,
        args: girlIds,
      }),
    ]);

    // Build lookup maps
    const photoMap = new Map<number, string[]>();
    for (const p of photosRes.rows) {
      const gid = Number(p.girl_id);
      if (!photoMap.has(gid)) photoMap.set(gid, []);
      photoMap.get(gid)!.push(String(p.url));
    }

    const scheduleMap = new Map<number, Array<{ day: number; start: string; end: string }>>();
    for (const s of schedulesRes.rows) {
      const gid = Number(s.girl_id);
      if (!scheduleMap.has(gid)) scheduleMap.set(gid, []);
      scheduleMap.get(gid)!.push({
        day: Number(s.day_of_week),
        start: String(s.start_time),
        end: String(s.end_time),
      });
    }

    const serviceSlugMap = new Map<number, string>();
    for (const s of servicesRes.rows) {
      serviceSlugMap.set(Number(s.id), String(s.slug));
    }

    const girlServiceMap = new Map<number, Record<string, { mode: string; price?: number; on_request?: boolean }>>();
    for (const gs of girlServicesRes.rows) {
      const gid = Number(gs.girl_id);
      if (!girlServiceMap.has(gid)) girlServiceMap.set(gid, {});
      const slug = serviceSlugMap.get(Number(gs.service_id));
      if (slug) {
        const isIncluded = Number(gs.is_included) === 1;
        const entry: { mode: string; price?: number; on_request?: boolean } = { mode: isIncluded ? 'included' : 'extra' };
        if (!isIncluded) {
          if (gs.extra_price != null && Number(gs.extra_price) > 0) {
            entry.price = Number(gs.extra_price);
          } else {
            entry.on_request = true;
          }
        }
        girlServiceMap.get(gid)![slug] = entry;
      }
    }

    // Build rates from pricing plans (same for all girls)
    const rates: Record<string, Record<string, number>> = { incall: {} };
    for (const p of pricingRes.rows) {
      const dur = Number(p.duration);
      const key = dur >= 60 ? `${dur / 60}h` : `${dur}m`;
      rates.incall[key] = Number(p.price);
    }

    const locationMap = new Map<number, { city: string; district: string | null }>();
    for (const l of locationsRes.rows) {
      const gid = Number(l.girl_id);
      if (!locationMap.has(gid)) {
        locationMap.set(gid, { city: String(l.city), district: l.district ? String(l.district) : null });
      }
    }

    // Build profiles
    const profiles = girlsRes.rows.map(g => {
      const gid = Number(g.id);
      const loc = locationMap.get(gid);
      const { meeting_type, incall_type, outcall_type } = mapGirlType(g.girl_type ? String(g.girl_type) : null);

      // Hours
      const hours: Record<string, { mode: string; open?: string; close?: string }> = {};
      const schedule = scheduleMap.get(gid) || [];
      for (let d = 0; d < 7; d++) {
        const dayName = DAY_NAMES[d];
        const entry = schedule.find(s => s.day === d);
        if (entry) {
          hours[dayName] = { mode: 'hours', open: displayTime(entry.start), close: displayTime(entry.end) };
        } else {
          hours[dayName] = { mode: 'closed' };
        }
      }

      const profile: Record<string, unknown> = {
        external_id: String(g.slug),
        title_name: String(g.name),
        age: Number(g.age),
        country: 'Czech Republic',
        city: loc?.city || 'Praha',
        ...(( loc?.district || g.location) && { city_part: loc?.district || String(g.location) }),
        description: String(g.bio_cs || g.description_cs || g.bio || ''),
        profile_type: 'female',
        service_type: 'escort',
        ...(g.nationality && NATIONALITY_MAP[String(g.nationality).toLowerCase()] && { nationality: NATIONALITY_MAP[String(g.nationality).toLowerCase()] }),
        ...(g.ethnicity && { ethnicity: ETHNICITY_MAP[String(g.ethnicity).toLowerCase()] || String(g.ethnicity).toLowerCase() }),
        ...(g.height && { height: Number(g.height) }),
        ...(g.weight && { weight: Number(g.weight) }),
        ...(g.hair && { hair_color: HAIR_MAP[String(g.hair).toLowerCase()] || String(g.hair).toLowerCase() }),
        ...(g.eyes && { eye_color: EYE_MAP[String(g.eyes).toLowerCase()] || String(g.eyes).toLowerCase() }),
        ...(g.bust && { breast_size: String(g.bust) }),
        breast_type: g.bust_natural != null && Number(g.bust_natural) === 0 ? 'silicone' : 'natural',
        tattoo: mapTattoo(g.tattoo_percentage != null ? Number(g.tattoo_percentage) : null),
        piercing: mapPiercing(g.piercing != null ? Number(g.piercing) : null),
        languages: mapLanguages(g.languages ? String(g.languages) : null),
        meeting_type,
        meeting_with: ['men', 'couples'],
        incall_type,
        outcall_type,
        ...(g.phone && { phone: String(g.phone) }),
        website_url: `https://www.lovelygirls.cz/cs/profil/${g.slug}`,
        rates: { currency: 'CZK', ...rates },
        services: girlServiceMap.get(gid) || {},
        hours,
        photos: photoMap.get(gid) || [],
      };

      return profile;
    });

    return NextResponse.json({ profiles }, {
      headers: {
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
  } catch (err) {
    console.error('Paramour feed error:', err);
    return NextResponse.json({ error: 'Feed generation failed' }, { status: 500 });
  }
}
