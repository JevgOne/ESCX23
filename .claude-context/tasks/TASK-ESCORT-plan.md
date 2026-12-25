# TASK: Escort režim pro profily — plán

**Datum:** 2026-12-16
**Zadání:** Uživatel chce zapínat profily holkám na escort režim pro daný den. Nemají pevný čas od–do, prostě svítí online a v badge místo "Dnes 10:00 – 16:00" bude "Dnes Escort".

---

## 1. ANALÝZA — CO UŽ EXISTUJE

### girl_type = 'escort_only' (permanentní typ)
Existující `FEATURE-escort-only-plan.md` řeší PERMANENTNÍ escort dívky (sloupec `girls.girl_type`). Toto je JINÝ požadavek — uživatel chce **denní escort toggle** pro JAKOUKOLI dívku (i apartment dívku).

### schedule_exceptions (denní override systém)
Tabulka `schedule_exceptions` slouží k přepisu výchozího týdenního rozvrhu na konkrétní den:
- `exception_type` — CHECK constraint: `IN ('unavailable', 'custom_hours')`
- `start_time`, `end_time` — volitelné časy
- Používáno v admin: "Volno do konce dne" (setTodayOff), kalendář overrides
- Cron `cleanup-daily-overrides` maže výjimky po 22:31

### Kde se zobrazuje status/badge
| Místo | Soubor | Co zobrazuje |
|-------|--------|--------------|
| GirlCard (listing /divky) | `components/girl/GirlCard.tsx:134-150` | "Dnes 10:00 — 16:00" / "Později 16:30" |
| ProfilHero (profil) | `components/profil/ProfilHero.tsx:200-204` | "Dnes 10:00–16:00" / "Později 16:30" |
| ProfilStickyCta | `components/profil/ProfilStickyCta.tsx:65-66` | "Dnes 10:00–16:00" |
| Rozvrh (/rozvrh) | `app/[locale]/rozvrh/page.tsx` | Karty dívek (via GirlCard) |
| Admin TodayPanel | `components/admin/schedule/TodayPanel.tsx:49-73` | "Online" / "Volno (override)" |
| Booking queries | `lib/booking-queries.ts` | CalendarGirl shift info |
| Telegram bot | `lib/telegram-ai/tool-handlers.ts` | Caption u fotek |

### Jak se počítá status
V `lib/queries.ts` (getGirlsWithToday, getGirlScheduleForToday, getGirlsForDay):
1. JOIN `girl_schedules` pro aktuální day_of_week → `shift_from`, `shift_to`
2. JOIN `schedule_exceptions` pro aktuální date → `exception_type`, `ex_from`, `ex_to`
3. Pokud `exception_type = 'unavailable'` → off (žádná směna)
4. Pokud `exception_type = 'custom_hours'` → přepsat časy z exception
5. Pokud shift_from + shift_to existují → isWithinShift(now) → working/later/off
6. **Klíčové:** Pokud dívka nemá shift (rawFrom/rawTo = null) → `status = 'off'` → `return null` (neukáže se v listingu!)

---

## 2. NÁVRH ŘEŠENÍ

### Přístup: Nový `exception_type = 'escort'`

Nejčistší řešení je přidat nový typ výjimky `'escort'` do `schedule_exceptions`. Když admin nastaví dívce escort na daný den:
- INSERT `schedule_exceptions (girl_id, date, exception_type)` s `'escort'`
- Bez `start_time`/`end_time` (escort nemá pevné hodiny)
- Dívka svítí jako **online** celý den s badge "Dnes Escort"
- Automaticky se smaže cronem po 22:31 (stávající cleanup)

### Proč NE jiné přístupy

| Alternativa | Problém |
|-------------|---------|
| custom_hours s celým dnem (00:00–23:59) | Chybí sémantika "Escort", badge by ukazoval hodiny |
| Nová tabulka `girl_escort_days` | Zbytečná duplikace — schedule_exceptions už dělá denní overrides |
| Boolean `is_escort_today` v girls | Nehistorické, nelze nastavit dopředu, neškáluje |

