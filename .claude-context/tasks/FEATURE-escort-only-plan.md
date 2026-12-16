# FEATURE: Escort-only dívky — kompletní plán

**Datum:** 2026-09-28
**Task:** #28
**Aktualizace:** 2026-09-28 — oprava #30 (2 kritické opravy z Evžen review)

---

## 1. ANALÝZA STÁVAJÍCÍHO STAVU

### Datový model — dívky

**Tabulka `girls`:**
- Sloupec `location TEXT` — textový popis primární lokace, např. `"Praha 2"`, `"Praha 3"`
- Žádný sloupec `girl_type`, `companion_type` ani `escort_only` — neexistuje
- `status` CHECK constraint: `active`, `pending`, `inactive`
- Dívka je vždy asociována s apartmánem přes `girl_schedules.location_id`

**Tabulka `girl_schedules`:**
- `girl_id`, `day_of_week` (0=Po..6=Ne), `start_time`, `end_time`, `is_active`, `location_id`
- `location_id` → FK na `locations.id` (apartmán Praha 2/3/5)
- `start_time` a `end_time` = textové sloupce (formát "HH:MM"), PŘÍMO uložené časy
- Escort-only dívka by NEMĚLA mít `location_id` → null
- **SHIFT_PRESETS jsou jen UI abstrakce** — morning/afternoon/fullday mapují na start_time+end_time
- Escort dívky nepoužívají shift presets, zadávají časy individuálně

**Tabulka `shift_requests`:**
- `girl_id`, `week_start`, `day_of_week`, `shift_type`, `start_time`, `end_time`, `location_id`, `status`, `seniority_rank`
- `shift_type` = 'morning'/'afternoon'/'fullday' — ale sloupce `start_time`/`end_time` existují
- Pro escort-only: `shift_type = 'custom'`, `location_id = NULL`

**Tabulka `locations`:**
- Fyzické apartmány: Praha 2 (Vinohrady), Praha 3 (Žižkov), Praha 5 (Smíchov)
- `is_active`, `is_primary`, `address`, `district`, `city`, `max_girls_per_shift`
- Escort-only nemá adresu — nepatří sem jako fyzická lokace

**Tabulka `girl_applications`:**
- Registrační formulář na `/join` — nemá pole pro typ (apartmán vs escort)

### KRITICKÁ MIGRACE — `lib/db.ts:133-143`

**PROBLÉM:** Existuje one-time migrace v `lib/db.ts` řádky 133-143:
```js
// One-time fix: assign primary location to schedules missing location_id
await client.execute(`
  UPDATE girl_schedules
  SET location_id = (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1)
  WHERE location_id IS NULL
    AND (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1) IS NOT NULL
`);
```

Tato migrace nastaví VŠECHNY `girl_schedules` s `location_id = NULL` na primární lokaci.
Po nasazení escort-only dívek (které ZÁMĚRNĚ mají `location_id = NULL`) by tato migrace
jejich NULL přepsala na primární apartmán.

**ŘEŠENÍ:** Přidat WHERE podmínku:
```js
await client.execute(`
  UPDATE girl_schedules
  SET location_id = (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1)
  WHERE location_id IS NULL
    AND (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1) IS NOT NULL
    AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type IN ('escort_only', 'both'))
`);
```

**POŘADÍ MIGRACÍ:** ALTER TABLE `girls ADD COLUMN girl_type` MUSÍ proběhnout PŘED touto opravou.
V `lib/db.ts`:
1. `migrations` array → přidat `ALTER TABLE girls ADD COLUMN girl_type TEXT DEFAULT 'apartment'`
2. Pak one-time migrace → přidat WHERE podmínku

### Klíčové stránky dotčené změnou

| Stránka | Dopad |
|---------|-------|
| `/divky` | Musí zobrazovat escort-only dívky s rozlišením |
| `/profil/[slug]` | Místo adresy apartmánu zobrazit "Pouze Escort" |
| `/rozvrh` | Escort-only v rozvrhu bez lokace apartmánu |
| `/pobocka/[slug]` | Escort dívky se NEzobrazují u apartmánů |
| `/join` | Přidat výběr typu: apartmán / escort-only |
| `/studio/dostupnost` | Escort-only: time picker místo shift presets, skrýt lokaci |
| `/studio/onboarding` | Krok 4: time picker místo shift presets pro escort |
| `/booking/calendar` | Escort bookings bez locationId |
| Admin: `/admin/divky/[id]/edit` | Přidat girl_type selector |

---

## 2. NÁVRH DB ZMĚN

### 2.1 Nový sloupec `girl_type` v tabulce `girls`

```sql
ALTER TABLE girls ADD COLUMN girl_type TEXT DEFAULT 'apartment'
  CHECK(girl_type IN ('apartment', 'escort_only', 'both'));
```

**Hodnoty:**
- `apartment` (default) — pracuje v apartmánu, stávající chování
- `escort_only` — jezdí jen k klientovi, žádný apartmán
- `both` — obojí (možná budoucnost, zatím neimplementovat v MVP)

**Proč NE boolean `is_escort_only`:**
- Enum je rozšiřitelnější (přidat `both` později)
- Čitelnější v SQL dotazech

### 2.2 Nový sloupec `girl_type` v `girl_applications`

```sql
ALTER TABLE girl_applications ADD COLUMN girl_type TEXT DEFAULT 'apartment';
```

### 2.3 Směny escort-only dívek — TIME PICKER, NE SHIFT PRESETS

> **KRITICKÁ OPRAVA #2:** Uživatel DOSLOVNĚ říká: "časy se nastavují individuálně, nemají směny."

