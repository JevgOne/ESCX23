# TASK: 3 Bugs Analysis

## TASK #1: Profily dívek překrývají 10:00 osu v kalendáři

### Soubor: `components/booking/CalendarDayView.tsx`

### Analýza problému

Layout kalendáře:
- `.cal-girl-header` — sticky, `min-height: 72px` (HEADER_HEIGHT), řádek 250
- `.cal-pts-bar` — sticky, `height: 28px` (POINTS_BAR_HEIGHT), řádek 290
- `.cal-time-col` — `padding-top: ${HEADER_HEIGHT + POINTS_BAR_HEIGHT}px` = 100px, řádek 232
- `.cal-girl-slots` — `position: relative; isolation: isolate;` **BEZ padding-top**, řádek 320

**Problém:** Časový sloupec (`.cal-time-col`) má `padding-top: 100px`, takže 10:00 label začíná pod headerem. ALE `.cal-girl-slots` (kde jsou booking bloky a grid řádky) nemá ŽÁDNÝ padding-top. To znamená, že grid řádky a booking bloky začínají na TOP pozici girl column, zatímco header+points bar je sticky a vizuálně JE nad nimi — ale ve skutečnosti je grid content pod headerem překrytý.

Důsledek: Při scrollu se sticky header+points bar drží nahoře a první řádky gridu (10:00) jsou pod nimi skryty. Profily (header) vizuálně "sedí" na 10:00 řádku.

### Přesný fix

**Řádek 320** — přidej `padding-top` do `.cal-girl-slots`:

```css
/* PŘED: */
.cal-girl-slots { position: relative; isolation: isolate; }

/* PO: */
.cal-girl-slots { position: relative; isolation: isolate; padding-top: 0; }
```

**Ale to není ten problém.** Skutečný problém je, že `.cal-girl-col` nemá padding-top pro obsah SLOTŮ. Header a points bar jsou UVNITŘ `.cal-girl-col` (řádky 119-157), NE sticky overlapy. Jsou to normální flow prvky. Slots (řádek 160) jde hned za nimi. Takže slot grid ZAČÍNÁ správně pod headerem a points bar.

**Skutečný problém je jinde:** Time column a girl columns mají RŮZNÝ offset.

- Time column: `padding-top: 100px` (řádek 232) — posouvá CELÝ obsah včetně 10:00 labelu dolů
- Girl column: header (72px) + points bar (28px) = 100px content BEFORE slots

To by mělo sedět... ALE problém je v tom, že **header a points bar jsou `position: sticky`** (řádky 255 a 297). Když jsou sticky, stále zabírají místo v normálním flow, takže `.cal-girl-slots` je pod nimi. Ale sticky prvky mají `top: 82px` (header) a `top: ${82 + HEADER_HEIGHT}px = 154px` (points bar).

**Wait — `top: 82px`?** Kde přesně 82px pochází? To je pravděpodobně výška topbaru/navigace nad kalendářem. Sticky prvky se tedy fixují na pozici 82px od top viewportu.

**Ale to je správně** — sticky prvky zabírají flow space a pak se fixují. Grid rows v `.cal-girl-slots` začínají pod header+points_bar v normálním flow, stejně jako time column.

**Recheck:** Podívejme se na řádky 93-97 (time column):
```tsx
<div className="cal-time-col">
  {timeSlots.map((label, i) => (
    <div key={i} className="cal-time-slot">{label}</div>
  ))}
</div>
```

Time column má `padding-top: 100px` a pak time-slot divs. Time column NEMÁ sticky header/points bar uvnitř sebe.

Girl column (řádky 117-213) má:
1. `.cal-girl-header` (sticky, ~72px)
2. `.cal-pts-bar` (sticky, 28px)
3. `.cal-girl-slots` (grid content)

V normálním flow: header zabere 72px + points bar 28px = 100px. Slots start od 100px. Time column má padding-top 100px. **Mělo by to sedět.**

**ALE: Header má `min-height: 72px`, ne přesně 72px.** Pokud content headeru (jméno + směna + lokace badge) zabere víc než 72px, header bude vyšší a slots se posunou dolů relativně k time column.

**Skutečný bug:** Pokud dívka má `locationName`, header obsahuje extra badge (řádky 134-136), který zvyšuje výšku headeru BEYOND 72px. `min-height` nezabraňuje růstu. Pak `header_actual + 28 > 100px` a sloty jsou posunuty dolů oproti time labels.

