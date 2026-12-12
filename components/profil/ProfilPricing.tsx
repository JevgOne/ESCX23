import { Link } from '@/i18n/navigation';

interface PricingPlan {
  id: unknown;
  duration: unknown;
  price: unknown;
  is_popular: unknown;
  title_cs?: unknown;
  title_en?: unknown;
  title_de?: unknown;
  title_uk?: unknown;
}

interface ProfilPricingProps {
  plans: PricingPlan[];
  locale: string;
}

const LABEL: Record<string, string> = { cs: 'Ceník', en: 'Pricing', de: 'Preise', uk: 'Ціни' };
const CUR: Record<string, string> = { cs: 'Kč', en: 'CZK', de: 'CZK', uk: 'CZK' };
const LINK: Record<string, string> = {
  cs: 'Kompletní ceník',
  en: 'Full pricing',
  de: 'Alle Preise',
  uk: 'Повний прайс',
};

export default function ProfilPricing({ plans, locale }: ProfilPricingProps) {
  if (plans.length === 0) return null;
  const cur = CUR[locale] ?? 'CZK';

  const titleKey = `title_${locale}` as keyof PricingPlan;
  const POP_BADGE: Record<string, string> = { cs: '★ Oblíbený', en: '★ Popular', de: '★ Beliebt', uk: '★ Популярний' };

  return (
    <div className="profile-mini-block profile-pricing-block">
      <div className="profile-mini-label-row">
        <span className="profile-mini-label">{LABEL[locale] ?? 'Pricing'}</span>
        <Link href="/cenik" className="profile-mini-action">{LINK[locale] ?? 'Full pricing'} →</Link>
      </div>
      <div className="pricing-grid">
        {plans.map((p) => {
          const pop = Boolean(p.is_popular);
          const price = Number(p.price).toLocaleString(locale === 'cs' ? 'cs-CZ' : 'en-GB');
          const title = String(p[titleKey] ?? p.title_en ?? '');
          return (
            <div key={String(p.id)} className={`pricing-card${pop ? ' pricing-card-pop' : ''}`}>
              {pop && <span className="pricing-card-badge">{POP_BADGE[locale] ?? '★ Popular'}</span>}
              <span className="pricing-card-dur">{String(p.duration)} min</span>
              {title && <span className="pricing-card-name">{title}</span>}
              <span className="pricing-card-price">{price} {cur}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
