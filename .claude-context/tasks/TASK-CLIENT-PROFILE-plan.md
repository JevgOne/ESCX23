# TASK: Rozšíření klientského profilu + trust score systém

## Status: PLAN HOTOVÝ — čeká na implementaci

---

## 1. Analýza současného stavu

### 1.1 Co existuje (funguje)

| Oblast | Stav | Soubory |
|--------|------|---------|
| **Trust level** (new/verified/regular/vip) | Hotovo | `lib/booking-loyalty.ts`, `lib/studio-booking-actions.ts` |
| **Auto-progrese** (po completed bookingu) | Hotovo | `lib/studio-booking-actions.ts:97` |
| **Manuální trust change** (admin) | Hotovo | `components/booking/ClientTrustActions.tsx` |
| **Ban/unban** | Hotovo | `lib/client-actions.ts:57-73` |
| **No-show count** | Hotovo — ale jen číslo | `lib/booking-actions.ts:609-613` |
| **Klientská karta** | Hotovo — redesign v2 | `app/booking/clients/[id]/page.tsx` |
| **Klientský seznam** | Hotovo | `app/booking/clients/page.tsx` |
| **Reliability %** | Hotovo — computed | `page.tsx:171-172` (visits / (visits + no-shows)) |
| **Loyalty body + slevy** | Hotovo | `lib/booking-loyalty.ts` |
| **Ban check v botu** | Hotovo | `lib/telegram-ai/handler.ts:182-184` |
| **Dvoustupňové potvrzení** | Hotovo | `app/api/cron/booking-confirmations/route.ts` |
| **Interní poznámky** (admin) | Hotovo | `components/booking/ClientNotes.tsx` |

### 1.2 Co CHYBÍ (z požadavků uživatele)

| Požadavek | Stav | Priorita |
|-----------|------|----------|
| **Trust score** (numerický, 0-200, default 100) | NOVÝ | VYSOKÁ |
| **Cascade cancel** (nový klient nepotvrdil → zruš všechno) | NOVÝ | VYSOKÁ |
| **Důvod zrušení v botu** (klient píše důvod) | NOVÝ | VYSOKÁ |
| **Girl notes** (per-girl poznámky) | NOVÝ | VYSOKÁ |
| **Detailní no-show historie** | NOVÝ | STŘEDNÍ |
| **Trust score vizualizace** na profilu | NOVÝ | STŘEDNÍ |
| **Blacklist check** před booking flow | CHYBÍ | VYSOKÁ |

---

## 2. DB migrace

### 2.1 Nový sloupec: `trust_score` v `booking_clients`

```sql
ALTER TABLE booking_clients ADD COLUMN trust_score INTEGER DEFAULT 100;
```

- **Default:** 100 (nový klient začíná na 100)
- **Rozsah:** 0–200 (bez horního limitu, ale 200 jako soft cap)
- **Pod 40:** Automatická BLOKACE (nemůže rezervovat)

### 2.2 Nová tabulka: `client_girl_notes`

```sql
CREATE TABLE IF NOT EXISTS client_girl_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  girl_id INTEGER NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(client_id, girl_id)
);
CREATE INDEX IF NOT EXISTS idx_cgn_client ON client_girl_notes(client_id);
CREATE INDEX IF NOT EXISTS idx_cgn_girl ON client_girl_notes(client_id, girl_id);
```

- **Viditelnost:** Poznámka girl_id=5 → vidí POUZE girl_id=5 + admin/manager/operator
- **Ostatní holky ji NEVIDÍ**
- UNIQUE constraint: jedna holka = jedna poznámka na klienta (upsert)

### 2.3 Nový sloupec: `cancellation_reason_by_client` v `bookings_v2`

```sql
ALTER TABLE bookings_v2 ADD COLUMN cancellation_reason_by_client TEXT;
ALTER TABLE bookings_v2 ADD COLUMN cancellation_reason_encrypted_by_client TEXT;
```

- **Oddělený od `cancel_reason`** (ten je pro operátora/systém)
- Klient píše vlastní důvod v botu → uloží se sem