Escort-only dívky NEPOUŽÍVAJÍ shift presets (ranní/odpolední/celý den). Místo toho:
- V UI se zobrazí **dva time inputy** (start_time + end_time) pro každý den
- `shift_type = 'custom'` v `shift_requests` (nová hodnota)
- `start_time` a `end_time` = přesné časy zadané dívkou (např. 12:00–20:00)
- `location_id = NULL` (nemá apartmán)
- Kapacitní limity (`locations.max_girls_per_shift`) se na ni NEVZTAHUJÍ

**Existující sloupce stačí:**
- `girl_schedules` má `start_time` TEXT a `end_time` TEXT — stačí
- `shift_requests` má `start_time` TEXT a `end_time` TEXT — stačí
- `shift_requests.shift_type` TEXT — přidat hodnotu `'custom'`

Žádná nová tabulka — jen rozšířit UI a akceptovat `shift_type = 'custom'`.

### 2.4 Bookings

`bookings_v2.location_id` je již nullable. Pro escort booking:
- `location_id = NULL`
- V UI zobrazit "Escort — adresa klienta" místo apartmánu

---

## 3. IMPLEMENTAČNÍ PLÁN

### Fáze 1: DB migrace + admin (MUST)

**Soubory k úpravě:**

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | ALTER TABLE migrace pro `girl_type` + oprava NULL location_id migrace |
| `app/[locale]/(admin)/admin/divky/[id]/edit/page.tsx` | Přidat select pro `girl_type` |
| `lib/admin-actions.ts` | Přidat `girl_type` do createGirl, createGirlFromApplication, updateGirl |

**Implementace:**

1. V `lib/db.ts` **migrations array** přidat (PRVNÍ, před one-time fix):
   ```js
   'ALTER TABLE girls ADD COLUMN girl_type TEXT DEFAULT \'apartment\'',
   'ALTER TABLE girl_applications ADD COLUMN girl_type TEXT DEFAULT \'apartment\'',
   ```

2. V `lib/db.ts` **opravit one-time fix** na řádku 133-143:
   ```js
   // One-time fix: assign primary location to schedules missing location_id
   // GUARD: skip escort-only girls who intentionally have NULL location_id
   try {
     await client.execute(`
       UPDATE girl_schedules
       SET location_id = (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1)
       WHERE location_id IS NULL
         AND (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1) IS NOT NULL
         AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type IN ('escort_only', 'both'))
     `);
   } catch {
     // OK
   }
   ```
   **POZOR:** Migrace `ALTER TABLE` se provádí v `migrations` array (řádky ~30-120), teprve pak se spouští one-time fixes (řádky ~126+). Takže `girl_type` sloupec bude existovat v době spuštění one-time fixu.

3. V admin edit stránce přidat `<select name="girl_type">` s 3 options (apartment/escort_only/both)

4. V `lib/admin-actions.ts`:
   - `updateGirl()` (řádek 24): přidat `girl_type` do formData čtení + updateGirlById volání
   - `createGirl()` (řádek 131): přidat `girl_type` do INSERT
   - Obě funkce: `const girlType = formData.get('girl_type') as string ?? 'apartment'`

5. V `lib/queries.ts`:
   - `GirlUpdateData` interface (řádek 1164): přidat `girl_type?: string`
   - `updateGirlById()` (řádek 1223): přidat `girl_type` do UPDATE SET

### Fáze 2: Veřejné stránky — profil + listing + rozvrh (MUST)

#### 2A. Profil — `/profil/[slug]`

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `lib/queries.ts` → `getGirlBySlug()` (řádek 320) | Přidat `g.girl_type AS girlType` do SELECT |
| `app/[locale]/profil/[slug]/page.tsx` (478 řádků) | Předat `girlType` do komponent, escort meta desc |
| `components/profil/ProfilHero.tsx` | Zobrazit "Pouze Escort" badge + místo adresy |
| `components/profil/ProfilDetails.tsx` | Skrýt sekci "Kde mě najdete" → nahradit "Escort — k vám" |
| `components/profil/ProfilStickyCta.tsx` | Upravit location zobrazení |

**Logika v ProfilHero:**
```tsx
// Místo scheduleLocation (= "Praha 2"):
if (girlType === 'escort_only') {
  // Zobrazit: "Pouze Escort" badge (zlatá/oranžová)
  // Místo adresy: "Jezdím k vám — Praha a okolí"
} else {
  // Stávající chování s apartmánem
}
```

**Nové texty (4 locale):**
```
cs: "Pouze Escort" / "Jezdím k vám — Praha a okolí"
en: "Escort Only" / "I come to you — Prague & surroundings"
de: "Nur Escort" / "Ich komme zu Ihnen — Prag & Umgebung"
uk: "Лише Ескорт" / "Я приїду до вас — Прага та околиці"
```

**Meta description:**
- Aktuální `PROFILE_FALLBACK_DESC` (řádek 52 v profil/page.tsx): `"${name}, ${age} let — ověřená společnice v Praze. Diskrétní apartmán, transparentní ceny."`
- Pro escort_only: `"${name}, ${age} let — escort společnice v Praze. Jezdí přímo k vám, diskrétní setkání v pohodlí vašeho hotelu."`

#### 2B. Listing — `/divky`

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `lib/queries.ts` → `getGirlsWithToday()` (řádek 171) | Přidat `g.girl_type AS girlType` do SELECT |
| `lib/queries.ts` → `getGirlsForListing()` | Přidat `g.girl_type AS girlType` do SELECT + WHERE filtr |
| `lib/queries.ts` → `getGirlsForService()` (řádek 64) | Přidat `g.girl_type AS girlType` do SELECT |
| `lib/queries.ts` → `GirlCard` interface (řádek 33) | Přidat `girlType: string` |
| `components/girl/GirlCard.tsx` (200 řádků) | Zobrazit "Escort" badge, podmíněná lokace |
| `components/divky/FiltersBar.tsx` (126 řádků) | Přidat type filter pills |
| `app/[locale]/divky/page.tsx` (252 řádků) | Předat `sp.type` do query |

