# TASK: GCal oboustranný sync — prostě ať to funguje

## Popis problému

Uživatel vytvořil přes TG bot rezervaci na Katy ve 21:00, ale v Google Calendar byl event 20:15-21:15. Systém kolizi neviděl, protože GCal event nebyl synchronizován do bookings_v2.

## Současný stav GCal sync

### Infrastruktura EXISTUJE, ale nefunguje správně

**System → GCal (push):**
- `pushBookingToGCal` (gcal.ts:544) — push booking do GCal po vytvoření
- BUG: nepoužívá per-girl calendarId (default 'primary') — viz TASK-gcal-sync-plan.md

**GCal → System (pull):**
- **Cron** (`app/api/cron/gcal-sync/route.ts`) — každých 15 min, incrementalSync
- **Webhook** (`app/api/webhooks/gcal/route.ts`) — real-time push notifications od Google

Obojí vytváří `bookings_v2` záznamy s `channel = 'gcal'` a `google_event_id`.

### Proč sync nefunguje — 4 bugy

#### BUG 1: Cron i webhook synchují z `'primary'` místo per-girl kalendáře

**Cron** (gcal-sync/route.ts:47):
```ts
const result = await incrementalSync(accessToken, syncToken);
// NO calendarId → defaults to 'primary'
```

**Webhook** (webhooks/gcal/route.ts:45):
```ts
const result = await incrementalSync(accessToken, syncToken);
// NO calendarId → defaults to 'primary'
```

ALE `watchCalendar` v assign flow (api/gcal/assign/route.ts:34) nastavuje watch na **správný** per-girl calendar:
```ts
watchCalendar(shared.token, girlId, calendarId);
```

Takže Google posílá webhook když se změní per-girl kalendář, ale webhook handler synchuje z `'primary'` → nenajde nové eventy.

**Fix:** Předat správný calendarId do `incrementalSync`.

#### BUG 2: Cron nesynchuje dívky s shared account (gcal_calendar_id)

Cron query (gcal-sync/route.ts:29-36):
```sql
SELECT gct.girl_id, g.name AS girl_name, gss.sync_token
FROM google_calendar_tokens gct
JOIN girls g ON g.id = gct.girl_id AND g.status = 'active'
LEFT JOIN gcal_sync_state gss ON gss.girl_id = gct.girl_id
```

Toto najde jen dívky v `google_calendar_tokens` (per-girl OAuth). Dívky které používají **shared account** (mají `girls.gcal_calendar_id` nastavené ale nemají vlastní token) jsou **vynechány**.

**Fix:** Rozšířit query o druhou větev:
```sql
-- Per-girl tokens
SELECT gct.girl_id, g.name, gss.sync_token, gct.calendar_id AS cal_id
FROM google_calendar_tokens gct
JOIN girls g ON g.id = gct.girl_id AND g.status = 'active'
LEFT JOIN gcal_sync_state gss ON gss.girl_id = gct.girl_id

UNION ALL

-- Shared account (gcal_calendar_id on girls)
SELECT g.id AS girl_id, g.name, gss.sync_token, g.gcal_calendar_id AS cal_id
FROM girls g
LEFT JOIN gcal_sync_state gss ON gss.girl_id = g.id
WHERE g.gcal_calendar_id IS NOT NULL AND g.status = 'active'
  AND g.id NOT IN (SELECT girl_id FROM google_calendar_tokens)
```

#### BUG 3: Webhook handler nezná calendarId dívky

Webhook handler (webhooks/gcal/route.ts:28):
```ts
const girlId = Number(match[1]);
// ... pak volá incrementalSync bez calendarId
```

Má girlId ale neví na jakém kalendáři má synchovat.

**Fix:** Načíst calendarId z `gcal_sync_state` nebo `girls.gcal_calendar_id` / `google_calendar_tokens.calendar_id` a předat do `incrementalSync`.

#### BUG 4: Race condition — TG bot checkAvailability nevidí čerstvé GCal eventy

I pokud sync funguje správně, cron běží každých 15 min. Pokud je event v GCal přidán 5 minut před rezervací, cron ho ještě nesynchoval.

Webhook by měl být realtime, ALE:
- Webhook nefunguje kvůli BUG 1 a 3
- Google webhook delivery má latenci (1-30s typicky)
- Pokud webhook selže/zpozdí se, event nebude v bookings_v2 když TG bot kontroluje dostupnost

**Řešení:** Přidat "live GCal check" do `getAvailableSlots` jako fallback.

## Navrhované řešení

### Varianta A: Fix sync + live GCal check (DOPORUČENO)

**Krok 1: Fix stávající sync (KRITICKÉ)**

1. **gcal-sync/route.ts** — přidat calendarId do incrementalSync volání + rozšířit query o shared account dívky
2. **webhooks/gcal/route.ts** — načíst calendarId a předat do incrementalSync
3. **gcal.ts:pushBookingToGCal** — přidat getGirlCalendarId (z TASK-gcal-sync-plan.md)

**Krok 2: Live GCal check v getAvailableSlots (STŘEDNÍ)**

Přidat do `getAvailableSlots` (booking-flow.ts:2312) realtime kontrolu GCal jako pojistku:

```ts
export async function getAvailableSlots(girlId: number, date: string, durationMinutes?: number): Promise<string[]> {
  const calendarGirls = await getCalendarGirls(date);
  const girl = calendarGirls.find((g) => g.id === girlId);
  if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) return [];

  const config = await getGirlBookingConfig(girlId);

  // Get occupied slots from bookings + drafts + locks
  const [bookingsResult, draftsResult, locksResult] = await Promise.all([...]);

  // NOVĚ: Get GCal events directly (live check, catches events not yet synced)
  const gcalBlocks = await getGCalBlockedRanges(girlId, date);

  const blockedRanges = [
    ...bookingsResult.rows, ...draftsResult.rows, ...locksResult.rows
  ].map(row => { ... });

  // Merge GCal blocked ranges (deduplicate with existing bookings by google_event_id)
  blockedRanges.push(...gcalBlocks);

  return computeFreeSlots(girl.shiftStart, girl.shiftEnd, blockedRanges, config, date, durationMinutes);
}
```

Nová helper funkce:
```ts
async function getGCalBlockedRanges(girlId: number, date: string): Promise<Array<{ start: number; end: number }>> {
  try {
    const accessToken = await getValidAccessTokenByGirl(girlId);
    if (!accessToken) return [];

    const calendarId = await getGirlCalendarId(girlId);
    const events = await getUpcomingEvents(accessToken, calendarId, 1); // just 1 day

    // Filter to events on this date, excluding ones already in bookings_v2
    const existingGcalIds = await db.execute({
      sql: `SELECT google_event_id FROM bookings_v2
            WHERE girl_id = ? AND date = ? AND google_event_id IS NOT NULL
              AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')`,
      args: [girlId, date],
    });
    const knownIds = new Set(existingGcalIds.rows.map(r => String(r.google_event_id)));

    const ranges: Array<{ start: number; end: number }> = [];
    for (const event of events) {
      if (event.allDay) continue;
      if (knownIds.has(event.id)) continue; // Already in bookings_v2

      const eventDate = event.start.substring(0, 10);
      if (eventDate !== date) continue;

      const startTime = event.start.substring(11, 16);
      const endTime = event.end.substring(11, 16);
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      ranges.push({ start: sh * 60 + sm, end: eh * 60 + em });
    }
    return ranges;
  } catch (e) {
    console.error(`[booking-flow] GCal live check failed for girl ${girlId}:`, e);
    return []; // Fail open — don't block booking if GCal API is down
  }
}
```

**Výhody:**
- Sync fix = eventy se budou správně synchovat do bookings_v2
- Live check = pojistka pro race conditions (nový event přidaný minutu před booking)
- Fail open = pokud GCal API nefunguje, booking flow pokračuje (jen bez GCal dat)

**Nevýhody:**
- Live check přidá latenci (~200-500ms per GCal API call) do getAvailableSlots
- getAvailableSlots se volá často (slot offering, duration filtering atd.)

### Optimalizace latence

Pro snížení dopadu GCal API calls:
1. **Cache:** Per-girl GCal events cache na 60s (in-memory Map s TTL)
2. **Lazy load:** Volat GCal API jen pokud girl má `gcal_calendar_id` nebo `google_calendar_tokens` záznam
3. **Parallel:** Spustit GCal fetch paralelně s DB queries (Promise.all)

```ts
// Optimized: parallel fetch + 60s cache
const [bookingsResult, draftsResult, locksResult, gcalBlocks] = await Promise.all([
  db.execute({...}),  // bookings
  db.execute({...}),  // drafts
  db.execute({...}),  // locks
  getGCalBlockedRangesCached(girlId, date),  // GCal (cached 60s)
]);
```

## Soubory k opravě

| Soubor | Řádek | Co opravit | Priorita |
|--------|-------|-----------|----------|
| `app/api/cron/gcal-sync/route.ts` | 29-47 | Rozšířit query o shared-account dívky + předat calendarId do incrementalSync | KRITICKÁ |
| `app/api/webhooks/gcal/route.ts` | 32-45 | Načíst calendarId a předat do incrementalSync | KRITICKÁ |
| `lib/gcal.ts:544-580` | pushBookingToGCal | Přidat getGirlCalendarId (z předchozího plánu) | KRITICKÁ |
| `lib/gcal.ts:584-606` | removeBookingFromGCal | Přidat calendarId | KRITICKÁ |
| `lib/telegram-ai/booking-flow.ts:2312-2349` | getAvailableSlots | Přidat live GCal check | STŘEDNÍ |
| `lib/telegram-ai/booking-flow.ts:556-578` | confirmation check | Přidat break buffer (z TASK-tg-booking-collision-plan.md) | STŘEDNÍ |

## Implementační pořadí

1. Fix calendarId ve všech sync/push/delete operacích (cron, webhook, pushBookingToGCal, removeBookingFromGCal)
2. Přidat live GCal check do getAvailableSlots
3. Přidat live GCal check do confirmation conflict check (booking-flow.ts:556)
4. Přidat 60s cache pro GCal API calls

## Poznámka k předchozímu plánu

`TASK-tg-booking-collision-plan.md` analyzoval break buffer problém — ten je stále platný jako sekundární issue. Ale **hlavní příčina** kolize s Katy byla chybějící GCal→system sync, ne chybějící break buffer.

Oba fixy se musí implementovat:
- Break buffer fix → chrání proti kolizím mezi systémovými bookings
- GCal sync fix → chrání proti kolizím s externími GCal eventy