### 2.4 Nový sloupec: `trust_score_change_reason` v `booking_audit_log`

Nepotřebujeme — audit log už má `details` JSON sloupec, kam to zapíšeme.

### 2.5 Index pro trust_score blacklist check

```sql
CREATE INDEX IF NOT EXISTS idx_bc_trust_score ON booking_clients(trust_score);
```

### Migrace — kde přidat

**Soubor: `lib/db.ts`** — do `ensureSchema()` / migration try-catch bloku:

```typescript
// Trust score (anti-fraud, default 100)
try {
  await client.execute("ALTER TABLE booking_clients ADD COLUMN trust_score INTEGER DEFAULT 100");
} catch { /* column already exists */ }

// Client girl notes (per-girl, private to that girl + admin)
try {
  await client.execute(`CREATE TABLE IF NOT EXISTS client_girl_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    girl_id INTEGER NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(client_id, girl_id)
  )`);
  await client.execute('CREATE INDEX IF NOT EXISTS idx_cgn_client ON client_girl_notes(client_id)');
  await client.execute('CREATE INDEX IF NOT EXISTS idx_cgn_girl ON client_girl_notes(client_id, girl_id)');
} catch { /* already exists */ }

// Cancellation reason from client (separate from operator cancel_reason)
try {
  await client.execute('ALTER TABLE bookings_v2 ADD COLUMN cancellation_reason_by_client TEXT');
  await client.execute('ALTER TABLE bookings_v2 ADD COLUMN cancellation_reason_encrypted_by_client TEXT');
} catch { /* column already exists */ }

// Trust score index
try {
  await client.execute('CREATE INDEX IF NOT EXISTS idx_bc_trust_score ON booking_clients(trust_score)');
} catch { /* already exists */ }
```

---

## 3. Trust score logika

### 3.1 Bodový systém

| Událost | Bodová změna | Kde v kódu |
|---------|-------------|------------|
| Úspěšná návštěva (completed) | **+10** | `lib/studio-booking-actions.ts` → `markBookingCompleted()` |
| No-show | **-30** | `lib/booking-actions.ts` → `updateBookingStatus('no_show')` |
| Nepotvrdil potvrzení (auto-cancel cron) | **-30** | `app/api/cron/booking-confirmations/route.ts` → `cancelUnconfirmed()` |
| Zrušil BEZ důvodu | **-15** | `lib/telegram-ai/booking-flow.ts` → `handleClientCancel()` |
| Zrušil S důvodem | **-5** | `lib/telegram-ai/booking-flow.ts` → `handleClientCancel()` |
| Admin manuální úprava | Libovolné | Nová admin akce |

### 3.2 Blacklist threshold

- **Pod 40 bodů → BLOKACE** (nemůže rezervovat přes bota)
- Netýká se manuálních rezervací operátorem (admin override)
- Automatický ban se **NENASTAVUJE** (jen booking block) — admin může klienta odblokovat zvýšením score

### 3.3 Implementace — helper funkce

**Nový soubor: `lib/trust-score.ts`**

