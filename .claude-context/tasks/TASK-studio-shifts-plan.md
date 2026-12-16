# Plán: Směny v Studio PWA + Úklid + Onboarding + Šifrování

Kompletní plán pro 4 funkce. StudioFlow bot = pouze klienti, dívky používají Studio PWA.

---

## ČÁST 1: SMĚNY V STUDIO PWA

### 1.1 Požadavky

- Dívka si v Studio PWA vybere den + typ směny
- Typy: **ranní** (10:00–16:00), **odpolední** (16:30–22:30), **celý den** (= ranní + odpolední = 10:00–22:00)
- **Minimum 2 směny povinně** za týden, další volitelné
- **Zadávání každou NEDĚLI na příští týden** (Po–Ne) — deadline neděle 22:00
- **SENIORITA** — dívky si vybírají v pořadí podle délky působení (nejstarší první). Až si senior dívka vybere, otevře se výběr pro další v pořadí.
- **KAPACITNÍ LIMIT** — systém hlídá max počet dívek na směnu/pobočku. Plná směna = nelze se přihlásit, bez zásahu admina.
- Admin schvaluje — bez schválení se nezobrazí na veřejném /rozvrh
- **Admin má absolutní override** — může kdykoliv přepsat, přidat nebo smazat směnu (bez ohledu na senioritu/kapacitu)
- **Rušit směny nelze** (dívka nemůže zrušit přihlášenou směnu — admin ano)
- Napojit na stávající `girl_schedules` + `schedule_exceptions`
- **Notifikace pokud dívka nezadala** do deadline

### 1.2 Současný stav

- Studio `/dostupnost` je **read-only** ("Rozvrh spravuje agentura")
- Studio actions existují (`app/[locale]/studio/dostupnost/actions.ts`) — `studioSaveWeeklySchedule`, `studioSetTodayOff`, `studioApplyMonthBulk` — ale **nejsou napojeny na UI** (stránka je read-only)
- Admin editor v `/admin/schedules` a `/admin/divky/[id]/dostupnost` je funkční
- `girl_schedules` nemá sloupec pro approval status

### 1.3 DB změny

#### Nová tabulka: `shift_requests`

```sql
CREATE TABLE IF NOT EXISTS shift_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  girl_id INTEGER NOT NULL,
  week_start TEXT NOT NULL,        -- YYYY-MM-DD (pondělí)
  day_of_week INTEGER NOT NULL,    -- 0=Po..6=Ne
  shift_type TEXT NOT NULL         -- 'morning' | 'afternoon' | 'fullday'
    CHECK (shift_type IN ('morning', 'afternoon', 'fullday')),
  start_time TEXT NOT NULL,        -- '10:00', '16:30', '10:00'
  end_time TEXT NOT NULL,          -- '16:00', '22:30', '22:00'
  location_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'activated')),
  approved_by INTEGER,
  approved_at DATETIME,
  reject_reason TEXT,
  seniority_rank INTEGER,            -- rank dívky v momentě submitu (audit)
  override_by INTEGER,               -- admin ID pokud přepsáno (NULL = bez override)
  override_reason TEXT,              -- volitelný důvod přepisu
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (girl_id) REFERENCES girls(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  FOREIGN KEY (override_by) REFERENCES users(id),
  UNIQUE(girl_id, week_start, day_of_week)  -- jedna směna na den
);
```

**Proč nová tabulka:** `girl_schedules` je live zdroj dat pro /rozvrh. Přidání `status` sloupce by rozbilo všechny existující queries (30+ míst v kódu které čtou `girl_schedules` s `is_active=1`). Separátní tabulka `shift_requests` je staging area → po schválení se zapíše do `girl_schedules`.

#### Flow — nedělní cyklus:

```
Neděle 00:00 — otevření výběru (SENIORITA):
  Výběr se odemyká postupně podle seniority (girls.created_at ASC)
  Rank 1 (nejstarší) vybírá první → po submitu/timeout se odemkne rank 2 → ...
  Kapacitní limit: plné směny = disabled tlačítka, nelze přihlásit
                         ↓
Neděle (celý den, deadline 22:00):
  Dívka otevře Studio → vybere směny na PŘÍŠTÍ týden (Po–Ne)
  → Systém zkontroluje: je její okno odemčené? + je kapacita volná?
  → INSERT do shift_requests (status='pending', week_start=příští pondělí)
                         ↓
Neděle 18:00 — automatická notifikace:
  Cron zkontroluje kdo NEZADAL min 2 směny
  → Push notifikace / banner v Studio: "Zadej směny na příští týden!"
                         ↓
Neděle 22:00 — deadline:
  Dívky které nezadaly → admin upozornění "XY nezadala směny"
  ⚠ Žádný postih — jen informativní notifikace pro admina
  Dívka může stále zadat i po deadline
                         ↓
Admin schvalování (kdykoliv po submitu, typicky neděle–pondělí):
  Admin vidí pending requesty v /admin/schedules
  Admin schválí → status='approved', approved_by, approved_at
  ⚠ Zatím se NEZAPISUJE do girl_schedules — jen se označí jako schválený
                         ↓
Půlnoc neděle→pondělí (00:00 Prague) — AKTIVACE:
  Cron projde všechny approved shift_requests pro week_start = dnešní pondělí
  → DELETE existující girl_schedules pro danou dívku + day_of_week
  → INSERT INTO girl_schedules z approved requestů
  → UPDATE shift_requests SET status='activated'
  → revalidate /rozvrh cache
                         ↓
Veřejný /rozvrh vidí dívku od pondělí ráno (stávající queries beze změny)
```