**V GirlCard interface (queries.ts:33):**
```ts
export interface GirlCard {
  // ... existující
  girlType: string; // 'apartment' | 'escort_only' | 'both'
}
```

**V GirlCard komponentě (GirlCard.tsx:174):**
```tsx
// Řádek 174 — lokace zobrazení:
// Stávající: girl.location ? translateLocation(girl.location, locale) : (CITY[locale] ?? CITY.en)
// Nové:
girl.girlType === 'escort_only'
  ? (ESCORT_LABEL[locale] ?? 'Escort')
  : girl.location ? translateLocation(girl.location, locale) : (CITY[locale] ?? CITY.en)
```

**V FiltersBar.tsx — nový filtr "Typ":**
```
[Všechny] [V apartmánu] [Escort]
```
- URL params: `/divky?type=escort_only`, `/divky?type=apartment`
- Lokalizace: cs "V apartmánu"/"Escort", en "Apartment"/"Escort"

#### 2C. Rozvrh — `/rozvrh`

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `app/[locale]/rozvrh/page.tsx` (301 řádků) | Escort-only dívky zobrazit ve zvláštní skupině |
| `lib/queries.ts` → `getGirlsForDay()` (řádek 860) | Přidat `g.girl_type AS girlType` do SELECT |

**Logika:**
- Location filtr "Všechny pobočky" — zobrazí i escort-only dívky
- Location filtr "Praha 2" — escort-only dívky se NEZOBRAZÍ (nemají apartmán)
- **Nový filtr item: "Escort"** — zobrazí jen escort-only dívky
- V `ShiftGroupedGrid`: nová skupina pod apartmánovými = "🚖 Escort" s vlastním stylem
- V kartě: místo "Praha 2 · Ranní směna" → "Escort · 12:00–20:00" (vlastní časy, ne preset label)

#### 2D. Pobočka — `/pobocka/[slug]`

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `app/[locale]/pobocka/[slug]/page.tsx` | Filtrovat escort_only dívky z `districtGirls` |

**Logika:**
- Sekce "Společnice v tomto apartmánu" — zobrazit POUZE apartment + both dívky
- Escort-only se zde neobjeví
- WHERE podmínka: `AND g.girl_type != 'escort_only'`

### Fáze 3: Registrace — `/join` (MUST)

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `app/[locale]/join/page.tsx` (200+ řádků) | Přidat výběr typu na začátek formuláře |
| `app/[locale]/join/actions.ts` | Uložit `girl_type` do INSERT |

**UX flow:**
1. Na začátek formuláře přidat novou sekci: "Typ spolupráce"
   - Radio buttons: "Práce v apartmánu" (default) / "Pouze Escort"
2. Pokud "Pouze Escort":
   - Skrýt sekci "Dostupnost" (nevybírá lokaci, jen časy)
   - Upravit popisek: "Jako escort společnice jezdíte přímo ke klientovi. Pracujete ve svém čase, bez apartmánu."
3. `girl_type` se uloží do `girl_applications`

### Fáze 4: StudioFlow — dostupnost + onboarding (MUST)

> **KRITICKÁ OPRAVA #2:** Escort-only dívky NEMAJÍ směny (shift presets).
> Časy se nastavují individuálně pomocí time pickeru.

**Soubory:**

| Soubor | Změna |
|--------|-------|
| `app/[locale]/studio/dostupnost/page.tsx` (564 řádků) | Escort: time picker místo shift buttons, skrýt lokaci |
| `app/[locale]/studio/dostupnost/actions.ts` (373 řádků) | Escort: `shift_type='custom'`, `location_id=NULL`, skip kapacitu |
| `app/[locale]/studio/onboarding/page.tsx` → Step4 (řádek 402) | Escort: time picker místo shift buttons |
| `app/studio/dashboard/page.tsx` | Zobrazit "Escort" místo lokace |

#### 4A. Dostupnost — `studio/dostupnost/page.tsx`

**Stávající UI (řádky 380-400+):**
```
Pobočka: [Praha 2] [Praha 3] [Praha 5]   ← skrýt pro escort

Tento týden / Příští týden
┌──────┬──────┬──────┬──────┬──────┬──────┬──────┐
│  Po  │  Út  │  St  │  Čt  │  Pá  │  So  │  Ne  │
│ 28.9.│ 29.9.│ 30.9.│  1.10│  2.10│  3.10│  4.10│
│[Ranní]│      │      │      │      │      │      │  ← shift presets
│[Odpol]│      │      │      │      │      │      │
│[Celý]│      │      │      │      │      │      │
└──────┴──────┴──────┴──────┴──────┴──────┴──────┘
```

**Nové UI pro escort-only:**
```
(žádný výběr pobočky)

Tento týden / Příští týden
┌──────┬──────┬──────┬──────┬──────┬──────┬──────┐
│  Po  │  Út  │  St  │  Čt  │  Pá  │  So  │  Ne  │
│ 28.9.│ 29.9.│ 30.9.│  1.10│  2.10│  3.10│  4.10│
│ Od:  │      │      │      │      │      │      │
│[12:00]│      │      │      │      │      │      │  ← time input
│ Do:  │      │      │      │      │      │      │
│[20:00]│      │      │      │      │      │      │  ← time input
│[Přihlásit]│  │      │      │      │      │      │
└──────┴──────┴──────┴──────┴──────┴──────┴──────┘
```

