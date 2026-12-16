# Studio Dashboard — přehled rezervací + rychlé přidání

**Datum:** 2026-09-28
**Task:** #23

---

## 1. ANALÝZA STÁVAJÍCÍHO STAVU

### Co UŽ existuje (a funguje):

**Operátorský panel `/booking/`** (role: admin, manager, operator):
- `/booking/dashboard` — denní přehled: KPI karty (dnes/týden/měsíc), dnešní rezervace (čas, dívka, klient, lokace), pending bookings, kdo pracuje, top dívky, recent bookings
- `/booking/calendar` — vizuální kalendář s denním/týdenním pohledem
- `/booking/calendar/new` — nový booking (multi-step: dívka → datum → čas → délka → klient)
- `/booking/quick` — rychlá rezervace (QuickBookingPanel, 'use client')
- `/booking/clients` — klientský adresář s vyhledáváním
- Sidebar + bottom nav (mobile): Dnes, Rychlá, Kalendář, Klienti, Směny, Více

**Studio panel `/studio/`** (role: girl):
- `/studio/dashboard` — dashboard pro JEDNU dívku: její směna, její body, její dnešní bookings
- Cílový uživatel: samotná dívka, NE operátorka

### Klíčový poznatek:
Uživatel říká "když se MANAŽERKA/OPERÁTORKA přihlásí do studia" — ALE manažerka se přihlašuje do `/booking/`, ne `/studio/`. Studio je pro dívky.

**Dva možné výklady:**
1. Uživatel myslí `/booking/dashboard` a chce ho vylepšit → PRAVDĚPODOBNĚJŠÍ
2. Uživatel chce nový speciální "studio manager dashboard" → méně pravděpodobné

**Doporučení:** Vylepšit `/booking/dashboard` — je to už landing page pro operátorky po přihlášení.

---

## 2. CO CHYBÍ (gap analýza)

Stávající `/booking/dashboard` UŽ zobrazuje:
- [x] Denní přehled rezervací (čas, dívka, klient, lokace) — sekce "Dnes"
- [x] Stav rezervací (Potvrzeno, Probíhá, Čeká, Dokončeno)
- [x] Kdo pracuje dnes
- [x] KPI karty (dnes/týden/měsíc revenue + count)
- [x] Pending bookings čekající na potvrzení
- [x] Recent bookings

Co CHYBÍ nebo je suboptimální:

### A. Timeline/grid pohled (dívka × čas)
- Stávající "Dnes" je prostý seznam řazený podle času
- Chybí vizuální timeline nebo grid, kde řádky = dívky, sloupce = časové bloky
- Operátorka potřebí vidět NARÁZ kdo je volná kdy → grid/swimlane layout

### B. Rychlé přidání přímo z dashboardu
- "Rychlá" je na `/booking/quick` (zvláštní stránka, nutno přepnout)
- Chybí inline "+" tlačítko přímo u dívky/časového slotu na dashboardu
- Ideální: klik na volný slot → pre-fill dívka + čas → vyplnit jen klienta + délku

### C. Filtr podle lokace
- Dashboard neukazuje per-lokace view
- Operátorka na Praha 2 chce vidět jen "své" dívky

### D. Drag-to-reschedule (nice-to-have, NE v MVP)

---

## 3. IMPLEMENTAČNÍ PLÁN

### Fáze 1: Timeline grid na dashboardu (HLAVNÍ)

**Soubor:** `/app/booking/dashboard/page.tsx` — rozšířit o timeline sekci

**Layout:**
```
|          | 10:00 | 10:30 | 11:00 | 11:30 | 12:00 | ... | 22:00 |
|----------|-------|-------|-------|-------|-------|-----|-------|
| Emily    | ██ Booking (Josef, 60min) ███ |       | ... |       |
| Caty     |       | ██ Draft (TG, 30min) █ |       | ... |       |
| Kim      | ████ Booking (Milan, 90min) ████████ | ... |       |
| Nika     | (nepracuje)                                          |
```

**Implementace:**
1. Přidat do `booking-queries.ts` funkci `getDashboardTimeline(date: string)`:
   - Načte `getCalendarGirls(date)` — dívky + směny
   - Načte `getCalendarBookings(date, date)` — bookings + drafts
   - Vrátí strukturu: `{ girls: CalendarGirl[], bookings: CalendarBooking[] }`
   
2. V `dashboard/page.tsx` přidat novou sekci **nad** KPI karty:
   - Server Component — žádný 'use client'
   - CSS Grid: řádky = dívky (jen pracující), sloupce = 30min bloky
   - Booking blok = barevný element s klient nickname + délka
   - Draft blok = žlutý přerušovaný (jako v kalendáři)
   - Volný slot = klikatelný odkaz na `/booking/calendar/new?date=X&girl=Y&time=HH:MM`
   - "Nepracuje" = šedý pruh přes celý řádek
   
3. CSS:
   - Desktop: plná timeline, horizontální scroll pro časy mimo viewport
   - Mobile: zjednodušit na vertikální list (dívka → její bookings)
   - Využít stávající CSS variables z booking layout