**Časová okna:**
- Dívka zadává: **kdykoliv** (ale primárně neděle na příští týden)
- Deadline: **neděle 22:00** Prague time
- Admin schvaluje: **kdykoliv** po submitu (typicky neděle večer nebo pondělí ráno)
- Aktivace (zápis do girl_schedules): **půlnoc neděle→pondělí** (00:00 Prague) — cron
- Rozvrh viditelný na webu: **od pondělí ráno** (po půlnoční aktivaci)

### 1.4 Shift presets pro Studio

| shift_type | Label | start_time | end_time | Odpovídá stávajícímu preset |
|------------|-------|------------|----------|----------------------------|
| `morning` | Ranní směna | 10:00 | 16:00 | `morning` / `ranni` |
| `afternoon` | Odpolední směna | 16:30 | 22:30 | `afternoon` / `odpoledni` |
| `fullday` | Celý den | 10:00 | 22:00 | `fullday` / `celodenni` |

**Pozn:** Celovečerní a noční směny NEJSOU v nabídce pro dívky — ty zadává jen admin.

### 1.5 Seniorita — pořadí výběru směn

**Princip:** Dívky si nevybírají směny všechny najednou. Pořadí se řídí délkou působení — kdo je nejdéle, vybírá první. Až si vybere (nebo uplyne její časové okno), otevře se výběr pro další.

**Implementace:**

- **Seniority rank** = `girls.created_at ASC` (nejstarší záznam = nejvyšší seniorita)
- Rank se počítá jen z aktivních dívek (`status = 'active'`)

**Mechanismus výběrových oken:**

```
Neděle 00:00 — otevření výběru pro RANK 1 (nejsenioirnější)
  Dívka s rank 1 vidí editovatelný příští týden
  Ostatní vidí: "Výběr směn se otevře v XX:XX" (locked)
                         ↓
Po X hodinách (nebo ihned po submitu rank 1):
  Otevře se výběr pro RANK 2
                         ↓
  ...pokračuje pro každý rank...
                         ↓
Neděle 22:00 — deadline (pro všechny)
  Kdo nezadal → upozornění (bez postihu)
```

**Časování oken — 2 varianty:**

**Varianta A — Časové sloty (DOPORUČENÁ):**
- Celkový čas výběru = neděle 00:00 → 22:00 = 22 hodin
- Délka okna = 22h / počet aktivních dívek (zaokrouhleno dolů)
- Příklad: 13 dívek → ~1h 41min na dívku
- Po uplynutí okna se automaticky otevře další dívka (i pokud předchozí nezadala)
- Po submitu se okno dalšího otevře ihned (nemusí čekat na konec svého slotu)

**Varianta B — Sekvenční unlock po submitu:**
- Rank 1 může zadat kdykoliv v neděli
- Rank 2 se odemkne až po submitu rank 1 (nebo po 2h timeout)
- Rank 3 po submitu rank 2 (nebo po 2h timeout od rank 2 odemčení)
- Nevýhoda: pokud senior dívka ignoruje, blokuje ostatní (timeout řeší, ale pomalejší)

**DB podpora:**

```sql
-- Výpočet ranku (query, ne nový sloupec):
SELECT id, name, created_at,
  ROW_NUMBER() OVER (ORDER BY created_at ASC) AS seniority_rank
FROM girls
WHERE status = 'active'
```

**Konfigurace v `shift_requests`** — přidat sloupec:

```sql
ALTER TABLE shift_requests ADD COLUMN seniority_rank INTEGER;
-- Uloží rank v momentě submitu pro audit/debug
```

**UI logika:**
- Server action: zjisti rank aktuální dívky, zjisti kolik dívek s nižším rankem (= vyšší seniorita) už zadalo
- Pokud předchozí rank nezadal a jeho okno ještě neuplynulo → "Čekáš na výběr senior kolegyně"
- Pokud předchozí rank zadal NEBO jeho okno uplynulo → editovatelné
- Rank 1 vidí editovatelné okamžitě (žádný predecessor)

### 1.6 Kapacitní limit — max dívek na směnu/pobočku

**Princip:** Každá pobočka (apartmán) má fyzický limit kolik dívek může pracovat současně. Systém toto hlídá automaticky — plná směna = tlačítko disabled, dívka se nemůže přihlásit.

**Aktuální pobočky:**

| Pobočka | Slug | Adresa | Doporučená kapacita |
|---------|------|--------|-------------------|
| **Praha 2** (Vinohrady) | `praha-2` | Karlovo náměstí | **3 dívky/směnu** |
| **Praha 3** (Žižkov) | `praha-3` | Kostnické náměstí | **3 dívky/směnu** |

**Pozn:** SEO texty uvádí "4 apartmány" — zbylé 2 jsou plánovány. Systém podporuje dynamický počet poboček.

