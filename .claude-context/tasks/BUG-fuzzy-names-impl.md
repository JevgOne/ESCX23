# BUG: Fuzzy Matching Jmen — Implementace

## Status: DONE

## Změny

### 1. Nový soubor: `lib/telegram-ai/fuzzy-match.ts`
- **Levenshtein distance** — výpočet editační vzdálenosti mezi dvěma stringy
- **Normalizace** — lowercase + odstranění diakritiky (á→a, č→c, ř→r, š→s atd.)
- **Hardcoded aliasy** — 30+ mapování známých variant jmen:
  - Katy ↔ Caty, Kathy, Katie
  - Viktoria ↔ Viktorie, Victoria, Viki
  - Emily ↔ Emilie, Emilly
  - Nicole ↔ Nikola, Nikol
  - Katarina ↔ Katerina, Katka
  - + dalších ~25 párů
- **Prefix matching** — "Vik" najde "Viktoria" (min 3 znaky)
- **Scoring**: 0 = exact/alias, 1 = prefix, 2-3 = Levenshtein distance
- Max distance: 3 (vyšší překlepy se ignorují)
- Export: `fuzzyMatchGirls(query, girls[])` → sorted `FuzzyMatch[]`
- Export: `normalizeName(name)` → normalized string

### 2. Úprava: `lib/telegram-ai/tool-handlers.ts`
- Import `fuzzyMatchGirls` z nového souboru
- `getGirlProfile()` — přidán fuzzy fallback:
  - Pokud přesný SQL LOWER match selže → načte všechny aktivní dívky
  - Spustí `fuzzyMatchGirls(query, allGirls)`
  - **1 match nebo score=0**: automaticky použije nejlepší match
  - **Víc matches**: vrátí `{ error: 'fuzzy_multiple', suggestions: [{id, name}...] }`
  - **0 matches**: vrátí původní "Divka nenalezena"

### 3. Úprava: `lib/telegram-ai/system-prompt.ts`
- Přidána instrukce pro AI: "Pokud getGirlProfile vrátí error fuzzy_multiple se suggestions — zeptej se klienta 'Myslíš X nebo Y?' a použij správné girlId"

## Build
- `npx next build` — OK, bez nových chyb
- `npx tsc --noEmit` — OK (pre-existing chyby v e2e testu nemají s touto změnou co dělat)
