# PLAN: 4+1 bot UX fixy — booking číslo, nový klient délky, mazání klávesnic, antispam, slot check

**Datum:** 2026-09-21

---

## Fix 1: Booking číslo — generovat kód místo sekvenčního ID

### Současný stav

`bookings_v2` má `id INTEGER PRIMARY KEY AUTOINCREMENT`. Po INSERT se `bookingId = Number(bookingResult.lastInsertRowid)` používá v:
- Potvrzení klientovi: `Rezervace #${bookingId}` (booking-flow.ts:514-515)
- Admin notifikace: `Nova rezervace #${bookingId}` (booking-flow.ts:555, 583)
- Callback data: `bk_remind_ok:${bookingId}` (booking-flow.ts:522-523)
- Girl notifikace: `Rezervace #${bookingId}` (telegram.ts:128, 140, 158)
- In-app notifikace: booking-flow.ts:555

### Řešení

Přidat sloupec `booking_code TEXT` do `bookings_v2` a generovat kód formátu `LG-RRRRMMDD-XXXX`:
- `LG` = prefix studia
- `RRRRMMDD` = datum bookingu
- `XXXX` = 4 random hex znaky (65536 kombinací na den — dostatečné)

Příklad: `LG-20260921-A3F2`

**Krok 1: ALTER TABLE**

**Soubor: `lib/db.ts`** — přidat do `OPTIONAL_MIGRATIONS`:
```typescript
'ALTER TABLE bookings_v2 ADD COLUMN booking_code TEXT',
```

**Krok 2: Generovat kód při vytvoření bookingu**

**Soubor: `lib/telegram-ai/booking-flow.ts`** — před INSERT (po řádku 441):

```typescript
function generateBookingCode(date: string): string {
  const datePart = date.replace(/-/g, '');
  const hex = Math.random().toString(16).slice(2, 6).toUpperCase();
  return `LG-${datePart}-${hex}`;
}
```

V `handleConfirm` (řádek 443):
```typescript
const bookingCode = generateBookingCode(draft.date);
```

Přidat `booking_code` do INSERT:
```sql
INSERT INTO bookings_v2 (
  client_id, girl_id, location_id, date, start_time, end_time, duration_minutes,
  booking_code, price, ...
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ...)
```

**Krok 3: Použít kód v messages místo ID**

Nahradit `Rezervace #${bookingId}` za `Rezervace ${bookingCode}` ve:
- booking-flow.ts:514-515 (klient confirmation)
- booking-flow.ts:555 (in-app notification)
- booking-flow.ts:583 (staff notification)

ALE: callback data `bk_remind_ok:${bookingId}` musí stále používat INTEGER id (pro DB lookup). Jen zobrazovaný text se změní.

**Krok 4: Použít kód v girl/reminder notifikacích**

**Soubor: `lib/telegram.ts`** — řádky 128, 140, 158:
Funkce `notifyGirlNewBooking`, `notifyGirlBookingCancelled`, `sendBookingReminder` používají `bookingId: number`. Přidat parametr `bookingCode?: string` a zobrazit kód místo ID.

Nebo jednodušeji: předat kód v `sendBookingCreatedNotifications` a dalších voláních.

---

## Fix 2: Noví klienti — jen 30 a 60 minut

### Současný stav

`getAvailableDurations` (booking-flow.ts:1094) nemá přístup k informacím o klientovi. Vrací všechny dostupné délky (30/45/60/90/120 nebo per-girl config).

Trust level se kontroluje až v `handleConfirm` (řádek 389-394).

### Řešení

Filtrovat délky podle trust level v `handleTimeSelected`, protože tam máme `draft.clientId`.

**Soubor: `lib/telegram-ai/booking-flow.ts`** — ve funkci `handleTimeSelected` (po řádku 194):

Po `const durations = await getAvailableDurations(draft.girlId, draft.date, time);` přidat:

