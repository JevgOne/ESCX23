# TASK: Escort režim v2 — Escort jako lokace (RESTART)

**Datum:** 2026-12-17
**Kontext:** Předchozí přístup (`exception_type = 'escort'` ve `schedule_exceptions`) byl ŠPATNÝ. Uživatel chce escort jako **normální směnu** s lokací "Escort" — žádné exceptions, žádné speciální cesty.

---

## 1. CO UŽIVATEL CHCE

> "Ja sem po tobe chtěl ať se přidají normálně"
> "Ne, se udělá nový tab"
> "Musí být ve výpisu"
> "Ten badge tam musí být, chápeš"

**Escort = normální pracovní den.** Holka se přiřadí na směnu přes admin rozvrh, jako lokaci vybere "Escort" místo apartmánu. Tečka.

- Žádný speciální `exception_type = 'escort'`
- Žádný syntetický rozsah
- Holka má normální `start_time` / `end_time` jako každá jiná
- V badge místo "Dnes 10:00–16:00" zobrazí "Dnes Escort" (fialový badge)
- Na `/divky` nový tab: `Všechny | V apartmánu | Escort`
- Na `/rozvrh` tab "Escort" vedle lokací (UŽ TAM JE — řádek 167 rozvrh/page.tsx)

---

## 2. AKTUÁLNÍ STAV

### locations tabulka
```sql
CREATE TABLE locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,        -- slug: 'praha-2', 'praha-3'
  display_name TEXT NOT NULL,       -- 'Praha 2', 'Žižkov Praha 3'
  address TEXT,
  postal_code TEXT,
  city TEXT NOT NULL,               -- 'Praha'
  district TEXT,                    -- 'Praha 2', 'Praha 3'
  is_active INTEGER DEFAULT 1,
  is_primary INTEGER DEFAULT 0,
  max_girls_per_shift INTEGER DEFAULT 3,
  status TEXT DEFAULT 'active',     -- 'active' | 'reconstruction' | 'closed'
  opening_date TEXT,
  ...
);
```

V produkci existují reálné apartmány (Praha 2 Vinohrady, Praha 3 Žižkov, Praha 5 Anděl, ...).

### girl_schedules tabulka
```sql
CREATE TABLE girl_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  girl_id INTEGER NOT NULL,
  day_of_week INTEGER NOT NULL,     -- 0=Mon, 6=Sun
  start_time TEXT,                  -- '10:00'
  end_time TEXT,                    -- '22:00'
  is_active INTEGER DEFAULT 1,
  location_id INTEGER,              -- FK → locations.id
  effective_from TEXT,
  ...
);
```

Admin přiřazuje holku na den: zapne den → vybere preset (ranní/odpolední/celodenní/noční) → vybere lokaci z `<select>`. Location je nullable → escort holky zatím nemají location.

### /rozvrh page (app/[locale]/rozvrh/page.tsx)
Řádky 160-168 — location tabs:
```ts
const locations = [
  { slug: 'all', label: allLabel },
  ...openLocations.map((l) => ({ slug: l.name, label: l.displayName })),
  { slug: 'escort', label: escortLabel },  // ← UŽ EXISTUJE hardcoded
];
```
Tab "Escort" na /rozvrh **UŽ JE** — ale filtruje přes `girl_type === 'escort_only'` (permanentní typ), ne přes lokaci.

### /divky page (app/[locale]/divky/page.tsx)
Filtr `type` v URL params: `?type=escort_only` / `?type=apartment`.
FiltersBar má 3 toggle options: "Všechny" / "V apartmánu" / "Escort".
Filtruje přes `girls.girl_type` sloupec, NE přes lokaci.

### GirlCard badge (components/girl/GirlCard.tsx)
```tsx
{girl.isEscortToday && girl.status === 'working' && (
  <span className="girl-photo-time girl-photo-time-escort">
    <span className="girl-photo-dot" />
    {todayLabel} {ESCORT_LABEL[locale] ?? 'Escort'}
  </span>
)}
```
Badge "Dnes Escort" **UŽ EXISTUJE** — zobrazí se když `isEscortToday = true`.

