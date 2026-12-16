# TASK #9: GCal oboustranný sync — FINÁLNÍ PLÁN

## Cíl
1. Nová rezervace v systému → event v Google Calendar dívky
2. GCal event dívky → blokuje slot při checkAvailability

---

## Existující infrastruktura (co už v kódu je)

| Funkce | Soubor | Co dělá |
|--------|--------|---------|
| `createCalendarEvent(token, params, calendarId='primary')` | gcal.ts:307 | Vytvoří GCal event |
| `getUpcomingEvents(token, calendarId='primary', days=14)` | gcal.ts:255 | Načte eventy z GCal |
| `getGirlCalendarId(girlId)` | gcal.ts:131 | Vrátí per-girl calendarId — **NIKDE SE NEVOLÁ (dead code)** |
| `getValidAccessTokenByGirl(girlId)` | gcal.ts:87 | OAuth token (per-girl nebo shared) |
| `pushBookingToGCal(params)` | gcal.ts:544 | Push booking do GCal — **BUG: nepoužívá calendarId** |
| `incrementalSync(token, syncToken, calendarId='primary')` | gcal.ts:415 | Incremental sync |
| Cron `/api/cron/gcal-sync` | route.ts | Každých 15 min sync — **BUG: neposílá calendarId** |
| Webhook `/api/webhooks/gcal` | route.ts | Real-time push — **BUG: neposílá calendarId** |

## Kde se vytvářejí bookings (všechny cesty)

| Cesta | Soubor | Řádek | Volá pushBookingToGCal? |
|-------|--------|-------|------------------------|
| TG bot | lib/telegram-ai/booking-flow.ts | 689 (INSERT), 817 (GCal push) | ANO ale s bugem |
| STUDIOFLOW web | lib/booking-actions.ts | 395 (INSERT), 456 (GCal push) | ANO ale s bugem |
| GCal sync (cron/webhook) | api/cron/gcal-sync + api/webhooks/gcal | 93/88 (INSERT) | N/A (je to FROM GCal) |

---

## SMĚR 1: Systém → GCal

### Co opravit: `lib/gcal.ts:544-580` (pushBookingToGCal)

Aktuální kód (řádek 561):
```ts
const eventId = await createCalendarEvent(accessToken, {
  summary: `Rezervace: ${params.clientNickname}`,
  ...
});
// calendarId CHYBÍ → jde na 'primary'
```

**FIX — přidat 2 řádky:**
```ts
// PŘIDAT po řádku 554:
const calendarId = await getGirlCalendarId(params.girlId);

// ZMĚNIT řádek 561 — přidat 3. argument:
const eventId = await createCalendarEvent(accessToken, {
  summary: `Rezervace: ${params.clientNickname}`,
  description: `Booking #${params.bookingId}\n${params.durationMinutes} min\nVytvořeno přes LovelyGirls`,
  startDateTime: startDT,
  endDateTime: endDT,
  location: params.locationName,
}, calendarId);  // ← PŘIDAT
```

### Co opravit: `lib/gcal.ts:584-606` (removeBookingFromGCal)

Stejný pattern — přidat calendarId:
```ts
// PŘIDAT po řádku 592:
const calendarId = await getGirlCalendarId(girlId);

// ZMĚNIT řádek 598:
await deleteCalendarEvent(accessToken, eventId, calendarId);  // ← PŘIDAT 3. arg
```

---

## SMĚR 2: GCal → Systém (checkAvailability)

### Co opravit: `lib/telegram-ai/booking-flow.ts:2312-2349` (getAvailableSlots)

Aktuální kód načítá blocked ranges z bookings_v2 + drafts + locks. Přidat live GCal fetch.

**FIX — po řádku 2340 (po locksResult) přidat:**
```ts
// Live GCal check — eventy které ještě nejsou v bookings_v2
let gcalRanges: Array<{ start: number; end: number }> = [];
try {
  const { getValidAccessTokenByGirl, getGirlCalendarId, getUpcomingEvents } = await import('../gcal');
  const token = await getValidAccessTokenByGirl(girlId);
  if (token) {
    const calId = await getGirlCalendarId(girlId);
    const events = await getUpcomingEvents(token, calId, 1);
    const knownIds = new Set(
      bookingsResult.rows.filter(r => r.google_event_id).map(r => String(r.google_event_id))
    );
    for (const ev of events) {
      if (ev.allDay || knownIds.has(ev.id)) continue;
      if (ev.start.substring(0, 10) !== date) continue;
      const [sh, sm] = ev.start.substring(11, 16).split(':').map(Number);
      const [eh, em] = ev.end.substring(11, 16).split(':').map(Number);
      gcalRanges.push({ start: sh * 60 + sm, end: eh * 60 + em });
    }
  }
} catch (e) {
  console.error(`[booking-flow] GCal live check failed for girl ${girlId}:`, e);
}
```

**A na řádku 2342 rozšířit blockedRanges:**
```ts
// BYLO:
const blockedRanges = [...bookingsResult.rows, ...draftsResult.rows, ...locksResult.rows].map(row => { ... });

// PŘIDAT za to:
blockedRanges.push(...gcalRanges);
```

**POZOR:** Na řádku 2323 přidat `google_event_id` do SELECT:
```sql
SELECT start_time, end_time, google_event_id FROM bookings_v2 ...
```

### Co opravit: `lib/booking-actions.ts:243-256` (STUDIOFLOW getAvailableSlots)

Stejný pattern jako TG bot — přidat live GCal fetch po načtení bookings/drafts/locks (řádek 256). Přidat `google_event_id` do bookings SELECT (řádek 245).

### Co opravit: Cron + Webhook (fix calendarId)

**`app/api/cron/gcal-sync/route.ts:47`:**
```ts
// BYLO:
const result = await incrementalSync(accessToken, syncToken);

// MÁ BÝT — načíst calendarId:
const calId = await getGirlCalendarId(girlId);
const result = await incrementalSync(accessToken, syncToken, calId);
```

Plus rozšířit cron query (řádek 29-36) o dívky s `girls.gcal_calendar_id` (shared account).

**`app/api/webhooks/gcal/route.ts:45`:**
```ts
// BYLO:
const result = await incrementalSync(accessToken, syncToken);

// MÁ BÝT:
const { getGirlCalendarId } = await import('@/lib/gcal');
const calId = await getGirlCalendarId(girlId);
const result = await incrementalSync(accessToken, syncToken, calId);
```

---

## Shrnutí souborů k editaci

| # | Soubor | Změna | Složitost |
|---|--------|-------|-----------|
| 1 | `lib/gcal.ts:554,561` | pushBookingToGCal — přidat calendarId | 2 řádky |
| 2 | `lib/gcal.ts:592,598` | removeBookingFromGCal — přidat calendarId | 2 řádky |
| 3 | `lib/telegram-ai/booking-flow.ts:2323,2340-2342` | getAvailableSlots — live GCal check | ~25 řádků |
| 4 | `lib/booking-actions.ts:243-256` | STUDIOFLOW getAvailableSlots — live GCal check | ~25 řádků |
| 5 | `app/api/cron/gcal-sync/route.ts:29-47` | calendarId + shared account query | ~10 řádků |
| 6 | `app/api/webhooks/gcal/route.ts:45` | calendarId | 3 řádky |