**Doporučená kapacita: 3 dívky na směnu na pobočku** — každý apartmán má typicky 2-3 pokoje, 3 dívky = optimální obsazení bez přeplnění. Admin může kapacitu upravit per-location.

**DB změna — nový sloupec na `locations`:**

```sql
ALTER TABLE locations ADD COLUMN max_girls_per_shift INTEGER DEFAULT 3;
```

**Kapacita se kontroluje PER-SHIFT, PER-DAY, PER-LOCATION:**
- Ranní směna na Praha-2 má limit 3 → pokud 3 dívky už mají pending/approved request na ranní/celý den na Praha-2 v daný den → čtvrtá se nepřihlásí
- "Celý den" zabírá slot v ranní I odpolední směně (počítá se 2×)

**Počítání obsazení:**

```sql
-- Kolik dívek je na ranní směně v pondělí na Praha-2?
SELECT COUNT(*) FROM shift_requests
WHERE week_start = ?
  AND day_of_week = 0
  AND location_id = ?
  AND status IN ('pending', 'approved', 'activated')
  AND (shift_type = 'morning' OR shift_type = 'fullday')
```

**Overlap logic pro fullday:**
| shift_type přihlášky | Zabírá slot v ranní? | Zabírá slot v odpolední? |
|---------------------|---------------------|------------------------|
| `morning` | Ano | Ne |
| `afternoon` | Ne | Ano |
| `fullday` | Ano | Ano |

**UI indikace:**
- Každé tlačítko směny zobrazuje obsazenost: "Ranní (2/3)"
- Plná směna: tlačítko disabled + text "Plná směna" (červený)
- Volná: tlačítko aktivní + text "2 místa" (zelený)
- Poslední místo: tlačítko aktivní + text "1 místo!" (oranžový)

### 1.7 UI — Studio `/studio/dostupnost` (přepsání z read-only na editovatelné)

**Nový layout stránky:**

1. **Seniorita banner** (pokud výběr ještě není odemčený):
   - "Výběr směn se otevře v XX:XX — čekáš na senior kolegyně" (šedý, locked)
   - "Tvůj výběr je otevřený! Zbývá X:XX" (zelený, editovatelné)

2. **Deadline banner** (zobrazí se pokud je neděle nebo směny nejsou zadané):
   - Neděle před deadline: "Zadej směny na příští týden! Zbývá X:XX" (oranžový)
   - Po deadline bez zadání: "Směny na příští týden ještě nejsou zadané" (červený, bez postihu)
   - Minimum splněno: "Směny zadané, čeká se na schválení" (zelený)

3. **Aktuální týden** (read-only přehled):
   - 7 sloupců (Po–Ne), zobrazuje schválené směny
   - Stav: aktivní (zelený), schválený/čeká na aktivaci (modro-zelený), pending (žlutý), volno (šedý)
   - Nelze editovat — jen zobrazení

4. **Příští týden** (EDITOVATELNÝ — hlavní sekce, odemčené jen po seniorita unlock):
   - 7 sloupců (Po–Ne)
   - Každý den má 3 tlačítka: Ranní / Odpolední / Celý den
   - **Kapacita** u každého tlačítka: "Ranní (2/3)" — počet obsazených / max
   - Plná směna: tlačítko disabled + "Plná směna" (červený)
   - Stav: prázdný (nevybraný), pending (žlutý), schválený (zelený)
   - Schválené nelze odhlásit (tlačítko disabled/locked)
   - Pending lze odhlásit (dokud admin neschválil)
   - **Minimálně 2 směny musí být vybrané** — counter pod mřížkou

5. **Lokace selector** — radio/select pobočka (default z posledního nastavení)

6. **Submit** — "Odeslat ke schválení" → server action

**Validace:**
- Minimálně 2 směny (pending + approved) za příští týden
- Aktuální týden nelze editovat (jen zobrazení)
- Příští týden = vždy pondělí–neděle následujícího týdne
- Pokud je pondělí–sobota → příští týden = za X dní
- Pokud je neděle → příští týden = zítra (pondělí)
- **Kapacita** — nelze submit pokud směna je plná (server-side validace, ne jen UI)
- **Seniorita** — nelze submit pokud výběrové okno ještě není odemčené

### 1.8 UI — Admin `/admin/schedules` rozšíření

Nový tab/sekce: **"Ke schválení"** (badge s počtem pending)

- Seznam pending shift_requests seskupený podle dívky
- Každý request: jméno dívky, den, typ směny, lokace
- Akce: Schválit / Zamítnout (s důvodem)
- **Schválení** = `UPDATE shift_requests SET status='approved'` (zápis do `girl_schedules` proběhne až při půlnoční aktivaci)
- **Hromadné schválení** — "Schválit vše pro [jméno]"
- **Manuální aktivace** — tlačítko "Aktivovat teď" pro případ selhání půlnočního cronu (spustí stejnou logiku jako cron)

**ADMIN OVERRIDE — plný přepis směn:**

Admin má absolutní kontrolu nad rozvrhem — může kdykoliv:
- **Přidat směnu** dívce (i bez jejího requestu) — přímý INSERT do `girl_schedules` (stávající admin editor)
- **Změnit směnu** — přepsat typ/čas/lokaci na existující směně
- **Smazat směnu** — odebrat dívce přiřazenou směnu
- **Přepsat schválený request** — změnit shift_type/location na approved requestu před aktivací
- **Ignorovat kapacitní limit** — admin může přidat dívku na plnou směnu (override kapacity)
- **Ignorovat senioritu** — admin může přiřadit směnu mimo pořadí

