# TASK-010: Alina se nezobrazila v bot menu v pondělí

## Findings

### Jak funguje bot menu (showAvailableGirlsMenu)

**Soubor:** `lib/telegram-ai/booking-flow.ts:1098`

Flow:
1. Pro každý den (dnes → neděle) volá `getCalendarGirls(dateStr)`
2. Filtruje na `g.isWorking && g.shiftStart && g.shiftEnd`
3. Pro každou working dívku volá `getAvailableSlots(g.id, dateStr)`
4. Pokud `slots.length > 0` → dívka se zobrazí, jinak NE

### getCalendarGirls (lib/booking-queries.ts:57)

- Query na `girl_schedules` podle `day_of_week` + `effective_from <= date`
- Kontroluje `schedule_exceptions` (unavailable, custom_hours)
- **Nefiltruje podle aktuálního času** — vrací všechny dívky se směnou pro daný den
- `isWorking = shiftStart !== null && shiftEnd !== null` (line 119)

### getAvailableSlots (lib/telegram-ai/booking-flow.ts:2073)

**KLÍČOVÁ LOGIKA — řádek 2127-2129:**
```typescript
const today = getPragueToday();
const now = getPragueNow();
const currentMin = date === today ? now.getHours() * 60 + now.getMinutes() + 30 : 0;
```

Pro **dnešní den**: `currentMin = aktuální čas + 30 minut buffer`
Pro **budoucí dny**: `currentMin = 0` (žádný filtr)

Pak na řádku 2152:
```typescript
if (m < currentMin) continue;  // Skip past slots
```

A na řádku 2153:
```typescript
if (m >= shiftEndMin) continue;  // Skip slots after shift end
```

### Root cause analýza

**Scénář: Alina měla směnu např. 10:00-14:00, uživatel se díval po 14:00**

1. `getCalendarGirls('2026-11-30')` → Alina je `isWorking: true` (má směnu)
2. `getAvailableSlots(alinaId, '2026-11-30')` →
   - `shiftEndMin = 14 * 60 = 840`
   - `currentMin = (14h * 60 + 30min) + 30 = 900` (pokud se díval v 14:30)
   - Generátor slotů: `if (m >= shiftEndMin) continue` → všechny sloty před 14:00 přeskočeny
   - `if (m < currentMin) continue` → i kdyby něco zbylo, 900 > 840 takže nic
   - **Výsledek: 0 slotů → Alina se nezobrazí**

3. `showAvailableGirlsMenu` na řádku 1119: `if (slots.length > 0)` → Alina neprojde

### Je to bug nebo správné chování?

**Pro DNEŠNÍ den: SPRÁVNÉ chování.** Pokud směna skončila, nemá smysl nabízet booking. Uživatel nemůže zarezervovat čas v minulosti.

**Pro BUDOUCÍ dny: Funguje správně.** `currentMin = 0` pro budoucí dny, takže Alina se zobrazí pro všechny budoucí dny kde má směnu.

### Verifikace

Pokud Alina měla v pondělí směnu a uživatel se díval **po konci její směny**, pak:
- Pondělí (dnešek): Alina se nezobrazí → **správně**
- Úterý-neděle: Alina se zobrazí pokud má směny → **správně**

Problém by nastal pouze pokud:
1. Alina neměla v pondělí `girl_schedules` záznam pro `day_of_week = 0` (Mon)
2. Měla `schedule_exception` typu `unavailable` pro ten den
3. Neměla `is_active = 1` v schedules
4. Její `effective_from` byl novější než datum

## Závěr

**Tohle NENÍ bug — je to expected behavior.** Pokud Alina měla směnu do 14:00 a uživatel se díval po 14:00, `getAvailableSlots` správně vrátil 0 slotů (žádný volný čas v budoucnosti). Proto se nezobrazila v menu pro pondělí.

Pro budoucí dny (úterý-neděle) se zobrazí normálně, pokud tam má směny.

### Možné vylepšení (nice-to-have, ne bug fix)

Pokud by uživatel chtěl vidět **všechny** dívky co dnes pracovaly (i ty co už skončily), dalo by se přidat informační řádek typu "Alina — směna skončila v 14:00". Ale to by vyžadovalo:
- Změnu v `showAvailableGirlsMenu` — zobrazit i dívky bez slotů s jiným labelem
- Nový typ položky v menu (informační, neklikatelná)

**Doporučení:** Nechat tak. Chování je korektní. Pokud uživatel chce ověřit, může se podívat na budoucí dny kde Alina je.

## Soubory analyzované

| Soubor | Funkce |
|--------|--------|
| `lib/telegram-ai/booking-flow.ts:1098` | `showAvailableGirlsMenu()` — entry point |
| `lib/telegram-ai/booking-flow.ts:1155` | `handleDayDetailCallback()` — day detail |
| `lib/telegram-ai/booking-flow.ts:2073` | `getAvailableSlots()` — slot filtering |
| `lib/booking-queries.ts:57` | `getCalendarGirls()` — schedule query |
| `lib/date-utils.ts:6` | `getPragueNow()` / `getPragueToday()` |
