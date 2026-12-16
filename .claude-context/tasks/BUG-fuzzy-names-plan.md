# BUG: Fuzzy matching jmen v Telegram botu — PLÁN

## Datum: 2026-09-28

## Analýza problému

### Stav implementace

Fuzzy matching **JE již implementovaný** v těchto souborech:
- `lib/telegram-ai/fuzzy-match.ts` (160 řádků) — Levenshtein distance, hardcoded aliasy (Katy/Caty, Viktorie/Viktoria atd.), normalizace diakritiky, prefix match
- `lib/telegram-ai/tool-handlers.ts:197-224` — fuzzy fallback v `getGirlProfile()` — pokud přesná LOWER shoda selže, zavolá `fuzzyMatchGirls()`
- `lib/telegram-ai/system-prompt.ts:44` — instrukce pro Claude: "Pokud getGirlProfile vrati error fuzzy_multiple se suggestions — zeptej se klienta Myslis X nebo Y?"

### Proč je chování nekonzistentní

Fuzzy matching existuje POUZE v `getGirlProfile()`. Ale Claude ne vždy volá `getGirlProfile` jako první:

**Scénář A (funguje):**
```
Klient: "Chci Viktorie"
Claude: getGirlProfile(girlName: "Viktorie")
→ LOWER match selže → fuzzy fallback → najde "Viktoria" (alias match, score 0)
→ vrátí profil Viktorie → Claude má girlId → startBookingFlow(girlId: 5, date: "...")
```

**Scénář B (nefunguje):**
```
Klient: "Chci Viktorie na dnes"
Claude: Ví jméno + den → system prompt říká "startBookingFlow"
Claude: Ale nemá girlId...
→ Buď zavolá getGirlProfile(girlName: "Viktorie") NEBO
→ Pokusí se hádat girlId → error → "Divka nenalezena"
```

**Scénář C (nefunguje):**
```
Klient: "Kdy pracuje Katy?"
Claude: getWeekSchedule(girlId: ???)
→ Nemá girlId, musí nejprve zavolat getGirlProfile
→ Někdy to udělá, někdy ne (závisí na Claude rozhodnutí)
```

### Root cause

1. **Pouze `getGirlProfile` má `girlName` parametr** — ostatní tooly (startBookingFlow, checkAvailability, getWeekSchedule, sendGirlPhoto, subscribeToGirl) přijímají POUZE `girlId`
2. **Claude musí udělat 2 kroky** (getGirlProfile → jiný tool), ale system prompt to neříká explicitně
3. **Claude občas přeskočí getGirlProfile** a pokusí se hádat girlId nebo odpovědí bez toolu

---

## Řešení — 2 fáze

### FÁZE 1: Přidat `girlName` parametr do klíčových toolů (DOPORUČENO)

**Priorita:** VYSOKÁ — řeší root cause
**Soubory:** `lib/telegram-ai/tools.ts`, `lib/telegram-ai/tool-handlers.ts`

Přidat `girlName` jako alternativní parametr do:
- `checkAvailability`
- `getWeekSchedule`
- `startBookingFlow`
- `sendGirlPhoto`
- `subscribeToGirl`

**Implementace v `tools.ts`:**

Ke každému z těchto toolů přidat:
```typescript
girlName: { type: 'string', description: 'Jmeno divky (alternativa k girlId — fuzzy match)' },
```

A změnit `required: ['girlId', ...]` na `required: [...]` (ani girlId ani girlName nejsou required — stačí jedno z nich).

**Implementace v `tool-handlers.ts`:**

Vytvořit helper funkci `resolveGirlId()` která se použije ve všech toolech:

```typescript
async function resolveGirlId(input: Record<string, unknown>): Promise<{
  girlId: number;
  girlName: string;
} | { error: string; suggestions?: Array<{ id: number; name: string }> }> {
  // 1. Pokud máme girlId, ověřit že existuje
  if (input.girlId) {
    const result = await db.execute({
      sql: "SELECT id, name FROM girls WHERE id = ? AND status = 'active' LIMIT 1",
      args: [Number(input.girlId)],
    });
    if (result.rows.length === 0) return { error: 'Divka s timto ID nenalezena.' };
    return { girlId: Number(result.rows[0].id), girlName: String(result.rows[0].name) };
  }

  // 2. Pokud máme girlName, zkusit přesnou shodu + fuzzy fallback
  if (input.girlName) {
    const name = String(input.girlName);

    // Přesná shoda (case-insensitive)
    const exact = await db.execute({
      sql: "SELECT id, name FROM girls WHERE LOWER(name) = LOWER(?) AND status = 'active' LIMIT 1",
      args: [name],
    });
    if (exact.rows.length > 0) {
      return { girlId: Number(exact.rows[0].id), girlName: String(exact.rows[0].name) };
    }

    // Fuzzy fallback
    const allGirls = await db.execute({
      sql: "SELECT id, name FROM girls WHERE status = 'active'",
      args: [],
    });
    const girls = allGirls.rows.map(r => ({ id: Number(r.id), name: String(r.name) }));
    const matches = fuzzyMatchGirls(name, girls);

    if (matches.length === 1 || (matches.length > 0 && matches[0].score === 0)) {
      return { girlId: matches[0].id, girlName: matches[0].name };
    }

    if (matches.length > 1) {
      return {
        error: `Nasla jsem vice moznosti pro "${name}"`,
        suggestions: matches.slice(0, 5).map(m => ({ id: m.id, name: m.name })),
      };
    }

    return { error: `Divka "${name}" nenalezena.` };
  }

  return { error: 'Zadej girlId nebo girlName.' };
}
```

