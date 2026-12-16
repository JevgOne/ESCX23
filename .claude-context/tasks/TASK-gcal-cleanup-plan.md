# TASK: Zpracovat gcal import data — ulozit navstevy do karet, smazat bookings

## Analyza

### Stav dat v DB

Existuji DVA typy importovanych bookings:
1. **`source = 'ics_import'`** — vytvoreny skriptem `scripts/import-ics-bookings.ts`
   - Klienti maji vlastni zaznamy v `booking_clients` s `client_number LIKE 'ICS-%'`
   - Kazdy booking ma spravny `client_id` odkazujici na skutecneho klienta
   
2. **`source = 'gcal_import'`** — vytvoreny pres `/api/admin/fix-data` route
   - VSECHNY bookings maji `client_id` = ID placeholder klienta `LG-GCAL`
   - Klient nickname je ulozeny v `notes` / `notes_encrypted` (ne v booking_clients)
   - Klientska data NEJSOU v booking_clients — jen jeden placeholder

### Co uz existuje
- Migrace `recalc_client_visits` v `db.ts:1146-1168`: prepocitava `total_visits` na zaklade bookings_v2 kde `status IN ('confirmed', 'completed', 'in_progress')`
- Migrace na radku 1017: maza `ics_import` bookings starsi nez `2026-09-21`
- Migrace `ics_reimport_sep2026_v2`: znovu-importovala 17 bookings pro tyden 21-27.9.

### Fake/testovaci klienti (z Task #3)
- `Miloslav2208 VIP`, `Vladimir1806 VIP`, `Martin2004`, `HynekSvoboda`
- Potreba zjistit: jsou z gcal importu, ics importu, nebo testovaci seed?
- `HynekSvoboda` se vyskytuje v hardcoded bkData na radku 1049 db.ts — je to ICS import klient

## Plan implementace

### Krok 1: Analyza dat (SQL queries na produkci)

Spustit na Turso DB:

```sql
-- Kolik gcal_import bookings existuje?
SELECT COUNT(*) FROM bookings_v2 WHERE source = 'gcal_import';

-- Kolik ics_import bookings existuje?
SELECT COUNT(*) FROM bookings_v2 WHERE source = 'ics_import';

-- Najdi placeholder klienta LG-GCAL
SELECT * FROM booking_clients WHERE client_number = 'LG-GCAL';

-- Najdi ICS klienty
SELECT id, client_number, nickname, total_visits FROM booking_clients WHERE client_number LIKE 'ICS-%';

-- Najdi fake klienty
SELECT id, client_number, nickname, trust_level, total_visits, source 
FROM booking_clients 
WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004', 'HynekSvoboda');
```

### Krok 2: Pro `ics_import` klienty — prepocitat navstevy

ICS import klienti maji spravne `client_id` vazby. Staci prepocitat `total_visits`:

```sql
-- Prepocitat total_visits pro ICS klienty na zaklade VSECH bookings (vcetne ics_import)
UPDATE booking_clients SET total_visits = (
  SELECT COUNT(*) FROM bookings_v2 
  WHERE bookings_v2.client_id = booking_clients.id
    AND bookings_v2.status IN ('confirmed', 'completed', 'in_progress')
), updated_at = CURRENT_TIMESTAMP
WHERE client_number LIKE 'ICS-%';
```

### Krok 3: Pro `gcal_import` bookings — prepocitat navstevy do klientskych karet

**UPŘESNĚNÍ OD UŽIVATELE:** Jména z Google Calendar exportu se SHODUJÍ se jmény klientů v booking_clients.

gcal_import bookings maji `client_id` = placeholder LG-GCAL, ale skutecne jmeno klienta je v `notes` (pripadne `notes_encrypted`).

**Postup (VYZADUJE TypeScript migraci v db.ts, ne jen SQL — kvuli safeDecrypt):**

