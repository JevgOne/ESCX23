# Report: Aktivní dívky v DB a rozvrhy — analýza z kódu

## Jak se zjišťuje kdo pracuje

### `getCalendarGirls(date)` — `lib/booking-queries.ts:56-129`

1. Vezme datum, spočítá `day_of_week` (Mon=0..Sun=6)
2. SQL query:
   - JOIN `girls` ← `girl_schedules` (pro daný day_of_week, `is_active = 1`, nejnovější `effective_from`)
   - LEFT JOIN `schedule_exceptions` (override pro konkrétní datum)
   - **Filtr: `WHERE g.status IN ('active', 'inactive')`** — vrací obě skupiny!
3. Zpracuje exceptions:
   - `unavailable` → shiftStart/End = null → `isWorking = false`
   - `custom_hours` → přepíše shift časy
4. Vrátí `isWorking = shiftStart !== null && shiftEnd !== null`

### `showAvailableGirlsMenu()` — `lib/telegram-ai/booking-flow.ts:1121-1176`

1. Pro každý den (dnes → neděle) volá `getCalendarGirls(dateStr)`
2. Filtruje: `g.isWorking && g.shiftStart && g.shiftEnd`
3. Pro každou pracující dívku volá `getAvailableSlots()` → jen ty s volnými sloty
4. Zobrazí text + tlačítka dnů

### `getAvailableSlots()` — `lib/telegram-ai/booking-flow.ts:1956-2050`

1. Volá `getCalendarGirls(date)` a najde dívku
2. Pokud `!girl.isWorking` → vrátí []
3. Načte bookings + drafts + slot_locks → occupied ranges
4. Generuje volné 15min sloty po odečtení obsazených + break

## Emily (id=28) — analýza

### Co říká kód:
- Emily má ID 28 v celém systému
- Má individuální booking config: `booking_start_offset = 30`, `booking_allowed_durations = '[60]'` (db.ts:260-266)
- Je v DEMO_GIRLS fallbacku (booking-queries.ts:315)
- Je v hardcoded demo bookings (booking-queries.ts:361-375) — 14 bookings v demo datech
- Je v seed datech v db.ts (řádky 931, 944-958)
- Fuzzy match aliasy: emily, emilly, emilie, emili, emca, emicka (fuzzy-match.ts:31-35)

### Jestli se Emily zobrazí v botu závisí na:
1. **`girls.status`** — musí být `'active'` nebo `'inactive'` (getCalendarGirls vrací obě)
2. **`girl_schedules`** — musí existovat záznam pro daný den s `is_active = 1`
3. **`schedule_exceptions`** — nesmí mít `exception_type = 'unavailable'` pro daný den
4. **`getAvailableSlots`** — musí mít alespoň 1 volný slot (ne plně obsazená)

### PROBLÉM: Status inconsistency

**`getCalendarGirls`** (booking-queries.ts:88) používá:
```sql
WHERE g.status IN ('active', 'inactive')
```

**Ale `bk_girl_date` callback** (booking-flow.ts:1246) validuje:
```sql
WHERE id = ? AND status = 'active' LIMIT 1
```

Toto znamená: pokud Emily má `status = 'inactive'`:
- **Zobrazí se** v týdenním přehledu (protože getCalendarGirls vrací 'inactive')
- **Booking SELŽE** při kliknutí na ni (validace vyžaduje 'active')
- Klient uvidí chybu

### DEMO fallback
Pokud DB vrátí 0 dívek a `NODE_ENV !== 'production'`:
- `getDemoGirls()` vrátí hardcoded 9 dívek včetně Emily
- **Na produkci se demo data NIKDY nepoužijí**

## Co je potřeba ověřit v DB (vyžaduje SQL query)

Jako plánovač nemůžu spustit SQL. Implementátor by měl ověřit:

### 1. Status Emily
```sql
SELECT id, name, status, girl_type FROM girls WHERE id = 28;
-- nebo
SELECT id, name, status FROM girls WHERE LOWER(name) LIKE '%emily%';
```

### 2. Všechny aktivní dívky
```sql
SELECT id, name, status, girl_type FROM girls WHERE status = 'active' ORDER BY name;
```

### 3. Rozvrhy aktivních dívek (dnešní den)
```sql
-- Pro sobotu = day_of_week 5 (Mon=0..Sun=6), dnes je sobota 2026-11-28
SELECT g.name, gs.day_of_week, gs.start_time, gs.end_time, gs.is_active, gs.effective_from
FROM girl_schedules gs
JOIN girls g ON g.id = gs.girl_id
WHERE g.status = 'active' AND gs.is_active = 1
ORDER BY g.name, gs.day_of_week;
```

### 4. Exceptions pro dnešek
```sql
SELECT g.name, se.exception_type, se.start_time, se.end_time
FROM schedule_exceptions se
JOIN girls g ON g.id = se.girl_id
WHERE se.date = '2026-11-28';
```

## Nalezený bug: inactive dívky v bot menu

**Priorita: P1**

`getCalendarGirls()` vrací dívky se `status = 'inactive'`, ale booking flow callback (`bk_girl_date`, řádek 1246) validuje `status = 'active'`. To znamená:

- Inactive dívka se **zobrazí** v týdenním přehledu a detailu dne
- Klient na ni klikne → booking **selže** s chybovou hláškou
- **Fix:** V `showAvailableGirlsMenu()` a `handleDayDetailCallback()` přidat filtr `.filter(g => ...)` na status, NEBO změnit getCalendarGirls query tak, aby pro bot context vracela jen active

Nejjednoduší fix v booking-flow.ts:
```typescript
// V showAvailableGirlsMenu řádek 1136:
const working = calGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd);
// Změnit na:
const working = calGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd && g.status === 'active');
```
Ale pozor — CalendarGirl interface nemá pole `status`. Bylo by potřeba buď:
a) Přidat `status` do CalendarGirl interface a vracet ho z getCalendarGirls, nebo
b) Změnit SQL v getCalendarGirls na `WHERE g.status = 'active'` (ale to rozbije admin dashboard který potřebuje vidět i inactive)

**Doporučení:** Varianta (a) — přidat `status: string` do CalendarGirl, vracet ho z query, filtrovat v booking-flow.

## Pokud uživatel říká "Emily už tam není"

Možné důvody (od nejpravděpodobnějšího):
1. **Emily má status 'inactive' nebo 'archived'** → nezobrazí se v botovém bookingu (pokud je 'archived', getCalendarGirls ji ignoruje; pokud 'inactive', zobrazí se ale booking selže)
2. **Emily nemá girl_schedules pro zbývající dny v týdnu** → getCalendarGirls ji vrátí s `isWorking = false`
3. **Emily má schedule_exception 'unavailable'** pro zbývající dny → `isWorking = false`
4. **Emily je plně obsazená** na zbývající dny → getAvailableSlots vrátí [] → nezobrazí se v menu
5. **Emily má effective_from v budoucnu** na svých schedulech → ROW_NUMBER query ji přeskočí

Implementátor musí spustit výše uvedené SQL queries aby zjistil přesnou příčinu.
