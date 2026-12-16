# TASK-021: Implementace sezónních výzdob — Hotovo

## Build: PASSED

## Implementované kroky

### Fáze 1: Reusable seasonal system — `lib/seasonal.ts` (NOVÝ)
- `SeasonalTheme` type: `'none' | 'halloween' | 'christmas' | 'valentine' | 'newyear'`
- `SEASONS` config array — 4 svátky s auto start/end datumem (MM-DD)
- `getActiveTheme()` — kontroluje admin override (force:xxx) → fallback na auto detekci podle Prague data
- `getSeasonalOverride()` / `setSeasonalOverride()` — DB queries pro site_settings
- Year-wrap podpora (např. christmas 12-28 → 01-03)

### Fáze 2: DB migrace — `lib/db.ts`
- `CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at)`
- Seed: `seasonal_theme = 'auto'` (INSERT OR IGNORE)

### Fáze 3: Refactor HalloweenOverlay — `components/seasonal/HalloweenOverlay.tsx`
- **Odstraněn `return true` hack** — nahrazen `getActiveTheme()` importem z `lib/seasonal.ts`
- **Odstraněna duplicitní `isHalloweenSeason()` funkce**
- **Komponenta je nyní async** Server Component (volá getActiveTheme())
- **Banner** — z křiklavého oranžového na subtilní coral-pink gradient s brand barvami
- **Pumpkins odstraněny** — nahrazeny elegantními svíčkovými glow efekty (CSS only, flickering animace)
- **z-index** — snížen z 9998 na 40 (pod header 50, pod modaly 100+)
- **Orby** — přebarveny z orange na brand coral/magenta/pink

### Fáze 4: Refactor HalloweenSpider — `components/seasonal/HalloweenSpider.tsx`
- **Odstraněn `return true` hack** — nahrazen `getActiveTheme()` importem
- **Odstraněna duplicitní `isHalloweenSeason()` funkce**
- **Komponenta je nyní async** Server Component

### Fáze 5: Layout integrace — `app/[locale]/layout.tsx`
- Import `getActiveTheme` z `lib/seasonal`
- HalloweenOverlay kontroluje téma interně (vrátí null pokud ne-halloween)

### Fáze 6: Admin stránka — `app/[locale]/(admin)/admin/sezonni/page.tsx` (NOVÝ)
- Zobrazuje aktuální režim (Automaticky / Zapnuto / Vypnuto) a aktivní téma
- Karty pro všechna 4 témata s tlačítky Zapnout/Přepnout na auto
- Režimy: Automaticky (default), Vypnuto (force:none)
- Server actions s `revalidatePath('/')`
- Admin-only (requireAdmin)
- Funkční bez JS (form submit)

### Fáze 7: AdminSidebar — `components/admin/AdminSidebar.tsx`
- Přidána položka "Sezonni" s ikonou (sun/settings)
- Admin-only (bez managerCanSee)

## Nové soubory
- `lib/seasonal.ts` — centrální seasonal systém
- `app/[locale]/(admin)/admin/sezonni/page.tsx` — admin stránka

## Upravené soubory
- `lib/db.ts` — site_settings migrace
- `components/seasonal/HalloweenOverlay.tsx` — refactor (async, elegantní, bez return true)
- `components/seasonal/HalloweenSpider.tsx` — refactor (async, bez return true)
- `app/[locale]/layout.tsx` — import getActiveTheme
- `components/admin/AdminSidebar.tsx` — odkaz na /admin/sezonni

## Klíčové design změny
- Banner: oranžový uppercase → subtilní coral-pink s cobweb emoji
- Pumpkins SVG → elegantní candle glow efekty (CSS animace hw-flicker)
- z-index: 9998 → 40
- Orb colors: orange → coral/magenta (brand)
- Vše zero-JS (Server Components, SMIL SVG animace, CSS keyframes)

## Dev server
- Spuštěn na localhost:3000
- Aktuálně by se měla zobrazovat Halloween výzdoba (protože DB default = 'auto' a systém detekuje datum, NEBO protože se tabulka ještě nevytvořila a fallback je 'auto' → getAutoTheme())
- V admin přes /cs/admin/sezonni lze zapnout/vypnout
