# PLAN: Fix checkAvailability — nerespektuje Emily pravidla a booking délku

**Datum:** 2026-09-21

---

## Problém

Bot ukazuje Emily volný slot 15:30 v úterý. Ale Emily dělá POUZE 60 min a směna končí 16:00.
15:30 + 60 = 16:30 > 16:00 → slot je NEPOUŽITELNÝ.

**Zasažené funkce:**
1. `checkAvailability()` v tool-handlers.ts:289-371 — vlastní duplicitní slot generace, nerefaktorovaná
2. `getAvailableSlots()` v booking-flow.ts:1112-1179 — sdílená funkce, TAKÉ má bug

Obě funkce generují 30-min sloty kde `slot_start < shift_end`, ale NEKONTROLUJÍ zda se do slotu vejde minimální povolená booking délka.

---

## Root cause analýza

### Řetězec volání pro AI bota:

```
Klient: "Kdy má Emily volno?"
  → AI tool: checkAvailability(girlId=28, date='2026-09-23')
    → tool-handlers.ts:360: for (m = shiftStartMin; m < shiftEndMin; m += 30)
    → Vrátí slot 15:30 jako volný (15:30 < 16:00 ✓)
  → AI bot řekne: "Emily má volno v 15:30"
```

### Řetězec volání pro booking flow:

```
Klient klikne startBookingFlow pro Emily 15:30
  → booking-flow.ts:getAvailableSlots() vrátí 15:30 jako volný (STEJNÝ bug)
  → Klient klikne 15:30
  → handleTimeSelected → getAvailableDurations(28, date, '15:30')
    → maxDuration = 16:00 - 15:30 = 30 min
    → allowedDurations = [60] (Emily)
    → filteredDurations = [60].filter(d => d <= 30) = [] (prázdné!)
  → Bot: "Žádné dostupné délky" ← ŠPATNÝ UX, slot neměl být nabídnut
```

### Proč to funguje pro ostatní dívky:

Ostatní dívky mají `booking_allowed_durations = NULL` → default `[30, 45, 60, 90, 120]`.
Slot 15:30 se směnou do 16:00 → maxDuration = 30 min → [30].filter(d => d <= 30) = [30] → OK, 30 min se nabídne.

Pro Emily (pouze 60 min) → [60].filter(d => d <= 30) = [] → FAIL.

---

## Navržené řešení

### Priorita 1: Fix `getAvailableSlots()` — přidat minimum duration check

**Soubor: `lib/telegram-ai/booking-flow.ts`** — funkce `getAvailableSlots` (řádek 1112)

`getGirlBookingConfig()` už vrací `allowedDurations` (řádek 1120). Funkce ho ale NEPOUŽÍVÁ.

**Současný kód (řádek 1170-1176):**
```ts
const freeSlots: string[] = [];
for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
  const isBlocked = blockedRanges.some(b => m < b.end + config.breakMinutes && m + 30 > b.start - config.breakMinutes);
  if (!isBlocked && m >= currentMin) {
    freeSlots.push(...);
  }
}
```

**Nový kód:**
```ts
// Calculate minimum bookable duration for this girl
const minDuration = config.allowedDurations
  ? Math.min(...config.allowedDurations)  // Emily: min([60]) = 60
  : 30;                                    // Default: 30 min (smallest pricing plan)

const freeSlots: string[] = [];
for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
  const isBlocked = blockedRanges.some(b => m < b.end + config.breakMinutes && m + 30 > b.start - config.breakMinutes);
  if (isBlocked || m < currentMin) continue;

  // Check if minimum duration fits before shift end
  if (m + minDuration > shiftEndMin) continue;

  // Check if minimum duration fits before next blocked range (with break)
  const nextBlock = blockedRanges
    .filter(b => b.start > m)
    .sort((a, b) => a.start - b.start)[0];
  if (nextBlock && m + minDuration > nextBlock.start - config.breakMinutes) continue;

  freeSlots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
}
```

**Co se změní pro Emily (úterý, shift 10:30-16:00, bookings 10:30-15:00):**
- PŘED: volné sloty `[15:00, 15:30]` (obojí < 16:00)
- PO: `minDuration = 60`, slot 15:30 → 15:30+60=16:30 > 16:00 → VYFILTROVÁNO
- Slot 15:00 → 15:00+60=16:00 = 16:00 → PŘESNĚ na hranici → PONECHÁNO (= je OK)

**Co se změní pro ostatní dívky:**
- `minDuration = 30` (default) → slot 15:30 → 15:30+30=16:00 ≤ 16:00 → PONECHÁNO (beze změny)
- Žádná regrese pro dívky bez `booking_allowed_durations`

### Priorita 2: Refaktorovat `checkAvailability()` na `getAvailableSlots()`

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `checkAvailability` (řádek 289-371)

Nahradit celou vlastní implementaci voláním `getAvailableSlots()`:

**Současný kód (řádky 289-371):** ~83 řádků s vlastní slot logikou

