# TASK-020: Evzen THE KING — Final Review

**Datum:** 2026-09-28
**Zadani:** Profesionalni klientske karty — multi-kanalova identita
**Verdikt:** SCHVALENO s 1 stredne zavaznym nalezem (potvrzuji QA)

---

## Doslovne zadani od uzivatele

"potrebuju kdyz mame ten adresar seradit ty klienty, ted je mame podle cisla, co kdyz nejaky klient kdyz mu posleme zpravu do WA neboli odkaz tak pouzije jine cislo nebo jenom nick na telegramu? Musime mit ty karty serazene profesionalne aby se vedelo co je co"

---

## Kontrola bod po bodu

### 1. Multi-kanalova identita

**Stav: ODPOVIDA ZADANI**

Uzivatel rika: "co kdyz klient pouzije jine cislo nebo jenom nick na telegramu"

Implementace:
- `lib/db.ts:1132-1151` — Nova tabulka `client_contacts` se sloupci:
  - `client_id` (FK na booking_clients)
  - `channel` CHECK('phone', 'whatsapp', 'telegram', 'email')
  - `value_encrypted` (AES-256-GCM pro phone/WA/email, plaintext pro TG)
  - `value_hmac` (pro vyhledavani phone/WA/email)
  - `telegram_username` + `telegram_username_encrypted`
  - `label` (volitelny: "Osobni", "Pracovni")
  - `is_primary` flag
  - `verified` flag
  - Indexy na client_id, value_hmac, channel
- `lib/client-actions.ts:102-151` — `addClientContact()` — pridani noveho kontaktu:
  - Validace kanalu a hodnoty
  - Sifrovani phone/WA/email, HMAC pro vyhledavani
  - Primary flag management (odebere primary z ostatnich stejneho kanalu)
- `lib/client-actions.ts:157-169` — `removeClientContact()` — smazani kontaktu
- `lib/client-queries.ts:79-88` — Interface `ClientContact` s channel, value, label, isPrimary, telegramUsername, verified
- `lib/client-queries.ts:357-384` — `getClientContacts()` — nacte vsechny kontakty klienta s desifrovanim

Klient MUZE mit vice telefonich cisel (WA + osobni), Telegram nick, email — vsechno pod jednou kartou. ✅

### 2. Razeni klientu

**Stav: ODPOVIDA ZADANI**

Uzivatel rika: "mame ty klienty podle cisla, musime mit karty serazene profesionalne"

Implementace:
- `lib/client-queries.ts:94-206` — `getClientList()` s parametrem `sort`:
  - `name` — `bc.nickname COLLATE NOCASE` (podle jmena abecedne)
  - `visits` — `bc.total_visits DESC` (podle poctu navstev)
  - `last_visit` — podle posledni navstevy
  - `spent` — `bc.total_spent DESC` (podle utraty)
  - `created` — podle data vytvoreni
  - Default: VIP → regular → verified → new, pak navstevy DESC, pak jmeno
- `app/booking/clients/page.tsx:36-41` — Sort UI: chipy "Vychozi/Jmeno/Navstevy/Posledni/Utrata"
- Sort se zachovava v URL parametrech pri paginaci i filtrech ✅

Uz NE podle cisla — profesionalni razeni s vice moznostmi. ✅

### 3. Klientska karta

**Stav: ODPOVIDA ZADANI**

Uzivatel rika: "aby se vedelo co je co"

Karta zobrazuje (`app/booking/clients/[id]/page.tsx`):
- **Jmeno/nick** — profil karta s inicialom, client_number, trust level badge ✅
- **Vsechna telefonni cisla** (WA, Telegram, osobni) — multi-kanalova kontakt sekce ✅
  - Kanaly barevne rozliseny (T=zelena, WA=zelena, TG=modra, @=modra)
  - PRIMARY badge
  - TG status (aktivni/neaktivni) + posledni interakce
  - Fallback na legacy kontakty z booking_clients pokud client_contacts prazdne
- **Telegram username** — zobrazuje `@username` u TG kontaktu ✅
- **Pocet navstev** — quick stats: navstevy, no-show, body ✅
- **Oblibene divky** — serazeny seznam s poctem navstev (1. = oblibena) ✅
- **Historie bookingu** — tabulka: datum, divka, delka, kanal, status, cena, body ✅
  - Desktop: tabulka, Mobile: karty (responsive) ✅
