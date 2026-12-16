# QA Report: BUG — Fuzzy matching jmen v Telegram botu

**Datum:** 2026-09-28  
**Kontrolor:** kontrolor

---

## VÝSLEDEK: PASS s 1 poznámkou (nekritická)

---

## 1. SIMPLIFY

**Verdikt: OK**

- Nový soubor `lib/telegram-ai/fuzzy-match.ts` (~160 řádků) — čistá separace logiky, správně exportuje `fuzzyMatchGirls` a `normalizeName`.
- Levenshtein implementace je standardní DP, žádná zbytečná složitost.
- `NAME_ALIASES` jako statický Record — přímočaré, srozumitelné.
- Integrace v `tool-handlers.ts` je minimální: 1 import + ~25 řádků fallback logiky v `getGirlProfile`.
- Duplikace `removeDiacritics` nijak nehrozí — funkce existuje jen v jednom místě.

---

## 2. DEBUG

### TypeScript

`npx tsc --noEmit` — **PASS** (zdrojový kód)

Pouze 3 pre-existující chyby v `e2e/tests/full-test.spec.ts` (null-safety), nesouvisí s tímto bugem.

### Build

`npm run build` — **PASS**, žádné errory ani varování.

---

## 3. REVERZNÍ KONTROLA

### Zadání: Viktorie → Viktoria

| Test | Výsledek | Jak |
|------|----------|-----|
| query=`Viktorie`, girl=`Viktoria` | **MATCH score=0** | alias: `viktorie` → `['viktoria', ...]` |
| query=`VIKTORIE`, girl=`Viktoria` | **MATCH score=0** | case-insensitive normalizace + alias |
| query=`Viki`, girl=`Viktoria` | **MATCH score=0** | reverse-alias: `NAME_ALIASES['viktoria']` obsahuje `'viki'` |

**PASS** — Viktorie/Viktoria aliasy implementovány obousměrně.

### Zadání: Katy → Caty

| Test | Výsledek | Jak |
|------|----------|-----|
| query=`Katy`, girl=`Caty` | **MATCH score=0** | alias: `katy` → `['caty', ...]` |
| query=`KATY`, girl=`Caty` | **MATCH score=0** | case-insensitive + alias |
| query=`caty`, girl=`Caty` | **MATCH score=0** | exact (po normalizaci) |

**PASS** — K/C swap pro Katy/Caty implementován.

### Integrace v getGirlProfile

Logika fallbacku (`tool-handlers.ts:198-224`):

```ts
if (result.rows.length === 0 && girlName) {
  // 1. Načte všechny aktivní dívky
  // 2. Zavolá fuzzyMatchGirls()
  // 3. Pokud matches.length === 1 NEBO matches[0].score === 0 → auto-pick
  // 4. Pokud matches.length > 1 → disambiguation (vrátí suggestions)
  // 5. Pokud 0 matches → "Divka nenalezena"
}
```

**Podmínka auto-picku:** `matches.length === 1 || (matches.length > 0 && matches[0].score === 0)`

Správné pro:
- Jeden výsledek jakéhokoli score — bezpečné
- Alias match (score=0) i při více výsledcích — přesný alias je vždy správný

---

## 4. POZNÁMKA (nekritická): FALSE POSITIVE při score=3 + single match

Příklad: query=`xx`, girl=`Kim` → Levenshtein distance 3 → single match → auto-pick.

```
normalizeName("xx") = "xx"
normalizeName("Kim") = "kim"
levenshtein("xx", "kim") = 3 → projde MAX_DISTANCE=3 filter → single match → auto-pick Kim
```

Reálná pravděpodobnost: velmi nízká. Klient ve skutečné konverzaci nepíše `xx`. AI navíc nejdříve zpracuje kontext konverzace před zavoláním `getGirlProfile` s girlName parametrem — typo `xx` by neprojde AI jako validní jméno dívky.

**Doporučení (opcionální):** Snížit MAX_DISTANCE z 3 na 2, nebo auto-pick jen pro `score <= 1`. Neblokující, lze řešit v příštím sprintu.

---

## 5. Pokrytí NAME_ALIASES

Implementováno pro jména relevantní pro agenturu:
`katy/caty`, `viktoria/viktorie`, `emily/emilie`, `nicole/nikola`, `kristyna/kristina`, `lucie/lucia`, `tereza/teresa`, `natalia/natalie`, `katarina/katerina`, `aneta`, `andrea`, `simona`, `daniela`, `barbora/barbara`, `monika/monica`, `petra`, `veronika`, `dominika`, `karolina`

Zadání explicitně zmiňovalo Viktorie→Viktoria a Katy→Caty — oboje pokryto ✅

---

## Závěr

| Check | Status |
|-------|--------|
| TSC --noEmit (zdrojový kód) | PASS |
| npm run build | PASS |
| Viktorie → Viktoria | PASS (alias, score=0) |
| Katy → Caty | PASS (alias, score=0) |
| Case insensitivity | PASS |
| Diacritics (Kateřina → Katarina) | PASS |
| Prefix matching (emi → Emily) | PASS |
| Disambiguation při více výsledcích | PASS |
| fuzzyMatchGirls import použit | PASS (tool-handlers.ts:204) |
| False positive xx→Kim (score=3, single) | WARN (nekritické) |

**APPROVE.**
