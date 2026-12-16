# TASK-025: 10-min break rule between bookings

## Cíl
Zajistit 10minutovou pauzu mezi každými dvěma rezervacemi. Bot i admin panel musí nabízet pouze časy, které tuto pauzu respektují. Conflict check při vytváření bookingu musí pauzu zohlednit.

---

## Soubor 1: `lib/telegram-ai/booking-flow.ts`

### Změna A — Konstanta (řádek ~16, pod importy)
Přidat konstantu hned za import blok:
```ts
const BREAK_MINUTES = 10;
```

### Změna B — `getAvailableSlots()` (řádky 1069-1082)
**Problém:** Aktuální implementace používá `Set<number>` s crude 30min granularitou a hardcoded `+15` buffer:
```ts
// AKTUÁLNÍ (špatně):
for (let m = sh * 60 + sm; m < eh * 60 + em + 15; m += 30) {
  occupied.add(m);
}
// Pak: if (!occupied.has(m)) → slot je free
```
Toto nefunguje přesně — Set pracuje v 30min krocích, takže 10min buffer nelze korektně vyjádřit.

**Řešení:** Nahradit Set-based přístup za range-based collision detection:

```ts
// NOVÝ KÓD (nahrazuje řádky 1069-1101):
interface BlockedRange {
  start: number; // minuty od půlnoci
  end: number;
}

const blockedRanges: BlockedRange[] = [];
for (const row of allBlocked) {
  const [bsh, bsm] = String(row.start_time).substring(0, 5).split(':').map(Number);
  const [beh, bem] = String(row.end_time).substring(0, 5).split(':').map(Number);
  blockedRanges.push({
    start: bsh * 60 + bsm,
    end: beh * 60 + bem,
  });
}

// Generate free slots
const [startH, startM] = shiftStart.split(':').map(Number);
const [endH, endM] = shiftEnd.split(':').map(Number);
const shiftStartMin = startH * 60 + startM;
const shiftEndMin = endH * 60 + endM;

// Filter out past times if date is today
const today = getPragueToday();
const now = getPragueNow();
const currentMin = date === today ? now.getHours() * 60 + now.getMinutes() + 30 : 0;

const freeSlots: string[] = [];
for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
  if (m < currentMin) continue;

  // Check collision with any blocked range + BREAK_MINUTES buffer
  const hasCollision = blockedRanges.some((b) => {
    // Slot at minute `m` collides if it falls within [b.start - BREAK_MINUTES, b.end + BREAK_MINUTES)
    // Meaning: there must be at least BREAK_MINUTES gap BEFORE and AFTER each existing booking
    return m >= b.start - BREAK_MINUTES && m < b.end + BREAK_MINUTES;
  });

  if (!hasCollision) {
    freeSlots.push(
      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    );
  }
}

return freeSlots;
```

**Vysvětlení logiky:**
- Slot v minutě `m` je dostupný pouze pokud je od KAŽDÉ existující rezervace vzdálený alespoň `BREAK_MINUTES`
- `m >= b.start - BREAK_MINUTES` → slot nesmí být tak pozdě, že by jeho konec kolidoval se začátkem bookingu (s bufferem)
- `m < b.end + BREAK_MINUTES` → slot nesmí začínat dříve než BREAK_MINUTES po konci bookingu
- Toto je kontrola pro START slot — skutečná délka rezervace se kontroluje až v `getAvailableDurations()`

**POZOR:** Tato kontrola ověřuje jen jestli je start slot volný s bufferem. Délka trvání se validuje v `getAvailableDurations()`.

### Změna C — `getAvailableDurations()` (řádek 1153)
**Problém:** Hardcoded `- 15` buffer:
```ts
maxAvailable = Math.min(maxAvailable, nextMin - startMin - 15);
```

**Řešení:** Nahradit `15` za `BREAK_MINUTES`:
```ts
maxAvailable = Math.min(maxAvailable, nextMin - startMin - BREAK_MINUTES);
```

**Kontext:** Tato funkce počítá maximální dostupnou délku od zvoleného startu po další booking. Buffer 15 min se změní na 10 min, takže se uvolní trochu víc místa (správně).

---

## Soubor 2: `lib/booking-actions.ts`

### Změna D — Konstanta (řádek ~4, pod importy)
```ts
const BREAK_MINUTES = 10;
```

### Změna E — `getAvailableSlots()` (řádky 218-224)
**Problém:** Aktuální collision check nemá žádný buffer:
```ts
// AKTUÁLNÍ:
const isAvailable = !bookedRanges.some((b) => {
  const bStart = bsh * 60 + bsm;
  const bEnd = beh * 60 + bem;
  return min < bEnd && endMin > bStart;
});
```

**Řešení:** Přidat BREAK_MINUTES buffer na obě strany:
```ts
const isAvailable = !bookedRanges.some((b) => {
  const [bsh, bsm] = b.start.split(':').map(Number);
  const [beh, bem] = b.end.split(':').map(Number);
  const bStart = bsh * 60 + bsm;
  const bEnd = beh * 60 + bem;
  return min < bEnd + BREAK_MINUTES && endMin > bStart - BREAK_MINUTES;
});
```

