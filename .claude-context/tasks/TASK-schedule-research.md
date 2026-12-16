# Research: Systém rozvrhu (směny, schedule)

Podklad pro novou funkci zadávání směn přes StudioFlow bot.

---

## 1. DB tabulky

### 1.1 `girl_schedules` — týdenní výchozí rozvrh

Sloupcová definice (z SQL dotazů, není v Prisma modelu):

| Sloupec | Typ | Popis |
|---------|-----|-------|
| `id` | INTEGER PK | Auto-increment |
| `girl_id` | INTEGER FK→girls | Která dívka |
| `day_of_week` | INTEGER 0-6 | 0=Pondělí, 6=Neděle (NE JS konvence!) |
| `start_time` | TEXT | Formát "HH:MM", cross-midnight: "23:00" |
| `end_time` | TEXT | Formát "HH:MM", cross-midnight: "+24h" např. "31:00" = 07:00 |
| `is_active` | INTEGER 0/1 | Aktivní záznam |
| `location_id` | INTEGER FK→locations | Která pobočka |
| `effective_from` | DATE (nullable) | Od kdy platí (NULL = platí hned/vždy) |
| `created_at` | TIMESTAMP | |
| `updated_at` | TIMESTAMP | |

**Konvence day_of_week:** 0=Po, 1=Út, 2=St, 3=Čt, 4=Pá, 5=So, 6=Ne (konvertováno z JS kde 0=Ne).

**Cross-midnight konvence (+24h):** Noční směny ukládají `end_time` jako `31:00` (=07:00 příštího dne). Helper `displayTime("31:00")` → `"07:00"`, `toStorageTime("23:00", "07:00")` → `{from: "23:00", to: "31:00"}`.

**Effective_from:** Umožňuje naplánovat změnu rozvrhu dopředu. Query vybírá `ORDER BY effective_from DESC NULLS LAST LIMIT 1` — vždy platí nejnovější schedule záznam jehož `effective_from <= date`.

**Jeden záznam = jeden den pro jednu dívku.** Při přidání nového rozvrhu se stávající záznam pro `(girl_id, day_of_week)` nejprve SMAŽE (`DELETE FROM girl_schedules WHERE girl_id=? AND day_of_week=?`), pak INSERT nový.

### 1.2 `schedule_exceptions` — denní výjimky (override)

| Sloupec | Typ | Popis |
|---------|-----|-------|
| `girl_id` | INTEGER FK→girls | |
| `date` | DATE | Konkrétní den (YYYY-MM-DD) |
| `exception_type` | TEXT | `'unavailable'` nebo `'custom_hours'` |
| `start_time` | TEXT (nullable) | Custom hodiny od (při `custom_hours`) |
| `end_time` | TEXT (nullable) | Custom hodiny do |

**Chování:**
- `exception_type = 'unavailable'` → dívka nepracuje, přepíše weekly rozvrh
- `exception_type = 'custom_hours'` → dívka pracuje, ale v jiném čase než default
- Žádný exception záznam → platí weekly rozvrh z `girl_schedules`

**POZOR:** V CLAUDE.md se zmiňuje `today_overrides` ale v kódu tato tabulka NEEXISTUJE — místo ní se používá `schedule_exceptions`. Původní název z plánu (`today_overrides`) nebyl implementován.

### 1.3 Neexistuje `today_overrides`

Žádná tabulka `today_overrides` v kódu ani DB. Vše jde přes `schedule_exceptions`.

---

## 2. Typy směn a hodiny

### 2.1 Preset směny (definované v admin UI)

| Preset | Label CZ | start_time | end_time (storage) | Display |
|--------|----------|------------|-------------------|---------|
| `ranni` / `morning` | Ranní | 10:00 | 16:00 | 10:00 – 16:00 |
| `odpoledni` / `afternoon` | Odpolední | 16:30 | 22:30 | 16:30 – 22:30 |
| `celodenni` / `fullday` | Celodenní | 10:00 | 22:00 | 10:00 – 22:00 |
| `celovecerni` / `allevening` | Celovečerní | 16:30 | 31:00 | 16:30 – 07:00 |
| `nocni` / `night` | Noční | 23:00 | 31:00 | 23:00 – 07:00 |
| `custom` | Vlastní | user input | user input | user defined |

