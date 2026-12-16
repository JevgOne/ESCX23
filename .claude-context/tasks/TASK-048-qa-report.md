# QA Report: ICS re-import + overflow tolerance (commits 906e3cc, 4a2a157)
**Datum:** 2026-09-21  
**Kontrolor:** kontrolor  
**Task:** #48

---

## VÝSLEDEK: PASS — obě změny implementovány správně

---

## TypeScript

`npx tsc --noEmit` — **PASS**, žádné chyby.

---

## Commit 906e3cc — Overflow tolerance (+30 min) v getAvailableSlots

**lib/telegram-ai/booking-flow.ts řádek 1181:**

```ts
// Check if minimum duration fits before shift end (+30min overflow tolerance)
if (m + minDuration > shiftEndMin + 30) continue;
```

**Původní (commit 844d17b):**
```ts
if (m + minDuration > shiftEndMin) continue;
```

**PASS — logika správná.**

Záměr: Emily má shift např. do 16:00 a booking 60 min. Slot 15:30 v reálu může projít pokud směna reálně trvá do 16:30 (dívka zůstane déle). Tolerance +30 min dává prostor pro toto.

Ověření konkrétních slotů pro Emily (allowedDurations=[60], shiftEnd=16:00, shiftEndMin=960):

| Slot | m | m + 60 | > 960+30 = 990? | Výsledek |
|------|---|--------|-----------------|----------|
| 15:00 | 900 | 960 | 960 > 990 = false | PROJDE |
| 15:30 | 930 | 990 | 990 > 990 = false | PROJDE |
| 16:00 | 960 | 1020 | 1020 > 990 = true | SKIP |

Slot 15:30 nyní projde (tolerance), slot 16:00 a dál je filtrován. Logicky správné — 15:30+60=16:30, ale 16:00+60=17:00 by bylo příliš pozdě.

---

## Commit 4a2a157 — ICS re-import migrace (db.ts)

### Cleanup starých dat

```ts
await client.execute(`DELETE FROM bookings_v2 WHERE source = 'ics_import' AND date < '2026-09-21'`);
```
**PASS** — maže pouze historická ICS data (před aktuálním týdnem), produkční bookings_v2 záznamy bez `source='ics_import'` nedotčeny.

### Re-import logika — idempotence

```ts
const reimportDone = await client.execute({
  sql: `SELECT 1 FROM _migrations WHERE name = ?`,
  args: ['ics_reimport_sep2026_v2'],
});
if (reimportDone.rows.length === 0) {
  // ... existingCount check ...
  if (existingCount < 17) {
    // DELETE partial + INSERT všech 17
  }
  await client.execute({
    sql: `INSERT INTO _migrations (name) VALUES (?)`,
    args: ['ics_reimport_sep2026_v2'],
  });
}
```

**PASS — idempotentní:**
- Guard `_migrations WHERE name = 'ics_reimport_sep2026_v2'` zabrání opakování
- Dvojitý check `existingCount < 17` — pokud předchozí import proběhl s 17 záznamy, nic se neprovede
- Partial cleanup před re-insertem: DELETE ics bookings + DELETE ICS-* klienti

### Počet bookingů — ověření

`bkData` array obsahuje:
```
['Kim',      '2026-09-21', ...],  // 1
['Kim',      '2026-09-21', ...],  // 2
['Caty',     '2026-09-21', ...],  // 3
['Emily',    '2026-09-22', ...],  // 4
['Emily',    '2026-09-22', ...],  // 5
['Emily',    '2026-09-22', ...],  // 6
['Emily',    '2026-09-22', ...],  // 7
['Emily',    '2026-09-22', ...],  // 8
['Kim',      '2026-09-22', ...],  // 9
['Viktoria', '2026-09-22', ...],  // 10
['Nika',     '2026-09-23', ...],  // 11
['Nika',     '2026-09-23', ...],  // 12
['Emily',    '2026-09-24', ...],  // 13
['Emily',    '2026-09-24', ...],  // 14
['Emily',    '2026-09-24', ...],  // 15
['Nika',     '2026-09-25', ...],  // 16
['Viktoria', '2026-09-26', ...],  // 17
```

**PASS — přesně 17 záznamů.** `bkData.length === 17` ✓

Girl ID mapping ověřen: Kim=46, Caty=31, Emily=28, Nika=25, Viktoria=50 — všechna ID v `gMap`.

### Recalc total_visits

```ts
UPDATE booking_clients SET total_visits = (
  SELECT COUNT(*) FROM bookings_v2
  WHERE bookings_v2.client_id = booking_clients.id
    AND bookings_v2.status IN ('confirmed', 'completed', 'in_progress')
), updated_at = CURRENT_TIMESTAMP
```
**PASS:**
- Počítá confirmed/completed/in_progress bookings pro každého klienta
- Guard `_migrations WHERE name = 'recalc_client_visits'` — idempotentní
- Spustí se po re-importu → nově vložené ICS bookings se započítají

---

## Bezpečnost / regrese

- Cleanup DELETE filtruje přesně na `source = 'ics_import'` — produkční data nedotčena
- ICS klienti mají prefix `ICS-` — nekonfliktují s regulérními `LG-` klienty
- `INSERT INTO bookings_v2` neobsahuje `booking_code` (NULL) — sloupec nullable, OK
- Parametrizované SQL dotazy — žádné SQL injection

---

## Shrnutí

| Check | Status |
|-------|--------|
| TSC --noEmit | PASS |
| Overflow tolerance +30 v minDuration check | PASS |
| Emily slot 15:30 projde (990 > 990 = false) | PASS |
| Emily slot 16:00 filtrován (1020 > 990 = true) | PASS |
| Cleanup starých ICS dat (< 2026-09-21) | PASS |
| Re-import 17 bookingů ověřen počtem | PASS |
| Idempotence: _migrations guard | PASS |
| Recalc total_visits po re-importu | PASS |
| Produkční data nedotčena | PASS |

**APPROVE.**
