# TASK-020: Profesionální klientské karty — Multi-kanálová identita

## Status: PLAN HOTOVÝ — čeká na implementaci

---

## Analýza aktuálního stavu

### Datový model (booking_clients)
- `phoneEncrypted` / `phoneHmac` — jedno telefonní číslo (AES-256-GCM šifrované)
- `telegramId` — Telegram chat ID (propojené přes deep-link `/start LG_{token}`)
- `nickname` — zobrazení pro dívky/operátorku
- `source` — phone | telegram | whatsapp | walkin | web
- `deep_link_token` — token pro Telegram deep-link aktivaci

### telegram_users tabulka
- `telegram_user_id` — numeric TG user ID
- `telegram_name` — first_name z TG
- `chat_id` — pro odesílání zpráv
- `activation_token` — jednorázový deep-link token
- Propojeno přes `client_id` → `booking_clients.id`

### Co CHYBÍ pro multi-kanálovou identitu
1. **WhatsApp číslo** — klient může mít jiné WA číslo než hlavní telefon
2. **Telegram username** — @username (v telegram_users.telegram_name je jen first_name, ne @username)
3. **Více telefonních čísel** — klient může volat z různých čísel
4. **Deduplikace** — žádná detekce duplicit
5. **Řazení** — aktuálně: trust_level → total_visits → nickname. Chybí: sort by last visit, by girl preference
6. **Klientská karta** — nezobrauje telegram_users data (username, last_interaction, active status)

### Existující klientská karta (app/booking/clients/[id]/page.tsx)
- Redesignovaná 2-sloupcová karta (280px left + 1fr right)
- LEFT: avatar, nickname, LG-XXXX, trust badge, quick stats (visits/no-show/body), book button, kontakty, oblíbené dívky
- RIGHT: stats bar, notes, trust actions, booking historie
- Kontakt sekce ukazuje: telefon (dešifrovaný pro admina), telegram ID, deep-link, email
- **PROBLÉM:** Nezobrazuje telegram_name, username, last_interaction z telegram_users tabulky
- **PROBLÉM:** Jeden telefon = jeden kontaktní údaj, žádný WA oddělený kontakt

---

## Plán implementace

### Fáze A: Rozšíření DB schématu — nová tabulka `client_contacts`

**Proč nová tabulka:** Klient může mít N kontaktních kanálů (2 telefony, 1 WA, 1 TG). Ukládání do jednoho řádku `booking_clients` je limitující. Normalizovaná M:N tabulka umožní flexibilní multi-kanálovou identitu.

#### Krok A1: Migrace v `lib/db.ts`

Přidat do `runMigrations()`:

```sql
CREATE TABLE IF NOT EXISTS client_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('phone', 'whatsapp', 'telegram', 'email')),
  value_encrypted TEXT,          -- AES-256-GCM (číslo/email/username)
  value_hmac TEXT,               -- HMAC-SHA256 pro vyhledávání
  label TEXT,                    -- "Osobní", "Pracovní", "WA hlavní"
  is_primary INTEGER DEFAULT 0, -- primární kontakt v kanálu
  telegram_username TEXT,        -- @username (jen pro channel=telegram)
  verified INTEGER DEFAULT 0,   -- ověřený kontakt (deep-link aktivace)
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (client_id) REFERENCES booking_clients(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cc_client ON client_contacts(client_id);
CREATE INDEX IF NOT EXISTS idx_cc_hmac ON client_contacts(value_hmac);
CREATE INDEX IF NOT EXISTS idx_cc_channel ON client_contacts(channel);
```

#### Krok A2: Migrace existujících dat

Po vytvoření tabulky, **jednorázová migrace** existujících kontaktů z `booking_clients` do `client_contacts`:

```sql
-- Telefon → client_contacts (channel=phone)
INSERT INTO client_contacts (client_id, channel, value_encrypted, value_hmac, is_primary, verified)
SELECT id, 'phone', phone_encrypted, phone_hmac, 1, 1
FROM booking_clients
WHERE phone_encrypted IS NOT NULL;

-- Email → client_contacts (channel=email)
INSERT INTO client_contacts (client_id, channel, value_encrypted, is_primary)
SELECT id, 'email', email_encrypted, 1
FROM booking_clients
WHERE email_encrypted IS NOT NULL;

-- Telegram → client_contacts (channel=telegram)
INSERT INTO client_contacts (client_id, channel, value_encrypted, telegram_username, is_primary, verified)
SELECT bc.id, 'telegram', bc.telegram_id, tu.telegram_name, 1,
  CASE WHEN tu.is_active = 1 THEN 1 ELSE 0 END
FROM booking_clients bc
LEFT JOIN telegram_users tu ON tu.client_id = bc.id
WHERE bc.telegram_id IS NOT NULL;
```

**DŮLEŽITÉ:** Staré sloupce v `booking_clients` (phone_encrypted, phone_hmac, email_encrypted, telegram_id) ZACHOVAT jako fallback. Číst primárně z `client_contacts`, fallback na staré sloupce. Smazat staré sloupce až ve fázi 2 po ověření.

**Soubory:**
- `lib/db.ts` — přidat migrace do `runMigrations()` (cca řádek 480+)

---

### Fáze B: Rozšíření queries a actions

#### Krok B1: Rozšířit `lib/client-queries.ts`

**B1a: Nový interface `ClientContact`**

```ts
export interface ClientContact {
  id: number;
  channel: 'phone' | 'whatsapp' | 'telegram' | 'email';
  valueDecrypted: string | null;  // dešifrováno pro admina
  valueEncrypted: string | null;
  label: string | null;
  isPrimary: boolean;
  telegramUsername: string | null;
  verified: boolean;
}
```

**B1b: Nová funkce `getClientContacts(clientId)`**

```ts
export async function getClientContacts(clientId: number): Promise<ClientContact[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, channel, id',
    args: [clientId],
  });
  // Decrypt value_encrypted pro admina (stejný pattern jako getClientDetail)
  // ...
}
```

**B1c: Rozšířit `getClientDetail()` o telegram_users data**

Přidat LEFT JOIN na `telegram_users`:

```ts
// V SELECT přidat:
tu.telegram_user_id AS tg_user_id,
tu.telegram_name AS tg_name,
tu.chat_id AS tg_chat_id,
tu.is_active AS tg_is_active,
tu.last_interaction AS tg_last_interaction

// V FROM přidat:
LEFT JOIN telegram_users tu ON tu.client_id = bc.id
```

Rozšířit `ClientDetail` interface:

```ts
// Přidat pole:
telegramUserId: string | null;
telegramName: string | null;
telegramChatId: string | null;
telegramActive: boolean;
telegramLastInteraction: string | null;
```

**B1d: Rozšířit `getClientList()` o řazení**

Přidat parametr `sort`:

```ts
sort?: 'name' | 'visits' | 'last_visit' | 'spent' | 'created';
```

Aktuální ORDER BY: trust_level → total_visits → nickname.  
Nové varianty:
- `name`: `ORDER BY bc.nickname COLLATE NOCASE`
- `visits`: `ORDER BY bc.total_visits DESC`
- `last_visit`: `ORDER BY last_visit DESC NULLS LAST`
- `spent`: `ORDER BY bc.total_spent DESC`
- `created`: `ORDER BY bc.created_at DESC`

Default zůstane trust_level → total_visits → nickname.

**B1e: Rozšířit `getClientGirlStats()` o fotky dívek**

Přidat photo JOIN (jak bylo v předchozím plánu TASK-CLIENT-CARD-plan.md):

```ts
SELECT g.name AS girl_name, g.slug, COUNT(*) AS cnt,
  (SELECT gp.url FROM girl_photos gp WHERE gp.girl_id = g.id
   AND gp.is_primary = 1 LIMIT 1) AS photo_url
```

Rozšířit `ClientGirlStat`:
```ts
export interface ClientGirlStat {
  girlName: string;
  girlSlug: string;
  visitCount: number;
  photoUrl: string | null;
}
```

**Soubory:** `lib/client-queries.ts`

#### Krok B2: Rozšířit `lib/client-actions.ts`

**B2a: Přidat kontakt**