```ts
// Migration: transfer gcal_import visit counts to client cards, then delete
try {
  const gcalMigDone = await client.execute({
    sql: `SELECT 1 FROM _migrations WHERE name = ?`,
    args: ['cleanup_imports_oct2026'],
  });
  if (gcalMigDone.rows.length === 0) {
    // Dynamic import — NO top-level import of crypto in db.ts!
    const { safeDecrypt: dec } = await import('./crypto');
    
    // --- GCAL IMPORT: notes contain client nicknames ---
    const gcalBookings = await client.execute(
      `SELECT notes, notes_encrypted, COUNT(*) AS cnt 
       FROM bookings_v2 
       WHERE source = 'gcal_import' 
       GROUP BY COALESCE(notes_encrypted, notes)`
    );
    
    let matched = 0;
    let unmatched = 0;
    for (const row of gcalBookings.rows) {
      const nickname = dec(row.notes_encrypted ? String(row.notes_encrypted) : null) 
                       ?? (row.notes ? String(row.notes) : null);
      if (!nickname) continue;
      
      const cnt = Number(row.cnt);
      const clientRes = await client.execute({
        sql: 'SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1',
        args: [nickname.trim()],
      });
      
      if (clientRes.rows.length > 0) {
        await client.execute({
          sql: 'UPDATE booking_clients SET total_visits = total_visits + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          args: [cnt, Number(clientRes.rows[0].id)],
        });
        matched++;
      } else {
        console.warn(`[cleanup] No client for "${nickname}" (${cnt} visits)`);
        unmatched++;
      }
    }
    console.log(`[cleanup] gcal visits: ${matched} matched, ${unmatched} unmatched`);
    
    // --- ICS IMPORT: recalc visits from client_id ---
    await client.execute(`
      UPDATE booking_clients SET total_visits = (
        SELECT COUNT(*) FROM bookings_v2 
        WHERE bookings_v2.client_id = booking_clients.id
          AND bookings_v2.status IN ('confirmed', 'completed', 'in_progress')
      ), updated_at = CURRENT_TIMESTAMP
      WHERE client_number LIKE 'ICS-%'
    `);
    
    // --- DELETE all import bookings ---
    await client.execute(`DELETE FROM bookings_v2 WHERE source IN ('gcal_import', 'ics_import')`);
    
    // --- DELETE fake client bookings + clients ---
    await client.execute(`
      DELETE FROM bookings_v2 WHERE client_id IN (
        SELECT id FROM booking_clients WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004')
      )
    `);
    await client.execute(`
      DELETE FROM booking_clients 
      WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004')
        AND id NOT IN (SELECT DISTINCT client_id FROM bookings_v2 WHERE client_id IS NOT NULL)
    `);
    
    // --- DELETE stale drafts + slot locks ---
    await client.execute(`DELETE FROM booking_drafts WHERE is_converted = 0`);
    await client.execute(`DELETE FROM slot_locks`);
    
    // Register
    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['cleanup_imports_oct2026'],
    });
    console.log('[cleanup] Production DB cleanup complete');
  }
} catch (e) {
  console.error('[cleanup] cleanup_imports_oct2026 error:', e);
}
```

**POZOR na safeDecrypt:** `safeDecrypt` NENI importovany v db.ts! Pouzit dynamicky import jako existujici encrypt_pii_p1 migrace (radek 1441):
```ts
const { safeDecrypt } = await import('./crypto');
```
NESMIS pridat top-level import — db.ts se loaduje brzy a crypto.ts by mohl zpusobit problemy.

**POZOR na LG-GCAL placeholder:** Klient LG-GCAL zustava (nesmazat — nema realne data, ale FK constraint ho chrání).

### Krok 4: Smazat import bookings z bookings_v2

AZ PO ulozeni navstev do karet:

```sql
-- Smazat ics_import bookings
DELETE FROM bookings_v2 WHERE source = 'ics_import';

-- Smazat gcal_import bookings
DELETE FROM bookings_v2 WHERE source = 'gcal_import';
```

### Krok 5: Vycistit fake/testovaci klienty (Task #3 overlap)

Po analyze dat z Kroku 1:
```sql
-- Smazat bookings fake klientu
DELETE FROM bookings_v2 WHERE client_id IN (
  SELECT id FROM booking_clients 
  WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004')
);

-- Smazat fake klienty (pokud nemaji realne bookings)
DELETE FROM booking_clients 
WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004')
  AND id NOT IN (SELECT DISTINCT client_id FROM bookings_v2 WHERE client_id IS NOT NULL);
```

**POZNAMKA k HynekSvoboda:** Tento klient je z ICS importu (radek 1049 db.ts). Mohl byt realny klient! Overit s uzivatelem pred smazanim.

### Krok 6: Odstranit migrace ktere re-importuji data

V `lib/db.ts`:
- Radek 1017: `DELETE FROM bookings_v2 WHERE source = 'ics_import' AND date < '2026-09-21'` — uz nebude potreba (vse smazane)
- Radky 1020-1105: cela migrace `ics_reimport_sep2026_v2` — uz nebude potreba
- Radek 1035: `DELETE FROM bookings_v2 WHERE source IN ('ics_import', 'gcal_import')` — uz nebude potreba

Tyto bloky je treba SMAZAT z db.ts, aby se pri dalsi inicializaci znovu nespoustely.

### Krok 7: Cleanup v booking-queries.ts

