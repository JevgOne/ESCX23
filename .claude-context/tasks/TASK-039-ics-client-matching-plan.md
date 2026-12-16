# PLAN: Napárovat ICS klienty na booking_clients + smazat staré ICS bookings

**Datum:** 2026-09-20

---

## Požadavky

1. **Smazat staré ICS bookings** — zbavit se importovaných rezervací z minulosti
2. **Napárovat ICS klienty** — zajistit že bot pozná stálé klienty (správné `total_visits` a `trust_level`)

---

## Analýza současného stavu

### ICS import (db.ts:768-856)

Migrace `ics_import_sep2026` importovala 17 bookingů (2026-09-21 až 2026-09-26) pro 5 dívek.

**Klienti vytvoření ICS importem:**

| Nickname | Girl | Date | Note |
|----------|------|------|------|
| mila12 | Kim | 09-21 | |
| Vojtech Salomoun | Kim | 09-21 | Opakuje se (i Viktoria 09-26 jako "Vojtech2109") |
| Henry2109 | Caty | 09-21 | |
| Cizinec140301 | Emily | 09-22 | |
| Klient23071 | Emily | 09-22 | |
| HynekSvoboda | Emily | 09-22 | |
| Lukas01/26b | Emily | 09-22 | |
| Belkacem0402 | Emily | 09-22 | |
| David 2309 | Kim | 09-22 | |
| Nov0412 | Viktoria | 09-22 | |
| Kl0711 | Nika | 09-23 | |
| Tcr 2109 | Nika | 09-23 | |
| N0172 HIGH SOCKS | Emily | 09-24 | |
| NO1108 | Emily | 09-24 | |
| Novy999 | Emily | 09-24 | Jméno naznačuje "nový" klient |
| Pepicek1007 | Nika | 09-25 | |
| Vojtech2109 | Viktoria | 09-26 | Může být stejný člověk jako "Vojtech Salomoun" |

**Jak ICS import vytvářel klienty (db.ts:812-831):**
- Hledá existující `booking_clients` podle `nickname`
- Pokud neexistuje → INSERT s `client_number = 'ICS-N'`, `trust_level = 'verified'`, `total_visits = 1`
- Pokud existuje → použije existující `id` (nezvyšuje `total_visits`)

### Struktura booking_clients

```
id, client_number, nickname, phone_encrypted, phone_hmac, telegram_id,
source, trust_level, total_visits, total_spent, no_show_count, deep_link_token
```

**Klientské typy:**
- `LG-N` — registrovaní přes Telegram bot (`source = 'telegram'`, `telegram_id` set)
- `ICS-N` — importovaní z Google Calendar (`source = 'phone'`, `trust_level = 'verified'`)
- `SYSTEM` (id=0) — systémový klient pro pauzy

### Jak total_visits ovlivňuje booking flow

**booking-flow.ts:230:** `if (visits === 0 || trustLevel === 'new')` → nový klient → jen 30/60 min
**booking-flow.ts:419:** `const isNewClient = visits === 0 || trustLevel === 'new'` → pending status (antispam)
**booking-actions.ts:388:** `total_visits = total_visits + 1` — inkrementuje se PO dokončení bookingu

---

## Problém

ICS klienti mají `total_visits = 1`, ale to se NESČÍTÁ s bot klienty. Pokud "Vojtech Salomoun" si později zaregistruje Telegram a zarezervuje přes bot → nový `LG-N` záznam s `total_visits = 0` → bot ho považuje za nového klienta.

**Reálný scénář:**
1. ICS import vytvořil `ICS-5` pro "Vojtech Salomoun" (1 návštěva, verified)
2. Vojtech si aktivuje bot a zaregistruje se → nový `LG-12` s `total_visits = 0, trust_level = 'new'`
3. Bot ho omezí na 30/60 min a bude chtít antispam potvrzení — ALE je to stálý klient!

### Co s tím?

Problém je že ICS nicknames (operátorské kódy) NELZE automaticky párovat s Telegram nicknames — jsou to úplně jiné identifikátory. "mila12" v kalendáři ≠ "Milana" v Telegram botu.

**Párování je možné POUZE:**
- Ručně (operátorka ví kdo je kdo)
- Nebo: ICS klient si v budoucnu zarezervuje přes bot → operátorka ručně sloučí záznamy v admin panelu

---

## Navržené řešení

### Krok 1: Smazat staré ICS bookings

**Soubor: `lib/db.ts`** — přidat do `ensureMigrations()` (po ICS import bloku):

```ts
// Clean up: delete ICS bookings in the past
try {
  const cleanupDone = await client.execute({
    sql: `SELECT 1 FROM _migrations WHERE name = ?`,
    args: ['ics_cleanup_past'],
  });
  if (cleanupDone.rows.length === 0) {
    await client.execute({
      sql: `DELETE FROM bookings_v2 WHERE source = 'ics_import' AND date < '2026-09-21'`,
      args: [],
    });
    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['ics_cleanup_past'],
    });
    console.log('[db] Deleted past ICS bookings (before 2026-09-21)');
  }
} catch (e) {
  console.error('[db] ICS cleanup error:', e);
}
```

**Poznámka:** Všech 17 ICS bookingů je od 2026-09-21 do 2026-09-26 — všechny jsou v BUDOUCNOSTI (dnes je 2026-09-20). Pokud existují starší ICS bookings z předchozího importu (TASK-ICS-IMPORT-plan.md zmiňoval 21 bookingů z 09-15 až 09-18), ty se smažou. Pokud žádné nejsou, DELETE neudělá nic.

