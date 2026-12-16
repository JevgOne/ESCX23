# QA Report: Bot Fixy P0-1, P0-2, P1-3, P2-6, P2-8
**Datum:** 2026-11-28
**Kontrolor:** QA agent

---

## Metoda kontroly
- Přečtení zdrojových souborů v dotčených řádcích
- Porovnání s TASK-BOT-AUDIT-plan.md
- TypeScript build check (`tsc --noEmit`)

---

## Reverzní kontrola fixů

### P0-1 — `client_contacts.value_encrypted` musí používat `safeEncrypt(ctx.chatId)` ✅
**Soubor:** `lib/telegram-ai/tool-handlers.ts:574`
```ts
args: [clientId, safeEncrypt(ctx.chatId), ctx.telegramUsername],
```
Potvrzeno: `safeEncrypt(ctx.chatId)` je na správném místě. Plaintext `ctx.chatId` odstraněn.

---

### P0-2 — `handlePendingRegistration` vytváří kompletní záznamy ✅
**Soubor:** `lib/telegram-ai/booking-flow.ts:1365-1394`

Ověřeno:
- `booking_clients` INSERT: obsahuje `telegram_id_encrypted` = `safeEncrypt(chatId)`, `telegram_id_hmac` = `hashForSearch(chatId)` ✅
- `telegram_users` INSERT: řádky 1376-1386, všechna encrypted/HMAC pole vyplněna ✅
- `client_contacts` INSERT: řádky 1389-1393, `value_encrypted` = `safeEncrypt(chatId)` ✅

**Drobný rozdíl oproti tool-handlers.ts:** V `client_contacts` INSERT v booking-flow chybí sloupec `telegram_username`. V tool-handlers.ts (ř. 574) je `ctx.telegramUsername` přítomný. V booking-flow.ts (ř. 1391-1393) sloupec chybí — hodnota bude NULL. Toto je nový nález (audit plán to nespecifikoval), ale jde o nekritickou nekonzistenci (username se doplní asynchronně přes UPDATE při příštím přihlášení v context.ts:62-68).

**Verdict: FIX PLATÍ** — kritické šifrování opraveno, edge case username je přijatelný.

---

### P1-3 — `ClientContext.lang` field + `startBookingFlow` dostává `ctx.lang` ✅
**types.ts:12** — `lang: 'cs' | 'en' | 'uk'` přítomno ✅
**context.ts:81** — `lang: (c.language === 'en' || c.language === 'uk') ? c.language : 'cs'` ✅
**tool-handlers.ts:653** — `startBookingFlow(ctx.chatId, ctx, girlId, date, ctx.lang)` ✅

---

### P2-6 — `de`/`ru` odstraněno z jazykových seznamů ✅
**tools.ts:40** — `'Jazyk: cs, en, uk'` — bez `de` ✅
**system-prompt.ts:31** — `'(cs/en/uk)'` — bez `de`/`ru` ✅

---

### P2-8 — `getClientLang` vrací `null` pro nové klienty, `detectLanguage` se volá jen když `null` ✅
**telegram-i18n.ts:52-62** — `getClientLang` vrací `null` pokud žádný záznam nebo nevalidní hodnota ✅
**telegram-bot.ts:53-58:**
```ts
const dbLang = await getClientLang(chatId);
let lang: Lang = dbLang ?? detectLanguage(langCode, text);
if (!dbLang && lang !== 'cs') {
  updateClientLang(chatId, lang).catch(() => {});
}
```
DB preference vítězí; `detectLanguage` se volá pouze když `dbLang === null` ✅

---

## TypeScript Build Check
```
npx tsc --noEmit
```
**Výsledek:** 3 chyby POUZE v `e2e/tests/full-test.spec.ts` (null check v Playwright testu) — nesouvisí s botem ani s fixy. Produkční zdrojový kód bez chyb.

---

## Simplify — nalezené problémy

### Nový nález: `client_contacts` v booking-flow.ts chybí `telegram_username`
**Závažnost:** Nízká (data se doplní asynchronně)
**Řádek:** `booking-flow.ts:1390-1393`
- tool-handlers.ts: `(client_id, channel, value_encrypted, telegram_username, is_primary, verified)`
- booking-flow.ts: `(client_id, channel, value_encrypted, is_primary, verified)` — chybí `telegram_username`

**Doporučení:** Pro konzistenci doplnit `telegram_username` parametr. Není blokující.

---

## Celkový verdikt

| Fix | Status | Poznámka |
|-----|--------|---------|
| P0-1 | ✅ PASS | `safeEncrypt` správně použit |
| P0-2 | ✅ PASS | Všechna encrypted/HMAC pole přítomna |
| P1-3 | ✅ PASS | `lang` field v `ClientContext`, předáváno do `startBookingFlow` |
| P2-6 | ✅ PASS | `de`/`ru` odstraněno z tools.ts i system-prompt.ts |
| P2-8 | ✅ PASS | DB preference vítězí, detection jen pro nové klienty |
| TS build | ✅ PASS | Produkční kód bez TS chyb |

**Všechny fixy jsou v pořádku. Jeden nový nekritický nález (chybějící `telegram_username` v booking-flow.ts client_contacts INSERT).**
