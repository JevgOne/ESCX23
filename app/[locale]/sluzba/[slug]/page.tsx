import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { applyDBOverride } from '@/lib/seo/db-override';
import { getCanonicalUrl, getAlternates, ogLocale, localeHref } from '@/lib/seo/meta';
import { buildOgImages } from '@/lib/seo/og';
import { getServiceBySlug, getRelatedServices, getGirlsForService } from '@/lib/queries';
import { Link } from '@/i18n/navigation';
import GirlCardGrid from '@/components/girl/GirlCardGrid';
import BlogTeaser from '@/components/blog/BlogTeaser';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import { breadcrumbListJsonLd } from '@/lib/seo/jsonld';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface Props {
  params: Promise<{ locale: string; slug: string }>;
}

function localizedField(row: Record<string, unknown>, base: string, locale: string): string {
  return (row[`${base}_${locale}`] as string | null | undefined)
    ?? (row[`${base}_en`] as string | null | undefined)
    ?? (row[base] as string | null | undefined)
    ?? '';
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  try {
    const svc = await getServiceBySlug(slug);
    if (!svc) return {};
    const row = svc as unknown as Record<string, unknown>;
    const title = localizedField(row, 'seo_title', locale) || localizedField(row, 'name', locale);
    const description = localizedField(row, 'seo_description', locale) || localizedField(row, 'description', locale);
    const routePath = `/sluzba/${slug}`;
    const canonical = getCanonicalUrl(locale, routePath);
    const ogImages = await buildOgImages(`sluzba-${slug}`, locale, routePath, title);

    return applyDBOverride(`/${locale}/sluzba/${slug}`, {
      // absolute: seo_title already ends in "| LovelyGirls", and the root
      // template appends "· LovelyGirls" to anything that is not absolute.
      title: { absolute: title },
      description,
      alternates: {
        canonical,
        languages: getAlternates(routePath),
      },
      openGraph: {
        images: ogImages,
        title,
        description,
        url: canonical,
        locale: ogLocale(locale),
      },
      robots:
        locale === 'de' || locale === 'uk'
          ? { index: false, follow: true }
          : { index: true, follow: true },
    });
  } catch {
    return {};
  }
}

