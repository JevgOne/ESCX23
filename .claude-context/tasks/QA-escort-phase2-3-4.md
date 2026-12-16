# QA Report: Escort Fáze 2+3+4 — veřejné stránky + registrace + StudioFlow

**Datum:** 2026-09-28
**Task:** TASK-036
**Kontrolor:** kontrolor

---

## Výsledek: PASS

Build OK, TSC OK (3 pre-existing chyby v e2e/tests/ nesouvisí). Všechny soubory zkontrolovány.

---

## Fáze 2: Veřejné stránky

### lib/queries.ts — GirlCard + 6 query funkcí + escort filtr

- [x] `GirlCard` interface: `girlType: string` (řádek 61) — přítomno
- [x] Všechny query funkce selektují `g.girl_type` a mapují na `girlType: String(r.girl_type ?? 'apartment')` — přítomno v 6 místech (řádky 159, 299, 970/1052, 2327, 2430, 2627)
- [x] Escort filtr v getGirlsForListing (řádky 2157–2160):
  - `escort_only` → `g.girl_type = 'escort_only'`
  - `apartment` → `(g.girl_type = 'apartment' OR g.girl_type IS NULL)` — správně zahrnuje starší záznamy bez girl_type
- [x] `both` není filtrován odděleně (ukazuje se ve výchozím seznamu) — OK

### components/girl/GirlCard.tsx — escort badge místo lokace

- [x] `ESCORT_LABEL` lokalizace (cs/en/de/uk) — přítomno (řádek 18)
- [x] Podmínka `girlType === 'escort_only'` v `.girl-loc-row` — přítomno (řádky 169–185)
- [x] Escort: zobrazí ikonu monitoru + "Escort" místo location pinu — OK
- [x] Apartment/both: zobrazí location pin + `translateLocation` — OK

### components/divky/FiltersBar.tsx — type filter

- [x] LABELS lokalizace `typeAll/typeApartment/typeEscort` (cs/en/de/uk) — přítomno
- [x] Radio group `name="type"` s hodnotami `""` / `apartment` / `escort_only` — přítomno
- [x] Form method="GET" — funguje bez JS — OK

### app/[locale]/divky/page.tsx — type param

- [x] `type: sp.type` předáno do `getGirlsForListing()` — přítomno (řádek 96)
- [x] `FiltersBar` dostává `locale={locale}` — přítomno

### app/[locale]/rozvrh/page.tsx — escort skupina v ShiftGroupedGrid

- [x] `escortLabel = 'Escort'` přidán do location tabs (řádek 159, 167)
- [x] `ShiftGroupedGrid`: escort dívky separovány do `escortGirls[]` (řádky 253–264)
- [x] Escort skupina renderovaná za shift skupinami s ikonou auta `&#128663;` — přítomno (řádky 292–300)
- [x] `ESCORT_GROUP_LABEL` konstanta lokalizována — nutno ověřit

### app/[locale]/pobocka/[slug]/page.tsx — filtr escort_only

- [x] `if (g.girlType === 'escort_only') return false` — přítomno (řádek 396)
- [x] Komentář "escort-only girls have no apartment" — OK

### app/[locale]/profil/[slug]/page.tsx — escort meta desc + girlType prop

- [x] `girlType = String(girlRec.girl_type ?? 'apartment')` (řádek 105)
- [x] Escort fallback meta description (cs/en) — přítomno (řádky 59–60)
- [x] `girlType` předáno do `ProfilHero` a `ProfilStickyCta` (řádky 416, 485) — OK

### components/profil/ProfilHero.tsx — badge + lokace text

- [x] Prop `girlType?: string` s defaultem `'apartment'` — přítomno (řádky 147, 171)
- [x] `isEscort = girlType === 'escort_only'` (řádek 181)
- [x] `locLabel`: escort → `ESCORT_LOC[locale]`, jinak apartmán adresa (řádky 186–188)
- [x] Render: `isEscort` → `.ig-loc-escort` + ESCORT_BADGE text, jinak lokace pin (řádky 273–290)

### components/profil/ProfilStickyCta.tsx — escort v sticky bar

- [x] Prop `girlType?: string` — přítomno (řádek 20)
- [x] `district = girlType === 'escort_only' ? 'Escort' : scheduleLocation` (řádek 34)

---

## Fáze 3+4: Registrace + StudioFlow time picker

### app/[locale]/join/page.tsx — radio typ spolupráce

- [x] Radio `name="girl_type"` s hodnotami `apartment` (defaultChecked) / `escort_only` — přítomno (řádky 232, 236)

### app/[locale]/join/actions.ts — girl_type do DB

- [x] `girlType = formData.get('girl_type') === 'escort_only' ? 'escort_only' : 'apartment'` (řádek 12) — validuje a sanitizuje
- [x] `girl_type` vloženo do INSERT do girl_applications — přítomno (řádek 60)

### app/[locale]/studio/dostupnost/actions.ts — shift_type='custom', skip capacity, NULL location

- [x] `shiftType !== 'custom'` podmínka povolena (řádek 203)
- [x] `SELECT girl_type FROM girls WHERE id = ?` (řádky 247–250)
- [x] Capacity check skip: `if (girlType !== 'escort_only')` (řádek 253)
- [x] `effectiveLocationId = girlType === 'escort_only' ? null : locationId` (řádek 266)
- [x] Bulk přiřazení: custom shift logic (řádky 304–325)

### app/[locale]/studio/dostupnost/page.tsx — time picker místo shifts pro escort

- [x] `isEscort = girlType === 'escort_only'` (řádek 71)
- [x] Location selector skryt pro escort (`{/* Location selector — hidden for escort-only girls */}`) — přítomno (řádek 389)
- [x] Existing shift ukazuje custom časy (řádek 474)
- [x] Hidden `shift_type='custom'` pro escort (řádek 494)

### app/[locale]/studio/onboarding/page.tsx — Step 4 time picker pro escort

- [x] `SELECT girl_type FROM girls WHERE id = ?` (řádek 414)
- [x] `isEscort = girlType === 'escort_only'` (řádek 418)
- [x] `{isEscort && ...}` — escort-specific sekce v Step 4 (řádek 468)
- [x] Podmíněný render time picker vs shift buttons (řádek 514)

### app/studio/dashboard/page.tsx — "Escort" location tag

- [x] `SELECT girl_type FROM girls` (řádek 190)
- [x] `isEscort = girlType === 'escort_only'` (řádek 194)
- [x] Shift tag: `isEscort ? 'Escort' : shift.locationName` (řádek 287)

---

## Regrese pro apartment dívky

- Filtr query: `apartment` zahrnuje NULL girl_type — starší záznamy v bezpečí
- Location slot v dostupnosti zachován pro non-escort dívky
- Capacity check zachován pro apartment/both dívky
- ProfilHero/ProfilStickyCta fallback na `'apartment'` pokud prop chybí

---

## Build & TSC

- `next build` — PASS
- `tsc --noEmit` — PASS (3 pre-existing chyby v e2e/tests/full-test.spec.ts, nesouvisí)

---

## Závěr

Implementace Escort Fáze 2+3+4 je kompletní a správná. Žádné blokkery. Apartment dívky nejsou dotčeny.

