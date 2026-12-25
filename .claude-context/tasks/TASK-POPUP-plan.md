# TASK: Popup pro stálé klienty — plán

**Datum:** 2026-12-16
**Zadání:** Hezký popup na webu — pro stálé klienty máme výhody + online rezervace přes Telegram bota, ať si napíšou o přístup.
**DŮLEŽITÉ:** Nejdřív na localhostu, NE na produkci.

---

## 1. KDY SE POPUP ZOBRAZÍ

### Trigger: Časový + stránkový

| Trigger | Hodnota | Důvod |
|---------|---------|-------|
| **Minimální doba na webu** | 45 sekund | Uživatel se rozkoukává, ne hned po příchodu |
| **Minimální počet stránek** | 2 | Musí prokliknout aspoň na profil/detail |
| **Scroll hloubka** | NE | Zbytečně komplikované, časový trigger stačí |
| **Opakované zobrazení** | NE — 1x za 7 dní | localStorage klíč s timestamp |
| **Po AgeGate** | ANO | Popup až po potvrzení věku (AgeGate cookie check) |

### Implementace triggeru (Client Component)

```typescript
'use client';
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'lg_promo_popup_dismissed';
const COOLDOWN_DAYS = 7;
const DELAY_MS = 45_000; // 45 sekund
const MIN_PAGES = 2;

export default function PromoPopup({ locale }: { locale: string }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Check localStorage — was dismissed recently?
    const dismissed = localStorage.getItem(STORAGE_KEY);
    if (dismissed) {
      const ts = parseInt(dismissed, 10);
      if (Date.now() - ts < COOLDOWN_DAYS * 86400000) return;
    }

    // Check page view count (increment on mount)
    const key = 'lg_page_views';
    const views = parseInt(sessionStorage.getItem(key) ?? '0', 10) + 1;
    sessionStorage.setItem(key, String(views));
    if (views < MIN_PAGES) return;

    // Delay timer
    const timer = setTimeout(() => setShow(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!show) return null;
  // ... render popup
}
```

---

## 2. OBSAH POPUPU

### Struktura

```
┌─────────────────────────────────────────┐
│  [X]                                     │  ← zavřít
│                                          │
│  ⭐ Výhody pro stálé klienty            │  ← headline
│                                          │
│  • Priority booking — přednostní         │
│    rezervace bez čekání                  │
│  • Exclusive slevy a speciální nabídky   │
│  • Online rezervace 24/7 přes            │
│    Telegram bota                         │
│  • Upozornění na nové dívky a akce       │
│                                          │
│  ┌─────────────────────────────────┐     │
│  │  📱 Rezervuj online přes        │     │  ← CTA button
│  │  Telegram                       │     │
│  └─────────────────────────────────┘     │
│                                          │
│  Napiš nám a získej přístup k online     │
│  rezervacím a věrnostnímu programu.      │
│                                          │
│  ☐ Nezobrazovat znovu                    │  ← optional checkbox
└─────────────────────────────────────────┘
```

### Lokalizace (4 jazyky)

```typescript
const T: Record<string, {
  headline: string;
  benefits: string[];
  cta: string;
  subtext: string;
  dismiss: string;
  dontShow: string;
}> = {
  cs: {
    headline: 'Výhody pro stálé klienty',
    benefits: [
      'Priority booking — přednostní rezervace',
      'Exkluzivní slevy a speciální nabídky',
      'Online rezervace 24/7 přes Telegram',
      'Upozornění na nové dívky a akce',
    ],
    cta: 'Napsat přes Telegram',
    subtext: 'Napiš nám a získej přístup k online rezervacím a věrnostnímu programu.',
    dismiss: 'Zavřít',
    dontShow: 'Nezobrazovat znovu',
  },
  en: {
    headline: 'Benefits for regular clients',
    benefits: [
      'Priority booking — no waiting',
      'Exclusive discounts and special offers',
      'Online booking 24/7 via Telegram',
      'Notifications about new girls and events',
    ],
    cta: 'Message us on Telegram',
    subtext: 'Write to us and get access to online booking and our loyalty program.',
    dismiss: 'Close',
    dontShow: 'Don\'t show again',
  },
  de: {
    headline: 'Vorteile für Stammkunden',
    benefits: [
      'Prioritäts-Buchung — kein Warten',
      'Exklusive Rabatte und Sonderangebote',
      'Online-Buchung 24/7 über Telegram',
      'Benachrichtigungen über neue Mädchen und Aktionen',
    ],
    cta: 'Schreiben Sie uns auf Telegram',
    subtext: 'Schreiben Sie uns und erhalten Sie Zugang zu Online-Buchungen und Treueprogramm.',
    dismiss: 'Schließen',
    dontShow: 'Nicht mehr anzeigen',
  },
  uk: {
    headline: 'Переваги для постійних клієнтів',
    benefits: [
      'Пріоритетне бронювання — без черги',
      'Ексклюзивні знижки та спеціальні пропозиції',
      'Онлайн бронювання 24/7 через Telegram',
      'Сповіщення про нових дівчат та акції',
    ],
    cta: 'Написати в Telegram',
    subtext: 'Напишіть нам та отримайте доступ до онлайн-бронювання та програми лояльності.',
    dismiss: 'Закрити',
    dontShow: 'Не показувати знову',
  },
};
```

