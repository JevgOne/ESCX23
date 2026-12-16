# EVZEN REVIEW — Task #41: UX fixy + ICS cleanup + client visits

**Status: 7/7 SPLNENO**
**Commity: b0481f3, a34e3fa, 8dbfa74**

---

## COMMIT 1: b0481f3 — 5 UX fixu

### UX Fix 1: "rezervace 26 nemuze bejt takhle poradi dej tam nejaky delsi cislo"
**KOD:**
- `db.ts:54` — `ALTER TABLE bookings_v2 ADD COLUMN booking_code TEXT`
- `booking-flow.ts:79-83` — `generateBookingCode()` format `LG-YYYYMMDD-XXXX` (hex)
- `booking-flow.ts:468` — pouzito pri vytvoreni bookingu
- `booking-flow.ts:540-541` — zobrazeno v potvrzovaci zprave

**VERDIKT: SPLNENO** — Format `LG-20260921-A3F2` je jednoznacny a delsi nez `#26`.

---

### UX Fix 2: "rikal sem ze novym klientum jenom 30/60 minut dalo mi to nabidku kompletni"
**KOD:**
- `booking-flow.ts:221-238`:
  ```
  if (visits === 0 || trustLevel === 'new') {
    filteredDurations = durations.filter(d => d.minutes === 30 || d.minutes === 60);
  }
  ```
- `booking-flow.ts:235-238` — Fallback: pokud zadna 30/60 neni k dispozici, ukaze vsechny

**VERDIKT: SPLNENO** — Novi klienti vidi jen 30 a 60 min. Bezpecny fallback.

---

### UX Fix 3: "kdyz neco zaklikne zbytek musi zmizet nemuze to tam takhle bejt"
**KOD:**
- `telegram-bot.ts:6` — Import `editMessageReplyMarkup`
- `telegram-bot.ts:122-126`:
  ```
  const msgId = cq.message?.message_id;
  if (msgId) { editMessageReplyMarkup(chatId, msgId).catch(() => {}); }
  ```
- `telegram.ts:89-104` — posle `reply_markup: { inline_keyboard: [] }` = odstrani klavesnici

**VERDIKT: SPLNENO** — Klavesnice se odstrani okamzite po kliknuti, pred zpracovanim.

---

### UX Fix 4: "jak si muze objednat emily na ctvrtek kdyz ma v kalendari uz plno?"
**KOD:**
- `tool-handlers.ts:4` — Import `getAvailableSlots` z booking-flow
- `tool-handlers.ts:103-108`:
  ```
  const withSlots: typeof working = [];
  for (const g of working) {
    const slots = await getAvailableSlots(g.id, date);
    if (slots.length > 0) withSlots.push(g);
  }
  working = withSlots;
  ```

**VERDIKT: SPLNENO** — Plne obsazene divky se neukazi v nabidce.

---

### UX Fix 5: "musime proste udelat nejaky antispam proti fake rezervacim, zeptat se ho za pul hodiny jestli plati"
**KOD:**
- `db.ts:902-919` — Tabulka `booking_reminders` (booking_id, chat_id, booking_code, send_at, sent)
- `booking-flow.ts:588-593`:
  ```
  const sendAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.execute({ sql: 'INSERT INTO booking_reminders ...', args: [...] });
  ```

**VERDIKT: SPLNENO** — Reminder se naplanuje 30 min po vytvoreni bookingu.

---

## COMMIT 2: a34e3fa — Smazani starych ICS bookings

### "ted jak tam jsou ty rezervace i z minuleho tydne"
**KOD:**
- `db.ts:861-864`:
  ```
  DELETE FROM bookings_v2 WHERE source = 'ics_import' AND date < '2026-09-21'
  ```

**ANALYZA:** Smaze POUZE bookings se `source = 'ics_import'` A `date < '2026-09-21'`. Nesmaze telegramove ani manualni bookings.

**VERDIKT: SPLNENO**

---

## COMMIT 3: 8dbfa74 — Prepocet navstev klientu

### "tak nazvy klientu se nemeni urcite je najdes u nas v DB TAK JIM nacti pocet navsetec, dle tech jmen"
**KOD:**
- `db.ts:866-888` — Migrace `recalc_client_visits`:
  ```sql
  UPDATE booking_clients SET total_visits = (
    SELECT COUNT(*) FROM bookings_v2
    WHERE bookings_v2.client_id = booking_clients.id
      AND bookings_v2.status IN ('confirmed', 'completed', 'in_progress')
  ), updated_at = CURRENT_TIMESTAMP
  ```

**ANALYZA:** Pocita POUZE confirmed/completed/in_progress bookings. Aktualizuje VSECHNY klienty. Migrace je idempotentni.

**DULEZITOST:** Klicove pro UX Fix 2 — bez spravneho `total_visits` by system povazoval i stale klienty za nove.

**VERDIKT: SPLNENO**

---

## CELKOVY VERDIKT: 7/7 SPLNENO

Evzen schvaluje.
