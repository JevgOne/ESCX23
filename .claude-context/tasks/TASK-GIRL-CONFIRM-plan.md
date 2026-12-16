# Plan: Divka potvrzuje prichod klienta + eskalace do TG manazerky

## Zadani
1. Divka musi ve StudioFlow potvrdit ze klient prisel na rezervaci ("Klient dorazil")
2. Pokud divka nepotvrdi, manazerce prijde do Telegramu upozorneni

## Aktualni stav — co uz existuje

### "Klient dorazil" tlacitko — UZ FUNGUJE!

**Kompletni flow uz je implementovany:**

1. **Dashboard** (`app/studio/dashboard/page.tsx`) — divka vidi dnesni rezervace
   - Kazda rezervace je klasifikovana: `done` / `in_progress` / `next` / `later`
   - Klik na rezervaci → detail view (`?detail={id}`)

2. **Detail view** (radky 213-274) — zobrazuje countdown, info o klientovi
   - Obsahuje `<StudioBookingActions>` komponentu pro `next` a `in_progress` bookings

3. **StudioBookingActions** (`components/studio/StudioBookingActions.tsx`) — client component
   - Pro `status === 'confirmed'` → zelene tlacitko **"Klient dorazil"** → `markClientArrived()`
   - Pro `status === 'in_progress'` → coral tlacitko **"Booking dokoncen"** → `markBookingCompleted()`
   - Treti tlacitko: "Problem — kontaktovat operatorku" (link na TG bot)

4. **markClientArrived** (`lib/studio-booking-actions.ts:11-38`)
   - Overuje: requireGirl, booking existuje, girl_id souhlasi, status je 'confirmed'
   - Nastavi: `status = 'in_progress'`, `arrived_at = CURRENT_TIMESTAMP`

5. **markBookingCompleted** (`lib/studio-booking-actions.ts:44-121`)
   - Meni status na 'completed', nastavi `completed_at`
   - Aktualizuje klientske statistiky (total_visits, total_points)
   - Automaticky prepocita trust_level
   - Kontroluje loyalty slevu (kazdou 5. navstevu)

### Co CHYBI — eskalace kdyz divka nepotvrdi

Zadny mechanismus nekontroluje jestli divka klikla "Klient dorazil". Booking zustane ve stavu `confirmed` i kdyz uz mel zacat. Manazerka se o tom nedozvi.

## Navrhovany plan

### Faze 1: Cron check — nepotvrzeny prichod klienta

**Kdy poslat reminder manazerce:**
- Booking je ve stavu `confirmed` (ne `in_progress`)
- Cas `start_time` uz ubehl o **10 minut** (klient mel prijit, divka nepotrvrdila)
- Jeste nebyl poslan reminder pro tento booking (`arrival_reminder_sent = 0`)

**Proc 10 minut:**
- Klient muze prijit par minut pozde — neni duvod eskalovat okamzite
- 10 minut je dost na to aby divka stihla kliknout "Klient dorazil"
- Prilis dlouha prodleva (30+ min) = manazerka se dozvi moc pozde

### Faze 2: Druhá eskalace — 20 minut po zacatku

Pokud po 20 minutach stale neni `in_progress`:
- Poslat druhou zpravu: "Stale nepotvrzeno! Kontaktujte divku."
- Zaroven: poslat in-app notifikaci do STUDIOFLOW (booking_notifications)

### Implementacni kroky

#### 1. DB zmena — bookings_v2

```sql
ALTER TABLE bookings_v2 ADD COLUMN arrival_reminder_sent INTEGER NOT NULL DEFAULT 0;
```

Pridat do `lib/db.ts` migration bloku (try/catch ALTER TABLE pattern).

**Pozor:** `arrived_at` sloupec uz existuje (db.ts:632). Neni treba pridavat.

#### 2. Cron job — rozsirit `app/api/cron/booking-confirmations/route.ts`

