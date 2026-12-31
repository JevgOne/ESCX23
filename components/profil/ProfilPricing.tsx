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
  girlName?: string;
  phone?: string | null;
  isEscortToday?: boolean;
}

const LABEL: Record<string, string> = { cs: 'Ceník', en: 'Pricing', de: 'Preise', uk: 'Ціни' };
const CUR: Record<string, string> = { cs: 'Kč', en: 'CZK', de: 'CZK', uk: 'CZK' };
const LINK: Record<string, string> = {
  cs: 'Kompletní ceník',
  en: 'Full pricing',
  de: 'Alle Preise',
  uk: 'Повний прайс',
};

const WA_MSG: Record<string, (name: string, title: string, dur: string) => string> = {
  cs: (name, title, dur) => `Dobrý den, mám zájem o ${name} — program ${title} (${dur} minut).`,
  en: (name, title, dur) => `Hello, I'm interested in ${name} — ${title} program (${dur} min).`,
  de: (name, title, dur) => `Guten Tag, ich interessiere mich für ${name} — Programm ${title} (${dur} Min).`,
  uk: (name, title, dur) => `Доброго дня, мене цікавить ${name} — програма ${title} (${dur} хв).`,
};

const WA_ESCORT_MSG: Record<string, (name: string) => string> = {
  cs: (name) => `Dobrý den, mám zájem o escort s ${name}.`,
  en: (name) => `Hello, I'm interested in escort with ${name}.`,
  de: (name) => `Guten Tag, ich interessiere mich für Escort mit ${name}.`,
  uk: (name) => `Доброго дня, мене цікавить ескорт з ${name}.`,
};

const ESCORT_PLANS = [
  { dur: '60', price: 4000 },
  { dur: '90', price: 5500 },
  { dur: '120', price: 7500 },
  { dur: '180', price: 10000 },
];

const ESCORT_TRANSPORT: Record<string, string> = {
  cs: '+ 500 Kč doprava',
  en: '+ 500 CZK transport',
  de: '+ 500 CZK Transport',
  uk: '+ 500 CZK транспорт',
};

const ESCORT_NOTE: Record<string, string> = {
  cs: 'Cena zahrnuje dopravu k vám. Min. doba = 60 minut.',
  en: 'Price includes travel to you. Min. duration = 60 min.',
  de: 'Preis inkl. Anfahrt. Min. Dauer = 60 Min.',
  uk: 'Ціна включає проїзд. Мін. тривалість = 60 хв.',
};

const WA_SVG = `M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z`;
const TG_SVG = `m9.78 18.65.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.24 3.64 11.95c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.27 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z`;

export default function ProfilPricing({ plans, locale, girlName, phone, isEscortToday = false }: ProfilPricingProps) {
  const cur = CUR[locale] ?? 'CZK';
  const titleKey = `title_${locale}` as keyof PricingPlan;
  const FALLBACK_PHONE = '420734332131';
  const rawPhone = phone ?? null;
  const waPhone = rawPhone ? rawPhone.replace(/\s+/g, '').replace(/^\+/, '') : FALLBACK_PHONE;
  const tgHandle = rawPhone ? rawPhone.replace(/\s+/g, '') : null;
  const tgFallback = 'https://t.me/lovelygirls_prague';

  if (isEscortToday) {
    return (
      <div className="profile-mini-block">
        <div className="profile-mini-label-row">
          <span className="profile-mini-label">{LABEL[locale] ?? 'Pricing'} — Escort</span>
          <Link href="/cenik" className="profile-mini-action">{LINK[locale] ?? 'Full pricing'} →</Link>
        </div>
        <div className="pricing-rows">
          {ESCORT_PLANS.map((ep) => {
            const price = ep.price.toLocaleString(locale === 'cs' ? 'cs-CZ' : 'en-GB');
            const waMsg = girlName
              ? (WA_ESCORT_MSG[locale] ?? WA_ESCORT_MSG.en)(girlName)
              : null;
            const waUrl = waMsg
              ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`
              : null;
            const tgUrl = tgHandle && waMsg
              ? `https://t.me/${tgHandle}?text=${encodeURIComponent(waMsg)}`
              : tgFallback;
            return (
              <div key={ep.dur} className={`pricing-row${ep.dur === '60' ? ' pricing-row-pop' : ''}`}>
                <span className="pricing-row-dur">{ep.dur} min</span>
                <span className="pricing-row-dots" />
                <span className="pricing-row-price">{price} {cur}</span>
                {ep.dur === '60' && <span className="pricing-row-star">★</span>}
                <span className="pricing-row-ctas">
                  {waUrl && (
                    <a href={waUrl} target="_blank" rel="noopener noreferrer" className="pricing-row-book pricing-row-wa-btn" aria-label="WhatsApp">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d={WA_SVG} /></svg>
                      <span className="pricing-row-cta-label">WhatsApp</span>
                    </a>
                  )}
                  <a href={tgUrl} target="_blank" rel="noopener noreferrer" className="pricing-row-book pricing-row-tg-btn" aria-label="Telegram">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d={TG_SVG} /></svg>
                    <span className="pricing-row-cta-label">Telegram</span>
                  </a>
                </span>
              </div>
            );
          })}
        </div>
        <div className="escort-pricing-transport">{ESCORT_TRANSPORT[locale] ?? ESCORT_TRANSPORT.en}</div>
        <div className="escort-pricing-note">{ESCORT_NOTE[locale] ?? ESCORT_NOTE.en}</div>
      </div>
    );
  }

  if (plans.length === 0) return null;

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
          const dur = String(p.duration);

          const waMsg = girlName
            ? (WA_MSG[locale] ?? WA_MSG.en)(girlName, title || `${dur} min`, dur)
            : null;
          const waUrl = waMsg
            ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`
            : null;
          const tgUrl = tgHandle && waMsg
            ? `https://t.me/${tgHandle}?text=${encodeURIComponent(waMsg)}`
            : tgFallback;

          return (
            <div key={String(p.id)} className={`pricing-row${pop ? ' pricing-row-pop' : ''}`}>
              <span className="pricing-row-dur">{dur} min</span>
              {title && <span className="pricing-row-name">{title}</span>}
              <span className="pricing-row-dots" />
              <span className="pricing-row-price">{price} {cur}</span>
              {pop && <span className="pricing-row-star">★</span>}
              <span className="pricing-row-ctas">
                {waUrl && (
                  <a href={waUrl} target="_blank" rel="noopener noreferrer" className="pricing-row-book pricing-row-wa-btn" aria-label="WhatsApp">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d={WA_SVG} /></svg>
                    <span className="pricing-row-cta-label">WhatsApp</span>
                  </a>
                )}
                <a href={tgUrl} target="_blank" rel="noopener noreferrer" className="pricing-row-book pricing-row-tg-btn" aria-label="Telegram">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d={TG_SVG} /></svg>
                  <span className="pricing-row-cta-label">Telegram</span>
                </a>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