### Booking systém
`getCalendarGirls()`, `getAvailableGirls()`, `getAvailableSlots()` — všechny pracují se `shiftStart`/`shiftEnd` z `girl_schedules` JOINed přes `locations`. Escort s normální směnou = normální start/end → **BOOKING SYSTÉM FUNGUJE BEZ ZMĚNY**.

---

## 3. NOVÝ PŘÍSTUP: Escort = lokace v DB

### Krok 1: INSERT nová lokace "Escort"

```sql
INSERT INTO locations (name, display_name, city, district, is_active, is_primary, max_girls_per_shift, status)
VALUES ('escort', 'Escort', 'Praha', NULL, 1, 0, 99, 'active');
```

**Důležité:**
- `name = 'escort'` — slug pro URL filtry
- `display_name = 'Escort'` — zobrazí se v admin select, v rozvrhu, v badge
- `district = NULL` — escort nemá okres
- `address = NULL` — escort nemá adresu (holka přijede ke klientovi)
- `max_girls_per_shift = 99` — escort nemá kapacitní limit
- `is_primary = 0` — není to hlavní pobočka
- `is_active = 1` — aktivní

Migrace: named migration v `lib/db.ts`.

### Krok 2: Admin přiřadí holku na escort směnu

**Žádná změna v UI!** Admin jde do dostupnosti holky → zapne den → vybere čas → v selectu lokací vidí novou možnost "Escort" vedle "Praha 2 · Praha 2", "Žižkov · Praha 3", atd.

```
<select name="day_0_location">
  <option value="">— Pobočka —</option>
  <option value="1">Praha 2 · Praha 2</option>     ← existující
  <option value="2">Žižkov · Praha 3</option>       ← existující
  <option value="3">Anděl · Praha 5</option>        ← existující
  <option value="X">Escort</option>                  ← NOVÉ (automaticky z DB)
</select>
```

WeeklyScheduleForm.tsx řádek 133-140 renderuje `locations.map()` → nová lokace se objeví **automaticky** z `getActiveLocations()`.

### Krok 3: Detekce "isEscortToday" přes lokaci

Místo `exception_type === 'escort'` → detekujeme **lokace = "Escort"**.

V queries: všude kde se JOIN-uje `locations` a čte `l.display_name`, stačí zkontrolovat:
```ts
const isEscortToday = scheduleLocation === 'Escort' || locationName === 'Escort';
// NEBO přes slug:
const isEscortToday = locationSlug === 'escort';
```

**Nejčistší varianta:** Přidat do `locations` tabulky boolean `is_escort INTEGER DEFAULT 0`:
```sql
ALTER TABLE locations ADD COLUMN is_escort INTEGER DEFAULT 0;
UPDATE locations SET is_escort = 1 WHERE name = 'escort';
```
Pak v queries: `l.is_escort = 1 → isEscortToday = true`.

---

## 4. SEZNAM ZMĚN

### MUSÍ SE ZMĚNIT (kód se aktuálně ptá na `exception_type === 'escort'`)

Všechna tato místa se musí přepsat z `exception_type === 'escort'` na detekci přes lokaci:

| # | Soubor | Řádek | Aktuální logika | Nová logika |
|---|--------|-------|-----------------|-------------|
| 1 | `lib/queries.ts` | 120-125 | `if (r.exception_type === 'escort')` → isEscortToday | `if (scheduleLocation === 'Escort')` → isEscortToday. **Holka MÁ shift times** → nemazat rawFrom/rawTo! |
| 2 | `lib/queries.ts` | 254-258 | Same pattern (2nd getGirlsWithToday) | Same fix |
| 3 | `lib/queries.ts` | 957-995 | `getGirlsForDay()` — exception_type escort branch | Odstranit celý escort exception branch. Holka s location=Escort projde normálně přes shift times. Badge: `isEscortToday = loc === 'Escort'` |
| 4 | `lib/queries.ts` | 1031-1041 | `getGirlsForDay()` locationFilter === 'escort' → girl_type check | `locationFilter === 'escort'` → check `loc === 'Escort'` místo girl_type |
| 5 | `lib/queries.ts` | 1854-1856 | `getGirlScheduleForToday()` exception_type escort | Detekce přes location: `if (l.name === 'escort') isEscortToday = true`. Holka MÁ times → vrátit je! |
| 6 | `lib/queries.ts` | 1974-1977 | `getGirlWeeklySchedule()` exception escort | Přidat location info do weekly data, `isEscort = locName === 'Escort'` |
| 7 | `lib/queries.ts` | 2332-2343 | `getGirlsForListing()` SQL CASE escort exception | Odstranit `WHEN se.exception_type = 'escort'` CASEs. Escort holky mají normální shift → SQL CASE funguje automaticky. |
| 8 | `lib/queries.ts` | 2419-2423 | `getGirlsForListing()` JS escort exception → isEscortToday | `isEscortToday = scheduleLocation === 'Escort'` |
| 9 | `lib/queries.ts` | 2540-2544 | `getGirlsForHashtag()` escort exception | Same fix |

### BADGE — již funguje, jen zdroj `isEscortToday` se změní

| # | Soubor | Stav | Poznámka |
|---|--------|------|----------|
| 10 | `components/girl/GirlCard.tsx:135` | OK | Badge renderuje se z `girl.isEscortToday` — jen změnit zdroj |
| 11 | `components/profil/ProfilHero.tsx:200` | ZMĚNA | Přidat: pokud `isEscortToday` → status text "Dnes Escort" místo "Dnes HH:MM–HH:MM" |
| 12 | `components/profil/ProfilStickyCta.tsx:35` | ZMĚNA | Přidat: pokud `isEscortToday` → district = "Escort" |

### /divky FILTR — přepsat z girl_type na lokaci

| # | Soubor | Změna |
|---|--------|-------|
| 13 | `lib/queries.ts:2295-2298` | `getGirlsForListing()` — `if (f.type === 'escort_only')` filtruje přes `girl_type`. Přidat: escort tab filtruje i přes `schedule_location = 'Escort'` pro holky co dnes dělají escort |
| 14 | `components/divky/FiltersBar.tsx:91` | Tab "Escort" value zůstane `escort_only`, ale LABEL je "Escort" — OK |

**POZOR na sémantiku:** Tab "Escort" na `/divky` by měl zobrazit:
- Holky s `girl_type = 'escort_only'` (permanentně escort) **+**
- Holky co mají DNES směnu s `location = 'Escort'` (temporary escort)

### /rozvrh — MINIMÁLNÍ ZMĚNA

| # | Soubor | Změna |
|---|--------|-------|
| 15 | `app/[locale]/rozvrh/page.tsx:167` | Hardcoded `{ slug: 'escort', label: 'Escort' }` → Pokud lokace "escort" je v DB, odebrát hardcoded a nechat přijít z DB automaticky. NEBO nechat jak je (duplicita se neprojeví pokud slug matchuje) |
| 16 | `lib/queries.ts:1031-1041` | `getGirlsForDay()` locationFilter 'escort' — přepsat z girl_type na lokaci |

### BOOKING SYSTÉM — BEZ ZMĚNY!

| # | Soubor | Důvod |
|---|--------|-------|
| — | `lib/booking-queries.ts` | Escort holka MÁ shiftStart/shiftEnd → `isWorking = true` → funguje automaticky |
| — | `lib/booking-actions.ts` | Same — slot engine funguje normálně |
| — | `lib/telegram-ai/*` | Same — bot vidí normální směnu |
| — | `components/booking/NewBookingForm.tsx` | Same — operátor vidí normální směnu |

**TOTO JE HLAVNÍ VÝHODA nového přístupu.** Celý booking systém funguje BEZ JAKÉKOLI ZMĚNY.

### ADMIN UI — MINIMÁLNÍ ZMĚNA