Na radku 166-169 je specialni handling pro `gcal_import`:
```ts
if (String(r.source) === 'gcal_import') {
  const n = safeDecrypt(r.notes_encrypted...) ?? (r.notes...);
  if (n) return n;
}
```
Po smazani gcal_import bookings toto uz nebude potreba → smazat.

## Implementacni varianta

### DOPORUCENO: One-time migrace v db.ts
Pridat novou one-time migraci do `lib/db.ts`:
1. **gcal_import:** TypeScript migrace (Krok 3 vyse) — decrypt notes, match nickname, pricist visits, smazat bookings
2. **ics_import:** SQL prepocet visits + delete bookings (Krok 2 + 4)
3. **Fake klienti:** SQL delete (Krok 5)
4. **Drafty + locks:** SQL delete (Krok 8 + 9)
5. **Kod cleanup:** Smazat stare migrace + gcal handling (Krok 6 + 7)

Vse se spusti automaticky pri deployi. Migrace je idempotentni (kontroluje _migrations tabulku).

## Soubory k uprave

| Soubor | Zmena |
|--------|-------|
| `lib/db.ts` ~1015-1105 | Smazat stare ics_import migrace, pridat novou cleanup migraci |
| `lib/booking-queries.ts` ~166-169 | Smazat gcal_import special handling (po cleanup) |
| Turso DB | SQL queries pro analyzu a cleanup |

### Krok 8: Vycistit booking_drafts

Smazat stare nekonvertovane drafty:
```sql
DELETE FROM booking_drafts WHERE is_converted = 0;
```

Tabulka `booking_drafts` (db.ts:669) obsahuje TG bot drafty. Nekonvertovane (`is_converted = 0`) jsou stale/expired a nemaji se zobrazovat.

### Krok 9: Vycistit slot_locks

Smazat vsechny zamky:
```sql
DELETE FROM slot_locks;
```

Tabulka `slot_locks` (db.ts:863) obsahuje docasne zamky slotu behem booking procesu. Vsechny stare zamky jsou expired a mohou se bezpecne smazat.

## Kompletni sekvence pro implementatora

### Faze A: TypeScript migrace v db.ts (deploy = automaticky spusti)

Pridat do `initializeDatabase()` v `lib/db.ts` novou migraci `cleanup_imports_oct2026`:

1. **gcal_import visits → klient karty** (TypeScript — viz Krok 3 vyse, vyzaduje safeDecrypt)
2. **ics_import visits prepocet** (SQL):
   ```sql
   UPDATE booking_clients SET total_visits = (
     SELECT COUNT(*) FROM bookings_v2 
     WHERE bookings_v2.client_id = booking_clients.id
       AND bookings_v2.status IN ('confirmed', 'completed', 'in_progress')
   ), updated_at = CURRENT_TIMESTAMP
   WHERE client_number LIKE 'ICS-%';
   ```
3. **Delete import bookings** (SQL):
   ```sql
   DELETE FROM bookings_v2 WHERE source IN ('gcal_import', 'ics_import');
   ```
4. **Delete fake klient bookings** (SQL):
   ```sql
   DELETE FROM bookings_v2 WHERE client_id IN (
     SELECT id FROM booking_clients 
     WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004')
   );
   DELETE FROM booking_clients 
   WHERE nickname IN ('Miloslav2208', 'Vladimir1806', 'Martin2004')
     AND id NOT IN (SELECT DISTINCT client_id FROM bookings_v2 WHERE client_id IS NOT NULL);
   ```
5. **Delete drafts + locks** (SQL):
   ```sql
   DELETE FROM booking_drafts WHERE is_converted = 0;
   DELETE FROM slot_locks;
   ```
6. **Register migration:**
   ```sql
   INSERT INTO _migrations (name) VALUES ('cleanup_imports_oct2026');
   ```

### Faze B: Kod cleanup (ve stejnem commitu)

1. **db.ts:** Smazat stare migrace (radky ~1015-1105): ics_import delete, ics_reimport_sep2026_v2
2. **booking-queries.ts:** Smazat radky 166-169 (gcal_import special handling pro clientNickname)

## Rizika
- **FK constraint:** booking_clients.id se referuji z bookings_v2.client_id. Pokud smazeme klienta co ma bookings → FK error. VZDY smazat bookings PRED klienty.
- **LG-GCAL placeholder:** Nesmazat! Muze mit FK reference.
- **Realne klienty z ICS:** Nekteri ICS klienti (HynekSvoboda, Pepicek1007, atd.) mohou byt skutecni lide. Smazat jen bookings, zachovat klienty s prepocitanymi visity.
- **booking_drafts:** Mazeme jen `is_converted = 0`. Konvertovane drafty (`is_converted = 1`) jsou historicke zaznamy a zustavaji.
