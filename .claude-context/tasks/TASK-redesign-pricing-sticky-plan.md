# TASK: Redesign ceníku na profilu + sticky CTA lišta — PREMIUM MODERN

## Upřesnění od uživatele

> "Chci to moderní" — ne kartičky, ne plain text s buttony. Glassmorphism, gradienty, ikonky, blur efekty. Premium, luxury feel.

## Existující premium design patterns v codebase

Codebase už má premium vizuální jazyk — musíme ho použít:

### `vd-card` — premium karta (Vzhled & Detaily):
```css
background: linear-gradient(160deg, rgba(28, 20, 32, 0.95) 0%, rgba(20, 14, 22, 0.95) 100%);
border: 1px solid var(--color-line);
border-radius: 18px;
/* + coral top line pseudo-element: */
::before { background: linear-gradient(90deg, transparent, rgba(242, 125, 141, 0.4), transparent); height: 1px; }
/* + gradient separator: */
.vd-card-head-line { background: linear-gradient(90deg, transparent, var(--color-line-mid), transparent); }
```

### `program-card` — ceníková karta (na /cenik):
```css
background: rgba(28, 12, 20, 0.85);
border: 1px solid rgba(242,125,141,0.12);
border-radius: 20px;
box-shadow: 0 8px 24px -8px rgba(0,0,0,0.4);
/* popular: */ background: linear-gradient(180deg, rgba(242,125,141,0.07), rgba(200,75,139,0.03));
/* ribbon: */ box-shadow: 0 6px 16px -4px rgba(242,125,141,0.55);
```

### Brand prvky:
- **Font display**: `Playfair Display` (serif, luxury)
- **Gradient text**: `background: linear-gradient(135deg, var(--color-coral) 0%, var(--color-magenta) 100%); -webkit-background-clip: text;`
- **Glass efekt**: `backdrop-filter: blur(24px); background: rgba(12, 10, 14, 0.92);`
- **Coral glow**: `box-shadow: 0 0 12px rgba(242, 125, 141, 0.3);`
- **Green pulse dot**: `box-shadow: 0 0 8px var(--color-green); animation: pulse-green 2s infinite;`

---

## CENÍK — Premium Pricing Strip

### Koncept: "Pricing Strip" s VD-card stylem

Místo kartiček nebo plain chipů — **horizontální pricing strip** ve stylu `vd-card`:

```
┌─────────────────────────────────────────────────────────────────┐
│ ═══════════ coral gradient line top ════════════════════════════│
│                                                                 │
│  ——— Ceník ———                                                  │
│                                                                 │
│  30 min        45 min       ★ 60 min       90 min     120 min  │
│  2 000 Kč      2 200 Kč      2 500 Kč      4 000 Kč   4 500 Kč│
│                              ✦ popular                          │
│                                                                 │
│  ─────────── gradient separator ──────────────────────────      │
│  Kompletní ceník s nočními cenami →                             │
└─────────────────────────────────────────────────────────────────┘
```

### Konkrétní CSS design:

```css
/* Container — vd-card inspired premium glass card */
.pricing-strip {
  position: relative;
  background: linear-gradient(160deg, rgba(28, 20, 32, 0.95) 0%, rgba(20, 14, 22, 0.95) 100%);
  border: 1px solid var(--color-line);
  border-radius: 16px;
  padding: 20px 22px 16px;
  margin: 20px 0;
  overflow: hidden;
}

/* Top coral glow line (pseudo-element, same as vd-card) */
.pricing-strip::before {
  content: '';
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(242, 125, 141, 0.4), transparent);
}

/* Heading — centered, decorative lines on sides (vd-card-head style) */
.pricing-strip-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
}
.pricing-strip-head-line {
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--color-line-mid), transparent);
}
.pricing-strip-head-text {
  font-family: var(--font-display);
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-muted);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}

/* Pricing row — horizontal flex, equal spacing */
.pricing-strip-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

/* Individual price item — vertikální: duration + cena */
.pricing-strip-item {
  flex: 1;
  text-align: center;
  padding: 10px 4px;
  border-radius: 10px;
  transition: background 0.2s, transform 0.15s;
}
.pricing-strip-item:hover {
  background: rgba(255, 255, 255, 0.03);
  transform: translateY(-1px);
}

/* Duration label */
.pricing-strip-dur {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-dim);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  margin-bottom: 4px;
}

/* Price — big number, Playfair Display */
.pricing-strip-price {
  font-family: var(--font-display);
  font-size: 17px;
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
}

/* Popular item — coral glow */
.pricing-strip-item-pop {
  position: relative;
  background: rgba(242, 125, 141, 0.05);
  border-radius: 10px;
}
.pricing-strip-item-pop .pricing-strip-price {
  background: linear-gradient(135deg, var(--color-coral) 0%, var(--color-magenta) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.pricing-strip-item-pop .pricing-strip-dur {
  color: var(--color-coral);
}
/* Popular badge */
.pricing-strip-pop-badge {
  font-size: 9px;
  font-weight: 700;
  color: var(--color-coral);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  margin-top: 2px;
}

/* Bottom separator + link */
.pricing-strip-foot {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--color-line);
  display: flex;
  justify-content: flex-end;
}
.pricing-strip-foot a {
  color: var(--color-coral);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  transition: color 0.15s;
}
.pricing-strip-foot a:hover {
  color: var(--color-coral-hover);
}

/* Mobile responsive — wrap na 2 řádky */
@media (max-width: 420px) {
  .pricing-strip-row {
    flex-wrap: wrap;
    gap: 4px;
  }
  .pricing-strip-item {
    flex: 0 0 calc(33.33% - 4px);
  }
  .pricing-strip-price {
    font-size: 14px;
  }
}
```

### Komponenta `ProfilPricing.tsx`:

```tsx
import { Link } from '@/i18n/navigation';

interface PricingPlan {
  id: unknown; duration: unknown; price: unknown; is_popular: unknown;
}

interface Props {
  plans: PricingPlan[];
  locale: string;
  className?: string;
}

const CUR: Record<string, string> = { cs: 'Kč', en: 'CZK', de: 'CZK', uk: 'CZK' };
const PLOC: Record<string, string> = { cs: 'cs-CZ', en: 'en-GB', de: 'de-DE', uk: 'uk-UA' };
const HEAD: Record<string, string> = { cs: 'Ceník', en: 'Pricing', de: 'Preise', uk: 'Ціни' };
const LINK: Record<string, string> = {
  cs: 'Kompletní ceník s nočními cenami →',
  en: 'Full pricing with night rates →',
  de: 'Alle Preise mit Nachttarif →',
  uk: 'Повний прайс з нічними тарифами →',
};
const POP_BADGE: Record<string, string> = {
  cs: '★ Nejoblíbenější',
  en: '★ Most popular',
  de: '★ Beliebteste',
  uk: '★ Найпопулярніше',
};

export default function ProfilPricing({ plans, locale, className }: Props) {
  if (plans.length === 0) return null;
  const cur = CUR[locale] ?? 'CZK';
  const ploc = PLOC[locale] ?? 'en-GB';

  return (
    <div className={`pricing-strip${className ? ` ${className}` : ''}`}>
      <div className="pricing-strip-head">
        <span className="pricing-strip-head-line" />
        <span className="pricing-strip-head-text">{HEAD[locale] ?? 'Pricing'}</span>
        <span className="pricing-strip-head-line" />
      </div>
      <div className="pricing-strip-row">
        {plans.map((p) => {
          const pop = Boolean(p.is_popular);
          const price = Number(p.price);
          return (
            <div key={String(p.id)} className={`pricing-strip-item${pop ? ' pricing-strip-item-pop' : ''}`}>
              <div className="pricing-strip-dur">{String(p.duration)} min</div>
              <div className="pricing-strip-price">
                {price.toLocaleString(ploc)} {cur}
              </div>
              {pop && <div className="pricing-strip-pop-badge">{POP_BADGE[locale] ?? '★'}</div>}
            </div>
          );
        })}
      </div>
      <div className="pricing-strip-foot">
        <Link href="/cenik">{LINK[locale] ?? 'Full pricing →'}</Link>
      </div>
    </div>
  );
}
```

---

## STICKY CTA LIŠTA — Premium Glass Bar

### Koncept: Glassmorphism bar s cenou a gradient CTA

Současný stav je "just text and buttons". Nový design:

