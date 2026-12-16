# TASK: BUG — Rezervace z TG bota se neobjeví v Google Calendar

## Popis bugu

Rezervace vytvořená přes Telegram bota se neobjeví v Google Calendaru dívky. Event buď není vytvořen vůbec, nebo je vytvořen na **špatném kalendáři**.

## Analýza

### Jak funguje GCal push

1. TG bot vytvoří booking (`booking-flow.ts:689`)
2. Zavolá `pushBookingToGCal(...)` s `.catch(() => {})` (řádek 817-825)
3. `pushBookingToGCal` (`gcal.ts:544`):
   - Zavolá `getValidAccessTokenByGirl(girlId)` → získá OAuth token
   - Zavolá `createCalendarEvent(accessToken, {...})` **bez calendarId** → default = `'primary'`
   - Uloží `google_event_id` do bookings_v2

### ROOT CAUSE: pushBookingToGCal nepoužívá per-girl calendarId

**`pushBookingToGCal`** (`gcal.ts:561`) volá:
```ts
const eventId = await createCalendarEvent(accessToken, {
  summary: `Rezervace: ${params.clientNickname}`,
  ...
});
// calendarId NOT passed → defaults to 'primary'
```

**`createCalendarEvent`** (`gcal.ts:307`) má:
```ts
export async function createCalendarEvent(
  accessToken: string,
  params: {...},
  calendarId: string = 'primary',  // <-- default!
): Promise<string> {
```

**ALE** Studio kalendář (`app/[locale]/studio/kalendar/page.tsx:133`) čte eventy z per-girl kalendáře:
```ts
gcalEvents = await getUpcomingEvents(token, String(gcalToken.calendar_id));
```

Kde `gcalToken.calendar_id` pochází z `google_calendar_tokens.calendar_id`.

**Výsledek:** Event se vytvoří na `'primary'` kalendáři, ale Studio ho čte z `gcalToken.calendar_id`. Pokud jsou to různé kalendáře → event se nezobrazí.

Existuje funkce `getGirlCalendarId()` (`gcal.ts:131`) která vrací správný calendarId — ale **nikde v celém codebase se nevolá** (dead code).

### Problém 2: Tichý catch swallows errors

```ts
pushBookingToGCal({...}).catch(() => {});  // line 825
```

Pokud:
- Girl nemá token → `getValidAccessTokenByGirl` vrátí `null` → funkce vrátí `null` (silent)
- Token je expired a refresh selže → catch vrátí `null` (silent)
- API call selže (401, 403, 500) → catch loguje error ale vnější catch ho spolkne (silent)

**Žádný z těchto failure modů** nenotifikuje admina ani nenastavuje flag na bookings_v2.

### Problém 3: removeBookingFromGCal má stejný bug

`removeBookingFromGCal` (`gcal.ts:584`) také nepoužívá per-girl calendarId:
```ts
await deleteCalendarEvent(accessToken, eventId);
// calendarId NOT passed → 'primary'
```

Pokud event byl vytvořen na jiném kalendáři než 'primary', delete selže (event not found on primary).

### Diagram flow

```
TG Bot booking
  → pushBookingToGCal(girlId=42)
    → getValidAccessTokenByGirl(42)
      → Check google_calendar_tokens WHERE girl_id=42
        → Token found? Use it.
        → No token? Check girls.gcal_calendar_id
          → Has gcal_calendar_id? Use shared token.
          → No gcal_calendar_id? Return null → NO EVENT CREATED.
    → createCalendarEvent(token, event) ← NO calendarId!
      → POST /calendars/primary/events ← WRONG CALENDAR!

Studio kalendář view
  → getUpcomingEvents(token, calendar_id) ← CORRECT calendar
    → GET /calendars/{per-girl-cal}/events
    → Returns events ONLY from per-girl calendar
    → Booking event (on 'primary') NOT SHOWN!
```

## Soubory k opravě

### 1. `lib/gcal.ts:544-580` — pushBookingToGCal

**Problém:** Nepoužívá per-girl calendarId.