```typescript
// Filter durations for new clients: only 30 and 60 min
const clientRes = await db.execute({
  sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ? LIMIT 1',
  args: [draft.clientId],
});
const trustLevel = clientRes.rows[0] ? String(clientRes.rows[0].trust_level) : 'new';
const visits = clientRes.rows[0] ? Number(clientRes.rows[0].total_visits) : 0;
const isNewClient = visits === 0 || trustLevel === 'new';

const filteredDurations = isNewClient
  ? durations.filter(d => d.minutes === 30 || d.minutes === 60)
  : durations;
```

Pak použít `filteredDurations` místo `durations` pro keyboard:
```typescript
const keyboard = filteredDurations.map((d) => [{ ... }]);
```

A přidat kontrolu na prázdné filteredDurations (pokud ani 30 ani 60 nejsou dostupné):
```typescript
if (filteredDurations.length === 0) {
  // same empty-durations handling as already exists
}
```

**POZOR:** Tuto logiku stačí přidat POUZE v `handleTimeSelected` — nepotřebujeme ji v `getAvailableDurations` (to je helper funkce sdílená s dalšími volajícími).

---

## Fix 3: Mazání inline klávesnic po kliknutí

### Současný stav

Po kliknutí na tlačítko (čas, délka, potvrzení) bot pošle NOVOU zprávu s dalšími tlačítky, ale stará zpráva se starými tlačítky zůstává. Uživatel musí scrollovat.

Telegram API nabízí `editMessageReplyMarkup` pro odebrání inline keyboard z existující zprávy.

### Potřebné změny

**Krok 1: Přidat `message_id` do callback_query interface**

**Soubor: `lib/telegram-bot.ts`** — TelegramUpdate interface (řádek 23):

```typescript
callback_query?: {
    id: string;
    from: { id: number; first_name?: string; username?: string };
    message?: { message_id: number; chat: { id: number } };  // ← přidat message_id
    data?: string;
};
```

**Krok 2: Přidat `editMessageReplyMarkup` do telegram.ts**

**Soubor: `lib/telegram.ts`** — přidat novou funkci (po `editMessageText`, řádek 87):

```typescript
export async function editMessageReplyMarkup(
  chatId: string | number,
  messageId: number,
  replyMarkup?: unknown,
): Promise<boolean> {
  const res = await fetch(`${API}/editMessageReplyMarkup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup ?? { inline_keyboard: [] },
    }),
  });
  return res.ok;
}
```

**Krok 3: Předat `messageId` do handleBookingCallback**

**Soubor: `lib/telegram-bot.ts`** — upravit volání (řádek 123):

```typescript
// Extract message_id for keyboard removal
const messageId = cq.message?.message_id ?? null;