```ts
export async function addClientContact(
  clientId: number,
  channel: string,
  value: string,       // plaintext (phone/email/telegram)
  label?: string,
  isPrimary?: boolean,
): Promise<{ ok: true; contactId: number } | { error: string }>
```

Logika:
- Validovat channel (phone/whatsapp/telegram/email)
- Šifrovat value → `encrypt(value)`
- Vytvořit HMAC → `hmacSearch(value)` (pro phone/whatsapp), `hashForSearch(value)` (pro email/telegram)
- INSERT do `client_contacts`
- Pokud `isPrimary`, nastavit ostatní kontakty stejného kanálu na `is_primary = 0`

**B2b: Odebrat kontakt**

```ts
export async function removeClientContact(
  clientId: number,
  contactId: number,
): Promise<{ ok: true } | { error: string }>
```

**B2c: Sloučit klienty (deduplikace)**

```ts
export async function mergeClients(
  keepId: number,     // klient který zůstane
  mergeId: number,    // klient který se sloučí (smaže)
): Promise<{ ok: true } | { error: string }>
```

Logika:
1. Auth check — pouze admin
2. Přesunout bookings_v2: `UPDATE bookings_v2 SET client_id = ? WHERE client_id = ?`
3. Přesunout client_contacts: `UPDATE client_contacts SET client_id = ? WHERE client_id = ?`
4. Přesunout telegram_users: `UPDATE telegram_users SET client_id = ? WHERE client_id = ?`
5. Přesunout booking_drafts: `UPDATE booking_drafts SET client_id = ? WHERE client_id = ?`
6. Sloučit statistiky: total_visits += merge.total_visits, total_spent += merge.total_spent, no_show_count += merge.no_show_count
7. Poznámky: notes = keep.notes + "\n---\nSloučeno z " + merge.clientNumber + ":\n" + merge.notes
8. Smazat merge klienta: `DELETE FROM booking_clients WHERE id = ?`
9. Audit log

**B2d: Najít duplicity**

```ts
export async function findDuplicates(clientId: number): Promise<{
  clientId: number;
  clientNumber: string;
  nickname: string;
  matchType: 'phone' | 'telegram' | 'name';
  matchDetail: string;
}[]>
```

Logika:
1. Najít klienta (get phone_hmac, telegram_id, nickname)
2. Hledat ostatní klienty se stejným phone_hmac (přes client_contacts.value_hmac)
3. Hledat klienty se stejným telegram_id
4. Hledat klienty s podobným nickname (LIKE '%nickname%')
5. Vrátit seznam potenciálních duplicit

**Soubory:** `lib/client-actions.ts`

---

### Fáze C: UI — Rozšíření klientské karty

#### Krok C1: Kontakt sekce redesign (`app/booking/clients/[id]/page.tsx`)

Stávající kontakt sekce zobrazuje:
- Telefon (T ikona) — šifrovaný nebo dešifrovaný
- Telegram (TG ikona) — telegram_id
- Deep-link (DL ikona) — t.me/studioflow3_bot?start=LG_{token}
- Email (@ ikona) — šifrovaný nebo dešifrovaný

**Nový design — multi-kanálový:**

```
KONTAKTY (3)
+----------------------------------------------+
| [Phone icon]  Telefon (Osobní)      PRIMARY  |
|               +420 777 123 456               |
|                                              |
| [WA icon]     WhatsApp                       |
|               +420 608 555 123               |
|                                              |
| [TG icon]     Telegram        ● Aktivní      |
|               @petr_prague                   |
|               Poslední interakce: 20.9.2026  |
|                                              |
| [Email icon]  Email                          |
|               klient@email.cz                |
+----------------------------------------------+
| + Přidat kontakt                             |
+----------------------------------------------+
```

Každý kontakt řádek zobrazí:
- Ikona kanálu (barevně odlišená: zelená=phone, zelená WA=whatsapp, modrá=telegram, světle modrá=email)
- Typ + label (pokud existuje) + PRIMARY badge
- Hodnota (dešifrovaná pro admina, "šifrováno" pro ostatní)
- Pro Telegram: @username, stav (aktivní/neaktivní), poslední interakce
- Pro neaktivovaný Telegram: deep-link URL

