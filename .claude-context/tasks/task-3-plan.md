# Task 3: Skrýt nepracující dívky + Pauza jako typ rezervace

## Požadavek A — Skrýt nepracující dívky v mobile kalendáři

### Aktuální stav
**Soubor:** `components/booking/CalendarMobileList.tsx`

Aktuální logika (řádky 26-43):
- `sortedGirls` = seřazeno: dívky s bookings první, pak abecedně
- V hlavním seznamu se zobrazí POUZE dívky s bookings (`if (!girlBookings || girlBookings.length === 0) return null;`)
- `freeGirls` = pracující bez bookings → zobrazí se v sekci "Volné dívky" na konci
- **Nepracující dívky se v mobile listu VŮBEC nezobrazují** (ani v hlavním seznamu, ani ve "Volné dívky")

### Problém
Nepracující dívky jsou neviditelné v mobile view. Uživatel chce aby byly dostupné, ale NE v hlavním seznamu.

### Implementační plán

**Změna v `CalendarMobileList.tsx`:**

1. Přidat novou proměnnou `offGirls`:
```ts
const offGirls = sortedGirls.filter(g => !g.isWorking);
```

2. Za sekci "Volné dívky" přidat collapsible sekci "Nepracující":
```tsx
{offGirls.length > 0 && (
  <details className="cal-ml-off">
    <summary className="cal-ml-off-label">
      Nepracujici ({offGirls.length})
    </summary>
    <div className="cal-ml-free-list">
      {offGirls.map(g => (
        <span key={g.id} className="cal-ml-free-name cal-ml-off-name">
          {g.name}
        </span>
      ))}
    </div>
  </details>
)}
```

3. CSS styly (přidat do `MOBILE_LIST_STYLES`):
```css
.cal-ml-off {
  margin-top: 8px;
  padding: 12px 14px;
  background: var(--bg-soft);
  border-radius: 10px;
}
.cal-ml-off-label {
  font-size: 11px;
  color: var(--dim);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}
.cal-ml-off-label::before {
  content: '\u25B6';
  display: inline-block;
  margin-right: 6px;
  font-size: 8px;
  transition: transform 0.2s;
}
.cal-ml-off[open] .cal-ml-off-label::before {
  transform: rotate(90deg);
}
.cal-ml-off-name { opacity: 0.5; }
```

**Proč `<details>`:**
- Funguje bez JS (CLAUDE.md pravidlo #2)
- Nativní HTML5, žádný `'use client'`
- Defaultně zavřené = šetří prostor na mobilu
- Otevřením se zobrazí seznam jmen

### Dotčené soubory
- `components/booking/CalendarMobileList.tsx` — 1 soubor, ~20 řádků přidáno

---

## Požadavek B — Pauza jako typ rezervace

### Aktuální DB schema
**Soubor:** `lib/db.ts` (řádky 414-451)

```sql
CREATE TABLE bookings_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,          -- ← problém: NOT NULL
  girl_id INTEGER NOT NULL,
  ...
  status TEXT CHECK (status IN ('draft','pending','confirmed',...)),
  channel TEXT CHECK (channel IN ('phone','telegram','whatsapp','admin','sms')),
  source TEXT,
  notes TEXT,
  ...
)
```

**Klíčové zjištění:**
- **Žádný sloupec `booking_type` nebo `type` neexistuje**
- `client_id` je `NOT NULL` — pauza nemá klienta
- `channel` a `source` jsou pro komunikační kanál, ne typ bookingu
- `status` CHECK constraint nepokrývá "break"/"pause"

### Dvě varianty řešení

#### Varianta 1: Nový sloupec `booking_type` (DOPORUČENO)
```sql
ALTER TABLE bookings_v2 ADD COLUMN booking_type TEXT NOT NULL DEFAULT 'booking'
  CHECK (booking_type IN ('booking', 'break'));
```

**Pro:**
- Čistý datový model, snadno rozšiřitelný (budoucí typy: 'meeting', 'cleaning', ...)
- Jasná sémantika — typ a status jsou oddělené dimenze
- Snadné filtrování v SQL

**Proti:**
- Migration (ALTER TABLE)
- Musí se ošetřit ve všech queries

#### Varianta 2: Speciální status 'break'
Přidat `'break'` do status CHECK constraint.

**Pro:** Žádný nový sloupec

**Proti:** Status a typ jsou různé dimenze (pauza má status 'confirmed', ne vlastní status)

### Implementační plán (Varianta 1 — `booking_type`)

#### 1. DB Migration (`lib/db.ts`)
Přidat za existující migrations:
```ts
// Break/pause booking type
try {
  await client.execute(
    "ALTER TABLE bookings_v2 ADD COLUMN booking_type TEXT NOT NULL DEFAULT 'booking'"
  );
} catch { /* OK — column already exists */ }
```

Pozn: SQLite neumí CHECK constraint v ALTER TABLE, ale aplikační vrstva to ošetří.

Zároveň — `client_id` je `NOT NULL`, ale pro pauzu klienta nemáme. Řešení:
- **Vytvořit systémového klienta** (id=0 nebo speciální záznam) s nickname "SYSTEM"
- NEBO: Změnit `client_id` na nullable (rizikovější, rozbije existující queries)

**Doporučení:** Systémový klient je bezpečnější — nerozbitá žádné existující queries.

```ts
// Ensure system client exists for breaks
try {
  await client.execute(`
    INSERT OR IGNORE INTO booking_clients (id, client_number, nickname, trust_level, total_visits, no_show_count)
    VALUES (0, 'SYSTEM', 'SYSTEM', 'system', 0, 0)
  `);
} catch { /* OK */ }
```

#### 2. booking-actions.ts — nová funkce `createBreak()`
```ts
export async function createBreak(input: {
  girlId: number;
  date: string;
  startTime: string;
  durationMinutes: number;
  notes?: string;
}): Promise<{ id: number } | { error: string }> {
  const user = await requireBooking();

  // Calculate end time
  const [h, m] = input.startTime.split(':').map(Number);
  const endMin = h * 60 + m + input.durationMinutes;
  const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;

  // Conflict check (same as createBooking, with BREAK_MINUTES buffer)
  // ... (reuse existing logic)

  const result = await db.execute({
    sql: `INSERT INTO bookings_v2 (
      client_id, girl_id, date, start_time, end_time,
      duration_minutes, price, points_earned, status, channel,
      source, booking_type, notes, created_by,
      created_at, updated_at
    ) VALUES (0, ?, ?, ?, ?, ?, 0, 0, 'confirmed', 'admin', 'manual', 'break', ?, ?,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    args: [input.girlId, input.date, input.startTime, endTime,
           input.durationMinutes, input.notes ?? 'Pauza', user.id],
  });

  return { id: Number(result.lastInsertRowid) };
}
```

#### 3. booking-queries.ts — rozšířit CalendarBooking typ
Přidat do `CalendarBooking` interface:
```ts
bookingType: string; // 'booking' | 'break'
```

V `getCalendarBookings()` přidat do SELECT:
```sql
COALESCE(b.booking_type, 'booking') AS booking_type
```

A do mapping:
```ts
bookingType: String(r.booking_type ?? 'booking'),
```

#### 4. CalendarDayView.tsx — vizuální odlišení
Přidat do `getStatusClass()` nebo novou funkci:
```ts
// V booking block renderování:
const isBreak = b.bookingType === 'break';
```

CSS třída pro pauzu:
```css
.cal-bk-break {
  background: rgba(45,212,191,0.10) !important;    /* teal */
  border-left-color: var(--teal) !important;
  border-left-style: dotted;
}
.cal-bk-break .cal-bk-client {
  color: var(--teal);
}
```

Zobrazení: místo jména klienta zobrazit "PAUZA" + notes:
```tsx
<div className="cal-bk-client">
  {isBreak ? 'Pauza' : b.clientNickname}
  ...
