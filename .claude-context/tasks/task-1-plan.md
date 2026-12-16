# Task 1: 10-min break rule between bookings — PLÁN

## Status: UŽ IMPLEMENTOVÁNO

Po analýze obou souborů jsem zjistil, že **všech 6 požadovaných změn je již v kódu**.

---

## Aktuální stav implementace

### lib/telegram-ai/booking-flow.ts

1. **Konstanta** (řádek 23): `const BREAK_MINUTES = 10;` — HOTOVO
2. **getAvailableSlots()** (řádky 1077-1096): Refaktorováno z Set-based na range-based `blockedRanges` s collision detection `m < b.end + BREAK_MINUTES && m + 30 > b.start - BREAK_MINUTES` — HOTOVO
3. **getAvailableDurations()** (řádek 1153): `maxAvailable = Math.min(maxAvailable, nextMin - startMin - BREAK_MINUTES)` — HOTOVO (dříve bylo `- 15`)

### lib/booking-actions.ts

4. **Konstanta** (řádek 6): `const BREAK_MINUTES = 10;` — HOTOVO
5. **getAvailableSlots()** (řádek 225): `return min < bEnd + BREAK_MINUTES && endMin > bStart - BREAK_MINUTES;` — HOTOVO
6. **createBooking()** (řádky 259-274): Buffered SQL conflict check s `bufStartMin = h * 60 + m - BREAK_MINUTES` a `bufEndMin2 = endMin + BREAK_MINUTES` — HOTOVO

---

## Nalezené drobnosti (ne-blokující)

### 1. Chybí `Math.max(0, ...)` guard v booking-actions.ts:259
```ts
// Aktuální:
const bufStartMin = h * 60 + m - BREAK_MINUTES;
// Bezpečnější:
const bufStartMin = Math.max(0, h * 60 + m - BREAK_MINUTES);
```
**Riziko:** Pokud by booking začínal v 00:00-00:09, `bufStartMin` by byl záporný → nevalidní časový string. V praxi směny začínají od 10:00+, takže to nenastane, ale je to defenzivní fix.

### 2. booking-flow.ts:1096 — hardcoded `m + 30`
```ts
const isBlocked = blockedRanges.some(b => m < b.end + BREAK_MINUTES && m + 30 > b.start - BREAK_MINUTES);
```
Toto kontroluje jen jestli je 30min minimální slot volný. Délka bookingu se ověřuje až v `getAvailableDurations()`, takže to je korektní — ale `30` by mohlo být konstanta pro čitelnost.

---

## Doporučení

**Žádné implementační změny nejsou potřeba.** Task #1 je de facto hotový. Stačí:
1. Ověřit `npm run build` (TypeScript compilation)
2. Funkční test: vytvořit booking a ověřit že nabízené sloty respektují 10min pauzu
3. Volitelně: přidat `Math.max(0, ...)` guard (řádek 259 booking-actions.ts)