**Nový kód:**
```ts
async function checkAvailability(input: Record<string, unknown>): Promise<string> {
  const girlId = Number(input.girlId);
  const date = String(input.date);

  // 1. Check if girl is working
  const calendarGirls = await getCalendarGirls(date);
  const girl = calendarGirls.find((g) => g.id === girlId);

  if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) {
    return JSON.stringify({ available: false, reason: 'Divka v tento den nepracuje.' });
  }

  // 2. Get free slots using shared logic (includes bookings, drafts, locks, per-girl config, min duration check)
  const freeSlots = await getAvailableSlots(girlId, date);

  return JSON.stringify({
    available: freeSlots.length > 0,
    date,
    shift: `${girl.shiftStart}-${girl.shiftEnd}`,
    freeSlots,
    count: freeSlots.length,
  });
}
```

**Výhody:**
- Eliminuje ~60 řádků duplicitního kódu
- Automaticky dostane fix z Priority 1 (min duration check)
- Opravuje existující subtle bug: break buffer jen jednosměrný (za booking), ale booking-flow.ts ho aplikuje obousměrně
- `getAvailableSlots` je už importovaná na řádku 4 — žádná změna importů

---

## Soubory k editaci

| Soubor | Řádky | Změna |
|--------|-------|-------|
| `lib/telegram-ai/booking-flow.ts` | 1170-1176 | `getAvailableSlots()` — přidat min duration check |
| `lib/telegram-ai/tool-handlers.ts` | 289-371 | `checkAvailability()` — nahradit voláním `getAvailableSlots()` |

**Celkem: 2 soubory**

---

## Dopad fixu

### `getAvailableSlots()` používají:

1. **`startBookingFlow()`** (booking-flow.ts:130) — generuje time slot keyboard
2. **`getAvailableGirls()`** (tool-handlers.ts:106) — filtruje dívky s plným rozvrhem
3. **`checkAvailability()`** — po refaktoru bude taky volat tuto funkci

Všechna 3 místa automaticky dostanou min duration check.

### Edge cases:

1. **Emily slot přesně na hranici:** 15:00 + 60 = 16:00 (= shiftEnd) → PONECHAT. Podmínka je `m + minDuration > shiftEndMin` (strict >), takže 16:00 = 16:00 projde.

2. **Emily se 2 bookingama blízko sebe:** Booking 12:00-13:00, příští 14:00-15:00. Slot 13:00 → 13:00+60=14:00, next blocked 14:00, with break: 14:00-10=13:50. 13:00+60=14:00 > 13:50 → VYFILTROVÁNO. Ale to je ŠPATNĚ — 60 min se vejde (13:00-14:00). Problém: break minutes se odečítají od next block start, ale break by měl být PO bookingu, ne PŘED dalším.

   **Řešení:** Podmínka pro next-block check by měla být: `m + minDuration + config.breakMinutes > nextBlock.start`. Tedy: "Vejde se minDuration + pauza před dalším bookingem?"

   ```ts
   if (nextBlock && m + minDuration + config.breakMinutes > nextBlock.start) continue;
   ```

   Příklad: slot 13:00, minDuration 60, break 10, nextBlock 14:00 → 13:00+60+10=14:10 > 14:00 → VYFILTROVÁNO. Ale to je stále správné — 60 min (13:00-14:00) + 10 min pauza = 14:10, ale dalšÍ booking začíná 14:00. Opravdu se tam 60 min + pauza nevejde.

   Nicméně: pokud pauza NENÍ povinná (je jen buffer), pak slot 13:00 s 60 min by měl být nabídnut — a pauza se jen zkrátí. Záleží na business pravidlech.

   **Doporučení:** Zůstat konzistentní s existující logikou v `isBlocked` check, kde break je zahrnuta. Slot 13:00 s min 60 min a break 10 min se NEVEJDE před booking v 14:00, takže VYFILTROVAT je SPRÁVNÉ. Pokud by pauza měla být flexibilní, to je jiný task.

3. **Dívka bez `booking_allowed_durations`:** minDuration = 30 → chování se nemění (30 je stávající implicitní minimum, protože sloty se generují po 30 min).

---

## Co NEMĚNIT

- `getAvailableDurations()` — správně filtruje délky podle maxAvailable, žádná změna potřeba
- `handleTimeSelected()` — nový klient filter (Fix 2 z Task #36) je nezávislý
- `getGirlBookingConfig()` — vrací `allowedDurations`, bez změny
- `booking-actions.ts` — operátorská verze, nesouvisí

---

## Pořadí implementace

1. **Priorita 1:** Fix `getAvailableSlots()` v booking-flow.ts (min duration check)
2. **Priorita 2:** Refaktor `checkAvailability()` v tool-handlers.ts (nahradit `getAvailableSlots()`)

Priorita 2 závisí na Prioritě 1 — po refaktoru checkAvailability automaticky dostane fix.