Admin override se loguje: `shift_requests.override_by` (admin user ID) + `override_reason` (volitelný důvod).

Prakticky: stávající admin editor (`/admin/divky/[id]/dostupnost` a `/admin/schedules`) funguje beze změny — zapisuje přímo do `girl_schedules`. Nový approval systém je **doplněk**, ne náhrada. Admin vždy může použít přímý zápis.

### 1.9 Server actions

**Soubor: `app/[locale]/studio/dostupnost/actions.ts`** — rozšířit:

```typescript
// Nové actions:
export async function submitShiftRequest(formData: FormData)
  // 1. Zjisti seniority rank dívky (ROW_NUMBER() OVER ORDER BY created_at ASC)
  // 2. Zkontroluj zda je výběrové okno odemčené (viz 1.5 seniority logika)
  //    → Pokud zamčené: throw Error("Výběr směn ještě není odemčený")
  // 3. Pro každou vybranou směnu zkontroluj kapacitu:
  //    → COUNT pending/approved requestů na daný den+shift_type+location
  //    → Porovnej s locations.max_girls_per_shift
  //    → fullday zabírá slot v ranní I odpolední
  //    → Pokud plná: throw Error("Směna je plná")
  // 4. Validace: min 2 směny na příští týden
  // 5. INSERT INTO shift_requests (girl_id, week_start, day_of_week, shift_type, start_time, end_time, location_id, seniority_rank)
  //    week_start = příští pondělí

export async function cancelShiftRequest(formData: FormData)
  // DELETE FROM shift_requests WHERE status='pending' AND girl_id=? AND id=?
  // Nelze pokud approved

export async function getShiftAvailability(weekStart: string, locationId: number)
  // Pro každý den (0-6) a shift_type (morning, afternoon):
  //   COUNT obsazených requestů vs max_girls_per_shift
  // Return: { [dayOfWeek]: { morning: { taken: N, max: M }, afternoon: { taken: N, max: M } } }
```

**Soubor: `lib/admin-actions.ts`** — nové actions:

```typescript
export async function approveShiftRequest(formData: FormData)
  // UPDATE shift_requests SET status='approved', approved_by, approved_at
  // ⚠ NEZAPISUJE do girl_schedules — to dělá půlnoční cron
  // revalidatePath pro admin schedules stránku

export async function rejectShiftRequest(formData: FormData)
  // UPDATE shift_requests SET status='rejected', reject_reason
  // Notifikace dívce (girl_notifications)

export async function bulkApproveShifts(formData: FormData)
  // Schválit všechny pending pro girl_id za daný week_start

// ── ADMIN OVERRIDE ──
export async function adminOverrideShift(formData: FormData)
  // Admin může přepsat/přidat/smazat libovolnou směnu:
  // 1. Pokud existuje shift_request → UPDATE shift_type, location_id, override_by
  // 2. Pokud neexistuje → INSERT přímo do girl_schedules (bypass request flow)
  // 3. Kapacitní limit se NEKONTROLUJE (admin override)
  // 4. Log: kdo přepsal, kdy, původní vs nová hodnota

export async function adminDeleteShift(formData: FormData)
  // Smazat směnu dívce (girl_schedules nebo shift_request)
  // Notifikace dívce: "Admin změnil tvůj rozvrh"
```

### 1.10 Nedělní cron — notifikace a deadline

**Soubor: `app/api/cron/shift-reminder/route.ts`** — NOVÝ

**Spouštění:** Vercel cron, 3 spuštění v neděli/pondělí:

| Čas (Prague) | Akce |
|-------------|------|
| **Neděle 18:00** | Připomínka — zkontroluj kdo nemá min 2 směny na příští týden |
| **Neděle 22:00** | Deadline — oznám adminu kdo nezadal |
| **Pondělí 00:00** | **AKTIVACE** — schválené směny → `girl_schedules` |

```typescript
// Neděle 18:00 — připomínka dívkám
// 1. Najdi příští pondělí (week_start)
// 2. SELECT girl_id, COUNT(*) FROM shift_requests WHERE week_start=? GROUP BY girl_id
// 3. Dívky s COUNT < 2 → INSERT INTO girl_notifications (type='shift_reminder', message='Zadej směny na příští týden!')
// 4. Pokud má dívka telegram → pošli TG zprávu

// Neděle 22:00 — deadline report pro admina (BEZ postihu, jen upozornění)
// 1. Stejný query — kdo má < 2 směn
// 2. INSERT INTO admin_notifications (type='shifts_missing', message='XY, ZZ nezadaly směny')
// ⚠ Žádná penalizace — admin řeší ručně (kontaktuje dívku)
```

**Soubor: `app/api/cron/shift-activate/route.ts`** — NOVÝ