- **Poznamky** — editovatelne (ClientNotes komponenta) ✅
- **Trust / Ban akce** — zmena trust levelu, ban/unban (admin only) ✅
- **Deep-link** — `t.me/studioflow3_bot?start=LG_{token}` vzdy viditelny ✅
- **Pridani kontaktu** — ContactSection + AddContactForm (phone/WA/TG/email) ✅

### 4. Deduplikace

**Stav: ODPOVIDA ZADANI**

Uzivatel rika: "(napr. stejne jmeno ale jine cislo)"

Implementace:
- `lib/client-actions.ts:175-294` — `findDuplicates()`:
  - Match po phone HMAC (pres client_contacts) ✅
  - Match po telegram_id (HMAC + plaintext fallback) ✅
  - Match po podobnem nicknamu (LIKE '%nick%') ✅
  - `Set<number>` pro deduplikaci vysledku ✅
- `components/booking/ClientDuplicates.tsx` — Panel duplicit na karte klienta:
  - Zobrazuje mozne duplicity s match detailem
  - Tlacitko "Sloucit" u kazdeho duplicitu
  - Jen pro admin ✅
- `components/booking/MergeConfirmDialog.tsx` — Potvrzovaci dialog:
  - Zobrazuje "Zachovat" vs "Smazat" klienta
  - Varovani "Tato akce je nevratna"
  - Tlacitko "Sloucit a smazat" ✅
- `lib/client-actions.ts:300-385` — `mergeClients()`:
  - Presune bookings, contacts, telegram_users, drafts
  - Slouceni statistik (visits, spent, no_show)
  - Slouceni poznamek
  - Smazani mergeId klienta
  - Admin only ✅

### 5. Deep-link propojeni WA→Telegram

**Stav: ODPOVIDA ZADANI**

Zadani: "Klientovi se posle WA odkaz t.me/studioflow3_bot?start=TOKEN, token je svazany s jeho klientskou kartou"

- `app/booking/clients/[id]/page.tsx:254-265` — Deep-link vzdy viditelny na karte:
  `t.me/studioflow3_bot?start=LG_{client.deepLinkToken}` ✅
- `lib/telegram-bot.ts:51-58` — Handler pro `/start LG_{token}`:
  - `handleDeepLinkActivation()` — propoji telegram_id s existujici klientskou kartou ✅
  - Kontrola duplicitniho propojeni ✅
  - Upsert do telegram_users ✅
- Kdo prijde bez odkazu — identifikace pres registerNewClient (jmenem) ✅
- Bot odpovida vsem, ale jen propojeni/registrovani mohou bookovat ✅

---

## Shoda s QA reportem

QA nasel 4 nalezy:

| # | Nalez | Moje hodnoceni |
|---|-------|----------------|
| 1 | `mergeClients()` chybi audit log | **POTVRZUJI — STREDNE ZAVAZNE**. Merge je nevratna operace, audit log je bezpecnostni pozadavek. Doporucuji opravit pred produkcnim nasazenim. |
| 2 | Telegram ulozeny jako plaintext | NIZKA. Telegram ID/username neni PII ve smyslu GDPR — je to verejne dostupna informace. Komentar v kodu to vysvetluje. Akceptovatelne. |
| 3 | import-contacts script nemigrovan | NIZKA. Existujici klienti migrovani pres DB migraci. Novy import pres admin API je edge case. |
| 4 | ClientDuplicates — chybi spinner | KOSMETICKA. useTransition je pouzit, ale isPending ignorovan. Minor UX. |

---

## Verdikt

**SCHVALENO** s 1 poznamkou:

1. ✅ Multi-kanalova identita — client_contacts tabulka, phone/WA/TG/email kanaly, sifrovani, HMAC
2. ✅ Razeni klientu — 5 sort moznosti (jmeno/navstevy/posledni/utrata/default), uz NE podle cisla
3. ✅ Klientska karta — kompletni: profil, kontakty, oblibene divky, historie, poznamky, trust, deep-link
4. ✅ Deduplikace — phone HMAC, telegram, nickname matching + merge dialog s potvrzenim
5. ✅ Deep-link WA→TG — `t.me/studioflow3_bot?start=LG_{token}`, handler v telegram-bot.ts
6. ✅ Build OK, TSC OK

**POZNAMKA:** `mergeClients()` chybi audit log (QA nalez #1). Merge je nevratna operace — pridat `INSERT INTO booking_audit_log` pred produkcnim deploy. Neblokuje schvaleni ale MUSI se opravit.
