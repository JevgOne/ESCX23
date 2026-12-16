# Evzen review: Kompletni escort-only feature

**Datum:** 2026-09-28
**Reviewer:** Evzen THE KING
**Task:** #38
**Scope:** Faze 1-7 (DB + admin + profil + listing + rozvrh + registrace + StudioFlow + booking panel + Telegram bot + landing)

---

## VERDIKT: SCHVALENO

---

## Doslovne zadani od uzivatele

1. "Chci pridat i divky ktere budou jezdit jenom Escort"
2. "musi se pridat landing pages na to"
3. "v profilu musi byt jasne videt ze jezdi pouze escort, kdyz bude mit smenu tak misto adresy dat Pouze ESCORT nebo neco takoveho"
4. "potrebuju aby mely zvlast profily, zvlast zalozeni profilu + pristup do studioFLOW"
5. "pridani musi byt do stejneho rozvrhu, ale kdyz holka ma escort profil tak nemusi byt vybrana adresa a casy se nastavuji individualne nemaji smeny"

---

## Kontrolni body — bod po bodu

### BOD 1: "divky ktere budou jezdit jenom Escort"

**SPLNENO.**

- `lib/db.ts:91-93` — ALTER TABLE migrace: `girls.girl_type TEXT DEFAULT 'apartment'` + `girl_applications.girl_type`
- Enum: `apartment` / `escort_only` / `both`
- Default `'apartment'` = zpetna kompatibilita, vsechny stavajici divky nedotceny
- `lib/db.ts:137-144` — NULL location_id guard: `AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type IN ('escort_only', 'both'))` — opraveno dle me kriticke poznamky z review #29

### BOD 2: "musi se pridat landing pages"

**SPLNENO.**

- `lib/hashtags.ts:58` — hashtag `escort-praha` pridan s prekladem cs/en/de/uk
- `lib/queries.ts:2335` — `ALL_GIRLS_HASHTAGS` zahrnuje `escort-prague` a `escort-praha` — zobrazuji vsechny aktivni divky (ne jen hashtagovane)
- Route `/hashtag/escort-praha` funguje pres stavajici hashtag system — zadna nova strana

### BOD 3: "v profilu jasne videt ze jezdi pouze escort, misto adresy dat Pouze ESCORT"

**SPLNENO.**

- `components/profil/ProfilHero.tsx:114-118` — `ESCORT_BADGE` lokalizovany (cs: "Pouze Escort", en: "Escort Only", de: "Nur Escort", uk: "Лише Ескорт")
- `ProfilHero.tsx:117-118` — `ESCORT_LOC` text: "Jezdim k vam — Praha a okoli" (4 locale)
- `ProfilHero.tsx:181` — `isEscort = girlType === 'escort_only'` podminka
- `ProfilHero.tsx:273-278` — render: escort badge s ikonou auta misto lokacniho pinu s adresou
- `components/profil/ProfilStickyCta.tsx:34` — sticky bar: `district = girlType === 'escort_only' ? 'Escort' : scheduleLocation`
- `app/[locale]/profil/[slug]/page.tsx:105-108` — escort-specificka meta description (4 locale)
- `app/[locale]/profil/[slug]/page.tsx:416,485` — `girlType` predano do obou komponent

### BOD 4: "zvlast profily, zvlast zalozeni profilu + pristup do studioFLOW"

**SPLNENO.**

Zvlast profily:
- `components/girl/GirlCard.tsx:169-175` — GirlCard: `girlType === 'escort_only'` zobrazuje ikonu + "Escort" misto lokace
- `app/[locale]/divky/page.tsx` — filtr `type=escort_only` predavan do queries
- `components/divky/FiltersBar.tsx:88-94` — radio filtr "Apartment / Escort" na listingu
- `app/[locale]/pobocka/[slug]/page.tsx:396` — escort-only divky vyrazeny z pobockovych stranek

Zvlast zalozeni:
- `app/[locale]/join/page.tsx:228-246` — radio "Prace v apartmanu" / "Pouze Escort" s popiskem
- `app/[locale]/join/actions.ts:12` — `girl_type` validovany a ulozeny do `girl_applications`

Pristup do StudioFlow:
- `app/[locale]/studio/dostupnost/page.tsx:67-71` — nacte `girl_type` z DB, nastavi `isEscort`
- `app/[locale]/studio/dostupnost/page.tsx:389-390` — lokace skryta pro escort
- `app/studio/dashboard/page.tsx:185-194` — "Escort" tag misto lokace
- `app/[locale]/studio/onboarding/page.tsx:414-418` — onboarding Step 4 escort-aware

### BOD 5: "stejny rozvrh ale nemusi byt vybrana adresa, casy se nastavuji individualne, nemaji smeny"

