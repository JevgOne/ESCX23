# QA Report — Real-time Google Contacts Lookup (Task #9)

**Date:** 2026-12-17
**Task:** #3 (QA) → review Task #9 implementace
**Reviewer:** kontrolor

---

## Verdict: FAIL — TypeScript build má nové chyby

Implementace `lookupGoogleContact()` v `lib/booking-actions.ts` je správná.
Avšak `lib/queries.ts` obsahuje **5 nových TS chyb** způsobených změnami v tomto souboru, které musí být opraveny před deploym.

---

## 1. Build Check

```
npx tsc --noEmit
```

**Nové chyby (způsobené uncommitted změnami v lib/queries.ts):**

```
lib/queries.ts(1970,17): error TS2345: Property 'isEscort' is missing in type {...} but required in type 'WeekDaySchedule'.
lib/queries.ts(1984,17): error TS2345: Property 'isEscort' is missing in type {...} but required in type 'WeekDaySchedule'.
lib/queries.ts(1988,15): error TS2345: Property 'isEscort' is missing in type {...} but required in type 'WeekDaySchedule'.
lib/queries.ts(2433,7): error TS2741: Property 'isEscortToday' is missing in type {...} but required in type 'GirlCard'.
lib/queries.ts(2536,7): error TS2741: Property 'isEscortToday' is missing in type {...} but required in type 'GirlCard'.
lib/queries.ts(2737,28): error TS2741: Property 'isEscortToday' is missing in type {...} but required in type 'GirlCard'.
```

**Pre-existující chyby (nesouvisí):**
```
e2e/tests/full-test.spec.ts(26,31/66/102): error TS18047: 'sidebarText' is possibly 'null'.
```

**Příčina:** `lib/queries.ts` byl změněn (pravděpodobně souběžně s Task #9 nebo jako jeho součást). Přidána pole `isEscort` do `WeekDaySchedule` interface a `isEscortToday` do `GirlCard`, ale ne do všech míst kde se tyto typy konstruují:

- `WeekDaySchedule` — `days.push({...})` na řádcích 1970, 1984, 1988 chybí `isEscort: boolean`
- `GirlCard` — objekty na řádcích 2433, 2536, 2737 chybí `isEscortToday: boolean`

---

## 2. Code Review — lib/booking-actions.ts (lookupGoogleContact)

### Funkce lookupGoogleContact() (lines 32–130)

**Správně implementováno:**
- `getSharedAccessToken()` — správně získá OAuth token
- `people:searchContacts` endpoint — správný endpoint pro vyhledávání
- `readMask: 'names,phoneNumbers'` — minimální scopes, OK
- `pageSize: '5'` — rozumný limit pro první match
- Dedup check na `nickname_normalized` a `phone_hmac` před INSERT — správně
- Pokud klient existuje: vrátí `null` (ne duplikát) — správná logika
- Encryption: `encrypt()` + `hmacSearch()` — správně
- `deep_link_token`: `crypto.randomBytes(8).toString('hex')` — 16 hex chars, správně
- `source: 'google_contacts'`, `trust_level: 'new'`, `trust_score: 100` — konzistentní se sync routou
- Try/catch wrapping INSERT — správně, vrátí null při chybě

**Pozorování:**

**[MEDIUM]** Na řádku 76–79: pokud klient s tímto `nickname_normalized` existuje v DB, funkce vrátí `null` a ponechá to na "caller's DB query to find it on retry". Ale **neexistuje žádný retry** — `searchClient()` zavolá `lookupGoogleContact()` pouze pokud DB query vrátila 0 výsledků. Pokud normalizovaná shoda existuje pod jiným názvem (např. DB má "Mustáfa", hledá se "Mustafa" → normalizace obě dá "mustafa"), DB LIKE query to nenajde, `lookupGoogleContact` vrátí null. Výsledek: operátor nedostane žádný výsledek.

Toto je edge case — nastane jen pokud jméno existuje v DB ale LIKE query ho nenajde (pouze díky diakriticé diferenci). Není blokující, ale suboptimální.

**[LOW]** `searchContacts` API je odlišné od `connections` endpointu (používaného v sync). Vyžaduje `people.contacts.readonly` scope. Pokud token nemá tento scope, API vrátí 403 → `res.ok` = false → `return null`. Tiché selhání je OK (graceful degradation).

### Fallback v searchClient() (line 157–163)

```typescript
if (result.rows.length === 0) {
  if (q.length >= 3) {
    return lookupGoogleContact(q);
  }
  return null;
}
```

**Status: CORRECT** — min 3 chars guard, čistá logika.

### Fallback v searchClients() (lines 212–216)

```typescript
if (clients.length === 0 && q.length >= 3) {
  const googleResult = await lookupGoogleContact(q);
  if (googleResult) return [googleResult];
}
```

**Status: CORRECT** — vrátí array s jedním výsledkem konzistentně s návratovým typem.

### Import cleanup

- Statické importy: `crypto`, `encrypt`, `hmacSearch`, `getSharedAccessToken`, `normalizeNickname` — OK
- Odstraněn `await import('./gcal-client-match')` v `createClient()` → nahrazen statickým importem — správně, lepší výkon

---

## 3. Nové TS chyby — Příčina a oprava

`lib/queries.ts` byl součástí uncommitted změn (escort feature). Přidaná pole do interfaces nebyla doplněna do všech konstruktorů.

**Potřebné opravy:**

```typescript
// Řádek 1970 — přidat isEscort: false
days.push({ date, dayOfWeek: dow, from: null, to: null, location: null, isOff: true, isToday, isEscort: false });

// Řádek 1984 — přidat isEscort: false
days.push({ date, dayOfWeek: dow, from: null, to: null, location: null, isOff: true, isToday, isEscort: false });

// Řádek 1988 — přidat isEscort: false
days.push({ date, dayOfWeek: dow, from: displayTime(from), to: displayTime(to), location: locName, isOff: false, isToday, isEscort: false });

// Řádky 2433, 2536, 2737 — přidat isEscortToday: false (nebo true kde relevant)
// (tyto jsou v getGirlsForListing/getGirlsForHashtag mapování — dle kontextu)
```

Chyby jsou v `getGirlWeeklySchedule()` (řádky 1970/1984/1988) a v `getGirlsForListing()`/`getGirlsForHashtag()` (řádky 2433, 2536, 2737).

---

## 4. Souhrn

| Oblast | Status | Závažnost |
|--------|--------|-----------|
| Build — booking-actions.ts | PASS | — |
| Build — queries.ts | **FAIL** — 6 nových TS chyb | **HIGH** |
| lookupGoogleContact() logika | OK | — |
| Dedup check před INSERT | OK | — |
| Encryption (encrypt + hmacSearch) | OK | — |
| Fallback v searchClient() | OK | — |
| Fallback v searchClients() | OK | — |
| Import cleanup | OK | — |
| edge case: normalized match bez LIKE | Medium výhrada | LOW |

---

## Závěr

**FAIL — nelze deployovat.** `lib/queries.ts` má 6 TS chyb (chybějící `isEscort`/`isEscortToday` fieldy v konstruktorech). Implementátor musí doplnit chybějící pole a znovu ověřit build.

Samotná `lookupGoogleContact()` implementace v `booking-actions.ts` je správná a připravena k produkci.