**Alternativa:** Pokud uživatel chce smazat i klienty bez jiných bookingů:

```sql
-- Smazat osiřelé ICS klienty (nemají žádné platné bookings)
DELETE FROM booking_clients
WHERE client_number LIKE 'ICS-%'
  AND id NOT IN (SELECT DISTINCT client_id FROM bookings_v2);
```

### Krok 2: Aktualizovat total_visits pro ICS klienty

ICS import nastavil `total_visits = 1` pro každého klienta, ale klient může mít VÍC bookingů v importu. Správný `total_visits` by měl odpovídat počtu bookingů.

```ts
// Fix total_visits for ICS clients based on actual booking count
try {
  const fixDone = await client.execute({
    sql: `SELECT 1 FROM _migrations WHERE name = ?`,
    args: ['ics_fix_visits'],
  });
  if (fixDone.rows.length === 0) {
    await client.execute({
      sql: `UPDATE booking_clients SET
              total_visits = (
                SELECT COUNT(*) FROM bookings_v2
                WHERE bookings_v2.client_id = booking_clients.id
                  AND bookings_v2.status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
              ),
              updated_at = CURRENT_TIMESTAMP
            WHERE client_number LIKE 'ICS-%'`,
      args: [],
    });
    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['ics_fix_visits'],
    });
    console.log('[db] Fixed total_visits for ICS clients');
  }
} catch (e) {
  console.error('[db] ICS fix visits error:', e);
}
```

**Efekt:** "Vojtech Salomoun" (ICS import 09-21) a "Vojtech2109" (ICS import 09-26) jsou RŮZNÉ záznamy — ale pokud jsou stejná osoba, operátorka by je měla sloučit ručně. Automatické párování podle jména je nespolehlivé.

### Krok 3: Nastavit trust_level = 'regular' pro klienty s 2+ návštěvami

```ts
// Promote ICS clients with multiple visits to 'regular'
try {
  await client.execute({
    sql: `UPDATE booking_clients SET
            trust_level = 'regular',
            updated_at = CURRENT_TIMESTAMP
          WHERE client_number LIKE 'ICS-%'
            AND total_visits >= 2
            AND trust_level = 'verified'`,
    args: [],
  });
} catch { /* OK */ }
```

**Toto je volitelné.** Aktuálně jsou všichni ICS klienti `verified` s `total_visits >= 1`, což je dost na to aby nebyli považováni za "new" (protože check je `visits === 0 || trustLevel === 'new'`).

---

## Krok 4 (VOLITELNÝ): Admin UI pro manuální merge klientů

Toto NENÍ součást aktuálního tasku, ale pro budoucnost:

Operátorka by měla mít možnost v admin panelu:
1. Vyhledat klienta podle jména
2. Vidět duplicitní záznamy (ICS-5 "Vojtech Salomoun" a LG-12 "Vojta")
3. Sloučit je: přesunout bookings z ICS-5 na LG-12, sečíst total_visits, smazat ICS-5

---

## Soubory k editaci

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | 2 nové migrace: `ics_cleanup_past` (DELETE staré bookings) + `ics_fix_visits` (UPDATE total_visits) |

**Celkem: 1 soubor, ~30 řádků**

---

## Co NEMĚNIT

- ICS import migraci (`ics_import_sep2026`) — je jednorázová, už proběhla
- `booking-flow.ts` — logika pro new/regular klienty je správná
- `tool-handlers.ts` — registrace nových klientů je správná
- `booking-actions.ts` — inkrementace total_visits po dokončení je správná

---

## Důležité poznámky

1. **Automatické párování ICS ↔ Telegram klientů NENÍ možné.** ICS nicknames (operátorské kódy jako "mila12", "N0172 HIGH SOCKS") nemají žádný vztah k Telegram jménům. Párování musí být ruční.

2. **Všech 17 ICS bookingů je v BUDOUCNOSTI** (09-21 až 09-26). DELETE `WHERE date < '2026-09-21'` smaže pouze bookings z PŘEDCHOZÍHO ICS importu (pokud existují, viz TASK-ICS-IMPORT-plan.md — 21 bookingů z 09-15 až 09-18).

3. **ICS klienti jsou `verified` s `total_visits = 1`** → bot je NEPOVAŽUJE za nové (check: `visits === 0 || trustLevel === 'new'`). Pro tyto klienty NENÍ problém s omezenými délkami ani antispam potvrzením. Problém nastane POUZE pokud si tentýž člověk vytvoří NOVÝ účet přes Telegram bot.

4. **Osiřelí ICS klienti:** Po DELETE starých bookings mohou v `booking_clients` zůstat záznamy bez bookingů. Krok 1 obsahuje volitelný SQL pro jejich smazání. Nedoporučuji mazat automaticky — operátorka může chtít zachovat klientskou historii.

5. **total_spent:** ICS import NENASTAVUJE `total_spent` (zůstává 0). Správně by mělo být `total_spent = SUM(price)` ze všech bookingů. Pokud je to důležité, přidat do migrace:
   ```sql
   UPDATE booking_clients SET
     total_spent = COALESCE((
       SELECT SUM(price) FROM bookings_v2
       WHERE bookings_v2.client_id = booking_clients.id
         AND bookings_v2.status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired')
     ), 0)
   WHERE client_number LIKE 'ICS-%'
   ```