### DB Migrace — CHECK constraint problém

**PROBLÉM:** `schedule_exceptions.exception_type` má CHECK constraint: `IN ('unavailable', 'custom_hours')`.
SQLite NEUMÍ ALTER TABLE pro změnu CHECK constraint. Musíme tabulku RECREATE:

```sql
-- 1. Rename old table
ALTER TABLE schedule_exceptions RENAME TO schedule_exceptions_old;

-- 2. Create new table with updated CHECK
CREATE TABLE schedule_exceptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  girl_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  exception_type TEXT NOT NULL CHECK(exception_type IN ('unavailable', 'custom_hours', 'escort')),
  start_time TEXT,
  end_time TEXT,
  reason TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
);

-- 3. Copy data
INSERT INTO schedule_exceptions SELECT * FROM schedule_exceptions_old;

-- 4. Drop old table
DROP TABLE schedule_exceptions_old;
```

**Implementace v `lib/db.ts`:** Jako named migration v `_migrations` tabulce (vzor: `shift_requests_custom` migrace na řádcích 136-165).

---

## 3. LOGIKA STATUSU PRO ESCORT

### Nová logika v queries (pseudo-kód):

```typescript
// Po načtení exception_type:
if (r.exception_type === 'unavailable') {
  rawFrom = null; rawTo = null; // → off
}
if (r.exception_type === 'custom_hours') {
  rawFrom = r.ex_from ?? rawFrom;
  rawTo = r.ex_to ?? rawTo;
}
// NOVÉ:
if (r.exception_type === 'escort') {
  // Escort = online celý den, žádné konkrétní hodiny
  isEscortToday = true;
  status = 'working';  // svítí jako online
  rawFrom = null;       // žádné hodiny v badge
  rawTo = null;
}
```

### Badge zobrazení:

| Stav | Stávající badge | Nový escort badge |
|------|-----------------|-------------------|
| working | "Dnes 10:00 — 16:00" | "Dnes Escort" |
| later | "Později 16:30" | N/A (escort je vždy "working") |
| off | (neukáže se) | N/A |

### Důsledky pro status:
- Escort override = dívka je **vždy working** celý den (do 22:31 kdy cron smaže)
- Nepotřebuje start_time/end_time
- Stále se musí zobrazit v listingu (nemůže být return null)

---

## 4. SOUBORY K ÚPRAVĚ

### Fáze 1: DB migrace + admin UI (MUST)

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | Named migration: recreate schedule_exceptions s escort v CHECK |
| `app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions.ts` | Nová akce `setTodayEscort(formData)` |
| `components/admin/schedule/TodayPanel.tsx` | Nové tlačítko "Escort dnes" + zobrazení stavu |

#### `lib/db.ts` — migrace (cca řádek 195+)

```typescript
const escortDone = await client.execute({
  sql: `SELECT 1 FROM _migrations WHERE name = 'schedule_exceptions_escort' LIMIT 1`,
  args: [],
});
if (!escortDone.rows.length) {
  try {
    await client.execute(`ALTER TABLE schedule_exceptions RENAME TO schedule_exceptions_old`);
    await client.execute(`
      CREATE TABLE schedule_exceptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        girl_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        exception_type TEXT NOT NULL CHECK(exception_type IN ('unavailable', 'custom_hours', 'escort')),
        start_time TEXT,
        end_time TEXT,
        reason TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
      )
    `);
    await client.execute(`INSERT INTO schedule_exceptions SELECT * FROM schedule_exceptions_old`);
    await client.execute(`DROP TABLE schedule_exceptions_old`);
  } catch { /* table may already have been migrated */ }
  await client.execute({
    sql: `INSERT INTO _migrations (name) VALUES (?)`,
    args: ['schedule_exceptions_escort'],
  });
}
```

#### `dostupnost/actions.ts` — nová akce

