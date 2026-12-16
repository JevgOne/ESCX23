# TASK: BUG — Telegram bot povolil rezervaci přes existující obsazení

## Popis bugu

Uživatel udělal přes Telegram bot rezervaci na Katy ve 21:00, ale do 21:15 tam už něco bylo. Systém to měl odmítnout (kolize), ale povolil to.

## Analýza

### Jak TG bot kontroluje dostupnost

**3 vrstvy kontrol:**

1. **Slot offering** (`getAvailableSlots` → `computeFreeSlots`, booking-flow.ts:2312-2401) — generuje seznam volných slotů. Tato funkce kontroluje bookings_v2, booking_drafts i slot_locks. Funguje se správnou overlap logikou.

2. **Confirmation conflict check** (booking-flow.ts:556-578) — SQL overlap check při potvrzení. Kontroluje bookings_v2, slot_locks a booking_drafts (jen ty ve step='confirm').

3. **Slot lock** (booking-flow.ts:598-608) — INSERT do slot_locks pro 5 minut.

### ROOT CAUSE: Confirmation conflict check IGNORUJE break buffer

**`computeFreeSlots` (slot offering)** kontroluje overlap správně **včetně breakMinutes** (řádek 2389):
```js
const isBlocked = sortedBlocked.some(b => m < b.end + config.breakMinutes && m + minDuration > b.start);
```

Ale **confirmation conflict check** (řádek 557-578) kontroluje overlap **BEZ break bufferu**:
```sql
AND start_time < ? AND end_time > ?
-- args: [draft.endTime, draft.startTime]
```

To je standardní overlap detection `A.start < B.end AND A.end > B.start`, ale **nezahrnuje 15-min break buffer** mezi rezervacemi.

### Scenario reprodukce

Existující rezervace: **Katy, 20:00-21:15** (60 min + 15 min break = end_time 21:15 v DB? Ne — end_time je 21:00, break se přidá jen v computeFreeSlots).

Pokud je v DB booking s `start_time=20:00, end_time=21:00`:
- Nový slot na 21:00, duration 60 min → `end_time=22:00`
- Conflict check: `start_time < '22:00' AND end_time > '21:00'` → existující booking: `'20:00' < '22:00' AND '21:00' > '21:00'` → `'21:00' > '21:00'` = **FALSE** (not strictly greater)
- **Kolize nedetekována!**

Ale čekej — `end_time > draft.startTime` → `'21:00' > '21:00'` = FALSE. Takže strict overlap check říká: "nekoliduje" protože end_time == start_time (sousedí, nepřekrývá).

### PROBLÉM 1: Chybí break buffer v confirmation check

Existující booking 20:00-21:00 by měl blokovat slot 21:00 kvůli 15-min break. Break buffer se aplikuje v `computeFreeSlots` ale **NE v confirmation conflict check**.

**Jak se to stane:** Slot 21:00 se normálně nenabídne (computeFreeSlots ho vyfiltruje kvůli break). ALE:
- Mezi tím co uživatel dostal nabídku slotů a klikl "confirm" se mohla situace změnit
- Nebo existovala **race condition**: jiný booking se vytvořil mezi slot offering a confirm
- Nebo booking byl vytvořen přes **web UI** (booking-actions.ts:createBooking) který má vlastní logiku

### PROBLÉM 2: Confirmation check nepoužívá >= (edge case)

Pokud existující booking končí přesně ve `start_time` nového bookingu:
- `end_time > draft.startTime` → `'21:00' > '21:00'` = FALSE
- Overlay NEBYLA detekována, ale s break bufferem by měla být

### PROBLÉM 3: Drafts v confirmation check filtrují jen `step = 'confirm'`

Drafts v jiných stepech (select_time, select_duration) se nekontrolují. Pokud draft má `start_time` nastaven ale je v jiném stepu, nebude detekován.

### PROBLÉM 4: booking-actions.ts createBooking vs TG bot mismatch

Web UI `createBooking` (booking-actions.ts:334) **má** break buffer — používá `bufStart` a `bufEnd` (rozšířený rozsah o BREAK_MINUTES). TG bot confirmation check ho **nemá**.

### Srovnání

| Check | Break buffer | Status exclusion | Drafts check |
|-------|-------------|------------------|--------------|
| `computeFreeSlots` (TG bot) | YES (config.breakMinutes) | YES (4 statuses) | YES (all active) |
| Confirmation check (TG bot, L557) | **NO** | YES (4 statuses) | Partial (only step='confirm') |
| `createBooking` (Web UI, L351) | **YES** (BREAK_MINUTES) | YES (3 statuses, missing 'declined') | **NO** (only bookings) |

## Soubory k opravě

### 1. `lib/telegram-ai/booking-flow.ts:556-578` — Confirmation conflict check

**Problém:** Chybí break buffer. Kontroluje jen přesný overlap, ne overlap + break.

