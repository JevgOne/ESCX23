# EVZEN REVIEW — Task #44: Emily slot fix (commit 844d17b)

**Status: SPLNENO**

---

## Zadani uzivatele

Screenshot ukazal ze bot nabidl Emily slot 15:30 na utery. Emily ma `booking_allowed_durations = [60]` (pouze 60 min) a smena konci v 16:00. 15:30 + 60 = 16:30 presahuje konec smeny -> slot nemel byt nabizen.

---

## Fix 1: minDuration check v getAvailableSlots()

**KOD:** `booking-flow.ts:1170-1187`

```
// Minimum bookable duration for this girl (Emily: 60, default: 30)
const minDuration = config.allowedDurations
  ? Math.min(...config.allowedDurations)
  : 30;

for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
  ...
  // Check if minimum duration fits before shift end
  if (m + minDuration > shiftEndMin) continue;

  // Check if minimum duration + break fits before next blocked range
  if (nextBlock && m + minDuration + config.breakMinutes > nextBlock.start) continue;
  ...
}
```

**ANALYZA:**
- Emily: `allowedDurations = [60]` -> `minDuration = 60`
- Slot 15:30 + 60 = 16:30 > 16:00 (shiftEnd) -> `continue` -> slot se NENABIDNE
- Ostatni divky: `allowedDurations = null` -> `minDuration = 30` (default, zachovano)
- Druha kontrola: i kdyz se slot vejde do smeny, nesmi prekryt dalsi booking (vcetne break)

**VERDIKT: SPLNENO** — Presne resi reportovany bug. Emily 15:30 slot se uz nenabidne.

---

## Fix 2: checkAvailability() refaktor na sdilenou funkci

**KOD:** `tool-handlers.ts:289-311`

Puvodni `checkAvailability()` mel vlastni vypocet slotu (cca 80 radku s duplicitni logikou). Novy kod:

```
async function checkAvailability(input): Promise<string> {
  // ... check if girl is working ...
  const freeSlots = await getAvailableSlots(girlId, date);
  return JSON.stringify({ available: freeSlots.length > 0, ... freeSlots ... });
}
```

**ANALYZA:**
- Import: `tool-handlers.ts:4` — `import { startBookingFlow, getAvailableSlots } from './booking-flow'`
- Komentare v kodu: "Get free slots using shared logic (bookings, drafts, locks, per-girl config, min duration)"
- Vyhoda: vsechny 3 mista pouzivajici slot logiku (booking flow, getAvailableGirls, checkAvailability) nyni volaji JEDNU funkci -> zadna divergence

**VERDIKT: SPLNENO** — Eliminuje riziko ze se minDuration fix neprojevi v checkAvailability.

---

## CELKOVY VERDIKT: SPLNENO

Oba fixy presne odpovidaji zadani:
1. Emily 15:30 slot se nenabidne (minDuration 60 > zbyvajici cas 30)
2. checkAvailability pouziva sdilenou logiku -> konzistentni chovani vsude

Evzen schvaluje.
