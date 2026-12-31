'use client';

import { useState, useEffect, useCallback } from 'react';

const PRESET_MSG: Record<string, string> = {
  cs: 'Dobrý den, jsem stálý klient a mám zájem o telegram bota',
  en: 'Hello, I am a regular client and I am interested in the Telegram bot',
  de: 'Guten Tag, ich bin Stammkunde und interessiere mich für den Telegram-Bot',
  uk: 'Добрий день, я постійний клієнт і мене цікавить Telegram-бот',
};

const COPY = {
  badge: { cs: '★ VIP klient', en: '★ VIP Client', de: '★ VIP-Kunde', uk: '★ VIP клієнт' },
  title: { cs: 'Exkluzivní rezervace', en: 'Exclusive Booking', de: 'Exklusive Buchung', uk: 'Ексклюзивне бронювання' },
  body: {
    cs: 'Rezervujte přes Telegram — denní slevy, věrnostní program a mnoho dalších výhod pro stálé klienty!',
    en: 'Book via Telegram — daily discounts, loyalty rewards and many more perks for regular clients!',
    de: 'Buchen Sie über Telegram — tägliche Rabatte, Treueprogramm und viele weitere Vorteile für Stammkunden!',
    uk: 'Бронюйте через Telegram — щоденні знижки, програма лояльності та багато інших переваг для постійних клієнтів!',
  },
  wa: { cs: 'WhatsApp', en: 'WhatsApp', de: 'WhatsApp', uk: 'WhatsApp' },
  tg: { cs: 'Telegram', en: 'Telegram', de: 'Telegram', uk: 'Telegram' },
  note: {
    cs: 'Přednastavený text · Odpovíme obratem',
    en: 'Pre-filled message · We reply instantly',
    de: 'Vorausgefüllte Nachricht · Sofortige Antwort',
    uk: 'Готове повідомлення · Відповімо одразу',
  },
};

const WA_NUMBER = '420734332131';
const TG_HANDLE = '+420734332131';

function t<T extends Record<string, string>>(map: T, locale: string): string {
  return map[locale] ?? map.en ?? '';
}

const DISMISS_KEY = 'tg_promo_dismissed';

