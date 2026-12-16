# QA Report: Bot Phone Collection + Confirmation Flow

**Datum:** 2026-11-30  
**Kontrolor:** QA agent  
**Scope:** Confirmation flow (dvoustupňové) + phone collection + cron

---

## VERDIKT: ✅ PASS — implementace je kompletní a funkční

---

## A) Confirmation Flow (dvoustupňové potvrzení)

### handleConfirm (booking-flow.ts)
- ✅ `confirmationDueAt = bookingStartUtc - 2h` — správně
- ✅ `deadlineDisplay` ukazuje `start - 1h` (cancellation window) — správně
- ✅ Pouze Cancel button při vytvoření rezervace (ne Confirm) — správně
- ✅ Totéž pro pending i confirmed booking

### handleClientConfirm (booking-flow.ts)
- ✅ `step=1 → step=2` (první potvrzení 2h before)
- ✅ `step=3 → step=4, status=confirmed` (druhé potvrzení 1h before)
- ✅ Fallthrough na standard confirm pro needsConfirmation=0 nebo legacy
- ✅ `confirmation_step` a `needs_confirmation` jsou SELECT-ovány v dotazu (řádek 1773)

### Cron Steps 1a/1b/1c/1d (route.ts)
- ✅ Step 1a: `step=0 AND confirmation_due_at <= nowUtc` → send + step=1
- ✅ Step 1b: `step=1 AND sent_at <= fiveMinAgo` → cancel
- ✅ Step 1c: `step=2 AND date=today AND start_time <= cutoffTime` → send + step=3
- ✅ Step 1d: `step=3 AND sent_at <= fiveMinAgo` → cancel
- ✅ `fiveMinAgo` a `nowUtc` jsou sdílené proměnné — správně inicializovány před bloky
- ✅ SQL `status IN ('pending', 'confirmed')` — konzistentní ve všech dotazech

### i18n — confirm.first_ok
- ✅ cs: "Prvni potvrzeni OK! Posleme ti jeste jedno 1 hodinu pred schuzkou."
- ✅ en: "First confirmation OK! We'll send another one 1 hour before the appointment."
- ✅ uk: "Перше підтвердження OK! Надішлемо ще одне за 1 годину до зустрічі."

---

## B) Phone Collection

### handlePendingRegistration (booking-flow.ts)
- ✅ Vytvoří klienta → nastaví `step = 'awaiting_phone'` (ne expire)
- ✅ Pošle welcome + ask_phone s keyboard

### handlePendingPhone (booking-flow.ts)
- ✅ Najde draft se `step = 'awaiting_phone'`
- ✅ Uloží telefon do `client_contacts` (channel='phone', encrypted) pokud phone != null
- ✅ Expiruje draft
- ✅ Pošle `phone_saved` nebo `phone_skipped`
- ✅ Volá `buildClientContext` + pokračuje v booking flow

### telegram-bot.ts wiring
- ✅ `handlePendingPhone` importován na řádku 8
- ✅ Contact share handler: řádek 44-61 — `update.message?.contact` → volá `handlePendingPhone(chatId, phone_number, lang)`
- ✅ Typed text handler: řádek 133-142 — regex `/^\+?\d[\d\s\-]{6,14}$/`, volá `handlePendingPhone(chatId, text|null, lang)`
- ✅ `TelegramUpdate.message.contact` je správně definován v type (řádek 24)
- ✅ Skip (text který neodpovídá phone regex) → `handlePendingPhone(chatId, null, lang)` — skips correctly

### i18n — phone keys (všechny 3 jazyky)
- ✅ cs: `flow.ask_phone`, `flow.phone_saved`, `flow.phone_skipped`, `btn.share_phone`, `btn.skip_phone`
- ✅ en: všechny přítomny
- ✅ uk: všechny přítomny

### DB migration — awaiting_phone
- ✅ `booking_drafts_awaiting_phone` migration správně rekonstruuje tabulku s novým CHECK constraint
- ✅ Datový přenos ze staré tabulky zahrnut v INSERT INTO ... SELECT
- ✅ `confirmation_step` sloupec přidán přes ALTER TABLE
- ✅ `confirmation_reminder_count` sloupec přidán přes ALTER TABLE

---

## C) TypeScript + Security

### TypeScript
- ✅ `npx tsc --noEmit` — 0 chyb v lib/* a app/* (3 chyby jen v e2e/tests/*.spec.ts — pre-existující, nesouvisí)

### Security
- ✅ Telefon ukládán přes `safeEncrypt()` — PII šifrováno
- ✅ Telegram chatId ukládán šifrovaně (`safeEncrypt + hashForSearch`)
- ✅ Callback routing: pouze `bk_remind_ok` → handleClientConfirm, žádné injection riziko

---

## Drobné poznámky (nízká priorita, neblokující)

### 1. Edge case: needsConfirmation=1 + step=0 před cron remindrem
Pokud klient klikne na starý `bk_remind_ok` link z jiné zprávy (z budoucí změny) a step je ještě 0, projde standard confirm path a obejde dvoustupňový flow. V praxi nerealizovatelné, protože booking po vytvoření dostane pouze Cancel button.

### 2. Step 1b/1d bez date filtru
Bookings s step=1/3 z minulých dnů budou také zahrnuty. Ale Step 0 (past-date expiry) je spouštěn první — takže stará data jsou vyčištěna předem.

### 3. cron.confirm_body — 5 minut je agresivní
Nové wording: "Potvrd prosim svou rezervaci do 5 minut" — cron běží každých 15 minut, takže reálný timeout je 5-20 minut. Konzistentní, ale uživatel může vidět timeout dřív než avizovaných 5 minut. Není bug, ale UX poznámka.

---

## Souhrn

| Oblast | Status |
|--------|--------|
| handleConfirm — confirmationDueAt | ✅ |
| handleConfirm — only Cancel button | ✅ |
| handleClientConfirm — step 1→2 | ✅ |
| handleClientConfirm — step 3→4 | ✅ |
| Cron 1a/1b/1c/1d | ✅ |
| fiveMinAgo SQL queries | ✅ |
| i18n confirm.first_ok (3 langs) | ✅ |
| handlePendingRegistration → awaiting_phone | ✅ |
| handlePendingPhone — save/skip | ✅ |
| telegram-bot.ts contact wiring | ✅ |
| telegram-bot.ts text phone wiring | ✅ |
| i18n phone keys (3 langs) | ✅ |
| DB migration awaiting_phone | ✅ |
| TypeScript clean | ✅ |
| Security (encrypted PII) | ✅ |