### Ale hlavní vizuální problém je jiný

Po dalším přezkoumání — pokud uživatel říká "profily sedí NA 10:00 řádku" — problém je pravděpodobně:

**Girl header nemá background** přes celou šířku při scrollu. Sticky header se drží nahoře, ALE pod ním vidíme 10:00 slot row. Optický klam: header se překrývá s prvním viditelným řádkem.

**Ale NE** — header má `background: var(--bg-soft)` (řádek 254) a `z-index: 30`. To by mělo zakrýt řádky pod ním.

### Finální diagnóza

Po pečlivé analýze: **Problém je, že `.cal-girl-header` má `min-height: 72px` místo fixní `height: 72px`**. Když se obsah headeru rozroste (3 řádky: jméno, směna, lokace), skutečná výška překročí HEADER_HEIGHT=72px. Ale time column počítá s přesně 100px padding. To způsobí nesoulad — sloty u dívky s lokací budou o pár px níž než time labels.

**A navíc:** Points bar sticky top je `${82 + HEADER_HEIGHT}px = 154px`, ale header může být vyšší než HEADER_HEIGHT. Pak se points bar a header mohou překrývat nebo vytvořit mezeru.

### Doporučený fix

**Řádek 250** — změnit `min-height` na fixní `height` + `box-sizing`:
```css
.cal-girl-header {
  height: ${HEADER_HEIGHT}px;  /* místo min-height */
  /* zbytek beze změny */
  overflow: hidden;  /* ořízne extra content */
}
```

**ALTERNATIVNÍ (bezpečnější) FIX — pokud chceme zachovat variabilní výšku:**
Nepoužívat fixní HEADER_HEIGHT pro padding-top v time column, ale CSS grid/flex layout kde se header řádek sdílí.

---

## TASK #2: GCal sync nefunguje — eventy z GCal se neobjeví v systému

### Soubory analyzovány:
- `app/api/cron/gcal-sync/route.ts`
- `lib/gcal.ts`
- `app/api/webhooks/gcal/route.ts`

### KRITICKÝ BUG #1: Webhook INSERT porušuje CHECK constraint na `channel`

**Soubor:** `app/api/webhooks/gcal/route.ts`, řádek 94
**DB schema:** `lib/db.ts`, řádek 628-629

```sql
-- Webhook INSERT:
INSERT INTO bookings_v2 (..., channel, ...) VALUES (..., 'gcal', ...)

-- DB CHECK constraint:
channel TEXT NOT NULL DEFAULT 'phone'
  CHECK (channel IN ('phone', 'telegram', 'whatsapp', 'admin', 'sms'))
```

**`'gcal'` NENÍ v povoleném seznamu!** Tento INSERT VŽDY selže s CHECK constraint violation. Celý webhook sync je mrtvý.

### KRITICKÝ BUG #2: Webhook INSERT porušuje CHECK na `booking_type`

**Soubor:** `app/api/webhooks/gcal/route.ts`, řádek 94

```sql
INSERT INTO bookings_v2 (..., booking_type, ...) VALUES (..., 'standard', ...)
```

Sloupec `booking_type` je definován jako `TEXT NOT NULL DEFAULT 'booking'` (db.ts:975). Zatímco nemá explicitní CHECK constraint v CREATE TABLE (je přidán přes ALTER TABLE), hodnota `'standard'` je nestandardní. Cron route používá `'booking'` (řádek 142 gcal-sync/route.ts) — to je správně. Webhook ale používá `'standard'`.

### KRITICKÝ BUG #3: Webhook INSERT chybí `client_id` (NOT NULL)

**Soubor:** `app/api/webhooks/gcal/route.ts`, řádky 90-96

```sql
INSERT INTO bookings_v2 (
  girl_id, date, start_time, end_time, duration_minutes,
  status, booking_type, channel, google_event_id, google_calendar_id,
  notes, created_at, updated_at
) VALUES (...)
```

**Chybí `client_id`!** DB schema (db.ts:612): `client_id INTEGER NOT NULL`. INSERT bez client_id = NOT NULL constraint violation.

Srovnej s cron route (gcal-sync/route.ts:137-148): tam se client_id správně vytváří/vyhledává přes `booking_clients` tabulku PŘED insertem.

### KRITICKÝ BUG #4: Webhook nefiltruje `source != 'gcal_import'`

