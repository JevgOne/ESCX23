# TASK-BOT-FINAL-QA — Finální QA všech bot změn

**Datum:** 2026-11-30
**Reviewer:** KONTROLOR
**Commity:** 2c1de11, 4bfb86d, 3055604

---

## Výsledek

### TypeScript check (npx tsc --noEmit)

✅ **Produkční kód: ČISTÝ** — 0 chyb v lib/ a app/api/

⚠️ 3 chyby v `e2e/tests/full-test.spec.ts:26` (null check na `sidebarText`) — testovací soubor, ne produkce. NETŘEBA opravovat hned.

---

## 1. Týdenní přehled (showAvailableGirlsMenu)

| Kritérium | Stav | Poznámka |
|---|---|---|
| ✨ nadpis | ✅ | `\u2728` v textu |
| • u dnů | ✅ | `\u2022` u každého dne |
| Tlačítka bez emoji | ✅ | `${d.label} (${d.girls.length})` |
| Zbytek týdne (dnes → neděle) | ✅ | `daysUntilSunday` smyčka |

**BUG NALEZEN:** DAY_NAMES cs = `['Ne', 'Po', 'Ut', ...]` — úterý je "Ut", spec říká "Út" (s háčkem). Tlačítko bude "Ut 1.12. (2)", ne "Út 1.12. (2)".

Soubor: `lib/telegram-ai/booking-flow.ts:2254`

---

## 2. Detail dne (handleDayDetailCallback)

| Kritérium | Stav | Poznámka |
|---|---|---|
| ☀️ Dopoledne nahoře | ✅ | morning filter: h < 14 |
| 🌙 Odpoledne dole | ✅ | afternoon filter: h >= 14 |
| → u jmen dívek | ✅ | `\u2192 ${g.name}` |
| Tlačítka jen jméno | ✅ | `{ text: allGirls[i].name }` |

---

## 3. Booking receipt (handleConfirm)

| Kritérium | Stav | Poznámka |
|---|---|---|
| Nový klient: "pošleme ti žádost o potvrzení 2 hodiny a 1 hodinu před schůzkou" | ✅ | i18n klíč `flow.booking_pending` obsahuje správný text ve třech jazycích |
| Jen [Ruším] tlačítko (NE [Potvrzuji]) | ✅ | Pouze `bk_remind_cancel` tlačítko odesláno |
| Stálý klient: normální potvrzení + [Ruším] | ✅ | `flow.booking_confirmed` + `bk_remind_cancel` |

---

## 4. Dvoustupňové potvrzení (cron route)

| Kritérium | Stav | Poznámka |
|---|---|---|
| Step 1a: 2h before → reminder s [Potvrzuji][Ruším] → step=1 | ✅ | řádky 73-99 |
| Step 1b: 5min po 1a bez odpovědi → cancel | ✅ | řádky 103-119, filtr `needs_confirmation=1` |
| Step 1c: 1h before (step=2) → druhý reminder → step=3 | ✅ | řádky 122-149 |
| Step 1d: 5min po 1c bez odpovědi → cancel | ✅ | řádky 152-169 |
| Step 1e: stálí klienti 1h before → reminder (bez auto-cancel) | ✅ | řádky 172-228, `needs_confirmation=0` odděleno |

**Kolize step=1 ověřena:** Step 1b filtruje `needs_confirmation=1`, Step 1e nastavuje `step=1` jen u `needs_confirmation=0`. Žádná kolize.

---

## 5. Phone collection

| Kritérium | Stav | Poznámka |
|---|---|---|
| Po zadání jména → awaiting_phone | ✅ | `UPDATE booking_drafts SET step = 'awaiting_phone'` |
| Contact share handler | ✅ | `update.message?.contact` → `handlePendingPhone(chatId, phone)` v telegram-bot.ts:54 |
| Text phone handler | ✅ | regex `/^\+?\d[\d\s\-]{6,14}$/` → `handlePendingPhone(chatId, text.trim())` |
| Skip phone handler | ✅ | `handlePendingPhone(chatId, null, lang)` |
| handlePendingPhone saves encrypted phone | ✅ | `safeEncrypt(phone)` do `client_contacts` |

---

## 6. handleClientConfirm

| Kritérium | Stav | Poznámka |
|---|---|---|
| step=1→2 (první confirm OK) | ✅ | řádky 1819-1839 |
| step=3→4 (druhý confirm, booking confirmed) | ✅ | řádky 1842-1864 |
| Regular client: step=1 → confirmed_at set | ✅ | řádky 1793-1809 |

---

## 7. i18n — 3 jazyky (cs/en/uk)

Všechny nové klíče zkontrolovány ve třech jazycích:

| Klíč | cs | en | uk |
|---|---|---|---|
| `flow.booking_pending` | ✅ | ✅ | ✅ |
| `flow.week_overview` | ✅ | ✅ | ✅ |
| `shift.morning` | ✅ | ✅ | ✅ |
| `shift.afternoon` | ✅ | ✅ | ✅ |
| `flow.ask_phone` | ✅ | ✅ | ✅ |
| `flow.phone_saved` | ✅ | ✅ | ✅ |
| `flow.phone_skipped` | ✅ | ✅ | ✅ |
| `confirm.first_ok` | ✅ | ✅ | ✅ |
| `btn.share_phone` | ✅ | ✅ | ✅ |
| `btn.skip_phone` | ✅ | ✅ | ✅ |

✅ Všechny klíče přítomny ve všech 3 jazycích.

---

## 8. DB migrace

| Sloupec | Migrační metoda | Stav |
|---|---|---|
| `needs_confirmation` | ALTER TABLE v db.ts:654 | ✅ |
| `confirmation_due_at` | ALTER TABLE v db.ts:657 | ✅ |
| `confirmation_sent_at` | ALTER TABLE v db.ts:660 | ✅ |
| `arrival_reminder_sent` | ALTER TABLE v db.ts:666 | ✅ |
| `confirmation_reminder_count` | ALTER TABLE v db.ts:669 | ✅ |
| `confirmation_step` | ALTER TABLE v db.ts:673 | ✅ |
| `awaiting_phone` v booking_drafts CHECK | _migrations guard v db.ts:802 | ✅ |

Všechny migrace jsou idempotentní (try/catch) nebo chráněné `_migrations` tabulkou.

---

## Souhrn

| Oblast | Stav |
|---|---|
| TypeScript (produkce) | ✅ OK |
| Týdenní přehled | ✅ OK (1 minor bug - diakritika) |
| Detail dne | ✅ OK |
| Booking receipt | ✅ OK |
| Dvoustupňové potvrzení | ✅ OK |
| Phone collection | ✅ OK |
| handleClientConfirm | ✅ OK |
| i18n (cs/en/uk) | ✅ OK |
| DB migrace | ✅ OK |

### Bug k opravě (MINOR)

**BUG:** `DAY_NAMES.cs` v `booking-flow.ts:2254` — zkratky bez diakritiky: "Ut", "Ct" místo "Út", "Čt".

Spec výstup: `Út 1.12. (2)` — aktuální výstup: `Ut 1.12. (2)`

Vliv: Pouze kosmetický — funkčnost nijak neovlivněno.
