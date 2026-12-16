# TASK-FIX-CLIENT-CARD: Analýza klientské karty — trust score meter

## Stav: ANALYZOVÁNO
**Datum:** 2026-12-01

---

## 1. Commit 0e97938 — dostal se na produkci?

**ANO.** `git log origin/main..HEAD` je prázdný — commit `0e97938` JE pushnutý na origin. Vercel by měl mít tuto verzi deploynutou.

**Co commit obsahuje (19 souborů, +575/-13):**
- `app/booking/clients/[id]/page.tsx` — přidán Trust Score meter (třetí karta), girl notes sekce, no-show/cancel badges v historii, "Bez historie" pro nulové návštěvy
- `lib/trust-score.ts` — NOVÝ soubor, celý trust score systém (0-200, +10/-30/-15/-5)
- `lib/girl-notes-actions.ts` — NOVÝ soubor, per-girl poznámky ke klientům
- `lib/client-queries.ts` — přidán `trustScore` field do `ClientDetail` a `ClientListItem`
- `lib/db.ts` — migrace `ALTER TABLE booking_clients ADD COLUMN trust_score INTEGER DEFAULT 100`
- `components/booking/GirlNoteEditor.tsx` — NOVÝ soubor
- Plus: booking-flow integrace, cron confirmations, favicon, dashboard sort

---

## 2. Trust Score Meter v page.tsx — JE tam?

**ANO, kód je přítomen** (řádky 302-337). Zobrazuje:
- Název: "Trust Score"
- Hodnota: `{client.trustScore}/200`
- Progress bar s barevným gradientem
- Červený marker na 20% (threshold 40/200)
- Textový popis (BLOKOVAN / Nizka duveryhodnost / Duveryhodny klient)

---

## 3. client-queries.ts — dotahuje trust_score z DB?

**ANO.** 
- `getClientDetail()` (řádek 275): `trustScore: Number(r.trust_score ?? 100)`
- `getClientList()` (řádek 203): `trustScore: Number(r.trust_score ?? 100)`
- SQL select obsahuje `bc.*` takže `trust_score` se vrací automaticky

---

## 4. DB migrace trust_score — proběhla?

**Migrace je v kódu** (lib/db.ts řádek 95):
```sql
ALTER TABLE booking_clients ADD COLUMN trust_score INTEGER DEFAULT 100
```
Plus index (řádek 1429):
```sql
CREATE INDEX IF NOT EXISTS idx_bc_trust_score ON booking_clients(trust_score)
```

**POTENCIÁLNÍ PROBLÉM:** Migrace se spouští v `initializeDatabase()`. Pokud se tato funkce na produkci nevolá (nebo se volá jen jednou a pak se cachuje), sloupec `trust_score` může v DB chybět. V tom případě `r.trust_score` bude `undefined` a fallback `?? 100` by měl fungovat — ale trust score by se nikdy neaktualizoval.

**Ověření potřeba:** Zkontrolovat v produkční DB jestli sloupec existuje.

---

## 5. CSS Layout problém — 3 metry v 2-sloupcovém gridu

**NALEZEN BUG:**

`.mc-meters-row` má:
```css
grid-template-columns: 1fr 1fr;  /* 2 sloupce */
```

Ale v JSX jsou **3 meter karty**:
1. Duveryhodnost (trust level)
2. Spolehlivost (reliability %)  
3. Trust Score (0-200)

Třetí karta se zobrazí na novém řádku, ale zabere jen 1 sloupec z 2 — vypadá asymetricky.

**Na mobile (< 900px):** `grid-template-columns: 1fr` — všechny 3 karty pod sebou, to je OK.

**FIX:** Změnit na `grid-template-columns: repeat(3, 1fr)` nebo `1fr 1fr 1fr`. Na tabletu (< 900px) nechat `1fr`.

---

## 6. Girl Notes — fungují?

**Kód je kompletní:**
- `lib/girl-notes-actions.ts` — CRUD pro per-girl poznámky
- `client_girl_notes` tabulka s CREATE TABLE IF NOT EXISTS
- Na page.tsx se volá `getAllGirlNotesForClient(clientId).catch(() => [])` — s catch fallbackem
- Zobrazení je podmíněno `girlNotes.length > 0`

**Ale:** Pokud zatím žádná dívka nezapsala poznámku, sekce se nezobrazí (je prázdná, ne chybná).

---

## 7. Rozšířená historie — funguje?

**ANO, kód přítomen:**
- No-show badge: `{h.status === 'no_show' && <span>!</span>}` (řádky 590-592)
- Cancel reason: `{h.clientCancelReason && <div>...</div>}` (řádky 593-598)
- Mobile timeline: same badges (řádky 627-631)

**Ale:** `clientCancelReason` závisí na novém sloupci `cancellation_reason_by_client` v bookings_v2 (přidán v db.ts řádek 97). Pokud migrace neproběhla, bude vždy null — funkční, ale prázdný.

---

## SHRNUTÍ NALEZENÝCH PROBLÉMŮ

| # | Problém | Závažnost | Typ |
|---|---------|-----------|-----|
| 1 | **CSS grid 2 sloupce pro 3 meter karty** — Trust Score meter vypadá asymetricky (1 karta na celém řádku dole) | MEDIUM | CSS fix |
| 2 | **DB migrace neověřena na produkci** — sloupce trust_score a cancellation_reason_by_client nemusí existovat | HIGH | Ověření |
| 3 | **Girl notes prázdné** — pokud žádná dívka nezapsala poznámku, sekce se skrývá (not a bug, expected) | LOW | Info |

---

## DOPORUČENÝ PLÁN OPRAV

### Fix 1: CSS grid pro 3 metry
**Soubor:** `app/booking/clients/[id]/page.tsx`, řádek 783-785 (v STYLES)
```css
/* ZMĚNIT */
.mc-meters-row {
  grid-template-columns: 1fr 1fr;
}
/* NA */
.mc-meters-row {
  grid-template-columns: repeat(3, 1fr);
}
```
A v responsive breakpointu (< 900px), řádek 1074:
```css
/* Nechat 1fr pro mobile, ale přidat tablet breakpoint */
@media (max-width: 900px) {
  .mc-meters-row { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 600px) {
  .mc-meters-row { grid-template-columns: 1fr; }
}
```

### Fix 2: Ověřit DB migraci
Spustit na produkční DB:
```sql
PRAGMA table_info(booking_clients);
-- Hledat: trust_score INTEGER DEFAULT 100

PRAGMA table_info(bookings_v2);
-- Hledat: cancellation_reason_by_client TEXT
```

Pokud sloupce chybí, buď:
- Spustit manuálně ALTER TABLE
- Nebo zajistit že `initializeDatabase()` se volá při cold start

### Fix 3 (volitelný): Trust Score meter na mobile
Na 600px breakpointu se meter karty skládají pod sebe (1fr). To je OK, ale 3 karty pod sebou zabírají hodně místa. Alternativa: na mobile zobrazit trust score jako kompaktní inline verzi.

---

## SOUBORY K EDITACI

1. `app/booking/clients/[id]/page.tsx` — CSS grid fix (řádek ~783)
2. Případně ověření DB migrace na produkci (mimo kód)
