interface Props {
  locale?: string;
}

const T: Record<string, {
  heading: string;
  subtitle: string;
  dailyDiscount: string;
  dailyDiscountDesc: string;
  loyalty: string;
  loyaltyDesc: string;
  convenience: string;
  convenienceDesc: string;
  notifications: string;
  notificationsDesc: string;
  cta: string;
}> = {
  cs: {
    heading: 'Výhody rezervace přes Telegram',
    subtitle: 'Stálí klienti, kteří rezervují přes našeho Telegram bota, získávají exkluzivní výhody.',
    dailyDiscount: 'Denní sleva 200 Kč',
    dailyDiscountDesc: 'Každý den náhodně vybereme jednu rezervaci přes Telegram a klient získá slevu 200 Kč. Stačí rezervovat — šance je automatická.',
    loyalty: 'Každá 5. návštěva = sleva 500 Kč',
    loyaltyDesc: 'Věrnostní program počítá vaše návštěvy automaticky. Každou 5. návštěvu získáte slevu 500 Kč.',
    convenience: 'Rezervace 24/7',
    convenienceDesc: 'Rezervujte kdykoliv z telefonu — bot vám ukáže volné termíny, ceny a potvrdí rezervaci okamžitě.',
    notifications: 'Upozornění na volné termíny',
    notificationsDesc: 'Když se uvolní místo u vaší oblíbené dívky, dostanete notifikaci jako první.',
    cta: 'Otevřít Telegram bota',
  },
  en: {
    heading: 'Benefits of booking via Telegram',
    subtitle: 'Regular clients who book through our Telegram bot enjoy exclusive perks.',
    dailyDiscount: 'Daily 200 CZK discount',
    dailyDiscountDesc: 'Every day we randomly select one Telegram booking and the client gets 200 CZK off. Just book — the chance is automatic.',
    loyalty: 'Every 5th visit = 500 CZK off',
    loyaltyDesc: 'Our loyalty program tracks your visits automatically. Every 5th visit you get 500 CZK discount.',
    convenience: 'Book 24/7',
    convenienceDesc: 'Book anytime from your phone — the bot shows available slots, prices and confirms your booking instantly.',
    notifications: 'Free slot alerts',
    notificationsDesc: 'When a slot opens with your favourite companion, you get notified first.',
    cta: 'Open Telegram bot',
  },
  de: {
    heading: 'Vorteile der Buchung über Telegram',
    subtitle: 'Stammkunden, die über unseren Telegram-Bot buchen, genießen exklusive Vorteile.',
    dailyDiscount: 'Täglicher Rabatt 200 CZK',
    dailyDiscountDesc: 'Jeden Tag wählen wir zufällig eine Telegram-Buchung aus und der Kunde erhält 200 CZK Rabatt. Einfach buchen — die Chance ist automatisch.',
    loyalty: 'Jeder 5. Besuch = 500 CZK Rabatt',
    loyaltyDesc: 'Unser Treueprogramm zählt Ihre Besuche automatisch. Bei jedem 5. Besuch erhalten Sie 500 CZK Rabatt.',
    convenience: 'Buchen Sie 24/7',
    convenienceDesc: 'Buchen Sie jederzeit von Ihrem Telefon — der Bot zeigt verfügbare Termine, Preise und bestätigt sofort.',
    notifications: 'Benachrichtigung bei freien Terminen',
    notificationsDesc: 'Wenn ein Termin bei Ihrer Lieblingsbegleiterin frei wird, werden Sie als Erste/r benachrichtigt.',
    cta: 'Telegram-Bot öffnen',
  },
  uk: {
    heading: 'Переваги бронювання через Telegram',
    subtitle: 'Постійні клієнти, які бронюють через нашого Telegram-бота, отримують ексклюзивні переваги.',
    dailyDiscount: 'Щоденна знижка 200 CZK',
    dailyDiscountDesc: 'Щодня ми випадково обираємо одне бронювання через Telegram, і клієнт отримує знижку 200 CZK. Просто бронюйте — шанс автоматичний.',
    loyalty: 'Кожен 5-й візит = знижка 500 CZK',
    loyaltyDesc: 'Програма лояльності автоматично враховує ваші візити. Кожен 5-й візит — знижка 500 CZK.',
    convenience: 'Бронювання 24/7',
    convenienceDesc: 'Бронюйте будь-коли з телефону — бот покаже вільні слоти, ціни та підтвердить бронювання миттєво.',
    notifications: 'Сповіщення про вільні місця',
    notificationsDesc: 'Коли звільниться місце у вашої улюбленої дівчини, ви отримаєте повідомлення першими.',
    cta: 'Відкрити Telegram-бота',
  },
};

export default function TelegramBotBenefits({ locale = 'cs' }: Props) {
  const L = T[locale] ?? T.en;

  const benefits = [
    { icon: '🎉', title: L.dailyDiscount, desc: L.dailyDiscountDesc },
    { icon: '⭐', title: L.loyalty, desc: L.loyaltyDesc },
    { icon: '⏰', title: L.convenience, desc: L.convenienceDesc },
    { icon: '🔔', title: L.notifications, desc: L.notificationsDesc },
  ];

  return (
    <div style={{ marginTop: '48px' }}>
      <h2 className="section-h2" style={{ fontSize: '28px', marginBottom: '8px' }}>
        {L.heading}
      </h2>
      <p style={{ color: 'var(--muted)', marginBottom: '24px', fontSize: '15px' }}>
        {L.subtitle}
      </p>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: '16px',
      }}>
        {benefits.map((b, i) => (
          <div key={i} style={{
            background: 'var(--card-bg, rgba(255,255,255,0.03))',
            border: '1px solid var(--border, rgba(255,255,255,0.08))',
            borderRadius: '12px',
            padding: '20px',
          }}>
            <div style={{ fontSize: '28px', marginBottom: '8px' }}>{b.icon}</div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '6px', color: 'var(--text)' }}>
              {b.title}
            </h3>
            <p style={{ fontSize: '14px', color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
              {b.desc}
            </p>
          </div>
        ))}
      </div>

      <div style={{ marginTop: '20px', textAlign: 'center' }}>
        <a
          href="https://t.me/studioflow3_bot"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" /></svg>
          {L.cta}
        </a>
      </div>
    </div>
  );
}