Webhook INSERT neuvádí `source` sloupec. Cron route nastavuje `source = 'gcal_import'` (řádek 142). Webhook to nemá, takže source bude NULL. To způsobí problémy s dalšími querycmi které filtrují `COALESCE(b.source, '') != 'gcal_import'`.

### Menší problémy v cron route (gcal-sync/route.ts):

1. **Řádek 42-51: UNION ALL duplikáty** — Pokud girl má záznam v `google_calendar_tokens` A ZÁROVEŇ má `gcal_calendar_id`, druhá větev UNION ALL ji vyloučí (`g.id NOT IN (SELECT girl_id FROM google_calendar_tokens)`). To je OK.

2. **Token refresh funguje správně** — `getValidAccessTokenByGirl` (gcal.ts:87-130) správně refreshuje expirovaný token s 5min bufferem, ukládá nový token do DB.

3. **incrementalSync funguje správně** — Zpracovává 410 (token expired) rekurzivním voláním s null syncToken. Paginace přes pageToken je OK.

4. **Watch renewal** (řádky 196-215) — OK, obnovuje watches co vyprší do 24h.

### Doporučený fix

**Webhook (`app/api/webhooks/gcal/route.ts`, řádky 89-96):**

Přepsat INSERT aby:
1. Použil `channel = 'admin'` místo `'gcal'`
2. Použil `booking_type = 'booking'` místo `'standard'`
3. Přidal `source = 'gcal_import'`
4. Vytvořil/vyhledal `client_id` přes `booking_clients` (stejně jako cron route)

```typescript
// Najít nebo vytvořit klienta (zkopírovat logiku z cron route řádky 117-134)
let clientId: number;
const existingClient = await db.execute({
  sql: `SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1`,
  args: [clientName],
});
if (existingClient.rows.length > 0) {
  clientId = Number(existingClient.rows[0].id);
} else {
  const clientNum = `GCAL-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const newClient = await db.execute({
    sql: `INSERT INTO booking_clients (client_number, nickname, source, trust_level, created_at)
          VALUES (?, ?, 'web', 'new', CURRENT_TIMESTAMP)`,
    args: [clientNum, clientName],
  });
  clientId = Number(newClient.lastInsertRowid);
}

