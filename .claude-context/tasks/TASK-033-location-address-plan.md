# PLAN: Přidat přesnou adresu do locations

**Datum:** 2026-09-21

---

## Problém

Bot říká "Nacházíme se v oblasti Žižkov, Praha 3" ale uživatel chce přesnější adresu: "Praha 3 Kostnické náměstí".

---

## Analýza současného stavu

### Tabulka `locations` — sloupec `address` UŽ EXISTUJE

Schema (docs/secretstory-export/locations.sql):
```sql
CREATE TABLE locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    address TEXT,           -- ← UŽ EXISTUJE, ale prázdný
    postal_code TEXT,
    city TEXT NOT NULL,
    district TEXT,
    coordinates TEXT,
    ...
)
```

### Aktuální data v DB:

| id | name | display_name | address | district |
|----|------|-------------|---------|----------|
| 1 | praha-2 | Praha 2 | Vinohrady | Praha 2 |
| ? | praha-3 | Praha 3 — Žižkov | NULL | Praha 3 |
| ? | praha-5 | Praha 5 — Anděl | NULL | Praha 5 |

Praha 3 a Praha 5 byly přidány skriptem `scripts/add-locations.mjs` BEZ adresy.

### Kde bot zobrazuje lokaci:

1. **`getCalendarGirls()`** (`booking-queries.ts:66`): `l.display_name AS location_name`
   → Vrací pouze `display_name` (např. "Praha 3 — Žižkov")

2. **`getAvailableGirls` tool** (`tool-handlers.ts:150`): `📍 ${g.location}`
   → Zobrazuje `locationName` z CalendarGirl (= display_name)

3. **`checkAvailability` tool** (`tool-handlers.ts:396`): `location: girl.locationName`
   → Stejné — display_name

4. **Booking confirmation** (`booking-flow.ts:504`): `, ${location}`
   → display_name z locations tabulky

5. **System prompt** (`system-prompt.ts:52`):
   `Adresa: pouze mestska cast (Praha 2 — Vinohrady), presna 1h pred terminem`
   → Bot je INSTRUOVÁN sdílet přesnou adresu POUZE 1h před termínem

### Důležité: Bezpečnostní pravidlo

System prompt říká: **"Adresa: pouze mestska cast, presna 1h pred terminem"**.
To je bezpečnostní opatření — přesná adresa se sdílí až těsně před schůzkou.

Uživatel (majitel) ale chce aby bot říkal "Kostnické náměstí, Praha 3" rovnou. To je jeho rozhodnutí — upravíme system prompt.

---

## Řešení

### Krok 1: UPDATE adresy v DB

**Soubor: `lib/db.ts`** — přidat do `ensureMigrations()` (po OPTIONAL_MIGRATIONS):

```typescript
// Set exact addresses for locations
try {
  await client.execute({
    sql: `UPDATE locations SET address = ? WHERE name = ?`,
    args: ['Kostnické náměstí', 'praha-3'],
  });
  await client.execute({
    sql: `UPDATE locations SET address = ? WHERE name = ?`,
    args: ['Karlovo náměstí', 'praha-2'],
  });
} catch { /* OK */ }
```

**Adresy potvrzeny uživatelem:**
- Praha 3 (Žižkov) → **Kostnické náměstí**
- Praha 2 (Nové Město) → **Karlovo náměstí**
- Praha 5 (Anděl) → zjistit co je v DB (display_name "Praha 5 — Anděl" je dostatečný)

### Krok 2: Přidat `address` do CalendarGirl

**Soubor: `lib/booking-queries.ts`**

Interface CalendarGirl (řádek 12):
```typescript
export interface CalendarGirl {
  id: number;
  name: string;
  photoUrl: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  locationName: string | null;
  locationAddress: string | null;  // ← PŘIDAT
  isWorking: boolean;
}
```

SQL dotaz (řádek 66):
```sql
l.display_name AS location_name,
l.address AS location_address,    -- ← PŘIDAT
```

Mapping (řádek 107):
```typescript
locationAddress: r.location_address ? String(r.location_address) : null,
```

### Krok 3: Zobrazit adresu v bot response

**Soubor: `lib/telegram-ai/tool-handlers.ts`**

V `getAvailableGirls` (řádek 150):
```typescript
// Současný kód:
(g.location ? `\n📍 ${g.location}` : '')

// Nový kód:
(g.location ? `\n📍 ${g.location}${g.locationAddress ? ' — ' + g.locationAddress : ''}` : '')
```

Analogicky přidat `locationAddress` do `girls` pole (řádek 139):
```typescript
location: cg.locationName,
locationAddress: cg.locationAddress,  // ← PŘIDAT
```

V `checkAvailability` (řádek 396):
```typescript
location: girl.locationName,
locationAddress: girl.locationAddress,  // ← PŘIDAT
```

### Krok 4: Zobrazit adresu v booking confirmation

**Soubor: `lib/telegram-ai/booking-flow.ts`**

V `handleDurationSelected` (řádek 248):
```typescript
const location = calGirl?.locationName ?? null;
```
Změnit na:
```typescript
const locationName = calGirl?.locationName ?? null;
const locationAddress = calGirl?.locationAddress ?? null;
const location = locationName
  ? (locationAddress ? `${locationName} — ${locationAddress}` : locationName)
  : null;
```

Analogicky v `handleConfirm` (řádky 484-492) a `handleBack` + notification (řádky 530+).

### Krok 5: Upravit system prompt

**Soubor: `lib/telegram-ai/system-prompt.ts`** — řádek 52

Současný kód:
```
- Adresa: pouze mestska cast (Praha 2 — Vinohrady), presna 1h pred terminem
```

Nový kód:
```
- Adresa: rikej klientum adresu vcetne ulice/namesti (napr. "Kostnické náměstí, Praha 3"). Presne cislo popisne a dalsi detaily posli 1h pred terminem.
```

---

## Soubory k editaci

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | UPDATE locations SET address |
| `lib/booking-queries.ts` | Přidat `locationAddress` do CalendarGirl + SQL |
| `lib/telegram-ai/tool-handlers.ts` | Zobrazit adresu v getAvailableGirls + checkAvailability |
| `lib/telegram-ai/booking-flow.ts` | Zobrazit adresu v booking confirmation |
| `lib/telegram-ai/system-prompt.ts` | Upravit pravidlo o adresách |

**Celkem: 5 souborů, ~20 řádků kódu**

---

## Odpovědi od uživatele

1. **Praha 2** → Karlovo náměstí (POTVRZENO)
2. **Praha 3** → Kostnické náměstí (POTVRZENO)
3. **Praha 5** → zjistit z DB, display_name "Anděl" je dostatečný
4. **Sdílení adresy** → uživatel říká "ať aspoň cca vědí" → sdílet oblast/náměstí HNED, přesné číslo popisné stále 1h předem

---

## Co NEMĚNIT

- `display_name` v locations — zůstává "Praha 3 — Žižkov" (krátký identifikátor pro kalendář a UI)
- `address` se přidává NAVÍC k display_name, ne místo něj
- Operator panel (QuickBookingPanel, kalendář) — používá display_name, nepotřebuje přesnou adresu