**Fix:** Přidat break buffer do SQL podmínek, analogicky k web UI:

```ts
// BEFORE (line 556-578):
const conflictCheck = await db.execute({
  sql: `SELECT id, 'booking' AS src FROM bookings_v2
        WHERE girl_id = ? AND date = ?
          AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
          AND start_time < ? AND end_time > ?
        ...`,
  args: [
    draft.girlId, draft.date, draft.endTime, draft.startTime,
    ...
  ],
});

// AFTER: Přidat break buffer
// 1. Spočítat buffered times
const config = await getGirlBookingConfig(draft.girlId);
const [dsh, dsm] = draft.startTime.split(':').map(Number);
const [deh, dem] = draft.endTime.split(':').map(Number);
const bufStartMin = dsh * 60 + dsm - config.breakMinutes;
const bufEndMin = deh * 60 + dem + config.breakMinutes;
const bufStart = `${String(Math.floor(bufStartMin / 60)).padStart(2, '0')}:${String(bufStartMin % 60).padStart(2, '0')}`;
const bufEnd = `${String(Math.floor(bufEndMin / 60)).padStart(2, '0')}:${String(bufEndMin % 60).padStart(2, '0')}`;

// 2. Použít buffered times v SQL
const conflictCheck = await db.execute({
  sql: `SELECT id, 'booking' AS src FROM bookings_v2
        WHERE girl_id = ? AND date = ?
          AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
          AND start_time < ? AND end_time > ?
        UNION ALL
        SELECT id, 'lock' AS src FROM slot_locks
        WHERE girl_id = ? AND date = ?
          AND expires_at > datetime('now')
          AND start_time < ? AND end_time > ?
        UNION ALL
        SELECT id, 'draft' AS src FROM booking_drafts
        WHERE girl_id = ? AND date = ?
          AND session_id != ?
          AND is_converted = 0 AND expires_at > datetime('now')
          AND start_time IS NOT NULL
          AND start_time < ? AND end_time > ?`,
  args: [
    draft.girlId, draft.date, bufEnd, bufStart,
    draft.girlId, draft.date, bufEnd, bufStart,
    draft.girlId, draft.date, sessionId, bufEnd, bufStart,
  ],
});
```

**Poznámka:** Zároveň rozšířit drafts filter — odebrat `AND step = 'confirm'` protože i draft v jiném stepu s nastaveným start_time blokuje slot.

### 2. `lib/booking-actions.ts:351-361` — Web UI conflict check (menší issue)

**Problém:** Chybí `'declined'` v status exclusion. Toto je minor ale mělo by být konzistentní.

**Fix:** Přidat `'declined'` do NOT IN clause:
```sql
AND status NOT IN ('expired', 'cancelled_client', 'cancelled_girl', 'declined')
```

### 3. `lib/booking-actions.ts:351-361` — Web UI necheck-uje drafts/locks

**Problém:** Web UI `createBooking` kontroluje jen bookings_v2, ale ne booking_drafts a slot_locks. Race condition je možný pokud někdo bookuje přes TG a přes web současně.

**Fix:** Přidat drafts a locks do conflict check (jako TG bot):
```sql
UNION ALL
SELECT id FROM slot_locks
WHERE girl_id = ? AND date = ? AND expires_at > datetime('now')
  AND start_time < ? AND end_time > ?
UNION ALL
SELECT id FROM booking_drafts
WHERE girl_id = ? AND date = ? AND is_converted = 0
  AND expires_at > datetime('now') AND start_time IS NOT NULL
  AND start_time < ? AND end_time > ?
```

## Priorita oprav

1. **KRITICKÁ:** booking-flow.ts:556-578 — break buffer v confirmation check (hlavní příčina bugu)
2. **STŘEDNÍ:** booking-flow.ts:556-578 — rozšířit drafts filter (odebrat step='confirm')
3. **NÍZKÁ:** booking-actions.ts:351-361 — přidat 'declined' + drafts/locks check (konzistence)

## Důkaz

Scenario: Katy má směnu 14:00-02:00. Existující booking 20:00-21:00.
- `computeFreeSlots` s `breakMinutes=15` → 21:00 je blokovaný (protože `21:00 < 21:00 + 15` = TRUE)
- Ale pokud booking vznikl MEZI tím co uživatel dostal nabídku a klikl confirm, confirmation check na L557 s `start_time < '22:00' AND end_time > '21:00'` → `'21:00' > '21:00'` = FALSE → **kolize nedetekována**
- Nebo pokud uživatel dostal slot 21:15 (po break), ale existující booking skončí v 21:00 a nový začíná 21:00 s durationem kde end_time je 22:00 → opět break chybí v confirmation check

Hlavní fix je jednoduchý: přidat break buffer do confirmation SQL, konzistentně s computeFreeSlots.
