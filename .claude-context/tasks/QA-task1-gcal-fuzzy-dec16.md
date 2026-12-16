# QA Report — TASK #1: GCal Fuzzy Client Matching
**Datum:** 2026-12-16
**Kontrolor:** kontrolor agent

---

## Výsledek: SCHVÁLENO s poznámkou

---

## 1. Porovnání s plánem (reverzní kontrola)

Plán (`PLAN-gcal-visits-trust-dec16.md`) definoval 3 kroky:

| Krok | Zadání | Implementace | Stav |
|------|--------|--------------|------|
| Step 1 | Webhook: fetch girl name + strip z event summary | ✅ Přidáno (řádky 41-45, 118-122 v route.ts) | OK |
| Step 2 | Nový soubor `lib/gcal-client-match.ts` s `findClientFuzzy()` | ✅ Vytvořeno | OK |
| Step 3 | Webhook + Cron: použít `findClientFuzzy` místo exact match | ✅ Obě místa používají `findClientFuzzy` | OK |

---

## 2. Analýza `lib/gcal-client-match.ts`

### Funkce `findClientFuzzy(clientName: string): Promise<number | null>`

**Match pořadí (správně implementováno):**
1. Exact match na `nickname` — OK
2. Exact match na `client_number` — OK
3. LIKE prefix match (nickname startsWith clientName OR clientName startsWith nickname) — OK

**Edge case ochrana:**
- `if (!clientName || clientName === 'Google Calendar') return null` — OK, chrání před prázdným vstupem
- `ORDER BY total_visits DESC LIMIT 1` — OK, při více fuzzy shodách vybere nejestablishovanějšího klienta

**Drobná odchylka od plánu:**
- Plán v Step 2 zahrnoval `SELECT id, nickname FROM booking_clients` v fuzzy query (vybíral i `nickname`)
- Implementace vrací pouze `SELECT id` — funkce vrací jen `number | null`, nickname není potřeba
- **Hodnocení: OK — správné zjednodušení, return type funkce je `number | null`**

---

## 3. Analýza `app/api/webhooks/gcal/route.ts`

**Girl name fetch (řádky 41-45):**
```ts
const girlRow = await db.execute({
  sql: 'SELECT name FROM girls WHERE id = ?',
  args: [girlId],
});
const girlName = girlRow.rows[0]?.name ? String(girlRow.rows[0].name) : '';
```
Přesně odpovídá plánu. Fallback na prázdný string je bezpečný.

**Girl name strip (řádky 118-122):**
```ts
const clientName = event.summary
  .replace(/^Rezervace:\s*/i, '')
  .replace(/^Booking:\s*/i, '')
  .replace(new RegExp(`^${girlName}\\s*`, 'i'), '')
  .trim() || 'Google Calendar';
```
Odpovídá plánu i cron implementaci — konzistentní.

**Fuzzy client lookup (řádky 126-138):**
```ts
const foundClientId = await findClientFuzzy(clientName);
if (foundClientId) {
  clientId = foundClientId;
} else {
  // create new GCAL- client
}
```
Odpovídá plánu.

---

## 4. Analýza `app/api/cron/gcal-sync/route.ts`

**Girl name strip (řádky 138-142):**
Implementace identická s webhookem — OK.

**Fuzzy client lookup (řádky 146-159):**
Implementace identická s webhookem — OK.

**Cleanup query (řádky 31-44):**
Plán říkal "Keep it" — zachována. OK.

---

## 5. TypeScript check

```
npx tsc --noEmit → Exit code 1
```

**Chyby (3x, všechny v `e2e/tests/full-test.spec.ts:26`):**
- `TS18047: 'sidebarText' is possibly 'null'`

**Závěr: Nesouvisí s implementací TASK #1.** Jde o pre-existující chybu v e2e test souboru, které neovlivňují produkční build. Aplikační kód (lib/, app/) je bez TS chyb.

---

## 6. Nalezená rizika

### Nízká priorita — potenciální RegEx injection
**Soubor:** `app/api/webhooks/gcal/route.ts:121` a `app/api/cron/gcal-sync/route.ts:141`
```ts
.replace(new RegExp(`^${girlName}\\s*`, 'i'), '')
```
Pokud by `girlName` obsahoval RegEx speciální znaky (např. `Kristýna (Praha)`), mohlo by to způsobit chybu.

**Reálné riziko:** Nízké — jméno dívky se nastavuje ručně adminem v DB, není to user input. Ale přesto stojí za zmínku.

**Doporučení (nezávazné):** Přidat escape: `girlName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`.

---

## 7. Duplicitní kód webhook ↔ cron

Event processing loop je v podstatě duplikovaný mezi webhookem a cronem (~90 řádků identické logiky). Plán to neřešil, takže to není chyba implementace — je to existující architektonické rozhodnutí. Zaznamenáno pro případný budoucí refactor.

---

## Závěr

TASK #1 je implementován správně a úplně.
- Všechny 3 kroky plánu jsou splněny
- TypeScript chyby nesouvisí s touto implementací
- Jedno drobné riziko (RegEx bez escape) je nízké priority

**SCHVÁLENO.**
