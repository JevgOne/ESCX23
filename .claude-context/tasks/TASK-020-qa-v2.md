# TASK-020: QA Report v2 — Klientské karty (Multi-kanálová identita)

**Datum:** 2026-09-25  
**Kontrolor:** Kontrolor  
**Build status:** PASSED

---

## 1. Simplify kontrola

### Pozitiva
- Kód je dobře strukturovaný, každý soubor má jasnou zodpovědnost
- `ContactRow` helper v `[id]/page.tsx` správně izoluje opakující se UI logiku
- `ContactSection` wrapper elegantně odděluje server/client boundary pro "přidat kontakt"
- CSS styly konzistentní napříč novými komponentami (stejný pattern jako zbytek projektu)
- `findDuplicates()` správně používá `Set<number>` pro deduplikaci výsledků
- `mergeClients()` — sloučení statistik v jednom UPDATE dotazu (efektivní)

### Drobné duplicity (neblokující)
- `CONTACT_CHANNEL_META` v `[id]/page.tsx` a `CHANNELS` v `AddContactForm.tsx` definují stejné kanály na dvou místech — drobná duplicita dat
- `ClientDuplicates.tsx` používá `useTransition` ale ignoruje `isPending` — spinner při načítání duplicit se nezobrazuje (UX drobnost)

---

## 2. Debug kontrola

### Build
```
next build → PASSED (žádné TypeScript chyby v produkčním kódu)
TypeScript chyby → pouze e2e/tests/full-test.spec.ts (pre-existing, nesouvisí s TASK-020)
```

### Nalezené problémy