**Implementace v dostupnost/page.tsx:**
1. Na začátku načíst `girl_type` z DB: `SELECT girl_type FROM girls WHERE id = ?`
2. Pokud `girl_type === 'escort_only'`:
   - **SKRÝT:** Location pills (řádky 386-399)
   - **SKRÝT:** Capacity banners a capacity check
   - **NAHRADIT:** Shift preset buttons (Ranní/Odpolední/Celý den) za dva `<input type="time">`:
     ```html
     <form action={submitEscortShift}>
       <input type="hidden" name="shift_type" value="custom" />
       <input type="hidden" name="day_of_week" value={i} />
       <input type="hidden" name="week_start" value={week.monday} />
       <label>Od: <input type="time" name="start_time" value="12:00" min="08:00" max="23:00" step="1800" /></label>
       <label>Do: <input type="time" name="end_time" value="20:00" min="10:00" max="31:00" step="1800" /></label>
       <button type="submit">Přihlásit</button>
     </form>
     ```
   - **ZACHOVAT:** Seniority systém (escort dívky mají vlastní seniority rank)
   - **ZACHOVAT:** Den grid (7 dní, 2 týdny)
   - **INFO BOX:** "Jako escort nastavuješ vlastní časy. Pobočku nevybíráš."

3. Pokud `girl_type === 'apartment'` nebo `'both'`:
   - **BEZE ZMĚN** — stávající shift presets + location pills + capacity

**Poznámka k time inputu:**
- `<input type="time">` je nativní HTML element — funguje BEZ JavaScriptu
- Na mobilu otevře systémový time picker
- `step="1800"` = 30min kroky (volitelné, browser to nemusí vynutit)
- Validace: `start_time < end_time`, obojí v rozsahu 08:00–31:00

#### 4B. Dostupnost actions — `studio/dostupnost/actions.ts`

**Stávající `submitShiftRequest()` (řádek 194):**
```ts
const shiftType = formData.get('shift_type') as string;
// ...
if (!shiftType || !SHIFT_TIMES[shiftType]) return; // ← BLOKUJE 'custom'!
// ...
const times = SHIFT_TIMES[shiftType]; // ← crash pro 'custom'
```

**Změny:**
1. Přidat `'custom'` do validace:
   ```ts
   if (!shiftType || (!SHIFT_TIMES[shiftType] && shiftType !== 'custom')) return;
   ```

2. Pro `shiftType === 'custom'` číst časy z formData:
   ```ts
   let startTime: string;
   let endTime: string;
   if (shiftType === 'custom') {
     startTime = formData.get('start_time') as string;
     endTime = formData.get('end_time') as string;
     if (!startTime || !endTime) return;
     // Validace: start < end, oba v rozumném rozsahu
   } else {
     const times = SHIFT_TIMES[shiftType];
     startTime = times.start;
     endTime = times.end;
   }
   ```

3. Pro escort-only dívky **přeskočit capacity check**:
   ```ts
   // Zjistit girl_type
   const girlRes = await db.execute({ sql: 'SELECT girl_type FROM girls WHERE id = ?', args: [girlId] });
   const girlType = String(girlRes.rows[0]?.girl_type ?? 'apartment');

   // Capacity check jen pro apartment dívky
   if (girlType !== 'escort_only') {
     const capacity = await getShiftCapacity(weekStart, locationId);
     if (!hasCapacity(capacity, dayOfWeek, shiftType)) return;
   }
   ```

4. INSERT s custom časy:
   ```ts
   await db.execute({
     sql: `INSERT OR REPLACE INTO shift_requests (girl_id, week_start, day_of_week, shift_type, start_time, end_time, location_id, status, seniority_rank)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
     args: [girlId, weekStart, dayOfWeek, shiftType, startTime, endTime, locationId, rank || null],
   });
   ```

#### 4C. Onboarding Step 4 — `studio/onboarding/page.tsx` řádek 402

**Stávající UI (řádky 500-509):**
```tsx
<div className="ob-shift-btns">
  {SHIFT_PRESETS.map(preset => (
    <form key={preset.type} action={submitShiftRequest}>
      <input type="hidden" name="shift_type" value={preset.type} />
      <input type="hidden" name="location_id" value={defaultLocationId ?? ''} />
      <button type="submit">{preset.label}</button>
    </form>
  ))}
</div>
```

**Změny:**
1. Na začátku Step4 načíst `girl_type`:
   ```ts
   const girlTypeRes = await db.execute({ sql: 'SELECT girl_type FROM girls WHERE id = ?', args: [girlId] });
   const girlType = String(girlTypeRes.rows[0]?.girl_type ?? 'apartment');
   ```

2. Podmíněný render:
   ```tsx
   {girlType === 'escort_only' ? (
     // Time picker form
     <form action={submitShiftRequest}>
       <input type="hidden" name="shift_type" value="custom" />
       <input type="hidden" name="day_of_week" value={i} />
       <input type="hidden" name="week_start" value={week.monday} />
       <input type="time" name="start_time" defaultValue="12:00" />
       <input type="time" name="end_time" defaultValue="20:00" />
       <button type="submit">Přihlásit</button>
     </form>
   ) : (
     // Stávající shift preset buttons
     <div className="ob-shift-btns">
       {SHIFT_PRESETS.map(preset => (...))}
     </div>
   )}
   ```

3. Skrýt `defaultLocationId` hidden input pro escort-only (location_id = NULL)

### Fáze 5: Booking panel (SHOULD)

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `lib/booking-queries.ts` (464 řádků) | Přidat `girl_type` do CalendarGirl |
| `app/booking/calendar/page.tsx` | Escort bookings bez lokace |
| `components/booking/NewBookingForm.tsx` | Podmíněně skrýt lokaci |
| `app/booking/dashboard/page.tsx` | Timeline: escort-only řádky bez lokace badge |

**V CalendarGirl interface (booking-queries.ts):**
```ts
export type CalendarGirl = {
  // ... existující
  girlType: string; // 'apartment' | 'escort_only' | 'both'
};
```

**V `getCalendarGirls()` (booking-queries.ts:55):**
- Přidat `g.girl_type` do SELECT
- Escort-only: `locationName = 'Escort'`, `locationAddress = null`

**V NewBookingForm:**
```tsx
// Řádek ~459 — Lokace pole:
girl.girlType === 'escort_only'
  ? 'Escort — k klientovi'
  : selectedGirl?.locationName ?? 'Neurcena'