// Inside bk_ handler:
const handled = await handleBookingCallback(chatId, data, messageId);
```

**Soubor: `lib/telegram-ai/booking-flow.ts`** — upravit `handleBookingCallback` signature:

```typescript
export async function handleBookingCallback(
  chatId: string,
  callbackData: string,
  messageId?: number | null,  // ← PŘIDAT
): Promise<boolean> {
```

A na začátku každého handleru (handleTimeSelected, handleDurationSelected, handleConfirm, handleCancel, handleBack) — odebrat keyboard ze staré zprávy:

```typescript
// Remove inline keyboard from the message that was clicked
if (messageId) {
  editMessageReplyMarkup(chatId, messageId).catch(() => {});
}
```

Toto stačí udělat JEDNOU na začátku `handleBookingCallback`, před dispatchen do konkrétního handleru:

```typescript
export async function handleBookingCallback(
  chatId: string,
  callbackData: string,
  messageId?: number | null,
): Promise<boolean> {
  // Remove keyboard from clicked message (fire-and-forget)
  if (messageId) {
    editMessageReplyMarkup(chatId, messageId).catch(() => {});
  }

  // bk_time:{sessionId}:{HH:MM}
  if (callbackData.startsWith('bk_time:')) {
    ...
```

**POZOR:** Nemazat keyboard u `bk_cancel` — tam chceme ponechat tlačítka viditelná v historii, nebo ne? Pravděpodobně ANO mazat i tam — po zrušení nemá smysl mít aktivní tlačítka. Takže mazat pro VŠECHNY `bk_` callbacky.

---

## Fix 4: Antispam — potvrzení 30 minut po vytvoření

### Současný stav

Už existuje propracovaný confirmation systém:

1. **Nový klient přes bot** → booking se vytvoří se `status = 'pending'` + okamžitě se zobrazí tlačítka "Potvrzuji příchod / Ruším" (booking-flow.ts:511-524)
2. **Admin booking** → `needs_confirmation = 1`, `confirmation_due_at` = 2h před termínem
3. **Cron** (`/api/cron/booking-confirmations`, každých 15 min):
   - Posílá remindery pro `needs_confirmation=1` bookings
   - Ruší nepotvrzené `pending` bookings 1h před startem
   - Notifikuje zájemce o uvolněné sloty

### Co uživatel chce

"Zeptat se za půl hodiny jestli platí" — 30 minut po VYTVOŘENÍ bookingu (ne před termínem) se pošle zpráva "Stále platí vaše rezervace?" s tlačítky. Pokud neodpoví → zrušit.

### Řešení: Rozšířit stávající cron

Stávající cron (`booking-confirmations/route.ts`) už běží každých 15 minut. Přidat nový krok:

**Step 0 (NOVÝ): 30-minutové potvrzení pro nové klienty**

```typescript
// ── Step 0: Send 30-min-after-creation check for new clients ──────
// Find pending bookings created >30 min ago where no confirmation reminder sent yet
const newClientCheck = await db.execute({
  sql: `SELECT b.id, b.client_id, b.girl_id, b.date, b.start_time, b.end_time,
               b.duration_minutes, b.price, g.name AS girl_name,
               bc.telegram_id AS chat_id, b.booking_code
        FROM bookings_v2 b
        JOIN girls g ON g.id = b.girl_id
        JOIN booking_clients bc ON bc.id = b.client_id
        WHERE b.status = 'pending'
          AND b.antispam_sent_at IS NULL
          AND b.created_at <= datetime('now', '-30 minutes')
          AND bc.telegram_id IS NOT NULL`,
  args: [],
});

for (const row of newClientCheck.rows) {
  const chatId = String(row.chat_id);
  const bookingId = Number(row.id);
  const girlName = String(row.girl_name);
  const bookingCode = row.booking_code ? String(row.booking_code) : `#${bookingId}`;

  const msg = `❓ <b>Stale plati tvoje rezervace?</b>\n\n` +
    `${girlName}, ${formatDisplayDate(String(row.date))} v ${String(row.start_time).substring(0, 5)}\n` +
    `Rezervace ${bookingCode}\n\n` +
    `Pokud nepotvrdis do 30 minut, misto uvolnime.`;

  const sent = await sendMessage(chatId, msg, {
    replyMarkup: {
      inline_keyboard: [
        [
          { text: '✅ Ano, platí', callback_data: `bk_remind_ok:${bookingId}` },
          { text: '❌ Ruším', callback_data: `bk_remind_cancel:${bookingId}` },
        ],
      ],
    },
  });

  if (sent) {
    await db.execute({
      sql: `UPDATE bookings_v2 SET antispam_sent_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [bookingId],
    });
  }
}
```

**Step: Automatické zrušení po 30 min bez odpovědi**

Přidat do Step 2 (expire pending bookings):

```typescript
// Also expire pending bookings where antispam was sent >30min ago but not confirmed
const antispamExpired = await db.execute({
  sql: `SELECT b.id, bc.telegram_id AS chat_id, g.name AS girl_name,
               b.date, b.start_time, b.booking_code
        FROM bookings_v2 b
        JOIN girls g ON g.id = b.girl_id
        JOIN booking_clients bc ON bc.id = b.client_id
        WHERE b.status = 'pending'
          AND b.antispam_sent_at IS NOT NULL
          AND b.antispam_sent_at <= datetime('now', '-30 minutes')
          AND b.confirmed_at IS NULL
          AND bc.telegram_id IS NOT NULL`,
  args: [],
});

for (const row of antispamExpired.rows) {
  // Cancel booking, free slot, notify client
  // ... (same pattern as existing Step 2)
}
```

### DB změny pro Fix 4

**Soubor: `lib/db.ts`** — přidat do OPTIONAL_MIGRATIONS:

```typescript
'ALTER TABLE bookings_v2 ADD COLUMN antispam_sent_at DATETIME',
```

### Callback handling

Tlačítka používají stávající `bk_remind_ok:${bookingId}` a `bk_remind_cancel:${bookingId}` callbacky — ty už existují a fungují (booking-flow.ts:908-918, 929-1018). Klient klikne "Ano, platí" → `handleClientConfirm` změní status na `confirmed`. Žádný nový callback handler není potřeba.

### Celý flow pro nového klienta:

```
1. Klient bookuje → status='pending', tlačítka Potvrzuji/Ruším
2. +30 min (cron) → "Stále platí?" s tlačítky Ano/Ruším
3a. Klient klikne Ano → status='confirmed' ← hotovo
3b. Klient klikne Ruším → status='cancelled_client' ← hotovo
3c. Klient nereaguje → +30 min (cron) → status='expired' ← automaticky zrušeno
4. Alternativně: 1h před termínem (existující cron) → zruší i bez antispam
```

---

## Fix 5: Slot check — nezobrazovat dívky s plným rozvrhem

### Problém

`getAvailableGirls()` v `tool-handlers.ts:84` kontroluje POUZE zda dívka pracuje (směna v kalendáři).
NEKONTROLUJE zda má volné booking sloty. Emily má v úterý 5 bookingů a žádný volný slot, ale bot ji nabízí.
Klient pak zahájí booking flow a zjistí že žádný slot není k dispozici — špatný UX.

### Současný stav

**`getAvailableGirls()` (tool-handlers.ts:84-160):**
```
calendarGirls → filter(isWorking) → filter(shift not ended) → fetch details → send photos → return JSON
```
Žádná kontrola bookingů, draftů ani slot_locks.

**`getAvailableSlots()` (booking-flow.ts:1104-1168):**
Už je **exportovaná** (řádek 1105) a **importovaná** v tool-handlers.ts (řádek 4):
```ts
import { startBookingFlow, getAvailableSlots } from './booking-flow';
```
Vrací `string[]` — pole volných 30min slotů. Zohledňuje bookings_v2, booking_drafts, slot_locks, per-girl config, current time buffer.

**`checkAvailability()` (tool-handlers.ts:281-365):**
Vlastní nezávislá implementace slot generace (~85 řádků). Duplicitní kód s subtle bug — break buffer jen za booking (ne před), na rozdíl od booking-flow.ts.

### Řešení

**Krok 1: `getAvailableGirls()` — přidat slot check**

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `getAvailableGirls` (řádek 84)

**Po** stávajícím filtru (řádek 91-101) a **před** fetch detailů (řádek 119), přidat:

```ts
// Filter out girls with no free slots
const girlsWithSlots: typeof working = [];
for (const cg of working) {
  const freeSlots = await getAvailableSlots(cg.id, date);
  if (freeSlots.length > 0) {
    girlsWithSlots.push(cg);
  }
}
working = girlsWithSlots;
```

**Přesné umístění:** MEZI řádky 101 a 103 (po shift-ended filtru, před `const girls` deklarací).

**Důvod filtrování (ne poznámka "plný rozvrh"):**
- Bot by neměl nabízet dívku kterou nelze zarezervovat
- Posílání fotky dívky která nemá slot je zbytečné (foto = API call na Telegram)
- Pokud klient chce konkrétní dívku, použije `checkAvailability` tool

**Krok 2: `checkAvailability()` — refaktorovat na `getAvailableSlots()`**

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `checkAvailability` (řádek 281-365)

Nahradit celou ~85řádkovou implementaci voláním existující `getAvailableSlots()`:

```ts
async function checkAvailability(input: Record<string, unknown>): Promise<string> {
  const girlId = Number(input.girlId);
  const date = String(input.date);

  // 1. Check if girl is working
  const calendarGirls = await getCalendarGirls(date);
  const girl = calendarGirls.find((g) => g.id === girlId);

  if (!girl || !girl.isWorking || !girl.shiftStart || !girl.shiftEnd) {
    return JSON.stringify({ available: false, reason: 'Divka v tento den nepracuje.' });
  }

  // 2. Get free slots using shared logic (includes bookings, drafts, locks, per-girl config)
  const freeSlots = await getAvailableSlots(girlId, date);

  return JSON.stringify({
    available: freeSlots.length > 0,
    date,
    shift: `${girl.shiftStart}-${girl.shiftEnd}`,
    freeSlots,
    count: freeSlots.length,
  });
}
```

**Výhody:**
- Eliminuje ~60 řádků duplicitního kódu
- Garantuje konzistenci — booking-flow.ts a tool-handlers.ts používají STEJNOU logiku
- Opravuje subtle bug: break buffer se v tool-handlers choval jen jednosměrně (za booking), ale booking-flow.ts ho aplikuje obousměrně

**Krok 3: `getWeekSchedule()` — přidat počet volných slotů (VOLITELNÉ)**

**Soubor: `lib/telegram-ai/tool-handlers.ts`** — funkce `getWeekSchedule` (řádek 367-411)

```ts
if (girl && girl.isWorking && girl.shiftStart && girl.shiftEnd) {
  const freeSlots = await getAvailableSlots(girlId, dateStr);
  days.push({
    day: dayNames[jsDay],
    date: dateStr,
    working: true,
    shift: `${girl.shiftStart}-${girl.shiftEnd}`,
    location: girl.locationName,
    freeSlotCount: freeSlots.length,  // NEW
  });
}
```

Bot pak může říct "Pátek 10:00-22:00 (5 volných slotů)".

### Důležité poznámky k Fix 5

1. **Import:** `getAvailableSlots` je **už importovaná** na řádku 4 — žádná změna importů.
2. **Performance:** Pro 2-3 aktivní dívky přidá 2-3× `getAvailableSlots` (každý = 4 SQL dotazy). Celkem +8-12 dotazů — přijatelné.
3. **Edge case — všechny plné:** `getAvailableGirls` vrátí `{ girls: [], count: 0 }`. Bot přirozeně odpoví "dnes nikdo nemá volno".
4. **`checkAvailability` refaktoring opravuje bug:** Současná implementace ukazovala slot jako volný, ale `startBookingFlow` ho pak odmítl (kvůli rozdílnému break buffer).

---

## Soubory k editaci (kompletní)

| Soubor | Změna | Fix |
|--------|-------|-----|
| `lib/db.ts` | ALTER TABLE: booking_code + antispam_sent_at | Fix 1, 4 |
| `lib/telegram-ai/booking-flow.ts` | generateBookingCode(), trust level filter, handleBookingCallback signature | Fix 1, 2, 3 |
| `lib/telegram.ts` | editMessageReplyMarkup() | Fix 3 |
| `lib/telegram-bot.ts` | TelegramUpdate.callback_query.message.message_id, předat messageId | Fix 3 |
| `app/api/cron/booking-confirmations/route.ts` | Přidat 30-min antispam check + auto-expire | Fix 4 |
| `lib/telegram-ai/tool-handlers.ts` | getAvailableGirls() slot check, checkAvailability() refaktoring, getWeekSchedule() freeSlotCount | Fix 5 |

**Celkem: 6 souborů, ~80 řádků kódu**

---

## Pořadí implementace

1. **Fix 5 (slot check)** — nejkritičtější bug, dívky s plným rozvrhem se nemají nabízet
2. **Fix 3 (klávesnice)** — nejviditelnější UX improvement, nezávisí na ničem
3. **Fix 2 (nový klient délky)** — jednoduchý, 10 řádků
4. **Fix 1 (booking code)** — ALTER TABLE + změny ve více místech
5. **Fix 4 (antispam)** — ALTER TABLE + cron rozšíření, závisí na Fix 1 (booking_code v zprávě)
