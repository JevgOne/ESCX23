# TASK-020: Profesionální klientské karty — analýza a plán v2

## Závěr analýzy

**Klientské karty jsou UŽ Z VELKÉ ČÁSTI IMPLEMENTOVANÉ.** Systém obsahuje:
- Multi-kanálové kontakty (`client_contacts` tabulka)
- Řazení a filtrování (jméno, návštěvy, poslední návštěva, útrata, trust level)
- Detailní klientskou kartu (profil, kontakty, oblíbené dívky, historie bookingů, poznámky)
- Deduplikaci (detekce duplicit + sloučení klientů)
- Šifrování PII (AES-256-GCM + HMAC pro vyhledávání)

**Zbývající problémy ze zadání uživatele** jsou hlavně UX/funkční mezery:

---

## 1. Současný stav — co JE hotové

### 1.1 DB model

**`booking_clients`** (Prisma: `BookingClient`, `prisma/schema.prisma:34-64`):
- `client_number` (LG-XXXX), `nickname`, šifrované PII (phone, name, surname, email)
- `telegram_id`, `source` (phone/telegram/whatsapp/walkin/web)
- `trust_level` (new/verified/regular/vip), `total_visits`, `total_spent`, `no_show_count`
- `is_banned`, `ban_reason`, `notes`

**`telegram_users`** (Prisma: `TelegramUser`, `prisma/schema.prisma:155-171`):
- `telegram_user_id`, `telegram_name`, `client_id` (1:1 → booking_clients)
- `chat_id`, `activation_token`, `is_active`, `last_interaction`

**`client_contacts`** (raw SQL, `lib/db.ts:1065-1077`):
- `client_id`, `channel` (phone/whatsapp/telegram/email)
- `value_encrypted`, `value_hmac` (pro vyhledávání)
- `label` (Osobní, Pracovní), `is_primary`, `telegram_username`, `verified`
- Migrace z legacy polí v `booking_clients` je hotová (`lib/db.ts:1087-1128`)

### 1.2 UI — klientský seznam

**`app/booking/clients/page.tsx`** (346 řádků):
- Hledání podle jména/kódu
- Filtry: Všichni, VIP, Stálí, Noví, Nedůvěryhodní
- Řazení: Výchozí, Jméno, Návštěvy, Poslední, Útrata
- Řádky: avatar, jméno, kód, statistiky (návštěvy, no-shows), kanály (T/WA/TG/@), badge, datum
- Stránkování (50/strana)

### 1.3 UI — klientská karta (detail)

**`app/booking/clients/[id]/page.tsx`** (707 řádků):

**Levý sloupec:**
- Profilová karta (avatar, jméno, kód, trust badge, statistiky, tlačítko "Nová rezervace")
- Kontakty — multi-kanálové s ikonami (T/WA/TG/@), primární badge, Telegram status (Aktivní/Neaktivní), deep-link
- Přidat kontakt (AddContactForm — 4 kanály, label, primární flag)
- Oblíbené dívky (seřazené podle počtu návštěv)

**Pravý sloupec:**
- Detekce duplicit (ClientDuplicates — shoda telefonu, Telegramu, jména)
- Sloučení klientů (MergeConfirmDialog — přesun bookingů, kontaktů, statistik)
- Revenue stats (útrata, zdroj, první/poslední návštěva, "stálý od")
- Poznámky (editovatelné, ClientNotes)
- Trust/ban akce (ClientTrustActions)
- Historie rezervací (tabulka + mobile karty)

### 1.4 Backend logika

**`lib/client-queries.ts`** (361 řádků):
- `getClientList()` — s filtry, řazením, stránkováním
- `getClientDetail()` — kompletní profil + telegram_users JOIN + dešifrování PII
- `getClientBookingHistory()` — historie s dívkami, kanály, statusy, cenami
- `getClientGirlStats()` — oblíbené dívky s počtem návštěv
- `getClientContacts()` — multi-kanálové kontakty s dešifrováním

