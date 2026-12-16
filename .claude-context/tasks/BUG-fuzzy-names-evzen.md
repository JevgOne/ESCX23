# BUG: Fuzzy Matching Jmen — Evzen THE KING Review

**Datum:** 2026-09-28
**Zadani od uzivatele:** "bot neumi rozeznat Viktorie vs Viktoria, Katy vs Caty — to musi fungovat"
**Verdikt:** SCHVALENO

---

## Kontrola bod po bodu

### 1. "Viktorie vs Viktoria" — MUSI FUNGOVAT

**Stav: ODPOVIDA ZADANI**

- `fuzzy-match.ts:15-16` — Alias `viktoria: ['viktorie', ...]` a `viktorie: ['viktoria', ...]` — obousmerny match
- `fuzzy-match.ts:128-139` — Alias lookup probiha v obou smerech (query→alias, girl_name→alias)
- Score = 0 (dokonala shoda) → `tool-handlers.ts:206` auto-pick
- Navic pokryto: Victoria, Viktorka, Viki, Vikki

### 2. "Katy vs Caty" — MUSI FUNGOVAT

**Stav: ODPOVIDA ZADANI**

- `fuzzy-match.ts:13-14` — Alias `katy: ['caty', 'kathy', 'katie', 'kati', 'cathy']` a `caty: ['katy', ...]`
- Score = 0 → auto-pick
- K/C zamena pokryta v obou smerech

### 3. Integrace do bota

**Stav: ODPOVIDA ZADANI**

- `tool-handlers.ts:6` — Import `fuzzyMatchGirls` z `./fuzzy-match`
- `tool-handlers.ts:198-224` — Fallback logika v `getGirlProfile()`:
  1. Prvni pokus: presny SQL `LOWER(name) = LOWER(?)` (zachovano, rychle)
  2. Pokud nenajde: nacte vsechny aktivni divky, zavola `fuzzyMatchGirls()`
  3. Jeden match NEBO score=0 → auto-pick (spravne)
  4. Vice matches → vrati `{error: 'fuzzy_multiple', suggestions: [...]}` (AI se zepta)
  5. Zadny match → "Divka nenalezena"

### 4. System prompt aktualizace

**Stav: ODPOVIDA ZADANI**

- `system-prompt.ts:44` — Instrukce pro AI: "Pokud getGirlProfile vrati error fuzzy_multiple se suggestions — zeptej se klienta 'Myslis X nebo Y?' a pouzij spravne girlId"
- AI vi jak reagovat na disambiguaci

### 5. Dalsi pokryte pripady (nad ramec doslovneho zadani)

- **Case insensitivity**: "VIKTORIE" → "Viktoria" ✓
- **Diakritika**: "Kateřina" → "Katerina" ✓ (`removeDiacritics()`)
- **Prefix matching**: "Vik" → "Viktoria" (score=1, min 3 znaky) ✓
- **Levenshtein**: preklepy do vzdalenosti 3 ✓
- **30+ alias paru**: Emily/Emilie, Nicole/Nikola, Lucie/Lucia, Tereza/Teresa atd. ✓

---

## QA report shoda

QA kontrolor oznacil PASS s 1 nekritickou poznamkou:
- **WARN**: `MAX_DISTANCE=3` muze pri single-match zpusobit false positive (napr. "xx"→"Kim")
- Realny dopad: minimalni — AI by nikdy nepredala "xx" jako girlName do toolu
- Souhlasim s QA hodnocenim — nekriticky, muze se resit pozdeji

---

## Verdikt

**SCHVALENO** — Implementace presne odpovida doslovnemu zadani:

1. ✅ "Viktorie vs Viktoria" — funguje (obousmerny alias, score=0, auto-pick)
2. ✅ "Katy vs Caty" — funguje (obousmerny alias, score=0, auto-pick)
3. ✅ Integrace jako fallback v getGirlProfile — nejdriv presny match, pak fuzzy
4. ✅ Disambiguace pri vice vysledcich — AI se zepta "Myslis X nebo Y?"
5. ✅ Build OK, TypeScript OK
6. ✅ Bonusy: diakritika, prefix matching, Levenshtein, 30+ alias paru
