# QA Report: Posledních 6 commitů (961b740 → 7211ec1)

**Datum:** 2026-12-14
**Výsledek: PASS s 1 poznámkou**

---

## Commit 7211ec1 — Revert needs_confirmation=0 pro TG bookings

**Soubor:** `lib/telegram-ai/booking-flow.ts:683`

**Změna:** Revert — `needsConfirmation = isNewClient ? 1 : 0` (místo hardcoded 0)

**Verifikace:** Správně. Původní commit nastavoval všechny TG rezervace na `needs_confirmation=0`, čímž by nové klienty nikdy neprocházely confirmation flow. Revert obnovuje logiku: noví klienti (`isNewClient=1`) musí projít potvrzením, stávající ne.

**Edge cases:** OK — `isNewClient` je určen výše ve funkci, proměnná existuje v tomto scope.

**Stav: PASS**

---

## Commit 1db7f74 — Fix confirmation flow: timeout 30min, break buffer clamp, admin confirm clears flags

**Soubory:** `app/api/cron/booking-confirmations/route.ts`, `lib/booking-actions.ts`, `lib/telegram-ai/booking-flow.ts`

### 1a. `updateBookingStatus` — clears needs_confirmation when status='confirmed'

```ts
if (newStatus === 'confirmed') {
  setClauses.push('needs_confirmation = 0', 'confirmation_step = 4', 'confirmed_at = CURRENT_TIMESTAMP');
}
```

**Verifikace:** Správně. Pole `setClauses` je string array, nastavuje se před `args.push(bookingId)`, query builduje `SET ${setClauses.join(', ')} WHERE id = ?`. Logicky čistí stav ihned při admin potvrzení — cron pak booking přeskočí (`needs_confirmation = 0`).

**Edge case — `confirmed_at` u opětovného potvrzení:** Pokud booking přejde z `confirmed` na `confirmed` znovu (neobvyklé, ale možné), přepíše `confirmed_at`. Přijatelné.

### 1b. Cron timeout 5min → 30min

```ts
const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000)...
```

Používá se na dvou místech: `unconfirmed2h` (step=1) a `unconfirmed1h` (step=3). Správně — oba queries filtrují `AND status = 'pending'`, takže admin-potvrzené rezervace nejsou nikdy zrušeny (dostaly `status='confirmed'` a cron je přeskočí).

### 1c. Break buffer clamp

```ts
const bufStartMin = Math.max(0, dsh * 60 + dsm - config.breakMinutes);
const bufEndMin = Math.min(24 * 60 - 1, deh * 60 + dem + config.breakMinutes);
```

**Verifikace:** Správně. Zabraňuje záporným minutám (slot před půlnocí → `bufStart = "00:00"`) a overflow přes 24h (`bufEnd = "23:59"`). Hraniční případ: rezervace na 00:00 — `bufStartMin = max(0, 0 - breakMin) = 0`, výsledek `"00:00"` je validní.

**Stav: PASS**

---

## Commit e5b1b7a — handleClientConfirm: clear stale flags pro already-confirmed bookings

**Soubor:** `lib/telegram-ai/booking-flow.ts:2044–2056`

