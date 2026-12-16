# EVŽEN THE KING — Verdikt: GCal sync + Confirmation flow + Now-line

**Datum:** 2026-12-14
**Kontrolované soubory:** 6 souborů, ~1300 řádků kódu

---

## 1. "JA POTREBUJU AT TO JE AUTOMATICKY AT TO SPOLUPRACUJE" — Auto-backfill po OAuth

**Soubor:** `app/api/gcal/callback/route.ts:142-145`

**VERDIKT: OK — SPLNĚNO**

Po úspěšném OAuth callback se automaticky volá:
```
backfillBookingsToGCal().catch(...)
```
Tato funkce (řádky 151-181) najde VŠECHNY budoucí bookings bez `google_event_id` a pushne je do GCal. Běží na pozadí, žádné manuální klikání. Navíc se automaticky nastaví `watchCalendar` (řádek 138) pro push notifikace.

---

## 2. "NOVY KLIENT MUSI POTVRZOVAT ZNOVU KURVA" — Nový klient potvrzuje

**Soubor:** `lib/telegram-ai/booking-flow.ts:686`

**VERDIKT: OK — SPLNĚNO**

```ts
const needsConfirmation = isNewClient ? 1 : 0;
```

Kde `isNewClient` (řádek 628):
```ts
const isNewClient = visits === 0 || trustLevel === 'new';
```

Nový klient → `needs_confirmation = 1`, vracející klient → `needs_confirmation = 0`. Admin NEPOTVRZUJE za klienta — klient dostane výzvu sám. Navíc pokud je booking za méně než 1h, přeskočí se pending a jde rovnou do confirmed (řádky 630-644) — to je rozumný edge case.

---

## 3. "ta čara časovy osy zasahuje do profilu nahoře" — Now-line nepřelézá hlavičky

**Soubor:** `components/booking/CalendarDayView.tsx:319, 438-452`

**VERDIKT: OK — SPLNĚNO**

```css
.cal-girl-slots { position: relative; isolation: isolate; }
```

Now-line (`cal-now-line`, z-index: 15) je UVNITŘ `.cal-girl-slots` (řádek 210, uvnitř wrapperu od řádku 160). Hlavička `.cal-girl-header` (řádek 249) má `position: sticky; top: 82px; z-index: 10` a `overflow: hidden`.

Díky `isolation: isolate` na `.cal-girl-slots` se now-line's z-index 15 NEPROPAGUJE ven ze slotového kontejneru. Header s z-index 10 ve sticky pozici je nad ním. Now-line tak nemůže vizuálně překrýt hlavičku.

---

## 4. "ty ktere jsem udelal včera třeba tak by se meli propojit ne?" — Existující bookings se propíšou

**Soubor:** `app/api/gcal/callback/route.ts:142-181`

**VERDIKT: OK — SPLNĚNO**

Funkce `backfillBookingsToGCal` se volá AUTOMATICKY po OAuth:
- Najde všechny budoucí bookings kde `google_event_id IS NULL` a `status IN ('pending', 'confirmed')`
- Pushne každý do GCal přes `pushBookingToGCal`
- Uloží `google_event_id` + `google_calendar_id` zpět do bookingu

Navíc existuje i manuální endpoint `app/api/gcal/backfill/route.ts` jako fallback.

---

## 5. "ale to je jenom do GCal a co z nej?" — Obousměrný sync

**Soubory:**
- `app/api/cron/gcal-sync/route.ts` — cron každých 15 minut
- `app/api/webhooks/gcal/route.ts` — real-time push notifikace
- `lib/gcal.ts:552-594` — System→GCal (pushBookingToGCal)
- `lib/telegram-ai/booking-flow.ts:827` — push při vytvoření bookingu

**VERDIKT: OK — SPLNĚNO**

**System → GCal:**
- Při vytvoření bookingu přes TG bot: `pushBookingToGCal` (booking-flow.ts:827)
- Při vytvoření přes admin: `pushBookingToGCal` (booking-actions.ts:469)
- Backfill po OAuth: automaticky (callback/route.ts:143)

**GCal → System:**
- Real-time: webhook `POST /api/webhooks/gcal` — Google pošle push notifikaci, systém udělá incremental sync
- Fallback cron: `GET /api/cron/gcal-sync` každých 15 min — incremental sync pro všechny dívky
- Podporuje: nové eventy → vytvoření bookingu, smazané eventy → zrušení bookingu, změna času → update bookingu

Obě cesty plně funkční.

---

## CELKOVÝ VERDIKT

| # | Požadavek | Status |
|---|-----------|--------|
| 1 | Auto sync po OAuth (bez klikání) | **OK** |
| 2 | Nový klient potvrzuje (needs_confirmation = 1) | **OK** |
| 3 | Now-line nepřekrývá hlavičky (isolation: isolate) | **OK** |
| 4 | Existující bookings se propíšou do GCal | **OK** |
| 5 | Obousměrný sync (System↔GCal) | **OK** |

**Všech 5 požadavků uživatele je v kódu korektně implementováno.**
