# TASK: Přidat ceník do profilu slečny

## Kontext

Uživatel chce na stránce profilu slečny (`/profil/{slug}`) zobrazit ceník programů přímo na stránce.
Záložka `/cenik` zůstává — ceník na profilu je **doplňkový**, ne náhrada.

## Stav codebase

### Co už existuje:
1. **`components/profil/ProfilPricing.tsx`** — Komponenta ceníku pro profil JIŽ EXISTUJE, ale NIKDY se nerendruje v page.tsx (jen importovaná na řádku 27).
2. **Data jsou připravená** — `plans` (z `getActivePricingPlans()`) se již fetchují na řádku 180 profil page.tsx a posílají do `ProfilDetails` jako prop (řádek 426). `planTyped` proměnná existuje na řádku 246.
3. **i18n klíč existuje** — `profil.pricing.h2` = "Ceník" (cs), "Pricing" (en), atd. — ve všech 4 jazycích.
4. **CSS styly existují** — `.profile-section`, `.profile-prices`, `.profile-price-tile`, `.profile-price-tile.featured`, atd. — vše v `app/globals.css` (řádky 4336–4748).

### Layout profilu (profile-grid):
- **Levý sloupec** (`minmax(280px, 380px)`): `ProfilHero` — fotky, galerie
- **Pravý sloupec** (`1fr`): `ProfilDetails` — info, služby, styl
- **Full-width řádek** (`grid-column: 1 / -1`): `.profile-right-extra` — recenze + podobné dívky
- **Pod gridem**: `ProfilStickyCta` — sticky CTA lišta

## Implementační plán

### Krok 1: Přidat `<ProfilPricing>` do JSX profilu

**Soubor:** `app/[locale]/profil/[slug]/page.tsx`

**Co udělat:**
Vložit `<ProfilPricing>` do `profile-grid` PŘED `profile-right-extra` (tedy za `ProfilDetails`, aby byl na plnou šířku pod hlavním obsahem, ale nad recenzemi).

**Konkrétní pozice (za řádek 453, před řádek 454):**

```tsx
{/* Ceník — full-width row inside profile grid */}
{planTyped.length > 0 && (
  <div className="profile-right-extra profile-pricing-section">
    <ProfilPricing
      plans={planTyped}
      locale={locale}
      heading={t('pricing.h2')}
    />
  </div>
)}
```

**Proč `profile-right-extra`:** Tato třída dává `grid-column: 1 / -1` = full-width přes oba sloupce gridu. To je přesně to co chceme — ceník pod Hero+Details, přes celou šířku, hezky zakomponovaný.

**Přidaná třída `profile-pricing-section`:** Pro případné drobné úpravy marginu, aby ceník nepůsobil jako recenze.

### Krok 2: Drobný CSS styling (volitelný)

**Soubor:** `app/globals.css`

Přidat za existující `.profile-right-extra` pravidla (kolem řádku 3352):

```css
.profile-pricing-section {
  margin-bottom: 24px;
}
```

Toto oddělí ceník od recenzí vizuálně. Zbytek stylů (`.profile-section`, `.profile-prices`, `.profile-price-tile`) již existuje a funguje.

### Krok 3: Přidat odkaz na plný ceník

**Soubor:** `components/profil/ProfilPricing.tsx`

Pod grid s cenami přidat odkaz "Kompletní ceník →" vedoucí na `/cenik`, aby zákazník mohl vidět i extra služby a noční ceny.

**Konkrétní úprava** — přidat za `</div>` (`.profile-prices`) a před `</section>`:

```tsx
import { Link } from '@/i18n/navigation';

// Pod .profile-prices div:
<div className="profile-pricing-link">
  <Link href="/cenik">
    {locale === 'cs' ? 'Kompletní ceník →'
      : locale === 'de' ? 'Vollständige Preise →'
      : locale === 'uk' ? 'Повний прайс →'
      : 'Full pricing →'}
  </Link>
</div>
```

**CSS pro odkaz** (do globals.css):

```css
.profile-pricing-link {
  margin-top: 12px;
  text-align: right;
}
.profile-pricing-link a {
  color: var(--color-coral);
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
}
.profile-pricing-link a:hover {
  text-decoration: underline;
}
```

## Pořadí kroků

1. **page.tsx** — Přidat `<ProfilPricing>` do JSX (řádek ~453)
2. **ProfilPricing.tsx** — Přidat `Link` import a odkaz na `/cenik`
3. **globals.css** — Přidat `.profile-pricing-section` a `.profile-pricing-link` styly
4. **Test na localhost** — Ověřit zobrazení na profilu

## Soubory k úpravě

| Soubor | Akce | Rozsah |
|--------|------|--------|
| `app/[locale]/profil/[slug]/page.tsx` | Přidat `<ProfilPricing>` do JSX | +6 řádků |
| `components/profil/ProfilPricing.tsx` | Přidat Link na `/cenik` | +12 řádků |
| `app/globals.css` | Přidat 2 CSS pravidla | +10 řádků |

## Co se NEMĚNÍ

- `/cenik` stránka — beze změny
- `ProgramsGrid` komponenta — nepoužíváme ji na profilu, tam je jednodušší `ProfilPricing`
- Data fetching — již existuje, `plans` se fetchují na řádku 180
- i18n — klíče `profil.pricing.h2` již existují ve všech 4 jazycích

## Očekávaný výsledek

Na profilu slečny se pod detaily a službami (ale nad recenzemi) zobrazí kompaktní ceník:
- Nadpis "Ceník" s typickým profile-section stylem (červená linka vlevo)
- Grid 3 sloupce (2 na mobilu) s cenami programů (30/45/60/90/120 min)
- Populární program má zvýrazněný okraj (coral)
- Dole odkaz "Kompletní ceník →" na /cenik
- Hezky zakomponované, nepůsobí jako cizorodý element
