# QA Report — posledních 8 commitů (2026-12-14)

## Commity v rozsahu

| Hash | Popis |
|------|-------|
| 7fabcc2 | Auto-backfill bookings to GCal after OAuth connect |
| 6a61515 | Fix GCal backfill: remove non-existent c.name column |
| 52bc5a4 | Fix GCal backfill: correct table name clients → booking_clients |
| 961b740 | Fix calendar now-line overlap + add GCal backfill for existing bookings |
| f4dd786 | Add GCal token refresh logging and NULL refresh_token guard |
| e5b1b7a | Fix handleClientConfirm: clear stale confirmation flags |
| 1db7f74 | Fix confirmation flow: timeout 30min, break buffer clamp |
| 7211ec1 | Revert needs_confirmation=0 for TG bookings |

---

## NALEZENE PROBLÉMY

### BUG-1 — KRITICKÝ: `bufEndMin` clamp nesprávná horní mez
**Soubor:** `lib/telegram-ai/booking-flow.ts:562`  
**Commit:** 1db7f74

```ts
const bufEndMin = Math.min(24 * 60 - 1, deh * 60 + dem + config.breakMinutes);
// = Math.min(1439, ...)
```

Clamp na `1439` (23:59) místo správně `24 * 60` (1440). Pokud je rezervace večer (23:30) s 30min přestávkou, `bufEndMin = 1439` místo `1440`. Výsledek: `bufEnd = "23:59"` místo `"24:00"`.

Problém: SQL WHERE `end_time > '23:59'` nechytne rezervace od `"24:00"` a novější. Nicméně v praxi end_time by nikdy neměl být "24:00" (systém asi zakazuje rezervace přes půlnoc), takže **nízká závažnost v praxi**, ale logicky je to chyba — správně by mělo být `Math.min(24 * 60, ...)`.

---

### BUG-2 — STŘEDNÍ: `backfillBookingsToGCal()` v `callback/route.ts` ignoruje chyby silently, nekopíruje `girl_name` a `notes`
**Soubor:** `app/api/gcal/callback/route.ts:168-179`  
**Commit:** 7fabcc2

```ts
await pushBookingToGCal({ ... }).catch(() => {});
```

Každá chyba se swallowuje bez logu. Na konci se jen vypíše počet odeslaných, ale ne kolik selhalo. Oproti tomu `app/api/gcal/backfill/route.ts` má správně `try/catch` s logem a počítadlem `failed`.

Navíc callback verze volá `COALESCE(c.nickname, 'Klient')` — bez fallbacku na `c.name`. Backfill API endpoint (961b740) měl původně `COALESCE(c.nickname, c.name, 'Klient')` a teprve oprava 6a61515 `c.name` odebrala (protože `booking_clients` sloupec `name` neexistuje). Callback route má `COALESCE(c.nickname, 'Klient')` = OK.

**Skutečný problém:** při chybě v callback backfillu (token ještě není uložen, přichází race condition) se tichě nic neodešle a nikde to není vidět.

---

### BUG-3 — STŘEDNÍ: Race condition v `callback/route.ts` — backfill spustí se ihned po uložení tokenu, ale token refresh nemusí projít
**Soubor:** `app/api/gcal/callback/route.ts:143-145`  
**Commit:** 7fabcc2

```ts
backfillBookingsToGCal().catch((e) => { ... });
return NextResponse.redirect(...);
```

`backfillBookingsToGCal()` je fire-and-forget. Na Vercel serverless funkce se ale po vrácení `Response` mohou ukončit dřív než dokončí background work. Vercel má pro to `waitUntil()` z `@vercel/functions`. Bez `waitUntil()` může backfill být přerušen uprostřed, uživatel dostane redirect `gcal=connected` ale část rezervací nebude v GCal.

**Stejný problém platí pro `watchCalendar()` na řádku 138, ale ten byl přítomný už dříve.**

---

### POZOROVÁNÍ — `handleClientConfirm`: správné řešení, ale edge case
**Soubor:** `lib/telegram-ai/booking-flow.ts:2044-2056`  
**Commit:** e5b1b7a

Logika vyčistí `needs_confirmation=0` pouze pokud `needsConfirmation === 1` a stav je != `pending`. To je správně. Nicméně pokud booking je v stavu `cancelled_client` a `needs_confirmation=1` stále, kód to taky čistí a pak pošle zprávu "booking is not active" — OK chování.

---

### POZOROVÁNÍ — `updateBookingStatus` confirmed clears flags bez podmínky na předchozí stav
**Soubor:** `lib/booking-actions.ts:666-668`  
**Commit:** 1db7f74

```ts
if (newStatus === 'confirmed') {
  setClauses.push('needs_confirmation = 0', 'confirmation_step = 4', 'confirmed_at = CURRENT_TIMESTAMP');
}
```

Admin může přejít z `confirmed` → `cancelled_girl` → zpět `confirmed` (jako admin). Každé nastavení na `confirmed` přepíše `confirmed_at`. Pro audit log je to mírně nežádoucí (ztrácí se původní `confirmed_at`), ale není to crash/logický bug.

---

### POZOROVÁNÍ — cron 30min timeout: možnost opakovaného posílání zpráv
**Soubor:** `app/api/cron/booking-confirmations/route.ts:78`  
**Commit:** 1db7f74

```ts
const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000)...
```

Cron běží každou minutu (nebo jak je nastaveno). Step 1b canceluje pokud `confirmation_sent_at <= thirtyMinAgo` a step = 1. Pokud cron promazá booking za 30min a nový klient dostane jinou rezervaci, nový klient dostane zprávu na step 1 a má 30min na odpověď. Logika sedí.

---

## SHRNUTÍ

| ID | Závažnost | Problém | Soubor |
|----|-----------|---------|--------|
| BUG-1 | Nízká | bufEndMin clamp na 1439 místo 1440 — edge case při rezervaci do 23:30+ | booking-flow.ts:562 |
| BUG-2 | Střední | Auto-backfill v callback silently swallows všechny chyby, žádný `failed` counter | callback/route.ts:168 |
| BUG-3 | Střední | Vercel serverless: fire-and-forget bez `waitUntil()` může přerušit backfill | callback/route.ts:143 |

## Věci v pořádku

- `booking_clients` table name: opraveno správně v 52bc5a4
- `c.name` sloupec: odstraněn správně v 6a61515 (tabulka má `nickname`, ne `name`)
- NULL `refresh_token` guard: správná implementace v f4dd786
- `needs_confirmation` revert: 7211ec1 správně vrátil `isNewClient ? 1 : 0`
- `confirmation_step` cleanup při admin-first confirm: logika v e5b1b7a + 1db7f74 je konzistentní
- Break buffer clamp dolní mez `Math.max(0, ...)`: správně zabraňuje záporným časům

---

**Datum QA:** 2026-12-14  
**QA agent:** kontrolor
