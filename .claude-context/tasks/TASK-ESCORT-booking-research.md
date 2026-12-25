# TASK: Hloubkový audit escort režimu v booking systému

**Datum:** 2026-12-16
**Zadání:** Kompletní seznam VŠECH míst kde se musí udělat změna pro escort režim v booking systému — sloty, booking validation, bot flow, admin UI, veřejné stránky.

---

## KLÍČOVÝ PROBLÉM

Celý booking systém (admin panel, TG bot, NewBookingForm) stojí na jednom vzoru:

```ts
isWorking = shiftStart !== null && shiftEnd !== null
```

Escort režim (`exception_type = 'escort'`) nastaví `shiftStart = null, shiftEnd = null` → dívka je **neviditelná** pro booking systém i když je "online". Bez shiftStart/shiftEnd nelze spočítat sloty.

**Rozhodnutí k implementaci:**
Escort dny dostanou **syntetický rozsah** (konfigurovaný v DB nebo hardcoded, např. `10:00–02:00`), aby slot engine fungoval. Alternativně: escort = booking pouze manuálně (bez slot nabídek). Uživatel musí rozhodnout.

---

## KOMPLETNÍ SEZNAM MÍST K ÚPRAVĚ

### VRSTVA 1: Databáze

| # | Soubor | Řádek | Co | Změna | Priorita |
|---|--------|-------|----|-------|----------|
| 1 | `docs/secretstory-export/schedule_exceptions.sql` | — | CHECK constraint `IN ('unavailable','custom_hours')` | Přidat `'escort'` → SQLite RECREATE tabulky | MUST |
| 2 | `lib/db.ts` | — | Migrace | Přidat named migration (vzor: `shift_requests_custom` řádky 136-165): DROP + CREATE schedule_exceptions s novým CHECK | MUST |

**Stav:** Toto je již popsáno v TASK-ESCORT-plan.md. `exception_type = 'escort'` JIŽ funguje v queries.ts (isEscortToday handling) a v admin UI (TodayPanel). Migrace pravděpodobně proběhla. Ověřit v `lib/db.ts` jestli migrace existuje.

---

### VRSTVA 2: Booking queries (admin booking panel)

| # | Soubor | Řádek | Funkce | Problém | Změna |
|---|--------|-------|--------|---------|-------|
| 3 | `lib/booking-queries.ts` | 121 | `getCalendarGirls()` | `isWorking: shiftStart !== null && shiftEnd !== null` — escort dny mají null/null → `isWorking = false` | Přidat: `if (exType === 'escort') { shiftStart = ESCORT_DEFAULT_START; shiftEnd = ESCORT_DEFAULT_END; }` NEBO přidat `isEscortToday` flag a `isWorking = true` pro escort |
| 4 | `lib/booking-queries.ts` | 92-94 | `getCalendarGirls()` SQL ORDER BY | `CASE WHEN gs.start_time IS NOT NULL...` — escort bez start_time padne do ELSE (sort na konec) | Přidat CASE pro `se.exception_type = 'escort'` → rank 0 |
| 5 | `lib/booking-queries.ts` | 294 | `computeDayStats()` | `workingGirls: girls.filter(g => g.isWorking).length` — escort dívky nejsou počítány | Automaticky vyřešeno jakmile #3 opraví isWorking |
| 6 | `lib/booking-queries.ts` | 48-52 | `WeekGirlSchedule` interface | `shifts: Map<number, { start, end, location }>` — escort nemá start/end | Přidat `isEscort?: boolean` do shift info |

---

### VRSTVA 3: Booking actions (admin operator panel)

| # | Soubor | Řádek | Funkce | Problém | Změna |
|---|--------|-------|--------|---------|-------|
| 7 | `lib/booking-actions.ts` | 283-309 | `getAvailableGirls()` | Mapuje exception_type → shiftStart/shiftEnd. Pro `escort` NEMÁ branch → padne do default (null/null) → `isWorking: false` (řádek 302) | Přidat: `else if (exType === 'escort') { shiftStart = ESCORT_START; shiftEnd = ESCORT_END; }` |
| 8 | `lib/booking-actions.ts` | 346-357 | `getAvailableSlots()` | `if (exType === 'unavailable') return []` — OK. Ale pro escort: `if (!shiftStart \|\| !shiftEnd) return []` (řádek 357) → **ZERO SLOTS** | Přidat escort branch: `if (exType === 'escort') { shiftStart = ESCORT_START; shiftEnd = ESCORT_END; }` |
| 9 | `lib/booking-actions.ts` | 528-537 (v createBooking) | `createBooking()` location lookup | Hledá `girl_schedules.location_id` pro daný den → escort nemá location | Escort → `location_id = NULL` (už je nullable, OK). Přidat komentář. |
| 10 | `lib/booking-actions.ts` | 477-500 (v createBooking) | `createBooking()` conflict check | Kontroluje `start_time < ? AND end_time > ?` — time-range based, funguje i pro escort (pokud čas existuje) | OK pokud slot engine vrací validní časy. **Bez změny.** |
| 11 | `lib/booking-actions.ts` | 688-700 | `createBreak()` location lookup | Hledá `girl_schedules.location_id` — escort nemá záznam | Escort → location_id = NULL (už nullable). **Bez změny.** |