---

## 3. CTA — KAM VEDE

### Varianta A: Telegram bot deep-link (DOPORUČENO)

```
https://t.me/studioflow3_bot?start=PROMO_web
```

- Klient otevře bota v Telegramu
- Bot ho uvítá a nabídne registraci
- `start=PROMO_web` — trackingový parametr pro měření konverze z popupu
- Existující bot infrastruktura, žádná nová práce

### Varianta B: WhatsApp link

```
https://wa.me/420XXXXXXXXX?text=Mám zájem o online rezervace
```

- Pro klienty bez Telegramu
- Přijde zpráva operátorce

### Varianta C: Oba (doporučeno)

Dva tlačítka:
```
[📱 Telegram]  [💬 WhatsApp]
```

Primární CTA = Telegram (větší, výraznější), sekundární = WhatsApp (menší, outline styl).

---

## 4. PREVENCE OPAKOVANÉHO ZOBRAZENÍ

### localStorage strategie

```typescript
// Při dismissu:
localStorage.setItem('lg_promo_popup_dismissed', String(Date.now()));

// Při "Nezobrazovat znovu" checkbox:
localStorage.setItem('lg_promo_popup_dismissed', 'permanent');

// Check při mount:
const dismissed = localStorage.getItem('lg_promo_popup_dismissed');
if (dismissed === 'permanent') return; // nikdy nezobrazit
if (dismissed) {
  const ts = parseInt(dismissed, 10);
  if (Date.now() - ts < 7 * 86400000) return; // 7 dní cooldown
}
```

### sessionStorage pro page count

```typescript
// Počítadlo stránek v session:
const views = parseInt(sessionStorage.getItem('lg_page_views') ?? '0', 10) + 1;
sessionStorage.setItem('lg_page_views', String(views));
```

---

## 5. MOBILE VS DESKTOP

### Desktop (>768px)

```
┌──────────────────── OVERLAY ────────────────────┐
│                                                   │
│   ┌───────────────────────────────────────┐       │
│   │  [X]                                   │       │
│   │                                        │       │
│   │   ⭐ Výhody pro stálé klienty         │       │
│   │                                        │       │
│   │   • Priority booking                   │       │
│   │   • Exkluzivní slevy                   │       │
│   │   • Online rezervace 24/7              │       │
│   │   • Upozornění na nové dívky           │       │
│   │                                        │       │
│   │   [📱 Telegram]  [💬 WhatsApp]         │       │
│   │                                        │       │
│   │   Napiš nám a získej přístup...        │       │
│   │   ☐ Nezobrazovat znovu                 │       │
│   └───────────────────────────────────────┘       │
│                                                   │
└───────────────────────────────────────────────────┘
```

- Centrovaný modal s overlay (tmavé pozadí)
- Max-width: 480px
- Border-radius: 20px
- Zavřít: X button + klik na overlay

### Mobile (<768px)