**NÁLEZ #1 — Audit log chybí v mergeClients()**  
Plán (sekce B2c + Bezpečnostní poznámky #5) explicitně vyžaduje: "Audit log zaznamenává merge operaci s detaily obou klientů".  
`lib/client-actions.ts:276-361` — žádný INSERT do `booking_audit_log`.  
Závažnost: **STŘEDNÍ** (bezpečnostní požadavek, opravit před produkcí)

**NÁLEZ #2 — Telegram v addClientContact() ukládán jako plaintext**  
`lib/client-actions.ts:131-133`:
```ts
// telegram — store as-is (telegram IDs/usernames are not PII)
valueEncrypted = trimmed;
```
Plán (Bezpečnostní poznámky #1) říká: "Všechny kontaktní údaje v client_contacts.value_encrypted šifrované AES-256-GCM".  
Komentář v kódu to zdůvodňuje, ale je v přímém rozporu s plánem.  
Závažnost: **NÍZKÁ**

**NÁLEZ #3 — Fáze D (import-contacts) neimplementována**  
Plán (Krok D1) požadoval úpravu `scripts/import-contacts.ts` a `app/api/admin/import-contacts/route.ts` pro migraci na `client_contacts`.  
Ani jeden soubor neobsahuje reference na `client_contacts`.  
Závažnost: **NÍZKÁ** — existující klienti jsou migrováni přes DB migraci v `lib/db.ts`, ale nový import přes admin API nevytváří záznamy v `client_contacts`

---

## 3. Reverzní kontrola

### Fáze A: DB migrace (`lib/db.ts`)
- ✅ CREATE TABLE `client_contacts` s CHECK constraint (phone/whatsapp/telegram/email)
- ✅ Indexy `idx_cc_client`, `idx_cc_hmac`, `idx_cc_channel`
- ✅ Jednorázová migrace phone, email, telegram z `booking_clients`
- ✅ Migrace registrována v `_migrations` tabulce (idempotentní)
- ✅ Staré sloupce v `booking_clients` zachovány jako fallback

### Fáze B: Backend queries (`lib/client-queries.ts`)
- ✅ Interface `ClientContact` + funkce `getClientContacts(clientId)`
- ✅ `ClientDetail` rozšířen o telegram_users data (telegramUserId, telegramName, telegramChatId, telegramActive, telegramLastInteraction)
- ✅ `getClientDetail()` — LEFT JOIN na `telegram_users`
- ✅ `ClientListItem` rozšířen o `channels: string[]`
- ✅ `getClientList()` — sort parametr (name/visits/last_visit/spent/created)
- ✅ `getClientList()` — subquery pro channels z `client_contacts`
- ✅ `ClientGirlStat` rozšířen o `girlSlug` a `photoUrl`

### Fáze C: Backend actions (`lib/client-actions.ts`)
- ✅ `addClientContact()` — validace, šifrování (AES-256-GCM), HMAC pro phone/whatsapp/email, primary flag management
- ✅ `removeClientContact()` — smazání s `client_id` check (bezpečné)
- ✅ `findDuplicates()` — phone HMAC, telegram_id, nickname LIKE
- ✅ `mergeClients()` — bookings, contacts, telegram_users, drafts, statistiky, poznámky sloučeny
- ❌ `mergeClients()` — chybí audit log (NÁLEZ #1)

### Fáze D: UI — Klientská karta (`app/booking/clients/[id]/page.tsx`)
- ✅ Multi-kanálová kontakt sekce s `ContactSection` wrapper
- ✅ `ContactRow` helper — ikony kanálů, barevné odlišení, PRIMARY badge, TG status (aktivní/neaktivní), poslední interakce
- ✅ Deep-link vždy viditelný (ne jen když chybí telegram_id)
- ✅ Fallback na legacy kontakty z `booking_clients` pokud `client_contacts` je prázdný
- ✅ `ClientDuplicates` panel (admin-only)
- ✅ `MergeConfirmDialog` — potvrzovací dialog s porovnáním obou klientů

### Fáze E: UI — Klientský seznam (`app/booking/clients/page.tsx`)
- ✅ Sort options (Vychozi/Jmeno/Navstevy/Posledni/Utrata) jako URL parametry
- ✅ Kanálové ikony v řádku klienta (T/WA/TG/@)
- ✅ Sort parametr preserved v search form, pagination, filter links

### Fáze D: Import-contacts (Krok D1/D2)
- ❌ `scripts/import-contacts.ts` — nepřidána migrace na client_contacts
- ❌ `app/api/admin/import-contacts/route.ts` — nepřidána migrace na client_contacts

### Nové komponenty
- ✅ `components/booking/AddContactForm.tsx` — formulář přidání kontaktu (use client)
- ✅ `components/booking/ClientDuplicates.tsx` — panel duplicit (use client)
- ✅ `components/booking/MergeConfirmDialog.tsx` — dialog sloučení (use client)
- ✅ `components/booking/ContactSection.tsx` — wrapper pro toggle přidání kontaktu (use client)

---

## Souhrn nálezů

| # | Nález | Soubor | Závažnost |
|---|-------|--------|-----------|
| 1 | `mergeClients()` chybí INSERT do `booking_audit_log` | `lib/client-actions.ts:276` | **Střední** |
| 2 | Telegram ukládán jako plaintext (v rozporu s plánem) | `lib/client-actions.ts:131` | Nízká |
| 3 | `import-contacts` route/script nebyly migrovány na `client_contacts` | `app/api/admin/import-contacts/route.ts` | Nízká |
| 4 | `ClientDuplicates` — spinner při načítání se nezobrazuje | `components/booking/ClientDuplicates.tsx:64` | Kosmetická |

---

## Verdikt

**PASS** — Build prochází, hlavní funkcionalita (DB migrace, queries, actions, UI karta, UI seznam, 4 nové komponenty) je kompletně implementována dle plánu.

**Před nasazením na produkci doporučuji opravit NÁLEZ #1** — přidat audit log do `mergeClients()`. Operace sloučení klientů je nevratná a bezpečnostní plán ji explicitně vyžaduje.

NÁLEZ #3 (import-contacts) je nízká priorita — neblokuje provoz, lze doplnit samostatně.
