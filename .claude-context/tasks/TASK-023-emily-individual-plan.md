# PLAN: Emily — individualni booking pravidla

**Datum:** 2026-09-20

---

## Pozadavky

Emily (girl_id = 28, `emily@lovelygirls.cz`) ma jako JEDINA ze vsech slecen individualni nastaveni:

1. **Rezervace od 10:30** — ne od zacatku smeny (smena muze zacinat driv, ale prvni booking slot az 10:30)
2. **POUZE 1 hodina** — zadne jine delky (30min, 45min, 90min, 120min ZAKAZAT)
3. **Pauza 10 minut** mezi rezervacemi — uz existuje globalne (`BREAK_MINUTES = 10` v `booking-flow.ts:24`)

---

## Analyza soucasneho stavu

### Kde se generuji booking sloty a delky:

**1. Telegram bot booking flow (`lib/telegram-ai/booking-flow.ts`)**

- **`getAvailableSlots(girlId, date)`** (radka 1000):
  - Bere `shiftStart` z `getCalendarGirls()` → sloty zacinaji od zacatku smeny
  - Generuje sloty po 30 minutach od `shiftStartMin` do `shiftEndMin`
  - `BREAK_MINUTES = 10` uz se pouziva pri kontrole blokovanych rozsahu (radka 1057)

- **`getAvailableDurations(girlId, date, startTime)`** (radka 1066):
  - Hardcoded pole: `[30, 45, 60, 90, 120].filter(d => d <= maxAvailable)` (radka 1101)
  - Filtruje podle zbyvajiciho casu do konce smeny a dalsi rezervace
  - Dotazuje `pricing_plans` tabulku pro ceny

**2. Operator quick booking (`components/booking/QuickBookingPanel.tsx`)**

- `pricingPlans` prijma jako props z parent page
- Zobrazuje VSECHNY `pricing_plans` z DB jako tlacitka
- `getAvailableSlots()` z `lib/booking-actions.ts` (radka 182) — operator verze

**3. AI tool handler (`lib/telegram-ai/tool-handlers.ts`)**

- `checkAvailability()` (radka 328) — generuje volne 30min bloky, nezohlednuje per-girl pravidla
- `getAvailableGirls()` — zobrazuje smenu (shiftStart-shiftEnd), nezohlednuje booking_start_offset

### Co uz existuje:

- `BREAK_MINUTES = 10` v `booking-flow.ts` — globalni pauza, ale NENI per-girl (plati pro vsechny)
- `pricing_plans` tabulka — globalni cenik (30/45/60/90/120 min)
- Zadna per-girl booking konfigurace v DB — `girls` tabulka nema sloupce pro booking pravidla

---

## Navrzene reseni

### Moznost A: Per-girl booking config sloupce v `girls` tabulce (DOPORUCENO)

Pridat 3 sloupce do `girls` tabulky:

```sql
ALTER TABLE girls ADD COLUMN booking_start_offset INTEGER DEFAULT NULL;
ALTER TABLE girls ADD COLUMN booking_allowed_durations TEXT DEFAULT NULL;
ALTER TABLE girls ADD COLUMN booking_break_minutes INTEGER DEFAULT NULL;
```

**Vyznam:**
- `booking_start_offset` — minuty od zacatku smeny, odkdy se generuji booking sloty. Emily: `30` (pokud smena zacina v 10:00, booking az od 10:30). `NULL` = default (od zacatku smeny).
- `booking_allowed_durations` — JSON pole povolenych delek v minutach. Emily: `"[60]"`. `NULL` = default (vsechny z pricing_plans).
- `booking_break_minutes` — pauza v minutach. Emily: `10`. `NULL` = default (BREAK_MINUTES = 10, coz je uz spravne).

**Proc toto reseni:**
- Jednoduche — 3 ALTER TABLE + pouziti v 4 souborech
- Flexibilni — kdyz bude dalsi slecna s individualnim nastavenim, staci UPDATE v DB
- Zpetne kompatibilni — `NULL` = pouzij default chovani
- BREAK_MINUTES uz je 10 pro vsechny, takze `booking_break_minutes` pro Emily nemusime nastavovat (uz je spravne). Ale sloupec pridame pro budoucnost.