```typescript
import { db } from './db';
import { logAudit } from './audit';

const TRUST_SCORE_MIN = 0;
const TRUST_SCORE_MAX = 200;
const TRUST_SCORE_BLOCK_THRESHOLD = 40;

export type TrustScoreEvent =
  | 'completed_visit'    // +10
  | 'no_show'            // -30
  | 'unconfirmed_cancel' // -30 (cron auto-cancel)
  | 'cancel_no_reason'   // -15
  | 'cancel_with_reason' // -5
  | 'admin_adjust';      // variable

const EVENT_POINTS: Record<Exclude<TrustScoreEvent, 'admin_adjust'>, number> = {
  completed_visit: 10,
  no_show: -30,
  unconfirmed_cancel: -30,
  cancel_no_reason: -15,
  cancel_with_reason: -5,
};

export async function updateTrustScore(
  clientId: number,
  event: TrustScoreEvent,
  customDelta?: number,
  bookingId?: number,
): Promise<{ newScore: number; isBlocked: boolean }> {
  const delta = event === 'admin_adjust' ? (customDelta ?? 0) : EVENT_POINTS[event];

  // Atomic update with clamping
  await db.execute({
    sql: `UPDATE booking_clients
          SET trust_score = MAX(?, MIN(?, COALESCE(trust_score, 100) + ?)),
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
    args: [TRUST_SCORE_MIN, TRUST_SCORE_MAX, delta, clientId],
  });

  // Fetch new score
  const result = await db.execute({
    sql: 'SELECT trust_score FROM booking_clients WHERE id = ?',
    args: [clientId],
  });
  const newScore = Number(result.rows[0]?.trust_score ?? 100);
  const isBlocked = newScore < TRUST_SCORE_BLOCK_THRESHOLD;

  // Audit log
  logAudit({
    bookingId,
    action: `trust_score.${event}`,
    actorType: event === 'admin_adjust' ? 'user' : 'system',
    entityType: 'client',
    entityId: clientId,
    details: { event, delta, newScore, isBlocked },
  }).catch(() => {});

  return { newScore, isBlocked };
}

export function isClientBlocked(trustScore: number | null): boolean {
  return (trustScore ?? 100) < TRUST_SCORE_BLOCK_THRESHOLD;
}

export const TRUST_SCORE_BLOCK_THRESHOLD_VALUE = TRUST_SCORE_BLOCK_THRESHOLD;
```

---

## 4. Změny v booking flow — blacklist check

### 4.1 `lib/telegram-ai/booking-flow.ts` — `startBookingFlow()`

**Po řádku 103** (po `if (!ctx.isRegistered || !ctx.clientId)`):

```typescript
// Check trust score — blocked clients cannot book
const scoreCheck = await db.execute({
  sql: 'SELECT trust_score FROM booking_clients WHERE id = ?',
  args: [ctx.clientId],
});
const trustScore = Number(scoreCheck.rows[0]?.trust_score ?? 100);
if (trustScore < 40) {
  throw new Error(t(lang, 'error.blocked_low_trust'));
}
```

### 4.2 `lib/telegram-i18n.ts` — nový překlad

```typescript
'error.blocked_low_trust': {
  cs: 'Vas ucet ma nizke hodnoceni duveryhodnosti a momentalne nemuze vytvorit rezervaci. Kontaktujte studio.',
  en: 'Your account has a low trust score and cannot create bookings at this time. Please contact the studio.',
  uk: 'Ваш акаунт має низький рейтинг довіри і наразі не може створювати бронювання. Зверніться до студії.',
},
```

---

## 5. Cascade cancel — nový klient nepotvrdí → zruš vše

### 5.1 Kde implementovat

**Soubor: `app/api/cron/booking-confirmations/route.ts`** — ve funkci `cancelUnconfirmed()`

Po řádku, kde se nastaví `status = 'expired'` pro nepotvrzený booking:

```typescript
// ── CASCADE CANCEL: If new client, cancel ALL future bookings ──
const clientId = Number(row.client_id);
if (clientId) {
  const clientCheck = await db.execute({
    sql: 'SELECT trust_level, total_visits FROM booking_clients WHERE id = ?',
    args: [clientId],
  });
  const cl = clientCheck.rows[0];
  const isNew = cl && (String(cl.trust_level) === 'new' || Number(cl.total_visits) === 0);

  if (isNew) {
    // Cancel all future bookings for this client
    const cascadeResult = await db.execute({
      sql: `UPDATE bookings_v2
            SET status = 'cancelled_client',
                cancel_reason = 'Automaticky zruseno — klient nepotvrdil predchozi rezervaci',
                cancel_reason_encrypted = ?,
                cancelled_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE client_id = ? AND status IN ('pending', 'confirmed') AND date >= ?`,
      args: [
        safeEncrypt('Automaticky zruseno — klient nepotvrdil predchozi rezervaci'),
        clientId,
        todayStr,
      ],
    });

    if (cascadeResult.rowsAffected > 0) {
      // Clean up slot locks
      await db.execute({
        sql: `DELETE FROM slot_locks
              WHERE locked_by IN (
                SELECT 'booking:' || id FROM bookings_v2
                WHERE client_id = ? AND status = 'cancelled_client'
                  AND cancel_reason LIKE '%nepotvrdil predchozi%'
              )`,
        args: [clientId],
      }).catch(() => {});

      // Notify client about cascade cancel
      if (chatId) {
        sendMessage(chatId,
          t(lang, 'cron.cascade_cancel', { count: String(cascadeResult.rowsAffected) })
        ).catch(() => {});
      }

      bookingsCancelled += cascadeResult.rowsAffected;
    }
  }
}
```

### 5.2 Překlad cascade cancel

```typescript
'cron.cascade_cancel': {
  cs: '⚠️ Protoze jste nepotvrdili rezervaci, byly automaticky zruseny vsechny vase budouci rezervace ({count}).',
  en: '⚠️ Because you did not confirm your booking, all your future bookings ({count}) have been automatically cancelled.',
  uk: '⚠️ Оскільки ви не підтвердили бронювання, всі ваші майбутні бронювання ({count}) були автоматично скасовані.',
},
```

---

## 6. Důvod zrušení v botu

### 6.1 Flow

1. Klient klikne `bk_remind_cancel:{bookingId}` → bot zruší booking
2. **NOVĚ:** Po zrušení bot pošle: "Napište prosím důvod zrušení (máte 5 minut)"
3. Bot čeká na další textovou zprávu od klienta (state: `awaiting_cancel_reason`)
4. Pokud napíše → uloží do `bookings_v2.cancellation_reason_by_client`, trust -5
5. Pokud nenapíše do 5 min → trust -15

### 6.2 Implementace

**Soubor: `lib/telegram-ai/booking-flow.ts`** — funkce `handleClientCancel()`

Po zrušení bookingu (řádek ~1926) přidat:

```typescript
// Ask for cancellation reason
await sendMessage(chatId, t(lang, 'cancel.ask_reason'));