```
┌═══════════════════════ coral gradient top line ═══════════════════════════┐
│                                                                           │
│  🟢 Emily · 21              od 2 000 Kč    [  WhatsApp  ] [TG] [📞]    │
│     Praha 1 · Dnes 10–22                     ^^^^^^^^^^                   │
│                                              gradient CTA                 │
└═══════════════════════════════════════════════════════════════════════════┘
```

### CSS design:

```css
/* Premium glass sticky bar */
.profile-sticky-bar-desktop {
  position: sticky;
  bottom: 0;
  z-index: 20;
  background: rgba(14, 10, 13, 0.85);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  border-top: none;
  padding: 0;
  margin-top: 0;
}

/* Coral gradient top line (like vd-card::before) */
.profile-sticky-bar-desktop::before {
  content: '';
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(242, 125, 141, 0.5), transparent);
}

.profile-sticky-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
}

/* Info section — two lines */
.profile-sticky-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.profile-sticky-info-top {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.profile-sticky-info-top strong {
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 700;
}
.profile-sticky-info-bottom {
  font-size: 12px;
  color: var(--color-text-dim);
  display: flex;
  align-items: center;
  gap: 6px;
}

/* Pricing highlight in sticky */
.sticky-price-from {
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 700;
  background: linear-gradient(135deg, var(--color-coral) 0%, var(--color-magenta) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  white-space: nowrap;
  margin-left: auto;
  padding: 0 16px;
}

/* CTA buttons — WhatsApp as primary with gradient glow */
.profile-sticky-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.profile-sticky-actions .btn-whatsapp {
  padding: 10px 20px;
  font-weight: 700;
  font-size: 13px;
  border-radius: 10px;
  background: linear-gradient(135deg, #25D366, #128C7E);
  box-shadow: 0 4px 16px -4px rgba(37, 211, 102, 0.4);
  transition: transform 0.15s, box-shadow 0.15s;
}
.profile-sticky-actions .btn-whatsapp:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 20px -4px rgba(37, 211, 102, 0.5);
}
.profile-sticky-actions .btn-telegram {
  padding: 10px 16px;
  font-size: 13px;
  border-radius: 10px;
  background: rgba(34, 158, 217, 0.15);
  border: 1px solid rgba(34, 158, 217, 0.3);
  color: #229ED9;
  backdrop-filter: blur(8px);
}
.profile-sticky-actions .btn-telegram:hover {
  background: rgba(34, 158, 217, 0.25);
  transform: translateY(-1px);
}
.profile-sticky-actions .btn-ghost {
  padding: 10px 14px;
  font-size: 13px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--color-line-mid);
}
```

### Komponenta `ProfilStickyCta.tsx` — úpravy:

Přidat prop `minPrice` a přestrukturat HTML:

```tsx
// V info sekci — dva řádky místo jednoho:
<div className="profile-sticky-info">
  <div className="profile-sticky-info-top">
    <span className="sticky-dot" />
    <strong>{name}</strong>
    <span className="profile-sticky-sep">·</span>
    <span>{age}</span>
  </div>
  <div className="profile-sticky-info-bottom">
    {district && <span>{district}</span>}
    {district && shift && <span>·</span>}
    {shift && <span>{shift}</span>}
  </div>
</div>

{/* Cena — gradient text, margin-left auto = odsune doprava */}
{minPrice != null && (
  <span className="sticky-price-from">
    {locale === 'cs' ? `od ${minPrice.toLocaleString('cs-CZ')} Kč`
      : locale === 'de' ? `ab ${minPrice.toLocaleString('de-DE')} CZK`
      : locale === 'uk' ? `від ${minPrice.toLocaleString('uk-UA')} CZK`
      : `from ${minPrice.toLocaleString('en-GB')} CZK`}
  </span>
)}
```

---

## Umístění ceníku v profilu

### Desktop (ProfilDetails — pravý sloupec):
Pozice: **ZA služby, PŘED styl/šatník**

Ceník se renderuje v `ProfilDetails.tsx` jako `<ProfilPricing>` s třídou `profile-desktop-only`.

### Mobile (ProfilHero — pod služby):
Pozice: **ZA služby chips + legendu, PŘED hashtags**

Ceník se renderuje v `ProfilHero.tsx` s třídou pro mobile-only (nebo bez, protože hero se skrývá na desktopu).

---

