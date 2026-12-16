# PLAN: Proč ICS booking 15:15-16:15 neblokuje slot 15:30 pro Emily

**Datum:** 2026-09-21

---

## Problém

Bot nabízí Emily na úterý (2026-09-22) sloty: 12:00, 12:30, 13:00, 13:30, 15:30.
Emily má v ICS 5 bookingů na tento den (10:30-11:30, 11:40-12:40, 12:45-13:45, 14:00-15:00, 15:15-16:15).

**Pokud by bookings byly v DB, ŽÁDNÝ z těchto slotů by nebyl volný:**
- 12:00 je UVNITŘ bookingu 11:40-12:40 → BLOCKED
- 12:30 je UVNITŘ bookingu 11:40-12:40 (end) a blízko 12:45 (break) → BLOCKED
- 13:00 je UVNITŘ bookingu 12:45-13:45 → BLOCKED
- 13:30 je UVNITŘ bookingu 12:45-13:45 → BLOCKED
- 15:30 je UVNITŘ bookingu 15:15-16:15 → BLOCKED

**Závěr: ICS bookings NEJSOU v produkční DB.** Blocking logika v `getAvailableSlots()` je správná — problém je v datech.

---

## Root cause analýza

### Proč bookings nejsou v DB

**Nejpravděpodobnější příčina:** Migrace `ics_import_sep2026` byla zaregistrována v `_migrations` tabulce z PŘEDCHOZÍHO deploye, kde booking data byla jiná nebo INSERT selhal.

**Kód (db.ts:770-774):**
```ts
const icsImported = await client.execute({
  sql: `SELECT 1 FROM _migrations WHERE name = ?`,
  args: ['ics_import_sep2026'],
});
if (icsImported.rows.length === 0) {
  // ... INSERT 17 bookings
```

**Scénář:**
1. Předchozí deploy: migrace `ics_import_sep2026` se spustila s jinou verzí booking dat (nebo částečně selhala po INSERT do `_migrations`)
2. Aktuální deploy: migrace přeskočena — `_migrations` už obsahuje záznam `ics_import_sep2026`
3. Výsledek: 17 nových bookingů se NIKDY nevložilo

**Alternativní scénáře:**
- **A)** Předchozí import přes `/api/admin/fix-data` vložil bookings s `source = 'gcal_import'` (jiný source), a pak byly ručně smazány
- **B)** Bookings BYLY vloženy ale s jiným `girl_id` (mapping error)
- **C)** Bookings BYLY vloženy ale DELETE na řádku 863 je smazal (nepravděpodobné — mazal jen `date < '2026-09-21'`, bookings 09-22 by přežily)

---

## Navržené řešení

### Krok 1: Vytvořit diagnostický endpoint

**Nový soubor nebo úprava existujícího `/api/admin/fix-data/route.ts`** — GET handler pro diagnostiku:

```ts
// Diagnostic: check what's in bookings_v2 for Emily on Tuesday
const diag = await db.execute({
  sql: `SELECT id, girl_id, date, start_time, end_time, status, source, created_at
        FROM bookings_v2
        WHERE girl_id = 28 AND date = '2026-09-22'
        ORDER BY start_time`,
  args: [],
});
// Also check if migration exists
const migCheck = await db.execute({
  sql: `SELECT * FROM _migrations WHERE name LIKE 'ics%'`,
  args: [],
});
```

Toto ukáže:
- Kolik bookingů má Emily na 09-22 (mělo by být 5, pravděpodobně 0)
- Jaké `ics%` migrace jsou v `_migrations`

### Krok 2: Re-import s novým migration name

**Soubor: `lib/db.ts`** — změnit migration name NEBO přidat novou migraci:

**Varianta A (doporučeno): Přidat novou migraci s jiným jménem**

