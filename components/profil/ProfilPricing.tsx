import { Link } from '@/i18n/navigation';

interface PricingPlan {
  id: unknown;
  duration: unknown;
  price: unknown;
  is_popular: unknown;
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

  return (
    <div className="profile-mini-block">
      <div className="profile-mini-label-row">
        <span className="profile-mini-label">{LABEL[locale] ?? 'Pricing'}</span>
        <Link href="/cenik" className="profile-mini-action">{LINK[locale] ?? 'Full pricing'} →</Link>
      </div>
      <div className="profile-mini-chips">
        {plans.map((p) => {
          const pop = Boolean(p.is_popular);
          const price = Number(p.price).toLocaleString(locale === 'cs' ? 'cs-CZ' : 'en-GB');
          return (
            <span key={String(p.id)} className={`mini-chip mini-chip-pricing${pop ? ' mini-chip-pricing-pop' : ''}`}>
              <span className="mini-chip-dur">{String(p.duration)} min</span>
              <span className="mini-chip-price">{price} {cur}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