## Implementační plán — krok po kroku

### Krok 1: `components/profil/ProfilPricing.tsx`
- Kompletní přepis na premium pricing-strip design
- Props: `plans`, `locale`, `className?`
- Konkrétní kód viz výše

### Krok 2: `app/globals.css` — pricing-strip CSS
- Přidat veškeré `.pricing-strip-*` styly (viz CSS výše)
- Přidat responsive pravidla pro mobil
- Cca +80 řádků

### Krok 3: `components/profil/ProfilDetails.tsx`
- Přidat `import ProfilPricing from './ProfilPricing';`
- Za services mini-block (řádek ~411) vložit:
  ```tsx
  {plans.length > 0 && (
    <ProfilPricing plans={plans as any} locale={locale} className="profile-desktop-only" />
  )}
  ```
- +4 řádky

### Krok 4: `components/profil/ProfilHero.tsx`
- Přidat `import ProfilPricing from './ProfilPricing';`
- Přidat `plans` prop do interface a destructure
- Za services sekci (řádek ~401) vložit:
  ```tsx
  {plans && plans.length > 0 && (
    <ProfilPricing plans={plans} locale={locale} />
  )}
  ```
- +6 řádků

### Krok 5: `app/[locale]/profil/[slug]/page.tsx`
- **SMAZAT** řádky 454-462 (starý full-width pricing wrapper)
- Přidat `plans={planTyped}` prop na `<ProfilHero>` (řádek ~367)
- Spočítat minPrice a předat do `<ProfilStickyCta>`:
  ```tsx
  const minPrice = planTyped.length > 0
    ? Math.min(...planTyped.map(p => Number(p.price)))
    : null;
  ```
- ±10 řádků

### Krok 6: `components/profil/ProfilStickyCta.tsx`
- Přidat prop `minPrice?: number | null`
- Přestrukturat info na dva řádky (top/bottom)
- Přidat "od X Kč" gradient text
- +20 řádků

### Krok 7: `app/globals.css` — sticky bar premium CSS
- Přepsat `.profile-sticky-bar-desktop` a children na premium glass design
- Přidat `::before` coral gradient line
- Přidat `.sticky-price-from` gradient text
- Přidat premium button styly
- Cca ±50 řádků (replace existing)

### Krok 8: `app/globals.css` — cleanup
- Smazat staré nepoužívané:
  - `.profile-pricing-section` (ř. 3353-3354)
  - `.profile-pricing-link` a children (ř. 3356-3368)
  - `.profile-prices` grid (ř. 4715-4720)
  - `.profile-price-tile` a children (ř. 4721-4748)
- -35 řádků

### Krok 9: Test na localhost

## Soubory k úpravě (FINÁLNÍ)

| Soubor | Akce | Rozsah |
|--------|------|--------|
| `components/profil/ProfilPricing.tsx` | **Kompletní přepis** — premium strip | ~55 řádků |
| `components/profil/ProfilDetails.tsx` | Import + render za služby (desktop-only) | +5 řádků |
| `components/profil/ProfilHero.tsx` | Přidat plans prop + render za služby (mobile) | +8 řádků |
| `components/profil/ProfilStickyCta.tsx` | minPrice prop, dva řádky info, gradient cena | +20 řádků |
| `app/[locale]/profil/[slug]/page.tsx` | Smazat starý wrapper, plans na Hero, minPrice na Sticky | ±10 řádků |
| `app/globals.css` | pricing-strip CSS, premium sticky, cleanup starých | +130 / -70 řádků |

## Vizuální výsledek

**Ceník**: Premium glass karta ve stylu `vd-card` — gradient background, coral top line, Playfair Display font pro ceny, decorativní gradient separátory. Populární program má gradient coral→magenta text. Kompaktní, zabírá ~100px. Působí luxury.

**Sticky CTA**: Glassmorphism bar (blur 24px) s coral gradient top line. Dva řádky info (jméno nahoře, lokace+směna dole). Cena "od 2 000 Kč" gradient textem. WhatsApp jako zelený gradient CTA s glow shadow. Telegram jako glass pill. Premium, ne plain.

**Celkový dojem**: Moderní, premium, luxury — jako by ceník byl designový prvek, ne jen tabulka s čísly. Konzistentní s existujícím vd-card a program-card design language.