```
┌──────────────────── OVERLAY ────────────────────┐
│                                                   │
│                                                   │
│                                                   │
│   ┌───────────────────────────────────────┐       │
│   │  ⭐ Výhody pro stálé klienty  [X]     │       │
│   │                                        │       │
│   │  • Priority booking                    │       │
│   │  • Exkluzivní slevy                    │       │
│   │  • Online rezervace 24/7               │       │
│   │  • Upozornění na nové dívky            │       │
│   │                                        │       │
│   │  [📱 Telegram]  [💬 WhatsApp]          │       │
│   │                                        │       │
│   │  Napiš nám a získej přístup...         │       │
│   │  ☐ Nezobrazovat znovu                  │       │
│   └───────────────────────────────────────┘       │
└───────────────────────────────────────────────────┘
```

- Bottom sheet styl (slide-up z dola)
- Full-width, border-radius jen nahoře
- Swipe-down k zavření (nice-to-have, ne nutné pro MVP)

---

## 6. DESIGN — VIZUÁLNÍ STYL

### Barevný motiv

Stávající web používá tmavé téma s coral/gold akcenty.

```css
.promo-popup-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  animation: fadeIn 0.3s ease;
}

.promo-popup {
  background: var(--color-surface, #1a1a1f);
  border: 1px solid rgba(245, 166, 35, 0.3);
  border-radius: 20px;
  padding: 32px;
  max-width: 480px;
  width: 90%;
  position: relative;
  animation: slideUp 0.4s ease;
}

.promo-popup-headline {
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 700;
  color: #f5a623;
  margin-bottom: 16px;
}

.promo-popup-benefits li {
  padding: 6px 0;
  font-size: 14px;
  color: var(--color-text);
}

.promo-popup-benefits li::before {
  content: '✓';
  color: #f5a623;
  font-weight: 700;
  margin-right: 8px;
}

.promo-popup-cta {
  display: flex;
  gap: 10px;
  margin-top: 20px;
}

.promo-popup-btn-primary {
  flex: 1;
  background: linear-gradient(135deg, #0088cc, #0066aa);
  color: #fff;
  border: none;
  border-radius: 12px;
  padding: 14px 20px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  text-align: center;
}

.promo-popup-btn-secondary {
  flex: 1;
  background: transparent;
  color: #25D366;
  border: 1px solid rgba(37, 211, 102, 0.3);
  border-radius: 12px;
  padding: 14px 20px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  text-align: center;
}

/* Mobile bottom sheet */
@media (max-width: 768px) {
  .promo-popup-overlay {
    align-items: flex-end;
  }
  .promo-popup {
    width: 100%;
    max-width: 100%;
    border-radius: 20px 20px 0 0;
    padding: 24px 20px 32px;
    margin: 0;
  }
}
```

---

## 7. IMPLEMENTAČNÍ PLÁN

### Soubory k vytvoření/úpravě

| Soubor | Typ | Popis |
|--------|-----|-------|
| `components/PromoPopup.tsx` | NOVÝ | Client component — popup logika + UI |
| `app/[locale]/layout.tsx` | EDIT | Přidat `<PromoPopup locale={locale} />` |
| `app/globals.css` | EDIT | Přidat popup CSS (nebo inline styles) |

### Krok 1: PromoPopup component

