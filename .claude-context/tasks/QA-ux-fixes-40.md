# QA Report: 5 UX fixů + slot filter (commit b0481f3)
**Datum:** 2026-09-21  
**Kontrolor:** kontrolor  
**Task:** #40

---

## VÝSLEDEK: PASS — všech 5 fixů implementováno správně

---

## TypeScript

`npx tsc --noEmit` — **PASS**, žádné chyby.

---

## Fix #1 — Booking code (LG-RRRRMMDD-XXXX)

**db.ts:54** — migrace:
```sql
ALTER TABLE bookings_v2 ADD COLUMN booking_code TEXT
```

**booking-flow.ts:79–82** — generátor:
```ts
function generateBookingCode(date: string): string {
  const datePart = date.replace(/-/g, '');  // YYYYMMDD
  const hex = Math.random().toString(16).slice(2, 6).toUpperCase(); // 4 hex znaky
  return `LG-${datePart}-${hex}`;
}
```

**booking-flow.ts:468, 472, 476** — při vytváření bookingu se `bookingCode` generuje a vkládá do `bookings_v2.booking_code`.

**booking-flow.ts:540–541** — zprávy klientovi používají `bookingCode` místo `#ID`:
```ts
`Rezervace ${bookingCode} prijata!`   // pending klienti
`Rezervace ${bookingCode} potvrzena!` // confirmed klienti
```

**booking-flow.ts:582, 591** — booking code v notifikaci managementu i v `booking_reminders`.

**PASS** — generování, uložení do DB i zobrazení ve všech zprávách implementováno.

---

## Fix #2 — Nový klient 30/60 min

**booking-flow.ts:221–238:**
```ts
// Filter durations for new clients: only 30 and 60 min
let filteredDurations = durations;
if (draft.clientId) {
  const clientRes = await db.execute({
    sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ? LIMIT 1',
    args: [draft.clientId],
  });
  const trustLevel = clientRes.rows[0] ? String(clientRes.rows[0].trust_level) : 'new';
  const visits = clientRes.rows[0] ? Number(clientRes.rows[0].total_visits) : 0;
  if (visits === 0 || trustLevel === 'new') {
    filteredDurations = durations.filter(d => d.minutes === 30 || d.minutes === 60);
  }
}
if (filteredDurations.length === 0) {
  // Fallback: no 30/60 available — show all durations
  filteredDurations = durations;
}
```

**PASS:**
- Podmínka `visits === 0 || trustLevel === 'new'` pokryje oba scénáře (nový klient + první návštěva)
- Fallback `filteredDurations = durations` se spustí pokud 30min ani 60min nejsou dostupné (short shift, plně obsazeno) — uživatel vidí aspoň něco
- Parametrizovaný SQL, žádné SQL injection

---

## Fix #3 — Mazání klávesnic (editMessageReplyMarkup)

**telegram.ts:89–104** — nová funkce:
```ts
export async function editMessageReplyMarkup(
  chatId: string | number,
  messageId: number,
  replyMarkup?: unknown,
): Promise<boolean> {
  const res = await fetch(`${API}/editMessageReplyMarkup`, {
    ...
    body: JSON.stringify({ chat_id: chatId, message_id: messageId,
      reply_markup: replyMarkup ?? { inline_keyboard: [] } }),  // prázdná = smaže
  });
  return res.ok;
}
```

**telegram-bot.ts:122–126:**
```ts
if (data.startsWith('bk_')) {
  // Remove inline keyboard from clicked message (prevents re-clicks)
  const msgId = cq.message?.message_id;
  if (msgId) {
    editMessageReplyMarkup(chatId, msgId).catch(() => {});
  }
  // ... pak handleBookingCallback
```

**PASS:**
- Volá se před `handleBookingCallback` — klávesnice zmizí okamžitě
- `replyMarkup` defaultně `{ inline_keyboard: [] }` = prázdná klávesnice
- `.catch(() => {})` — selhání editace neblokuje callback zpracování
- `msgId` guard `if (msgId)` bezpečný

---

## Fix #4 — Slot filter (getAvailableGirls)

**tool-handlers.ts:103–109:**
```ts
// Filter out girls with no available booking slots (fully booked)
const withSlots: typeof working = [];
for (const g of working) {
  const slots = await getAvailableSlots(g.id, date);
  if (slots.length > 0) withSlots.push(g);
}
working = withSlots;
```

**PASS:**
- `getAvailableSlots` importována z `booking-flow` (řádek 4)
- Filter probíhá po filtraci pracujících dívek a filtraci podle aktuálního času (pro dnešek)
- Plně obsazené dívky nejsou zobrazeny klientovi v nabídce
- Pozn.: sekvenční `for` loop (ne `Promise.all`) — bezpečné, ale pomalejší při mnoha dívkách. Nekritické pro produkci.

---

## Fix #5 — Antispam (booking_reminders tabulka)

**db.ts:878–895:**
```sql
CREATE TABLE IF NOT EXISTS booking_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  booking_code TEXT,
  send_at DATETIME NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings_v2(id)
)
CREATE INDEX IF NOT EXISTS idx_br_send ON booking_reminders(sent, send_at)
```

**booking-flow.ts:588–593:**
```ts
// Schedule antispam confirmation reminder (30 min after booking)
const sendAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
db.execute({
  sql: `INSERT INTO booking_reminders (booking_id, chat_id, booking_code, send_at) VALUES (?, ?, ?, ?)`,
  args: [bookingId, chatId, bookingCode, sendAt],
}).catch(() => {});
```

**PASS:**
- Tabulka s indexem na `(sent, send_at)` pro efektivní cron query
- INSERT po confirm s `send_at = now + 30min`
- `.catch(() => {})` — selhání INSERT neblokuje booking potvrzení
- `sent INTEGER DEFAULT 0` umožňuje cron markovat zpracované záznamy

---

## Shrnutí

| Fix | Soubor | Status |
|-----|--------|--------|
| Booking code LG-YYYYMMDD-XXXX | db.ts + booking-flow.ts | PASS |
| Nový klient jen 30/60 min + fallback | booking-flow.ts:221–238 | PASS |
| Mazání klávesnic editMessageReplyMarkup | telegram.ts + telegram-bot.ts | PASS |
| Slot filter plně obsazených dívek | tool-handlers.ts:103–109 | PASS |
| Antispam booking_reminders tabulka | db.ts + booking-flow.ts | PASS |
| TypeScript | — | PASS |

**APPROVE.**
