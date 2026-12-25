# Evzen Final Review — Vsechny dnesni opravy

**Datum:** 2026-12-18
**Kontrolor:** EVZEN-THE-KING
**Task:** #15

---

## Puvodni zadani uzivatele (3 veci)

1. "Fix mobile admin responsiveness — girl detail page (two-column doesn't stack) and girls list (table unusable on mobile)"
2. "Nika nemuze potvrzovat prichod"
3. "Nema vsechny rezervace — jsou tam v GCal ale v systemu nejsou"

---

## 1. MOBILNI RESPONSIVITA — SPLNENO

### Round 1 (globals.css + booking girls)

| Co | Kde | Overeno |
|----|-----|---------|
| Girl detail stacking | globals.css:16001 (900px), 18035 (768px), 18176 (480px) | grid-template-columns: 1fr, foto centrovana max-width 50/60% |
| Admin divky card grid | globals.css:18058 (768px), 18145 (480px), 16236 (360px) | Progresivni zuzovani az na 1fr |
| Admin divky touch buttons | globals.css:18158-18170 (480px) | flex: 1, min-height: 40px |
| Booking girls list | booking/girls/page.tsx:120-136 | 3 breakpointy: 768/600/400px |
| Hamburger sidebar | globals.css:15930-15987 (900px), layout.tsx:65-68, AdminTopbar.tsx:12-18 | Slide-in + overlay |
| Data-table card layout | globals.css:16066-16093 (768px) | thead hidden, td jako flex bloky |

### Round 2 (modal + forms + videa)

| Co | Kde | Overeno |
|----|-----|---------|
| NewBookingForm modal | NewBookingForm.tsx:591 (`max-width: 100%`), :800 (540px breakpoint) | Row stacking, mensi padding, channels wrap, steps scroll |
| Admin girl forms | globals.css:8772 (700px) | gf2-row, gf2-row-3, gf2-new-row, gf2-new-row-2, gf2-new-row-3 → 1fr |
| Admin videa page | videa/page.tsx:116 (600px) | Form row + items stackuji, thumb full-width |

**Desktop nezasazen** u vsech fixu — overeno. Zadny breakpoint nezasahuje do sirsich viewportu.

---

## 2. ARRIVAL CONFIRMATION ("Prisel" tlacitko) — SPLNENO

**Pricina:** Dva bugy v `app/studio/dashboard/page.tsx`.

### Fix 1: classifyBooking() (radky 46-57)

**Pred:** Confirmed bookings po konci end_time se auto-klasifikovaly jako `done` → tlacitko zmizelo.
**Po:** Pouze explicitni `status === 'completed'` vraci `done`. Zadna casova logika.

Overeno v kodu:
```
if (status === 'completed') return 'done';
if (status === 'in_progress') return 'in_progress';
if (isNext) return 'next';
return 'later';
```
Parametry `startTime`, `endTime`, `now` se prijimaji ale NEPOUZIVAJI — spravne.

### Fix 2: StudioBookingActions pro stav 'later' (radek 333)

**Pred:** Jen `next` a `in_progress` zobrazovaly akcni tlacitka.
**Po:** `next || in_progress || later` — vsechny aktivni stavy maji akcni tlacitka. Pouze `done` je bez akci.

Overeno v kodu:
```tsx
{(detailBooking.state === 'next' || detailBooking.state === 'in_progress' || detailBooking.state === 'later') && (
  <StudioBookingActions bookingId={detailBooking.id} status={detailBooking.status} />
)}
```

---

## 3. CHYBEJICI REZERVACE ("jsou v GCal ale v systemu nejsou") — CASTECNE SPLNENO

Toto zadani ma DVE mozne priciny:

### 3a) Dashboard zobrazoval JEN dnesek → SPLNENO (day navigation)

**Pricina:** `getGirlDayBookings(user.girl_id, todayStr)` — hardcoded na dnes, zadna moznost prepnout den.
**Fix:** Kompletni day navigation v `app/studio/dashboard/page.tsx`:

| Vlastnost | Implementace | Overeno |
|-----------|-------------|---------|
| ?day=YYYY-MM-DD param | parseDateParam() radky 204-209 | Regex validace, clamp today..today+7 |
| Prev/next sipky | `<a>` tagy, radky 350-361 | Bez JS, disabled = `<span>` s pointer-events: none |
| Prev disabled dnes | UI guard (radek 351) + server guard (radek 207) | Dvojita ochrana |
| Next disabled today+7 | UI guard (radek 357) + server guard (radek 208) | Dvojita ochrana |
| "Dnes" pill | radek 365 | href="/studio/dashboard" (bez ?day) |
| Relativni labely | formatNavLabel() radky 218-225 | Dnes/Zitra/nazev dne + datum |
| Detail linky | radky 286, 400, 442 | Zachovavaji &day= param |
| Kontextove texty | isToday flag | Ruzne empty state, sekce label, shift text |
| Queries pouzivaji dayStr | radky 250-252 | bookings, shift, points — vsechny na dayStr |

### 3b) GCal eventy se vubec neimportuji do DB → NEOVERENO (konfiguracni problem)

Research (`TASK-NIKA-BOOKINGS-research.md`) identifikoval 8 moznych pricin proc se GCal eventy neimportuji:
1. Nika nema pripojeny GCal (chybi zaznam v google_calendar_tokens nebo gcal_calendar_id)
2. Neplatny/expirovany access token
3. Spatny calendar_id
4. Stale sync token
5. Event format nesplnuje filtry (celodeni, prefix !, >5h, minulost)
6. Duplicate google_event_id
7. Watch webhook expiroval
8. Chybejici pricing plans (nezpusobuje chybejici bookings)

**Toto NEVYZADUJE kod fix** — je to konfiguracni/diagnosticky problem vyresitelny pres SQL dotazy a admin nastaveni. Research pripravil diagnosticke SQL dotazy a postup opravy.

**HODNOCENI:** Kodova cast (day navigation) je SPLNENA. Konfiguracni cast (GCal pipeline diagnostika) je PRIPRAVENA ale vyzaduje rucni zasah admina v DB/nastaveni — to je spravny pristup, nelze to opravit v kodu bez znalosti konkretniho stavu Niciny konfigurace.

---

## KONTROLA PRAVIDEL

| Pravidlo | Vysledek |
|----------|----------|
| Zadne zkratky v UI | OK — vsechny labely plne nazvy |
| Nic se neschovava | OK — skryte prvky na mobilu (.gp-stats, .admin-topbar-pill, .adg-card-slug) jsou informacni, ne funkcni |
| Nic se nemaze | OK — zadny obsah nebyl odstranen |
| Skryte stranky | OK — vsechny pristupne v navigaci |
| Nedokoncene funkce oznaceny | OK — GCal diagnostika je explicitne popsana jako konfiguracni uloha pro admina |

---

## VERDIKT

**SCHVALENO** (s poznamkou)

### Plne splneno (3/3 kodove zmeny):
1. **Mobile responsivita** — 9 fixu pokryvajicich girl detail, girls list (admin+booking), modal, forms, videa. Desktop nezasazen.
2. **Arrival confirmation** — classifyBooking() opravena, StudioBookingActions zobrazeny pro vsechny aktivni stavy.
3. **Day navigation** — kompletni server-side implementace, ?day param, prev/next, validace rozsahu.

### Poznamka k bodu 3:
Uzivatel rikal "jsou v GCal ale v systemu nejsou" — to muze znamenat i problem s GCal sync pipeline (ne jen UI). **Kodove zmeny tento problem neresi** — resi jen to, ze Nika nemohla VIDET existujici budouci bookings. Pokud bookings v DB vubec nejsou, je treba provest diagnostiku dle `TASK-NIKA-BOOKINGS-research.md` (SQL dotazy, overeni GCal pripojeni, reset sync tokenu). Toto je konfiguracni uloha, ne bug v kodu.

### Build: OK, QA: PROSLO.