```typescript
export async function setTodayEscort(formData: FormData) {
  await requireAdmin();
  const girlId = Number(formData.get('girl_id'));
  if (!girlId) return;

  const today = pragueDateISO();

  // Remove any existing exception for today
  await db.execute({
    sql: `DELETE FROM schedule_exceptions WHERE girl_id = ? AND date = ?`,
    args: [girlId, today],
  });

  // Insert escort exception
  await db.execute({
    sql: `INSERT INTO schedule_exceptions (girl_id, date, exception_type) VALUES (?, ?, 'escort')`,
    args: [girlId, today],
  });

  revalidatePath(`/cs/admin/divky/${girlId}/dostupnost`);
  revalidatePath(`/en/admin/divky/${girlId}/dostupnost`);
}
```

#### `TodayPanel.tsx` — zobrazení + tlačítko

V statusu (řádky 53-73):
```typescript
// NOVÉ — po řádku 63:
} else if (ex.exception_type === 'escort') {
  statusText = 'Escort (online)';
  statusClass = 'today-status-escort';  // zelená/zlatá barva
  timeRange = null;  // žádné hodiny
}
```

V actions (řádky 90-105):
```tsx
{/* Stávající "Volno do konce dne" tlačítko zůstává */}
<form action={setTodayEscort}>
  <input type="hidden" name="girl_id" value={girlId} />
  <button type="submit" className="today-btn today-btn-escort">
    Escort dnes
  </button>
</form>
```

Import: přidat `setTodayEscort` z actions.

### Fáze 2: Veřejné stránky — badge (MUST)

| Soubor | Změna |
|--------|-------|
| `lib/queries.ts` | 6+ query funkcí: přidat escort logiku |
| `components/girl/GirlCard.tsx` | Badge "Dnes Escort" |
| `components/profil/ProfilHero.tsx` | Badge "Dnes Escort" |
| `components/profil/ProfilStickyCta.tsx` | Badge "Dnes Escort" |

#### `lib/queries.ts` — dotčené funkce

**PATTERN** (opakuje se v každé funkci):

Každá z těchto funkcí má stejný pattern — po načtení exception_type rozhoduje o rawFrom/rawTo:

1. **`getGirlsWithToday()`** řádek 236-243 + mapování řádek 245-299
2. **`getGirlsForService()`** řádek 111-118
3. **`getGirlsForDay()`** řádek 935-944
4. **`getGirlScheduleForToday()`** řádek 1789-1796
5. **`getGirlsForListing()`** (kolem řádku 2328-2338)
6. **`getGirlBySlugFull()`** (kolem řádku 2441-2450)

**Změny v každé funkci:**

1. **Po kontrole `custom_hours`** přidat:
```typescript
if (r.exception_type === 'escort') {
  // Escort override — girl is "working" all day, no specific hours
  rawFrom = null;
  rawTo = null;
  isEscortToday = true;
}
```

2. **V status výpočtu** přidat escape pro escort:
```typescript
// Stávající:
if (rawFrom && rawTo) {
  if (isWithinShift(now, rawFrom, rawTo)) status = 'working';
  else if (isBeforeShift(now, rawFrom, rawTo)) status = 'later';
  else status = 'off';
}

// NOVÉ — přidat před tím:
if (isEscortToday) {
  status = 'working';  // escort je vždy working
}
```

3. **V return null check** (řádek 260 v getGirlsWithToday):
```typescript
// Stávající:
if (status === 'off' && !isPaused) return null;

// NOVÉ:
if (status === 'off' && !isPaused && !isEscortToday) return null;
```

4. **V GirlCard interfejsu** přidat:
```typescript
export interface GirlCard {
  // ... existující
  isEscortToday: boolean;  // NOVÉ
}
```

5. **V return objektu** přidat:
```typescript
return {
  // ... existující
  isEscortToday,
};
```

#### `GirlCard.tsx` — badge

