# Task #9: Pridat Book tlacitko k pricing radkum v profilu

## Pozadavek
Uzivatel chce: "k tem pricing dat i to book jako je na samostatny strance pricing? aby se otevrel rovnou whatsapp, tam to dalo predepsanou zpravu, jakou divku a na jak dlouho?"

## Analyzovane soubory

| Soubor | Role |
|--------|------|
| `components/profil/ProfilPricing.tsx` | Pricing radky v profilu divky (HLAVNI ZMENA) |
| `components/profil/ProfilDetails.tsx` | Rodic — predava plans, zna girl.name + girl.phone |
| `components/cenik/ProgramsGrid.tsx` | Reference — Book tlacitko na /cenik strance |
| `app/globals.css` | CSS tridy `.pricing-row-*` |

## Jak to funguje na /cenik (reference)

`ProgramsGrid.tsx` radek 51-71:
- `WHATSAPP_NUMBER = '420734332131'` (centralni cislo firmy)
- WhatsApp zprava: `"Dobrý den, mám zájem o program {title} ({duration} minut)."`
- Tlacitko: `<a href={waHref} className="program-card-cta">{book}</a>`
- BEZ jmena divky (je to obecna strana ceniku)

## Jak to funguje na profilu divky (soucasny stav)

`ProfilDetails.tsx` radek 240-249:
- `waPhone = girl.phone` (cislo konkretni divky)
- Obecny WA text: `"Dobrý den, zajímá mě {name}"` (jen jmeno, zadny program)
- Ale profil pricing (ProfilPricing.tsx) NEMA zadne Book tlacitko

## Klicove rozhodnuti

**Kam smerovat Book?** Na **centralni cislo** `420734332131`, NE na cislo divky.
- Duvod: booking jde pres recepci, ne primo na divku
- Toto je konzistentni s /cenik strankou
- Zprava ale bude obsahovat **jmeno divky** (protoze jsme na jejim profilu)

## Plan implementace

### Krok 1: Upravit ProfilPricing props
**Soubor:** `components/profil/ProfilPricing.tsx`

Pridat `girlName` prop:

```tsx
interface ProfilPricingProps {
  plans: PricingPlan[];
  locale: string;
  girlName: string;  // NOVE
}
```

### Krok 2: Pridat Book tlacitko ke kazdemu radku
**Soubor:** `components/profil/ProfilPricing.tsx`

Pridat konstanty (z ProgramsGrid.tsx):
```tsx
const WHATSAPP_NUMBER = '420734332131';

const BOOK_LABEL: Record<string, string> = {
  cs: 'Book', en: 'Book', de: 'Buchen', uk: 'Замовити',
};

const MIN_LABEL: Record<string, string> = {
  cs: 'minut', en: 'minutes', de: 'Minuten', uk: 'хвилин',
};

const BOOK_TEXT: Record<string, (girl: string, title: string, duration: number, min: string) => string> = {
  cs: (girl, title, duration, min) =>
    `Dobrý den, mám zájem o ${girl} — program ${title} (${duration} ${min}).`,
  en: (girl, title, duration, min) =>
    `Hi, I'm interested in ${girl} — ${title} program (${duration} ${min}).`,
  de: (girl, title, duration, min) =>
    `Hallo, ich interessiere mich für ${girl} — Programm ${title} (${duration} ${min}).`,
  uk: (girl, title, duration, min) =>
    `Вітаю, мене цікавить ${girl} — програма ${title} (${duration} ${min}).`,
};
```

V render kazdeho radku pridat Book link:
```tsx
<div key={String(p.id)} className={`pricing-row${pop ? ' pricing-row-pop' : ''}`}>
  <span className="pricing-row-dur">{String(p.duration)} min</span>
  {title && <span className="pricing-row-name">{title}</span>}
  <span className="pricing-row-dots" />
  <span className="pricing-row-price">{price} {cur}</span>
  {pop && <span className="pricing-row-star">★</span>}
  <a
    href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
      bookFn(girlName, title || `${String(p.duration)} min`, Number(p.duration), minLabel)
    )}`}
    target="_blank"
    rel="noopener noreferrer"
    className="pricing-row-book"
  >
    {bookLabel}
  </a>
</div>
```

### Krok 3: CSS pro Book tlacitko
**Soubor:** `app/globals.css` — pridat za `.pricing-row-pop` sekci (~radek 10700)

```css
.pricing-row-book {
  flex-shrink: 0;
  margin-left: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-decoration: none;
  color: rgba(37, 211, 102, 0.9);
  background: rgba(37, 211, 102, 0.08);
  border: 1px solid rgba(37, 211, 102, 0.2);
  transition: all 0.15s;
  white-space: nowrap;
}

.pricing-row-book:hover {
  background: rgba(37, 211, 102, 0.15);
  border-color: rgba(37, 211, 102, 0.4);
  color: #25d366;
}
```

Styl je WhatsApp-zeleny pill — konzistentni s WA branding, maly a neinvazivni vedle ceny.

### Krok 4: Upravit ProfilDetails volani
**Soubor:** `components/profil/ProfilDetails.tsx` — radek 510

Zmenit:
```tsx
<ProfilPricing
  plans={plans as ...}
  locale={locale}
  girlName={name}
/>
```

## Priklad vysledne zpravy

CZ: `"Dobrý den, mám zájem o Katy — program Exclusive (60 minut)."`
EN: `"Hi, I'm interested in Katy — Exclusive program (60 minutes)."`

## Soubory k editaci (shrnuti)

1. **`components/profil/ProfilPricing.tsx`** — pridani girlName prop, WA konstanty, Book link v radku
2. **`components/profil/ProfilDetails.tsx`** — pridani `girlName={name}` do ProfilPricing props
3. **`app/globals.css`** — nova trida `.pricing-row-book` + hover

## Dulezite poznamky

- WhatsApp cislo = centralni `420734332131` (NE cislo divky) — booking pres recepci
- Zprava obsahuje: jmeno divky + nazev programu + dobu
- Book tlacitko je maly zeleny pill na konci radku (za cenou a hvezdickou)
- Na mobilu: radek se muze zalamovat, book by mel zustat viditelny
- Responsive: `.pricing-row-book` ma `flex-shrink: 0` aby se nezmensoval
