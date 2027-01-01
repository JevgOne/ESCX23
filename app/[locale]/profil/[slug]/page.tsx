import { setRequestLocale, getTranslations } from 'next-intl/server';
import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import { applyDBOverride } from '@/lib/seo/db-override';
import { getPathname } from '@/i18n/navigation';
import {
  getGirlBySlug,
  getPhotosForGirl,
  getReviewsForGirl,
  getReviewStatsForGirl,
  getActivePricingPlans,
  getAllServices,
  getGirlServices,
  getGirlScheduleForToday,
  getGirlVideos,
  getGirlWeeklySchedule,
  wasGirlSlugRemoved,
  girlHasShiftOnDate,
  type ServiceRow,
} from '@/lib/queries';
import { photoUrl, photoUrlOriginal, photoUrlOg } from '@/lib/photoUrl';
import { getCurrentUser } from '@/lib/auth';
import { profilePersonJsonLd, breadcrumbListJsonLd } from '@/lib/seo/jsonld';
import { getProfileCanonical, getProfileAlternates, ogLocale, localeHref } from '@/lib/seo/meta';
import ProfilHero from '@/components/profil/ProfilHero';
import ProfilDetails from '@/components/profil/ProfilDetails';
import ProfilGallery from '@/components/profil/ProfilGallery';
import ProfilServices from '@/components/profil/ProfilServices';
import ProfilReviews from '@/components/profil/ProfilReviews';
import ProfilStickyCta from '@/components/profil/ProfilStickyCta';
import VipGate from '@/components/profil/VipGate';
import SimilarGirls from '@/components/profil/SimilarGirls';
import BlogTeaser from '@/components/blog/BlogTeaser';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import TelegramPromoPopup from '@/components/profil/TelegramPromoPopup';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface Props {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ media?: string }>;
}

/** Localized title suffix per locale. */
const PROFILE_TITLE_SUFFIX: Record<string, (name: string, age: number) => string> = {
  cs: (n, a) => `${n}, ${a} — Společnice Praha`,
  en: (n, a) => `${n}, ${a} — Companion Prague`,
  de: (n, a) => `${n}, ${a} — Begleiterin Prag`,
  uk: (n, a) => `${n}, ${a} — Супутниця Прага`,
};

/** Fallback description when no localized text is available. */
const PROFILE_FALLBACK_DESC: Record<string, (name: string, age: number) => string> = {
  cs: (n, a) => `${n}, ${a} let — ověřená společnice v Praze. Diskrétní apartmán, transparentní ceny. LovelyGirls Praha.`,
  en: (n, a) => `${n}, ${a} years old, verified companion in Prague. Discreet apartment, transparent pricing. LovelyGirls Prague.`,
  de: (n, a) => `${n}, ${a} Jahre alt, verifizierte Begleiterin in Prag. Diskretes Apartment, transparente Preise.`,
  uk: (n, a) => `${n}, ${a} років, перевірена супутниця у Празі. Дискретні апартаменти, прозорі ціни.`,
};

const PROFILE_ESCORT_DESC: Record<string, (name: string, age: number) => string> = {
  cs: (n, a) => `${n}, ${a} let — escort společnice v Praze. Přijede k vám do hotelu nebo bytu. Diskrétní setkání, transparentní ceny.`,
  en: (n, a) => `${n}, ${a} — escort companion in Prague. Comes to your hotel or apartment. Discreet meetings, transparent pricing.`,
  de: (n, a) => `${n}, ${a} — Escort-Begleiterin in Prag. Kommt zu Ihrem Hotel oder Apartment. Diskrete Treffen, transparente Preise.`,
  uk: (n, a) => `${n}, ${a} — ескорт-супутниця у Празі. Приїде до вашого готелю або квартири. Дискретні зустрічі, прозорі ціни.`,
};

