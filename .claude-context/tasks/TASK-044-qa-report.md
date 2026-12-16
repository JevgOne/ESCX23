# QA Report: Emily slot fix (commit 844d17b)
**Datum:** 2026-09-21  
**Kontrolor:** kontrolor  
**Task:** #44

---

## VÝSLEDEK: PASS — obě změny implementovány správně, Emily slot logika korektní

---

## TypeScript

`npx tsc --noEmit` — **PASS**, žádné chyby.

---

## Fix #1 — getAvailableSlots(): minDuration check

**lib/telegram-ai/booking-flow.ts řádky 1171–1187:**

```ts
// Minimum bookable duration for this girl (Emily: 60, default: 30)
const minDuration = config.allowedDurations
  ? Math.min(...config.allowedDurations)
  : 30;

for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
  const isBlocked = blockedRanges.some(b => ...);
  if (isBlocked || m < currentMin) continue;

  // Check if minimum duration fits before shift end
  if (m + minDuration > shiftEndMin) continue;

  // Check if minimum duration + break fits before next blocked range
  const nextBlock = blockedRanges
    .filter(b => b.start > m)
    .sort((a, b) => a.start - b.start)[0];
  if (nextBlock && m + minDuration + config.breakMinutes > nextBlock.start) continue;

  freeSlots.push(...);
}
```

**PASS — logika správná:**
- `minDuration` = `Math.min(...config.allowedDurations)` pro per-girl config, fallback 30
- Check shift end: `m + minDuration > shiftEndMin` → slot přeskočen
- Check next booking blok: `m + minDuration + breakMinutes > nextBlock.start` → slot přeskočen

### Ověření Emily case (allowedDurations=[60], shift končí 16:00):

Emily: `config.allowedDurations = [60]` → `minDuration = Math.min(60) = 60`

- Slot `15:30` (= 930 min): `930 + 60 = 990` vs `shiftEndMin = 960` → `990 > 960` → **SKIP** ✓
- Slot `15:00` (= 900 min): `900 + 60 = 960` vs `shiftEndMin = 960` → `960 > 960` = false → **PROJDE** ✓
- Slot `14:30` (= 870 min): `870 + 60 = 930` vs `960` → false → **PROJDE** ✓

Emily slot 15:30 správně filtrován. Slot 15:00 projde (přesně 60 min zbývá do konce směny).

---

## Fix #2 — checkAvailability() refaktorována na getAvailableSlots()

**lib/telegram-ai/tool-handlers.ts řádky 289–311:**

```ts
async function checkAvailability(input: Record<string, unknown>): Promise<string> {
  const girlId = Number(input.girlId);
  const date = String(input.date);

  // Check if girl is working
  const calendarGirls = await getCalendarGirls(date);
  const girl = calendarGirls.find((g) => g.id === girlId);

  if (!girl || !girl.isWorking || ...) {
    return JSON.stringify({ available: false, reason: 'Divka v tento den nepracuje.' });
  }

  // Get free slots using shared logic (bookings, drafts, locks, per-girl config, min duration)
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

**PASS — refaktoring správný:**
- Původní ~83 řádků vlastní logiky nahrazeno voláním `getAvailableSlots(girlId, date)`
- `getAvailableSlots` importována z `booking-flow` (tool-handlers.ts řádek 4)
- Výstupní formát zachován: `{ available, date, shift, freeSlots, count }`
- Nově zahrnuje minDuration check (dříve chyběl), drafty a slot_locks (dříve možná chyběly) — žádná regrese

---

## Regresní check

- `getAvailableSlots` je `export` funkce (booking-flow.ts:1112) — správně importovatelná
- Volána také z: tool-handlers.ts:106 (slot filter pro getAvailableGirls) — beze změny
- Volána také z: booking-flow.ts:135, 208, 861 — beze změny, pouze nový minDuration check přidán

---

## Shrnutí

| Check | Status |
|-------|--------|
| TSC --noEmit | PASS |
| minDuration check v getAvailableSlots | PASS |
| Emily 15:30 slot filtrován (930+60 > 960) | PASS |
| Emily 15:00 slot projde (900+60 = 960, ne >) | PASS |
| checkAvailability refaktorována na getAvailableSlots | PASS |
| Výstupní formát checkAvailability zachován | PASS |
| Žádné regrese v ostatních voláních | PASS |

**APPROVE.**