**Vysvětlení:**
- `min < bEnd + BREAK_MINUTES` — nový slot nesmí začít dříve než BREAK_MINUTES po konci existujícího
- `endMin > bStart - BREAK_MINUTES` — nový slot nesmí končit později než BREAK_MINUTES před začátkem existujícího
- Výsledek: mezi jakýmikoli dvěma bookingama bude vždy minimálně 10min mezera

### Změna F — `createBooking()` conflict check (řádky 257-267)
**Problém:** SQL conflict check nemá buffer:
```sql
AND (start_time < ? AND end_time > ?)
-- args: [endTime, input.startTime]
```

**Řešení:** Přidat buffer do SQL parametrů. Místo předávání `endTime` a `input.startTime` přímo, posunout je o BREAK_MINUTES:

```ts
// Calculate buffered times for conflict check
const [h, m] = input.startTime.split(':').map(Number);
const startMinTotal = h * 60 + m;
const endMinTotal = startMinTotal + input.durationMinutes;

// Buffer: check if anything exists within BREAK_MINUTES of our range
const bufferedStartMin = startMinTotal - BREAK_MINUTES;
const bufferedEndMin = endMinTotal + BREAK_MINUTES;

const bufferedStartH = Math.floor(bufferedStartMin / 60);
const bufferedStartM = bufferedStartMin % 60;
const bufferedStart = `${String(bufferedStartH).padStart(2, '0')}:${String(bufferedStartM).padStart(2, '0')}`;

const bufferedEndH = Math.floor(bufferedEndMin / 60);
const bufferedEndM = bufferedEndMin % 60;
const bufferedEnd = `${String(bufferedEndH).padStart(2, '0')}:${String(bufferedEndM).padStart(2, '0')}`;

const conflicts = await db.execute({
  sql: `
    SELECT id FROM bookings_v2
    WHERE girl_id = ? AND date = ?
      AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl')
      AND (
        (start_time < ? AND end_time > ?)
      )
  `,
  args: [input.girlId, input.date, bufferedEnd, bufferedStart],
});
```

**Vysvětlení:**
- `start_time < bufferedEnd` = existující booking začíná dříve než konec nového + buffer
- `end_time > bufferedStart` = existující booking končí později než začátek nového - buffer
- SQL logika zůstává stejná (range overlap), jen rozsah kontroly je rozšířen o 10 minut na každé straně

**POZOR na edge case:** `bufferedStartMin` může být záporný (booking od 00:00). V praxi to nevadí — směny začínají nejdříve v 10:00, ale pro robustnost: `Math.max(0, startMinTotal - BREAK_MINUTES)`.

Opravený řádek:
```ts
const bufferedStartMin = Math.max(0, startMinTotal - BREAK_MINUTES);
```

---

## Validace — test case

**Směna 10:00-16:00 (360 min), chceme pojmout 4×60min + 2×30min:**

| Booking | Start | End   | Break after |
|---------|-------|-------|-------------|
| 60 min  | 10:00 | 11:00 | 11:00-11:10 |
| 60 min  | 11:10 | 12:10 | 12:10-12:20 |
| 30 min  | 12:20 | 12:50 | 12:50-13:00 |
| 60 min  | 13:00 | 14:00 | 14:00-14:10 |
| 60 min  | 14:10 | 15:10 | 15:10-15:20 |
| 30 min  | 15:20 | 15:50 | — (konec) |

**Celkem:** 300 min bookings + 50 min breaks = 350 min ≤ 360 min směna. **Vejde se!**

Poznámka: Sloty se nabízejí po 30 min, takže reálně by booking na 11:10 nebyl nabízen (jen 11:00, 11:30...). V praxi se nabídne 11:30 (ne 11:10). To je OK — bot nabízí 30min granularitu, ale admin panel taky. Výsledek je, že se vejde méně bookingů, ale pravidlo je dodrženo.

**Reálný scénář s 30min granularitou:**

| Booking | Start | End   | Next available slot |
|---------|-------|-------|---------------------|
| 60 min  | 10:00 | 11:00 | 11:30 (11:00+10=11:10, ale slot je 11:30) |
| 60 min  | 11:30 | 12:30 | 13:00 (12:30+10=12:40, slot 13:00) |
| 60 min  | 13:00 | 14:00 | 14:30 (14:00+10=14:10, slot 14:30) |
| 60 min  | 14:30 | 15:30 | — (15:30+10=15:40, ale shift end 16:00 → jen 20 min) |

S 30min granularitou se vejdou 4×60min. To je správné chování.

---

## Checklist pro implementora

- [ ] `lib/telegram-ai/booking-flow.ts`: Přidat `const BREAK_MINUTES = 10;` za importy
- [ ] `lib/telegram-ai/booking-flow.ts`: Nahradit Set-based occupied logiku (řádky 1069-1101) za range-based collision s `BREAK_MINUTES` bufferem
- [ ] `lib/telegram-ai/booking-flow.ts`: Řádek 1153: změnit `- 15` na `- BREAK_MINUTES`
- [ ] `lib/booking-actions.ts`: Přidat `const BREAK_MINUTES = 10;` za importy
- [ ] `lib/booking-actions.ts`: Řádek 223: přidat buffer `min < bEnd + BREAK_MINUTES && endMin > bStart - BREAK_MINUTES`
- [ ] `lib/booking-actions.ts`: Řádky 257-267: rozšířit SQL conflict check o buffered časy
- [ ] Ověřit `npm run build` projde bez chyb
- [ ] Ověřit TypeScript types — žádné nové importy potřeba
