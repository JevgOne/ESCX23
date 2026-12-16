# Plan: showAvailableGirlsMenu review + Waitlist + Cancel notifikace

**Datum:** 2026-10-15
**Soubory:** `lib/telegram-ai/booking-flow.ts`, `lib/telegram-i18n.ts`, `lib/db.ts`, `app/api/cron/booking-confirmations/route.ts`

---

## Analyza soucasneho stavu

### 1. showAvailableGirlsMenu (UNSTAGED, uz napsano)

**Stav:** Kod na radcich 1084–1191 v `booking-flow.ts` je uz prepsany. Funguje spravne:
- Skenuje 7 dni dopredu pres `getCalendarGirls(dateStr)` (radky 1097-1122)
- Diva se POUZE na `girl.isWorking && girl.shiftStart && girl.shiftEnd` (radek 1103)
- Zbira smeny do mapy `girlShifts` (Map<girlId, {name, photoUrl, girlType, locationName, shifts[]}>)
- Kazda divka = foto (sendPhoto) + caption (jmeno, vek, rating, rozvrh tydne) + inline "Rezervovat" tlacitko
- `btn.book` uz je pridane v i18n (cs: "Rezervovat", en: "Book", uk: "Забронювати")

**Nalezene problemy:**
- Zadne. Kod je spravny — neukazuje divky bez smen.

**Review vysledek:** HOTOVO, jen commitnout.

---

### 2. Waitlist / Interest notifikace (CHYBI implementace)

**Soucasny stav:**
- Tabulka `booking_interest` existuje v DB (lib/db.ts:844-855):
  ```sql
  CREATE TABLE IF NOT EXISTS booking_interest (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_chat_id TEXT NOT NULL,
    girl_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
  ```
- Cron `booking-confirmations/route.ts` uz CIST z `booking_interest` umi (radky 191-219):
  - Po expiraci nepotvrzeneho bookingu posle notifikaci zaregistrovanym zajemcum
  - Po notifikaci smaze zaznamy `DELETE FROM booking_interest WHERE girl_id = ? AND date = ?`
- **NIKDE se do `booking_interest` NEZAPISUJE z booking flow**
- Neni zadne "Upozornit me" tlacitko

**Co chybi:**
1. Tlacitko "Upozornit me" kdyz dojdou sloty (3 mista v kodu)
2. INSERT do `booking_interest` po kliknuti na tlacitko
3. Callback handler `bk_interest:{girlId}:{date}` v `handleBookingCallback`

---

### 3. Cancel flow (handleClientCancel) — chybi waitlist notifikace

**Soucasny stav (radky 1593-1638):**
- Klient klikne `bk_remind_cancel:{bookingId}` → `handleClientCancel`
- Zmeni status na `cancelled_client`, uvolni slot_lock
- Posle klientovi "Rezervace zrusena."
- **NENOTIFIKUJE zajemce z `booking_interest`**

Cron notifikuje zajemce POUZE pri expiraci nepotvrzenych bookingu (krok 4, radky 190-219), ale NE pri klientskem cancelu.

---

### 4. Latentni bug: `awaiting_name` step

**Nalezeno behem analyzy:**
- `handleDateSelectedCallback` (radek 1272) vklada draft s `step = 'awaiting_name'`
- Ale `booking_drafts` tabulka ma CHECK constraint: `step IN ('select_girl', 'select_day', 'select_time', 'select_duration', 'confirm', 'enter_promo')`
- INSERT taky nema `session_id` (NOT NULL UNIQUE)
- **Registracni flow pro neregistrovane uzivatele pada na CHECK constraint violation**

---

## Implementacni plan

### Krok 1: DB migrace (lib/db.ts)

**1a. Pridat `awaiting_name` do booking_drafts CHECK constraint**

Protoze SQLite neumi ALTER CHECK, je potreba re-create tabulky. Pridat migraci `booking_drafts_awaiting_name` ktera:
- Rekne tabulku na `booking_drafts_old3`
- Vytvori novou s rozsirenymi CHECK: `step IN ('select_girl', 'select_day', 'select_time', 'select_duration', 'confirm', 'enter_promo', 'awaiting_name')`
- Zmeni `session_id` na `TEXT` (nullable nebo s DEFAULT) — aby INSERT bez session_id fungoval
- Alternativa: generovat session_id v `handleDateSelectedCallback` pred insertem

**DOPORUCENI:** Generovat dummy `session_id` pri insertu (jednodussi, nerozbije stávající constrainty):
```ts
const sessionId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
```

**1b. Zadne nove tabulky** — `booking_interest` uz existuje a staci.

### Krok 2: i18n — nove preklady (lib/telegram-i18n.ts)

Pridat do vsech 3 jazyku:

