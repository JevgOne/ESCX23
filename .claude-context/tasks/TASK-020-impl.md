# TASK-020: Implementace klientských karet — Hotovo

## Build: PASSED

## Implementované kroky

### Fáze A: DB migrace (lib/db.ts)
- CREATE TABLE `client_contacts` s CHECK constraint na channel (phone/whatsapp/telegram/email)
- Indexy: `idx_cc_client`, `idx_cc_hmac`, `idx_cc_channel`
- Jednorázová migrace existujících dat z `booking_clients` (phone, email, telegram) do `client_contacts`
- Migrace registrována v `_migrations` tabulce

### Fáze B: Backend queries (lib/client-queries.ts)
- Nový interface `ClientContact` + funkce `getClientContacts(clientId)`
- `ClientDetail` rozšířen o telegram_users data (telegramUserId, telegramName, telegramChatId, telegramActive, telegramLastInteraction)
- `getClientDetail()` — přidán LEFT JOIN na `telegram_users`
- `ClientListItem` rozšířen o `channels: string[]`
- `getClientList()` — přidán `sort` parametr (name/visits/last_visit/spent/created) + subquery pro channels z `client_contacts`
- `ClientGirlStat` rozšířen o `girlSlug` a `photoUrl` (pro budoucí avatar u dívek)

### Fáze C: Backend actions (lib/client-actions.ts)
- `addClientContact()` — validace, šifrování (AES-256-GCM), HMAC pro phone/whatsapp/email, primary flag management
- `removeClientContact()` — smazání kontaktu
- `findDuplicates()` — hledání duplicit přes phone HMAC, telegram_id, podobnou přezdívku
- `mergeClients()` — sloučení klientů (bookings, contacts, telegram_users, drafts, statistiky, poznámky), admin-only

### Fáze D: UI — Klientská karta (app/booking/clients/[id]/page.tsx)
- Multi-kanálová kontakt sekce s `ContactSection` wrapper (toggle pro přidání kontaktu)
- `ContactRow` helper — ikony kanálů, barevné odlišení, PRIMARY badge, TG status (aktivní/neaktivní), poslední interakce
- Deep-link vždy viditelný (ne jen když chybí telegram_id)
- Fallback na legacy kontakty z `booking_clients` pokud `client_contacts` je prázdný
- `ClientDuplicates` panel (admin-only) — varování s možností sloučení
- `MergeConfirmDialog` — potvrzovací dialog se zobrazením obou klientů

### Fáze E: UI — Klientský seznam (app/booking/clients/page.tsx)
- Sort options v UI (Vychozi/Jmeno/Navstevy/Posledni/Utrata) jako URL parametry
- Kanálové ikony v řádku klienta (T/WA/TG/@ s barevným odlišením)
- Sort parametr preserved v search form, pagination, filter links

## Nové soubory
- `components/booking/AddContactForm.tsx` — formulář přidání kontaktu (use client)
- `components/booking/ClientDuplicates.tsx` — panel duplicit (use client)
- `components/booking/MergeConfirmDialog.tsx` — dialog sloučení (use client)
- `components/booking/ContactSection.tsx` — wrapper pro toggle přidání kontaktu (use client)

## Upravené soubory
- `lib/db.ts` — migrace client_contacts tabulky + data migrace
- `lib/client-queries.ts` — nové/rozšířené interfaces, queries, getClientContacts()
- `lib/client-actions.ts` — addClientContact, removeClientContact, findDuplicates, mergeClients
- `app/booking/clients/[id]/page.tsx` — redesign kontaktů, duplicity, TG info
- `app/booking/clients/page.tsx` — sort options, channel icons
