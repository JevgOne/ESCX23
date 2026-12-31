/**
 * Promo banner — Telegram booking with daily 200 CZK discount chance.
 * Uses Telegram blue to stand out from the site's coral/dark palette.
 */

const TEXTS: Record<string, string> = {
  cs: 'Rezervujte přes Telegram — denní slevy, věrnostní program a mnoho dalších výhod!',
  en: 'Book via Telegram — daily discounts, loyalty rewards and many more perks!',
  de: 'Buchen Sie über Telegram — tägliche Rabatte, Treueprogramm und viele weitere Vorteile!',
  uk: 'Бронюйте через Telegram — щоденні знижки, програма лояльності та багато інших переваг!',
};

export default function TelegramPromoBanner({ locale }: { locale: string }) {
  const text = TEXTS[locale] ?? TEXTS.cs;

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        margin: '8px 20px 20px',
      }}
    >
      <a
        href="https://t.me/lovelygirls_prague"
        target="_blank"
        rel="noopener noreferrer"
        style={{
          background: 'rgba(34,158,217,0.1)',
          border: '1px solid rgba(34,158,217,0.25)',
          padding: '8px 18px',
          borderRadius: '20px',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          textDecoration: 'none',
          transition: 'background 0.2s',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8l-1.57 7.4c-.12.54-.43.67-.87.42l-2.4-1.77-1.16 1.12c-.13.13-.24.24-.49.24l.17-2.44 4.44-4.01c.19-.17-.04-.27-.3-.1l-5.5 3.46-2.37-.74c-.51-.16-.52-.51.11-.76l9.26-3.57c.43-.16.8.1.66.75z" fill="#229ED9"/>
        </svg>
        <span
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'rgba(255,255,255,0.8)',
            lineHeight: 1.3,
          }}
        >
          {text}
        </span>
      </a>
    </div>
  );
}