---

### VRSTVA 4: Telegram bot — tool handlers

| # | Soubor | Řádek | Funkce | Problém | Změna |
|---|--------|-------|--------|---------|-------|
| 12 | `lib/telegram-ai/tool-handlers.ts` | 85 | `getAvailableGirls()` | `calendarGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd)` — escort filtrováno pryč | Závisí na #3 (getCalendarGirls fix). Pokud CalendarGirl dostane syntetický shift → automaticky OK. Jinak přidat `\|\| g.isEscortToday` |
| 13 | `lib/telegram-ai/tool-handlers.ts` | 91-95 | `getAvailableGirls()` today filter | `g.shiftEnd!.split(':')` — pokud shiftEnd=null → crash | Závisí na #3. Pokud syntetický shift → OK. |
| 14 | `lib/telegram-ai/tool-handlers.ts` | 153-163 | `getAvailableGirls()` caption | `isEscort = g.girlType === 'escort_only' \|\| g.girlType === 'both'` — ale escort DAY pro apartment girl NEBUDE zachycen | Přidat: `const isEscort = g.girlType === 'escort_only' \|\| g.girlType === 'both' \|\| g.isEscortToday` (pokud CalendarGirl dostane isEscortToday flag) |
| 15 | `lib/telegram-ai/tool-handlers.ts` | 296-299 | `searchGirls()` availability filter | `calendarGirls.filter(cg => cg.isWorking)` — escort miss | Závisí na #3 |
| 16 | `lib/telegram-ai/tool-handlers.ts` | 315 | `checkAvailability()` | `if (!girl \|\| !girl.isWorking \|\| !girl.shiftStart \|\| !girl.shiftEnd)` → escort = "nepracuje" | Závisí na #3. Přidat escort awareness: `if (!girl \|\| (!girl.isWorking && !girl.isEscortToday))` |
| 17 | `lib/telegram-ai/tool-handlers.ts` | 325 | `checkAvailability()` shift display | `shift: \`${girl.shiftStart}-${girl.shiftEnd}\`` — escort nemá shift → null-null | Přidat: escort → `shift: 'Escort (flexibilní)'` nebo syntetický rozsah |
| 18 | `lib/telegram-ai/tool-handlers.ts` | 356 | `getWeekSchedule()` | `if (!girl \|\| !girl.isWorking \|\| !girl.shiftStart \|\| !girl.shiftEnd)` → escort = nepracuje | Závisí na #3 |

---

### VRSTVA 5: Telegram bot — booking flow

| # | Soubor | Řádek | Funkce | Problém | Změna |
|---|--------|-------|--------|---------|-------|
| 19 | `lib/telegram-ai/booking-flow.ts` | 2573-2578 | `getAvailableSlots()` | `if (!girl \|\| !girl.isWorking \|\| !girl.shiftStart \|\| !girl.shiftEnd) return []` — **ESCORT → ZERO SLOTS** | Závisí na #3. Pokud CalendarGirl má syntetický shift → automaticky OK |
| 20 | `lib/telegram-ai/booking-flow.ts` | 2615 | `getAvailableSlots()` | `computeFreeSlots(girl.shiftStart, girl.shiftEnd, ...)` — volá s null → crash | Závisí na #3 |
| 21 | `lib/telegram-ai/booking-flow.ts` | 2619-2668 | `computeFreeSlots()` | Celý algoritmus závisí na `shiftStart/shiftEnd` pro vytvoření time grid | Pokud dostane syntetický rozsah → funguje automaticky |
| 22 | `lib/telegram-ai/booking-flow.ts` | 2676 | `filterGirlsWithSlots()` | `calGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd)` | Závisí na #3 |
| 23 | `lib/telegram-ai/booking-flow.ts` | 143 | `startBookingFlow()` | `getAvailableSlots(girlId, date)` — volá chain → závisí na #19 | Tranzitivně závisí na #3 |
| 24 | `lib/telegram-ai/booking-flow.ts` | 208 | `showDurationSelection()` | `getAvailableSlots(girlId, date, autoDir)` — same chain | Tranzitivně závisí na #3 |

---

### VRSTVA 6: Telegram bot — AI tool definitions