**Fix:**
```ts
export async function pushBookingToGCal(params: {
  girlId: number;
  bookingId: number;
  clientNickname: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  locationName?: string;
}): Promise<string | null> {
  const accessToken = await getValidAccessTokenByGirl(params.girlId);
  if (!accessToken) return null;

  // USE per-girl calendar ID instead of 'primary'
  const calendarId = await getGirlCalendarId(params.girlId);

  try {
    const startDT = `${params.date}T${params.startTime}:00`;
    const endDT = `${params.date}T${params.endTime}:00`;

    const eventId = await createCalendarEvent(accessToken, {
      summary: `Rezervace: ${params.clientNickname}`,
      description: `Booking #${params.bookingId}\n${params.durationMinutes} min\nVytvořeno přes LovelyGirls`,
      startDateTime: startDT,
      endDateTime: endDT,
      location: params.locationName,
    }, calendarId);  // <-- PASS calendarId

    // Save google_event_id AND calendar_id to booking for correct deletion later
    await db.execute({
      sql: `UPDATE bookings_v2 SET google_event_id = ?, google_calendar_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [eventId, calendarId, params.bookingId],
    });

    return eventId;
  } catch (e) {
    console.error(`[gcal] Push booking #${params.bookingId} to GCal failed:`, e);
    return null;
  }
}
```

### 2. `lib/gcal.ts:584-606` — removeBookingFromGCal

**Problém:** Nepoužívá per-girl calendarId (smaže z 'primary' místo skutečného kalendáře).

**Fix:** Uložit `google_calendar_id` při vytvoření eventu a použít při mazání:
```ts
export async function removeBookingFromGCal(bookingId: number): Promise<void> {
  const result = await db.execute({
    sql: `SELECT b.girl_id, b.google_event_id, b.google_calendar_id
          FROM bookings_v2 b WHERE b.id = ? AND b.google_event_id IS NOT NULL`,
    args: [bookingId],
  });

  if (result.rows.length === 0) return;

  const girlId = Number(result.rows[0].girl_id);
  const eventId = String(result.rows[0].google_event_id);
  // Use stored calendar_id, fallback to per-girl lookup, then 'primary'
  const calendarId = result.rows[0].google_calendar_id
    ? String(result.rows[0].google_calendar_id)
    : await getGirlCalendarId(girlId);
  const accessToken = await getValidAccessTokenByGirl(girlId);
  if (!accessToken) return;

  try {
    await deleteCalendarEvent(accessToken, eventId, calendarId);
    await db.execute({
      sql: `UPDATE bookings_v2 SET google_event_id = NULL, google_calendar_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [bookingId],
    });
  } catch (e) {
    console.error(`[gcal] Remove booking #${bookingId} from GCal failed:`, e);
  }
}
```

### 3. Schema: Přidat `google_calendar_id` sloupec do bookings_v2

**Nový migration v `lib/db.ts`:**
```sql
ALTER TABLE bookings_v2 ADD COLUMN google_calendar_id TEXT;
```

Toto umožní uložit na který kalendář byl event pushnut, aby removeBookingFromGCal věděl odkud ho smazat.

### 4. `lib/telegram-ai/booking-flow.ts:825` — Lepší error handling (nice to have)

Místo:
```ts
pushBookingToGCal({...}).catch(() => {});
```
Logovat chybu:
```ts
pushBookingToGCal({...}).catch((e) => {
  console.error(`[booking-flow] GCal push failed for booking ${bookingId}:`, e);
});
```

## Priorita oprav

1. **KRITICKÁ:** `pushBookingToGCal` — přidat `getGirlCalendarId()` a předat calendarId (hlavní příčina)
2. **KRITICKÁ:** `removeBookingFromGCal` — použít uloženou calendarId
3. **STŘEDNÍ:** Schema migration — přidat `google_calendar_id` do bookings_v2
4. **NÍZKÁ:** Lepší error handling (logging místo silent catch)

## Existující events fix

Po deployi opravy je potřeba ověřit, jestli existují bookings_v2 záznamy s `google_event_id` nastaveným, které byly pushnuty na špatný kalendář. Tyto eventy existují na 'primary' kalendáři a měly by být přesunuty na per-girl kalendář. Lze napsat one-off migration script.