```ts
// Re-import ICS bookings (previous migration may have been recorded without data)
try {
  const reimportDone = await client.execute({
    sql: `SELECT 1 FROM _migrations WHERE name = ?`,
    args: ['ics_reimport_sep2026_v2'],
  });
  if (reimportDone.rows.length === 0) {
    // Check if bookings already exist (from original import)
    const existing = await client.execute({
      sql: `SELECT COUNT(*) AS cnt FROM bookings_v2 WHERE source = 'ics_import' AND date >= '2026-09-21'`,
      args: [],
    });
    const existingCount = Number(existing.rows[0]?.cnt ?? 0);

    if (existingCount < 17) {
      // Delete any partial imports first
      await client.execute(`DELETE FROM bookings_v2 WHERE source = 'ics_import' AND date >= '2026-09-21'`);

      // Re-insert all 17 bookings (same data as original migration)
      const girlMap: Record<string, number> = {
        'Kim': 46, 'Caty': 31, 'Emily': 28, 'Nika': 25, 'Viktoria': 50,
      };
      const priceMap: Record<number, number> = {
        30: 1500, 45: 2000, 60: 2500, 90: 3500, 120: 4500,
      };
      const bookings: [string, string, string, string, number, string][] = [
        ['Kim',      '2026-09-21', '12:30', '13:30', 60, 'mila12'],
        ['Kim',      '2026-09-21', '14:30', '16:00', 90, 'Vojtech Salomoun'],
        ['Caty',     '2026-09-21', '16:30', '17:30', 60, 'Henry2109'],
        ['Emily',    '2026-09-22', '10:30', '11:30', 60, 'Cizinec140301'],
        ['Emily',    '2026-09-22', '11:40', '12:40', 60, 'Klient23071'],
        ['Emily',    '2026-09-22', '12:45', '13:45', 60, 'HynekSvoboda'],
        ['Emily',    '2026-09-22', '14:00', '15:00', 60, 'Lukas01/26b'],
        ['Emily',    '2026-09-22', '15:15', '16:15', 60, 'Belkacem0402'],
        ['Kim',      '2026-09-22', '16:30', '17:30', 60, 'David 2309'],
        ['Viktoria', '2026-09-22', '16:30', '17:15', 45, 'Nov0412'],
        ['Nika',     '2026-09-23', '10:00', '11:00', 60, 'Kl0711'],
        ['Nika',     '2026-09-23', '15:00', '16:00', 60, 'Tcr 2109'],
        ['Emily',    '2026-09-24', '10:30', '12:30', 120, 'N0172 HIGH SOCKS'],
        ['Emily',    '2026-09-24', '14:00', '15:00', 60, 'NO1108'],
        ['Emily',    '2026-09-24', '15:15', '16:15', 60, 'Novy999'],
        ['Nika',     '2026-09-25', '10:00', '11:00', 60, 'Pepicek1007'],
        ['Viktoria', '2026-09-26', '20:00', '21:00', 60, 'Vojtech2109'],
      ];

      for (const [girl, date, startTime, endTime, dur, nickname] of bookings) {
        const girlId = girlMap[girl];
        if (!girlId) continue;

        // Find or create client
        let clientId: number;
        const existingClient = await client.execute({
          sql: 'SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1',
          args: [nickname],
        });
        if (existingClient.rows.length > 0) {
          clientId = Number(existingClient.rows[0].id);
        } else {
          const maxRes = await client.execute(
            "SELECT MAX(CAST(REPLACE(client_number, 'ICS-', '') AS INTEGER)) AS mx FROM booking_clients WHERE client_number LIKE 'ICS-%'",
          );
          const maxNum = Number(maxRes.rows[0]?.mx ?? 0);
          const clientNumber = `ICS-${maxNum + 1}`;
          const ins = await client.execute({
            sql: `INSERT INTO booking_clients (client_number, nickname, source, trust_level, total_visits, created_at, updated_at)
                  VALUES (?, ?, 'phone', 'verified', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            args: [clientNumber, nickname],
          });
          clientId = Number(ins.lastInsertRowid);
        }

        const price = priceMap[dur] ?? 2500;
        await client.execute({
          sql: `INSERT INTO bookings_v2 (
                  client_id, girl_id, date, start_time, end_time, duration_minutes,
                  price, points_earned, status, channel, source, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 'phone', 'ics_import', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          args: [clientId, girlId, date, startTime, endTime, dur, price, price],
        });
      }
      console.log('[db] Re-imported 17 ICS bookings (ics_reimport_sep2026_v2)');
    }

    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['ics_reimport_sep2026_v2'],
    });
  }
} catch (e) {
  console.error('[db] ICS reimport error:', e);
}
```

**Varianta B (jednodušší): Smazat starý migration záznam a nechat stávající migraci znovu proběhnout**

```ts
// Force re-run of ICS import by removing old migration record
try {
  await client.execute({
    sql: `DELETE FROM _migrations WHERE name = 'ics_import_sep2026'`,
    args: [],
  });
} catch { /* OK */ }
```

Přidat PŘED stávající ICS import blok (řádek 768). Ale toto je NEBEZPEČNÉ — pokud bookings existují, vytvoří duplicity (dedup check na řádku 834 by měl zachytit, ale jen pokud girl_id+date+start_time matchuje).

**Doporučení: Varianta A** — bezpečnější, kontroluje existující data.

---

## Krok 3 (volitelný): Prevence do budoucna

Migrace by měla logovat kolik bookingů skutečně vložila:

```ts
let insertedCount = 0;
// ... inside loop:
insertedCount++;
// ... after loop:
console.log(`[db] Imported ${insertedCount}/${bookings.length} bookings`);
```

A migrace by měla registrovat `_migrations` záznam POUZE PO úspěšném vložení dat, ne na konci bloku kde catch může přeskočit.

---

## Soubory k editaci

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | Přidat re-import migraci `ics_reimport_sep2026_v2` |

**Celkem: 1 soubor**

---

## Ověření

Po deployi ověřit v logu:
```
[db] Re-imported 17 ICS bookings (ics_reimport_sep2026_v2)
```

A pak v botu zkusit `checkAvailability` pro Emily na úterý — měl by ukázat 0 volných slotů (všech 5 bookingů blokuje celou směnu 10:30-16:15).

---

## Co NEMĚNIT

- `getAvailableSlots()` — blocking logika je SPRÁVNÁ (ověřeno manuálním trace)
- `checkAvailability()` — už refaktorováno na `getAvailableSlots()` volání
- Formát dat v ICS import — `date = 'YYYY-MM-DD'`, `start_time = 'HH:MM'` — odpovídá formátu v query

---

## Důležité poznámky

1. **Logika blokování je správná.** Ručně jsem trasoval `getAvailableSlots(28, '2026-09-22')` se všemi 5 bookingami — slot 12:00 je BLOKOVÁN bookingem 11:40-12:40, slot 15:30 je BLOKOVÁN bookingem 15:15-16:15. Pokud bot ukazuje tyto sloty jako volné, data v bookings_v2 NEEXISTUJÍ.

2. **Hlavní podezření:** Migrace `ics_import_sep2026` byla zaregistrována v `_migrations` z dřívějšího deploye, takže 17 INSERTů se při aktuálním deployi přeskočilo.

3. **Dedup check (řádek 834)** chrání proti duplicitám — re-import s Variantou A je bezpečný.

4. **Emily 15:15-16:15 booking:** I po fixu z Task #42/45 (minDuration check) — slot 15:30 by správně nebyl nabízen, protože je BLOKOVÁN existujícím bookingem. minDuration check je sekundární ochrana pro případ že booking neexistuje.
