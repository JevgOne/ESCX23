# Evzen review: Studio dashboard + autocomplete

**Datum:** 2026-09-28
**Reviewer:** Evzen THE KING
**Tasky:** #25 (Timeline grid), #24 (Autocomplete), #22 (Zdrobneniny)

---

## VERDIKT: SCHVALENO

---

## Doslovne zadani od uzivatele

1. "potrebuju aby manazerka/operatorka ihned videla rezervace, kdo kdy ma, mohla se orientovat a rychle pridat rezervaci"
2. "vyhledavani klienta vazne, musi kliknout na hledat"

---

## Bod 1: "ihned videla rezervace, kdo kdy ma"

**SPLNENO.**

Timeline grid na `/booking/dashboard` (radky 310-430 v page.tsx):
- CSS Grid: 120px sloupec pro jmeno divky + 26 sloupcu po 48px (30min sloty, 10:00-23:00)
- Radky = pracujici divky (tlWorkingGirls), zobrazuje jmeno + lokaci
- Booking bloky zabyraji spravny pocet slotu (slotSpan s clampingem na 0-TOTAL_SLOTS)
- Kazdy blok ukazuje klienta (nickname) + delku (Xm)
- Status barevne odlisen: confirmed (zelena), in_progress (modra), pending (zluta), draft (seda), break (seda)
- Nepracujici divky vylistovany pod gridem

Data: `getCalendarGirls(today)` + `getCalendarBookings(today, today)` volany pres `Promise.all` — paralelne, bez zbytecneho cekani. Server Component, `force-dynamic`, zadny `'use client'`.

Mobilni fallback (radky 402-430): vertikalni list divka → jeji bookings. Media query `@media (max-width: 768px)` skryje desktop grid, zobrazi `.tl-mobile`.

## Bod 2: "mohla se orientovat a rychle pridat rezervaci"

**SPLNENO.**

Volne sloty v timeline = klikatelne `<a>` prvky s textem "+":
```
href={`/booking/calendar/new?date=${today}&girl=${girl.id}&time=${slotTime}`}
```

Odkaz vede na `/booking/calendar/new` s pre-fill parametry. Overeno v `app/booking/calendar/new/page.tsx`:
- `date` param → validovany regex `^\d{4}-\d{2}-\d{2}$`, fallback na dnes
- `girl` param → parsovany jako int
- `time` param → validovany regex `^\d{2}:\d{2}$`

Vsechny tri predany do `<NewBookingForm initialDate={...} initialGirlId={...} initialTime={...} />`.

V `NewBookingForm.tsx` (radek 34): Props interface prijima `initialTime?: string | null`. Stav `selectedTime` inicializovan na `initialTime ?? null` (radek 60). Po uspesnem vytvoreni bookingu s `initialTime` → redirect na `/booking/dashboard` (radek 201-202), ne na kalendar — spravne UX pro workflow z timeline.

Operatorka: klik na [+] → formular s pre-fill divky + data + casu → vyplni jen klienta + delku → submit → zpet na dashboard. Minimalni pocet kliku.

## Bod 3: "vyhledavani klienta vazne, musi kliknout na hledat"

**SPLNENO.**

`ClientSearchAutocomplete` (`components/booking/ClientSearchAutocomplete.tsx`):
- `'use client'` komponenta s debounce 300ms (radek 69)
- Fetch na `/api/booking/clients/search?q=...` po kazdem stisknuti klavesy (se zpozdenimi)
- Dropdown s vysledky: avatar, jmeno, kod, pocet navstev, trust badge
- Klik na vysledek → navigace na `/booking/clients/{id}`
- Fallback: tlacitko "Hledat" stale existuje pro full-page search (radek 118)
- Klik mimo dropdown → zavreni (mousedown listener, radek 73-81)
- Prazdny vysledek → "Zadny klient nenalezen"
- Vice nez 10 vysledku → "Zobrazit vsech N vysledku" odkaz

Autocomplete v `NewBookingForm.tsx` (radek 76-94): tez debounce 300ms, `searchClients()` server action, suggestions dropdown. Klient se vybere klikem, ne hledanim.

Uzivatel rika "musi kliknout na hledat" = problem. Reseni = autocomplete = uz nemusi klikat. SPLNENO.

---

## QA report

QA (kontrolor, #26) — PASS. Build OK, TSC OK. Jedina WARN: double-cast `handleSubmit as unknown as React.MouseEventHandler` v ClientSearchAutocomplete — nekriticky TypeScript kosmeticky problem.

---

## Technicke overeni

| Kontrola | Vysledek |
|----------|----------|
| Server Component (bez 'use client') pro dashboard | PASS |
| force-dynamic | PASS (radek 12) |
| Prague timezone | PASS (getPragueNow) |
| Paralelni DB queries (Promise.all) | PASS (12 queries naraz) |
| CSS Grid spravny pocet slotu (26) | PASS |
| Booking span clamping (0 az TOTAL_SLOTS) | PASS |
| Volne sloty = `<a>` odkazy (funguje bez JS) | PASS |
| Pre-fill date+girl+time v NewBookingForm | PASS |
| initialTime redirect na dashboard (ne kalendar) | PASS |
| Autocomplete debounce 300ms | PASS |
| API route autorizace (girl → 401) | PASS |
| Mobilni responsive fallback | PASS |
| Break bookings jako "Prestavka" | PASS |
| Draft bookings seda barva | PASS |

---

## Poznamky

Zadne bloky. Implementace presne odpovida planu z STUDIO-dashboard-plan.md (Faze 1 + Faze 2). Faze 3 (lokace filtr) nebyla implementovana — byla oznacena jako "NICE" (ne MUST), coz je spravne.