```

**V timeline (booking/dashboard):**
- Escort-only řádky mají badge "ESC" místo "P2"/"P3"

**Otázka klientovy adresy:**
- MVP: operátorka zapisuje adresu do `notes` pole (stávající)
- V2: nové pole `escort_address` v bookings_v2

### Fáze 6: Telegram bot (SHOULD)

**Soubory:**
| Soubor | Změna |
|--------|-------|
| `lib/telegram-ai/tool-handlers.ts` | `getAvailableGirls()` — escort badge v caption |
| `lib/telegram-ai/booking-flow.ts` | Zobrazit "Escort" místo lokace |
| `lib/telegram-ai/system-prompt.ts` | Instrukce pro escort booking |
| `lib/telegram-ai/tools.ts` | Přidat girlType info do tool descriptions |

**V `getAvailableGirls()` (tool-handlers.ts:86):**
```tsx
const caption = `<b>${g.name}</b>, ${g.age} let` +
  (g.rating ? `\n⭐ ${g.rating}/5` : '') +
  `\n🟢 ${g.shiftStart} – ${g.shiftEnd}` +
  (g.girlType === 'escort_only'
    ? '\n🚖 Escort — jezdí k vám'
    : g.location ? `\n📍 ${g.location}${g.locationAddress ? ' — ' + g.locationAddress : ''}` : '');
```

**V `system-prompt.ts` — přidat pravidlo:**
```
- Escort divky: NERIKEJ adresu apartmanu (nemaji). Rekni klientovi ze divka prijede k nemu.
  Zeptej se na adresu: "Kam mam [jmeno] poslat? (hotel/byt, adresa)"
