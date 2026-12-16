# TASK: Ceník na profilu — implementace

## Status: HOTOVO

## Co bylo uděláno

### 1. `app/[locale]/profil/[slug]/page.tsx` (řádek ~454)
- Přidán `<ProfilPricing>` do profile-grid PŘED `profile-right-extra` (recenze)
- Wrapper `<div className="profile-right-extra profile-pricing-section">` = full-width
- Podmíněné renderování: `{planTyped.length > 0 && ...}`
- Props: `plans={planTyped}`, `locale={locale}`, `heading={t('pricing.h2')}`

### 2. `components/profil/ProfilPricing.tsx`
- Přidán `import { Link } from '@/i18n/navigation'`
- Přidán odkaz "Kompletní ceník →" pod grid s cenami
- 4 jazyky: cs/de/uk/en

### 3. `app/globals.css`
- `.profile-pricing-section { margin-bottom: 24px }` — oddělení od recenzí
- `.profile-pricing-link` — text-align right, margin-top 12px
- `.profile-pricing-link a` — coral barva, 14px, 600 weight, hover underline

## Build
- `next build` — PASS, žádné chyby