Řádky 134-150 (time badge v photo wrap):
```tsx
{/* NOVÉ — escort badge */}
{girl.isEscortToday && girl.status === 'working' && (
  <span className="girl-photo-time girl-photo-time-escort">
    <span className="girl-photo-dot" />
    {todayLabel} Escort
  </span>
)}
{/* Stávající working badge — přidat podmínku !girl.isEscortToday */}
{girl.status === 'working' && girl.shiftFrom && girl.shiftTo && !girl.isEscortToday && (
  <span className="girl-photo-time">
    <span className="girl-photo-dot" />
    {todayLabel} {girl.shiftFrom} — {girl.shiftTo}
  </span>
)}
```

Lokalizace badge textu:
```typescript
const ESCORT_TODAY: Record<string, string> = {
  cs: 'Escort',
  en: 'Escort',
  de: 'Escort',
  uk: 'Ескорт',
};
```

#### `ProfilHero.tsx` — badge

Řádek 200-204 (statusText):
```typescript
const statusText = isEscortToday
  ? `${todayLbl} Escort`
  : shiftStatus === 'working' && shiftFrom && shiftTo
    ? `${todayLbl} ${shiftFrom}–${shiftTo}`
    : shiftStatus === 'later' && shiftFrom
      ? `${laterLbl} ${shiftFrom}`
      : null;
```

Přidat `isEscortToday` do props interfejsu.

#### `ProfilStickyCta.tsx` — badge

Řádek 65-66:
```typescript
if (isEscortToday) return `${L.today} Escort`;
if (shiftStatus === 'working' && shiftFrom && shiftTo) return `${L.today} ${shiftFrom}–${shiftTo}`;
```

### Fáze 3: Profil page — předání dat (MUST)

| Soubor | Změna |
|--------|-------|
| `app/[locale]/profil/[slug]/page.tsx` | Předat `isEscortToday` do ProfilHero + ProfilStickyCta |

V `getGirlScheduleForToday()` návratový typ `GirlTodaySchedule` rozšířit o `isEscortToday: boolean`.

### Fáze 4: Rozvrh page (SHOULD)

| Soubor | Změna |
|--------|-------|
| `app/[locale]/rozvrh/page.tsx` | Escort dívky se zobrazí v rozvrhu s badge "Escort" |

Stávající `getGirlsForDay()` je již upraven pro escort filtr (`locationFilter === 'escort'`). Stačí přidat logiku pro `isEscortToday` v mapování.

### Fáze 5: Booking queries (SHOULD)

| Soubor | Změna |
|--------|-------|
| `lib/booking-queries.ts` | CalendarGirl — escort status |
| `lib/booking-actions.ts` | AvailableGirl — escort status |

### Fáze 6: Admin den override page (NICE)

| Soubor | Změna |
|--------|-------|
| `app/[locale]/(admin)/admin/divky/[id]/dostupnost/den/[date]/page.tsx` | Přidat escort option (zatím placeholder) |

---

## 5. CSS STYLING

### Nové CSS třídy

```css
/* Escort badge na GirlCard — zlatá/oranžová */
.girl-photo-time-escort {
  background: linear-gradient(135deg, #f59e0b, #d97706);
  color: #fff;
}

/* TodayPanel escort status */
.today-status-escort .today-status-dot {
  background-color: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.4);
}

/* Escort button v TodayPanel */
.today-btn-escort {
  background: linear-gradient(135deg, #f59e0b, #d97706);
  color: #fff;
  border: none;
}
```

---

## 6. GirlTodaySchedule INTERFACE

Stávající:
```typescript
interface GirlTodaySchedule {
  shiftFrom: string | null;
  shiftTo: string | null;
  status: GirlStatus;
  scheduleLocation: string | null;
  scheduleLocationSlug: string | null;
  scheduleAddress: string | null;
}
```

Nové:
```typescript
interface GirlTodaySchedule {
  shiftFrom: string | null;
  shiftTo: string | null;
  status: GirlStatus;
  scheduleLocation: string | null;
  scheduleLocationSlug: string | null;
  scheduleAddress: string | null;
  isEscortToday: boolean;  // NOVÉ
}
```

---