| # | Soubor | Změna |
|---|--------|-------|
| 17 | `components/admin/schedule/TodayPanel.tsx` | Zjednodušit: odebrat setEscortDay/removeEscortDay buttons. Escort se přiřazuje přes normální schedule, ne přes exception toggle. Místo toho: pokud lokace = Escort, zobrazit "Escort (online)" v status textu |
| 18 | `components/admin/schedule/WeeklyScheduleForm.tsx` | BEZ ZMĚNY — lokace Escort se objeví automaticky v selectu |
| 19 | `app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions.ts` | Odebrat `setEscortDay()` a `removeEscortDay()` akce — nahrazeno normálním schedule flow |

### CLEANUP — odebrat starý exception_type escort kód

| # | Soubor | Co |
|---|--------|-----|
| 20 | `lib/db.ts` | Pokud migrace na `schedule_exceptions` CHECK constraint proběhla → zvážit zda revertovat (nechat jen 'unavailable','custom_hours'). Pokud ne → nechat jak je. |
| 21 | Všechny `exception_type === 'escort'` reference | Odebrat po implementaci nového přístupu |

---

## 5. GirlCard BADGE — jak to bude fungovat

**Dnes:**
- Holka je na směně 10:00–16:00 v "Praha 2" → badge: "Dnes 10:00 — 16:00"
- Holka je na směně 14:00–22:00 v "Escort" → badge: "Dnes Escort" (fialový)

**Logika:**
```ts
// V queries kde se mapuje GirlCard:
const scheduleLocation = r.schedule_location ? String(r.schedule_location) : null;
const isEscortToday = scheduleLocation === 'Escort';
// NEBO přes l.is_escort flag

// V GirlCard.tsx (UŽ EXISTUJE, BEZ ZMĚNY):
{girl.isEscortToday && girl.status === 'working' && (
  <span className="girl-photo-time girl-photo-time-escort">
    <span className="girl-photo-dot" />
    {todayLabel} Escort
  </span>
)}
```

**Badge bude MÍSTO hodin, ne vedle.** Holka na escort směně zobrazí "Dnes Escort", ne "Dnes 14:00–22:00". To je v souladu s tím co uživatel chtěl.

Ale holka MÁ interně start/end časy → booking systém je vidí → operátor ví kdy holka pracuje → může bookovat.

---

## 6. IMPLEMENTAČNÍ POŘADÍ

1. **[DB]** Migrace: INSERT lokace "Escort" + ALTER `is_escort` flag
2. **[QUERIES]** `lib/queries.ts` — přepsat 9 míst z `exception_type === 'escort'` na lokaci
3. **[ADMIN]** TodayPanel — zjednodušit, odebrat escort toggle buttons
4. **[ADMIN]** Odebrat `setEscortDay()` / `removeEscortDay()` actions
5. **[PROFIL]** ProfilHero + ProfilStickyCta — escort badge text
6. **[/rozvrh]** Upravit locationFilter logiku pro escort
7. **[/divky]** Upravit filtr aby "Escort" tab zahrnoval i dočasně escort holky
8. **[CLEANUP]** Odebrat staré `exception_type === 'escort'` reference

---

## 7. SROVNÁNÍ PŘÍSTUPŮ

| | Starý (exception) | **Nový (lokace)** |
|--|---|---|
| Přidání holky na escort | Speciální toggle v admin | **Normální schedule** — vybere "Escort" jako lokaci |
| Čas směny | Žádný (null/null) | **Normální od–do** |
| Booking systém | Nefunguje (null shift = no slots) | **Funguje BEZ ZMĚNY** |
| TG bot | Nefunguje (isWorking=false) | **Funguje BEZ ZMĚNY** |
| Počet změn | ~46 míst | **~20 míst** |
| Složitost | Vysoká (syntetické rozsahy, edge cases) | **Nízká (jen přepsat detekci)** |
| UX pro admina | Speciální tlačítko | **Přirozený workflow** (vyber lokaci) |

---

## 8. RIZIKA

1. **Existující `exception_type = 'escort'` data v DB** — pokud někdo už použil starý toggle, musí se tyto záznamy vyčistit. Migrace: `DELETE FROM schedule_exceptions WHERE exception_type = 'escort'`.

