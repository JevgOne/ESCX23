# QA Report: Escort Fáze 5+6+7 — booking + telegram + landing

**Datum:** 2026-09-28
**Task:** TASK-037
**Kontrolor:** kontrolor

---

## Výsledek: PASS

Build OK, TSC OK (3 pre-existing chyby v e2e/tests/ nesouvisí). Všechny soubory zkontrolovány.

---

## Fáze 5: Booking panel

### lib/booking-queries.ts — girlType v CalendarGirl, escort locationName='Escort'

- [x] `CalendarGirl` interface: `girlType: string` (řádek 22, komentář `'apartment' | 'escort_only' | 'both'`)
- [x] SQL SELECT: `g.girl_type` (řádek 66) — přítomno
- [x] Mapování: `const gt = String(r.girl_type ?? 'apartment')` (řádek 106)
- [x] `locationName: gt === 'escort_only' ? 'Escort' : r.location_name` (řádek 113) — přítomno
- [x] `locationAddress: gt === 'escort_only' ? null : r.location_address` (řádek 114) — přítomno
- [x] `girlType: gt` (řádek 116) — přítomno
- [x] DEMO_GIRLS: všechny mají `girlType: 'apartment'` — OK (demo data nejsou escort)

### lib/booking-actions.ts — girlType v AvailableGirl

- [x] `AvailableGirl` interface: `girlType: string` (řádek 109)
- [x] SQL SELECT: `g.girl_type` (řádek 122)
- [x] `const gt = String(r.girl_type ?? 'apartment')` (řádek 168)
- [x] `locationName: gt === 'escort_only' ? 'Escort' : r.location_name` (řádek 175) — přítomno
- [x] `girlType: gt` (řádek 177) — přítomno

### components/booking/NewBookingForm.tsx — "Escort — k klientovi" pro escort

- [x] Lokace v booking summary: `selectedGirl?.girlType === 'escort_only' ? 'Escort — k klientovi' : selectedGirl?.locationName` (řádek 459) — přítomno
- [x] Stejná podmínka v sumárním řádku (řádek 504) — přítomno
- [x] Apartment booking nezasažen — fallback na `locationName ?? 'Neurcena'` — OK

---

## Fáze 6: Telegram bot

### lib/telegram-ai/tool-handlers.ts — escort caption u fotek

- [x] `girlType: string` v interface (řádek 127)
- [x] `girlType: cg.girlType` mapování (řádek 154)
- [x] `const isEscort = g.girlType === 'escort_only' || g.girlType === 'both'` (řádek 161) — zahrnuje `both`
- [x] Caption: `isEscort ? '\n🚗 Escort — jezdí k vám' : g.location ? '\n📍 ...'` (řádky 165–167)

### lib/telegram-ai/system-prompt.ts — escort pravidlo

- [x] Escort instrukce přítomna (řádek 54):
  `"Escort divky (oznacene 🚗): NERIKEJ adresu apartmanu (nemaji). Divka prijede ke klientovi. Zeptej se: "Kam mam [jmeno] poslat?" a zaznamej adresu do poznamky bookingu"`
- [x] Konzistentní se 🚗 emoji používaným v tool-handlers.ts caption

### lib/telegram-ai/booking-flow.ts — escort lokace v confirmation

- [x] SQL dotaz při handleConfirm: `SELECT g.girl_type FROM girls g LEFT JOIN girl_schedules ... LEFT JOIN locations l` (řádky 515–522)
- [x] `const girlType = ... String(locResult.rows[0]?.girl_type) : 'apartment'` (řádek 524)
- [x] `location = (girlType === 'escort_only' || girlType === 'both') ? 'Escort' : locName ...` (řádky 527–529) — zahrnuje `both`
- [x] `location` vloženo do confirmation summary (řádek 541)
- [x] Apartment booking: location_id query zachována (řádky 457–466) — OK
- [x] POZOR: handleConfirm (řádek 514) čte girl_type přímo z DB — spolehlivé, ne ze session

---

## Fáze 7: Landing — lib/hashtags.ts

- [x] Hashtag `escort-praha` přítomen (řádek 58), kategorie `profession`
- [x] Překlady: cs='escort praha', en='escort prague', de='escort prag', uk='ескорт прага' — přítomno
- [x] `/hashtag/escort-praha` bude fungovat přes stávající hashtag routing — OK

---

## Regrese pro apartment dívky

- booking-queries.ts: `gt ?? 'apartment'` fallback — starší záznamy bez girl_type jsou v bezpečí
- booking-actions.ts: stejný pattern — OK
- NewBookingForm: fallback na `locationName ?? 'Neurcena'` — OK
- Telegram caption: apartment dívky zobrazí lokaci pin + adresu — nezasaženo
- booking-flow.ts: handleConfirm pro apartment čte location z girl_schedules/locations — zachováno

---

## Build & TSC

- `next build` — PASS
- `tsc --noEmit` — PASS (3 pre-existing chyby v e2e/tests/full-test.spec.ts, nesouvisí)

---

## Závěr

Escort Fáze 5+6+7 kompletní a správná. Žádné blokkery.

Všechny 3 fáze escort-only implementace (1+2+3+4+5+6+7) prošly QA.
Celá feature je produkce-ready.