export default function TelegramPromoPopup({ locale = 'cs' }: { locale?: string }) {
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

  const close = useCallback(() => {
    setClosing(true);
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch {}
    setTimeout(() => setVisible(false), 320);
  }, []);

  useEffect(() => {
    try { if (localStorage.getItem(DISMISS_KEY)) return; } catch {}
    const timer = setTimeout(() => setVisible(true), 10000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [visible, close]);

  if (!visible) return null;

  const msg = PRESET_MSG[locale] ?? PRESET_MSG.en;
  const waUrl = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(msg)}`;
  const tgUrl = `https://t.me/${TG_HANDLE}?text=${encodeURIComponent(msg)}`;

  return (
    <>
      <style>{`
        @keyframes _tp-in { from { opacity:0 } to { opacity:1 } }
        @keyframes _tp-out { from { opacity:1 } to { opacity:0 } }
        @keyframes _tc-in {
          from { opacity:0; transform: translateY(16px) scale(.96) }
          to { opacity:1; transform: translateY(0) scale(1) }
        }
        @keyframes _tc-out {
          from { opacity:1; transform: translateY(0) scale(1) }
          to { opacity:0; transform: translateY(10px) scale(.97) }
        }
        @keyframes _t-glow {
          0%,100% { box-shadow: 0 0 20px rgba(41,182,246,.18), 0 0 40px rgba(41,182,246,.06) }
          50% { box-shadow: 0 0 24px rgba(41,182,246,.28), 0 0 48px rgba(41,182,246,.10) }
        }
        @keyframes _t-shimmer {
          0% { background-position: -200% center }
          100% { background-position: 200% center }
        }
        ._tp-link {
          display: flex; align-items: center; justify-content: center; gap: 10px;
          padding: 11px 16px; color: #fff; font-weight: 600; font-size: 13px;
          border-radius: 10px; text-decoration: none; transition: all .2s ease;
          letter-spacing: .01em; position: relative; overflow: hidden;
        }
        ._tp-link:hover { filter: brightness(1.1); transform: translateY(-1px) }
        ._tp-link:active { transform: translateY(0); filter: brightness(.96) }
      `}</style>

      <div
        onClick={close}
        style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(8,4,12,0.6)',
          backdropFilter: 'blur(12px) saturate(1.2)',
          WebkitBackdropFilter: 'blur(12px) saturate(1.2)',
          animation: `${closing ? '_tp-out .32s ease forwards' : '_tp-in .28s ease forwards'}`,
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'relative', width: '320px', maxWidth: 'calc(100vw - 32px)',
            background: 'linear-gradient(170deg, rgba(38,28,48,0.97) 0%, rgba(22,16,30,0.98) 100%)',
            borderRadius: '18px',
            border: '1px solid rgba(255,255,255,0.07)',
            boxShadow: '0 32px 64px rgba(0,0,0,0.5), 0 0 0 0.5px rgba(255,255,255,0.04) inset',
            overflow: 'hidden',
            animation: `${closing ? '_tc-out .32s cubic-bezier(.4,0,1,1) forwards' : '_tc-in .36s cubic-bezier(.16,1,.3,1) forwards'}`,
          }}
        >
          {/* Top decorative gradient bar */}
          <div style={{
            height: '3px',
            background: 'linear-gradient(90deg, #F27D8D 0%, #29B6F6 50%, #25D366 100%)',
            opacity: 0.7,
          }} />

          {/* Inner content */}
          <div style={{ padding: '24px 22px 20px' }}>

            {/* Close */}
            <button
              onClick={close}
              style={{
                position: 'absolute', top: '14px', right: '14px',
                width: '24px', height: '24px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.06)',
                borderRadius: '7px',
                color: 'rgba(255,255,255,0.3)',
                fontSize: '12px', cursor: 'pointer', lineHeight: 1,
                transition: 'all .15s',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = 'rgba(255,255,255,0.6)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'rgba(255,255,255,0.3)'; }}
              aria-label="Close"
            >✕</button>

            {/* Icon */}
            <div style={{
              width: '44px', height: '44px', margin: '0 auto 14px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'linear-gradient(140deg, #29B6F6 0%, #0277BD 100%)',
              borderRadius: '12px',
              animation: '_t-glow 3s ease-in-out infinite',
            }}>
              <svg viewBox="0 0 24 24" fill="#fff" width="22" height="22">
                <path d="m9.78 18.65.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.24 3.64 11.95c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.27 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
              </svg>
            </div>

            {/* Badge */}
            <div style={{
              display: 'inline-block',
              padding: '3px 10px',
              background: 'linear-gradient(90deg, rgba(242,125,141,0.12), rgba(242,125,141,0.06))',
              border: '1px solid rgba(242,125,141,0.15)',
              borderRadius: '20px',
              fontSize: '10px', fontWeight: 700, color: '#F27D8D',
              letterSpacing: '0.06em', textTransform: 'uppercase',
              marginBottom: '10px',
            }}>
              {t(COPY.badge, locale)}
            </div>

            {/* Title */}
            <h3 style={{
              fontSize: '17px', fontWeight: 700, color: '#fff',
              margin: '0 0 6px', letterSpacing: '-0.015em', lineHeight: 1.25,
              backgroundImage: 'linear-gradient(135deg, #fff 60%, rgba(41,182,246,0.7) 100%)',
              WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            }}>
              {t(COPY.title, locale)}
            </h3>

            {/* Body */}
            <p style={{
              fontSize: '12.5px', lineHeight: 1.5,
              color: 'rgba(255,255,255,0.48)',
              margin: '0 0 18px', padding: '0 2px',
            }}>
              {t(COPY.body, locale)}
            </p>

            {/* Buttons */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <a href={waUrl} target="_blank" rel="noopener noreferrer" className="_tp-link"
                style={{
                  flex: 1,
                  background: 'linear-gradient(140deg, #25D366 0%, #1EA952 100%)',
                  boxShadow: '0 2px 10px rgba(37,211,102,0.15)',
                }}>
                <svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                </svg>
                {t(COPY.wa, locale)}
              </a>
              <a href={tgUrl} target="_blank" rel="noopener noreferrer" className="_tp-link"
                style={{
                  flex: 1,
                  background: 'linear-gradient(140deg, #29B6F6 0%, #0277BD 100%)',
                  boxShadow: '0 2px 10px rgba(41,182,246,0.15)',
                }}>
                <svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15">
                  <path d="m9.78 18.65.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.24 3.64 11.95c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.27 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
                </svg>
                {t(COPY.tg, locale)}
              </a>
            </div>

            {/* Footer */}
            <p style={{
              fontSize: '10px', color: 'rgba(255,255,255,0.22)',
              margin: '12px 0 0', textAlign: 'center', letterSpacing: '0.02em',
            }}>
              {t(COPY.note, locale)}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
