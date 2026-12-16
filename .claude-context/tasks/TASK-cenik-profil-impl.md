# TASK: Redesign ceníku (chipy) + sticky lišta — implementace

## Status: HOTOVO

## Co bylo uděláno

### 1. `components/profil/ProfilPricing.tsx` — kompletní přepis
- Smazán starý tile design (profile-section, profile-prices, profile-price-tile)
- Nový chip design: `profile-mini-block` wrapper, `pricing-chips` flex container
- Každý program = `pricing-chip` (duration + cena, vertikálně)
- Populární program: `pricing-chip-popular` s coral okrajem + `pricing-chip-badge` label
- i18n: CURRENCY, PRICE_LOCALE, MIN_LABEL, HEADING, LINK_LABEL, POPULAR_LABEL - 4 jazyky
- Odkaz "Kompletní ceník →" na /cenik
- Odstraněn prop `heading` (nyní interní přes HEADING map)
- Odstraněn import `formatPrice` (nyní `toLocaleString`)

### 2. `components/profil/ProfilDetails.tsx` — vložení ceníku
- Import `ProfilPricing` přidán
- `<ProfilPricing>` vyrenderován za služby (services), před styl/šatník
- Wrapper `profile-desktop-only` (mobilní verze není v plánu)
- Rozšířen typ `plans` prop o `is_popular, title_cs/en/de/uk`

### 3. `app/[locale]/profil/[slug]/page.tsx`
- Smazán full-width `profile-right-extra profile-pricing-section` wrapper (řádky 454-462)
- Smazán nepoužívaný import `ProfilPricing`
- Přidán `minPrice` výpočet z `planTyped`
- `minPrice` předán do `ProfilStickyCta`
- Rozšířen cast `plans` pro ProfilDetails (is_popular, title_*)

### 4. `components/profil/ProfilStickyCta.tsx`
- Přidán prop `minPrice?: number | null`
- Zobrazen "od X Kč" / "from X CZK" ve sticky liště (4 jazyky)
- `sticky-price-from` span s coral barvou

### 5. `app/globals.css`
- **PŘIDÁNO:** `.pricing-chips`, `.pricing-chip`, `.pricing-chip-popular`, `.pricing-chip-badge`, `.pricing-chip-dur`, `.pricing-chip-price`, `.pricing-chips-link` (za mini-chip-wardrobe)
- **PŘIDÁNO:** `.sticky-price-from` (coral, 13px, bold)
- **PŘIDÁNO:** `.profile-sticky-actions .btn-whatsapp` (glow efekt)
- **VYLEPŠENO:** `.profile-sticky-bar-desktop` — glass efekt (rgba bg, blur 24px, box-shadow)
- **SMAZÁNO:** `.profile-pricing-section`, `.profile-pricing-link` + children
- **SMAZÁNO:** `.profile-prices`, `.profile-price-tile` + all children (featured, time, name, cost)

## Build
- `next build` — PASS, žádné chyby