```typescript
// Pondělí 00:00 Prague — AKTIVACE schválených směn
// 1. week_start = dnešní datum (pondělí)
// 2. SELECT * FROM shift_requests WHERE week_start=? AND status='approved'
// 3. Pro každý approved request:
//    a) DELETE FROM girl_schedules WHERE girl_id=? AND day_of_week=? AND is_active=1
//    b) INSERT INTO girl_schedules (girl_id, day_of_week, start_time, end_time, is_active=1, location_id)
//    c) UPDATE shift_requests SET status='activated'
// 4. Vše v jedné DB transakci
// 5. revalidatePath('/cs/rozvrh') + ostatní locale varianty
// 6. Log: kolik směn aktivováno, pro kolik dívek
//
// SAFETY: Idempotentní — pokud status='activated', přeskočí.
// Pokud cron selže → admin může spustit ručně přes admin UI
```

**Vercel cron config** (`vercel.json`):
```json
{
  "crons": [
    { "path": "/api/cron/shift-reminder", "schedule": "0 16 * * 0" },
    { "path": "/api/cron/shift-deadline", "schedule": "0 20 * * 0" },
    { "path": "/api/cron/shift-activate", "schedule": "0 22 * * 0" }
  ]
}
```
(UTC časy: Prague 18:00 = UTC 16:00, Prague 22:00 = UTC 20:00, Prague Po 00:00 = UTC Ne 22:00 — v CEST; v CET +1h)

### 1.11 Soubory ke změně

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | CREATE TABLE `shift_requests` (+ sloupec `seniority_rank`), ALTER TABLE `locations` ADD `max_girls_per_shift` |
| `app/[locale]/studio/dostupnost/page.tsx` | Přepsat z read-only: seniorita banner + deadline banner + aktuální týden (read-only) + příští týden (editovatelný s kapacitou) |
| `app/[locale]/studio/dostupnost/actions.ts` | Přidat `submitShiftRequest` (s seniority+capacity validací), `cancelShiftRequest`, `getShiftAvailability` |
| `lib/admin-actions.ts` | Přidat `approveShiftRequest`, `rejectShiftRequest`, `bulkApproveShifts` |
| `app/[locale]/(admin)/admin/schedules/page.tsx` | Přidat "Ke schválení" sekci s badge |
| `lib/studio-queries.ts` | Přidat `getGirlShiftRequests()`, `getShiftRequestsForWeek()`, `getGirlSeniorityRank()`, `getShiftCapacity()` |
| `app/[locale]/(admin)/admin/pobocky/[id]/page.tsx` | Přidat input pro `max_girls_per_shift` |
| `lib/admin-actions.ts` (updatePobocka) | Uložit `max_girls_per_shift` |
| `app/api/cron/shift-reminder/route.ts` | NOVÝ — nedělní připomínka (18:00) |
| `app/api/cron/shift-deadline/route.ts` | NOVÝ — nedělní deadline report (22:00) |
| `app/api/cron/shift-activate/route.ts` | NOVÝ — půlnoční aktivace schválených směn (Ne→Po 00:00) |
| `vercel.json` | Přidat cron entries (3 záznamy) |

---

## ČÁST 2: ÚKLIDOVÝ CHECKLIST

### 2.1 Požadavky

- Na konci směny dívka prokliká úklidový checklist
- Každý bod má popisek (jak to má vypadat)
- Dokud neodklikne → směna zůstává "otevřená"
- **Deadline = začátek další směny** (30 minut po konci aktuální)
- Neuzavřená do deadline = pokuta

**Časování podle směn:**

| Směna | Konec | Úklidové okno | Deadline |
|-------|-------|--------------|----------|
| Ranní (10:00–16:00) | 16:00 | 16:00–16:30 (po konci směny) | **16:30** |
| Odpolední (16:30–22:30) | 22:30 | 22:00–22:30 (posledních 30 min směny) | **22:30** |
| Celý den (10:00–22:00) | 22:00 | 22:00–22:30 (posledních 30 min) | **22:30** |

**Princip:**
- **Ranní:** úklid po konci směny (16:00–16:30), dívka musí uklidit před příchodem odpolední směny v 16:30
- **Odpolední/celý den:** úklid v posledních 30 minutách směny (22:00–22:30), protože po směně už nikdo další nepřichází

### 2.2 DB změny

#### Nová tabulka: `shift_closures`

```sql
CREATE TABLE IF NOT EXISTS shift_closures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  girl_id INTEGER NOT NULL,
  date TEXT NOT NULL,                -- YYYY-MM-DD
  shift_type TEXT NOT NULL,          -- 'morning' | 'afternoon' | 'fullday'
  shift_end_time TEXT NOT NULL,      -- '16:00', '22:30', '22:00' — konec směny
  closure_deadline TEXT NOT NULL,    -- '16:30', '22:30', '22:30' — ranní=end+30min, odpolední/celý den=22:30
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closed', 'penalty')),
  checklist_json TEXT,               -- JSON pole zaškrtnutých bodů s timestamps
  closed_at DATETIME,
  penalty_amount INTEGER DEFAULT 0,  -- částka pokuty v CZK
  penalty_reason TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (girl_id) REFERENCES girls(id),
  UNIQUE(girl_id, date, shift_type)
);
```