| # | Soubor | Řádek | Problém | Změna |
|---|--------|-------|---------|-------|
| 25 | `lib/telegram-ai/tools.ts` | 7 | `getAvailableGirls` description: "Vrati seznam divek ktere pracuji" | Přidat do description: "Vcetne escort divek ktere jsou dnes online" |
| 26 | `lib/telegram-ai/tools.ts` | 59-60 | `checkAvailability` description: "Zkontroluje volne casove sloty" | Přidat poznámku: "Pro escort divky vraci flexibilni sloty v ramci disponibility" |

---

### VRSTVA 7: Admin UI — NewBookingForm (operator booking panel)

| # | Soubor | Řádek | Problém | Změna |
|---|--------|-------|---------|-------|
| 27 | `components/booking/NewBookingForm.tsx` | 131 | `getAvailableGirls(date)` → volá booking-actions | Tranzitivně závisí na #7 (getAvailableGirls fix). Pokud #7 je opraven → escort dívky se zobrazí. |
| 28 | `components/booking/NewBookingForm.tsx` | 141 | `getAvailableSlots(selectedGirlId!, date, duration)` → volá booking-actions | Tranzitivně závisí na #8. Pokud #8 je opraven → escort sloty se zobrazí. |
| 29 | `components/booking/NewBookingForm.tsx` | 54-55 | UI: girls list / slot display | Zvážit vizuální indikaci: "Escort" label u escort dívek v selectu | NICE-TO-HAVE |

---

### VRSTVA 8: Admin schedule UI

| # | Soubor | Řádek | Problém | Stav |
|---|--------|-------|---------|------|
| 30 | `components/admin/schedule/TodayPanel.tsx` | 57-59 | Escort status display | **HOTOVO** — `'Escort (online)'` + toggle buttons (setEscortDay/removeEscortDay) |
| 31 | `app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions.ts` | 88-110 | `setEscortDay()` action | **HOTOVO** — INSERT/REPLACE schedule_exceptions with escort type |
| 32 | `app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions.ts` | 113-130 | `removeEscortDay()` action | **HOTOVO** — DELETE escort exception |
| 33 | `components/admin/schedule/CalendarOverride.tsx` | — | Monthly calendar | Zvážit: escort dny vizuálně odlišit (jiná barva) | NICE-TO-HAVE |
| 34 | `components/admin/schedule/WeeklyScheduleForm.tsx` | — | Weekly form presets | Escort není preset (správně — escort je denní override, ne týdenní) | **BEZ ZMĚNY** |

---

### VRSTVA 9: Veřejné stránky (queries)

| # | Soubor | Řádek | Funkce | Stav |
|---|--------|-------|--------|------|
| 35 | `lib/queries.ts` | 111-168 | `getGirlsWithToday()` | **HOTOVO** — isEscortToday handling, status='working' pro escort |
| 36 | `lib/queries.ts` | 243-316 | 2nd getGirlsWithToday variant | **HOTOVO** — same escort handling |
| 37 | `lib/queries.ts` | 954-995 | `getGirlsForDay()` (rozvrh) | **HOTOVO** — escort returns working, shiftFrom/To=null, locationFilter awareness |
| 38 | `lib/queries.ts` | 1822-1882 | `getGirlScheduleForToday()` (profil) | **HOTOVO** — escort returns {status:'working', isEscortToday:true, shiftFrom:null} |
| 39 | `lib/queries.ts` | 1897-2005 | `getGirlWeeklySchedule()` (profil widget) | **HOTOVO** — escort → {isOff:false, isEscort:true, from:null, to:null} |
| 40 | `lib/queries.ts` | 2266-2477 | `getGirlsForListing()` (/divky) | **HOTOVO** — SQL CASE pro escort status_rank=1, working_now=1 |

---

### VRSTVA 10: Veřejné komponenty

| # | Soubor | Řádek | Stav |
|---|--------|-------|------|
| 41 | `components/girl/GirlCard.tsx` | 135-139 | **HOTOVO** — escort badge "Dnes Escort" |
| 42 | `components/girl/GirlCard.tsx` | 183-189 | **HOTOVO** — escort_only location label |
| 43 | `components/profil/ProfilHero.tsx` | 190-204 | **ČÁSTEČNĚ** — `isEscort = girlType === 'escort_only'` ale NEMÁ `isEscortToday` awareness. Status text: `shiftFrom && shiftTo` → escort nemá → null | Přidat: `isEscortToday` handling pro status text "Dnes Escort" |
| 44 | `components/profil/ProfilStickyCta.tsx` | 35 | **ČÁSTEČNĚ** — `district = girlType === 'escort_only' ? 'Escort'` ale escort DAY pro apartment girl nemá handling | Přidat: `if (isEscortToday) district = 'Escort'` |

