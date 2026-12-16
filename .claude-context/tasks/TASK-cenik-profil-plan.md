# TASK: Redesign ceníku na profilu + sticky CTA lišta

## Problém

Uživatel říká:
- Současné velké kartičky (`profile-price-tile`) jsou **ošklivé a příliš velké** — narušují flow profilu
- Sticky CTA lišta dole je také **ošklivá**
- Potřebujeme něco **subtilnějšího, elegantnějšího**, hezky zakomponované do designu

## Současný stav

### Ceník na profilu (profile-price-tile):
- Full-width grid 3x kartičky přes oba sloupce (`profile-right-extra`)
- Každá kartička: border, border-radius 12px, padding 18px, velký text 22px cena
- Populární má coral border — celé je to masivní a nepasuje do jemného designu profilu

### Sticky CTA lišta:
- Desktop: `profile-sticky-bar-desktop` — sticky bottom, bg-card, flex info + buttons
- Jméno, věk, lokace, směna + WhatsApp/Telegram/Call tlačítka
- Problém: Vypadá ploše, chybí vizuální hierarchie, tlačítka jsou standardní .btn

## Návrhový směr: Kompaktní inline ceník

### A) Ceník — HORIZONTAL COMPACT TABLE (NE kartičky)

Místo velkých kartiček použijeme **kompaktní horizontální cenový řádek** ve stylu `profile-mini-block` (stejný vizuál jako služby a styl/šatník):

```
┌─────────────────────────────────────────────────────────┐
│ ★ Ceník                                                 │
│                                                         │
│ ┌─────────┐ ┌───────────┐ ┌─────────┐ ┌──────┐ ┌─────┐│
│ │ 30 min  │ │★ 60 min   │ │ 45 min  │ │90 min│ │120m ││
│ │ 2 000 Kč│ │ 3 000 Kč  │ │ 2 500 Kč│ │4 500 │ │6 000││
│ └─────────┘ └───────────┘ └─────────┘ └──────┘ └─────┘│
│                              Kompletní ceník →          │
└─────────────────────────────────────────────────────────┘
```

**Konkrétní design:**
- Wrapper: `profile-mini-block` styl (stejný padding, border, border-radius, background jako služby)
- Nadpis: `profile-mini-label` (10px uppercase, jako "Služby", "Styl")
- Cenové chipy: Horizontální flow jako `mini-chip` ale s cenou — **dva řádky v chipu: duration nahoře, cena dole**
- Populární program: Coral tečka/border jako `mini-chip-style`
- Odkaz "Kompletní ceník →": Pod chipy, coral barva, 13px

**Proč tento přístup:**
- Používá EXISTUJÍCÍ designový jazyk profilu (mini-block, mini-chip)
- Kompaktní — zabere max 80px výšky místo 200px+
- Decentní — nepřebíjí fotky a bio
- Konzistentní — zákazník nepozná že je to "přidané"

### B) UMÍSTĚNÍ: V pravém sloupci (profile-info-col), NE full-width

Klíčová změna: Přesunout ceník z full-width `profile-right-extra` do **pravého info sloupce** (`profile-info-col` v `ProfilDetails`), kde patří vedle služeb, stylu a hashtags.

**Pozice**: Za služby (services), před styl/šatník — protože zákazník po přečtení služeb chce vědět kolik to stojí.

Nebo alternativně: Jako **PRVNÍ blok** v `profile-info-col` (hned pod bio) — protože cena je to co zákazníka zajímá nejvíc.

**Doporučení: Za služby, před styl.** Přirozený flow: bio → míry → služby → **kolik** → styl → hashtags.

### C) Sticky CTA — Redesign

Současná sticky lišta je fádní. Redesign:

```
┌──────────────────────────────────────────────────────────────┐
│ 🟢 Emily, 21        Dnes 10:00–22:00 · Praha 1              │
│                      ┌──────────┐ ┌──────────┐ ┌──────────┐ │
│                      │ WhatsApp │ │ Telegram │ │ Zavolat  │ │
│                      └──────────┘ └──────────┘ └──────────┘ │
│      od 2 000 Kč                                             │
└──────────────────────────────────────────────────────────────┘
```

**Konkrétní změny:**
1. Přidat **"od X Kč"** do sticky lišty — minimální cena z `plans` (zákazník vidí cenu i když scrolluje)
2. Lepší vizuální hierarchie:
   - Jméno: bold, větší
   - Cena: coral barva, font-weight 700
   - Tlačítka: Mírný gradient/glow na WhatsApp tlačítku (hlavní CTA)
3. Backdrop-filter blur zvýšit, přidat subtilní horní stín
4. WhatsApp tlačítko jako primární (větší, výraznější)