```tsx
'use client';

import { useEffect, useState } from 'react';

const STORAGE_KEY = 'lg_promo_popup_dismissed';
const SESSION_KEY = 'lg_page_views';
const COOLDOWN_DAYS = 7;
const DELAY_MS = 45_000;
const MIN_PAGES = 2;

// ... T lokalizace objekt (viz sekce 2)

interface Props {
  locale: string;
  whatsappPhone?: string;
}

export default function PromoPopup({ locale, whatsappPhone }: Props) {
  const [show, setShow] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    // Check if already dismissed
    try {
      const dismissed = localStorage.getItem(STORAGE_KEY);
      if (dismissed === 'permanent') return;
      if (dismissed) {
        const ts = parseInt(dismissed, 10);
        if (!isNaN(ts) && Date.now() - ts < COOLDOWN_DAYS * 86400000) return;
      }
    } catch { return; } // SSR safety

    // Page view count
    const views = parseInt(sessionStorage.getItem(SESSION_KEY) ?? '0', 10) + 1;
    sessionStorage.setItem(SESSION_KEY, String(views));
    if (views < MIN_PAGES) return;

    // Delay
    const timer = setTimeout(() => setShow(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  function dismiss() {
    setShow(false);
    try {
      localStorage.setItem(STORAGE_KEY, dontShowAgain ? 'permanent' : String(Date.now()));
    } catch {}
  }

  if (!show) return null;

  const L = T[locale] ?? T.cs;
  const tgUrl = 'https://t.me/studioflow3_bot?start=PROMO_web';
  const waUrl = whatsappPhone
    ? `https://wa.me/${whatsappPhone.replace(/\s+/g, '').replace(/^\+/, '')}?text=${encodeURIComponent(L.cta)}`
    : null;

  return (
    <div className="promo-popup-overlay" onClick={dismiss}>
      <div className="promo-popup" onClick={(e) => e.stopPropagation()}>
        <button className="promo-popup-close" onClick={dismiss} aria-label={L.dismiss}>×</button>

        <h2 className="promo-popup-headline">⭐ {L.headline}</h2>

        <ul className="promo-popup-benefits">
          {L.benefits.map((b, i) => <li key={i}>{b}</li>)}
        </ul>

        <div className="promo-popup-cta">
          <a href={tgUrl} target="_blank" rel="noopener" className="promo-popup-btn-primary" onClick={dismiss}>
            📱 {L.cta}
          </a>
          {waUrl && (
            <a href={waUrl} target="_blank" rel="noopener" className="promo-popup-btn-secondary" onClick={dismiss}>
              💬 WhatsApp
            </a>
          )}
        </div>

        <p className="promo-popup-subtext">{L.subtext}</p>

        <label className="promo-popup-dontshow">
          <input type="checkbox" checked={dontShowAgain} onChange={(e) => setDontShowAgain(e.target.checked)} />
          <span>{L.dontShow}</span>
        </label>
      </div>
    </div>
  );
}
```

### Krok 2: Layout integrace

```tsx
// app/[locale]/layout.tsx — přidat pod AgeGate:
{!isProtectedArea && <PromoPopup locale={locale} whatsappPhone={process.env.NEXT_PUBLIC_PHONE ?? ''} />}
```

### Krok 3: CSS

Přidat do `globals.css` nebo jako inline styles v komponentě (viz sekce 6).

---

## 8. TESTOVÁNÍ NA LOCALHOSTU

Pro testování na localhostu snížit thresholds:
```typescript
// DEV override:
const isDev = process.env.NODE_ENV === 'development';
const DELAY_MS = isDev ? 3_000 : 45_000;    // 3s místo 45s
const MIN_PAGES = isDev ? 1 : 2;             // 1 stránka místo 2
```

Po schválení designu na localhostu vrátit produkční hodnoty.

---

## 9. EDGE CASES

| Scénář | Řešení |
|--------|--------|
| AgeGate ještě nezavřen | Popup se zobrazí až PO AgeGate (delay 45s začíná po mount, AgeGate blokuje obsah) |
| Admin/Studio stránky | `!isProtectedArea` guard v layout.tsx |
| Boti/crawlers | Client Component — SSR renderuje null, useEffect se v crawleru nespustí |
| localStorage nedostupný | try/catch, fail silently (nezobrazí popup) |
| Mobile keyboard open | Popup má `position: fixed` — nedotčen |
| Více tabů | localStorage se sdílí → dismiss v jednom tabu platí pro všechny |

---

## 10. BUDOUCÍ ROZŠÍŘENÍ (ne teď)

- **A/B testing:** Varianta s/bez popupu → měřit konverze přes Telegram
- **Dynamický obsah:** Popup s aktuální akcí / slevou
- **Personalizace:** Po přihlášení ukázat jinou nabídku
- **Exit intent:** Popup při opuštění stránky (desktop mouse leaves viewport)

---

## 11. CELKOVÝ SOUHRN

| Aspekt | Hodnota |
|--------|---------|
| Soubory | 1 nový (PromoPopup.tsx), 2 edity (layout.tsx, globals.css) |
| Typ | Client Component ('use client') |
| Trigger | 45s delay + 2 stránky + 7 dní cooldown |
| CTA | Telegram bot deep-link + WhatsApp fallback |
| Persistence | localStorage (7 dní / permanent) |
| Design | Modal (desktop) / bottom sheet (mobil) |
| Priorita | Nízká — hezký marketing add-on, ne kritické |