```

### Fáze 7: Landing pages — SEO (NICE)

**Nové stránky:**
| URL | Obsah |
|-----|-------|
| `/hashtag/escort-praha` | Listing escort-only dívek (využít stávající hashtag systém) |

**Implementace:**
1. Přidat hashtag `escort-praha` do `lib/hashtags.ts`
2. Auto-assign tento hashtag pro `girl_type = 'escort_only'`
3. URL: `/hashtag/escort-praha` → SEO-friendly listing escort dívek
4. Žádná nová stránka — jen data

**Alternativa: Dedikovaná landing page `/escort`**
- Pokud uživatel chce vlastní landing page (ne jen hashtag)
- Vytvořit novou route `/escort/page.tsx` s custom copy
- Toto rozhodne uživatel — zatím stačí hashtag

---

## 4. SOUBORY K ÚPRAVĚ — SOUHRN

### DB + Backend (Fáze 1)
| Soubor | Typ změny |
|--------|-----------|
| `lib/db.ts` | 2x ALTER TABLE migrace + oprava NULL location_id guardu |
| `lib/admin-actions.ts` | girl_type v createGirl, createGirlFromApplication, updateGirl |
| `lib/queries.ts` | girl_type v GirlUpdateData + updateGirlById |
| `app/[locale]/(admin)/admin/divky/[id]/edit/page.tsx` | girl_type select |

### Queries (Fáze 2)
| Soubor | Typ změny |
|--------|-----------|
| `lib/queries.ts` | Přidat `g.girl_type` do 6+ SELECT dotazů (getGirlBySlug, getGirlsWithToday, getGirlsForListing, getGirlsForService, getGirlsForDay, getGirlScheduleForToday) |

### Veřejný web (Fáze 2)
| Soubor | Typ změny |
|--------|-----------|
| `components/girl/GirlCard.tsx` | Escort badge, podmíněná lokace |
| `components/divky/FiltersBar.tsx` | Type filter pills |
| `app/[locale]/profil/[slug]/page.tsx` | Předat girlType, escort meta desc |
| `components/profil/ProfilHero.tsx` | "Pouze Escort" badge + text |
| `components/profil/ProfilDetails.tsx` | Skrýt/upravit sekci "Kde mě najdete" |
| `components/profil/ProfilStickyCta.tsx` | Podmíněná lokace |
| `app/[locale]/rozvrh/page.tsx` | Escort skupina + filtr |
| `app/[locale]/divky/page.tsx` | Předat `sp.type` do query |
| `app/[locale]/pobocka/[slug]/page.tsx` | Filtrovat escort_only z districtGirls |

### Registrace (Fáze 3)
| Soubor | Typ změny |
|--------|-----------|
| `app/[locale]/join/page.tsx` | Radio "Práce v apartmánu" / "Pouze Escort" |
| `app/[locale]/join/actions.ts` | Uložit girl_type |

### StudioFlow (Fáze 4) — OPRAVENO
| Soubor | Typ změny |
|--------|-----------|
| `app/[locale]/studio/dostupnost/page.tsx` | **Time picker** místo shift presets pro escort, skrýt lokaci |
| `app/[locale]/studio/dostupnost/actions.ts` | `shift_type='custom'`, custom start/end, skip kapacitu |
| `app/[locale]/studio/onboarding/page.tsx` | Step 4: time picker místo shift presets pro escort |
| `app/studio/dashboard/page.tsx` | "Escort" místo lokace |

### Booking (Fáze 5)
| Soubor | Typ změny |
|--------|-----------|
| `lib/booking-queries.ts` | girl_type v CalendarGirl |
| `app/booking/calendar/page.tsx` | Escort bookings bez lokace |
| `app/booking/dashboard/page.tsx` | Escort badge v timeline |
| `components/booking/NewBookingForm.tsx` | Podmíněná lokace |

### Telegram (Fáze 6)
| Soubor | Typ změny |
|--------|-----------|
| `lib/telegram-ai/tool-handlers.ts` | Escort badge v caption |
| `lib/telegram-ai/booking-flow.ts` | "Escort" místo lokace v potvrzení |
| `lib/telegram-ai/system-prompt.ts` | Instrukce: neptej se na apartmán, ptej se na adresu klienta |
| `lib/telegram-ai/tools.ts` | girlType v tool descriptions |

---

## 5. TECHNICKÁ OMEZENÍ

- **SQLite CHECK constraint:** Nelze ALTER TABLE pro přidání CHECK na existující sloupec → validace v application layer
- **Zpětná kompatibilita:** Všechny existující dívky dostanou `girl_type = 'apartment'` (default) → nulový impact
- **girl_schedules.location_id:** Již nullable → escort-only dívky jednoduše nemají location_id
- **KRITICKÁ: One-time migrace v db.ts:133-143** musí mít guard `AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type IN ('escort_only', 'both'))` — jinak přepíše escort NULL na primární lokaci
- **KRITICKÁ: ALTER TABLE girl_type MUSÍ proběhnout PŘED one-time fix** — jinak guard selže (sloupec neexistuje)
- **Kapacitní limity:** `locations.max_girls_per_shift` se vztahují jen na apartment dívky → escort-only: `getShiftCapacity()` se nevolá
- **Seniorita:** Escort-only dívky mají vlastní seniority v rámci systému, ale neblokují kapacitu apartmánů
- **Time picker HTML native:** `<input type="time">` funguje bez JS na všech prohlížečích + mobilu → Server Component friendly
- **Šifrování P2:** Žádný nový PII sloupec → žádné šifrování potřeba

---

## 6. PRIORITA FÁZÍ

1. **Fáze 1** (MUST) — DB migrace + admin + oprava NULL location_id guardu. Bez toho nic dalšího nefunguje.
2. **Fáze 2** (MUST) — Veřejné stránky. Profil + listing + rozvrh musí escort-only správně zobrazovat.
3. **Fáze 3** (MUST) — Registrace. Nové escort dívky se musí umět přihlásit.
4. **Fáze 4** (MUST) — StudioFlow: **time picker** (NE shift presets) + skrýt lokaci.
5. **Fáze 5** (SHOULD) — Booking panel. Operátorky potřebují vidět escort dívky v kalendáři.
6. **Fáze 6** (SHOULD) — Telegram bot. Escort bookings přes bota.
7. **Fáze 7** (NICE) — Landing pages. SEO pro escort keyword.

---

## 7. MOCK UI

### Profil — escort-only dívka

```
┌──────────────────────────────────────┐
│  [foto]  Sara, 29                     │
│          ★★★★★ (7 recenzí)            │
│                                       │
│  🚖 POUZE ESCORT                     │
│  Jezdím k vám — Praha a okolí        │
│                                       │
│  Dnes: 12:00 – 20:00                 │  ← vlastní časy, ne "Ranní"
│  [WhatsApp] [Telegram] [Zavolat]     │
└──────────────────────────────────────┘
```

### GirlCard — escort badge

```
┌──────────────┐
│   [foto]     │
│   ★ 4.9     │
│              │
│  Sara, 29    │
│  🚖 Escort  │  ← místo "Praha 2"
│  12:00–20:00 │  ← vlastní časy
└──────────────┘
```

### Rozvrh — escort skupina

```
Ranní směna (3)
  [Emily]  [Caty]  [Kim]  — Praha 2

Odpolední směna (2)
  [Nika]  [Rebeca]  — Praha 3

🚖 Escort (1)
  [Sara]  — 12:00–20:00     ← vlastní časy, ne "Ranní směna"
```

### StudioFlow dostupnost — escort-only (OPRAVENO)

```
(žádný výběr pobočky)

Příští týden: 5.–11. října
┌──────┬──────┬──────┬──────┬──────┬──────┬──────┐
│  Po  │  Út  │  St  │  Čt  │  Pá  │  So  │  Ne  │
│ 5.10.│ 6.10.│ 7.10.│ 8.10.│ 9.10.│10.10.│11.10.│
│      │      │      │      │      │      │      │
│Od:   │      │      │ Od:  │      │      │      │
│[12:00]│     │      │[14:00]│     │      │      │  ← time input
│Do:   │      │      │ Do:  │      │      │      │
│[20:00]│     │      │[22:00]│     │      │      │  ← time input
│[OK]  │      │      │[OK]  │      │      │      │
└──────┴──────┴──────┴──────┴──────┴──────┴──────┘

☑️ Pondělí: 12:00–20:00 (čeká na schválení)
☑️ Čtvrtek: 14:00–22:00 (čeká na schválení)
```

**Porovnání s apartment dívkou (stávající):**
```
Pobočka: [Praha 2] [Praha 3]