2. **`girl_type` vs. lokace** — `girl_type = 'escort_only'` je permanentní atribut holky. Lokace "Escort" je denní přiřazení. Obojí koexistuje:
   - `girl_type = 'escort_only'` → holka dělá VŽDY escort (nechodí do apartmánu)
   - `girl_type = 'apartment'` + lokace "Escort" na pondělí → pondělí escort, ostatní dny v apartmánu
   - `girl_type = 'both'` + lokace "Escort" na pondělí → pondělí escort, ostatní dny v apartmánu

3. **Rozvrh/rozvrh location filter** — tab "Escort" na /rozvrh je hardcoded (řádek 167). Pokud přidáme lokaci do DB, bude duplicitní. Řešení: odebrat hardcoded a nechat přijít z DB.

---

## 9. DOPLNĚNÍ — Homepage řazení, "All locations" viditelnost

**Zdroj:** Team lead DOPLNĚNÍ zpráva:
> "HOMEPAGE — escort holky se MUSÍ zobrazovat na homepage. Řazení: první ranní směna (10:00-16:00), pak odpolední/večerní (16:30-22:30), pak escort jako POSLEDNÍ."
> "ALL LOCATIONS — ve výpisu /divky i /rozvrh tab 'All locations' musí escort holky být TAKY vidět."
> "ROZVRH na produkci UŽ MÁ tab 'Escort' — to funguje. Ale v 'All locations' escort holky NEJSOU."

### 9.1 HOMEPAGE — escort holky POSLEDNÍ v řazení

**Soubor:** `lib/queries.ts`, funkce `getGirlsWithToday()`, řádky 309-325

**Aktuální sort logika:**
```ts
const rank = (g: GirlCard) => {
  if (g.status === 'working') return 0;   // pracuje teď
  if (g.status === 'later') return 1;     // začíná později
  if (g.tomorrowFrom) return 2;           // pracuje zítra
  return 3;                                // off
};
// Pak: shift start time ASC, pak name ASC
```

**Problém:** Escort holka s `status = 'working'` dostane rank 0 = stejně jako apartmánová holka co pracuje. Uživatel chce escort **ZA** všemi apartmánovými holkami.

**Nové řazení:**
```ts
const rank = (g: GirlCard) => {
  if (g.status === 'working' && !g.isEscortToday) return 0;   // apartment pracuje
  if (g.status === 'later' && !g.isEscortToday) return 1;     // apartment začíná později
  if (g.status === 'working' && g.isEscortToday) return 2;    // escort pracuje
  if (g.status === 'later' && g.isEscortToday) return 3;      // escort začíná později
  if (g.tomorrowFrom) return 4;                                // pracuje zítra
  return 5;                                                     // off
};
// Pak: shift start time ASC → ranní (10:00) před odpolední (16:30)
// Pak: name ASC
```

**Efekt:** Morning apartment → Afternoon apartment → Morning escort → Afternoon escort → Tomorrow → Off

**Implementace:** Změna POUZE v sort comparátoru, žádná změna v SQL query ani v datech. Cca 5 řádků kódu.

### 9.2 "ALL LOCATIONS" na /rozvrh — escort holky MUSÍ být vidět

**Soubor:** `lib/queries.ts`, funkce `getGirlsForDay()`, řádky 957-970 + `app/[locale]/rozvrh/page.tsx`, řádek 152

**Aktuální stav:**
- Řádek 152 (rozvrh/page.tsx): `getGirlsForDay(requestedDay, locationParam !== 'all' ? locationParam : undefined)` — "All" předá `locationFilter = undefined`
- Řádek 978 (queries.ts): `if (locationFilter && locationFilter !== 'all')` — pokud undefined, filtr se přeskočí → holky PROJDOU
- **ALE** řádky 957-968: holka BEZ `girl_schedules` řádku (= nemá rawFrom/rawTo) → `return null`