### Moznost B: Separatni `girl_booking_rules` tabulka

Zbytecne slozite pro 1 slecnu s 3 pravidly. Moznost A je jednodussi.

---

## Implementacni plan

### Krok 1: DB migrace — pridat sloupce

**Soubor: `lib/db.ts`** — pridat do `OPTIONAL_MIGRATIONS` pole:

```ts
'ALTER TABLE girls ADD COLUMN booking_start_offset INTEGER DEFAULT NULL',
'ALTER TABLE girls ADD COLUMN booking_allowed_durations TEXT DEFAULT NULL',
'ALTER TABLE girls ADD COLUMN booking_break_minutes INTEGER DEFAULT NULL',
```

### Krok 2: Nastavit Emily v DB

**Soubor: `lib/db.ts`** — pridat do `ensureMigrations()` (po ALTER):

```ts
// Emily (id=28) — individualni booking pravidla
await client.execute({
  sql: `UPDATE girls SET
          booking_start_offset = 30,
          booking_allowed_durations = '[60]'
        WHERE id = 28`,
  args: [],
}).catch(() => {});
```

**Poznamka:** `booking_break_minutes` NENASTAVUJEME — uz je globalne 10 minut, coz je co uzivatel chce.

### Krok 3: Telegram bot — upravit `getAvailableSlots()`

**Soubor: `lib/telegram-ai/booking-flow.ts`** — funkce `getAvailableSlots` (radka 1000):

Soucasny kod:
```ts
const shiftStart = girl.shiftStart;
```

Upravit na:
```ts
// Get per-girl booking config
const girlConfig = await db.execute({
  sql: 'SELECT booking_start_offset, booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
  args: [girlId],
});
const startOffset = girlConfig.rows[0]?.booking_start_offset
  ? Number(girlConfig.rows[0].booking_start_offset) : 0;
const breakMin = girlConfig.rows[0]?.booking_break_minutes
  ? Number(girlConfig.rows[0].booking_break_minutes) : BREAK_MINUTES;

const shiftStart = girl.shiftStart;
const shiftEnd = girl.shiftEnd;

// Apply booking_start_offset — sloty zacinaji pozdeji nez smena
const [startH, startM] = shiftStart.split(':').map(Number);
const shiftStartMin = startH * 60 + startM + startOffset; // <-- +offset
const [endH, endM] = shiftEnd.split(':').map(Number);
const shiftEndMin = endH * 60 + endM;
```

A v blocked range check nahradit `BREAK_MINUTES` za `breakMin`:
```ts
const isBlocked = blockedRanges.some(b => m < b.end + breakMin && m + 30 > b.start - breakMin);
```

### Krok 4: Telegram bot — upravit `getAvailableDurations()`

**Soubor: `lib/telegram-ai/booking-flow.ts`** — funkce `getAvailableDurations` (radka 1066):

Soucasny kod:
```ts
const durations = [30, 45, 60, 90, 120].filter((d) => d <= maxAvailable);
```

Upravit na:
```ts
// Get per-girl allowed durations
const girlDurConfig = await db.execute({
  sql: 'SELECT booking_allowed_durations FROM girls WHERE id = ? LIMIT 1',
  args: [girlId],
});
const allowedDurations = girlDurConfig.rows[0]?.booking_allowed_durations
  ? JSON.parse(String(girlDurConfig.rows[0].booking_allowed_durations)) as number[]
  : [30, 45, 60, 90, 120];

const durations = allowedDurations.filter((d) => d <= maxAvailable);
```

A take break v `maxAvailable` vypoctu:
```ts
const girlBreakConfig = await db.execute({
  sql: 'SELECT booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
  args: [girlId],
});
const breakMinutes = girlBreakConfig.rows[0]?.booking_break_minutes
  ? Number(girlBreakConfig.rows[0].booking_break_minutes) : BREAK_MINUTES;

// ...
maxAvailable = Math.min(maxAvailable, nextMin - startMin - breakMinutes);
```

**Optimalizace:** Oba dotazy (`getAvailableSlots` a `getAvailableDurations`) mohou nacist config jednim dotazem. Implementator muze vytvorit helper funkci `getGirlBookingConfig(girlId)`.