┌──────┬──────┬──────┬──────┬──────┬──────┬──────┐
│  Po  │  Út  │  St  │  Čt  │  Pá  │  So  │  Ne  │
│[Ranní]│     │      │[Odpol]│      │      │      │  ← preset buttons
│[Odpol]│     │      │[Celý]│      │      │      │
│[Celý]│      │      │      │      │      │      │
└──────┴──────┴──────┴──────┴──────┴──────┴──────┘
```

---

## 8. FILTRY NA `/divky` — detailní analýza

### Stávající stav
`FiltersBar` (components/divky/FiltersBar.tsx) má:
- **Search** — text input (jméno)
- **Status toggle** — "Všechny" / "Online nyní" (radio buttons)
- **Sort** — A-Z / Nejnovější / Online první (select)
- **Service chips** — filtr podle služeb (submit buttons)
- Žádný filtr podle lokace/typu

### Potřebné změny

**Nový filtr "Typ"** — přidat do FiltersBar:
```
[Všechny] [V apartmánu] [Escort]
```

**Implementace:**
| Soubor | Změna |
|--------|-------|
| `components/divky/FiltersBar.tsx` | Přidat radio/pills pro `type` filtr |
| `app/[locale]/divky/page.tsx` | Předat `sp.type` do `getGirlsForListing()` |
| `lib/queries.ts` → `getGirlsForListing()` | WHERE clause: `AND (? IS NULL OR g.girl_type = ?)` |

**URL params:**
- `/divky` — všechny
- `/divky?type=apartment` — jen apartmánové
- `/divky?type=escort_only` — jen escort
- Kompatibilní se stávajícími params: `/divky?type=escort_only&status=available&service=massage`

**Lokalizace:**
```
cs: "Všechny" / "V apartmánu" / "Escort"
en: "All" / "Apartment" / "Escort"
de: "Alle" / "Apartment" / "Escort"
uk: "Усі" / "Апартамент" / "Ескорт"
```

### Rozvrh `/rozvrh` — location filtr

Stávající `LocationFilter` (components/rozvrh/LocationFilter.tsx):
- "Všechny pobočky" / "Praha 2" / "Praha 3" / "Praha 5"
- Filtruje přes `getGirlsForDay(date, locationFilter)`

**Přidat nový item "Escort":**
```tsx
const locations = [
  { slug: 'all', label: 'Všechny pobočky' },
  ...openLocations.map(l => ({ slug: l.name, label: l.displayName })),
  { slug: 'escort', label: 'Escort' }, // ← NOVÉ
];
```

**Logika v `getGirlsForDay()`:**
- `location=escort` → WHERE `g.girl_type = 'escort_only'`
- `location=praha-2` → stávající filtr + WHERE `g.girl_type != 'escort_only'`
- `location=all` → zobrazí vše včetně escort

---

## 9. BOOKING FLOW — detailní analýza

### Stávající flow (operátorský panel)

1. Operátorka otevře `/booking/calendar/new?date=X&girl=Y`
2. `NewBookingForm` (`components/booking/NewBookingForm.tsx`):
   - Zobrazí vybranou dívku s lokací: `"Smena 10:00-16:00 / Praha 2"` (řádek 385)
   - Pole "Lokace (z rozvrhu)": readonly, `selectedGirl?.locationName ?? 'Neurcena'` (řádek 459)
   - Summary: Lokace = `selectedGirl?.locationName` (řádek 504)
3. `createBooking()` v booking-actions.ts:
   - `location_id` se bere z `girl_schedules.location_id` pro daný den
   - Pro escort-only → `location_id = NULL` (už nullable v DB)

**Změny pro escort-only:**

| Soubor | Změna |
|--------|-------|
| `components/booking/NewBookingForm.tsx` | Podmíněná logika pro escort |
| `lib/booking-actions.ts` | `location_id = NULL` pro escort |

**V NewBookingForm:**
```tsx
// Řádek 385 — girl shift info:
girl.isWorking
  ? `Smena ${g.shiftStart} - ${g.shiftEnd}${g.girlType === 'escort_only' ? ' / Escort' : g.locationName ? ` / ${g.locationName}` : ''}`

// Řádek 459 — Lokace pole:
girl.girlType === 'escort_only'
  ? 'Escort — k klientovi'
  : selectedGirl?.locationName ?? 'Neurcena'

// Řádek 504 — Summary:
girl.girlType === 'escort_only'
  ? 'Escort'
  : selectedGirl?.locationName ?? 'Neurcena'