export default async function ServicePage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  let svc: Awaited<ReturnType<typeof getServiceBySlug>>;
  try {
    svc = await getServiceBySlug(slug);
  } catch {
    notFound();
  }
  if (!svc) notFound();

  const row = svc as unknown as Record<string, unknown>;
  const name = localizedField(row, 'name', locale);
  const description = localizedField(row, 'description', locale);
  const content = localizedField(row, 'content', locale);

  let related: Awaited<ReturnType<typeof getRelatedServices>> = [];
  let allGirls: Awaited<ReturnType<typeof getGirlsForService>> = [];
  try {
    [related, allGirls] = await Promise.all([
      getRelatedServices(slug, svc.category, 6),
      getGirlsForService(slug),
    ]);
  } catch (e) {
    console.error('[sluzba] DB error for', slug, e);
  }

  const labelByCat: Record<string, Record<string, string>> = {
    basic: { cs: 'V ceně', en: 'Included', de: 'Inklusive', uk: 'У ціні' },
    oral: { cs: 'Domluva', en: 'On request', de: 'Anfrage', uk: 'Домовленість' },
    special: { cs: 'Domluva', en: 'On request', de: 'Anfrage', uk: 'Домовленість' },
    massage: { cs: 'Příplatek', en: 'Extra', de: 'Aufpreis', uk: 'Доплата' },
    extras: { cs: 'Příplatek', en: 'Extra', de: 'Aufpreis', uk: 'Доплата' },
    types: { cs: 'Příplatek', en: 'Extra', de: 'Aufpreis', uk: 'Доплата' },
  };
  const badge = labelByCat[svc.category]?.[locale as 'cs' | 'en' | 'de' | 'uk'] ?? '';

  const iconByCat: Record<string, string> = {
    basic: '♥', oral: '✦', special: '✺', massage: '❋', extras: '◆', types: '✧',
  };
  const icon = iconByCat[svc.category] ?? '◆';

  const backLabel =
    locale === 'cs' ? 'Zpět na dívky'
    : locale === 'de' ? 'Zurück zu Mädchen'
    : locale === 'uk' ? 'Назад'
    : 'Back';

  const girlsLabel =
    locale === 'cs' ? 'Společnice nabízející tuto službu'
    : locale === 'de' ? 'Begleiterinnen mit diesem Service'
    : locale === 'uk' ? 'Супутниці з цією послугою'
    : 'Companions offering this service';

  const companionsWord =
    locale === 'cs' ? 'dívek'
    : locale === 'de' ? 'Begleiterinnen'
    : locale === 'uk' ? 'дівчат'
    : 'companions';

  const relatedLabel =
    locale === 'cs' ? 'Podobné služby'
    : locale === 'de' ? 'Ähnliche Leistungen'
    : locale === 'uk' ? 'Подібні послуги'
    : 'Related services';

  const servicesLabel = locale === 'cs' ? 'Služby' : locale === 'de' ? 'Leistungen' : locale === 'uk' ? 'Послуги' : 'Services';

  const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.lovelygirls.cz';
  const canonical = getCanonicalUrl(locale, `/sluzba/${slug}`);

  const breadcrumbSchema = breadcrumbListJsonLd([
    { name: servicesLabel, url: getCanonicalUrl(locale, '/cenik') },
    { name, url: canonical },
  ]);

  const serviceSchema = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name,
    description: description || undefined,
    url: canonical,
    provider: { '@id': `${BASE}/#business` },
    areaServed: { '@type': 'City', name: 'Prague' },
    ...(allGirls.length > 0 ? {
      offers: {
        '@type': 'Offer',
        availability: 'https://schema.org/InStock',
        itemOffered: {
          '@type': 'Service',
          name,
        },
      },
    } : {}),
  };

  const availLabel =
    locale === 'cs' ? 'Dostupné u'
    : locale === 'de' ? 'Verfügbar bei'
    : locale === 'uk' ? 'Доступно у'
    : 'Available with';

  const bookLabel =
    locale === 'cs' ? 'Zobrazit rozvrh'
    : locale === 'de' ? 'Zeitplan anzeigen'
    : locale === 'uk' ? 'Переглянути розклад'
    : 'View schedule';

  const pricingLabel =
    locale === 'cs' ? 'Zobrazit ceník'
    : locale === 'de' ? 'Preise anzeigen'
    : locale === 'uk' ? 'Переглянути ціни'
    : 'View pricing';

  return (
    <main className="service-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceSchema) }}
      />
      <Breadcrumbs
        items={[
          { label: servicesLabel, href: localeHref(locale, "/cenik") },
          { label: name },
        ]}
        locale={locale}
      />
      <section style={{
        padding: '56px 0 48px',
        background: 'linear-gradient(180deg, rgba(28,20,32,0.95) 0%, rgba(14,10,14,0.85) 100%)',
        borderBottom: '1px solid var(--color-line)',
        borderTop: '3px solid var(--color-coral)',
        position: 'relative',
      }}>
        <div className="container">
          <div style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 40,
            flexWrap: 'wrap',
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span className={`service-hero-badge service-hero-badge-${svc.category}`}>{badge}</span>
              <h1 style={{
                fontFamily: 'var(--font-display)',
                fontSize: 'clamp(36px, 5vw, 56px)',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                lineHeight: 1.05,
                margin: '16px 0',
              }}>{name}</h1>
              {description && <p style={{
                fontSize: 17,
                color: 'var(--color-text-muted)',
                lineHeight: 1.65,
                maxWidth: 560,
                marginBottom: 28,
              }}>{description}</p>}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <Link href="/rozvrh" className="btn btn-pink btn-lg">{bookLabel}</Link>
                <Link href="/cenik" className="btn btn-ghost btn-lg">{pricingLabel}</Link>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 24, flexShrink: 0 }}>
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '20px 28px',
                background: 'var(--color-bg-card)',
                border: '1px solid var(--color-line)',
                borderRadius: 16,
                minWidth: 100,
              }}>
                <span style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 32,
                  fontWeight: 700,
                  lineHeight: 1.2,
                  color: 'var(--color-coral)',
                }}>{allGirls.length}</span>
                <span style={{
                  fontSize: 12,
                  color: 'var(--color-text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  fontWeight: 600,
                  marginTop: 4,
                }}>{companionsWord}</span>
              </div>
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '20px 28px',
                background: 'var(--color-bg-card)',
                border: '1px solid var(--color-line)',
                borderRadius: 16,
                minWidth: 100,
              }}>
                <span style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 32,
                  fontWeight: 700,
                  lineHeight: 1.2,
                  color: 'var(--color-coral)',
                }}>{icon}</span>
                <span style={{
                  fontSize: 12,
                  color: 'var(--color-text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  fontWeight: 600,
                  marginTop: 4,
                }}>{badge}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {content && (
        <section className="service-content section">
          <div className="container container-narrow">
            <article
              className="service-prose"
              dangerouslySetInnerHTML={{ __html: content.replace(/\n/g, '<br>') }}
            />
          </div>
        </section>
      )}

      <section className="service-girls section">
        <div className="container">
          <div className="section-head">
            <div className="section-eyebrow">— {availLabel}</div>
            <h2 className="section-h2">{allGirls.length} {companionsWord}</h2>
          </div>
          <GirlCardGrid girls={allGirls} priorityCount={4} />
        </div>
      </section>

      {related.length > 0 && (
        <section className="service-related section">
          <div className="container">
            <div className="section-head">
              <div className="section-eyebrow">— {relatedLabel}</div>
            </div>
            <div className="service-related-row">
              {related.map((r) => {
                const relRow = r as unknown as Record<string, unknown>;
                return (
                  <Link
                    key={r.id}
                    href={{ pathname: '/sluzba/[slug]' as any, params: { slug: String(r.slug) } }}
                    className="service-related-chip"
                  >
                    {iconByCat[r.category] ?? '◆'} {localizedField(relRow, 'name', locale)}
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <BlogTeaser locale={locale} limit={3} />
    </main>
  );
}