**Datové závislosti:**
- `getCalendarGirls(date)` — existuje v `booking-queries.ts:55`
- `getCalendarBookings(dateFrom, dateTo)` — existuje v `booking-queries.ts:128`
- Není potřeba nový SQL — obě funkce stačí

### Fáze 2: Quick-add z timeline

**Soubor:** Nový nebo rozšířit existující

**UX flow:**
1. Operátorka klikne na volný slot v timeline (dívka + čas)
2. Navigace na `/booking/calendar/new?date=2026-09-28&girl=28&time=14:00`
3. NewBookingForm se otevře s pre-fillem (dívka + datum + čas)
4. Operátorka vyplní: klienta (search by nickname/číslo) + délku
5. Submit → booking vytvořen → redirect zpět na dashboard

**Změny:**
- `NewBookingForm` už přijímá `initialDate` a `initialGirlId`
- Přidat `initialTime` prop → přeskočit krok výběru času
- Přidat URL param `time` do `calendar/new/page.tsx`
- Po úspěšném vytvoření bookingu redirect na `/booking/dashboard` (ne calendar)

### Fáze 3: Lokace filtr (volitelné)

**UX:**
- Dropdown/tabs nad timeline: "Všechny | Praha 2 | Praha 3 | Praha 5"
- URL param `?loc=praha-2`
- Filtruje dívky v timeline podle location

**Implementace:**
- `getCalendarGirls(date)` už vrací `locationName`
- Filtrovat client-side (jednoduché) nebo server-side přes URL param
- Přidat `<select>` nebo tab links nad grid

---

## 4. SOUBORY K ÚPRAVĚ

| Soubor | Typ změny |
|--------|-----------|
| `app/booking/dashboard/page.tsx` | Přidat timeline grid sekci |
| `lib/booking-queries.ts` | Možná helper `getDashboardTimeline()` (nebo jen volat existující) |
| `app/booking/calendar/new/page.tsx` | Přidat `time` URL param |
| `components/booking/NewBookingForm.tsx` | Přidat `initialTime` prop |

### Nové soubory (ŽÁDNÉ):
- Timeline grid je Server Component přímo v dashboard/page.tsx
- CSS inline jako stávající DASHBOARD_STYLES pattern

---

## 5. TECHNICKÁ OMEZENÍ

- **Server Component only** — dashboard MUSÍ zůstat Server Component (force-dynamic)
- **Žádný 'use client'** pro timeline — funguje bez JS (odkazy na calendar/new)
- **Prague timezone** — všechny časy v Europe/Prague (stávající `getPragueNow()`)
- **Booking statusy** — confirmed (zelená), in_progress (modrá), pending (žlutá), draft (žlutá přerušovaně), completed (šedá)
- **Break bookings** — `booking_type = 'break'` se zobrazí jako šedý blok (není klient)

---

## 6. PRIORITA FÁZÍ

1. **Fáze 1** (MUST) — Timeline grid na dashboardu. Toto řeší hlavní požadavek "ihned vidět přehled kdo kdy má".
2. **Fáze 2** (MUST) — Quick-add z timeline. Řeší "rychle přidat rezervaci" s minimem kliků.
3. **Fáze 3** (NICE) — Lokace filtr. Užitečný, ale ne kritický.

---

## 7. MOCK TIMELINE LAYOUT

```
┌─────────────────────────────────────────────────────────────────┐
│  Dnes — Po 28. září                                   5 rez.   │
├──────────┬──────┬──────┬──────┬──────┬──────┬──────┬──────┬────┤
│          │10:00 │10:30 │11:00 │11:30 │12:00 │...   │22:00 │    │
├──────────┼──────┴──────┼──────┴──────┼──────┴──────┤      │    │
│ Emily    │ ████ Josef ████   │  [+]  │  ████ TG Draft ██  │    │
│ P2       │ 60min ✓ potvrzeno│       │  30min ⏳ draft     │    │
├──────────┼──────────────────┼───────┼────────────────────┤    │
│ Caty     │  [+]  │████ Milan ████████│  [+]  │  [+]      │    │
│ P3       │       │ 90min ✓ potvrzeno  │       │           │    │
├──────────┼───────┼──────────────────┼───────┼───────────┤    │
│ Kim      │ ████████ Tomáš ████████████│  [+]  │  [+]  │    │
│ P2       │ 120min 🔵 probíhá          │       │       │    │
└──────────┴───────────────────────────┴───────┴───────┘    │
                                                              │
│ ○ Nika — dnes nepracuje                                     │
│ ○ Viktoria — dnes nepracuje                                 │
└─────────────────────────────────────────────────────────────┘

[+] = odkaz na /booking/calendar/new?date=X&girl=Y&time=HH:MM
```

---

## 8. POZNÁMKY

- Stávající `/booking/dashboard` je 685 řádků — timeline přidá ~150 řádků HTML + ~80 řádků CSS
- `getCalendarGirls()` a `getCalendarBookings()` se volají paralelně (Promise.all)
- Na mobilu timeline přepne na vertikální list (media query)
- Drafts z Telegram bota (booking_drafts) se zobrazí jako žluté přerušované bloky
- Break bookings se zobrazí jako šedé bloky s textem "Přestávka"
