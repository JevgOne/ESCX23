# TASK-020: QA Report — Klientské karty (4 fáze rozšíření)

**Datum:** 2026-09-28  
**Kontrolor:** kontrolor  
**Scope:** Fáze A (phone HMAC search + TG username search), B (client_contacts při registraci), C (TG username sync), D (search placeholder)

---

## VÝSLEDEK: PASS — všechny 4 fáze implementovány správně

---

## 1. TypeScript + Build

`npx tsc --noEmit` — PASS (3 pre-existující chyby pouze v e2e/full-test.spec.ts)

`npm run build` — PASS, žádné errory ani varování

---

## 2. SIMPLIFY

Verdikt: OK

- Fáze A: +14 řádků do getClientList() — čistá podmínka phoneLike/textSearch
- Fáze B: +7 řádků do handleRegisterNewClient() — 1 INSERT za existujícím telegram_users INSERT
- Fáze C: +11 řádků do buildClientContext() — 2 fire-and-forget UPDATE
- Fáze D: 1 string v placeholder

Žádná duplicita, žádná zbytečná abstrakce.

---

## 3. REVERZNÍ KONTROLA

### FÁZE A: Hledání přes telefon (HMAC) a TG username

Soubor: lib/client-queries.ts:117-143

Implementace:
```ts
const phoneLike = /^\+?\d[\d\s\-()]{5,}$/.test(term);
if (phoneLike) {
  const phoneHmac = hmacSearch(term);
  where += ` AND bc.id IN (SELECT cc.client_id FROM client_contacts cc
    WHERE cc.value_hmac = ? AND cc.channel IN ('phone', 'whatsapp'))`;
} else {
  where += ` AND (bc.nickname LIKE ? OR bc.client_number LIKE ?
    OR bc.id IN (SELECT cc.client_id FROM client_contacts cc
      WHERE cc.telegram_username LIKE ? AND cc.channel = 'telegram'))`;
}
```

Plán vs implementace: PASS

Import hmacSearch: PASS (lib/client-queries.ts:7)

Phone regex test cases:
- +420 777 123 456 → match OK
- 777123456 → match OK
- petr, @jankotek, LG-1234 → no match OK
- WARN: 420-777-123-456 (bez +) → false positive, HMAC neodpovídá → prázdný výsledek (bezpečné)

TG username hledání: PASS — LIKE partial match v cc.telegram_username

### FÁZE B: client_contacts záznam při registerNewClient

Soubor: lib/telegram-ai/tool-handlers.ts:535-541

```ts
await db.execute({
  sql: `INSERT OR IGNORE INTO client_contacts
          (client_id, channel, value_encrypted, telegram_username, is_primary, verified)
        VALUES (?, 'telegram', ?, ?, 1, 1)`,
  args: [clientId, ctx.chatId, ctx.telegramUsername],
});
```

- INSERT OR IGNORE — bez duplicit: PASS
- channel='telegram', is_primary=1, verified=1: PASS
- value_encrypted = ctx.chatId (plaintext) — konzistentní s client-actions.ts:132: PASS
- telegram_username = ctx.telegramUsername (může být null): PASS

### FÁZE C: TG username sync při každé interakci

Soubor: lib/telegram-ai/context.ts:57-68

```ts
if (username && clientId) {
  db.execute({ sql: `UPDATE telegram_users SET telegram_name = ?
    WHERE client_id = ? AND (telegram_name IS NULL OR telegram_name != ?)`,
    args: [username, clientId, username] }).catch(() => {});
  db.execute({ sql: `UPDATE client_contacts SET telegram_username = ?
    WHERE client_id = ? AND channel = 'telegram'
    AND (telegram_username IS NULL OR telegram_username != ?)`,
    args: [username, clientId, username] }).catch(() => {});
}
```

- Guard `username && clientId`: PASS
- WHERE telegram_name != ? — aktualizuje jen při změně: PASS
- Fire-and-forget .catch(() => {}): PASS
- Neblokuje request: PASS

### FÁZE D: Search placeholder

Soubor: app/booking/clients/page.tsx:90

placeholder="Jmeno, kod, telefon nebo @telegram" — PASS

---

## 4. Bezpečnost

| Oblast | Status |
|--------|--------|
| Phone search přes HMAC (nikdy plaintext v WHERE) | PASS |
| INSERT OR IGNORE pro client_contacts | PASS |
| TG channel value_encrypted = plaintext (konzistentní s client-actions.ts) | PASS |
| SQL injection — parametrizované dotazy | PASS |
| Fire-and-forget UPDATE — chyba nerozbije konverzaci | PASS |

---

## 5. Poznámky (nekritické)

1. Phone regex false positive: 420-777-123-456 projde phoneLike test, ale HMAC neodpovídá normalizovanému číslu v DB → výsledek = prázdná sada, ne špatný výsledek. Bezpečné.

2. client_contacts INSERT bez value_hmac — správně, HMAC se počítá jen pro phone/whatsapp/email (TG channel hledání jde přes telegram_username LIKE, ne HMAC).

---

## Závěr

| Check | Status |
|-------|--------|
| TSC --noEmit | PASS |
| npm run build | PASS |
| FÁZE A: phone HMAC search v client_contacts | PASS |
| FÁZE A: TG username LIKE search | PASS |
| FÁZE A: hmacSearch import | PASS |
| FÁZE B: client_contacts INSERT při registraci | PASS |
| FÁZE B: INSERT OR IGNORE, správné hodnoty | PASS |
| FÁZE C: telegram_name sync (telegram_users) | PASS |
| FÁZE C: telegram_username sync (client_contacts) | PASS |
| FÁZE C: fire-and-forget + WHERE guard | PASS |
| FÁZE D: search placeholder aktualizován | PASS |
| Phone regex false positive (nekritické) | WARN |

APPROVE.