### Krok 5: AI tool handler — upravit `checkAvailability()`

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `checkAvailability` (radka 328):

Slot generace na radku 410:
```ts
for (let m = shiftStartMin; m < shiftEndMin; m += 30) {
```

Pridat offset analogicky jako v kroku 3.

### Krok 6: Operator quick booking — upravit `getAvailableSlots()`

**Soubor: `lib/booking-actions.ts`** — funkce `getAvailableSlots` (radka 182):

Obdobna uprava jako krok 3 — pridat `booking_start_offset` a `booking_break_minutes`.

### Krok 7: Operator quick booking — filtrovat delky

**Soubor: `components/booking/QuickBookingPanel.tsx`** — momentalne zobrazuje vsechny `pricingPlans`:

Potreba: kdyz operator vybere slecnu s `booking_allowed_durations`, zobrazit POUZE povolene delky.

Moznosti:
- **A)** Pridat `allowedDurations` do `GirlSummary` interface a filtrovat v klientu
- **B)** Nechat operatorku videt vsechny delky (ona vi co dela) a validovat na serveru

**Doporuceni:** Moznost A — filtrovat v UI. Operatorka vidi jen povolene delky, eliminuje chyby.

Upravit `getAvailableGirls` v `booking-actions.ts` aby vracelo `booking_allowed_durations`, pak v `QuickBookingPanel.tsx`:
```ts
const filteredPlans = selectedGirl?.allowedDurations
  ? pricingPlans.filter(p => selectedGirl.allowedDurations!.includes(p.duration))
  : pricingPlans;
```

### Krok 8: System prompt pro AI bota

**Soubor: `lib/telegram-ai/system-prompt.ts`** — NENI POTREBA MENIT.

AI bot pouziva nastroje (`getAvailableGirls`, `checkAvailability`, `startBookingFlow`) ktere uz budou respektovat per-girl pravidla. Bot sam nerozhoduje o delkach — ukazuje to co mu nastroje vrati.

---

## Soubory k editaci

| Soubor | Zmena |
|--------|-------|
| `lib/db.ts` | ALTER TABLE girls + UPDATE Emily |
| `lib/telegram-ai/booking-flow.ts` | `getAvailableSlots()` + `getAvailableDurations()` — per-girl config |
| `lib/telegram-ai/tool-handlers.ts` | `checkAvailability()` — per-girl offset |
| `lib/booking-actions.ts` | `getAvailableSlots()` + `getAvailableGirls()` — per-girl config |
| `components/booking/QuickBookingPanel.tsx` | Filtrovat delky podle `allowedDurations` |

**Celkem: 5 souboru, ~50 radku kodu**

---

## Co NEMENIT

- `BREAK_MINUTES = 10` v `booking-flow.ts` — zustava jako globalni default (uz je spravne pro Emily i ostatni)
- `pricing_plans` tabulka — zustava s vsemi delkami (30/45/60/90/120), filtrovani je per-girl
- `getCalendarGirls()` — zobrazuje smenu (shiftStart) spravne, booking offset je JINA vec nez zacatek smeny
- System prompt — AI bot nevi o pravidlech, pouziva nastroje

---

## Dulezite poznamky

1. **Booking start offset vs shift start:** Emily muze PRACOVAT od 10:00 (smena), ale BOOKOVAT az od 10:30. Smena v kalendari zustava od 10:00 — jen booking sloty zacinaji pozdeji. To je spravne chovani: prvnich 30 minut smeny je na pripravu.

2. **Pauza 10 minut:** Uz je globalne nastavena (`BREAK_MINUTES = 10`). Pro Emily neni potreba nic menit. Sloupec `booking_break_minutes` pridavame pro budoucnost (kdyby nekdo chtel jinou pauzu).

3. **Emily girl_id = 28:** Overeno z `scripts/seed-studioflow-users.ts:30` a `docs/secretstory-export/girls.sql`.

4. **"TA MA JEDINA INDIVIDUALNI NASTAVENI":** Reseni je navrzeno tak, ze default (NULL) = soucasne chovani. Pouze Emily (id=28) ma nenulovne hodnoty. Kdyz prijde dalsi slecna s individualnim nastavenim, staci UPDATE v DB.