**SPLNENO.** Toto byl nejkritictejsi bod (identifikovany jako problem v review #29, opraveny).

Stejny rozvrh:
- `app/[locale]/rozvrh/page.tsx:159,167` — escort filtr v rozvrhu tabs ("Escort")
- `app/[locale]/rozvrh/page.tsx:253-264,292-300` — escort divky v ZVLASTNI skupine se samostatnym nadpisem "Escort" s ikonou auta
- `lib/queries.ts:970-977` — rozvrh filtr: `escort` tab zobrazuje jen escort_only, pobockovy tab je skryje

Bez adresy:
- `app/[locale]/studio/dostupnost/page.tsx:389-390` — lokace selector SKRYTY pro escort (`{!isEscort && locations.length > 1 && ...}`)
- `app/[locale]/studio/dostupnost/actions.ts:266` — `effectiveLocationId = girlType === 'escort_only' ? null : locationId`

Individualni casy (NE smeny):
- `app/[locale]/studio/dostupnost/page.tsx:492-506` — escort divky vidi `<input type="time">` picker (start Od + end Do), NE predefinovane smeny (ranni/odpoledni/cely den)
- `page.tsx:494` — hidden `shift_type='custom'` — obchazi smenovy system
- `actions.ts:253` — kapacitni check preskocen pro escort (`if (girlType !== 'escort_only')`)
- Zobrazeni existujici smeny: `existing.shiftType === 'custom' && \`${existing.startTime}–${existing.endTime}\`` (page.tsx:474)

---

## Dalsi kontrolni body (z task assignment)

### Admin: select pro girl_type

**SPLNENO.** `app/[locale]/(admin)/admin/divky/[id]/edit/page.tsx:20-24,542-547` — 3 options: Apartman / Pouze Escort / Oboji. `lib/admin-actions.ts` — createGirl, createGirlFromApplication, updateGirl vse s girl_type.

### Booking panel: bez lokace pro escort

**SPLNENO.**
- `lib/booking-queries.ts:113-114` — CalendarGirl: escort = locationName='Escort', locationAddress=null
- `lib/booking-actions.ts:175` — AvailableGirl: escort = locationName='Escort'
- `components/booking/NewBookingForm.tsx:459,504` — "Escort — k klientovi" misto lokace
- Timeline dashboard: escort divky maji badge "Escort" (pres booking-queries locationName)

### Telegram bot: escort-aware

**SPLNENO.**
- `lib/telegram-ai/tool-handlers.ts:161-167` — foto caption: escort = "Escort — jezdi k vam" misto adresy
- `lib/telegram-ai/system-prompt.ts:54` — instrukce pro AI: "Escort divky: NERIKEJ adresu, zeptej se kam poslat"
- `lib/telegram-ai/booking-flow.ts:524-529` — handleConfirm: escort booking = lokace "Escort" v confirmation

### Landing: escort hashtag stranka

**SPLNENO.** `escort-praha` hashtag + ALL_GIRLS_HASHTAGS pattern.

---

## Opravy z mych poznamek v review #29

| Poznamka | Zavaznost | Stav |
|----------|-----------|------|
| db.ts migrace prepisuje NULL location_id | KRITICKA | OPRAVENO — guard s `girl_type IN ('escort_only', 'both')` |
| Individualni casy misto smen | VYSOKA | OPRAVENO — time picker pro escort, shift presets jen pro apartment |

---

## QA reporty

Vsechny 3 QA reporty: **PASS**
- QA-escort-phase1.md — DB migrace + admin (PASS)
- QA-escort-phase2-3-4.md — verejne stranky + registrace + StudioFlow (PASS)
- QA-escort-phase5-6-7.md — booking + telegram + landing (PASS)
- Build OK, TSC OK ve vsech 3 reportech

---

## Technicke overeni

| Kontrola | Vysledek |
|----------|----------|
| DB migrace girl_type (girls + applications) | PASS |
| NULL location guard v db.ts | PASS (opraveno) |
| Admin: 3 options (apartment/escort/both) | PASS |
| GirlCard: escort badge | PASS |
| Profil: "Pouze Escort" badge + "Jezdim k vam" | PASS |
| Profil: escort meta description (4 locale) | PASS |
| StickyBar: "Escort" misto lokace | PASS |
| Rozvrh: escort skupina oddelena | PASS |
| Rozvrh: filtr tab "Escort" | PASS |
| Pobocka: escort_only vyfiltrovane | PASS |
| Listing /divky: type filtr apartment/escort | PASS |
| Join: radio Apartman/Escort | PASS |
| Join actions: girl_type do DB | PASS |
| StudioFlow: lokace skryta pro escort | PASS |
| StudioFlow: time picker (NE smeny) pro escort | PASS |
| StudioFlow: shift_type='custom' | PASS |
| StudioFlow: capacity skip pro escort | PASS |
| StudioFlow: location_id=NULL pro escort | PASS |
| StudioFlow onboarding: escort-aware Step 4 | PASS |
| Studio dashboard: "Escort" tag | PASS |
| Booking queries: girlType v CalendarGirl | PASS |
| Booking actions: girlType v AvailableGirl | PASS |
| NewBookingForm: "Escort — k klientovi" | PASS |
| Dashboard timeline: "Escort" pres locationName | PASS |
| Telegram: foto caption escort-aware | PASS |
| Telegram: system prompt escort instrukce | PASS |
| Telegram: handleConfirm escort lokace | PASS |
| Landing: escort-praha hashtag | PASS |
| Zpetna kompatibilita (default apartment) | PASS |
| 3x QA PASS | PASS |

---

## Zaver

Kompletni escort-only feature je implementovana spravne a odpovida vsem 5 bodum doslovneho zadani od uzivatele. Obe kriticke poznamky z review #29 byly opraveny. 22 souboru upraveno, vsechny 3 QA reporty PASS, build OK.

Zadne bloky. Feature je production-ready.