Pridat novy Step za existujici Step 5 (antispam):

```typescript
// ── Step 6: Notify manager about unconfirmed client arrivals ──
const TEN_MIN_AGO = new Date(now.getTime() - 10 * 60 * 1000);
const tenMinTimeStr = `${String(TEN_MIN_AGO.getHours()).padStart(2, '0')}:${String(TEN_MIN_AGO.getMinutes()).padStart(2, '0')}`;

const TWENTY_MIN_AGO = new Date(now.getTime() - 20 * 60 * 1000);
const twentyMinTimeStr = `${String(TWENTY_MIN_AGO.getHours()).padStart(2, '0')}:${String(TWENTY_MIN_AGO.getMinutes()).padStart(2, '0')}`;

// Find bookings where start_time was 10+ min ago but still 'confirmed' (not in_progress)
const unconfirmedArrivals = await db.execute({
  sql: `SELECT b.id, b.booking_code, b.girl_id, b.date, b.start_time, b.end_time,
               b.duration_minutes, b.arrival_reminder_sent,
               g.name AS girl_name,
               bc.nickname AS client_nickname
        FROM bookings_v2 b
        JOIN girls g ON g.id = b.girl_id
        LEFT JOIN booking_clients bc ON bc.id = b.client_id
        WHERE b.status = 'confirmed'
          AND b.date = ?
          AND b.start_time <= ?
          AND b.arrival_reminder_sent < 2`,
  args: [todayStr, tenMinTimeStr],
});

for (const row of unconfirmedArrivals.rows) {
  const bookingId = Number(row.id);
  const reminderLevel = Number(row.arrival_reminder_sent);
  const startTime = String(row.start_time).substring(0, 5);
  const girlName = String(row.girl_name);
  const clientNickname = row.client_nickname ? String(row.client_nickname) : 'Neznamy';
  const bookingCode = row.booking_code ? String(row.booking_code) : `#${bookingId}`;
  
  // Level 0 → first reminder (10 min), Level 1 → second reminder (20 min)
  if (reminderLevel === 0 || (reminderLevel === 1 && startTime <= twentyMinTimeStr)) {
    const isEscalation = reminderLevel === 1;
    const msgLines = [
      isEscalation
        ? `⚠️ <b>ESKALACE: Klient stale nepotvrzen!</b>`
        : `⏰ <b>Nepotvrzeny prichod klienta</b>`,
      '',
      `📋 ${bookingCode}`,
      `👩 ${girlName}`,
      `👤 ${clientNickname}`,
      `⏰ ${startTime} (${isEscalation ? '20' : '10'}+ min po zacatku)`,
      '',
      isEscalation
        ? `Divka nepotvrdila "Klient dorazil". Kontaktujte ji.`
        : `Divka zatim nepotvrdila prichod klienta ve StudioFlow.`,
    ];
    const msg = msgLines.join('\n');

    // Send to managers + operators with Telegram
    const staff = await db.execute({
      sql: `SELECT telegram_chat_id FROM users
            WHERE role IN ('manager', 'admin') AND is_active = 1 AND telegram_chat_id IS NOT NULL`,
      args: [],
    });
    for (const op of staff.rows) {
      sendMessage(String(op.telegram_chat_id), msg).catch(() => {});
    }

    // In-app notification
    await createBookingNotification({
      type: 'arrival_unconfirmed',
      title: isEscalation ? `ESKALACE: ${girlName} nepotvrdila` : `Nepotvrzeno: ${girlName}`,
      message: `${clientNickname} mel prijit v ${startTime}, divka nepotrvrdila.`,
      bookingId,
      link: `/booking/calendar?date=${todayStr}`,
    }).catch(() => {});

    // Update reminder level
    await db.execute({
      sql: `UPDATE bookings_v2 SET arrival_reminder_sent = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [reminderLevel + 1, bookingId],
    });
  }
}
```

#### 3. Import createBookingNotification do cron

Pridat do importu v `app/api/cron/booking-confirmations/route.ts`:
```typescript
import { createBookingNotification } from '@/lib/booking-notifications';
```

#### 4. Komu se posle TG notifikace

**Existujici mechanismus** (`booking-flow.ts:831-841`):
- Notify operators: `SELECT telegram_chat_id FROM users WHERE role = 'operator' AND is_active = 1`
- Notify girl: pres `telegram_links.chat_id` nebo `users.telegram_chat_id`

**Pro eskalaci nepotvrzeneho prichodu:**
- Posilat **manazerkam a adminovi** (ne operatorkam — operatorky jsou ty co berou telefony, manazerky resi problemy)
- Query: `WHERE role IN ('manager', 'admin') AND is_active = 1 AND telegram_chat_id IS NOT NULL`

**Alternativa:** Posilat i operatorkam. Zalezo na business logice. Doporucuji zeptat se uzivatele.

#### 5. Zadne zmeny v StudioBookingActions

Tlacitko "Klient dorazil" uz funguje. `markClientArrived()` uz nastavi `arrived_at` a zmeni status na `in_progress`. Neni treba nic menit.

## Soubory ke zmene

| Soubor | Zmena |
|--------|-------|
| `lib/db.ts` | Pridat ALTER TABLE migration pro `arrival_reminder_sent` |
| `app/api/cron/booking-confirmations/route.ts` | Pridat Step 6: check nepotvrzenych prichodu |

## Co se NEMENI

- `components/studio/StudioBookingActions.tsx` — uz funguje
- `lib/studio-booking-actions.ts` — uz funguje (markClientArrived, markBookingCompleted)
- `app/studio/dashboard/page.tsx` — uz zobrazuje tlacitko
- `lib/studio-queries.ts` — beze zmeny

## Edge cases

1. **Booking vytvoren operatorkou (ne botem)** — status muze byt rovnou `confirmed`. Eskalace se resi uplne stejne — divka musi potvrdit prichod.

2. **Klient neprisel (no-show)** — divka neklikne "Klient dorazil". Manazerka dostane alert, zjisti ze je no-show, oznaci v admin panelu. Existujici `no_show` status to pokryva.

3. **Divka nema StudioFlow ucet** — nemuzee potvrdit. Manazerka dostane alert a potvrdi v admin panelu. Admin panel by mel mit moznost zmenit status na `in_progress` → uz existuje v `lib/booking-actions.ts:580` (status transitions).

4. **Vice bookingu v jednom cron behu** — cron bezi kazych 15 minut. Muze se stat ze booking z 10:00 i 10:10 jsou oba nepotvrzene. Oba dostanou reminder. To je spravne chovani.

5. **Booking se mezitim zrusel** — query filtruje na `status = 'confirmed'`, takze cancelled/expired se ignoruji.

6. **Cron bezi po 15min** — booking zacinajici v 10:00 bude kontrolovan v 10:15 cron behu (10:00 + 10min = 10:10 < 10:15 → trigger). Maximalni zpozdeni alertu je 15min (cron interval) + 10min (buffer) = 25 minut od zacatku bookingu. To je akceptovatelne.

## Budouci rozsireni (NE v teto iteraci)

- Push notifikace v StudioFlow PWA (vyuzit Web Push API) — divka dostane push kdyz ma kliknout "Klient dorazil"
- Automaticky no-show po 30 minutach bez potvrzeni (nebezpecne — co kdyz divka proste nepotvrdila ale klient prisel)
- Girl-side Telegram notifikace: "Mas booking za 15 minut, nezapomen potvrdit prichod klienta"

## Implementacni poradi

1. Pridat `arrival_reminder_sent` sloupec do db.ts migration
2. Pridat Step 6 do cron jobu (import createBookingNotification)
3. Otestovat: vytvorit booking v minulosti (confirmed, start_time 15min zpet), spustit cron, overit ze manazerka dostane TG alert