**Dva různé naming systémy v kódu!**
- Admin `addGirlSchedule()` v `admin-actions.ts`: `ranni`, `odpoledni`, `celodenni`, `celovecerni`, `nocni`
- Per-girl `WeeklyScheduleForm.tsx` / `dostupnost/actions.ts`: `morning`, `afternoon`, `fullday`, `allevening`, `night`
- Obě mapují na STEJNÉ časy.

### 2.2 Shift kategorie (pro zobrazení na /rozvrh)

`lib/utils.ts:classifyShift()` klasifikuje na základě `start_time` a `end_time`:

```typescript
type ShiftCategory = 'morning' | 'afternoon' | 'allday' | 'allevening' | 'night';

function classifyShift(from, to):
  if endH >= 24:         // cross-midnight
    startH >= 23 → 'night'
    else → 'allevening'
  if startH < 12 && endH >= 20 → 'allday'
  if startH < 14 → 'morning'
  else → 'afternoon'
```

### 2.3 Provozní doba

Otevírací hodiny agentury: **10:00 – 22:30** (zmíněno v meta tagech). Noční směny přesahují do 07:00 příštího dne.

---

## 3. Jak se rozvrh zobrazuje na /rozvrh

**Soubor:** `app/[locale]/rozvrh/page.tsx` (301 řádků)

### 3.1 Časový rozsah
- Default tab = **dnes**
- Zobrazuje **zbytek aktuálního týdne** (Po–Ne), ale pouze dnes + budoucí dny (ne minulé dny v týdnu)
- URL `?day=YYYY-MM-DD` — pokud den < dnes NEBO mimo aktuální týden → **redirect na dnes**
- Týden se počítá od pondělí (Mon–Sun)

### 3.2 Data flow
1. `getGirlsForDay(date, locationFilter)` z `lib/queries.ts:857`
2. Query joinuje `girl_schedules` (s `effective_from` filtrací) + `schedule_exceptions` + `locations`
3. Logika: exception `unavailable` → skip (null), `custom_hours` → override časy, jinak schedule časy
4. Cross-midnight: kontroluje i předchozí den (`gs_prev`) pro noční směny zasahující do rána
5. Pro dnešek: kontroluje `isWithinShift()`, `isBeforeShift()`, `isShiftEnded()` — skrývá dívky po konci směny
6. Vrací `GirlCard[]` s `shiftCategory`, `shiftFrom`, `shiftTo`, `status`

### 3.3 Zobrazení
- Dívky seskupené do **shift groups**: Ranní → Odpolední → Celodenní → Celovečerní → Noční
- Headings: "Ranní směna (3)", "Odpolední směna (5)" atd.
- Pokud jen 1 skupina → flat grid bez headingů
- Řazení: working → later → off, pak abecedně

### 3.4 Location filter
- Filtr poboček: `?location=slug`
- Porovnává `locations.display_name` z JOIN přes `girl_schedules.location_id`

---

## 4. Admin editor pro směny

### 4.1 Globální přehled rozvrhu: `/admin/schedules`

**Soubor:** `app/[locale]/(admin)/admin/schedules/page.tsx` (794 řádků)

- Zobrazuje **všechny dívky** s jejich týdenním rozvrhem v 7-sloupcové mřížce (Po–Ne)
- Filtr podle dívky (pill buttons)
- Každý schedule záznam zobrazuje čas + lokaci
- **Přidání** rozvrhu: modal s kroky — Dívka → Pobočka → Dny (checkboxy Po–Ne) → Čas per den (preset + custom)
- **Smazání**: per-záznam tlačítko (× Po, × Út, ...)
- **Smazat vše**: smaže všechny schedules
- **Per-day lokace**: každý den může mít jinou pobočku (Žižkov v úterý, Nové Město ve čtvrtek)
- **Effective from**: volitelné datum "platí od"

### 4.2 Per-girl dostupnost: `/admin/divky/[id]/dostupnost`

**Soubor:** `app/[locale]/(admin)/admin/divky/[id]/dostupnost/page.tsx`

3 sekce:
1. **TodayPanel** — status dnes (Online/Volno/Override), tlačítko "Volno do konce dne" (vytvoří `schedule_exceptions` s `unavailable`)
2. **WeeklyScheduleForm** — 7 řádků (Po–Ne), každý má:
   - Toggle on/off
   - Preset radios (Ranní/Odpolední/Celodenní/Celovečerní/Noční/Vlastní)
   - Custom time inputs (Od/Do)
   - Location select
   - Bulk akce: Po–Pá celodenní, Víkend volno, Reset vše