/** Pick first non-empty localized field with priority chain: meta_desc → og_desc → description → fallback locale → bio. */
function pickLocalizedText(
  girl: Record<string, unknown>,
  locale: string,
  fields: ('meta_description' | 'og_description' | 'description')[],
  fallbackLocales: string[] = ['en'],
): string {
  const allLocales = [locale, ...fallbackLocales];
  for (const loc of allLocales) {
    for (const field of fields) {
      const val = girl[`${field}_${loc}`];
      if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    }
  }
  const bio = girl.bio;
  if (typeof bio === 'string' && bio.trim().length > 0) return bio.trim();
  return '';
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, locale } = await params;
  let girl;
  try {
    girl = await getGirlBySlug(slug);
  } catch {
    return {};
  }
  if (!girl) return {};
  const name = String(girl.name ?? '');
  const age = Number(girl.age ?? 0);
  const girlRec = girl as unknown as Record<string, unknown>;

  // Title — admin override → localized pattern "Anetta, 19 — Společnice Praha"
  const titleFn = PROFILE_TITLE_SUFFIX[locale] ?? PROFILE_TITLE_SUFFIX.en;
  const customTitle = (girlRec[`meta_title_${locale}`] as string | null | undefined)
    ?? (girlRec[`meta_title_en`] as string | null | undefined);
  const localizedTitle = (customTitle && customTitle.trim()) || titleFn(name, age);

  // Meta description — chain: meta_description_{loc} → og_description_{loc} → description_{loc} → EN fallback → bio → generic
  const metaDescRaw = pickLocalizedText(girlRec, locale, ['meta_description', 'og_description', 'description']);
  const girlType = String(girlRec.girl_type ?? 'apartment');
  const fallbackFn = girlType === 'escort_only'
    ? (PROFILE_ESCORT_DESC[locale] ?? PROFILE_ESCORT_DESC.en)
    : (PROFILE_FALLBACK_DESC[locale] ?? PROFILE_FALLBACK_DESC.en);
  const metaDesc = metaDescRaw
    ? metaDescRaw.substring(0, 160)
    : fallbackFn(name, age);

  // OG description — priority: og_description_{loc} → meta_description_{loc} → description_{loc} → EN fallback → bio → generic
  const ogDescRaw = pickLocalizedText(girlRec, locale, ['og_description', 'meta_description', 'description']);
  const ogDesc = ogDescRaw ? ogDescRaw.substring(0, 200) : metaDesc;

  // OG title — admin override → same as page title
  const customOgTitle = (girlRec[`og_title_${locale}`] as string | null | undefined)
    ?? (girlRec[`og_title_en`] as string | null | undefined);
  const ogTitle = (customOgTitle && customOgTitle.trim()) || localizedTitle;

  const canonical = getProfileCanonical(locale, slug);
  const languages = getProfileAlternates(slug);
  const status = String(girl.status ?? 'active');

  // Primary photo for OG image
  const photos = await getPhotosForGirl(Number(girl.id)).catch(() => []);
  const primaryPhoto = photos.find((p) => p.is_primary) ?? photos[0];
  const primaryPhotoUrl = primaryPhoto?.url ? photoUrlOg(String(primaryPhoto.url)) : null;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.lovelygirls.cz';
  const ogFallback = `${siteUrl}/${locale}/profil/${slug}/opengraph-image`;

  return applyDBOverride(`/${locale}/profil/${slug}`, {
    // Same double-brand as the service pages: the girls' meta titles already
    // end in "| LovelyGirls" and the root template appended it again.
    title: { absolute: localizedTitle },
    description: metaDesc,
    alternates: {
      canonical,
      languages,
    },
    openGraph: {
      title: ogTitle,
      description: ogDesc,
      url: canonical,
      type: 'profile',
      locale: ogLocale(locale),
      images: primaryPhotoUrl
        ? [{ url: primaryPhotoUrl, width: 800, height: 1067, alt: `${name}, ${age}` }]
        : [{ url: ogFallback, width: 1200, height: 630, alt: `${name} — LovelyGirls` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description: ogDesc,
      images: primaryPhotoUrl ? [primaryPhotoUrl] : [ogFallback],
    },
    robots:
      status !== 'active'
        ? { index: false, follow: false }
        // de/uk profiles fall back to EN content — near-duplicates that Google
        // refuses to index anyway. Mark them noindex to keep the index clean.
        : locale === 'de' || locale === 'uk'
          ? { index: false, follow: true }
          : { index: true, follow: true },
  });

}

export default async function ProfilPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const sp = await searchParams;
  const activeMedia = sp.media === 'video' ? 'video' as const : 'photo' as const;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: 'profil' });

  const [girlRaw, currentUser] = await Promise.all([
    getGirlBySlug(slug).catch(() => null),
    getCurrentUser().catch(() => null),
  ]);

  const [girl, photos, reviews, reviewStats, plans, allServices, girlServiceIds, todaySchedule, videos, weekSchedule] = await Promise.all([
    Promise.resolve(girlRaw),
    girlRaw ? getPhotosForGirl(Number(girlRaw.id)).catch(() => []) : Promise.resolve([]),
    girlRaw ? getReviewsForGirl(Number(girlRaw.id), 6).catch(() => []) : Promise.resolve([]),
    girlRaw ? getReviewStatsForGirl(Number(girlRaw.id)).catch(() => ({ count: 0, avg: 0, buckets: [0, 0, 0, 0, 0], recommendPct: null })) : Promise.resolve({ count: 0, avg: 0, buckets: [0, 0, 0, 0, 0], recommendPct: null }),
    getActivePricingPlans().catch(() => []),
    getAllServices().catch(() => []),
    girlRaw ? getGirlServices(Number(girlRaw.id)).catch(() => [] as number[]) : Promise.resolve([] as number[]),
    girlRaw ? getGirlScheduleForToday(Number(girlRaw.id)).catch(() => ({ shiftFrom: null, shiftTo: null, status: 'off' as const, scheduleLocation: null, scheduleLocationSlug: null, scheduleAddress: null, isEscortToday: false })) : Promise.resolve({ shiftFrom: null, shiftTo: null, status: 'off' as const, scheduleLocation: null, scheduleLocationSlug: null, scheduleAddress: null, isEscortToday: false }),
    girlRaw ? getGirlVideos(Number(girlRaw.id)).catch(() => []) : Promise.resolve([]),
    girlRaw ? getGirlWeeklySchedule(Number(girlRaw.id)).catch(() => []) : Promise.resolve([]),
  ]);
  // Check if girl has a shift tomorrow (for pricing visibility)
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const hasTomorrowShift = girlRaw ? await girlHasShiftOnDate(Number(girlRaw.id), tomorrow).catch(() => false) : false;

  // Only show services the girl actually offers (basic auto-included + extras she checked)
  const services = allServices.filter((s) => girlServiceIds.includes(Number(s.id)));

  if (!girl) {
    // Deleted/archived profiles keep getting crawled long after they're gone — send
    // those old URLs to the girls listing instead of 404ing. Unknown slugs (typos,
    // never-existed) still 404 as before, or every bad URL would end up indexed as a
    // "real" redirect. permanentRedirect() throws, so it must stay outside any
    // try/catch that could swallow it.
    if (await wasGirlSlugRemoved(slug)) {
      permanentRedirect(getPathname({ href: '/divky', locale }));
    }
    notFound();
  }

  const girlVip = Boolean((girl as Record<string, unknown>).vip);
  const isMember = currentUser?.role === 'admin' || currentUser?.role === 'manager' || currentUser?.role === 'girl';
  if (girlVip && !isMember) {
    return (
      <main>
        <div className="container" style={{ paddingTop: '80px', paddingBottom: '80px' }}>
          <VipGate girlName={String(girl.name ?? '')} locale={locale} />
        </div>
      </main>
    );
  }

  // Show pricing only if girl has a shift today or tomorrow
  const hasTodayShift = todaySchedule.shiftFrom !== null;
  const showPricing = hasTodayShift || hasTomorrowShift;

  const isPaused = String((girl as Record<string, unknown>).status ?? '') === 'inactive';
  const badgeType = String((girl as Record<string, unknown>).badge_type ?? '');
  const girlIsNew = (() => {
    const g = girl as Record<string, unknown>;
    const createdAt = g.created_at ? new Date(String(g.created_at)).getTime() : 0;
    const isRecent = createdAt > 0 && Date.now() - createdAt < 14 * 24 * 60 * 60 * 1000;
    if (badgeType === 'new') return isRecent;
    if (Number(g.is_new) !== 1) return false;
    return isRecent || !g.created_at;
  })();

  // The summary must agree with the reviews actually listed below it, so both come
  // from the reviews table; girls.rating / girls.reviews_count lag until the cron runs.
  const totalReviews = reviewStats.count;
  const avgRating = reviewStats.avg;
  const girlWithStats = { ...(girl as Record<string, unknown>), rating: avgRating, reviews_count: totalReviews };

  type PhotoRow = { url: unknown; is_primary: unknown; id: unknown };
  type ReviewRow = { id: unknown; rating: unknown; content: unknown; author_name: unknown; created_at: unknown };
  type PlanRow = {
    id: unknown; duration: unknown; price: unknown; is_popular: unknown;
    title_cs: unknown; title_en: unknown; title_de: unknown; title_uk: unknown;
  };
  type GirlRow = {
    id: unknown; name: unknown; age: unknown; height: unknown; weight: unknown; bust: unknown;
    waist?: unknown; hips?: unknown; eyes: unknown; hair: unknown; location: unknown;
    rating: unknown; reviews_count: unknown;
    phone: unknown; bio?: unknown; description_cs?: unknown; description_en?: unknown;
    description_de?: unknown; description_uk?: unknown; verified?: unknown; created_at?: unknown;
    tattoo_percentage?: unknown; tattoo_description?: unknown; piercing?: unknown;
    bust_natural?: unknown; languages?: unknown; hashtags?: unknown;
  };

  const photoTyped = photos as unknown as PhotoRow[];
  const reviewTyped = reviews as unknown as ReviewRow[];
  const planTyped = plans as unknown as PlanRow[];
  const minPrice = todaySchedule.isEscortToday
    ? 4000
    : (planTyped.length > 0 ? Math.min(...planTyped.map(p => Number(p.price))) : null);
  const girlTyped = girlWithStats as unknown as GirlRow;
  const servicesTyped = services as ServiceRow[];

  const labels = {
    verified: t('verified'),
    bioLabel: t('bio_label'),
    heightLabel: t('height_label'),
    weightLabel: t('weight_label'),
    bustLabel: t('bust_label'),
    eyesLabel: t('eyes_label'),
    hairLabel: t('hair_label'),
    tattooLabel: t('body_art.tattoo'),
    piercingLabel: t('body_art.piercing'),
    tattooNone: t('body_art.tattoo_levels.none'),
    piercingNone: t('body_art.piercing_levels.none'),
    tattooLevels: {
      discreet: t('body_art.tattoo_levels.discreet'),
      visible: t('body_art.tattoo_levels.visible'),
      significant: t('body_art.tattoo_levels.significant'),
      full: t('body_art.tattoo_levels.full'),
    },
    piercingLevels: {
      ears: t('body_art.piercing_levels.ears'),
      multiple: t('body_art.piercing_levels.multiple'),
      body: t('body_art.piercing_levels.body'),
    },
    ctaWhatsapp: t('cta.whatsapp'),
    ctaTelegram: t('cta.telegram'),
    ctaCall: t('cta.call'),
    tabMiry: t('tabs.miry'),
    tabVzhled: t('tabs.vzhled'),
    tabSluzby: t('tabs.sluzby'),
    styl_h: t('styl_h'),
    styl_sub: t('styl_sub'),
    styl_note: t('styl_note', { name: String(girl.name ?? '') }),
    kde_h: t('kde_h'),
    kde_sub: t('kde_sub'),
    kde_address_note: t('kde_address_note'),
    jazyky_h: t('jazyky_h'),
    experience_h: t('experience_h'),
    experience_col_programy: t('experience_col_programy'),
    experience_col_spolecenske: t('experience_col_spolecenske'),
    experience_col_privatni: t('experience_col_privatni'),
    lang_level_native: t('lang_level_native'),
    lang_level_fluent: t('lang_level_fluent'),
    lang_level_basic: t('lang_level_basic'),
    acc: {
      section_miry: t('acc.section_miry'),
      section_vzhled: t('acc.section_vzhled'),
      section_sluzby: t('acc.section_sluzby'),
      height: t('acc.height'),
      weight: t('acc.weight'),
      bust: t('acc.bust'),
      waist: t('acc.waist'),
      hips: t('acc.hips'),
      bust_natural: t('acc.bust_natural'),
      bust_implant: t('acc.bust_implant'),
      eyes: t('acc.eyes'),
      hair: t('acc.hair'),
      tattoo: t('acc.tattoo'),
      piercing: t('acc.piercing'),
      yes: t('acc.yes'),
      no: t('acc.no'),
    },
  };

  const personSchema = profilePersonJsonLd(
    girlWithStats as unknown as Parameters<typeof profilePersonJsonLd>[0],
    photoTyped as unknown as Parameters<typeof profilePersonJsonLd>[1],
    reviewTyped as unknown as Parameters<typeof profilePersonJsonLd>[2],
    locale
  );

  const girlsLabel = locale === 'cs' ? 'Dívky' : locale === 'de' ? 'Mädchen' : locale === 'uk' ? 'Дівчата' : 'Girls';

  const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.lovelygirls.cz';
  const localePrefix = locale === 'en' ? '' : `/${locale}`;
  const profileSegment = { en: 'girl', cs: 'divka', de: 'maedchen', uk: 'divchyna' }[locale] ?? 'girl';
  const divkyTranslated = locale === 'en' ? 'girls' : locale === 'de' ? 'maedchen' : locale === 'uk' ? 'divchata' : 'divky';
  const breadcrumbSchema = breadcrumbListJsonLd([
    { name: girlsLabel, url: `${BASE}${localePrefix}/${divkyTranslated}` },
    { name: String(girl.name ?? ''), url: `${BASE}${localePrefix}/${profileSegment}/${slug}` },
  ]);

  return (
    <main>
      {(() => {
        const pp = photos.find((p: Record<string, unknown>) => p.is_primary) ?? photos[0];
        const ppUrl = pp?.url ? photoUrl(String(pp.url), 420) : null;
        return ppUrl ? <link rel="preload" as="image" href={ppUrl} fetchPriority="high" /> : null;
      })()}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(personSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <Breadcrumbs
        items={[
          { label: girlsLabel, href: localeHref(locale, "/divky") },
          { label: String(girl.name ?? '') },
        ]}
        locale={locale}
      />
      {isPaused && (
        <div className="profil-paused-banner">
          {locale === 'cs'
            ? 'Tato společnice je momentálně nedostupná. Sledujte rozvrh nebo nás kontaktujte.'
            : locale === 'de'
              ? 'Diese Begleiterin ist derzeit nicht verfügbar. Bitte beachten Sie den Zeitplan oder kontaktieren Sie uns.'
              : locale === 'uk'
                ? 'Ця супутниця наразі недоступна. Слідкуйте за розкладом або зв\'яжіться з нами.'
                : 'This companion is temporarily unavailable. Please check the schedule or contact us.'}
        </div>
      )}
      <div className={`profile-shell${isPaused ? ' profile-shell-paused' : ''}`}>
        <div className="container">
          <div className="profile-grid">
            <ProfilHero
              girl={girlTyped}
              photos={photoTyped}
              verifiedLabel={labels.verified}
              locale={locale}
              activeMedia={activeMedia}
              slug={slug}
              shiftFrom={todaySchedule.shiftFrom}
              shiftTo={todaySchedule.shiftTo}
              shiftStatus={todaySchedule.status}
              scheduleLocation={todaySchedule.scheduleLocation}
              scheduleLocationSlug={todaySchedule.scheduleLocationSlug}
              scheduleAddress={todaySchedule.scheduleAddress}
              isNew={girlIsNew}
              isVip={girlVip}
              badgeType={badgeType || null}
              topServices={servicesTyped.map((s) => {
                const key = `name_${locale}` as keyof typeof s;
                return { name: String(s[key] ?? s.name_en ?? s.slug ?? ''), category: String(s.category ?? 'basic'), slug: String(s.slug ?? '') };
              }).filter((s) => s.name)}
              subtitle={(() => {
                const g = girl as unknown as Record<string, unknown>;
                const key = `subtitle_${locale}`;
                const val = g[key] ?? g.subtitle_en ?? null;
                return val ? String(val) : null;
              })()}
              bio={(() => {
                const g = girl as unknown as Record<string, unknown>;
                if (locale === 'cs') return String(g.description_cs ?? g.bio ?? '');
                if (locale === 'de') return String(g.description_de ?? g.description_en ?? g.bio ?? '');
                if (locale === 'uk') return String(g.description_uk ?? g.description_en ?? g.bio ?? '');
                return String(g.description_en ?? g.bio ?? '');
              })()}
              personalMessage={(() => {
                const g = girl as unknown as Record<string, unknown>;
                return g.personal_message ? String(g.personal_message) : null;
              })()}
              voiceUrl={(() => {
                const g = girl as unknown as Record<string, unknown>;
                return g.voice_url ? String(g.voice_url) : null;
              })()}
              stylH={labels.styl_h}
              stylSub={labels.styl_sub}
              stylNote={labels.styl_note}
              styleWardrobe={(() => {
                const g = girl as unknown as Record<string, unknown>;
                return g.style_wardrobe ? String(g.style_wardrobe) : null;
              })()}
              videos={videos.filter((v) => v.vimeo_id).map((v) => ({ id: v.id, vimeo_id: v.vimeo_id, url: v.url }))}
              girlType={String((girl as unknown as Record<string, unknown>).girl_type ?? 'apartment')}
              isEscortToday={todaySchedule.isEscortToday}
            />
            <ProfilDetails
              girl={girlTyped}
              locale={locale}
              labels={labels}
              shiftFrom={todaySchedule.shiftFrom}
              shiftTo={todaySchedule.shiftTo}
              shiftStatus={todaySchedule.status}
              services={servicesTyped}
              plans={planTyped as { id: unknown; duration: unknown; price: unknown; is_popular?: unknown }[]}
              altDistricts={[]}
              scheduleLocation={todaySchedule.scheduleLocation}
              scheduleLocationSlug={todaySchedule.scheduleLocationSlug}
              scheduleAddress={todaySchedule.scheduleAddress}
              isEscortToday={todaySchedule.isEscortToday}
              primaryPhotoUrl={(() => {
                const primary = photoTyped.find((p) => p.is_primary) ?? photoTyped[0];
                return primary?.url ? String(primary.url) : null;
              })()}
              personalMessage={(() => {
                const g = girl as unknown as Record<string, unknown>;
                return g.personal_message ? String(g.personal_message) : null;
              })()}
              voiceUrl={(() => {
                const g = girl as unknown as Record<string, unknown>;
                return g.voice_url ? String(g.voice_url) : null;
              })()}
              styleWardrobe={(() => {
                const g = girl as unknown as Record<string, unknown>;
                return g.style_wardrobe ? String(g.style_wardrobe) : null;
              })()}
              subtitle={(() => {
                const g = girl as unknown as Record<string, unknown>;
                const key = `subtitle_${locale}`;
                const val = g[key] ?? g.subtitle_en ?? null;
                return val ? String(val) : null;
              })()}
              weekSchedule={weekSchedule}
              showPricing={showPricing}
            />
            <div className="profile-right-extra">
              <ProfilReviews
                reviews={reviewTyped}
                totalCount={totalReviews}
                girlSlug={slug}
                heading={t('reviews.h2')}
                showAllLabel={t('reviews.show_all', { count: totalReviews })}
                locale={locale}
                avgRating={avgRating}
                buckets={reviewStats.buckets}
                recommendPct={reviewStats.recommendPct}
                girlName={String(girl.name ?? '')}
                girlPhoto={(() => {
                  const primary = photoTyped.find((p) => p.is_primary) ?? photoTyped[0];
                  return primary?.url ? photoUrl(String(primary.url), 88) : null;
                })()}
              />
              <SimilarGirls currentSlug={slug} locale={locale} />
            </div>
          </div>
        </div>
      </div>

      <BlogTeaser locale={locale} limit={3} />

      <ProfilStickyCta
        girl={girl as unknown as { name: unknown; age: unknown; phone: unknown; location?: unknown }}
        labels={{ ctaWhatsapp: labels.ctaWhatsapp, ctaTelegram: labels.ctaTelegram, ctaCall: labels.ctaCall }}
        shiftFrom={todaySchedule.shiftFrom}
        shiftTo={todaySchedule.shiftTo}
        shiftStatus={todaySchedule.status}
        locale={locale}
        scheduleLocation={todaySchedule.scheduleLocation}
        girlType={String((girl as unknown as Record<string, unknown>).girl_type ?? 'apartment')}
        minPrice={minPrice}
        isEscortToday={todaySchedule.isEscortToday}
      />
      <TelegramPromoPopup locale={locale} />
    </main>
  );
}