**Flow:**
```
Směna začne → systém automaticky vytvoří shift_closures (status='open')
                         ↓
Úklidové okno → dívka vidí checklist v Studio:
  Ranní: checklist od 16:00 (po konci), deadline 16:30
  Odpolední: checklist od 22:00 (posledních 30 min směny), deadline 22:30
  Celý den: checklist od 22:00 (posledních 30 min), deadline 22:30
                         ↓
Prokliká všechny body do deadline → status='closed', closed_at=NOW()
                         ↓
Neuzavřená do deadline → cron nastaví status='penalty', penalty_amount
  Příklad ranní: konec 16:00, neuzavřeno do 16:30 → pokuta
  Příklad odpolední: úklid od 22:00, neuzavřeno do 22:30 → pokuta
```

### 2.3 Navržené body úklidu

| # | Bod | Popisek |
|---|-----|---------|
| 1 | **Povlečení** | Sundej použité povlečení, přehoď čisté. Polštáře narovnané. |
| 2 | **Ručníky** | Použité ručníky do koše. Čisté ručníky rozložené v koupelně. |
| 3 | **Koupelna** | Sprchový kout, umyvadlo a WC vytřené. Žádné vlasy. Zrcadlo čisté. |
| 4 | **Odpadky** | Všechny koše vyprázdněné, nový pytel. |
| 5 | **Povrchy** | Stůl, noční stolek a komoda utřené, bez skvrn. |
| 6 | **Podlaha** | Podlaha zametená/vytřená, žádné nečistoty. |
| 7 | **Sklenky & nádobí** | Umyté a uklizené. Žádné použité sklenky v pokoji. |
| 8 | **Svíčky & deko** | Svíčky uhašené, dekorace na místě. |
| 9 | **Klimatizace** | Vypnutá nebo nastavená na standby (22°C). |
| 10 | **Okna & žaluzie** | Místnost vyvětraná, žaluzie v neutrální pozici. |
| 11 | **Osobní věci** | Žádné moje osobní věci v pokoji. Vše si beru s sebou. |
| 12 | **Dveře & zámek** | Pokoj zamčený, klíč vrácen/na místě. |

### 2.4 UI — Studio

**Nová stránka: `/studio/uklid`** (nebo modal/overlay na dashboardu)

- Zobrazí se automaticky po konci směny (podle `girl_schedules.end_time`)
- 12 bodů s checkboxem + popiskem
- **Odpočet 30 minut** — výrazný timer nahoře
- Tlačítko "Potvrdit úklid" (disabled dokud nejsou všechny checknuté)
- Po potvrzení: zelený stav "Směna uzavřena"
- V historii: seznam posledních uzavření s daty

**Dashboard widget:**
- Pokud je směna open → červený banner "Uzavři směnu — zbývá XX:XX" (odpočet)
- Příklad ranní: banner od 16:00 "Uzavři do 16:30!"
- Příklad odpolední: banner od 22:00 "Uzavři do 22:30!"
- Posledních 5 minut: blikající červený banner

### 2.5 Cron / automatická penalizace

**Cron (API route s Vercel cron):** Běží každých **15 minut** (ne každou hodinu — deadline je krátký):

```sql
-- Najdi směny kde uplynul 30minutový deadline
SELECT sc.*, g.name AS girl_name
FROM shift_closures sc
JOIN girls g ON g.id = sc.girl_id
WHERE sc.status = 'open'
  AND datetime(sc.date || 'T' || sc.closure_deadline || ':00') < datetime('now')
```

→ Nastaví `status='penalty'`, `penalty_amount=500` (nebo definovaná částka)
→ Vytvoří notifikaci pro admin + dívku
→ Příklad: ranní směna, closure_deadline='16:30', aktuální čas 16:35 → PENALTY

**Vercel cron pro penalizaci:**
```json
{ "path": "/api/cron/shift-penalty", "schedule": "*/15 * * * *" }
```
(každých 15 minut, celý den — aby se penalty nepromeškala)

### 2.6 Soubory

| Soubor | Změna |
|--------|-------|
| `lib/db.ts` | CREATE TABLE `shift_closures` |
| `app/[locale]/studio/uklid/page.tsx` | NOVÝ — úklidový checklist |
| `app/[locale]/studio/uklid/actions.ts` | NOVÝ — `closeShift`, `getOpenShifts` |
| `lib/studio-queries.ts` | `getOpenShiftForGirl()`, `getShiftClosureHistory()` |
| `components/studio/StudioSidebar.tsx` | Přidat link "Úklid" s badge (pokud open) |
| `app/api/cron/shift-penalty/route.ts` | NOVÝ — cron pro automatické pokuty |

---

## ČÁST 3: ONBOARDING PO REGISTRACI

**Extrahováno do samostatného souboru:** viz [`TASK-onboarding-wizard-plan.md`](./TASK-onboarding-wizard-plan.md)

---

## ČÁST 4: ŠIFROVÁNÍ DB

### 4.1 Současný stav — co JE šifrované

| Tabulka | Pole | Šifrování | Hledatelné |
|---------|------|-----------|------------|
| `booking_clients` | `phone_encrypted` | AES-256-GCM | Ano (phone_hmac) |
| `booking_clients` | `name_encrypted` | AES-256-GCM | Ne |
| `booking_clients` | `surname_encrypted` | AES-256-GCM | Ne |
| `booking_clients` | `email_encrypted` | AES-256-GCM | Ne |
| `client_contacts` | `value_encrypted` | AES-256-GCM | Ano (value_hmac) |

