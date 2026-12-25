# TASK: Research stránka Reporty ve StudioFlow

**Datum:** 2026-12-17
**Zadání:** Zjistit co je stránka Reporty ve StudioFlow, co by měla umět a dělat.

---

## 1. AKTUÁLNÍ STAV

### Stránka
- **Soubor:** `app/booking/reports/page.tsx`
- **Stav:** Placeholder — prázdná stránka s textem "Ve vývoji — bude brzy dostupné"
- **Auth:** `requireBookingAdmin()` — pouze admin (ne operator)
- **Navigace:** V sidebaru v sekci "Správa" → "Reporty" (adminOnly)

### Mockup (zdroj pravdy pro vizuál)
Soubor `mockups/booking/10-full-app-prototype.html` řádky 1342-1385 definují 6 karet:

| Karta | Obsah v mockupu |
|-------|-----------------|
| **Tento týden** | Celkem rezervací (57), Splněno (48), Pending (5), Zrušeno (3), No-shows (1) |
| **Body — dívky** | Emily 13100, Nika 7200, Natalie 5800, Caty 5700, Eliška 5600 |
| **Zdroje** | Telegram bot 62%, Telefon 28%, WhatsApp 10% |
| **Top klienti (týden)** | 4 klienti s počtem návštěv + VIP/Nový badge |
| **Pobočky** | Žižkov 34 rez., Vinohrady 23 rez. |
| **Časové rozmezí** | Průměr délka 52 min, Nejčastější 60 min (58%), Peak hodina 14:00–16:00 |

Layout: `grid 3 columns` (responsive → 1 column na mobile).

### Oprávnění (z role-overview mockupu)
Řádek "Finanční přehled / reporty" → přístup pouze **admin**, ne operator ani girl.

---

## 2. DOSTUPNÁ DATA V DB

### bookings_v2 (hlavní zdroj)
```
id, client_id, girl_id, location_id, date, start_time, end_time,
duration_minutes, program_id, extras, price, points_earned,
status (draft|pending|confirmed|in_progress|completed|no_show|declined|expired|cancelled_*|rescheduled|reassigned),
channel (phone|telegram|whatsapp|admin|sms),
source (bot_flow|manual|deep_link),
booking_type (booking|break),
notes, cancel_reason, confirmed_at, completed_at, cancelled_at,
created_by, created_at, updated_at
```

### booking_clients
```
id, client_number, nickname, source, trust_level (new|verified|regular|vip),
trust_score (0-200), total_visits, total_spent, total_points,
no_show_count, is_banned, language, telegram_id, created_at
```

### girls
```
id, name, girl_type (apartment|escort_only|both), status (active|inactive),
booking_allowed_durations, booking_break_minutes, booking_start_offset
```

### locations
```
id, name, display_name, district, is_primary
```

### pricing_plans
```
duration, price, night_price, title_cs
```

### booking_audit_log
```
id, booking_id, user_id, action, actor_type, details, severity, created_at
```

### booking_reminders
```
id, booking_id, type, send_at, sent, created_at
```

### Co dashboard UŽ počítá (reference — nekopírovat, ale rozšířit)
Dashboard (`app/booking/dashboard/page.tsx`) už má:
- Dnešní booking count + upcoming
- Týdenní revenue + count
- Měsíční revenue + count
- No-show rate (30 dní)
- Top 5 girls by bookings (měsíc)
- Timeline per girl per den
- 7-day availability grid

---

## 3. CO BY REPORTY MĚLY UMĚT

### A. Časový filtr (MUST)
Mockup zobrazuje "Tento týden" — ale reálně reporty potřebují přepínač:
- **Dnes** / **Tento týden** / **Tento měsíc** / **Vlastní rozsah** (date picker)
- URL params: `?from=2026-12-01&to=2026-12-17`
- Server Component → `force-dynamic`, filtry přes URL params (bez JS)

### B. Karty podle mockupu (MUST — 6 karet)

#### Karta 1: Přehled rezervací
```sql
SELECT
  COUNT(*) AS total,
  SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
  SUM(CASE WHEN status IN ('confirmed','pending') THEN 1 ELSE 0 END) AS pending,
  SUM(CASE WHEN status IN ('cancelled_client','cancelled_girl','declined') THEN 1 ELSE 0 END) AS cancelled,
  SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS no_shows,
  COALESCE(SUM(CASE WHEN status IN ('completed','confirmed','in_progress') THEN price ELSE 0 END), 0) AS revenue
FROM bookings_v2
WHERE date >= ? AND date <= ?
  AND booking_type = 'booking'
```

#### Karta 2: Body — dívky (leaderboard)
```sql
SELECT g.name, SUM(b.points_earned) AS total_points, COUNT(*) AS booking_count
FROM bookings_v2 b
JOIN girls g ON g.id = b.girl_id
WHERE b.date >= ? AND b.date <= ?
  AND b.status IN ('completed','confirmed','in_progress')
GROUP BY g.id
ORDER BY total_points DESC
```

#### Karta 3: Zdroje (channel breakdown)
```sql
SELECT channel, COUNT(*) AS cnt,
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER(), 1) AS pct
FROM bookings_v2
WHERE date >= ? AND date <= ?
  AND status NOT IN ('expired','declined')
  AND booking_type = 'booking'
GROUP BY channel
ORDER BY cnt DESC
```

#### Karta 4: Top klienti
```sql
SELECT bc.client_number, bc.nickname, bc.trust_level,
  COUNT(*) AS visit_count
FROM bookings_v2 b
JOIN booking_clients bc ON bc.id = b.client_id
WHERE b.date >= ? AND b.date <= ?
  AND b.status IN ('completed','confirmed','in_progress')
  AND b.booking_type = 'booking'
GROUP BY bc.id
ORDER BY visit_count DESC
LIMIT 10
```