## Implementační plán — krok po kroku

### Krok 1: Přepsat `ProfilPricing.tsx` — kompaktní chip design

**Soubor:** `components/profil/ProfilPricing.tsx`

Kompletní přepis na kompaktní verzi ve stylu `profile-mini-block`:

```tsx
import { Link } from '@/i18n/navigation';

interface PricingPlan {
  id: unknown;
  duration: unknown;
  price: unknown;
  is_popular: unknown;
  title_cs: unknown; title_en: unknown; title_de: unknown; title_uk: unknown;
}

interface ProfilPricingProps {
  plans: PricingPlan[];
  locale: string;
}

const CURRENCY: Record<string, string> = { cs: 'Kč', en: 'CZK', de: 'CZK', uk: 'CZK' };
const PRICE_LOCALE: Record<string, string> = { cs: 'cs-CZ', en: 'en-GB', de: 'de-DE', uk: 'uk-UA' };
const MIN_LABEL: Record<string, string> = { cs: 'min', en: 'min', de: 'Min', uk: 'хв' };
const HEADING: Record<string, string> = { cs: 'Ceník', en: 'Pricing', de: 'Preise', uk: 'Ціни' };
const LINK_LABEL: Record<string, string> = {
  cs: 'Kompletní ceník →',
  en: 'Full pricing →',
  de: 'Alle Preise →',
  uk: 'Повний прайс →',
};
const POPULAR_LABEL: Record<string, string> = { cs: '★ Nejoblíbenější', en: '★ Most popular', de: '★ Beliebteste', uk: '★ Найпопулярніше' };

export default function ProfilPricing({ plans, locale }: ProfilPricingProps) {
  if (plans.length === 0) return null;
  const cur = CURRENCY[locale] ?? 'CZK';
  const priceLoc = PRICE_LOCALE[locale] ?? 'en-GB';
  const min = MIN_LABEL[locale] ?? 'min';

  return (
    <div className="profile-mini-block">
      <div className="profile-mini-label">
        {HEADING[locale] ?? 'Pricing'}
      </div>
      <div className="pricing-chips">
        {plans.map((plan) => {
          const isPopular = Boolean(plan.is_popular);
          const price = Number(plan.price);
          return (
            <div
              key={String(plan.id)}
              className={`pricing-chip${isPopular ? ' pricing-chip-popular' : ''}`}
            >
              {isPopular && <span className="pricing-chip-badge">{POPULAR_LABEL[locale] ?? '★'}</span>}
              <span className="pricing-chip-dur">{String(plan.duration)} {min}</span>
              <span className="pricing-chip-price">{price.toLocaleString(priceLoc)} {cur}</span>
            </div>
          );
        })}
      </div>
      <div className="pricing-chips-link">
        <Link href="/cenik">{LINK_LABEL[locale] ?? 'Full pricing →'}</Link>
      </div>
    </div>
  );
}
```

### Krok 2: Přesunout z full-width do ProfilDetails

**Soubor:** `app/[locale]/profil/[slug]/page.tsx`

1. **SMAZAT** řádky 454-462 (starý full-width wrapper s `ProfilPricing`)
2. Přidat `plans` a `locale` props na `ProfilDetails` (plans tam už je!)
3. V `ProfilDetails.tsx` vložit `<ProfilPricing>` za services blok (řádek ~411), před styl/šatník blok

**Alternativa** (jednodušší): Nechat `ProfilPricing` renderovat přímo v `page.tsx` ale přesunout ho DO pravého sloupce. To ale není možné protože `profile-grid` má jen dva direct children (ProfilHero + ProfilDetails) a pak profile-right-extra.

**Nejlepší řešení**: Renderovat `<ProfilPricing>` uvnitř `ProfilDetails` — tam patří vizuálně. `ProfilDetails` už má prop `plans` — jen se tam nepoužívá pro zobrazení. Stačí importovat ProfilPricing v ProfilDetails a vyrenderovat ho.

### Krok 3: Nové CSS pro pricing chips

**Soubor:** `app/globals.css`

Přidat za existující `.mini-chip` bloky (~řádek 10480):