3. **CalendarOverride** — měsíční kalendář s barevnými dny (zelená=dostupná, červená=volno)
   - Klik na den → `/admin/divky/[id]/dostupnost/den/[date]` (Phase 2 — ZATÍM PLACEHOLDER, neimplementováno!)
   - Bulk: "Příští týden volno", "Smazat override v [měsíc]"

### 4.3 Server actions

| Action | Soubor | Co dělá |
|--------|--------|---------|
| `addGirlSchedule` | `lib/admin-actions.ts:1129` | Přidá weekly schedule (DELETE old + INSERT new) |
| `deleteGirlSchedule` | `lib/admin-actions.ts:1200` | Smaže jeden schedule záznam |
| `deleteAllSchedules` | `lib/admin-actions.ts` | Smaže VŠE |
| `saveWeeklySchedule` | `dostupnost/actions.ts:16` | Uloží celý týden najednou (7 dnů) |
| `setTodayOff` | `dostupnost/actions.ts:65` | Nastaví exception `unavailable` pro dnešek |
| `applyMonthBulk` | `dostupnost/actions.ts:87` | Hromadné akce: next_week_off, clear_month |

---

## 5. Studio (pohled dívky)

### 5.1 Dostupnost (read-only): `/studio/dostupnost`

**Soubor:** `app/[locale]/studio/dostupnost/page.tsx`

- **Read-only** — "Rozvrh spravuje agentura. Pokud potřebuješ změnu, kontaktuj management."
- Zobrazuje dnešní status (Online/Volno + časy) a týdenní rozvrh (Po–Ne)
- Dívka NEMŮŽE editovat svůj rozvrh přes Studio UI

### 5.2 Kalendář: `/studio/kalendar`

**Soubor:** `app/[locale]/studio/kalendar/page.tsx`

- 14-denní přehled (dnes + 13 dní dopředu)
- Každý den: shift časy, lokace, bookings (pending/confirmed/completed)
- Google Calendar integrace (read-only events, pokud admin propojil)
- Read-only — dívka nemůže editovat

### 5.3 Schedule (booking přehled): `/studio/schedule`

**Soubor:** `app/studio/schedule/page.tsx`

- Týdenní pohled s navigací (← minulý týden / příští →)
- Zobrazuje: den, čas směny, počet rezervací, lokaci
- Týdenní souhrn: celkem rezervací + body
- Neomezený rozsah týdnů (navigace zpět i dopředu)

---

## 6. Kolik dní dopředu se dá zadat

### 6.1 Weekly schedule (`girl_schedules`)
- **Neomezené** — weekly schedule platí opakovaně každý týden
- S `effective_from` lze naplánovat změnu rozvrhu na konkrétní datum dopředu
- Žádný limit kolik dopředu

### 6.2 Exceptions (`schedule_exceptions`)
- **Neomezené** — admin může vytvořit exception na libovolné budoucí datum
- Bulk "Příští týden volno" = 7 dní dopředu
- Žádný automatický cleanup starých exceptions (na rozdíl od CLAUDE.md kde se zmiňuje cron 03:00 pro today_overrides DELETE)

### 6.3 Zobrazení
- **Veřejný /rozvrh**: aktuální týden Po–Ne (max 7 dní dopředu do neděle)
- **Studio /kalendar**: 14 dní dopředu
- **Studio /schedule**: libovolný týden (navigace)
- **Admin**: libovolný měsíc (kalendář override)

### 6.4 Telegram bot
- `getWeekSchedule` tool: aktuální týden (Po–Ne), skipuje minulé dny
- `getAvailableSlots` v booking flow: dnešek + zítřek (2 dny)

---

## 7. Klíčové poznatky pro StudioFlow bot

### 7.1 Co bot potřebuje pro zadávání směn

Bot musí umět operace, které teď dělá admin přes web:

1. **Nastavit weekly schedule** — pro konkrétní dny v týdnu, s presetem nebo custom časem, a lokací
   - Mapuje na: `DELETE FROM girl_schedules WHERE girl_id=? AND day_of_week=?` + `INSERT`
   - Girl musí být identifikovaná (z `telegram_users.girl_id` nebo chat kontextu)

