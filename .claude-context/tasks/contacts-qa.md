# QA Report — Contacts / Clients Fix (FIX-4B)

**Date:** 2026-12-17  
**Task:** #3 — QA kontrola oprav kontaktů  
**Reviewer:** kontrolor  

---

## Verdict: PASS

Všechny změny jsou správné, build prochází, logika je v pořádku.

---

## 1. Build Check

```
npx tsc --noEmit
```

**Result:** 3 chyby — VŠECHNY v `e2e/tests/full-test.spec.ts` (pre-existující, nesouvisí se změnami):

```
e2e/tests/full-test.spec.ts(26,31): error TS18047: 'sidebarText' is possibly 'null'.
e2e/tests/full-test.spec.ts(26,66): error TS18047: 'sidebarText' is possibly 'null'.
e2e/tests/full-test.spec.ts(26,102): error TS18047: 'sidebarText' is possibly 'null'.
```

**Produkční kód:** 0 chyb. Build je OK.

---

## 2. Code Review — FIX-4B (source: 'web' → 'gcal_import')

### app/api/cron/gcal-sync/route.ts (line 158)

```sql
INSERT INTO booking_clients (client_number, nickname, source, trust_level, created_at)
VALUES (?, ?, 'gcal_import', 'new', CURRENT_TIMESTAMP)
```

**Status: CORRECT.** Hodnota `'gcal_import'` odpovídá nové CHECK constraint v db.ts.

### app/api/webhooks/gcal/route.ts (line 137)

```sql
INSERT INTO booking_clients (client_number, nickname, source, trust_level, created_at)
VALUES (?, ?, 'gcal_import', 'new', CURRENT_TIMESTAMP)
```

**Status: CORRECT.** Stejný pattern jako cron, konzistentní.

### lib/db.ts (line 579)

```sql
CHECK (source IN ('phone', 'telegram', 'whatsapp', 'walkin', 'web', 'gcal_import', 'google_contacts'))
```

**Status: CORRECT.** Přidány obě hodnoty:
- `'gcal_import'` — pro nové GCal-importované klienty (tato změna)
- `'google_contacts'` — pro `/api/contacts/sync` (tato hodnota se již používala, ale v CHECK chyběla — správně opraveno)

---

## 3. Ověření ostatních oblastí (z plánu)

| Oblast | Stav | Poznámka |
|--------|------|----------|
| searchClient fuzzy LIKE | **OK** | booking-actions.ts:40-47, exact+fuzzy, LIMIT 1 |
| searchClients (plural) | **OK** | booking-actions.ts:66-98, min 2 chars, LIMIT 8 |
| findClientFuzzy 5-char guard | **OK** | gcal-client-match.ts:44-51, ochrana před "Novy" match |
| contacts/sync encryption | **OK** | route.ts:160-163, encrypt()+hmacSearch() správně |
| booking_reminders cleanup | **OK** | booking-actions.ts:733-736, UPDATE sent=1 při cancel |
| notifyClientCancelled | **OK** | booking-actions.ts:839-866, TG notifikace + i18n |

---

## 4. Logické ověření FIX-4B

**Problém:** GCal-importovaní klienti měli `source = 'web'`, což bylo zavádějící — admin nemohl rozlišit auto-vytvořené GCal klienty od skutečných web rezervací.

**Oprava:** `source = 'gcal_import'` pro záznamy vytvořené v:
- cron gcal-sync (každých 15 min)
- webhook gcal push notifikace

**Dopad na existující data:** Nulový — existující `'web'` záznamy zůstávají nezměněny. Oprava platí pouze pro nové importy.

**Konzistence s contacts/sync:** `/api/contacts/sync` route používá `source = 'google_contacts'` (nezměněno, správně). Obě cesty jsou nyní v CHECK constraint.

---

## 5. Co NEBYLO implementováno (dle implementátora)

- **FIX-4A** (admin nástroj pro review GCAL-klientů) — záměrně odloženo. Není blokující.

---

## Závěr

Změna je minimální, cílená a správná. Žádné vedlejší efekty. Build prochází. Doporučuji postoupit na Evžena (Task #4).