**Soubory:** `app/booking/clients/[id]/page.tsx`

#### Krok C2: Přidat kontakt formulář (client component)

Nový component `components/booking/AddContactForm.tsx` ('use client'):

```
+----------------------------------------------+
| PŘIDAT KONTAKT                               |
|                                              |
| Kanál:  [Phone] [WhatsApp] [Telegram] [Email]|
|                                              |
| Hodnota: [__________________________]        |
|                                              |
| Popisek: [__________________________]        |
|          (volitelný: "Osobní", "Pracovní")   |
|                                              |
| [ ] Primární kontakt                         |
|                                              |
| [Uložit]  [Zrušit]                          |
+----------------------------------------------+
```

- Volá server action `addClientContact()`
- Po uložení refresh stránky

**Soubory:** `components/booking/AddContactForm.tsx` (NOVÝ)

#### Krok C3: Deduplikace UI — panel na klientské kartě

Pokud `findDuplicates()` vrátí výsledky, zobrazit varování na kartě:

```
+----------------------------------------------+
| ⚠ MOŽNÉ DUPLICITY (2)                       |
|                                              |
| [Avatar] Karel M (LG-0078)                   |
|          Shoda: stejný telefon               |
|          [Sloučit →]                         |
|                                              |
| [Avatar] KarelM_TG (LG-0142)                |
|          Shoda: stejný Telegram              |
|          [Sloučit →]                         |
+----------------------------------------------+
```

Klik na "Sloučit →" otevře potvrzovací dialog:
- Zobrazí oba klienty vedle sebe (nickname, kontakty, stats)
- Admin vybere který zůstane (default: ten s více návštěvami)
- Potvrzení → volá `mergeClients(keepId, mergeId)`

**Soubory:**
- `components/booking/ClientDuplicates.tsx` (NOVÝ, 'use client')
- `components/booking/MergeConfirmDialog.tsx` (NOVÝ, 'use client')

#### Krok C4: Rozšíření klientského seznamu (`app/booking/clients/page.tsx`)

**C4a: Sort options**

Přidat řadící tlačítka vedle filtrů:

```
Řazení: [Jméno] [Návštěvy ↓] [Poslední ↓] [Útrata ↓]
```

URL parametr: `?sort=name|visits|last_visit|spent`

**C4b: Rozšíření řádku o kanálové ikony**

V listu klientů přidat malé ikony kanálů:

```
[J] Josef Klient      LG-0042    12 návštěv  VIP   [📱 💬 ✈️]   15.9.2026
```

Ikony: 📱 = phone, 💬 = WhatsApp, ✈️ = Telegram, @ = email
Zobrazují se jen kanály které klient má.

Potřeba: JOIN na `client_contacts` v `getClientList()`:

```sql
(SELECT GROUP_CONCAT(DISTINCT channel) FROM client_contacts WHERE client_id = bc.id) AS channels
```

**Soubory:** `app/booking/clients/page.tsx`, `lib/client-queries.ts`

---

### Fáze D: Deep-link propojení WA→Telegram

#### Krok D1: Rozšířit import kontaktů o WA kanál

V `app/api/admin/import-contacts/route.ts` a `scripts/import-contacts.ts`:
- Při importu telefonu → vytvořit záznam v `client_contacts` s `channel='phone'`
- Generovat i WA deep-link: `https://wa.me/{phone}?text=...` (zobrazit v kartě)

**Soubory:** `scripts/import-contacts.ts`, `app/api/admin/import-contacts/route.ts`

#### Krok D2: Telegram deep-link na klientské kartě

Aktuálně: deep-link se zobrazuje jen pokud klient NEMÁ telegram_id.
Nově: Vždy zobrazit deep-link URL pro kopírování (operátorka může poslat klientovi přes WA).

Format: `t.me/studioflow3_bot?start=LG_{token}`

Pokud klient ještě nemá deep_link_token, vygenerovat ho při zobrazení karty.

**Soubory:** `app/booking/clients/[id]/page.tsx`, `lib/client-queries.ts`

---

## Soubory k úpravě — přehled

