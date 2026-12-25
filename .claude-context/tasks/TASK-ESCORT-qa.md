# QA Report: Escort režim

**Datum:** 2026-12-17
**Reviewer:** KONTROLOR
**Status:** SCHVÁLENO S VÝHRADAMI

---

## 1. SIMPLIFY — Zbytečná složitost / duplicity

### Nalezené problémy:

**A) `tool-handlers.ts` řádek 85 — filtr stále vyžaduje `shiftStart && shiftEnd`**

```ts
// AKTUÁLNÍ (buggy):
let working = calendarGirls.filter((g) => g.isWorking && g.shiftStart && g.shiftEnd);
```

`getCalendarGirls()` vrací escort dívky s `isWorking: true` ale `shiftStart: null, shiftEnd: null`. Tento filtr je tedy escort dívky odstraní. Escort dívky se v TG botu zobrazí až díky workaroundu na řádku 143 (`shiftStart: cg.shiftStart ?? 'Escort'`), ale samotný filtr `g.shiftStart && g.shiftEnd` je stále False pro escort → **escort dívky nejsou v `working` listu → nejsou odeslány**.

**B) `tool-handlers.ts` řádek 318 — `checkAvailability` blocker:**

```ts
if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) {
  return JSON.stringify({ available: false, reason: 'Divka v tento den nepracuje.' });
}
```

Escort dívka má `isWorking: true` ale `shiftStart: null` → podmínka `!girl.shiftStart` je true → bot říká "nepracuje" i když je na escortu. **TG bot checkAvailability je broken pro escort.**

**C) `tool-handlers.ts` řádek 359 — `getWeekSchedule` blocker:**

```ts
if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) {
  days.push({ ... working: false ... });
}
```

Stejný problém — escort dny se zobrazí jako "nepracuje".

**D) `booking-actions.ts` řádek 357 — `getAvailableSlots` escort blokováno:**

```ts
if (!shiftStart || !shiftEnd) return [];
```

Není escort branch → pro escort dívku vrací nula slotů. Pokud booking-flow zavolá tuto funkci pro escort dívku, dostane prázdné pole. **Admin booking panel a TG booking flow nezobrazí escort dívce žádné sloty.**

**E) `booking-actions.ts` řádek 302 — `getAvailableGirls` escort neukazuje:**

```ts
isWorking: shiftStart !== null && shiftEnd !== null,
```

Chybí escort branch → `isWorking: false` pro escort dívky → **admin booking panel nezobrazí escort dívku jako dostupnou.**

### Pozitivní nálezy:

- `booking-queries.ts` / `getCalendarGirls()` je správně implementován: `isWorking: isEscortDay || (shiftStart !== null && shiftEnd !== null)` — toto je OK.
- `lib/queries.ts` — všechny 6 public query funkcí mají správnou escort logiku.
- DB migrace `schedule_exceptions_escort` je implementována správně vzorem.

---

## 2. DEBUG — Build / TypeScript check

### TypeScript check:
```
npx tsc --noEmit → 3 errors pouze v e2e/tests/full-test.spec.ts
```
Produkční kód: **PASS** — žádné TS chyby.

### Next.js Build:
```
npx next build → ✓ Compiled successfully in 5.2s, ✓ Generating static pages (391/391)
```
Build: **PASS**

---

## 3. REVERZNÍ KONTROLA — zadání bod po bodu

### Zadání uživatele:

| # | Požadavek | Status | Poznámka |
|---|-----------|--------|----------|
| 1 | "zapínat profily holkám i na escort" | ✅ | Admin TodayPanel má tlačítko "Escort dnes" / "Zrušit escort" |
| 2 | "nebudou mít dobu od do" | ✅ | Escort exception má null start_time/end_time |
| 3 | "badge bude 'Dnes Escort' místo hodin" | ✅ | GirlCard, ProfilHero, ProfilStickyCta implementovány |
| 4 | "i dopředu aby byly v kalendáři" | ✅ | `setEscortDay` přijímá libovolné datum, den-override page implementována |
| 5 | "bez lokace, jenom Hlavní město Praha" | ✅ | Správně implementováno v GirlCard + ProfilHero + ProfilStickyCta |
| 6 | "barva fialová (#a855f7)" | ✅ | CSS `.girl-photo-time-escort` používá #a855f7, zlatá odstraněna |
| 7 | "aby na to fungoval i Telegram bot" | ⚠️ | **ČÁSTEČNĚ** — viz bugs B, C |
| 8 | "na rezervace atd, přidala se do systemu rezervací" | ❌ | **BROKEN** — viz bugs D, E — booking panel escort nevidí |
| 9 | "tam je toho víc" (booking flow) | ❌ | TG booking flow escort nepodporuje (nula slotů) |

---

## 4. SHRNUTÍ BUGŮ

### KRITICKÉ (blokující funkčnost):

**BUG-1: `booking-actions.ts` — escort dívky neviditelné v admin booking panelu**
- Soubor: `lib/booking-actions.ts`
- Funkce: `getAvailableGirls()` řádek ~302, `getAvailableSlots()` řádek ~357
- Problém: chybí escort branch — `isWorking: false`, nula slotů
- Fix: přidat `else if (exType === 'escort') { shiftStart = '10:00'; shiftEnd = '02:00'; }` (syntetický rozsah)

**BUG-2: `tool-handlers.ts` — TG bot checkAvailability vrací "nepracuje" pro escort**
- Soubor: `lib/telegram-ai/tool-handlers.ts`
- Funkce: `checkAvailability()` řádek 318, `getWeekSchedule()` řádek 359
- Problém: podmínka `!girl.shiftStart || !girl.shiftEnd` blokuje escort
- Fix: `if (!girl || (!girl.isWorking && !girl.isEscortDay))` nebo přidat speciální handling

**BUG-3: `tool-handlers.ts` — TG bot getAvailableGirls filtruje escort ven**
- Soubor: `lib/telegram-ai/tool-handlers.ts`
- Funkce: `getAvailableGirls()` řádek 85
- Problém: `filter((g) => g.isWorking && g.shiftStart && g.shiftEnd)` — shiftStart null pro escort
- Fix: `filter((g) => g.isWorking)` — isWorking je již true pro escort v getCalendarGirls

### VEDLEJŠÍ (nefatální):

**BUG-4: `globals.css` — plán říkal "zlatá" (plan.md), implementace fialová**
- Jedná se o záměrnou změnu per impl.md ("Barva: FIALOVÁ místo zlaté") — OK, uživatel požadoval #a855f7.

---

## 5. VERDIKT

**Fáze 1–3 (MUST):** ✅ Implementovány správně.
**Fáze 4 (rozvrh):** ✅ Implementováno.
**Fáze 5 (booking):** ❌ BROKEN — `booking-actions.ts` chybí escort branch.
**Fáze 6 (den-override page):** ✅ Implementováno jako "NICE to have".
**TG bot:** ⚠️ Částečně — `getAvailableGirls` captions fungují, ale `checkAvailability` a `getWeekSchedule` a filtr pracujících dívek jsou rozbité.

**Doporučení:** Implementátor musí opravit BUG-1, BUG-2, BUG-3 před merge.
Veřejný web (badge, profil, listing) funguje správně.

---

## 6. SOUBORY K OPRAVĚ

| Soubor | Problém | Priorita |
|--------|---------|----------|
| `lib/booking-actions.ts` | Chybí escort branch v getAvailableGirls + getAvailableSlots | KRITICKÁ |
| `lib/telegram-ai/tool-handlers.ts` | Filtr shiftStart/shiftEnd blokuje escort, checkAvailability + getWeekSchedule broken | KRITICKÁ |
