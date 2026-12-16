# TASK-021: Sezónní výzdoba webu — 5 témat s reusable systémem

## Status: PLÁN HOTOVÝ — čeká na implementaci (aktualizováno o 5 témat)

---

## Analýza aktuálního stavu

### Co UŽ existuje (částečná implementace)

Sezónní Halloween dekorace jsou **již částečně implementovány**:

1. **`components/seasonal/HalloweenOverlay.tsx`** — Server Component s:
   - Banner "Halloween Week — trick or treat" (oranžový, přes celou šířku)
   - Fixed overlay (z-index 9998) s:
     - Vignette gradient (magenta edge darkening)
     - Top/bottom fog (magenta/orange gradients)
     - 2 cobweb SVGs (top-left, top-right) — coral-pink barvy
     - 1 cobweb SVG (bottom-left) — menší, slabší
     - 3 glowing orbs (orange, magenta, coral-pink) s pulse animací
     - 5 animated bats (SVG s wing-flap SMIL animací) — létají přes viewport
     - 2 pumpkin SVGs (bottom-right velká, left-side malá)

2. **`components/seasonal/HalloweenSpider.tsx`** — Server Component:
   - Spider emoji (🕷️) visící z headeru na niti
   - CSS swing animace
   - Styly v `app/globals.css` (řádky ~17602-17637)

3. **Integrace v layoutu:**
   - `app/[locale]/layout.tsx:138` — `<HalloweenOverlay />` (pod AgeGate, nad SiteHeader)
   - `components/layout/SiteHeader.tsx:70` — `<HalloweenSpider />` (na konci headeru)

4. **Časové řízení:**
   - `isHalloweenSeason()` funkce v obou komponentách
   - Aktivní: **20. října — 2. listopadu** (Prague timezone)
   - **PROBLÉM:** Obě mají `return true;` hardcoded (TODO revert)

5. **Brainstorm prototypy:**
   - 9 HTML mockupů v `.superpowers/brainstorm/` — různé varianty (hero, cards, fullpage, bats test, real-v1/v2)

### Problémy aktuální implementace

| Problém | Detail |
|---------|--------|
| `return true` hardcoded | Obě `isHalloweenSeason()` mají `return true;` před reálnou logikou — výzdoba je VŽDY zapnutá |
| Žádný admin přepínač | Nelze ručně zapnout/vypnout, závisí čistě na datu |
| DRY violation | `isHalloweenSeason()` duplikována ve 2 souborech |
| Nereusable | Hardcoded na Halloween, žádný systém pro jiné svátky |
| Overlay z-index 9998 | Může kolidovat s lightbox, modal, age gate |
| Netestovatelné | Nelze vidět preview bez úpravy kódu |
| Bez admin UI | Žádná admin stránka pro správu sezónních dekorací |
| Banner vždy zobrazený | "Halloween Week" banner je mimo brand (příliš křiklavý pro premium escort) |

### Design systém webu

