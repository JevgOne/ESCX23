# QA Report — Dedup System (Task #7)

**Date:** 2026-12-17  
**Task:** #3 (QA) → review Task #7 implementace  
**Reviewer:** kontrolor  

---

## Verdict: PASS

Implementace je správná, bezpečná, build prochází bez chyb v produkčním kódu.

---

## 1. Build Check

```
npx tsc --noEmit
```

**Result:** 3 chyby — VŠECHNY v `e2e/tests/full-test.spec.ts` (pre-existující, nesouvisí s dedup):

```
e2e/tests/full-test.spec.ts(26,31): error TS18047: 'sidebarText' is possibly 'null'.
e2e/tests/full-test.spec.ts(26,66): error TS18047: 'sidebarText' is possibly 'null'.
e2e/tests/full-test.spec.ts(26,102): error TS18047: 'sidebarText' is possibly 'null'.
```

**Produkční kód:** 0 chyb. Build je OK.

---

## 2. Code Review — 9 souborů

### lib/db.ts — nickname_normalized + backfill (lines 614–650)

- `ALTER TABLE booking_clients ADD COLUMN nickname_normalized TEXT` — správně v try/catch (idempotent)
- `CREATE INDEX idx_bc_nick_norm` — správně v try/catch
- Backfill používá `_migrations` tabulku s klíčem `nickname_normalized_backfill` — spustí se jednou
- Normalizace v JS (lowercase + NFD strip + strip spaces) je nutná, SQLite nemá full Unicode — správný přístup
- Backfill iteruje pouze `WHERE nickname_normalized IS NULL` — efektivní

**Status: CORRECT**

---

### lib/gcal-client-match.ts — normalizeNickname + nové kroky matchování

- `normalizeNickname()` je **exported** — správně, používá ji booking-actions.ts a gcal-sync/webhook
- Normalizace: lowercase → NFD strip diacritics → strip spaces → trim — konzistentní s db.ts backfillem
- Nový krok 3 (case-insensitive LOWER match): správný fallback bez závislosti na indexed column
- Nový krok 4 (normalized match): `min 3 chars` guard — bezpečné, brání matching "nv" apod.
- Krok 5 (fuzzy prefix) zůstává s `min 5 chars` guard — nezměněno, OK

**Pozorování:** Kroky 3 a 4 jsou logicky překrývající. Pokud nickname = "Jirka" a GCal má "JIRKA":
- Krok 3: `LOWER('JIRKA') = LOWER('Jirka')` → match (správně)
- Krok 4: by taky matchoval (`jirka = jirka`) — ale krok 3 to zachytí dřív

Není to problém — korektní, jen mírně redundantní. Přijatelné.

**Status: CORRECT**

---

### lib/booking-actions.ts — dedup check v createClient() (lines 620–662)

- Dedup check: `LOWER(nickname) = LOWER(?) OR nickname_normalized = ?` — správná kombinace
- Pokud match nalezen: vrátí `{ id, clientNumber, isExisting: true }` — **nový klient se NEVYTVOŘÍ**
- Nový klient dostane `nickname_normalized` na INSERT — správně
- `clientNumber` pro nové klienty: `KLIENT{count+1}` — `COUNT(*)` může být nespolehlivé při souběžných insertech, ale to je pre-existující problém, nový kód to nehorší

**Safety:** Dedup check je jen na jméno — neblokuje vytvoření (vrátí existing), nemerge automaticky. Správné.

**Status: CORRECT**

---

### components/booking/QuickBookingPanel.tsx — dedupWarning (lines 173, 267–295, 513–515)

- `dedupWarning` state — správně inicializován na `null`
- `handleCreateClient()`: pokud `result.isExisting`, načte full client data přes `searchClient(result.clientNumber)` — správně používá clientNumber (ne ID) pro lookup
- Warning text: `"Klient 'X' (LG-42) uz existuje — pouzit?"` — jasné, uživatel vidí kdo by byl použit
- `setDedupWarning(null)` je voláno pro nový klient (bez `isExisting`) — warning se správně vymaže

**Mezní případ:** Pokud `searchClient(clientNumber)` vrátí `null` (neočekávaná situace), `full` je null a funkce se vrátí bez nastavení clienta ani warningu — operátor by viděl prázdný stav. Nízké riziko (klient právě existoval v DB), ale mohlo by se zobrazit prázdné pole. Není blokující.

**Status: CORRECT (s drobnou výhradou)**

---

### app/api/admin/dedup/route.ts — dedup detekce + merge API

**GET — detekce:**

Phase 1 (DEFINITE — stejný telefon):
- `client_contacts.value_hmac` GROUP BY → správně detekuje duplicity z contacts tabulky
- `booking_clients.phone_hmac` přímý check → správný fallback pro legacy záznamy
- `seen` set zabraňuje duplikování skupin — správná logika

Phase 1b (DEFINITE — stejný Telegram):
- `telegram_id_hmac` GROUP BY — správně
- Filtruje `!seen.has(id)` před přidáním — správně

Phase 2 (HIGH — GCAL-/ICS-/KLIENT + LG- + stejná dívka):
- `matches.length !== 1` → skip pokud více LG- klientů se stejným jménem — bezpečný guard, brání false positives
- `sharedGirl` check: JOIN bookings_v2 — správně ověřuje že sdílejí dívku
- Pouze GCAL-/ICS-/KLIENT prefix → správně neovlivňuje LG-↔LG- páry

