# PLAN: Bot musí kontrolovat volné sloty před nabídnutím dívky

**Datum:** 2026-09-20

---

## Problém

`getAvailableGirls()` v `tool-handlers.ts:84` kontroluje POUZE zda dívka pracuje (směna v kalendáři).
NEKONTROLUJE zda má volné booking sloty. Výsledek: bot nabídne dívku která má 5 bookingů a žádný volný čas.
Klient pak zahájí booking flow a zjistí že žádný slot není k dispozici — špatný UX.

---

## Současný stav

### `getAvailableGirls()` (tool-handlers.ts:84-160)

```
calendarGirls → filter(isWorking) → filter(shift not ended) → fetch details → send photos → return JSON
```

Žádná kontrola bookingů, draftů ani slot_locks.

### `getAvailableSlots()` (booking-flow.ts:1104-1168)

Už je **exportovaná** (řádek 1105) a **importovaná** v tool-handlers.ts (řádek 4):

```ts
import { startBookingFlow, getAvailableSlots } from './booking-flow';
```

Funkce vrací `string[]` — pole volných 30min slotů (např. `["10:30", "11:00", "11:30"]`).
Zohledňuje:
- bookings_v2 (ne cancelled/declined/expired)
- booking_drafts (aktivní, neexpirované)
- slot_locks
- per-girl config (booking_start_offset, booking_break_minutes)
- current time +30min buffer pro dnešek

### `checkAvailability()` (tool-handlers.ts:281-365)

Vlastní nezávislá implementace slot generace. Podobná logika jako `getAvailableSlots()` ale:
- Používá `occupied Set<number>` místo `blockedRanges` array
- Break buffer jen za booking (ne před), na rozdíl od booking-flow.ts
- Duplicitní kód — potenciální zdroj bugů při divergenci

---

## Navržené řešení

### Krok 1: `getAvailableGirls()` — přidat slot check

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `getAvailableGirls` (řádek 84)

**Po** stávajícím filtru (řádek 91-101) a **před** fetch detailů (řádek 119), přidat:

```ts
// Filter out girls with no free slots
const girlsWithSlots: typeof working = [];
for (const cg of working) {
  const freeSlots = await getAvailableSlots(cg.id, date);
  if (freeSlots.length > 0) {
    girlsWithSlots.push(cg);
  }
}
working = girlsWithSlots;
```

**Přesné umístění:** MEZI řádky 101 a 103 (po shift-ended filtru, před `const girls` deklarací).

**Důvod filtrování (ne poznámka "plný rozvrh"):**
- Bot by neměl nabízet dívku kterou nelze zarezervovat
- Posílání fotky dívky která nemá slot je zbytečné (foto = API call na Telegram)
- Pokud klient chce konkrétní dívku, použije `checkAvailability` tool

### Krok 2: `checkAvailability()` — refaktorovat na `getAvailableSlots()`

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `checkAvailability` (řádek 281-365)

Nahradit celou implementaci slot generace voláním existující `getAvailableSlots()`:

**Současný kód (řádky 281-365):** ~85 řádků s vlastní logikou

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

  // 2. Get free slots using shared logic (includes bookings, drafts, locks, per-girl config)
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
- Eliminuje duplicitní kód (~60 řádků méně)
- Garantuje konzistenci — booking-flow.ts a tool-handlers.ts používají STEJNOU logiku
- Break buffer se chová identicky (před i za bookingem)
- Per-girl config (Emily) automaticky funguje

### Krok 3: `getWeekSchedule()` — přidat počet volných slotů (VOLITELNÉ)

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `getWeekSchedule` (řádek 367-411)

Momentálně vrací jen `working: true/false` a `shift` string. Přidat `freeSlots` count:

```ts
// V řádku 392-398, po else bloku:
if (girl && girl.isWorking && girl.shiftStart && girl.shiftEnd) {
  const freeSlots = await getAvailableSlots(girlId, dateStr);
  days.push({
    day: dayNames[jsDay],
    date: dateStr,
    working: true,
    shift: `${girl.shiftStart}-${girl.shiftEnd}`,
    location: girl.locationName,
    freeSlotCount: freeSlots.length,  // NEW
  });
}
```

**Důvod:** AI bot pak může říct "Pátek 10:00-22:00 (5 volných slotů)" místo jen "Pátek 10:00-22:00".
Bot tím ušetří round-trip — nemusí volat checkAvailability zvlášť pro každý den.

**Poznámka:** Toto přidá N×7 DB dotazů (N = počet dnů). Pro 7 dnů je to 7 volání `getAvailableSlots`, každý dělá 3 SELECTy (bookings_v2, booking_drafts, slot_locks) + 1 SELECT girls config = 28 dotazů. Akceptovatelné pro 1 Telegram callback.

---

## Soubory k editaci

| Soubor | Řádky | Změna |
|--------|-------|-------|
| `lib/telegram-ai/tool-handlers.ts` | 84-160 | `getAvailableGirls()` — přidat slot check loop |
| `lib/telegram-ai/tool-handlers.ts` | 281-365 | `checkAvailability()` — nahradit `getAvailableSlots()` voláním |
| `lib/telegram-ai/tool-handlers.ts` | 367-411 | `getWeekSchedule()` — přidat freeSlotCount (volitelné) |

**Celkem: 1 soubor, ~3 úpravy**

---

## Import

`getAvailableSlots` je **už importovaná** na řádku 4:

```ts
import { startBookingFlow, getAvailableSlots } from './booking-flow';
```

Žádná změna importů není potřeba.

---

## Co NEMĚNIT

- `booking-flow.ts` — `getAvailableSlots()` je správná, nic se nemění
- `booking-actions.ts` — operátorská verze, nesouvisí s bot UX
- `system-prompt.ts` — AI bot nepotřebuje vědět o interní logice

---

## Důležité poznámky

1. **Performance:** `getAvailableGirls` se volá 1× za konverzaci. Pro 2-3 aktivní dívky to přidá 2-3× `getAvailableSlots` (každý = 4 SQL dotazy). Celkem +8-12 dotazů — přijatelné.

2. **Edge case — všechny dívky plné:** Pokud po filtrování zbude 0 dívek, `getAvailableGirls` vrátí `{ girls: [], count: 0 }`. AI bot by měl klientovi říct že dnes bohužel nikdo nemá volno. Toto nepotřebuje speciální handling — bot vidí prázdný result a odpoví přirozeně.

3. **Edge case — dívka má shift ale žádné pricing_plans:** `getAvailableSlots` vrátí sloty i bez pricing_plans (slot = 30min blok v čase). Toto je korektní — pricing se řeší až v `getAvailableDurations`.

4. **`checkAvailability` refaktoring eliminuje subtle bug:** Současná implementace v tool-handlers.ts přidává break buffer POUZE za booking (`m < eh * 60 + em + breakMin`), ale `getAvailableSlots` v booking-flow.ts přidává break buffer OBOUSMĚRNĚ (`m < b.end + breakMin && m + 30 > b.start - breakMin`). To znamená že `checkAvailability` mohla ukazovat slot jako volný, ale `startBookingFlow` ho pak odmítl. Refaktoring tohle opraví.