</div>
```

#### 5. CalendarMobileList.tsx — vizuální odlišení
Stejná logika jako DayView — jiná CSS třída a text "Pauza" místo klienta.

#### 6. NewBookingForm.tsx — přidat toggle "Pauza"
V kroku 1 (Klient) přidat toggle/checkbox:
```tsx
<label className="nbf-break-toggle">
  <input type="checkbox" checked={isBreak} onChange={...} />
  Pauza (bez klienta)
</label>
```

Pokud `isBreak = true`:
- Přeskočit krok 1 (klient) — rovnou na krok 2 (dívka)
- Krok 3 (čas): notes pole pro důvod pauzy
- Submit: volat `createBreak()` místo `createBooking()`

**Alternativa (jednodušší):** Přidat tlačítko "Pauza" přímo do kalendáře (vedle "+ Nová rezervace"), které otevře zjednodušený formulář jen s: dívka, čas, délka, poznámka.

#### 7. Slot availability — pauza blokuje sloty
Stávající logika v `getAvailableSlots()` (oba soubory) už automaticky funguje — query filtruje `status NOT IN ('expired', 'cancelled_client', 'cancelled_girl')` a pauza má status 'confirmed'. Takže pauza **automaticky blokuje sloty** bez dalších změn.

### Dotčené soubory

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | Migration: `booking_type` sloupec + systémový klient |
| `lib/booking-actions.ts` | Nová funkce `createBreak()` |
| `lib/booking-queries.ts` | Rozšířit `CalendarBooking` o `bookingType`, přidat do SELECT |
| `components/booking/CalendarDayView.tsx` | CSS + logika pro break vizuál |
| `components/booking/CalendarMobileList.tsx` | CSS + logika pro break vizuál |
| `components/booking/NewBookingForm.tsx` | Toggle pro pauzu nebo separátní tlačítko |
| `lib/telegram-ai/booking-flow.ts` | **Žádná změna** — bot pauzy nevytváří |

---

## Priorita implementace

1. **Požadavek A** (nepracující dívky) — malá změna, 1 soubor, ~20 řádků
2. **Požadavek B** (pauza) — větší feature, 6 souborů, migration + nová funkce + UI

## Otevřené otázky pro uživatele

1. **Pauza — délky:** Fixní délky (15/30/45/60 min) nebo volná?
2. **Pauza — kdo může vytvořit:** Jen operátorka/admin, nebo i dívka sama (studio)?
3. **Pauza — editace/mazání:** Může se pauza zrušit? (Pravděpodobně ano — stačí change status na 'cancelled_girl')
4. **Systémový klient vs nullable client_id:** Systémový klient (bezpečnější) nebo nullable (čistší model)?
