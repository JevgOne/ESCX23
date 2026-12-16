/**
 * Permanent discount offers — always shown regardless of DB discounts.
 * Monthly promo code auto-generates based on current month.
 */

interface Props {
  locale?: string;
}

/** Generate monthly promo code: LOVELY + month abbreviation + last 2 digits of year */
function getMonthlyPromoCode(): string {
  const now = new Date();
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const month = months[now.getMonth()];
  const year = String(now.getFullYear()).slice(-2);
  return `LOVELY${month}${year}`;
}

const WA_NUMBER = '420734332131';

interface Discount {
  icon: string;
  title: Record<string, string>;
  amount: string;
  desc: Record<string, string>;
  promoCode?: string;
  telegramOnly?: boolean;
  cta: 'whatsapp' | 'telegram';
}

const DISCOUNTS: Discount[] = [
  {
    icon: '🎀',
    title: {
      cs: 'První návštěva',
      en: 'First visit',
      de: 'Erster Besuch',
      uk: 'Перший візит',
    },
    amount: '200 Kč',
    desc: {
      cs: 'Sleva 200 Kč na první návštěvu. Použijte promo kód při rezervaci.',
      en: '200 CZK off your first visit. Use the promo code when booking.',
      de: '200 CZK Rabatt beim ersten Besuch. Verwenden Sie den Promo-Code bei der Buchung.',
      uk: 'Знижка 200 CZK на перший візит. Використайте промокод при бронюванні.',
    },
    promoCode: '', // filled dynamically
    cta: 'whatsapp',
  },
  {
    icon: '🎂',
    title: {
      cs: 'Narozeninová sleva',
      en: 'Birthday discount',
      de: 'Geburtstagsrabatt',
      uk: 'Знижка на день народження',
    },
    amount: '500 Kč',
    desc: {
      cs: 'Oslavte s námi! Sleva 500 Kč v den vašich narozenin (±3 dny). Stačí zmínit při rezervaci.',
      en: 'Celebrate with us! 500 CZK off on your birthday (±3 days). Just mention it when booking.',
      de: 'Feiern Sie mit uns! 500 CZK Rabatt an Ihrem Geburtstag (±3 Tage). Erwähnen Sie es bei der Buchung.',
      uk: 'Святкуйте з нами! Знижка 500 CZK у день народження (±3 дні). Просто згадайте при бронюванні.',
    },
    cta: 'whatsapp',
  },
  {
    icon: '⭐',
    title: {
      cs: 'Každá 5. návštěva',
      en: 'Every 5th visit',
      de: 'Jeder 5. Besuch',
      uk: 'Кожен 5-й візит',
    },
    amount: '500 Kč',
    desc: {
      cs: 'Věrnostní sleva 500 Kč na každou 5. návštěvu. Počítá se automaticky při rezervaci přes Telegram.',
      en: 'Loyalty discount of 500 CZK on every 5th visit. Counted automatically when booking via Telegram.',
      de: 'Treuerabatt von 500 CZK bei jedem 5. Besuch. Wird automatisch bei Telegram-Buchung gezählt.',
      uk: 'Знижка лояльності 500 CZK на кожен 5-й візит. Рахується автоматично при бронюванні через Telegram.',
    },
    telegramOnly: true,
    cta: 'telegram',
  },
  {
    icon: '🎉',
    title: {
      cs: 'Denní náhodná sleva',
      en: 'Daily random discount',
      de: 'Täglicher Zufallsrabatt',
      uk: 'Щоденна випадкова знижка',
    },
    amount: '200 Kč',
    desc: {
      cs: 'Každý den náhodně vybereme jednu rezervaci přes Telegram — šťastlivec získá 200 Kč slevu.',
      en: 'Every day we randomly pick one Telegram booking — the lucky client gets 200 CZK off.',
      de: 'Jeden Tag wählen wir zufällig eine Telegram-Buchung — der Gewinner erhält 200 CZK Rabatt.',
      uk: 'Щодня ми випадково обираємо одне бронювання через Telegram — щасливець отримує знижку 200 CZK.',
    },
    telegramOnly: true,
    cta: 'telegram',
  },
];