**Použití v tool handlerech:**

Místo:
```typescript
const girlId = Number(input.girlId);
```

Nahradit:
```typescript
const resolved = await resolveGirlId(input);
if ('error' in resolved) {
  if ('suggestions' in resolved) {
    return JSON.stringify({ error: 'fuzzy_multiple', message: resolved.error, suggestions: resolved.suggestions });
  }
  return JSON.stringify({ error: resolved.error });
}
const { girlId, girlName: resolvedName } = resolved;
```

**Dotčené funkce v tool-handlers.ts:**
1. `checkAvailability()` (řádek 291) — přidat resolveGirlId
2. `getWeekSchedule()` (řádek 315) — přidat resolveGirlId
3. `handleSendGirlPhoto()` (řádek 560) — přidat resolveGirlId
4. `handleStartBookingFlow()` (řádek 605) — přidat resolveGirlId
5. `subscribeToGirl()` (řádek 628) — přidat resolveGirlId

**Refactor `getGirlProfile()`:** Použít stejnou `resolveGirlId()` helper funkci (deduplikace kódu na řádcích 172-224).

---

### FÁZE 2: Aktualizovat system prompt (NÍZKÁ PRIORITA)

**Soubory:** `lib/telegram-ai/system-prompt.ts`

Po FÁZI 1 už nebude potřeba 2-krokový flow (getGirlProfile → startBookingFlow). Claude bude moci volat přímo:

```
startBookingFlow(girlName: "Viktorie", date: "2026-09-28")
```

A resolver se postará o fuzzy match. System prompt aktualizovat:

```
## Hlavni flow
1. Klient rika jmeno divky → pouzij girlName parametr PRIMO v toolu (napr. startBookingFlow, getWeekSchedule)
2. Klient chce bookovat → startBookingFlow(girlName: "...", date: "...")
3. Pokud tool vrati "fuzzy_multiple" se suggestions → zeptej se "Myslis X nebo Y?" s girlId
```

Odstranit řádek 44 (pokyn pro `getGirlProfile` fuzzy_multiple) a nahradit obecnějším:
```
Pokud JAKYKOLI tool vrati error "fuzzy_multiple" se suggestions — zeptej se klienta "Myslis X nebo Y?" a pouzij spravne girlId.
```

---

## Soubory k editaci

| Soubor | Změna | Priorita |
|--------|-------|----------|
| `lib/telegram-ai/tool-handlers.ts` | Nová funkce `resolveGirlId()`, refactor 6 toolů | VYSOKÁ |
| `lib/telegram-ai/tools.ts` | Přidat `girlName` parametr do 5 toolů, upravit required | VYSOKÁ |
| `lib/telegram-ai/system-prompt.ts` | Aktualizovat instrukce | STŘEDNÍ |

---

## Testování

### Pozitivní testy:
1. "Chci Katy na dnes" → bot najde Katy (nebo Caty) přes fuzzy match, spustí booking flow
2. "Kdy pracuje Viktorie?" → bot najde Viktorii přes alias, zobrazí rozvrh
3. "Emilly" → bot najde Emily přes alias (score 0)
4. "Luc" → bot najde Lucie přes prefix match (score 1)

### Negativní testy:
5. "xyz" → "Divka nenalezena" (žádný match)
6. "K" → "Zadej girlId nebo girlName" (příliš krátký input, under 3 chars pro prefix)

### Disambiguace:
7. Pokud 2+ dívky mají podobné jméno → bot se zeptá "Myslíš X nebo Y?" s inline tlačítky

### Regresní:
8. Existující flow s girlId (přes getAvailableGirls fotky → klient klikne) stále funguje
9. getGirlProfile(girlId: 5) stále funguje (girlId priorita)

---

## Rizika

- **Nízké:** `resolveGirlId` dělá extra DB query (SELECT všech aktivních dívek) pro fuzzy match. Ale seznam dívek je malý (~13) a query je rychlá.
- **Nízké:** Claude bude mít víc flexibility ale stejný výsledek — místo 2 tool callů (getGirlProfile → startBookingFlow) udělá 1 (startBookingFlow s girlName).
- **Žádné:** Zpětná kompatibilita zachována — girlId parametr stále funguje.