### Nové soubory:
| Soubor | Účel |
|--------|------|
| `components/booking/AddContactForm.tsx` | Formulář přidání kontaktu (use client) |
| `components/booking/ClientDuplicates.tsx` | Panel možných duplicit (use client) |
| `components/booking/MergeConfirmDialog.tsx` | Dialog sloučení klientů (use client) |

### Upravované soubory:
| Soubor | Co se mění |
|--------|-----------|
| `lib/db.ts` | Migrace: CREATE TABLE client_contacts, data migrace |
| `lib/client-queries.ts` | getClientContacts(), rozšíření getClientDetail() o TG data, getClientList() o sort + channels, getClientGirlStats() o fotky |
| `lib/client-actions.ts` | addClientContact(), removeClientContact(), mergeClients(), findDuplicates() |
| `app/booking/clients/[id]/page.tsx` | Redesign kontakt sekce (multi-kanálová), duplicity panel, TG info |
| `app/booking/clients/page.tsx` | Sort options, kanálové ikony v řádku |
| `scripts/import-contacts.ts` | Migrace na client_contacts |

### Soubory BEZ změny:
- `lib/crypto.ts` — šifrovací funkce zůstávají (encrypt, decrypt, hmacSearch)
- `components/booking/ClientNotes.tsx` — funkční, beze změny
- `components/booking/ClientTrustActions.tsx` — funkční, beze změny
- `lib/telegram-bot.ts` — deep-link aktivace stále funguje přes booking_clients.deep_link_token
- `prisma/schema.prisma` — client_contacts je raw SQL tabulka (jako zbytek)

---

## Pořadí implementace

```
KROK 1: DB migrace (lib/db.ts)
  ├── CREATE TABLE client_contacts
  ├── Migrace existujících dat (phone, email, telegram)
  └── Indexy
  
KROK 2: Backend queries (lib/client-queries.ts)
  ├── getClientContacts()
  ├── getClientDetail() + TG JOIN
  ├── getClientList() + sort param + channels
  └── getClientGirlStats() + fotky

KROK 3: Backend actions (lib/client-actions.ts)
  ├── addClientContact()
  ├── removeClientContact()
  ├── findDuplicates()
  └── mergeClients()

KROK 4: UI — klientská karta (app/booking/clients/[id]/page.tsx)
  ├── Multi-kanálová kontakt sekce
  ├── TG info (username, last interaction, active)
  ├── Deep-link vždy viditelný
  ├── AddContactForm component
  └── ClientDuplicates component

KROK 5: UI — klientský seznam (app/booking/clients/page.tsx)
  ├── Sort options (URL params)
  └── Kanálové ikony v řádku

KROK 6: MergeConfirmDialog component
  └── Dialog sloučení s porovnáním klientů
```

Závislosti: KROK 1 → KROK 2 → KROK 3 → KROK 4/5/6 (paralelně)

---

## Očekávaný výsledek

1. **Multi-kanálová identita** — klient může mít N kontaktů různých typů (telefon, WA, TG, email), každý s labelem a primary flagemm
2. **Profesionální řazení** — podle jména, počtu návštěv, poslední návštěvy, útraty
3. **Klientská karta** — přehledně zobrazuje všechny kontakty, TG stav (aktivní/neaktivní, @username, poslední interakce)
4. **Deduplikace** — automatická detekce duplicit (stejný telefon/TG), admin sloučí jedním klikem
5. **Deep-link WA→TG** — operátorka kopíruje t.me/studioflow3_bot?start=LG_{token} a pošle klientovi přes WA

---

## Bezpečnostní poznámky

1. **Šifrování** — všechny kontaktní údaje v `client_contacts.value_encrypted` šifrované AES-256-GCM (stejný klíč BOOKING_ENCRYPTION_KEY)
2. **HMAC vyhledávání** — `value_hmac` pro deduplikaci bez dešifrování
3. **Audit log** — dešifrování logované do `booking_audit_log`
4. **Role check** — dešifrování PII jen pro admin, addContact/mergeClients jen pro admin/operator
5. **Merge je nevratný** — audit log zaznamenává merge operaci s detaily obou klientů
