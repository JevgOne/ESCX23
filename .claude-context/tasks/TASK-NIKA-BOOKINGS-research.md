# TASK-10: Nika nevidí všechny rezervace — GCal eventy se neimportují

## Stav: RESEARCH HOTOV (UPDATE: GCal pipeline)
**Datum:** 2026-12-18
**Problém:** Nika (girl_id=25) má rezervace v Google Calendáři, ale nevidí je v systému.
**Upřesnění od uživatele:** "jsou tam v Gcal ale v systemu nejsou proste"

---

## ČÁST 1: Studio dashboard (z původního researche)

Dashboard volá `getGirlDayBookings(user.girl_id, todayStr)` — zobrazuje POUZE dnešní rezervace.
SQL dotaz (`lib/studio-queries.ts:51-66`) je v pořádku — filtruje jen zrušené/expirované.
**To ale NENÍ hlavní problém** — uživatel říká že bookings chybí úplně, ne jen na jiný den.

---

## ČÁST 2: GCal sync pipeline — kompletní analýza

### Dva způsoby jak se GCal eventy dostávají do systému

**A) Cron sync** — `app/api/cron/gcal-sync/route.ts`
- Spouští se každých 15 minut
- Projde VŠECHNY dívky s připojeným GCal
- Používá incremental sync (syncToken) — jen změny od posledního syncu

**B) Webhook push** — `app/api/webhooks/gcal/route.ts`
- Google pošle POST na `/api/webhooks/gcal` při změně v kalendáři
- Channel ID format: `gcal-girl-{girlId}`
- Zpracuje jen jednu konkrétní dívku

### Jak se určí, které dívky mají GCal

**Cron query** (`gcal-sync/route.ts:46-57`):
```sql
-- Varianta A: per-girl token v google_calendar_tokens
SELECT gct.girl_id, g.name, gss.sync_token, gct.calendar_id AS cal_id
FROM google_calendar_tokens gct
JOIN girls g ON g.id = gct.girl_id AND g.status = 'active'

UNION ALL

-- Varianta B: shared account + girls.gcal_calendar_id
SELECT g.id, g.name, gss.sync_token, g.gcal_calendar_id AS cal_id
FROM girls g
WHERE g.gcal_calendar_id IS NOT NULL AND g.status = 'active'
  AND g.id NOT IN (SELECT girl_id FROM google_calendar_tokens)
```

**Nika musí splnit JEDNO z:**
1. Mít záznam v `google_calendar_tokens` s `girl_id = 25`
2. NEBO mít `girls.gcal_calendar_id IS NOT NULL` pro `id = 25`

### Jak se získá access token

`lib/gcal.ts:90-133` — `getValidAccessTokenByGirl(girlId)`:
1. Zkusí per-girl token z `google_calendar_tokens` → refresh pokud expired
2. Fallback: shared account token z `gcal_shared_token`
3. Pokud ani jedno → `null` → **dívka je přeskočena bez chyby** (jen `continue`)

### Jak se určí calendar ID

`lib/gcal.ts:135-154` — `getGirlCalendarId(girlId)`:
1. Zkusí `girls.gcal_calendar_id`
2. Fallback: `google_calendar_tokens.calendar_id`
3. Default: `'primary'`

### Jak se event parsuje na booking

**Filtrování eventů** (cron řádky 76-80, 130, 137):
- `event.allDay` → SKIP (celodenní události)
- `event.summary.startsWith('!')` → SKIP (poznámky, ne bookings)
- `event.start < todayStr` → SKIP (minulé eventy)
- `durationMinutes <= 0 || > 300` → SKIP (nevalidní délka, max 5h)

**Extrakce jména klienta** (cron řádky 141-145):
```typescript
const clientName = event.summary
  .replace(/^Rezervace:\s*/i, '')
  .replace(/^Booking:\s*/i, '')
  .replace(new RegExp(`^${girlName}\\s*`, 'i'), '')
  .trim() || 'Google Calendar';
```

**Client matching** (`lib/gcal-client-match.ts:35-86`):
Exact nickname → client_number → case-insensitive → normalized → prefix (5+ chars)
Pokud nenajde → vytvoří nového s `client_number = GCAL-{timestamp}`

**Vytvoření bookingu** (cron řádky 177-188):
```sql
INSERT INTO bookings_v2 (girl_id, client_id, date, start_time, end_time, duration_minutes,
  status, booking_type, channel, source, google_event_id, google_calendar_id, ...)
VALUES (?, ?, ?, ?, ?, ?, 'pending', 'booking', 'admin', 'gcal_import', ?, ?, ...)
```

---

## Možné příčiny proč se Nikiny GCal eventy neimportují

### PŘÍČINA 1 (NEJVÍCE PRAVDĚPODOBNÁ): Nika nemá připojený GCal

Nika potřebuje MÍT buď:
- Záznam v `google_calendar_tokens` s `girl_id = 25`
- NEBO nenulové `girls.gcal_calendar_id` pro `id = 25`

**Bez toho ji cron sync VŮBEC NEPROJDE — tichý skip.**

### PŘÍČINA 2: Neplatný/expirovaný access token

Pokud `getValidAccessTokenByGirl(25)` vrátí `null`:
- Per-girl refresh_token je invalid (uživatel revokoval přístup v Google)
- Shared account token refresh selhal
- **Dívka je přeskočena BEZ chybové zprávy do UI** — jen `continue`

### PŘÍČINA 3: Špatný calendar_id