const TG_LABEL: Record<string, string> = {
  cs: 'Pouze přes Telegram',
  en: 'Telegram only',
  de: 'Nur über Telegram',
  uk: 'Тільки через Telegram',
};

const CTA_WA: Record<string, string> = {
  cs: 'Rezervovat přes WhatsApp',
  en: 'Book via WhatsApp',
  de: 'Über WhatsApp buchen',
  uk: 'Бронювати через WhatsApp',
};

const CTA_TG: Record<string, string> = {
  cs: 'Rezervovat přes Telegram',
  en: 'Book via Telegram',
  de: 'Über Telegram buchen',
  uk: 'Бронювати через Telegram',
};

const PROMO_LABEL: Record<string, string> = {
  cs: 'Promo kód',
  en: 'Promo code',
  de: 'Promo-Code',
  uk: 'Промокод',
};

export default function PermanentDiscounts({ locale = 'cs' }: Props) {
  const promoCode = getMonthlyPromoCode();

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
      gap: '16px',
    }}>
      {DISCOUNTS.map((d, i) => {
        const title = d.title[locale] ?? d.title.en;
        const desc = d.desc[locale] ?? d.desc.en;
        const waMsg = `Dobrý den, chtěl bych uplatnit slevu „${title}"${d.promoCode !== undefined ? ` (kód: ${promoCode})` : ''}.`;

        return (
          <div key={i} style={{
            background: 'var(--card-bg, rgba(255,255,255,0.03))',
            border: '1px solid var(--border, rgba(255,255,255,0.08))',
            borderRadius: '12px',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '32px' }}>{d.icon}</span>
              {d.telegramOnly && (
                <span style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  color: '#229ED9',
                  background: 'rgba(34,158,217,0.12)',
                  padding: '3px 8px',
                  borderRadius: '4px',
                }}>
                  {TG_LABEL[locale] ?? TG_LABEL.en}
                </span>
              )}
            </div>

            <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: 'var(--text)' }}>
              {title}
            </h3>

            <div style={{
              fontSize: '28px',
              fontWeight: 800,
              color: 'var(--accent, #E8657D)',
            }}>
              {d.amount.split(' ')[0]}{' '}
              <span style={{ fontSize: '16px', fontWeight: 500, opacity: 0.7 }}>
                {d.amount.split(' ').slice(1).join(' ')}
              </span>
            </div>

            <p style={{ fontSize: '14px', color: 'var(--muted)', lineHeight: 1.5, margin: 0, flex: 1 }}>
              {desc}
            </p>

            {d.promoCode !== undefined && (
              <div style={{
                background: 'rgba(232,101,125,0.1)',
                border: '1px dashed rgba(232,101,125,0.4)',
                borderRadius: '8px',
                padding: '10px 14px',
                textAlign: 'center',
              }}>
                <div style={{ fontSize: '11px', color: 'var(--muted)', marginBottom: '4px' }}>
                  {PROMO_LABEL[locale] ?? PROMO_LABEL.en}
                </div>
                <div style={{
                  fontSize: '18px',
                  fontWeight: 700,
                  fontFamily: 'monospace',
                  letterSpacing: '2px',
                  color: 'var(--accent, #E8657D)',
                }}>
                  {promoCode}
                </div>
              </div>
            )}

            {d.cta === 'whatsapp' && (
              <a
                href={`https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(waMsg)}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  marginTop: 'auto',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#fff',
                  background: '#25D366',
                  textDecoration: 'none',
                  transition: 'opacity 0.2s',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.625.846 5.059 2.284 7.034L.789 23.492a.5.5 0 00.611.611l4.458-1.495A11.952 11.952 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-2.387 0-4.591-.835-6.32-2.226l-.44-.362-3.26 1.093 1.093-3.26-.362-.44A9.956 9.956 0 012 12C2 6.486 6.486 2 12 2s10 4.486 10 10-4.486 10-10 10z"/></svg>
                WhatsApp
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}