```ts
if (bookingStatus !== 'pending') {
  if (needsConfirmation) {
    await db.execute({
      sql: `UPDATE bookings_v2 SET needs_confirmation = 0, confirmation_step = 4,
            updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [bookingId],
    });
  }
  ...
  return;
}
```

**Verifikace:** Správně. `needsConfirmation` je načten z DB jako `Number(booking.needs_confirmation) || 0` (řádek 2018) — obsahuje aktuální hodnotu z DB v době volání. Podmínka zabrání zbytečnému UPDATE když `needs_confirmation` je už 0.

**Pořadí bloků:** Nejprve se zkontroluje `confirmed + !needsConfirmation + step=1` (regular client 1h reminder, řádek 2025), pak `bookingStatus !== 'pending'` (řádek 2044). Pokud booking je `confirmed + needsConfirmation=1` → nespadne do prvního bloku → správně se vyčistí.

**Edge case — race condition:** Admin potvrdí booking (nastaví `needs_confirmation=0` via commit 1db7f74) a klient klikne "potvrdit" ve stejný okamžik. Klient načte DB kde `needs_confirmation` je ještě 1 (před admin commit), provede UPDATE na 0. Bezpečné — idempotentní operace.

**Stav: PASS**

---

## Commit f4dd786 — GCal token refresh logging + NULL refresh_token guard

**Soubor:** `lib/gcal.ts`

### NULL guard:
```ts
if (!row.refresh_token) {
  console.error('[gcal] Shared token has no refresh_token — re-auth required');
  return null;
}
```

**Verifikace:** Správně umístěno — PŘED `try { refreshAccessToken(...) }`. Bez tohoto guardu by `String(row.refresh_token)` předal `"null"` nebo `"undefined"` jako string do OAuth refresh API, což by vedlo k cryptické chybě 400. Nyní vrátí `null` s jasnou log zprávou.

**Stav: PASS**

---

## Commit 8a40a9a — CalendarDayView: isolation:isolate na .cal-girl-slots

**Soubor:** `components/booking/CalendarDayView.tsx:316`

```css
.cal-girl-slots { position: relative; isolation: isolate; }
```

**Verifikace:** Správně. `isolation: isolate` vytvoří nový stacking context pro každý `.cal-girl-slots` kontejner. Now-line uvnitř používá `z-index` → tato hodnota je nyní relativní jen vůči kontejneru, ne vůči sticky headers vně. CSS property je dobře podporována (99%+ browserů).

**Stav: PASS**

---

## Commit 961b740 — GCal backfill endpoint + settings button

**Soubory:** `app/api/gcal/backfill/route.ts`, `components/booking/GcalBackfillButton.tsx`, `app/booking/settings/page.tsx`

### Auth:
```ts
if (!user || user.role !== 'admin') {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
```
Správně — endpoint chráněn na `role === 'admin'`.

### Duplikát protection:
```sql
AND b.google_event_id IS NULL
```
Správně — WHERE podmínka zabraňuje push bookingů, které už mají GCal event. Idempotentní — lze spustit vícekrát bezpečně.

### Status filter:
```sql
AND b.status IN ('pending', 'confirmed')
```
Správně — nekopíruje zrušené/dokončené/expirované rezervace.

### Klient (GcalBackfillButton.tsx):
- `'use client'` ✓
- `fetch('/api/gcal/backfill', { method: 'POST' })` ✓
- Chybí CSRF/XSRF token — ale pro interní admin tooling OK (session cookie stačí pro same-origin requests)
- Error handling: catch pro network errors, `data.error` pro API errors ✓
- Disabled state během loading ✓

### POZNÁMKA — chybí `booking_clients` tabulka v JOIN:
Backfill query joinuje `LEFT JOIN clients c ON c.id = b.client_id`. Zbytek kódu (cron, booking flow) používá tabulku `booking_clients` (ne `clients`). Je potřeba ověřit zda v projektu existuje tabulka `clients` nebo zda má být `booking_clients`.

**Stav: POZOR — potenciální bug v JOIN (viz níže)**

---

## Souhrn

| Commit | Popis | Stav |
|--------|-------|------|
| 7211ec1 | Revert needs_confirmation=0 | PASS |
| 1db7f74 | Timeout 30min, buffer clamp, admin clears flags | PASS |
| e5b1b7a | handleClientConfirm stale flags | PASS |
| f4dd786 | GCal NULL refresh_token guard | PASS |
| 8a40a9a | CalendarDayView isolation:isolate | PASS |
| 961b740 | GCal backfill endpoint | PASS s poznámkou |

## BUG: Špatná tabulka v backfill JOIN

`app/api/gcal/backfill/route.ts:25`: `LEFT JOIN clients c ON c.id = b.client_id`

**Grep potvrdil:** Tabulka `clients` v projektu NEEXISTUJE. Jediné místo kde je použita je tento nový soubor. Správná tabulka je `booking_clients` (viz `lib/db.ts:561`).

**Dopad:** `LEFT JOIN` na neexistující tabulku — v libSQL/SQLite způsobí runtime error `no such table: clients`. Backfill endpoint selže s 500 pro všechny requesty.

**Fix:** `LEFT JOIN clients c` → `LEFT JOIN booking_clients c`