// Set state: awaiting_cancel_reason
await db.execute({
  sql: `INSERT OR REPLACE INTO telegram_state (chat_id, state, state_data, expires_at)
        VALUES (?, 'awaiting_cancel_reason', ?, datetime('now', '+5 minutes'))`,
  args: [chatId, JSON.stringify({ bookingId, timestamp: Date.now() })],
});
```

**Nová tabulka (nebo reuse existující stav):**

Potřebujeme ukládat "čekám na odpověď" stav. Zkontrolujme jestli existuje `telegram_state`.

```sql
CREATE TABLE IF NOT EXISTS telegram_state (
  chat_id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  state_data TEXT,
  expires_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
```

**Soubor: `lib/telegram-ai/handler.ts`** — PŘED voláním AI (před `handleAIMessage`):

```typescript
// Check pending state (e.g., awaiting cancellation reason)
const stateResult = await db.execute({
  sql: `SELECT state, state_data FROM telegram_state
        WHERE chat_id = ? AND expires_at > datetime('now')`,
  args: [String(chatId)],
});

if (stateResult.rows.length > 0) {
  const state = String(stateResult.rows[0].state);
  const stateData = JSON.parse(String(stateResult.rows[0].state_data || '{}'));

  if (state === 'awaiting_cancel_reason' && text) {
    const bookingId = stateData.bookingId;
    // Save cancellation reason
    await db.execute({
      sql: `UPDATE bookings_v2
            SET cancellation_reason_by_client = ?,
                cancellation_reason_encrypted_by_client = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [text, safeEncrypt(text), bookingId],
    });

    // Clear state
    await db.execute({
      sql: 'DELETE FROM telegram_state WHERE chat_id = ?',
      args: [String(chatId)],
    });

    // Trust score: -5 (with reason)
    const { updateTrustScore } = await import('../trust-score');
    const clientResult = await db.execute({
      sql: 'SELECT client_id FROM bookings_v2 WHERE id = ?',
      args: [bookingId],
    });
    if (clientResult.rows[0]) {
      await updateTrustScore(Number(clientResult.rows[0].client_id), 'cancel_with_reason', undefined, bookingId);
    }

    await sendMessage(chatId, t(lang, 'cancel.reason_saved'));
    return; // Don't pass to AI
  }
}
```

**Cron cleanup** pro expired cancel reason states → trust -15:

**Soubor: `app/api/cron/booking-confirmations/route.ts`** — nový step:

```typescript
// ── Step 7: Process expired cancellation reason requests ──
const expiredReasons = await db.execute({
  sql: `SELECT chat_id, state_data FROM telegram_state
        WHERE state = 'awaiting_cancel_reason' AND expires_at <= datetime('now')`,
  args: [],
});

for (const row of expiredReasons.rows) {
  const data = JSON.parse(String(row.state_data || '{}'));
  const bookingId = data.bookingId;
  if (bookingId) {
    const clientResult = await db.execute({
      sql: 'SELECT client_id FROM bookings_v2 WHERE id = ?',
      args: [bookingId],
    });
    if (clientResult.rows[0]) {
      const { updateTrustScore } = await import('@/lib/trust-score');
      await updateTrustScore(Number(clientResult.rows[0].client_id), 'cancel_no_reason', undefined, bookingId);
    }
  }
}

// Cleanup expired states
await db.execute({
  sql: `DELETE FROM telegram_state WHERE expires_at <= datetime('now')`,
  args: [],
}).catch(() => {});
```

### 6.3 Překlady

```typescript
'cancel.ask_reason': {
  cs: '📝 Napište prosím důvod zrušení (máte 5 minut):',
  en: '📝 Please tell us the reason for cancellation (you have 5 minutes):',
  uk: '📝 Будь ласка, напишіть причину скасування (у вас 5 хвилин):',
},
'cancel.reason_saved': {
  cs: '✅ Děkujeme za zpětnou vazbu. Vaši rezervaci jsme zrušili.',
  en: '✅ Thank you for the feedback. Your booking has been cancelled.',
  uk: '✅ Дякуємо за зворотний зв\'язок. Ваше бронювання скасовано.',
},
```

---

## 7. Trust score update hooks — kde volat

### 7.1 Po completed bookingu

**Soubor: `lib/studio-booking-actions.ts`** — `markBookingCompleted()` po řádku 82:

```typescript
// Update trust score: +10
const { updateTrustScore } = await import('./trust-score');
await updateTrustScore(clientId, 'completed_visit', undefined, bookingId);
```

### 7.2 Po no-show

**Soubor: `lib/booking-actions.ts`** — `updateBookingStatus()` po řádku 613:

```typescript
if (newStatus === 'no_show') {
  // existing: no_show_count + 1
  // NEW: trust score -30
  const { updateTrustScore } = await import('./trust-score');
  await updateTrustScore(Number(booking.client_id), 'no_show', undefined, bookingId);
}
```

### 7.3 Po auto-cancel cronu (nepotvrdil)

**Soubor: `app/api/cron/booking-confirmations/route.ts`** — ve `cancelUnconfirmed()`:

```typescript
// Trust score: -30 for unconfirmed
const clientIdRes = await db.execute({
  sql: 'SELECT client_id FROM bookings_v2 WHERE id = ?',
  args: [bookingId],
});
if (clientIdRes.rows[0]) {
  const { updateTrustScore } = await import('@/lib/trust-score');
  await updateTrustScore(Number(clientIdRes.rows[0].client_id), 'unconfirmed_cancel', undefined, bookingId);
}
```

### 7.4 Po klientském zrušení v botu (bez důvodu — cron; s důvodem — handler)

Viz sekce 6.2 výše.

---

## 8. Girl notes systém

### 8.1 Server actions

**Nový soubor: `lib/girl-notes-actions.ts`** (nebo přidat do `lib/client-actions.ts`):

```typescript
'use server';

import { db } from './db';
import { requireBooking, requireGirl } from './auth';

export async function upsertGirlNote(
  clientId: number,
  note: string,
): Promise<{ ok: true } | { error: string }> {
  // Girl must be authenticated
  const user = await requireGirl();
  if (!user.girl_id) return { error: 'Ucet neni propojen s divkou.' };

  if (!note.trim()) {
    // Delete note if empty
    await db.execute({
      sql: 'DELETE FROM client_girl_notes WHERE client_id = ? AND girl_id = ?',
      args: [clientId, user.girl_id],
    });
    return { ok: true };
  }

  await db.execute({
    sql: `INSERT INTO client_girl_notes (client_id, girl_id, note)
          VALUES (?, ?, ?)
          ON CONFLICT(client_id, girl_id) DO UPDATE SET note = ?, updated_at = datetime('now')`,
    args: [clientId, user.girl_id, note.trim(), note.trim()],
  });

  return { ok: true };
}

export async function getGirlNoteForClient(
  clientId: number,
  girlId: number,
): Promise<string | null> {
  const result = await db.execute({
    sql: 'SELECT note FROM client_girl_notes WHERE client_id = ? AND girl_id = ?',
    args: [clientId, girlId],
  });
  return result.rows[0]?.note ? String(result.rows[0].note) : null;
}

export async function getAllGirlNotesForClient(
  clientId: number,
): Promise<{ girlId: number; girlName: string; note: string; updatedAt: string }[]> {
  // Admin/operator only — sees all girl notes for a client
  await requireBooking();

  const result = await db.execute({
    sql: `SELECT cgn.girl_id, g.name AS girl_name, cgn.note, cgn.updated_at
          FROM client_girl_notes cgn
          JOIN girls g ON g.id = cgn.girl_id
          WHERE cgn.client_id = ?
          ORDER BY cgn.updated_at DESC`,
    args: [clientId],
  });

  return result.rows.map(r => ({
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name),
    note: String(r.note),
    updatedAt: String(r.updated_at),
  }));
}
```

### 8.2 Girl notes viditelnost — ACL matice

| Role | Vidí poznámku od girl X? |
|------|-------------------------|
| **Girl X** (autorka) | ANO — vidí a edituje SVOU poznámku |
| **Girl Y** (jiná) | NE — nevidí nic |
| **Admin** | ANO — vidí VŠECHNY girl notes |
| **Manager** | ANO — vidí VŠECHNY girl notes |
| **Operator** | ANO — vidí VŠECHNY girl notes |

### 8.3 Girl notes v StudioFlow dashboard

**Soubor: `app/studio/dashboard/page.tsx`** — booking detail view

Přidat pod `girlNotes` (řádek ~261) novou sekci:

```typescript
// Load girl's private note for this client
const clientId = detailBooking.clientId; // potřeba přidat do StudioBooking interface
const girlNote = await getGirlNoteForClient(clientId, user.girl_id);

// Render: editable textarea for girl's private note
```

Bude potřeba `'use client'` komponenta pro inline editing (`GirlNoteEditor`).

### 8.4 Girl notes na admin klientské kartě

**Soubor: `app/booking/clients/[id]/page.tsx`**

Nová sekce "Poznámky od dívek" (jen pro admin/manager/operator):

```tsx
{/* Girl Notes (admin/manager/operator only) */}
{isAdmin && girlNotes.length > 0 && (
  <div className="mc-panel">
    <div className="mc-panel-title">Poznámky od dívek</div>
    {girlNotes.map(gn => (
      <div key={gn.girlId} className="mc-girl-note">
        <span className="mc-girl-note-author">{gn.girlName}</span>
        <span className="mc-girl-note-date">{fmtDate(gn.updatedAt)}</span>
        <p className="mc-girl-note-text">{gn.note}</p>
      </div>
    ))}
  </div>
)}
```

---

## 9. Trust score vizualizace na profilu

### 9.1 Rozšíření `getClientDetail()`

**Soubor: `lib/client-queries.ts`** — `getClientDetail()`

Přidat do SELECT:
```sql
bc.trust_score
```

Přidat do `ClientDetail` interface:
```typescript
trustScore: number; // 0-200, default 100
```

Přidat do return mapping:
```typescript
trustScore: Number(r.trust_score ?? 100),
```

### 9.2 Trust score meter na profilu

**Soubor: `app/booking/clients/[id]/page.tsx`**

Pod existing "Důvěryhodnost" meter přidat nový meter:

```tsx
<div className="mc-meter-card">
  <div className="mc-meter-header">
    <span className="mc-meter-title">Trust Score</span>
    <span className="mc-meter-value" style={{
      color: client.trustScore >= 80 ? '#4ade80'
        : client.trustScore >= 40 ? '#fbbf24'
        : '#ef4444'
    }}>
      {client.trustScore}/200
    </span>
  </div>
  <div className="mc-meter-track">
    <div className="mc-meter-fill" style={{
      width: `${Math.min(100, (client.trustScore / 200) * 100)}%`,
      background: client.trustScore >= 80
        ? 'linear-gradient(90deg, #4ade80, #22c55e)'
        : client.trustScore >= 40
        ? 'linear-gradient(90deg, #fbbf24, #f59e0b)'
        : 'linear-gradient(90deg, #ef4444, #dc2626)',
    }} />
    {/* Block threshold marker at 20% (40/200) */}
    <div className="mc-meter-threshold" style={{ left: '20%' }} />
  </div>
  <div className="mc-meter-sub">
    {client.trustScore < 40
      ? 'BLOKOVAN — nemůže rezervovat'
      : client.trustScore < 80
      ? 'Nízká důvěryhodnost'
      : 'Důvěryhodný klient'
    }
  </div>
</div>
```

### 9.3 Trust score v klientském seznamu

**Soubor: `app/booking/clients/page.tsx`**

Přidat trust score badge vedle trust level badge:

```tsx
{client.trustScore < 40 && (
  <span className="trust-score-blocked">BLOCK</span>
)}
```

---

## 10. Detailní no-show historie

### 10.1 Rozšíření booking history query

**Soubor: `lib/client-queries.ts`** — `getClientBookingHistory()`

Přidat do SELECT:
```sql
b.cancel_reason, b.cancellation_reason_by_client, b.no_show_level
```

Přidat do `ClientBookingHistory` interface:
```typescript
cancelReason: string | null;
clientCancelReason: string | null;
noShowLevel: number | null;
```

### 10.2 Historie na profilu — detailnější zobrazení

Stávající tabulka historie už existuje. Přidat:
- U `no_show` statusu: barevný `!` indikátor + no_show_level
- U `cancelled_client` statusu: tooltip/expand s důvodem
- U každého řádku: trust score delta (z audit logu)

---

## 11. Přehled změn po souborech

### NOVÉ soubory

| Soubor | Obsah |
|--------|-------|
| `lib/trust-score.ts` | Trust score helper: updateTrustScore(), isClientBlocked() |
| `lib/girl-notes-actions.ts` | Server actions: upsertGirlNote(), getGirlNoteForClient(), getAllGirlNotesForClient() |
| `components/booking/GirlNoteEditor.tsx` | 'use client' — inline editing girl notes (StudioFlow) |

### ZMĚNY v existujících souborech

| Soubor | Změna | Priorita |
|--------|-------|----------|
| **`lib/db.ts`** | DB migrace: trust_score, client_girl_notes, cancellation_reason_by_client, telegram_state | VYSOKÁ |
| **`lib/telegram-ai/booking-flow.ts`** | Blacklist check v startBookingFlow(), důvod zrušení v handleClientCancel() | VYSOKÁ |
| **`lib/telegram-ai/handler.ts`** | Interceptor pro awaiting_cancel_reason state | VYSOKÁ |
| **`app/api/cron/booking-confirmations/route.ts`** | Cascade cancel, trust score update, expired reason cleanup | VYSOKÁ |
| **`lib/studio-booking-actions.ts`** | Trust score +10 po completed | VYSOKÁ |
| **`lib/booking-actions.ts`** | Trust score -30 po no_show | VYSOKÁ |
| **`lib/client-queries.ts`** | Přidat trust_score do getClientDetail(), rozšířit booking history | STŘEDNÍ |
| **`app/booking/clients/[id]/page.tsx`** | Trust score meter, girl notes sekce, detailní no-show | STŘEDNÍ |
| **`app/booking/clients/page.tsx`** | Trust score badge v seznamu | NÍZKÁ |
| **`app/studio/dashboard/page.tsx`** | Girl note editor pro klienta | STŘEDNÍ |
| **`lib/telegram-i18n.ts`** | Nové překlady (blocked, cascade, cancel reason) | VYSOKÁ |
| **`lib/booking-loyalty.ts`** | Beze změny (trust level logic zůstává) | — |

---

## 12. Přiřazení do implementačních tasků

### TASK #2: Trust score + cascade cancel + cancellation reason (IMPL)

**Soubory:**
1. `lib/trust-score.ts` — NOVÝ
2. `lib/db.ts` — migrace (trust_score, telegram_state, cancellation_reason_by_client)
3. `lib/studio-booking-actions.ts` — trust score +10
4. `lib/booking-actions.ts` — trust score -30 (no_show)
5. `app/api/cron/booking-confirmations/route.ts` — cascade cancel + trust score update + expired reason cleanup
6. `lib/telegram-ai/booking-flow.ts` — blacklist check + cancel reason flow
7. `lib/telegram-ai/handler.ts` — interceptor pro awaiting_cancel_reason
8. `lib/telegram-i18n.ts` — nové překlady
9. `prisma/schema.prisma` — přidat trust_score do BookingClient model

### TASK #3: Girl notes + rozšířený klientský profil (IMPL)

**Soubory:**
1. `lib/db.ts` — migrace (client_girl_notes tabulka)
2. `lib/girl-notes-actions.ts` — NOVÝ
3. `components/booking/GirlNoteEditor.tsx` — NOVÝ
4. `lib/client-queries.ts` — trust_score v getClientDetail(), rozšíření booking history
5. `app/booking/clients/[id]/page.tsx` — trust score meter, girl notes, detailní no-show
6. `app/booking/clients/page.tsx` — trust score badge
7. `app/studio/dashboard/page.tsx` — girl note editor
8. `lib/studio-queries.ts` — přidat clientId do StudioBooking (pro girl notes lookup)

---

## 13. Rizika a mitigace

| Riziko | Mitigace |
|--------|----------|
| Existující klienti nemají trust_score → NULL | DEFAULT 100 v ALTER TABLE + COALESCE v queries |
| telegram_state tabulka neexistuje | CREATE TABLE IF NOT EXISTS |
| Cascade cancel zruší validní rezervace | Pouze pro trust_level='new' && total_visits=0 |
| Cancel reason timeout → false -15 penalty | 5 min je dostatečný čas, cleanup v cronu |
| Girl notes duplicita | UNIQUE(client_id, girl_id) + ON CONFLICT UPDATE |
| Trust score pod 0 po opakovaném no-show | Clamp na 0 (MIN(0, ...)) |
| Admin nemůže opravit falešný no-show | Admin adjust funkce s libovolným delta |

---

## 14. Testovací scénáře (pro QA)

1. **Nový klient:** trust_score = 100, booking flow OK
2. **No-show:** trust_score klesne o 30 → 70
3. **3× no-show:** trust_score = 100 - 90 = 10 → BLOKACE, bot odmítne rezervaci
4. **Completed visit:** trust_score + 10
5. **Zrušení s důvodem:** bot se zeptá, klient napíše → trust -5
6. **Zrušení bez důvodu:** bot se zeptá, klient nenapíše 5 min → trust -15
7. **Cascade cancel:** nový klient nepotvrdí → všechny budoucí zrušeny
8. **Admin override:** admin změní trust_score manuálně
9. **Girl notes:** holka vidí SVOU poznámku, jiná holka nevidí
10. **Admin girl notes:** admin vidí VŠECHNY girl notes
11. **Trust score vizualizace:** meter na profilu, barva dle score, threshold marker

---

Verze: 1.0
Datum: 2026-12-01