```css
/* Pricing chips (compact inline pricing in profile) */
.pricing-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pricing-chip {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 14px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--color-line-mid);
  border-radius: 10px;
  min-width: 72px;
  text-align: center;
  position: relative;
}
.pricing-chip-popular {
  border-color: rgba(242, 125, 141, 0.35);
  background: rgba(242, 125, 141, 0.06);
}
.pricing-chip-badge {
  position: absolute;
  top: -8px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 9px;
  font-weight: 700;
  color: var(--color-coral);
  background: var(--color-bg-card);
  padding: 1px 6px;
  border-radius: 4px;
  white-space: nowrap;
  letter-spacing: 0.03em;
}
.pricing-chip-dur {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.pricing-chip-price {
  font-size: 14px;
  font-weight: 700;
  color: var(--color-text);
}
.pricing-chip-popular .pricing-chip-price {
  color: var(--color-coral);
}
.pricing-chips-link {
  margin-top: 10px;
}
.pricing-chips-link a {
  color: var(--color-coral);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
}
.pricing-chips-link a:hover {
  text-decoration: underline;
}
```

### Krok 4: Redesign sticky CTA lišty

**Soubor:** `components/profil/ProfilStickyCta.tsx`

Přidat prop `minPrice` (number | null) a zobrazit "od X Kč" v info sekci.

**Soubor:** `app/[locale]/profil/[slug]/page.tsx`

Spočítat `minPrice` z plans a předat:
```tsx
const minPrice = planTyped.length > 0
  ? Math.min(...planTyped.map(p => Number(p.price)))
  : null;
```

**Soubor:** `app/globals.css`

Vylepšit sticky bar CSS:

```css
.profile-sticky-bar-desktop {
  position: sticky;
  bottom: 0;
  background: rgba(28, 20, 32, 0.92);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding: 12px 0;
  z-index: 20;
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.3);
}
.sticky-price-from {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-coral);
  white-space: nowrap;
}
/* WhatsApp as primary CTA */
.profile-sticky-actions .btn-whatsapp {
  padding: 9px 20px;
  font-weight: 700;
  box-shadow: 0 0 12px rgba(37, 211, 102, 0.2);
}
```

V komponentě přidat vedle info:
```tsx
{minPrice != null && (
  <span className="sticky-price-from">
    {locale === 'cs' ? `od ${minPrice.toLocaleString('cs-CZ')} Kč`
      : locale === 'de' ? `ab ${minPrice.toLocaleString('de-DE')} CZK`
      : locale === 'uk' ? `від ${minPrice.toLocaleString('uk-UA')} CZK`
      : `from ${minPrice.toLocaleString('en-GB')} CZK`}
  </span>
)}
```

### Krok 5: Odstranit staré CSS

**Soubor:** `app/globals.css`

Smazat nebo zakomentovat staré styly které se už nepoužívají:
- `.profile-pricing-section` (řádek 3353)
- `.profile-pricing-link` a jeho children (řádky 3356-3368)
- `.profile-prices` grid (řádek 4715-4720)
- `.profile-price-tile` a všechny children (řádky 4721-4748)

Ponechat `.profile-section` a `.profile-section-title` — ty se mohou používat jinde.

## Soubory k úpravě

| Soubor | Akce | Rozsah |
|--------|------|--------|
| `components/profil/ProfilPricing.tsx` | **Kompletní přepis** — z kartiček na chip design | ~50 řádků |
| `components/profil/ProfilDetails.tsx` | Přidat `<ProfilPricing>` import + render za služby | +8 řádků |
| `app/[locale]/profil/[slug]/page.tsx` | Smazat full-width pricing wrapper (ř. 454-462), přidat minPrice do StickyCta | -8 / +3 řádků |
| `components/profil/ProfilStickyCta.tsx` | Přidat `minPrice` prop + "od X Kč" label | +15 řádků |
| `app/globals.css` | Nové pricing-chip CSS, vylepšit sticky bar, smazat staré tile CSS | +50 / -40 řádků |

## Pořadí implementace

1. `ProfilPricing.tsx` — přepsat na chip design
2. `globals.css` — přidat nové pricing-chip styly
3. `ProfilDetails.tsx` — importovat a vyrenderovat ProfilPricing za služby
4. `page.tsx` — smazat starý full-width wrapper, spočítat minPrice
5. `ProfilStickyCta.tsx` — přidat minPrice prop + zobrazení
6. `globals.css` — vylepšit sticky bar styly, smazat staré tile CSS
7. Test na localhost

## Vizuální výsledek

**Ceník**: Kompaktní chip řada v pravém sloupci, ve stejném vizuálním jazyce jako služby a styl. Zabírá ~80px místo ~200px. Populární program jemně zvýrazněný coral okrajem. Odkaz na /cenik.

**Sticky CTA**: Skleněný efekt (blur 24px), "od 2 000 Kč" coral barvou, WhatsApp jako primární CTA s jemným glow. Profesionálnější vzhled.

**Celkový dojem**: Jako by ceník byl vždy součástí profilu — opatrně zakomponovaný, ne přilepený.
