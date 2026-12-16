# Evzen review: Escort-only plan

**Datum:** 2026-09-28
**Reviewer:** Evzen THE KING
**Task:** #28 (plan), #29 (review)
**Plan:** .claude-context/tasks/FEATURE-escort-only-plan.md

---

## VERDIKT: SCHVALENO S 2 POZNAMKAMI (1 kriticka, 1 vysoka)

---

## Doslovne zadani od uzivatele (pres team-leada)

1. "Chci pridat i divky ktere budou jezdit jenom Escort"
2. "musi se pridat landing pages na to"
3. "v profilu musi byt jasne videt ze jezdi pouze escort, kdyz bude mit smenu tak misto adresy dat Pouze ESCORT"
4. "potrebuju aby mely zvlast profily, zvlast zalozeni profilu + pristup do StudioFlow"
5. **"pridani musi byt do stejneho rozvrhu, ale escort profil nemusi mit vybranou adresu a casy se nastavuji individualne, nemaji smeny"**

---

## Bod po bodu

### 1. Escort-only divky — datovy model

**SPLNENO.** Novy sloupec `girls.girl_type` (enum: apartment/escort_only/both). Default 'apartment' = zpetne kompatibilni, zadna breaking change. ALTER TABLE migrace v db.ts. Spravne rozhodnuti pouzit enum misto boolean — rozsiritelnější.

### 2. Landing pages

**SPLNENO.** Faze 6 — hashtag `escort-praha` pres stavajici `/hashtag/[slug]` system. Zadna nova route potreba. Alternativa dedickovane `/escort` route zmienena jako budouci moznost. Akceptovatelne.

### 3. "Pouze ESCORT" misto adresy

**SPLNENO.** Faze 2A — ProfilHero zobrazuje "Pouze Escort" badge + "Jezdim k vam — Praha a okoli" misto adresy apartmanu. 4 locale pokryty (cs/en/de/uk). Meta description upraveny pro escort-only. GirlCard zobrazuje "Escort" badge misto lokace.

### 4. Zvlast profily

**SPLNENO.** Faze 2A-2D pokryva:
- Profil: badge + text misto adresy
- Listing: escort badge na karte
- Rozvrh: zvlastni skupina "Escort" s filtrem
- Pobocka: escort-only se NEZOBRAZUJI u apartmanu — spravne

### 5. Zvlast zalozeni

**SPLNENO.** Faze 3 — radio "Prace v apartmanu" / "Pouze Escort" na `/join`. girl_type ulozeny do girl_applications. Popisek: "Jako escort spolecnice jezdite primo ke klientovi."

### 6. Pristup do StudioFlow

**SPLNENO.** Faze 4 — escort-only videi StudioFlow dostupnost, ale bez vybueru lokace. location_id = NULL. Kapacitni limity se na ne NEVZTAHUJI — spravne.

### 7. Booking panel

**SPLNENO.** Faze 5 — escort bookings s location_id = NULL, timeline badge "ESC", NewBookingForm podmienene skryje lokaci.

---

## POZNAMKA 1 — KRITICKA: Migrace v db.ts prerusi escort-only

**Soubor:** `lib/db.ts`, radky 133-143

```ts
// One-time fix: assign primary location to schedules missing location_id
await client.execute(`
  UPDATE girl_schedules
  SET location_id = (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1)
  WHERE location_id IS NULL
    AND (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1) IS NOT NULL
`);
```

Tato existujici migrace nastavuje VSECHNY `location_id = NULL` zaznamy na primarni lokaci. Po nasazeni escort-only divek s `location_id = NULL` tato migrace PREPISE jejich NULL na Praha 2 (primarna lokace) pri kazdem spusteni db.ts.

**Reseni:** Pridat podmiku `AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type = 'escort_only')` nebo lepe — tuto jednorazovou migraci oznacit flagnem v `_done_migrations` aby se nespoustela opakovane (uz splnila svuj ucel).

**Zavaznost:** KRITICKA — bez opravy se escort-only divky budou neustale prepisovat na apartmanove.

---

## POZNAMKA 2 — VYSOKA: "Casy se nastavuji individualne, nemaji smeny"

Uzivatel DOSLOVNE rika: **"casy se nastavuji individualne, nemaji smeny"**.

Plan (Faze 4) rika: "Smena = jen cas (ranni/odpoledni/cely den)" — to je STEJNA smenova logika jako pro apartmanove divky, jen bez lokace. Plan predpoklada predefinovane smeny (ranni 10-16 / odpoledni 16:30-22:30 / cely den).

Uzivatel EXPLICITNE rika ze escort-only divky **NEMAJI smeny**. Musi zadavat vlastni casy individualne (napr. "10:00-14:00", "15:00-20:00") — NE vybirat z predefinovanych smen.

**Co to znamena pro implementaci:**
- StudioFlow dostupnost pro escort-only: misto radio buttons (ranni/odpoledni/cely den) zobrazit **time picker** (start_time + end_time)
- girl_schedules to uz podporuje — sloupce start_time a end_time existuji, smeny jsou jen UI abstrakce
- DB schema se NEMENI — jen UI v StudioFlow se pro escort-only zmeni z predefinovanych smen na volny vyber casu
- Verejny rozvrh `/rozvrh` zobrazuje start_time/end_time ze schedules — bude fungovat automaticky

**Navrzene reseni:**
- V `app/[locale]/studio/dostupnost/page.tsx`: pokud `girl_type === 'escort_only'` → zobrazit `<input type="time">` pro start a end misto smen radio
- Validace: start < end, rozsah napr. 08:00-24:00
- girl_schedules zapis: primo start_time + end_time (bez smeny abstrakce)

**Zavaznost:** VYSOKA — plan primo ODPORUJE doslovnemu zadani uzivatele. MUSI se opravit pred implementaci.

---

## Co plan NEADRESUJE (nerelevantni pro MVP)

- Telegram bot: zmieneny jednou vetou ("zobrazuji se normalne, jen bez lokace"). Akceptovatelne — bot posilat zpravy s lokaci jen kdyz existuje. Toto neni bloker.
- Ceny: plan spravne predpoklada sdilene ceny. OK.
- `both` typ: pripraveny v enum ale neimplementovany. Spravne.

---

## Technicke overeni planu

| Kontrola | Vysledek |
|----------|----------|
| girl_schedules.location_id uz nullable | PASS (overeno v DB schematu) |
| bookings_v2.location_id uz nullable | PASS (plan tvrdi, DB potvrzuje) |
| Zpetna kompatibilita (default apartment) | PASS |
| ALTER TABLE migrace spravne | PASS |
| SQLite CHECK constraint omezeni adresovano | PASS (validace v app layer) |
| Faze serazeny spravne (DB prvni) | PASS |
| Soubory k uprave odpovidaji realite | PASS (overeno existujici soubory) |
| db.ts NULL-overwrite migrace | FAIL — viz poznamka 1 |
| Individualni casy vs smeny | FAIL — viz poznamka 2 (VYSOKA) |

---

## Zaver

Plan je kvalitni, dobre strukturovany, pokryva vsech 6 fazi se spravnymi prioritami. Zpetna kompatibilita zajistena. Pred implementaci je nutne vyresit 2 body:

1. **KRITICKA:** Opravit/deaktivovat migraci v db.ts ktera prepisuje NULL location_id
2. **VYSOKA:** Plan pouziva predefinovane smeny pro escort-only, ale uzivatel doslovne rika "nemaji smeny, casy se nastavuji individualne". Plan Faze 4 musi prepracovat UI na custom time picker misto smen radio.
