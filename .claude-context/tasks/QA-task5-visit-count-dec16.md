# QA Report — TASK #5: Fix Visit Count Bug After Client Merge
**Datum:** 2026-12-16
**Kontrolor:** kontrolor agent

---

## Výsledek: SCHVÁLENO s poznámkou

---

## 1. Porovnání s plánem (reverzní kontrola)

Plán (`PLAN-gcal-visits-trust-dec16.md`) definoval 3 kroky:

| Krok | Zadání | Implementace | Stav |
|------|--------|--------------|------|
| Step 1 | `getClientDetail`: přidat `computed_visits` subquery, použít místo `bc.total_visits` | ✅ Přidáno (řádky 225-226), použito na řádcích 280, 291 | OK |
| Step 2 | `getClientList`: přidat `computed_visits` subquery, použít v mapování + sort | ✅ Přidáno (řádky 186-187), sort řádek 164, mapování řádek 206 | OK |
| Step 3 | `mergeClients`: recompute stats z bookings místo sčítání counterů | ✅ Implementováno (řádky 357-391) | OK |

---

## 2. Analýza `lib/client-queries.ts` — `getClientDetail`

**computed_visits subquery (řádky 225-226):**
```sql
(SELECT COUNT(*) FROM bookings_v2 b WHERE b.client_id = bc.id
 AND b.status IN ('completed', 'confirmed', 'in_progress')) AS computed_visits
```

**Odchylka od plánu:** Plán specifikoval `status IN ('completed')` — implementace rozšiřuje na `('completed', 'confirmed', 'in_progress')`.

**Hodnocení: Akceptovatelné** — zahrnutí `confirmed` a `in_progress` dává smysl pro zobrazení "aktivních" návštěv. Konzistentní s `getClientList` a `getClientGirlStats`. Nicméně **stojí za zmínku** jako záměrná odchylka od původního plánu.

**Použití v mapování:**
- Řádek 280: `totalVisits: Number(r.computed_visits ?? r.total_visits)` — OK, fallback na stored counter je bezpečný
- Řádek 291: `regularSince: Number(r.computed_visits ?? r.total_visits) >= 5 ? 5 : null` — OK, konzistentní použití

---

## 3. Analýza `lib/client-queries.ts` — `getClientList`

**computed_visits subquery (řádky 186-187):**
```sql
(SELECT COUNT(*) FROM bookings_v2 b WHERE b.client_id = bc.id
 AND b.status IN ('completed', 'confirmed', 'in_progress')) AS computed_visits
```
Identické s `getClientDetail` — konzistentní.

**Sort (řádek 164):**
```ts
case 'visits':
  orderBy = 'computed_visits DESC';
  break;
```
Plán navrhoval buď subquery sort nebo zachování `bc.total_visits`. Implementace referencuje `computed_visits` alias přímo v ORDER BY — toto funguje v SQLite (alias z SELECT je dostupný v ORDER BY). OK.

**Default sort (řádek 176):**
```ts
default:
  orderBy = `CASE bc.trust_level WHEN 'vip' THEN 0 ... END, bc.total_visits DESC, bc.nickname`;
```
Default sort stále používá `bc.total_visits`, ne `computed_visits`. **Záměrné rozhodnutí** — pro výchozí řazení se preferuje stored counter (výkonnostní důvod), computed je jen pro explicitní sort=visits. Přijatelné.

**Mapování (řádek 206):**
```ts
totalVisits: Number(r.computed_visits ?? r.total_visits),
```
OK.

---

## 4. Analýza `lib/client-actions.ts` — `mergeClients`

**Recompute stats (řádky 357-364):**
```sql
SELECT
  SUM(CASE WHEN status IN ('completed', 'confirmed', 'in_progress') THEN 1 ELSE 0 END) AS visit_count,
  COALESCE(SUM(CASE WHEN status = 'completed' THEN price ELSE 0 END), 0) AS spent,
  SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS no_show_count
FROM bookings_v2 WHERE client_id = ?
```

Plán navrhl SQLite-safe CASE syntax (bez FILTER) — implementace to správně používá. OK.

**Pořadí operací:**
1. Bookings přesunuty na `keepId` (řádky 333-335)
2. Contacts, telegram_users, booking_drafts přesunuty
3. Recompute stats — dotaz běží na `keepId` POTÉ, co jsou bookings přesunuty ✅

Toto je klíčové — statistiky se recomputují ze sjednoceného stavu, ne z dílčích.

**UPDATE query (řádky 369-391) — NALEZENA POTENCIÁLNÍ CHYBA:**

```sql
notes = CASE
  WHEN notes IS NULL OR notes = '' THEN ?
  WHEN ? IS NULL OR ? = '' THEN notes
  ELSE notes || char(10) || '---' || char(10) || 'Slouceno z ' || ? || ':' || char(10) || ?
END
```

Args: `[computedVisits, computedSpent, computedNoShow, mergeRow.notes, mergeRow.notes, mergeRow.notes, String(mergeRow.client_number), mergeRow.notes ? String(mergeRow.notes) : '', keepId]`

**Problém:** `mergeRow.notes` je `unknown` typ z libSQL. Je bezpečně přetypován jako `mergeRow.notes ? String(mergeRow.notes) : null`, ale ve 2. a 3. `?` placeholder se posílá `mergeRow.notes` přímo (řádky 386-387) bez přetypování:

```ts
args: [
  computedVisits,
  computedSpent,
  computedNoShow,
  mergeRow.notes ? String(mergeRow.notes) : null,  // 4. arg - OK
  mergeRow.notes, mergeRow.notes,                   // 5. a 6. arg — raw `unknown`
  String(mergeRow.client_number),                   // 7. arg
  mergeRow.notes ? String(mergeRow.notes) : '',     // 8. arg
  keepId,
]
```

**Reálný dopad:** libSQL akceptuje `unknown` v args (interno to převádí), takže to pravděpodobně nerozbije runtime. Ale je to nekonzistentní a TypeScript by mohl protestovat.

**Závěr:** Nízká priorita, ale doporučeno opravit `mergeRow.notes` → `mergeRow.notes ? String(mergeRow.notes) : null` na řádcích 386-387 pro konzistenci.

---

## 5. Drobná odchylka — `computed_visits` zahrnuje více statusů

Plán: `status IN ('completed')`
Implementace: `status IN ('completed', 'confirmed', 'in_progress')`

Toto je konzistentní rozhodnutí napříč `getClientDetail`, `getClientList`, `getClientGirlStats` a `mergeClients` (vše stejný set statusů). Implementátor pravděpodobně záměrně rozšířil definici "návštěvy" na všechny aktivní/dokončené stavy. Je to přijatelné, ale mělo by být zdokumentováno.

---

## Závěr

TASK #5 je implementován správně. Hlavní bug (counter drift po merge) je opraven — recompute běží po přesunu bookings a `computed_visits` se zobrazuje na detail i list stránce.

**Dvě poznámky:**
1. `mergeRow.notes` raw `unknown` typ v args řádky 386-387 — doporučeno přetypovat
2. `computed_visits` zahrnuje `confirmed`/`in_progress` nad rámec plánu — záměrné, ale stojí za zmínku

**SCHVÁLENO.**