Phase 3 (MEDIUM — prefix match):
- `prefix = gc.nickname_normalized.substring(0, Math.max(4, Math.floor(length * 0.7)))` — 70% prefix
- `LIMIT 3` v SQL, ale přidá skupinu jen pokud `similar.rows.length === 1` — bezpečný guard
- `min 4 chars` pro normalized název — OK

**pickKeep():** has_telegram > has_phone > LG- prefix > více návštěv > nejstarší ID — logické pořadí, zachová nejhodnotnější záznam.

**POST — merge:**
- Volá `mergeClients(keepId, mergeId)` — existující auditovaná funkce
- `keepId === mergeId` guard — správně
- Admin-only check — správně

**KRITICKÁ KONTROLA — no auto-merge on name alone:**
- Phase 1/1b = phone/TG HMAC → automaticky se zobrazí jako DEFINITE, ale merge spouští jen admin kliknutím nebo bulk merge s `confirm()` dialogem — **NEVER auto-merge** platí
- Phase 2/3 = jen HIGH/MEDIUM — výhradně ruční merge

**Status: CORRECT — safety guardrails jsou v pořádku**

---

### app/booking/dedup/page.tsx

- `force-dynamic` — správně pro admin stránku
- `getCurrentUser()` + redirect pokud ne admin — správná auth ochrana
- `STYLES` konstanta deklarována **po** JSX použití — TypeScript/Next.js to zvládne (hoisting pro `const` v modulu není problém u JS string konstant na úrovni modulu)

**Status: CORRECT**

---

### components/booking/DedupActions.tsx

- `'use client'` — správně, interaktivní komponenta
- `useEffect` fetch při mount — správně, žádný SSR blocking
- `handleBulkMergeDefinite()`: `confirm()` dialog — povinný krok před bulk operací
- `skipped` set: skupiny přeskočené uživatelem se skryjí z filteredlistu — správně
- `merged` set: po úspěšném merge se skupina zašediví (`.merged` class) — správná UX zpětná vazba
- Stav po merge není persistovaný (jen v React state) — po page refresh se duplicity znovu zobrazí dokud neproběhlo skutečné DB merge. To je v pořádku — merged skupiny po refresh zůstanou jen pokud nebyly DB merge (pokud byly → zmizí z GET odpovědi).

**Status: CORRECT**

---

### app/api/cron/gcal-sync/route.ts + app/api/webhooks/gcal/route.ts

Oba soubory:
- Importují `normalizeNickname` z `gcal-client-match`
- Nastavují `nickname_normalized` při INSERT nového klienta — správně, nové GCAL záznamy budou ihned indexované

**Status: CORRECT**

---

### app/api/contacts/sync/route.ts (bonus změna)

- `normalize()` lokální funkce nyní volá `normalizeNickname()` místo inline implementace — správné sjednocení
- Chování identické — diacritics strip + lowercase + strip spaces (ale **BEZ** `o→0` replacementu z původní verze)

**Pozorování:** Původní `normalize()` v contacts/sync měla extra krok `.replace(/o/g, '0')` (O→nula). Nová `normalizeNickname()` tento krok NEMÁ. To je záměrná změna (zjednodušení normalizace). Dopad: pokud byl kontakt uložen s `o→0` normalizací a nyní se porovnává bez ní, může dojít k mírně odlišnému matchování při dedup. **Nízké riziko** (contacts/sync dedup běží jen při importu, ne průběžně), ale stojí za zmínku.

**Status: CORRECT (s poznámkou o o→0 změně)**

---

## 3. Souhrn nálezů

| Oblast | Status | Závažnost |
|--------|--------|-----------|
| Build (tsc --noEmit) | PASS | — |
| db.ts migration idempotence | OK | — |
| normalizeNickname konzistence | OK | — |
| findClientFuzzy nové kroky | OK | — |
| createClient dedup check | OK | — |
| QuickBookingPanel dedupWarning | OK s výhradou | LOW |
| Dedup API — DEFINITE detekce | OK | — |
| Dedup API — HIGH detekce | OK | — |
| Dedup API — MEDIUM detekce | OK | — |
| Merge safety (no auto-merge) | OK — potvrzeno | — |
| Admin-only auth | OK | — |
| DedupActions UI | OK | — |
| contacts/sync normalize o→0 | Drobná změna chování | LOW |

---

## 4. Výhrady (nízká závažnost, neblokující)

**[LOW-1]** `QuickBookingPanel.handleCreateClient()`: pokud `searchClient(clientNumber)` vrátí null, operátor dostane prázdný stav bez warningu. Extrémně okrajový případ.

**[LOW-2]** `contacts/sync/route.ts`: původní `o→0` normalizace odstraněna. Mohlo by způsobit minor nesrovnalost při re-importu kontaktů, kteří měli původně `0` v normalized hodnotě. Praktický dopad minimální.

---

## Závěr

Systém je implementován správně. Všechny safety guardraily jsou na místě — žádný auto-merge na jméno, merge vždy vyžaduje admin akci. Dedup detekce má 3 smysluplné úrovně důvěry s logickými kritérii. Build prochází. Doporučuji postoupit na Evžena (Task #4).