**Kořen problému:** Ve starém exception přístupu escort holky NEMAJÍ `girl_schedules` row. Byly přidány přes `schedule_exceptions` s `exception_type = 'escort'`. Proto:
1. `rawFrom = null`, `rawTo = null` (žádný schedule)
2. Řádek 957: `if (!rawFrom || !rawTo)` → true
3. Řádek 959: check prev-day cross-midnight → false (žádný prev-day)
4. Řádek 968: `return null` ← **TADY SE ZTRATÍ**

**V novém přístupu (escort = lokace) se to VYŘEŠÍ AUTOMATICKY:**
- Escort holka MÁ `girl_schedules` row s `location_id` = Escort, `start_time`, `end_time`
- `rawFrom` a `rawTo` existují → neprojde přes `!rawFrom || !rawTo`
- Holka projde normálně → viditelná v "All locations"

**Žádná další změna nutná.** Stačí že holky budou mít normální schedule s lokací Escort (= jádro celého v2 přístupu).

### 9.3 "ALL LOCATIONS" na /divky — escort holky MUSÍ být vidět

**Soubor:** `lib/queries.ts`, funkce `getGirlsForListing()`, řádky 2284-2288

**Aktuální stav:**
```ts
if (f.type === 'escort_only') {
  whereClauses.push(`g.girl_type = 'escort_only'`);
} else if (f.type === 'apartment') {
  whereClauses.push(`(g.girl_type = 'apartment' OR g.girl_type IS NULL)`);
}
// Pokud f.type je undefined/'' (= "Všechny") → žádný WHERE filtr → všechny holky
```

**Když type filter je prázdný (= "Všechny"):** Žádný `girl_type` filtr → SQL vrátí VŠECHNY holky včetně escort.

**JS mapping (řádky 2366-2370, starý kód):**
```ts
if (r.exception_type === 'escort') {
  isEscortToday = true;
  rawFrom = null;    // ← ve starém přístupu null časy
  rawTo = null;
}
```
Řádek 2372: `if (isEscortToday) status = 'working'` — escort holka dostane status working → zobrazí se.

**V novém přístupu:**
- Escort holka má normální shift → `rawFrom`/`rawTo` existují → `isWithinShift()` nebo `isBeforeShift()` spočítá status normálně
- `isEscortToday` se nastaví přes lokaci: `isEscortToday = scheduleLoc === 'Escort'`
- **NOVÁ DETEKCE (řádky 2366-2370):**
  ```ts
  const scheduleLoc = r.schedule_location ? String(r.schedule_location) : null;
  const isEscortToday = scheduleLoc === 'Escort';
  // NEMAZAT rawFrom/rawTo! Holka MÁ časy.
  ```

**Tab "Escort" na /divky:**
Aktuálně (řádek 2284): `if (f.type === 'escort_only') whereClauses.push(g.girl_type = 'escort_only')` — filtruje POUZE permanentní escort holky.

**Nová logika:** Tab "Escort" by měl zobrazit:
1. `girl_type = 'escort_only'` (permanentní escort) — VŽDY
2. Holky co mají DNES lokaci "Escort" (temporary escort) — DNES

Implementace: nelze řešit čistě v SQL WHERE (protože "dnes lokace Escort" vyžaduje JOIN na `girl_schedules` + `locations` + date check). Ale tyto JOINy UŽ V QUERY JSOU (řádky 2301-2313). Stačí přidat SQL podmínku:
```sql
WHERE ... AND (g.girl_type = 'escort_only' OR l.name = 'escort')
```
Nebo v JS post-filter — ale SQL je čistší.

### 9.4 /rozvrh tab "Escort" — deduplikace

**Soubor:** `app/[locale]/rozvrh/page.tsx`, řádky 160-168

**Aktuální stav:**
```ts
const locations = [
  { slug: 'all', label: allLabel },
  ...openLocations.map((l) => ({ slug: l.name, label: l.displayName })),
  { slug: 'escort', label: escortLabel },  // ← hardcoded
];
```

**Po přidání lokace "Escort" do DB** bude `openLocations` obsahovat i Escort → duplicitní tab.