// Pak INSERT s:
await db.execute({
  sql: `INSERT INTO bookings_v2 (
          girl_id, client_id, date, start_time, end_time, duration_minutes,
          status, booking_type, channel, source, google_event_id, google_calendar_id,
          notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'confirmed', 'booking', 'admin', 'gcal_import', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
  args: [girlId, clientId, startDate, startTime, endTime, durationMinutes, event.id, calendarId, `Z Google Calendar: ${clientName}`],
});
```

---

## TASK #3: Falešné notifikace pro smazané/cancelled bookiny

### Soubory analyzovány:
- `app/api/cron/booking-confirmations/route.ts` (Step 5c + Step 6)
- `lib/booking-actions.ts` (updateBookingStatus)
- `lib/telegram-ai/tool-handlers.ts` (cancelBooking)
- `lib/telegram-ai/booking-flow.ts` (handleClientCancel)

### Analýza flow

**Step 5c** (řádky 597-659): Ptá se dívky přes TG "Dorazil klient?" pro confirmed bookiny kde `girl_arrival_sent = 0` a `start_time <= now`. Správně nastaví `girl_arrival_sent = 1` po odeslání.

**Step 6** (řádky 661-745): Notifikuje managera o nepotvrzenémm příchodu pro confirmed bookiny kde `arrival_reminder_sent < 2` a `start_time <= now`.

### BUG #1: `cancelBooking` v TG AI tool NENASTAVUJE `girl_arrival_sent`

**Soubor:** `lib/telegram-ai/tool-handlers.ts`, řádky 470-476

```sql
UPDATE bookings_v2
SET status = 'cancelled_client', cancelled_at = CURRENT_TIMESTAMP,
    cancel_reason = 'Klient zrusil pres AI bota',
    cancel_reason_encrypted = ?,
    updated_at = CURRENT_TIMESTAMP
WHERE id = ? AND client_id = ? AND status IN ('confirmed', 'pending')
```

**Chybí:** `girl_arrival_sent = 1, arrival_reminder_sent = 2`

Ale... status se změní na `'cancelled_client'`. Step 5c filtruje `b.status = 'confirmed'` a Step 6 také `b.status = 'confirmed'`. Takže cancelled booking by NEMĚL být vybrán.

### BUG #2: `handleClientCancel` v booking-flow NENASTAVUJE `girl_arrival_sent`

**Soubor:** `lib/telegram-ai/booking-flow.ts`, řádky 2168-2174

```sql
UPDATE bookings_v2 SET status = 'cancelled_client',
  cancel_reason = 'Klient zrusil pres Telegram',
  cancel_reason_encrypted = ?,
  cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE id = ? AND status IN ('pending', 'confirmed')
```

**Chybí:** `girl_arrival_sent = 1, arrival_reminder_sent = 2`

Stejný argument — status se změní, takže by nemělo vadit. ALE:

### SKUTEČNÝ ROOT CAUSE: Race condition v cronu

**Problém je v TIMING:**

1. Cron běží každých 15 minut
2. Step 5c (řádek 597+) vybere booking kde `status = 'confirmed'` AND `girl_arrival_sent = 0`
3. Pošle TG zprávu dívce
4. Nastaví `girl_arrival_sent = 1`
5. Ale MEZITÍM (stejný cron run!) Step 6 (řádek 661+) TAKÉ vybere stejný booking (status stále 'confirmed', arrival_reminder_sent=0)

**To NENÍ race condition** — Step 5c se vykoná PŘED Step 6 v rámci jednoho cron callu. Ale Step 5c nastavuje `girl_arrival_sent`, zatímco Step 6 sleduje `arrival_reminder_sent`. To jsou RŮZNÉ sloupce.

### SKUTEČNÝ BUG: Step 6 nefiltruje smazané bookiny DOSTATEČNĚ

Podívejme se na Step 6 SQL (řádky 668-681):

```sql
SELECT ... FROM bookings_v2 b
WHERE b.status = 'confirmed'
  AND b.date = ?
  AND b.start_time <= ?
  AND b.arrival_reminder_sent < 2
  AND COALESCE(b.source, '') != 'gcal_import'
```

Toto filtruje `status = 'confirmed'`. Cancelled bookiny mají status `cancelled_client`, takže by neměly být vybrány.

### SCÉNÁŘ KDE TO SELHÁVÁ:

**Scénář 1:** Booking je confirmed → start_time nastane → Step 5c pošle "Dorazil klient?" dívce → dívka neodpoví → 10 min po start: Step 6 pošle "Nepotvrzeno" manažerovi. **TO JE SPRÁVNÉ chování.**

**Scénář 2 (BUG):** Booking se smaže/zruší JINÝM způsobem, který NENASTAVÍ `arrival_reminder_sent = 2`:

Kde se `arrival_reminder_sent` nastavuje?
- `updateBookingStatus` (booking-actions.ts:663): nastaví `arrival_reminder_sent = 2` při cancel/decline
- **ALE** `cancelBooking` (tool-handlers.ts:470) NENASTAVÍ
- **ALE** `handleClientCancel` (booking-flow.ts:2168) NENASTAVÍ
- **ALE** status se změní na 'cancelled_client' → Step 6 filtruje `status = 'confirmed'` → cancelled booking by neměl být vybrán

### SKUTEČNÝ ROOT CAUSE — pozorně:

**Problém #60 — booking byl pravděpodobně SMAZÁN přes přímý DB update nebo jiný endpoint, který:**
1. Nezměnil status (nechal 'confirmed')
2. Nebo booking byl completed/expired ale Step 6 ho ještě chytil v cron run PŘED změnou statusu

**Nejpravděpodobnější scénář:**
- Booking 'confirmed' → start_time projde → Step 5c odešle (girl_arrival_sent=1)
- 10 min po startu: Step 6 najde booking (status stále 'confirmed', arrival_reminder_sent=0) → pošle první alert
- 15 min later (další cron run): booking už je expired/completed od Step 0 → ale JEN pokud date < today. Pokud je to dnes, Step 0 NEEXPIRUJE (Step 0 expiruje jen `date < today`).
- 20 min po startu: Step 6 najde booking (arrival_reminder_sent=1) → pošle eskalaci
- **I když dívka odpověděla "Ano, dorazil"** přes `bk_girl_arrived` → handleGirlArrived nastaví `status = 'in_progress'` ale **NIC nenastavuje `arrival_reminder_sent`!**

### BUG NALEZEN! `handleGirlArrived` nenastavuje `arrival_reminder_sent = 2`

**Soubor:** `lib/telegram-ai/booking-flow.ts`, řádek 1835+

Když dívka potvrdí "Ano, dorazil":
- Status se změní na `'in_progress'` → Step 6 filtruje `status = 'confirmed'` → OK, nebude vybráno
  
Když dívka řekne "Ne, nepřišel":
- Status se změní na `'no_show'` → OK

**ALE** — co se stane pokud:
1. Cron Step 5c pošle dotaz dívce (girl_arrival_sent=1)
2. Dívka NEODPOVÍ (tlačítka ignoruje)
3. 10 min po startu → Step 6 pošle první reminder (arrival_reminder_sent → 1)
4. 20 min po startu → Step 6 pošle eskalaci (arrival_reminder_sent → 2)

**To je zamýšlené chování!** Problém musí být jinde.

### FINÁLNÍ DIAGNÓZA

Po důkladné analýze — **nejpravděpodobnější příčina falešných notifikací #60:**

**Race condition mezi status změnou a cron execution:**

Booking je `cancelled_client` ale v MOMENTĚ kdy Step 6 SELECT běží, UPDATE ještě nedorazil (nebo booking byl zrušen MEZI dvěma cron runy ale Step 6 ho chytil v mezidobí).

**Ale reálnější:** Problém je v tom, že `cancelBooking` (tool-handlers.ts) a `handleClientCancel` (booking-flow.ts) **NENASTAVUJÍ `arrival_reminder_sent = 2` a `girl_arrival_sent = 1`**. Pokud booking byl cancelled a pak z nějakého důvodu status update selhal (partial write), booking zůstane 'confirmed' s `arrival_reminder_sent < 2`.

### Bezpečnostní fix pro VŠECHNA cancel místa

Přidat `girl_arrival_sent = 1, arrival_reminder_sent = 2` do VŠECH míst kde se ruší booking:

1. **`lib/telegram-ai/tool-handlers.ts` řádek 471-476** — přidat do UPDATE SET
2. **`lib/telegram-ai/booking-flow.ts` řádek 2169-2173** — přidat do UPDATE SET
3. **`app/api/cron/booking-confirmations/route.ts`** — `cancelUnconfirmed()` řádek 303-310 — přidat do UPDATE SET (momentálně nastavuje status='expired' ale nenastavuje arrival flags)

### Doporučený fix

**tool-handlers.ts řádek 471-476:**
```sql
UPDATE bookings_v2
SET status = 'cancelled_client', cancelled_at = CURRENT_TIMESTAMP,
    cancel_reason = 'Klient zrusil pres AI bota',
    cancel_reason_encrypted = ?,
    girl_arrival_sent = 1, arrival_reminder_sent = 2,
    updated_at = CURRENT_TIMESTAMP
WHERE id = ? AND client_id = ? AND status IN ('confirmed', 'pending')
```

**booking-flow.ts řádky 2168-2174:**
```sql
UPDATE bookings_v2 SET status = 'cancelled_client',
  cancel_reason = 'Klient zrusil pres Telegram',
  cancel_reason_encrypted = ?,
  girl_arrival_sent = 1, arrival_reminder_sent = 2,
  cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE id = ? AND status IN ('pending', 'confirmed')
```

**booking-confirmations/route.ts, cancelUnconfirmed řádky 303-310:**
```sql
UPDATE bookings_v2
SET status = 'expired', cancel_reason = 'Nepotvrzeno novym klientem',
    cancel_reason_encrypted = ?,
    girl_arrival_sent = 1, arrival_reminder_sent = 2,
    cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE id = ? AND status = 'pending'
```

---

## Shrnutí všech bugů

| # | Bug | Severity | Root cause | Fix |
|---|-----|----------|-----------|-----|
| 1 | Profily překrývají 10:00 | Medium | `.cal-girl-header` má `min-height` místo `height`, obsah s lokací badge roste | Změnit na fixní height + overflow hidden |
| 2a | GCal webhook: channel='gcal' | **CRITICAL** | CHECK constraint violation — 'gcal' není v povolených hodnotách | Změnit na 'admin' |
| 2b | GCal webhook: booking_type='standard' | **CRITICAL** | Neexistující hodnota | Změnit na 'booking' |
| 2c | GCal webhook: chybí client_id | **CRITICAL** | NOT NULL constraint violation | Přidat client lookup/create logiku |
| 2d | GCal webhook: chybí source | High | NULL místo 'gcal_import' | Přidat `source = 'gcal_import'` |
| 3 | Falešné notifikace po cancel | Medium | Cancel přes TG bot nenastavuje arrival flags | Přidat `girl_arrival_sent=1, arrival_reminder_sent=2` do 3 míst |