**Šifrovací systém:** `lib/crypto.ts` — AES-256-GCM (encrypt/decrypt) + HMAC SHA-256 (hashForSearch/hmacSearch). Klíč: `BOOKING_ENCRYPTION_KEY` env var.

### 4.2 Co NENÍ šifrované (a mělo by být)

#### KRITICKÉ — identifikovatelné osobní údaje

| Tabulka | Pole | Typ dat | Riziko |
|---------|------|---------|--------|
| `booking_clients` | `telegram_id` | Telegram ID | Propojení na osobu |
| `booking_clients` | `nickname` | Přezdívka | Může být skutečné jméno |
| `telegram_users` | `telegram_user_id` | Telegram user ID | Identifikace |
| `telegram_users` | `telegram_name` | Telegram username | Identifikace |
| `telegram_users` | `chat_id` | Chat ID | Identifikace |
| `booking_drafts` | `telegram_chat_id` | Chat ID | Identifikace |
| `bookings_v2` | `notes` | Poznámky | Může obsahovat osobní info |
| `bookings_v2` | `girl_notes` | Poznámky dívky | Může obsahovat osobní info |
| `girl_applications` | `name`, `phone`, `email`, `telegram` | Kontakty uchazečky | Plně identifikovatelné |
| `users` | `email` | Email | Login + identifikace |
| `users` | `telegram_chat_id` | TG chat ID operátora | Identifikace |
| `booking_audit_log` | `details` | JSON | Může obsahovat PII |
| `telegram_messages` | obsah zpráv | Text zpráv | Obsah konverzace |
| `client_contacts` | `telegram_username` | TG username | Identifikace (NEŠIFROVANÉ!) |

#### MÉNĚ KRITICKÉ — metadata

| Tabulka | Pole | Poznámka |
|---------|------|----------|
| `bookings_v2` | `client_id` + `girl_id` + `date` | Kombinace = kdo s kým kdy |
| `booking_interest` | `telegram_chat_id` + `girl_id` | Kdo se zajímá o koho |
| `reviews` | vazba na booking | Kdo hodnotil |

### 4.3 Strategie šifrování

#### Přístup A: Application-level encryption (DOPORUČENÝ)

Rozšířit stávající AES-256-GCM pattern:

1. **Šifrovat nová pole** stejným mechanismem jako booking_clients:
   - `telegram_id` → `telegram_id_encrypted` + `telegram_id_hmac`
   - `telegram_name` → `telegram_name_encrypted`
   - `girl_applications` kontakty → encrypt
   - `telegram_messages` obsah → encrypt
   - `bookings_v2.notes`, `girl_notes` → encrypt

2. **HMAC pro vyhledávání** kde je potřeba:
   - `telegram_id_hmac` — pro lookup klienta přes TG ID
   - `phone_hmac` na `girl_applications` — pro detekci duplicit

3. **Migrace dat** — jednorázový script:
   ```
   SELECT plaintext → encrypt(plaintext) → UPDATE encrypted_column
   ```

#### Přístup B: Turso/libSQL encrypted storage

Turso podporuje encryption-at-rest na úrovni databáze. Ale toto chrání jen disk, ne runtime access — kdo má connection string, vidí vše. **Nestačí samo o sobě.**

#### DOPORUČENÍ: Přístup A + B kombinace
- A: Application-level pro PII (telefony, jména, TG ID, zprávy)
- B: Encryption-at-rest jako další vrstva

### 4.4 Role-based viditelnost

Stávající role systém (`lib/auth.ts`):

| Role | Oprávnění |
|------|-----------|
| `admin` | Vše — decrypt všech dat, všechny stránky |
| `manager` | Skoro vše — decrypt kontaktů, booking management |
| `operator` | Booking panel — vidí klientská čísla (decrypt phone), NE admin stránky |
| `girl` | Jen Studio — vidí své bookings (nickname klienta), NE kontakty klientů |

**Implementace:**
- Decrypt funkce vždy zkontroluje roli volajícího
- API routes / server actions mají access control
- Queries pro `girl` roli NIKDY nevrací `_encrypted` pole
- Queries pro `operator` vrací decrypt(`phone_encrypted`), ne jméno/surname
- Queries pro `admin`/`manager` vrací vše

**Prakticky:**
- `getClientDetail()` — přidat `role` parametr, filtrovat výstup
- `getGirlDayBookings()` (studio) — vrací jen `nickname`, nikdy phone/email
- `getBookingDetail()` (booking panel) — operator vidí phone, ne jméno; admin vidí vše

### 4.5 Priority šifrování

| Priorita | Co | Proč |
|----------|----|----- |
| **P0** | `girl_applications` kontakty (phone, email, telegram) | Plaintext PII nových uchazeček |
| **P0** | `telegram_users` (telegram_user_id, telegram_name, chat_id) | Identifikace klientů |
| **P0** | `booking_clients.telegram_id` | Propojení na Telegram účet |
| **P1** | `bookings_v2.notes`, `girl_notes` | Mohou obsahovat osobní informace |
| **P1** | `telegram_messages` obsah | Kompletní konverzace |
| **P1** | `client_contacts.telegram_username` | Username v plaintextu |
| **P2** | `booking_audit_log.details` | JSON s možným PII |
| **P2** | `users.email`, `telegram_chat_id` | Interní uživatelé |
| **P3** | Role-based filtering | Omezit co vidí operator vs girl |