Nika může mít `gcal_calendar_id` nastavený na jiný kalendář než ten, kam se přidávají eventy.
Např. má přiřazený `abc123@group.calendar.google.com` ale eventy jsou v `primary`.

### PŘÍČINA 4: SyncToken je stale/corrupt

Pokud `gcal_sync_state.sync_token` ukazuje na stav PO tom, co byly eventy přidány, Google je nevrátí jako nové. Eventy vytvořené PŘED prvním synchem se neimportují pokud byl sync token uložen.

**Řešení:** Smazat sync token → provede se full sync:
```sql
DELETE FROM gcal_sync_state WHERE girl_id = 25;
```

### PŘÍČINA 5: Event format nesplňuje filtry

Eventy mohou být přeskočeny pokud:
- Jsou **celodenní** (`allDay`)
- Mají **prefix `!`** v summary (interpretováno jako poznámka)
- Jsou **delší než 300 minut** (5h)
- Jsou **v minulosti** (`startDate < todayStr`)

### PŘÍČINA 6: Duplicate google_event_id

Pokud event ID už existuje v `bookings_v2.google_event_id`, sync ho považuje za existující a jen updatuje čas — NEVYTVOŘÍ nový booking.

### PŘÍČINA 7: Watch webhook neběží

Push notifikace vyžadují aktivní "watch" na kalendáři. Watch expiruje za 7 dní. Pokud nebyl obnoven, webhook přestane chodit — sync probíhá JEN přes 15-minutový cron. To samo o sobě nezpůsobí chybějící bookings, jen zpoždění.

### PŘÍČINA 8: Pricing plans chybí → chybí price ale booking se VYTVOŘÍ

Query `SELECT price FROM pricing_plans WHERE girl_id = ? AND duration_minutes = ?` — pokud nenajde, `price = null`. Booking se ale vytvoří. To NENÍ příčina chybějících bookingů.

---

## Diagnostické SQL dotazy (k provedení v DB)

```sql
-- 1. Má Nika připojený GCal? (per-girl token)
SELECT * FROM google_calendar_tokens WHERE girl_id = 25;

-- 2. Má Nika přiřazený calendar_id?
SELECT id, name, gcal_calendar_id, status FROM girls WHERE id = 25;

-- 3. Existuje sdílený token?
SELECT id, user_id FROM gcal_shared_token WHERE id = 1;

-- 4. Existuje sync state pro Niku?
SELECT * FROM gcal_sync_state WHERE girl_id = 25;

-- 5. Kolik má Nika bookingů z GCal importu?
SELECT id, date, start_time, end_time, status, source, google_event_id
FROM bookings_v2 WHERE girl_id = 25 AND source = 'gcal_import'
ORDER BY date DESC LIMIT 20;

-- 6. Kolik má Nika bookingů celkem?
SELECT id, date, start_time, end_time, status, source, channel, google_event_id
FROM bookings_v2 WHERE girl_id = 25
ORDER BY date DESC LIMIT 20;

-- 7. Pro porovnání: jaké kalendáře mají ostatní dívky?
SELECT g.id, g.name, g.gcal_calendar_id,
       gct.calendar_id AS per_girl_cal,
       gss.sync_token IS NOT NULL AS has_sync_state,
       gss.last_sync_at
FROM girls g
LEFT JOIN google_calendar_tokens gct ON gct.girl_id = g.id
LEFT JOIN gcal_sync_state gss ON gss.girl_id = g.id
WHERE g.status = 'active'
ORDER BY g.name;
```

---

## Navrhovaný postup opravy

### Krok 1: Diagnostika (admin spustí SQL výše)
Nejčastější výsledek: **Nika nemá `gcal_calendar_id` nebo nemá per-girl token.**

### Krok 2: Přiřazení kalendáře
V admin nastavení (`/booking/settings`) je sekce Google Calendar — zde se přiřazuje calendar ID ke každé dívce. Stránka `app/booking/settings/gcal-assign/page.tsx` nabízí výběr ze seznamu kalendářů v Google účtu.

### Krok 3: Reset sync tokenu (pokud měla dříve sync)
```sql
DELETE FROM gcal_sync_state WHERE girl_id = 25;
```

### Krok 4: Vynutit sync
Zavolat GET `/api/cron/gcal-sync` s `Authorization: Bearer {CRON_SECRET}` nebo počkat 15 minut.

### Krok 5: Ověřit v UI
Zkontrolovat `/booking/calendar` nebo:
```sql
SELECT * FROM bookings_v2 WHERE girl_id = 25 AND source = 'gcal_import' ORDER BY date DESC;
```

---

## Relevantní soubory

| Soubor | Účel |
|--------|------|
| `app/api/cron/gcal-sync/route.ts` | Cron sync každých 15 min — hlavní import pipeline |
| `app/api/webhooks/gcal/route.ts` | Push webhook od Google — real-time sync |
| `lib/gcal.ts` | Token management, calendar API, incremental sync, `getGirlCalendarId()` |
| `lib/gcal-client-match.ts` | Fuzzy client matching z event summary |
| `app/booking/settings/page.tsx` | Admin UI — sekce GCal přiřazení |
| `app/booking/settings/gcal-assign/page.tsx` | Výběr calendar ID pro dívku |
| `app/api/gcal/backfill/route.ts` | Jednorázový push existujících bookingů DO GCal (opačný směr) |
| `lib/studio-queries.ts` | Studio dashboard query — `getGirlDayBookings()` |
| `app/studio/dashboard/page.tsx` | Studio dashboard — zobrazení bookingů (jen dnešní den) |