---

### VRSTVA 11: Cron jobs

| # | Soubor | Problém | Stav |
|---|--------|---------|------|
| 45 | `app/api/cron/cleanup-daily-overrides/route.ts` | Maže `schedule_exceptions WHERE date <= today` | **OK** — maže VŠECHNY exception types včetně escort. Auto-cleanup funguje. |
| 46 | `app/api/cron/shift-activate/route.ts` | Aktivuje shift_requests do girl_schedules | **BEZ ZMĚNY** — escort je exception, ne schedule |

---

## SHRNUTÍ: CENTRÁLNÍ FIX vs. DISTRIBUOVANÝ

### Varianta A: Syntetický rozsah (DOPORUČENO)

Opravit **3 centrální funkce** které tvoří základ pro všechny ostatní:

1. **`getCalendarGirls()`** (booking-queries.ts:99-124) — přidat escort branch:
   ```ts
   if (exType === 'escort') {
     shiftStart = ESCORT_DEFAULT_START; // "10:00"
     shiftEnd = ESCORT_DEFAULT_END;     // "02:00" (next day)
   }
   ```

2. **`getAvailableGirls()`** (booking-actions.ts:283-309) — přidat escort branch (same pattern)

3. **`getAvailableSlots()`** (booking-actions.ts:346-357) — přidat escort branch (same pattern)

**Výhoda:** 90% downstream kódu (tool-handlers, booking-flow, NewBookingForm, computeDayStats) automaticky funguje díky tranzitivní závislosti.

**Zbývá ručně:** ProfilHero (#43), ProfilStickyCta (#44), TG bot captions (#14), tool descriptions (#25-26).

### Varianta B: Manual-only booking pro escort

Escort dívky se v booking panelu zobrazí jako "Escort (flexibilní)" ale **bez automatických slotů**. Operátor ručně zadá čas.

**Výhoda:** Jednodušší, žádný syntetický rozsah.
**Nevýhoda:** TG bot nemůže nabídnout sloty → klient musí volat/psát. Horší UX.

---

## POČET ZMĚN PO VARIANTÁCH

| Oblast | Varianta A (syntetický) | Varianta B (manual) |
|--------|------------------------|---------------------|
| DB migrace | 0 (už proběhla) | 0 |
| Centrální query fix | 3 funkce | 3 funkce (jiný přístup) |
| Downstream automaticky | ~15 míst | ~5 míst |
| Ruční doladění | 4-5 míst | 10+ míst |
| TG bot plně funkční | ANO | NE (manual only) |
| **Celkem souborů k editaci** | **~5** | **~10+** |

---

## DOPORUČENÍ

**Varianta A (syntetický rozsah)** je jednoznačně lepší:

1. Opravit 3 centrální funkce (getCalendarGirls, getAvailableGirls, getAvailableSlots)
2. Přidat `isEscortToday` flag do `CalendarGirl` interface
3. ProfilHero + ProfilStickyCta: přidat escort day awareness
4. TG bot captions: přidat escort day flag
5. Tool descriptions: aktualizovat

**Konfigurace syntetického rozsahu:**
- Buď hardcoded konstanta `ESCORT_SHIFT_START = '10:00'`, `ESCORT_SHIFT_END = '02:00'`
- Nebo per-girl config v `girls` tabulce (nový sloupec `escort_shift_start`, `escort_shift_end`)
- Doporučení: začít hardcoded, per-girl config jako budoucí rozšíření

**Rizika:**
- Syntetický rozsah se zobrazí v booking panelu → operátor vidí "10:00–02:00" i když dívka reálně začíná ve 14:00. Řešení: v UI zobrazit "Escort (flexibilní)" místo konkrétních časů.
- TG bot nabídne sloty od 10:00 i když dívka není dostupná → řešení: escort sloty jsou "na dotaz" nebo operátor ručně blokuje časy přes pauzy.

---

## IMPLEMENTAČNÍ POŘADÍ

1. **[MUST]** `lib/booking-queries.ts` → `getCalendarGirls()` escort branch + isEscortToday flag
2. **[MUST]** `lib/booking-actions.ts` → `getAvailableGirls()` + `getAvailableSlots()` escort branch
3. **[MUST]** `CalendarGirl` interface → přidat `isEscortToday: boolean`
4. **[SHOULD]** `components/profil/ProfilHero.tsx` → escort day status text
5. **[SHOULD]** `components/profil/ProfilStickyCta.tsx` → escort day district
6. **[SHOULD]** `lib/telegram-ai/tool-handlers.ts` → escort caption + availability checks
7. **[NICE]** `lib/telegram-ai/tools.ts` → updated descriptions
8. **[NICE]** Admin booking panel UI → "Escort" label u dívek