```

**Klientova adresa:**
- MVP: Varianta A (notes) — operátorka zapíše adresu do notes pole
- V2: Varianta B — nové pole `escort_address` v bookings_v2

### Telegram bot booking flow

**Stávající flow:**
1. Klient píše botovi → Claude AI identifikuje dívku + den
2. `startBookingFlow()` → booking_draft → time sloty → duration → confirm → createBooking()
3. Confirmation message: `"Sara, 28.9., 14:00–15:00 (60 min), Praha 2 — Vinohrady — 3000 Kč"`

**Změny pro escort-only:**
- Confirmation message: `"Sara, 28.9., 14:00–15:00 (60 min), Escort — k vám — 3000 Kč"`
- System prompt: "Escort divky: NERIKEJ adresu apartmanu. Zeptej se: Kam mam [jmeno] poslat?"
- `location_id = NULL` (girl_schedules nemá location_id → booking taky ne)

---

## 10. STUDIOFLOW ONBOARDING — detailní analýza

### Stávající onboarding wizard (app/[locale]/studio/onboarding/page.tsx)

5 kroků:
1. **Heslo** — změna prvního hesla
2. **Profil** — bio, jazyky, hashtagy
3. **Služby** — výběr služeb (základní + extra)
4. **Směny** — výběr dnů + čas + LOKACE
5. **Souhrn** — review a dokončení

**Krok 4 (Směny) — OPRAVENO pro escort-only:**
- Apartment dívky: stávající SHIFT_PRESETS (ranní/odpolední/celý den) + location dropdown
- **Escort-only dívky: DVA TIME INPUTY (start + end) pro každý den, žádná lokace**

**Implementace:**
1. Na začátku Step4 načíst `girl_type` z DB
2. Podmíněný render:
   - `escort_only` → time picker + info text "Jako escort nepotřebuješ vybírat lokaci. Zadej časy, kdy jsi k dispozici."
   - `apartment` → stávající shift presets + location dropdown
3. Submit: `shift_type = 'custom'`, `location_id = NULL`, `start_time`/`end_time` z formData

---

## 11. LANDING PAGES — SEO detailní analýza

### Varianta A: Hashtag systém (DOPORUČENÁ pro MVP)

Stávající infrastruktura `/hashtag/[slug]` funguje takto:
- `lib/hashtags.ts` — definuje hashtagy s kategoriemi + filtry
- `app/[locale]/hashtag/[slug]/page.tsx` — listing dívek filtrovaných podle hashtagu
- Hashtagy se přiřazují dívkám v admin panelu

**Implementace:**
1. Přidat hashtag `escort-praha` do `lib/hashtags.ts`
2. Auto-assign tento hashtag pro `girl_type = 'escort_only'`
3. URL: `/hashtag/escort-praha` → SEO-friendly listing escort dívek

### Varianta B: Dedikovaná route `/escort` (BUDOUCNOST)

Vlastní stránka s custom copy, FAQ, pricing sekce specificky pro escort.
Toto rozhodne uživatel — zatím stačí hashtag.

### SEO dopad

Meta pro escort profily — `PROFILE_FALLBACK_DESC` v profil/page.tsx:
```ts
// Pro escort_only:
cs: (n, a) => `${n}, ${a} let — escort společnice v Praze. Přijede k vám do hotelu nebo bytu. Diskrétní setkání, transparentní ceny.`,
en: (n, a) => `${n}, ${a} — escort companion in Prague. Comes to your hotel or apartment. Discreet meetings, transparent pricing.`,
```

---

## 12. OTÁZKY PRO UŽIVATELE

Před implementací je potřeba ujasnit tyto body:

### Ceník
1. **Mají escort dívky STEJNÉ ceny jako apartmánové?** Nebo mají příplatek za cestovné?

### Oblast působnosti
2. **Jaký je dojezdový radius?** "Praha a okolí" nebo jen "Praha"?
3. **Jezdí escort dívky i mimo Prahu?**

### Kombinace
4. **Může dívka být OBOJÍ?** (apartment + escort)
   - Enum `both` je připraven, ale UI pro přepínání není v plánu

### Booking flow
5. **Jak se řeší adresa klienta?** (kam escort jede)
   - A) Operátorka se zeptá telefonicky, zapíše do notes → NEJJEDNODUŠŠÍ
   - B) Klient zadá adresu v booking formuláři → nové pole
   - C) Bot se zeptá v Telegram flow → prompt change

### Registrace
6. **Jsou požadavky na escort dívky jiné?** (věk, vzhled, zkušenosti)

### Branding / UX
7. **Jak se escort sekce jmenuje na webu?**
   - "Escort" / "Outcall" / "Výjezdní služba" / "K vám"
8. **Chce uživatel vizuálně odlišit escort karty?** (jiná barva, ikona, rámec)

---

## 13. POZNÁMKY

- `girls.location` (textový sloupec) zůstává — pro escort-only nastavit na `'Escort'`
- Stávající profily se nemusí měnit — `girl_type` default = `'apartment'`
- Pro MVP stačí `apartment` a `escort_only`. Typ `both` připravit v enum, ale neimplementovat UI
- Ceny/programy (pricing_plans) jsou sdílené — escort i apartmán stejné ceny (pokud uživatel neřekne jinak)
- Hashtag `escort-praha` je nejjednodušší cesta k landing page bez nové route
- `/escort` dedikovaná route je možnost pro budoucnost — závisí na SEO strategii
- Celkový odhad: ~30-35 souborů, ~8-10h implementace (bez landing page a bot úprav)
- Zpětně kompatibilní — default `apartment`, žádná breaking change, zero-downtime deploy

---

## 14. ZMĚNOVÝ LOG

### 2026-09-28 — Oprava #30 (Evžen review)

**Oprava 1 — KRITICKÁ: Guard migrace NULL location_id**
- Soubor: `lib/db.ts` řádky 133-143
- Problém: One-time fix nastavuje VŠECHNY `girl_schedules.location_id = NULL` na primární lokaci
- Dopad: Escort-only dívky mají ZÁMĚRNĚ `location_id = NULL` — migrace by to přepsala
- Řešení: Přidat `AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type IN ('escort_only', 'both'))`
- Prerekvizita: ALTER TABLE `girl_type` musí proběhnout PŘED one-time fix (pořadí v db.ts je OK — migrations array se spouští před one-time fixes)

**Oprava 2 — VYSOKÁ: Time picker místo shift presets pro escort**
- Soubory: `studio/dostupnost/page.tsx`, `studio/dostupnost/actions.ts`, `studio/onboarding/page.tsx`
- Problém: Původní plán Fáze 4 používal shift presets (ranní/odpolední/celý den) i pro escort
- Uživatel říká: "časy se nastavují individuálně, nemají směny"
- Řešení: Pro `girl_type === 'escort_only'` zobrazit `<input type="time">` pro start/end místo preset buttons
- `shift_type = 'custom'` v shift_requests
- Skip capacity check (escort neblokuje apartmánová místa)
- Skrýt location pills (escort nemá pobočku)
- `<input type="time">` = nativní HTML, funguje bez JS → Server Component kompatibilní