#### Karta 5: Pobočky
```sql
SELECT l.display_name, COUNT(*) AS cnt
FROM bookings_v2 b
LEFT JOIN locations l ON l.id = b.location_id
WHERE b.date >= ? AND b.date <= ?
  AND b.status NOT IN ('expired','declined')
  AND b.booking_type = 'booking'
GROUP BY b.location_id
ORDER BY cnt DESC
```
(+ Escort kategorie pro bookings bez location_id)

#### Karta 6: Časové statistiky
```sql
SELECT
  ROUND(AVG(duration_minutes), 0) AS avg_duration,
  -- Nejčastější délka
  (SELECT duration_minutes FROM bookings_v2
   WHERE date >= ? AND date <= ? AND status IN ('completed','confirmed','in_progress')
   GROUP BY duration_minutes ORDER BY COUNT(*) DESC LIMIT 1) AS most_common,
  -- Peak hodina
  (SELECT CAST(SUBSTR(start_time,1,2) AS INTEGER) AS hour
   FROM bookings_v2
   WHERE date >= ? AND date <= ? AND status IN ('completed','confirmed','in_progress')
   GROUP BY hour ORDER BY COUNT(*) DESC LIMIT 1) AS peak_hour
FROM bookings_v2
WHERE date >= ? AND date <= ?
  AND status IN ('completed','confirmed','in_progress')
  AND booking_type = 'booking'
```

### C. Rozšíření nad mockup (SHOULD — fáze 2)

| Funkce | Popis | Data |
|--------|-------|------|
| **Revenue trend** | Mini chart: denní/týdenní tržby | bookings_v2.price GROUP BY date |
| **No-show rate trend** | Procento no-show za posledních N týdnů | bookings_v2.status='no_show' |
| **Nový vs. vracející klienti** | Poměr first-visit vs. return | booking_clients.total_visits |
| **Conversion rate** | Pending → Confirmed → Completed funnel | bookings_v2 status transitions |
| **Průměrný trust score** | Kvalita klientské báze | booking_clients.trust_score AVG |
| **Bot vs. Manual** | Porovnání source (bot_flow vs. manual) | bookings_v2.source |
| **Escort vs. Apartment** | Revenue/count split | girls.girl_type JOIN bookings_v2 |
| **Denní heatmap** | Které hodiny jsou nejvytíženější | bookings_v2.start_time histogram |
| **Export CSV** | Stažení dat pro Excel | Server Action → CSV response |

### D. Interakce (NICE-TO-HAVE — fáze 3)

- Klik na dívku v leaderboardu → přechod na `/booking/girls` s filtrem
- Klik na klienta → přechod na `/booking/clients/{id}`
- Klik na pobočku → přechod na `/booking/calendar?location={slug}`
- Print-friendly verze (CSS @media print)

---

## 4. TECHNICKÁ IMPLEMENTACE

### Přístup
- **Server Component** (bez `'use client'`)
- `export const dynamic = 'force-dynamic'` — vždy čerstvá data
- Filtry přes URL search params (`?period=week` nebo `?from=X&to=Y`)
- Fallback pro `<noscript>`: všechny filtry fungují jako `<a href>`

### Struktura
```
app/booking/reports/page.tsx     — hlavní stránka (Server Component)
lib/report-queries.ts            — NOVÝ soubor: všechny SQL dotazy pro reporty
```

Alternativně: queries přímo v page.tsx (jako dashboard) pokud jich není mnoho.

### Styling
Mockup definuje CSS třídy:
- `.reports-grid` — grid layout (3 columns)
- `.report-card` — karta
- `.report-card-title` — nadpis karty
- `.report-row` — řádek key-value
- `.report-val` — hodnota (bold, barevná)

Tyto třídy jsou v `app/booking/globals.css` nebo je nutné přidat.

### Auth
Zůstane `requireBookingAdmin()` — operátoři nemají přístup k finančním přehledům (mockup 09-role-overview.html potvrzuje).

---

## 5. IMPLEMENTAČNÍ POŘADÍ

| Fáze | Priorita | Co |
|------|----------|----|
| 1 | MUST | 6 karet z mockupu + časový filtr (týden/měsíc/custom) |
| 2 | SHOULD | Revenue trend, no-show trend, nový vs. vracející, heatmap |
| 3 | NICE | Export CSV, interaktivní linky, print verze |

### Odhad složitosti
- **Fáze 1:** Střední — 6 SQL dotazů, Server Component, CSS z mockupu. Podobné dashboardu (referenční kód existuje).
- **Fáze 2:** Malá per item — každý je +1 SQL + 1 UI card.
- **Fáze 3:** Malá — CSV export je Server Action, linky jsou `<a href>`.

---

## 6. ODLIŠENÍ OD DASHBOARDU

Dashboard je **operativní** (co se děje TEĎ — dnes, timeline, pending).
Reporty jsou **analytické** (co se stalo za OBDOBÍ — trendy, porovnání, leaderboard).

| | Dashboard | Reporty |
|--|-----------|---------|
| Časový rámec | Dnes + live | Volitelné období |
| Účel | Operativa, quick actions | Analýza, rozhodování |
| Přístup | Admin + Operator | Pouze Admin |
| Auto-refresh | Ano (30s) | Ne |
| Timeline | Ano (per-girl grid) | Ne |
| Revenue breakdown | Základní (týden/měsíc sum) | Detailní (per girl, per location, per channel) |
| Klientská data | Ne | Ano (top klienti, trust, loyalty) |