**Řešení:**
1. Filtrovat Escort z DB lokací: `openLocations.filter(l => l.name !== 'escort')` + nechat hardcoded na konci
2. NEBO odebrat hardcoded řádek a nechat Escort přijít z DB (ale pak bude uprostřed namísto na konci)
3. **Nejčistší:** Filtrovat z DB + přidat na konec ručně:
```ts
const apartmentLocations = openLocations.filter(l => l.name !== 'escort');
const locations = [
  { slug: 'all', label: allLabel },
  ...apartmentLocations.map((l) => ({ slug: l.name, label: l.displayName })),
  { slug: 'escort', label: escortLabel },  // vždy POSLEDNÍ tab
];
```

---

## 10. AKTUALIZOVANÝ STAV KÓDU (co už je na v2 a co ještě ne)

Po auditu kódu jsem zjistil, že **některé funkce UŽ byly částečně migrovány** na lokace:

| Funkce | Stav detekce | Stav exception cleanup |
|--------|-------------|----------------------|
| `getGirlsForService()` (ř. 112) | `scheduleLoc === 'Escort'` — **UŽ OK** | Nepoužívá exception_type escort |
| `getGirlsWithToday()` (ř. 238) | `scheduleLocRaw === 'Escort'` — **UŽ OK** | Nepoužívá exception_type escort |
| `getGirlsForDay()` (ř. 976) | `loc === 'Escort'` — **UŽ OK** | Nepoužívá exception_type escort |
| `getGirlScheduleForToday()` (ř. 1801) | `exception_type === 'escort'` — **STARÝ** | MUSÍ SE PŘEPSAT |
| `getGirlsForListing()` SQL (ř. 2280, 2290) | `se.exception_type = 'escort'` v CASE — **STARÝ** | MUSÍ SE PŘEPSAT |
| `getGirlsForListing()` JS (ř. 2366) | `r.exception_type === 'escort'` — **STARÝ** | MUSÍ SE PŘEPSAT |
| `getGirlsForHashtag()` (ř. 2487) | `r.exception_type === 'escort'` — **STARÝ** | MUSÍ SE PŘEPSAT |

**Zbývá přepsat 4 funkce (5 míst).** 3 funkce (3 místa) jsou UŽ na v2.

---

## 11. AKTUALIZOVANÝ IMPLEMENTAČNÍ POŘADÍ (s DOPLNĚNÍM)

1. **[DB]** Migrace: INSERT lokace "Escort" + ALTER `is_escort` flag + DELETE starých escort exceptions
2. **[QUERIES - getGirlScheduleForToday]** Přepsat ř. 1801 z `exception_type === 'escort'` na detekci přes lokaci. Holka MÁ shift times → vrátit je!
3. **[QUERIES - getGirlsForListing SQL]** Přepsat ř. 2280, 2290 — odebrat `WHEN se.exception_type = 'escort'` CASEs. Escort holky mají normální shift → SQL CASE funguje automaticky.
4. **[QUERIES - getGirlsForListing JS]** Přepsat ř. 2366 z `exception_type === 'escort'` na `scheduleLoc === 'Escort'`. NEMAZAT rawFrom/rawTo!
5. **[QUERIES - getGirlsForListing filtr]** Přepsat ř. 2284 — tab "Escort" musí zahrnout i holky s dnešní lokací Escort (SQL: `OR l.name = 'escort'`)
6. **[QUERIES - getGirlsForHashtag]** Přepsat ř. 2487 — same fix jako getGirlsForListing JS
7. **[QUERIES - getGirlsWithToday SORT]** Nové řazení (sekce 9.1): escort holky POSLEDNÍ v rámci "working" ranku
8. **[/rozvrh]** Deduplikace Escort tabu (sekce 9.4): filtrovat z DB + hardcoded na konci
9. **[ADMIN]** TodayPanel — zjednodušit, odebrat escort toggle buttons
10. **[ADMIN]** Odebrat `setEscortDay()` / `removeEscortDay()` actions
11. **[PROFIL]** ProfilHero + ProfilStickyCta — escort badge text
12. **[CLEANUP]** Odebrat staré `exception_type === 'escort'` reference