### 4.6 Soubory ke změně

| Soubor | Změna |
|--------|-------|
| `lib/crypto.ts` | Přidat helper pro TG ID normalizaci/encrypt |
| `lib/db.ts` | Přidat šifrované sloupce + migrace plaintext → encrypted |
| `lib/client-queries.ts` | Role-based decrypt |
| `lib/client-actions.ts` | Encrypt při ukládání TG dat |
| `lib/studio-queries.ts` | Zajistit že nevrací PII klientů |
| `app/[locale]/join/actions.ts` | Encrypt phone/email/telegram při submitu |
| `lib/telegram-ai/tool-handlers.ts` | Encrypt TG data při registraci |
| `lib/telegram-ai/context.ts` | Decrypt pro bot operace |
| `scripts/encrypt-existing-data.ts` | NOVÝ — jednorázová migrace |

---

## ČÁST 5: ARCHITEKTONICKÉ POZNÁMKY

### 5.1 StudioFlow Bot = JEN klienti

Potvrzeno — bot je pouze pro klientské rezervace a upozornění. Dívky používají Studio PWA pro:
- Přihlašování na směny
- Úklidový checklist
- Prohlížení rezervací a kalendáře
- Nastavení profilu

### 5.2 Implementační pořadí

| Fáze | Co | Závislosti |
|------|----|-----------|
| **1** | Směny v Studio PWA | Na existujícím schedule systému |
| **2** | Admin schvalování směn + půlnoční aktivační cron | Na fázi 1 |
| **3** | Úklidový checklist | Na fázi 1 (potřebuje vědět kdy směna končí) |
| **4** | Šifrování P0 | Nezávislé — lze paralelně |
| **5** | Onboarding | Na existujícím přihláškovém systému |
| **6** | Šifrování P1-P3 + role-based | Na fázi 4 |

### 5.3 Odhad rozsahu

| Část | Nové soubory | Upravené soubory | Složitost |
|------|-------------|-----------------|-----------|
| Směny Studio | 2 | 5 | Střední-vysoká (UI + approval flow + seniorita + kapacita) |
| Admin schválení + aktivace | 1 | 2 | Nízká-střední (rozšíření existujícího + aktivační cron) |
| Úklidový checklist | 3 | 2 | Nízká-střední (UI + cron) |
| Šifrování P0 | 1 script | 6 | Vysoká (migrace + všechny queries) |
| Onboarding | 3 | 3 | Střední (wizard + konverze) |
| Role-based | 0 | 4 | Střední (refactor queries) |

### 5.4 Rizika

| Riziko | Mitigace |
|--------|----------|
| Šifrování rozbije existující queries | Migrace v transakcích, backup DB před migracemi |
| Dívka neuzavře směnu do 30 min | Automatická pokuta (cron každých 15 min); admin notifikace → manuální řešení |
| Minimum 2 směny — co když schválí méně | Validace na submittu, ne na schválení — admin může schválit jen jednu |
| Cross-midnight směny v Studio | Nejsou v nabídce pro dívky — jen ranní/odpolední/celý den |
| Onboarding wizard — dívka přeskočí | `force_password_change` redirect v layout = nelze přeskočit |
| Dívka zadá v pondělí místo neděle | Povoleno — může zadat i po deadline, bez postihu |
| Neděle CEST vs CET (letní/zimní čas) | Cron v UTC s fixním offsetem, komentář v kódu; alternativně dynamic Prague tz |
| Dívka nezadá vůbec | Neděle 22:00 → admin upozornění (bez postihu) → admin řeší ručně (telefonem/TG) |
| Admin neschválí do pondělí rána | Dívka není na rozvrhu → admin to vidí v "Ke schválení" sekci |
| Půlnoční cron selže | Admin má tlačítko "Aktivovat teď" v admin UI; cron je idempotentní — lze spustit znovu |
| Admin schválí po půlnoci | Směna se aktivuje až příští cron run nebo admin manuálně aktivuje |
| Seniorita — nová dívka má vždy poslední výběr | Záměr — motivuje loajalitu; nové dívky dostanou zbývající sloty |
| Senior dívka nezadá v okně | Po uplynutí okna se automaticky odemkne další rank; senior může zadat i po svém okně (do deadline) |
| Kapacita — fullday zabírá 2 sloty | Intentional — fullday = 10:00–22:00 obsadí ranní i odpolední slot na dané pobočce |
| Změna kapacity za běhu | Admin může změnit `max_girls_per_shift` v admin pobočky; existující requesty se neruší, ale nové se nepovolí |
| Race condition při submitu | Server-side validace kapacity v transakci — SELECT + INSERT atomicky |
| Admin přepíše směnu dívce | Dívka dostane notifikaci "Admin změnil tvůj rozvrh"; override se loguje (kdo, kdy, důvod) |
| Admin přidá nad kapacitu | Povoleno — admin override ignoruje kapacitní limit; UI to zobrazí jako "4/3 (přetíženo)" |
| Konflikt admin override vs dívčin request | Admin override má vždy přednost; pokud admin přepíše pending request, status se změní na approved s override_by |
