# TASK-BOT-SLOT-BUG: Bot nabídne jen 1 slot, "Další" řekne žádné volné časy

**Created:** 2026-12-02
**Status:** Bug nalezen — chyba v algoritmu generování slotů

---

## Situace

1. Uživatel vybral St 2.12., Katy (směna 16:30-22:30)
2. Bot nabídne "Katy — St 2.12. ve 16:30. Chceš?"
3. Uživatel klikne "Další" (next slot)
4. Bot: "Katy uz nema zadne volne casy. Zkus jiny den."
5. Ale Katy má směnu 16:30-22:30 a nemá žádné rezervace — měla by mít sloty 16:30, 17:30, 18:30 atd.

---

## ROOT CAUSE: `getAvailableSlots()` generuje kandidáty jen ze shift start + po bookingách

**Soubor:** `lib/telegram-ai/booking-flow.ts`, řádky 2157-2166

```typescript
// Build candidate start times: shift start, then after each booking ends + break
const candidates = new Set<number>();
// Shift start (rounded up to 15min)
const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
candidates.add(roundedShiftStart);              // ← JEDINÝ KANDIDÁT pokud nejsou bookings!
// After each blocked range: end + break, rounded up to 15min
for (const b of sortedBlocked) {
  const afterBlock = Math.ceil((b.end + config.breakMinutes) / 15) * 15;
  candidates.add(afterBlock);
}
```

**Problém:** Algoritmus generuje kandidáty na slot start POUZE z:
1. Začátku směny (roundedShiftStart)
2. Po každém existujícím bookingu (end + break)

Pokud **žádné bookings neexistují**, `sortedBlocked` je prázdný → `candidates` obsahuje POUZE shift start (16:30). To znamená `freeSlots = ["16:30"]` — **jen 1 slot!**

Když uživatel klikne "Další" po 16:30, `bk_slot_no` handler (řádek 1628-1630) volá:
```typescript
const slots = await getAvailableSlots(draft.girlId, draft.date, draft.durationMinutes ?? undefined);
const nextIndex = slots.findIndex((s) => s > rejectedTime);  // s > "16:30" → nic
await offerSlot(..., nextIndex >= 0 ? nextIndex : slots.length, ...);
// slots.length = 1, index = 1 → offerSlot říká "žádné volné časy"
```

---

## Proč to tak funguje (design intent vs. reality)

Algoritmus byl navržen jako "gap-filling" — generuje sloty JEN na hranicích (shift start, po bookingách). Měl minimalizovat počet nabídek a nabízet "logické" časy.

**Ale zapomněl na případ bez bookingů:** Když směna je 16:30-22:30 a nic není zarezervováno, měly by existovat sloty na 16:30, 17:00, 17:30, 18:00, 18:30, 19:00, 19:30, 20:00, 20:30, 21:00 (s 60min duration, poslední slot = 21:30 overflow, nebo 21:00 s 30min tolerance).

---

## Fix

### Oprava v `getAvailableSlots()` (řádky 2157-2166)

Místo generování kandidátů jen ze shift start + po bookingách, generovat **VŠECHNY 30-minutové intervaly** v rámci směny:

```typescript
// Build candidate start times: every 30 min within shift
const candidates = new Set<number>();
const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
for (let m = roundedShiftStart; m < shiftEndMin; m += 30) {
  candidates.add(m);
}
// Also add times right after each blocked range (may not align to 30min grid)
for (const b of sortedBlocked) {
  const afterBlock = Math.ceil((b.end + config.breakMinutes) / 15) * 15;
  candidates.add(afterBlock);
}
```

**Proč 30min intervaly:** Nejkratší program je 30 minut. Sloty se zaokrouhlují na 15 minut (ceil), ale nabídka po 30 minutách je UX standard. Případně lze použít 15min intervaly pokud chceme hustší nabídku.

### Alternativa: Vytvořit 15min grid

```typescript
const candidates = new Set<number>();
const roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15;
for (let m = roundedShiftStart; m < shiftEndMin; m += 15) {
  candidates.add(m);
}
```

To by generovalo 16:30, 16:45, 17:00, 17:15, ... — ale to je moc hustý grid. 30min grid je rozumnější.

---

## Validace

### Příklad: Katy, 16:30-22:30, duration=60min, žádné bookings

**Současný stav (buggy):**
- candidates = {990} (16:30 = 16*60+30)
- freeSlots = ["16:30"]
- 1 slot → "Další" = "žádné volné časy"

**Po fixu (30min grid):**
- candidates = {990, 1020, 1050, 1080, 1110, 1140, 1170, 1200, 1230, 1260, 1290, 1320}
  - = 16:30, 17:00, 17:30, 18:00, 18:30, 19:00, 19:30, 20:00, 20:30, 21:00, 21:30, 22:00
- Po filtraci (m + 60 > 22:30 + 30 overflow):
  - 22:00 + 60 = 23:00 > 22:30 + 30 = 23:00 → OK (rovnost)
  - Všechny projdou!
- freeSlots = ["16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00"]
- 12 slotů → "Další" funguje správně

### Příklad: Katy, 16:30-22:30, duration=60min, booking 18:00-19:00

**Po fixu:**
- candidates = {990, 1020, 1050, 1080, 1110, 1140, 1170, 1200, 1230, 1260, 1290, 1320} + {1095} (19:00 + 15min break = 19:15)
- Po filtraci blocked ranges (18:00-19:00 + 15min break = do 19:15):
  - 18:00 → blocked (18:00 < 19:15 && 18:00+60 > 18:00) → skip
  - 18:30 → blocked → skip
  - 19:00 → blocked (19:00 < 19:15) → skip
  - 19:15 → OK (after block candidate)
- freeSlots = ["16:30", "17:00", "17:30", "19:15", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00"]

---

## Implementation

**File:** `lib/telegram-ai/booking-flow.ts`
**Lines:** 2157-2166

**Change:** Replace single `candidates.add(roundedShiftStart)` with a loop generating 30min grid.

**Risk:** Low — same filtering logic applies, just more candidates to test. The existing checks (blocked ranges, shift end, minDuration) will correctly filter out invalid slots.

**Testing:**
- [ ] Girl with no bookings → multiple slots offered
- [ ] Girl with 1 booking → slots before and after (with break gap)
- [ ] Girl with fully booked day → 0 slots
- [ ] "Další" button cycles through all available slots
- [ ] Last slot + "Další" → "žádné volné časy" (correct)