**`lib/client-actions.ts`** (361 řádků):
- `updateClientNotes()`, `updateClientTrustLevel()`, `toggleClientBan()`
- `updateClientNickname()`
- `addClientContact()` — šifrování + HMAC + primární flag
- `removeClientContact()`
- `findDuplicates()` — shoda přes phone HMAC, telegram_id, podobná přezdívka
- `mergeClients()` — sloučení bookingů, kontaktů, telegram_users, statistik

### 1.5 Šifrování

**`lib/crypto.ts`** (157 řádků):
- AES-256-GCM (encrypt/decrypt) — formát `iv:tag:ciphertext` (base64)
- HMAC SHA-256 (`hashForSearch`, `hmacSearch`) — deterministický pro vyhledávání
- Normalizace telefonů (česká čísla → +420 prefix)
- Audit log při dešifrování (`auditClientDecrypt`)

---

## 2. Co ZBÝVÁ vylepšit

### 2.1 PROBLÉM: WhatsApp číslo vs. Telegram číslo — automatické propojení

**Popis:** Klient pošle zprávu přes WA s číslem A, pak klikne deep-link v Telegramu z jiného čísla B. Systém vytvoří 2 záznamy v `booking_clients` protože `telegram_id` nesedí.

**Současné řešení:** Manuální sloučení přes "Možné duplicity" panel.

**Chybí:** Automatická detekce při deep-link aktivaci — když klient aktivuje deep-link a token odpovídá existující kartě, propojit. To UŽ funguje (`telegram-bot.ts:167-213`): deep-link aktivace hledá token v `booking_clients.deep_link_token` a propojí `telegram_id`. Takže scénář "klient dostane WA odkaz, klikne v TG" je pokryt — pokud operátor poslal odkaz s tokenem.

**Co skutečně chybí:** Scénář kdy klient píše na TG BOT přímo BEZ deep-linku → `registerNewClient()` vytvoří NOVOU kartu i když klient s tímto telefonním číslem existuje. Bot se ptá jen na přezdívku, ne na číslo.

### 2.2 PROBLÉM: Hledání klientů podle šifrovaného telefonu

**Popis:** Operátor hledá klienta podle telefonu — ale telefon je šifrovaný (AES-256-GCM). Hledání v `getClientList()` funguje POUZE přes `nickname` a `client_number`:

```sql
WHERE bc.nickname LIKE ? OR bc.client_number LIKE ?
```

**Chybí:** Hledání přes HMAC telefonu. Operátor by měl zadat telefon → backend vytvoří HMAC → hledá v `client_contacts.value_hmac`.

### 2.3 PROBLÉM: Chybí hledání přes Telegram username

`getClientList()` nehledá v `telegram_users.telegram_name` ani `client_contacts.telegram_username`. Operátor nemůže najít klienta podle TG jména.

### 2.4 PROBLÉM: Chybí WA číslo jako kanál při manuálním vytvoření klienta

Operátor vytvoří klienta z admin panelu → může přidat kontakty (phone/WA/TG/email), ale při automatické registraci přes TG bota (`registerNewClient`) se nepřidá kontakt do `client_contacts` — jde pouze do `booking_clients.telegram_id`.

### 2.5 PROBLÉM: Telegram username se neaktualizuje

Klient změní TG username → `telegram_users.telegram_name` se neaktualizuje. Měl by se aktualizovat při každé interakci.

---

## 3. Plán implementace

### FÁZE A: Hledání přes telefon a TG username (PRIORITNÍ)

**Soubor: `lib/client-queries.ts`**, funkce `getClientList()` (řádky 94-185)

Rozšířit hledání:

```typescript
// V getClientList(), po řádku 117:
if (search && search.trim()) {
  const term = search.trim();
  
  // Check if search looks like a phone number
  const phoneLike = /^\+?\d[\d\s\-()]{5,}$/.test(term);
  
  if (phoneLike) {
    // Search by phone HMAC in client_contacts
    const phoneHmac = hmacSearch(term);
    where += ` AND bc.id IN (
      SELECT cc.client_id FROM client_contacts cc 
      WHERE cc.value_hmac = ? AND cc.channel IN ('phone', 'whatsapp')
    )`;
    args.push(phoneHmac);
  } else {
    // Search by nickname, client_number, OR telegram username
    where += ` AND (
      bc.nickname LIKE ? 
      OR bc.client_number LIKE ? 
      OR bc.id IN (
        SELECT cc.client_id FROM client_contacts cc 
        WHERE cc.telegram_username LIKE ? AND cc.channel = 'telegram'
      )
    )`;
    const likeTerm = `%${term}%`;
    args.push(likeTerm, likeTerm, likeTerm);
  }
}
```

**Import:** Přidat `import { hmacSearch } from './crypto';` na začátek souboru.

### FÁZE B: Automatický sync TG kontaktu při registraci

**Soubor: `lib/telegram-ai/tool-handlers.ts`**, funkce `handleRegisterNewClient()` (řádky 482-549)

Po vytvoření booking_clients záznamu (řádek 527) přidat:

```typescript
// Also create client_contacts record for telegram
await db.execute({
  sql: `INSERT OR IGNORE INTO client_contacts 
        (client_id, channel, value_encrypted, telegram_username, is_primary, verified)
        VALUES (?, 'telegram', ?, ?, 1, 1)`,
  args: [clientId, ctx.chatId, ctx.telegramUsername],
});
```

### FÁZE C: Aktualizace TG username při interakci

**Soubor: `lib/telegram-ai/context.ts`**, funkce `buildClientContext()` (řádky 8-72)

Po řádku 56 (po nalezení klienta), pokud se username liší:

```typescript
// Update telegram username if changed
if (username && clientId) {
  db.execute({
    sql: `UPDATE telegram_users SET telegram_name = ? WHERE client_id = ? AND (telegram_name IS NULL OR telegram_name != ?)`,
    args: [username, clientId, username],
  }).catch(() => {});
  
  db.execute({
    sql: `UPDATE client_contacts SET telegram_username = ? WHERE client_id = ? AND channel = 'telegram' AND (telegram_username IS NULL OR telegram_username != ?)`,
    args: [username, clientId, username],
  }).catch(() => {});
}
```

### FÁZE D: Vylepšení search UI — placeholder + nápověda

**Soubor: `app/booking/clients/page.tsx`**, řádek 89:

Změnit placeholder:
```typescript
placeholder="Jmeno, kod, telefon nebo @telegram"
```

---

## 4. Souhrn změn po souborech

| Soubor | Změna | Priorita |
|--------|-------|----------|
| `lib/client-queries.ts` | Rozšířit hledání o telefon (HMAC) a TG username | **VYSOKÁ** |
| `lib/telegram-ai/tool-handlers.ts` | Přidat client_contacts záznam při registerNewClient | Střední |
| `lib/telegram-ai/context.ts` | Sync TG username při každé interakci | Střední |
| `app/booking/clients/page.tsx` | Aktualizovat search placeholder | Nízká |

---

## 5. Co se NEMĚNÍ (už funguje)

- Celý vizuál klientských karet (profil, kontakty, dívky, historie)
- Multi-kanálové kontakty (přidání, odebrání, label, primární flag)
- Detekce duplicit + sloučení klientů
- Šifrování PII (AES-256-GCM + HMAC)
- Řazení a filtrování seznamu klientů
- Deep-link propojení WA→TG
- Audit log při dešifrování
- Trust level management (new→verified→regular→vip)
- Ban/unban klientů

---

## 6. Rizika

| Riziko | Mitigace |
|--------|----------|
| HMAC hledání telefonu nevrátí výsledek kvůli jiné normalizaci | `hmacSearch()` už normalizuje (+420, mezery) |
| client_contacts INSERT při registraci duplikuje | `INSERT OR IGNORE` |
| Telegram username sync zbytečně často | WHERE podmínka `telegram_name != ?` filtruje |
| Hledání telefonem pomalé na velkém počtu záznamů | Index `idx_cc_hmac` už existuje |