| Klic | CS | EN | UK |
|------|----|----|-----|
| `btn.notify_me` | "Upozornit me" | "Notify me" | "Сповістити мене" |
| `flow.interest_registered` | "Upozornime te, az se uvolni termin u {name} na {date}." | "We'll notify you when a slot opens for {name} on {date}." | "Ми повідомимо вас, коли звільниться слот у {name} на {date}." |
| `flow.interest_already` | "Uz te mame v seznamu. Ozvu se, az se neco uvolni." | "You're already on the list. I'll let you know." | "Ви вже в списку. Повідомимо вас." |
| `flow.slot_freed_cancel` | "Uvolnil se termin!" | "A slot has opened up!" | "Звільнився час!" |

Pozn: `cron.freed_slot` + `cron.freed_slot_cta` uz existuji, mozna re-use.

### Krok 3: Waitlist tlacitko (booking-flow.ts)

**3a. Pridat "Upozornit me" tlacitko kdyz dojdou sloty**

Mista kde se resi "zadne sloty" — pridat alternativni tlacitko:

1. **`showDurationSelection`** (radek 215-218): kdyz `filteredDurations.length === 0`
   - Misto jen zpravy pridat inline keyboard s `bk_interest:{girlId}:{date}`

2. **`offerSlot`** (radek 281-285): kdyz `index >= slots.length` (zadny dalsi slot)
   - Pridat tlacitko "Upozornit me"

3. **`startBookingFlow`** (radek 142-143): kdyz `slotsCheck.length === 0`
   - Tady se throwne Error — misto toho pridat zpravy s tlacitkem

4. **`handleGirlSelectedCallback`** (radky 1232-1234): kdyz `dates.length === 0`
   - "Nema tento tyden volne terminy" — pridat tlacitko

**Vzor implementace:**
```ts
// Kdyz zadne sloty — nabidni waitlist
await sendMessage(chatId, t(lang, 'flow.no_more_slots', { name: girlName }), {
  replyMarkup: {
    inline_keyboard: [[
      { text: `🔔 ${t(lang, 'btn.notify_me')}`, callback_data: `bk_interest:${girlId}:${date}` },
    ]],
  },
});
```

**3b. Callback handler `bk_interest`**

Pridat do `handleBookingCallback`:
```ts
// bk_interest:{girlId}:{date} — register interest in a girl/date combo
if (callbackData.startsWith('bk_interest:')) {
  const parts = callbackData.split(':');
  const girlId = parseInt(parts[1], 10);
  const date = parts[2];
  await handleInterestRegistration(chatId, girlId, date, lang);
  return true;
}
```

**3c. Nova funkce `handleInterestRegistration`**
```ts
async function handleInterestRegistration(
  chatId: string,
  girlId: number,
  date: string,
  lang: Lang = 'cs',
): Promise<void> {
  // Deduplicate — check if already registered
  const existing = await db.execute({
    sql: `SELECT id FROM booking_interest
          WHERE telegram_chat_id = ? AND girl_id = ? AND date = ?
          LIMIT 1`,
    args: [chatId, girlId, date],
  });
  if (existing.rows.length > 0) {
    await sendMessage(chatId, t(lang, 'flow.interest_already'));
    return;
  }

  // Get girl name for confirmation message
  const girlRes = await db.execute({
    sql: 'SELECT name FROM girls WHERE id = ? LIMIT 1',
    args: [girlId],
  });
  const girlName = girlRes.rows[0]?.name ? String(girlRes.rows[0].name) : '???';

  // Insert interest
  await db.execute({
    sql: `INSERT INTO booking_interest (telegram_chat_id, girl_id, date)
          VALUES (?, ?, ?)`,
    args: [chatId, girlId, date],
  });

  await sendMessage(chatId, t(lang, 'flow.interest_registered', { name: girlName, date: formatDate(date, lang) }));
}
```

### Krok 4: Notifikace pri cancelu (booking-flow.ts)

**Rozsirit `handleClientCancel`** (radky 1593-1638):

Po uspesnem cancelu (za radek 1626) pridat logiku:
```ts
// ── Notify interested clients about freed slot ──────────────
try {
  const cancelledBooking = await db.execute({
    sql: `SELECT girl_id, date, start_time, end_time FROM bookings_v2 WHERE id = ? LIMIT 1`,
    args: [bookingId],
  });
  if (cancelledBooking.rows.length > 0) {
    const bk = cancelledBooking.rows[0];
    const girlId = Number(bk.girl_id);
    const date = String(bk.date);
    const startTime = String(bk.start_time).substring(0, 5);
    const endTime = String(bk.end_time).substring(0, 5);

    // Get girl name
    const girlRes = await db.execute({
      sql: 'SELECT name FROM girls WHERE id = ? LIMIT 1',
      args: [girlId],
    });
    const girlName = girlRes.rows[0]?.name ? String(girlRes.rows[0].name) : '';

    // Find interested clients (exclude the cancelling client)
    const interested = await db.execute({
      sql: `SELECT DISTINCT bi.telegram_chat_id, bc.language
            FROM booking_interest bi
            LEFT JOIN booking_clients bc ON bc.telegram_id = bi.telegram_chat_id
            WHERE bi.girl_id = ? AND bi.date = ?
              AND bi.telegram_chat_id != ?
              AND bi.created_at > datetime('now', '-7 days')`,
      args: [girlId, date, chatId],
    });

    for (const intRow of interested.rows) {
      const intChatId = String(intRow.telegram_chat_id);
      const intLang = (intRow.language === 'en' || intRow.language === 'uk'
        ? intRow.language : 'cs') as Lang;
      sendMessage(intChatId, [
        t(intLang, 'cron.freed_slot'),
        '',
        `👩 ${girlName}`,
        `⏰ ${startTime} — ${endTime} (${formatDate(date, intLang)})`,
        '',
        t(intLang, 'cron.freed_slot_cta'),
      ].join('\n')).catch(() => {});
    }

    // Cleanup interest records for this girl/date
    await db.execute({
      sql: `DELETE FROM booking_interest WHERE girl_id = ? AND date = ?`,
      args: [girlId, date],
    }).catch(() => {});
  }
} catch { /* silent — cancel itself succeeded */ }
```