## 7. LOKALIZACE

```typescript
// Badge text — ve všech komponentách kde se zobrazuje:
const ESCORT_TODAY_LABEL: Record<string, string> = {
  cs: 'Escort',
  en: 'Escort',
  de: 'Escort',
  uk: 'Ескорт',
};
```

Vzor badge: `"Dnes Escort"` / `"Today Escort"` / `"Heute Escort"` / `"Сьогодні Ескорт"`

---

## 8. EDGE CASES

### 8.1 Dívka má normální směnu + escort override
Escort override **přebije** normální směnu. Místo "Dnes 10:00 – 16:00" bude "Dnes Escort". Logika: exception_type se kontroluje PŘED shift times.

### 8.2 Dívka s girl_type = 'escort_only' + escort override
Jde o redundanci — escort_only dívka je permanentně escort. Ale uživatel může chtít zapnout escort i apartment dívce. Override funguje nezávisle na girl_type.

### 8.3 Escort override na budoucí den (ne jen dnes)
Stávající systém umí schedule_exceptions na libovolné datum (admin kalendář override). Tlačítko "Escort dnes" nastaví dnešek, ale den-specifická stránka (`/dostupnost/den/[date]`) by měla umožnit nastavit escort i na budoucí dny. (Fáze 6 — NICE)

### 8.4 Cron cleanup
Stávající cron `cleanup-daily-overrides` maže `schedule_exceptions WHERE date <= today` v 22:31. Escort výjimky se smažou automaticky — žádná změna potřeba.

### 8.5 Zrušení escort override
Admin klikne "Volno do konce dne" (setTodayOff) → DELETE stávající exception + INSERT unavailable. Escort override se tím přepíše.
Nebo přidat explicitní tlačítko "Zrušit escort" v TodayPanel.

### 8.6 Booking slot availability
Escort dívka nemá pevné hodiny → booking slot check je problematický. MVP: operátorka manuálně vytvoří booking, doba je na domluvě. Formulář musí být flexibilnější pro escort bookings.

---

## 9. CELKOVÝ SOUHRN ÚPRAV

| Fáze | Priorita | Soubory | Popis |
|------|----------|---------|-------|
| 1 | MUST | lib/db.ts, admin actions, TodayPanel | DB migrace + admin tlačítko |
| 2 | MUST | lib/queries.ts, GirlCard, ProfilHero, ProfilStickyCta | Badge na veřejném webu |
| 3 | MUST | profil page | Předání isEscortToday do komponent |
| 4 | SHOULD | rozvrh page | Escort v rozvrhu |
| 5 | SHOULD | booking-queries, booking-actions | Booking panel |
| 6 | NICE | den override page | Escort na budoucí dny |

**Celkem:** ~10 souborů, cca 3-4h implementace

---

## 10. IMPLEMENTAČNÍ POSTUP (pro implementátora)

1. **DB migrace** (`lib/db.ts`) — recreate schedule_exceptions s 'escort' v CHECK
2. **Admin action** (`dostupnost/actions.ts`) — `setTodayEscort()`
3. **TodayPanel** — tlačítko + stav zobrazení
4. **GirlCard interface** (`lib/queries.ts`) — přidat `isEscortToday: boolean`
5. **Query funkce** (`lib/queries.ts`) — 6 funkcí: escort exception logika
6. **GirlCard component** — escort badge
7. **ProfilHero** — escort badge v props + render
8. **ProfilStickyCta** — escort badge
9. **Profil page** — předat isEscortToday
10. **CSS** — escort badge styling (zlatá/oranžová)

---

## 11. OTÁZKY PRO UŽIVATELE

1. **Chce mít možnost nastavit escort i na budoucí dny** (přes kalendář override), nebo jen "Escort DNES"?
2. **Chce escort badge jinou barvu** než normální online badge (zlatá/oranžová vs zelená)?
3. **Lokace:** Když je dívka na escort, co se zobrazí místo adresy apartmánu? "Escort" / "K vám" / nic?