2. **Nastavit exception** — volno na konkrétní den, nebo custom hodiny
   - Mapuje na: `INSERT INTO schedule_exceptions (girl_id, date, exception_type, start_time, end_time)`

3. **Zrušit exception** — vrátit se na výchozí
   - Mapuje na: `DELETE FROM schedule_exceptions WHERE girl_id=? AND date=?`

4. **Zobrazit aktuální rozvrh** — co platí tento týden
   - Už existuje: `getGirlWeekSchedule()` v `studio-queries.ts`

### 7.2 Autentifikace dívky

`app/[locale]/studio/*` používá `requireGirl()` z `lib/auth.ts` — session-based. Bot bude potřebovat alternativní cestu identifikace:
- `telegram_users` tabulka: `telegram_user_id` → `girl_id` (1:1 pro dívky)
- Pokud `telegram_users.girl_id IS NOT NULL` → jde o dívku, ne klienta
- Bot může mít tool `setMySchedule` / `setDayOff` které interně zjistí `girl_id` z chat kontextu

### 7.3 Cross-midnight konvence

KRITICKÉ: Bot musí správně převádět user input na storage formát:
- User říká "23:00 do 07:00" → storage: `start=23:00, end=31:00`
- Funkce `toStorageTime(from, to)` v `lib/utils.ts` to řeší automaticky

### 7.4 Revalidace

Po změně schedule je potřeba invalidovat cache:
- `revalidatePath('/cs/rozvrh')` — veřejná stránka
- `revalidatePath('/cs/admin/schedules')` — admin přehled
- `revalidatePath('/cs/studio/dostupnost')` — studio pohled dívky
- Bot operace by měly volat stejné revalidace

### 7.5 Presets vs. custom

Pro bot UX bude nejjednodušší nabízet presets jako inline keyboard:
- 🌅 Ranní (10–16)
- 🌞 Odpolední (16:30–22:30)
- ☀️ Celodenní (10–22)
- 🌆 Celovečerní (16:30–07)
- 🌙 Noční (23–07)
- ✏️ Vlastní čas

### 7.6 Per-day lokace

Dívka může být v jiné pobočce každý den. Bot musí umět specifikovat lokaci. Ale pro zjednodušení může nabídnout "výchozí pobočku" a jen když dívka chce jiný den jinde, ptát se.

---

## 8. Soubory relevantní pro implementaci

| Soubor | Relevance |
|--------|-----------|
| `lib/utils.ts:50-107` | `toStorageTime()`, `displayTime()`, `classifyShift()`, `ShiftCategory` |
| `lib/studio-queries.ts` | `getGirlWeekSchedule()`, `getGirlShift()`, `getGirlDayBookings()` |
| `lib/admin-actions.ts:1119-1210` | `addGirlSchedule()`, `deleteGirlSchedule()`, PRESET_TIMES |
| `app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions.ts` | `saveWeeklySchedule()`, `setTodayOff()`, `applyMonthBulk()`, PRESETS |
| `lib/queries.ts:486-494` | `getSchedulesForGirl()` |
| `lib/queries.ts:857-1048` | `getGirlsForDay()` — kompletní schedule resolution |
| `lib/telegram-ai/tool-handlers.ts:313-357` | `getWeekSchedule()` — bot tool |
| `components/admin/schedule/WeeklyScheduleForm.tsx` | Reference pro preset detection |
| `components/admin/schedule/CalendarOverride.tsx` | Exception UI |
| `components/admin/schedule/TodayPanel.tsx` | Dnes status resolution |

---

## 9. Co CHYBÍ (pro Phase 2)

1. **Per-day exception editor** — `/admin/divky/[id]/dostupnost/den/[date]` je PLACEHOLDER ("Phase 2, bude implementováno brzy")
2. **Cron job pro cleanup** — CLAUDE.md zmiňuje `DELETE FROM today_overrides WHERE date < CURRENT_DATE` ale neexistuje (ani tabulka `today_overrides` ani cron)
3. **Bot tools pro schedule management** — dívka nemůže měnit rozvrh jinak než přes management kontakt
4. **Notifikace při změně schedule** — admin změní rozvrh, dívka se nedozví (kromě manuálního kontaktu)