**POZOR:** Musime ziskat `girl_id`, `date`, `start_time`, `end_time` PRED updatem statusu (nebo po nem pres SELECT). Aktualne `handleClientCancel` SELECTuje jen `b.id, b.status, bc.telegram_id`. Rozsirit SELECT o `b.girl_id, b.date, b.start_time, b.end_time, g.name AS girl_name` (JOIN girls).

### Krok 5: Fix `handleDateSelectedCallback` registracni flow

Opravit INSERT na radku 1269-1273:
```ts
// Pred:
await db.execute({
  sql: `INSERT INTO booking_drafts
          (telegram_chat_id, girl_id, date, channel, step, expires_at)
        VALUES (?, ?, ?, 'telegram', 'awaiting_name', ?)`,
  args: [chatId, girlId, date, expiresAt],
});

// Po: Pridat session_id
const sessionId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
await db.execute({
  sql: `INSERT INTO booking_drafts
          (telegram_chat_id, girl_id, date, channel, session_id, step, expires_at)
        VALUES (?, ?, ?, 'telegram', ?, 'awaiting_name', ?)`,
  args: [chatId, girlId, date, sessionId, expiresAt],
});
```

Plus DB migrace pro CHECK constraint (viz Krok 1a).

---

## Poradi implementace

| # | Co | Soubor | Slozitost |
|---|-----|--------|-----------|
| 1 | DB migrace: `awaiting_name` do CHECK | `lib/db.ts` | Stredni (re-create table) |
| 2 | Fix: `handleDateSelectedCallback` — pridat `session_id` | `booking-flow.ts:1269` | Trivial |
| 3 | i18n: 4 nove klice ve 3 jazycich | `telegram-i18n.ts` | Trivial |
| 4 | Nova funkce `handleInterestRegistration` | `booking-flow.ts` | Maly |
| 5 | Callback handler `bk_interest` | `booking-flow.ts:handleBookingCallback` | Trivial |
| 6 | 4× pridat "Upozornit me" tlacitko | `booking-flow.ts` (4 mista) | Maly |
| 7 | Rozsirit `handleClientCancel` SELECT + notify waitlist | `booking-flow.ts:1593` | Stredni |
| 8 | Review showAvailableGirlsMenu | — | Hotovo (uz spravne) |

---

## Soubory ke zmene (summary)

| Soubor | Zmena |
|--------|-------|
| `lib/db.ts` | Migrace: booking_drafts CHECK → pridat 'awaiting_name' |
| `lib/telegram-ai/booking-flow.ts` | 1) Fix session_id v handleDateSelectedCallback, 2) handleInterestRegistration(), 3) bk_interest callback, 4) 4× "Upozornit me" tlacitko kde neni slot, 5) handleClientCancel → notify waitlist |
| `lib/telegram-i18n.ts` | 4 nove klice: btn.notify_me, flow.interest_registered, flow.interest_already, flow.slot_freed_cancel |
| `app/api/cron/booking-confirmations/route.ts` | BEZ ZMEN — uz notifikuje pri expiraci, staci |

---

## Rizika a edge cases

1. **Race condition pri cancel notify:** Dva klienti cancelnout soucasne → oba trigger notifikaci → dvojite zpravy. Reseni: DELETE booking_interest az PO notifikaci (uz je v planu).

2. **Callback data limit:** Telegram callback_data ma 64 byte limit. `bk_interest:{girlId}:{date}` = ~30 znaku — v pohode.

3. **Expiry:** `booking_interest` nema TTL. Cron DELETE po notifikaci. Plus v planu pouzivam `created_at > datetime('now', '-7 days')` filtr — stare zaznamy se ignoruji.

4. **Cron overlap:** Cancel notifikace (z booking-flow.ts) + cron notifikace (z booking-confirmations) mohou notifikovat stejne klienty. Ale cron uz maze booking_interest po notifikaci, takze cancel uz nenajde zadne.

5. **Nedoregistrovani uzivatele:** Pokud neregistrovany klient klikne "Upozornit me", zapis do `booking_interest` se udela s jeho `chatId` (ne client_id). To je ok — cron uz matchuje pres `telegram_chat_id`.
