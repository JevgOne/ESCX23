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

  return (
    <div className="profile-mini-block">
      <div className="profile-mini-label-row">
        <span className="profile-mini-label">{LABEL[locale] ?? 'Pricing'}</span>
        <Link href="/cenik" className="profile-mini-action">{LINK[locale] ?? 'Full pricing'} →</Link>
      </div>
      <div className="pricing-rows">
        {plans.map((p) => {
          const pop = Boolean(p.is_popular);
          const price = Number(p.price).toLocaleString(locale === 'cs' ? 'cs-CZ' : 'en-GB');
          const title = String(p[titleKey] ?? p.title_en ?? '');
          return (
            <div key={String(p.id)} className={`pricing-row${pop ? ' pricing-row-pop' : ''}`}>
              <span className="pricing-row-dur">{String(p.duration)} min</span>
              {title && <span className="pricing-row-name">{title}</span>}
              <span className="pricing-row-dots" />
              <span className="pricing-row-price">{price} {cur}</span>
              {pop && <span className="pricing-row-star">★</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