- **Barevná paleta:** tmavá (#0e0a0d bg), coral-pink (#f27d8d), magenta (#9a1d51), pink (#d94570)
- **Fonty:** Playfair Display (display/serif) + Inter (sans)
- **Styl:** Premium, dark, elegantní — minimalistický luxury escort brand
- **Radius:** 14px cards, 999px pills
- **Lines:** rgba(255,255,255,0.06) jemné oddělení

---

## Plán implementace

### Koncept: Elegantní sezónní výzdoba s admin řízením

Výzdoba musí být **příjemná a hezká** (uživatelovo zadání), odpovídající **premium escort brand** — žádný dětský kýč, žádné křiklavé barvy, žádné přehnané efekty.

### Fáze 1: Reusable seasonal system — `lib/seasonal.ts`

**Nový soubor** s centrální logikou pro VŠECH 5 témat:

```ts
export type SeasonalTheme = 'none' | 'halloween' | 'christmas' | 'newyear' | 'valentine' | 'easter';

export interface SeasonalConfig {
  theme: SeasonalTheme;
  autoStart: string;  // MM-DD
  autoEnd: string;    // MM-DD
  label: string;
  emoji: string;
  // CSS proměnné pro téma — injektují se do :root
  cssVars: Record<string, string>;
  // Banner text (lokalizovaný)
  bannerText: Record<string, string>;
}

const SEASONS: SeasonalConfig[] = [
  {
    theme: 'halloween',
    autoStart: '10-20',
    autoEnd: '11-02',
    label: 'Halloween',
    emoji: '🎃',
    cssVars: {
      '--seasonal-accent': '#f27d8d',
      '--seasonal-accent-dim': 'rgba(242,125,141,0.15)',
      '--seasonal-glow': 'rgba(255,120,0,0.2)',
      '--seasonal-fog': 'rgba(154,29,81,0.15)',
      '--seasonal-web': 'rgba(242,125,141,0.7)',
    },
    bannerText: {
      cs: '🕸 Halloween Week 🕸',
      en: '🕸 Halloween Week 🕸',
      de: '🕸 Halloween-Woche 🕸',
      uk: '🕸 Тиждень Геловіну 🕸',
    },
  },
  {
    theme: 'christmas',
    autoStart: '12-10',
    autoEnd: '01-06',
    label: 'Vánoce',
    emoji: '🎄',
    cssVars: {
      '--seasonal-accent': '#d4af37',
      '--seasonal-accent-dim': 'rgba(212,175,55,0.12)',
      '--seasonal-glow': 'rgba(212,175,55,0.15)',
      '--seasonal-fog': 'rgba(154,29,81,0.1)',
      '--seasonal-sparkle': 'rgba(255,255,255,0.4)',
    },
    bannerText: {
      cs: '✨ Veselé Vánoce ✨',
      en: '✨ Merry Christmas ✨',
      de: '✨ Frohe Weihnachten ✨',
      uk: '✨ Веселого Різдва ✨',
    },
  },
  {
    theme: 'newyear',
    autoStart: '12-28',
    autoEnd: '01-03',
    label: 'Silvestr',
    emoji: '🎆',
    cssVars: {
      '--seasonal-accent': '#d4af37',
      '--seasonal-accent-dim': 'rgba(212,175,55,0.12)',
      '--seasonal-glow': 'rgba(212,175,55,0.2)',
      '--seasonal-sparkle': 'rgba(255,215,0,0.5)',
      '--seasonal-fog': 'rgba(14,10,13,0.3)',
    },
    bannerText: {
      cs: '🥂 Šťastný Nový Rok 🥂',
      en: '🥂 Happy New Year 🥂',
      de: '🥂 Frohes Neues Jahr 🥂',
      uk: '🥂 З Новим Роком 🥂',
    },
  },
  {
    theme: 'valentine',
    autoStart: '02-10',
    autoEnd: '02-16',
    label: 'Valentýn',
    emoji: '💕',
    cssVars: {
      '--seasonal-accent': '#f27d8d',
      '--seasonal-accent-dim': 'rgba(242,125,141,0.12)',
      '--seasonal-glow': 'rgba(242,125,141,0.2)',
      '--seasonal-heart': 'rgba(217,69,112,0.6)',
      '--seasonal-fog': 'rgba(217,69,112,0.08)',
    },
    bannerText: {
      cs: '💕 Valentýnský týden 💕',
      en: '💕 Valentine\'s Week 💕',
      de: '💕 Valentins-Woche 💕',
      uk: '💕 Тиждень Валентина 💕',
    },
  },
  {
    theme: 'easter',
    autoStart: '03-28',  // přibližně — Velikonoce jsou pohyblivé, admin může force
    autoEnd: '04-22',
    label: 'Velikonoce',
    emoji: '🌸',
    cssVars: {
      '--seasonal-accent': '#d4af37',
      '--seasonal-accent-dim': 'rgba(212,175,55,0.1)',
      '--seasonal-glow': 'rgba(242,125,141,0.12)',
      '--seasonal-petal': 'rgba(242,125,141,0.5)',
      '--seasonal-fog': 'rgba(212,175,55,0.06)',
    },
    bannerText: {
      cs: '🌸 Veselé Velikonoce 🌸',
      en: '🌸 Happy Easter 🌸',
      de: '🌸 Frohe Ostern 🌸',
      uk: '🌸 Веселого Великодня 🌸',
    },
  },
];

export async function getActiveTheme(): Promise<SeasonalTheme> {
  // 1. Kontrola admin override v DB (site_settings.seasonal_theme)
  //    - 'force:halloween' → vždy halloween
  //    - 'force:none' → vždy vypnuto
  //    - 'auto' (default) → automaticky podle data
  // 2. Pokud auto, zkontrolovat aktuální datum (Prague TZ) proti SEASONS
  //    - Priorita: Silvestr (newyear) > Vánoce (christmas) pokud se překrývají
  // 3. Vrátit aktivní téma nebo 'none'
}

export function getThemeConfig(theme: SeasonalTheme): SeasonalConfig | null {
  return SEASONS.find(s => s.theme === theme) ?? null;
}

export function getAllThemes(): SeasonalConfig[] {
  return SEASONS;
}
```

**Admin override přes DB:**

```sql
INSERT INTO site_settings (key, value) VALUES ('seasonal_theme', 'auto');
-- Hodnoty: 'auto' | 'force:halloween' | 'force:christmas' | 'force:newyear' | 'force:valentine' | 'force:easter' | 'force:none'
```

**Poznámka k Velikonocím:** Velikonoce jsou pohyblivé (zavislé na měsíci). Auto-detekce používá přibližný rozsah (28.3.–22.4.), ale admin může kdykoliv force zapnout/vypnout na přesné datum. Alternativně: implementovat výpočet Velikonoc (Computus algoritmus), ale to je overengineering — admin force stačí.

**Soubory:** `lib/seasonal.ts` (NOVÝ)

---

### Fáze 1b: Per-theme CSS proměnné a design koncept

Každé téma injektuje vlastní CSS proměnné přes `<style>` tag v overlay komponentě. Dekorace čtou z `var(--seasonal-*)` — jeden overlay pattern, 5 variant.

#### Halloween — Mysteriózní elegance
| Prvek | Detail |
|-------|--------|
| **Paleta** | coral-pink cobwebs, magenta fog, ambient orange glow |
| **Dekorace** | Cobweb SVGs v rozích, 5 létajících netopýrů (SMIL animace), spider na headeru, ambient glow orbs |
| **Banner** | Subtilní gradient v brand barvách, "🕸 Halloween Week 🕸" |
| **Header detail** | Spider emoji na niti (swing animace) |
| **Nálada** | Temná, tajemná, sexy — ne strašidelná |

#### Vánoce — Zlatá elegance
| Prvek | Detail |
|-------|--------|
| **Paleta** | Zlatá (#d4af37), bílé sparkles, jemný magenta tón |
| **Dekorace** | Padající sněhové vločky (CSS @keyframes, 8-10 vloček, různé velikosti/rychlosti), zlatý ambient glow v rozích, jemné sparkle efekty |
| **Banner** | Zlatý gradient, "✨ Veselé Vánoce ✨" |
| **Header detail** | Malá sněhová vločka nebo hvězda místo spider |
| **Nálada** | Luxusní, teplá, intimní — ne dětská |
| **Soubor** | `components/seasonal/ChristmasOverlay.tsx` (NOVÝ — budoucí) |

#### Silvestr — Šampaňská noc
| Prvek | Detail |
|-------|--------|
| **Paleta** | Zlatá, šampaňská, bílé jiskry |
| **Dekorace** | Sparkle/confetti efekt (CSS particles, zlaté + bílé), ambient golden glow, jemné "bubliny" stoupající nahoru |
| **Banner** | Zlatý, "🥂 Šťastný Nový Rok 🥂" |
| **Header detail** | Malá hvězda nebo jiskra |
| **Nálada** | Slavnostní, glamour, párty — ne hlučná |
| **Soubor** | `components/seasonal/NewYearOverlay.tsx` (NOVÝ — budoucí) |

#### Valentýn — Romantická noc
| Prvek | Detail |
|-------|--------|
| **Paleta** | Coral-pink srdíčka, magenta glow, růžový tón (brand barvy!) |
| **Dekorace** | Padající malá srdíčka (CSS, 6-8 srdíček), růžový ambient glow, jemné petal efekty |
| **Banner** | Coral-pink gradient, "💕 Valentýnský týden 💕" |
| **Header detail** | Malé srdíčko |
| **Nálada** | Romantická, smyslná, elegantní — ne přeslazená |
| **Poznámka** | Valentýn je pro escort brand NEJPŘIROZENĚJŠÍ svátek — barvy přesně ladí s paletou |
| **Soubor** | `components/seasonal/ValentineOverlay.tsx` (NOVÝ — budoucí) |

#### Velikonoce — Jarní probuzení
| Prvek | Detail |
|-------|--------|
| **Paleta** | Jemná zlatá, coral-pink květy, pastelový tón přes dark bg |
| **Dekorace** | Padající květinové okvětní lístky (CSS, coral-pink + zlaté, 6 lístků), jemný zlatý glow, spring-fresh ambient |
| **Banner** | Jemný golden-pink gradient, "🌸 Veselé Velikonoce 🌸" |
| **Header detail** | Malý květ nebo lístek |
| **Nálada** | Svěží, jemná, elegantní — ne dětská (žádní zajíčci) |
| **Soubor** | `components/seasonal/EasterOverlay.tsx` (NOVÝ — budoucí) |

#### Sdílený overlay pattern

Všech 5 overlay komponent sdílí STEJNOU strukturu:

```tsx
// Každý overlay má:
// 1. Banner (subtilní, brand barvy, lokalizovaný text)
// 2. Fixed overlay container (pointer-events: none, aria-hidden)
//    - Vignette gradient
//    - Top/bottom fog (téma-specifické barvy)
//    - 2-3 ambient glow orbs (pulse animace)
//    - Téma-specifické dekorativní prvky (bats/vločky/srdíčka/lístky/sparkles)
//    - Rohové dekorace (cobwebs/sparkles/květy)
```

### Fáze 2: DB — site_settings tabulka

Přidat do `runMigrations()` v `lib/db.ts`:

```sql
CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO site_settings (key, value) VALUES ('seasonal_theme', 'auto');
```

Plus query funkce v `lib/seasonal.ts`:

```ts
export async function getSeasonalOverride(): Promise<string> {
  const result = await db.execute({
    sql: "SELECT value FROM site_settings WHERE key = 'seasonal_theme'",
    args: [],
  });
  return result.rows[0]?.value ? String(result.rows[0].value) : 'auto';
}

export async function setSeasonalOverride(value: string): Promise<void> {
  await db.execute({
    sql: "INSERT INTO site_settings (key, value, updated_at) VALUES ('seasonal_theme', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP",
    args: [value, value],
  });
}
```

**Soubory:** `lib/db.ts`, `lib/seasonal.ts`

### Fáze 3: Vylepšení HalloweenOverlay — elegantnější

Aktuální implementace je dobrý základ, ale potřebuje úpravy pro premium brand:

#### Co ZACHOVAT (funguje dobře):
- Cobweb SVGs v rozích (coral-pink ladí s brandem)
- Bats animace (elegantní, brand-colored)
- Glowing orbs (subtilní, atmosférické)
- Spider na headeru (přiměřený detail)
- Vignette gradient

#### Co UPRAVIT:
| Prvek | Problém | Řešení |
|-------|---------|--------|
| Banner "Halloween Week" | Příliš křiklavý, oranžový, uppercase | Subtilnější — menší, jemnější gradient v brand barvách, bez uppercase. Nebo úplně odstranit a nechat jen dekorace |
| Pumpkins SVG | Dětské, neladí s premium brand | Nahradit subtilnějšími prvky — elegantní svícny, plamen, nebo jen oranžové glow efekty bez pumpkin tváří |
| `return true` hardcoded | Vždy zapnuto | Nahradit voláním `getActiveTheme()` z `lib/seasonal.ts` |
| Duplicitní `isHalloweenSeason()` | 2 kopie | Obě nahradit importem z `lib/seasonal.ts` |
| z-index 9998 | Příliš vysoké | Snížit na 40 (pod header z-index 50, nad content) |

#### Konkrétní CSS změny:

**Banner — subtilní varianta:**
```tsx
// Místo křiklavého oranžového banneru:
<div style={{
  background: 'linear-gradient(90deg, transparent, rgba(242,125,141,0.08) 30%, rgba(154,29,81,0.12) 50%, rgba(242,125,141,0.08) 70%, transparent)',
  borderBottom: '1px solid rgba(242,125,141,0.15)',
  padding: '8px 24px',
  textAlign: 'center',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--color-coral)',
  letterSpacing: 2,
}}>
  🕸 Halloween Week 🕸
</div>
```

**Pumpkins → Elegantní svícny/glow:**
- Odstranit SVG pumpkins s tvářemi
- Nahradit subtilním oranžovým glow efektem v rozích (jako ambient lighting)
- Nebo malými svíčkovými flamey (CSS only, subtilní)

**Soubory:** `components/seasonal/HalloweenOverlay.tsx`, `components/seasonal/HalloweenSpider.tsx`

### Fáze 4: Admin stránka — Sezónní nastavení

Nová admin stránka `app/[locale]/(admin)/admin/sezonni/page.tsx`:

```
+----------------------------------------------------------+
| SEZÓNNÍ VÝZDOBA                                          |
+----------------------------------------------------------+
|                                                          |
| Aktuální režim: [Automaticky ▼]                          |
|                                                          |
| Aktivní téma: 🎃 Halloween (20.10. — 2.11.)              |
|                                                          |
| Dostupná témata:                                          |
| +------------------------------------------------------+  |
| | 🎃 Halloween    | 20.10.–2.11.  | [Zapnout] [Náhled]|  |
| | 🎄 Vánoce       | 10.12.–6.1.   | [Zapnout] [Náhled]|  |
| | 🎆 Silvestr     | 28.12.–3.1.   | [Zapnout] [Náhled]|  |
| | 💕 Valentýn     | 10.2.–16.2.   | [Zapnout] [Náhled]|  |
| | 🌸 Velikonoce   | 28.3.–22.4.*  | [Zapnout] [Náhled]|  |
| | ⬚ Žádné         |               | [Vypnout vše]     |  |
| +------------------------------------------------------+  |
| * Velikonoce mají pohyblivé datum — doporučeno force     |
|                                                          |
| Režimy:                                                  |
| • Automaticky — aktivuje se podle data                   |
| • Zapnuto (vybraný motiv) — vždy zapnuto pro testování  |
| • Vypnuto — žádná výzdoba                                |
|                                                          |
| [Náhled] otevře web v novém tabu s ?seasonal=THEME       |
| query parametrem (preview bez změny DB nastavení)         |
+----------------------------------------------------------+
```

Server action pro změnu:
```ts
export async function updateSeasonalTheme(formData: FormData) {
  await requireAdmin();
  const value = formData.get('theme') as string;
  await setSeasonalOverride(value);
}
```

**Soubory:**
- `app/[locale]/(admin)/admin/sezonni/page.tsx` (NOVÝ)
- Přidat odkaz v AdminSidebar

### Fáze 5: Layout — podmíněný render pro všech 5 témat

```tsx
// V layout.tsx:
import { getActiveTheme } from '@/lib/seasonal';

const theme = await getActiveTheme();

{theme === 'halloween' && <HalloweenOverlay />}
{theme === 'christmas' && <ChristmasOverlay />}
{theme === 'newyear' && <NewYearOverlay />}
{theme === 'valentine' && <ValentineOverlay />}
{theme === 'easter' && <EasterOverlay />}
```

V SiteHeader — téma-specifický header detail:
```tsx
import { getActiveTheme } from '@/lib/seasonal';

const theme = await getActiveTheme();

{theme === 'halloween' && <HalloweenSpider />}
{theme === 'christmas' && <SeasonalHeaderIcon icon="❄" />}
{theme === 'newyear' && <SeasonalHeaderIcon icon="✨" />}
{theme === 'valentine' && <SeasonalHeaderIcon icon="💕" />}
{theme === 'easter' && <SeasonalHeaderIcon icon="🌸" />}
```

`SeasonalHeaderIcon` — jednoduchý Server Component pro ikony na headeru (swing animace jako spider, jen jiný obsah).

**IMPLEMENTAČNÍ PRIORITA:** Halloween jako první (nejbližší svátek). Ostatní 4 témata se implementují postupně — architektura je nachystaná, jen se přidají overlay komponenty.

**Soubory:** `app/[locale]/layout.tsx`, `components/layout/SiteHeader.tsx`, `components/seasonal/SeasonalHeaderIcon.tsx` (NOVÝ)

### Fáze 6: Přidat do AdminSidebar

Přidat položku "Sezónní" do admin navigation:

```tsx
{ href: '/admin/sezonni', icon: '🎃', label: 'Sezónní' }
```

Zobrazit jen pro admin role (ne manager).

**Soubory:** `components/admin/AdminSidebar.tsx`

---

## Soubory k úpravě — přehled

### Nové soubory (Sprint 1 — Halloween + systém):
| Soubor | Účel |
|--------|------|
| `lib/seasonal.ts` | Centrální logika: getActiveTheme(), 5 konfiguracíí, CSS vars, DB queries |
| `app/[locale]/(admin)/admin/sezonni/page.tsx` | Admin stránka pro správu sezónních dekorací |
| `components/seasonal/SeasonalHeaderIcon.tsx` | Reusable header ikona (swing animace) pro non-halloween témata |

### Nové soubory (budoucí sprinty — po Halloweenu):
| Soubor | Téma | Kdy implementovat |
|--------|------|-------------------|
| `components/seasonal/ChristmasOverlay.tsx` | Vánoce | Listopad 2026 |
| `components/seasonal/NewYearOverlay.tsx` | Silvestr | Prosinec 2026 |
| `components/seasonal/ValentineOverlay.tsx` | Valentýn | Leden 2027 |
| `components/seasonal/EasterOverlay.tsx` | Velikonoce | Únor 2027 |

### Upravované soubory:
| Soubor | Co se mění |
|--------|-----------|
| `lib/db.ts` | Migrace: CREATE TABLE site_settings, seed seasonal_theme='auto' |
| `components/seasonal/HalloweenOverlay.tsx` | Nahradit `isHalloweenSeason()` importem z seasonal.ts, elegantější banner, nahradit pumpkins, číst CSS vars z SeasonalConfig |
| `components/seasonal/HalloweenSpider.tsx` | Nahradit `isHalloweenSeason()` importem z seasonal.ts |
| `app/[locale]/layout.tsx` | Import getActiveTheme(), podmíněný render všech 5 overlay (lazy — import jen aktivního) |
| `components/layout/SiteHeader.tsx` | Podmíněný render spider/SeasonalHeaderIcon |
| `components/admin/AdminSidebar.tsx` | Přidat odkaz na /admin/sezonni |

### Soubory BEZ změny:
- `app/globals.css` — hw-spider styly zůstávají (fungují)
- Vše ostatní — sezónní dekorace jsou izolované v `components/seasonal/`

---

## Pořadí implementace

### Sprint 1: Halloween + systém (TEĎKA — nejbližší svátek)

```
KROK 1: lib/seasonal.ts + lib/db.ts migrace
  ├── Vytvořit lib/seasonal.ts (getActiveTheme, 5 configs, CSS vars, DB queries)
  ├── CREATE TABLE site_settings v lib/db.ts
  └── Seed seasonal_theme = 'auto'

KROK 2: Refactor HalloweenOverlay + Spider
  ├── HalloweenOverlay.tsx — import z seasonal.ts, elegantější design
  ├── HalloweenSpider.tsx — import z seasonal.ts
  ├── Odstranit duplicitní isHalloweenSeason()
  ├── Banner — subtilnější verze v brand barvách
  ├── Pumpkins → elegantní ambient glow
  └── z-index fix (9998 → 40)

KROK 3: Layout integrace
  ├── layout.tsx — getActiveTheme() + podmíněný render
  ├── SiteHeader.tsx — podmíněný render spider/icon
  └── SeasonalHeaderIcon.tsx (nový — reusable pro non-halloween témata)

KROK 4: Admin stránka
  ├── app/[locale]/(admin)/admin/sezonni/page.tsx
  ├── AdminSidebar.tsx — přidat odkaz
  └── Preview query param ?seasonal=THEME
```

Závislosti: KROK 1 → KROK 2/3 (paralelně) → KROK 4

### Sprint 2: Vánoce + Silvestr (listopad/prosinec 2026)
```
  ├── ChristmasOverlay.tsx — sněhové vločky, zlatý glow, sparkles
  └── NewYearOverlay.tsx — zlaté confetti, bubliny, sparkles
```

### Sprint 3: Valentýn (leden 2027)
```
  └── ValentineOverlay.tsx — padající srdíčka, růžový glow
```

### Sprint 4: Velikonoce (únor 2027)
```
  └── EasterOverlay.tsx — padající okvětní lístky, jarní glow
```

---

## Očekávaný výsledek

1. **5 sezónních témat** — Halloween, Vánoce, Silvestr, Valentýn, Velikonoce — elegantní, brand-matching
2. **Reusable architektura** — `lib/seasonal.ts` s centrální konfigurací, per-theme CSS vars, sdílený overlay pattern
3. **Admin přepínač** — `/admin/sezonni` s force/auto/off režimy + preview query param
4. **Automatické řízení** — default "auto" režim aktivuje téma podle Prague data
5. **Per-theme CSS proměnné** — `--seasonal-accent`, `--seasonal-glow`, `--seasonal-fog` etc. — overlay čtou z vars, ne hardcoded barvy
6. **Snadné přidání nového tématu** — přidat SeasonalConfig do pole + overlay komponentu, hotovo
7. **Žádný `return true` hack** — čistý kód bez TODO komentářů
8. **Zero JS** — všechny overlay zůstávají Server Components (animace = SMIL SVG + CSS @keyframes)
9. **Sprint 1 dodá Halloween + kompletní systém**, ostatní 4 témata se přidávají jako overlay soubory bez změn architektury

---

## Bezpečnostní poznámky

1. Admin-only — sezónní nastavení může měnit pouze admin role
2. Overlay neblokuje interakci — `pointer-events: none` na fixed overlay
3. z-index hierarchie — overlay (40) < header (50) < modal/lightbox (100+) < age gate (9999)
4. Přístupnost — `aria-hidden="true"` na dekorativních prvcích
5. Performance — SVG inline (žádné obrázky ke stažení), CSS animace (ne JS)
