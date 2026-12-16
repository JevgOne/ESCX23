# Telegram Bot — Kompletní flow mapa (aktuální stav po změnách 2026-11-29)

## Vstupní bod

**Webhook:** `app/api/telegram/route.ts` (POST)
- Ověří `x-telegram-bot-api-secret-token` hlavičku vs `TELEGRAM_WEBHOOK_SECRET`
- Parsuje JSON → volá `handleUpdate()` z `lib/telegram-bot.ts`
- Vždy vrátí `{ ok: true }` (i při chybě — Telegram by jinak retryoval)

---

## 1. Klient NAPÍŠE TEXT do bota

**Soubor:** `lib/telegram-bot.ts` → `handleUpdate()` řádky 44-126

### 1.1 Resolve jazyka (řádky 53-58)
```
DB preference (getClientLang) → pokud NULL → detectLanguage(TG lang_code, text)
Nový klient bez DB záznamu → persist detected language do DB
```
Podporované jazyky: `cs`, `en`, `uk`. Vše ostatní → `en`.

### 1.2 Deep-link aktivace (řádky 61-91)
Text matchuje se v tomto pořadí:

| Pattern | Handler | Co dělá |
|---------|---------|---------|
| `/start LG_{token}` | `handleDeepLinkActivation()` | Propojí existujícího klienta (z webu) s Telegram chatem |
| `/start GIRL_{token}` | `handleGirlDeepLinkActivation()` | Propojí dívku s jejím Telegram chatem (pro notifikace) |
| `/start USER_{token}` | `handleUserDeepLinkActivation()` | Propojí operátora/admina s Telegram chatem |

Pokud matchne → handler se zavolá → `return` (žádný další processing).

### 1.3 Promo kód (řádky 94-101)
```
handlePromoCodeInput(chatId, text, lang)
```
Zkontroluje, zda existuje aktivní booking draft ve stavu `enter_promo` pro tento chat.
- Pokud ano → validuje kód, aplikuje slevu, vrátí confirmation → `return`
- Pokud ne → vrátí `false`, pokračuje dál

### 1.4 Registrace nového klienta (řádky 104-111)
```
handlePendingRegistration(chatId, text, lang)
```
Zkontroluje, zda existuje aktivní booking draft ve stavu `awaiting_name` pro tento chat.
- Pokud ano → zaregistruje klienta (INSERT booking_clients + telegram_users + client_contacts), pak automaticky spustí `startBookingFlow()` → `return`
- Pokud ne → vrátí `false`, pokračuje dál

### 1.5 Hlavní menu — přehled týdne (řádky 114-118)
```
showAvailableGirlsMenu(chatId, lang)
```
**Toto je DEFAULT pro JAKÝKOLIV text** (včetně "ahoj", "/start" bez tokenu, random zprávy).

**Co udělá:**
1. Zjistí dnešní datum, spočítá kolik dní zbývá do neděle
2. Pro KAŽDÝ den (dnes → neděle):
   - `getCalendarGirls(dateStr)` → získá kdo pracuje (z `girl_schedules` + `schedule_exceptions`)
   - Pro každou pracující dívku: `getAvailableSlots(girlId, dateStr)` → filtruje plně obsazené
3. Sestaví textovou zprávu:
   ```
   ✨ Tento týden
   
   📅 St 29.11. — Emily, Caty, Aneta
   📅 Čt 30.11. — Emily, Luna
   📅 Pá 01.12. — Nika, Nina
   ```
4. Inline keyboard: 1 tlačítko per den + "Moje rezervace"
   ```
   [📅 St 29.11. (3)]
   [📅 Čt 30.11. (2)]
   [📅 Pá 01.12. (2)]
   [📋 Moje rezervace]
   ```

Pokud nikdo nepracuje → zpráva "Tento týden nikdo nemá volno" (bez tlačítek).

---

## 2. Klient KLIKNE NA TLAČÍTKO (callback query)

**Soubor:** `lib/telegram-bot.ts` → `handleUpdate()` řádky 129-188

### 2.0 Vždy se stane:
1. `answerCallbackQuery(cq.id)` — odstraní loading spinner v TG
2. Resolve jazyk z DB (`getClientLang`)
3. Pokud callback data začíná `bk_`:
   - Odstraní inline keyboard z kliknuté zprávy (`editMessageReplyMarkup` → prázdná keyboard)
   - Routuje do `handleBookingCallback()`

### 2.1 Callback router
**Soubor:** `lib/telegram-ai/booking-flow.ts` → `handleBookingCallback()` řádky 1436-1660

Callback prefixy v pořadí jak se matchují:

| Callback | Handler | Popis |
|----------|---------|-------|
| `bk_day:{YYYY-MM-DD}` | `handleDayDetailCallback()` | Klik na den z týdenního přehledu |
| `bk_girl_date:{girlId}:{date}` | `handleDateSelectedCallback()` | Klik na dívku z denního detailu (přeskočí date selection) |
| `bk_week_menu` | `showAvailableGirlsMenu()` | Zpět na týdenní přehled |
| `bk_girl:{girlId}` | `handleGirlSelectedCallback()` | Klik na dívku (legacy/alternativní cesta) |
| `bk_date:{girlId}:{date}` | `handleDateSelectedCallback()` | Klik na den u konkrétní dívky |
| `bk_interest:{girlId}:{date}` | `handleInterestRegistration()` | "Upozornit mě" (waitlist) |
| `bk_my_bookings` | `handleMyBookings()` | Zobrazit aktivní rezervace |
| `bk_cancel_pre` | — | Zrušit před draftem (jen zpráva) |
| `bk_time:{sessionId}:{HH}:{MM}` | `handleTimeSelected()` | Legacy: výběr času |
| `bk_slot_yes:{sessionId}:{HH}:{MM}` | inline | Přijmout nabídnutý čas → confirmation |
| `bk_slot_no:{sessionId}:{HH}:{MM}` | inline | Odmítnout čas → nabídnout další |
| `bk_dur:{sessionId}:{minutes}` | inline | Vybrat délku programu → nabídnout časy |
| `bk_promo:{sessionId}` | `handlePromoPrompt()` | Zadat promo kód |
| `bk_ok:{sessionId}` | `handleConfirm()` | Potvrdit rezervaci |
| `bk_cancel:{sessionId}` | `handleCancel()` | Zrušit booking flow |
| `bk_back:{sessionId}` | `handleBack()` | Zpět o krok |
| `bk_remind_ok:{bookingId}` | `handleClientConfirm()` | Klient potvrzuje příchod |
| `bk_remind_cancel:{bookingId}` | `handleClientCancel()` | Klient ruší rezervaci |

Non-`bk_` callbacky → `handleAICallback()` → přeloží data na text → `handleAIMessage()` (Claude API). V praxi se téměř nepoužívá, protože všechny aktuální tlačítka mají `bk_` prefix.

---

## 3. Kompletní booking flow krok za krokem

### Cesta A: Přes týdenní menu (hlavní flow)

```
Text → showAvailableGirlsMenu()
  ↓
[📅 St 29.11. (3)]  ← bk_day:2026-11-29
  ↓
handleDayDetailCallback()
  Zobrazí:
    📅 St 29.11.
    🌅 Dopoledne:
      💋 Emily (10:00–21:00)
      💋 Caty (10:00–20:00)
    🌇 Odpoledne:
      💋 Aneta (14:00–21:00)
    [💋 Emily] [💋 Caty]
    [💋 Aneta]
    [⬅ Zpět]
  ↓
[💋 Emily]  ← bk_girl_date:28:2026-11-29
  ↓
handleDateSelectedCallback(chatId, 28, "2026-11-29")
```

### Cesta B: Legacy flow (bk_girl bez date)
```
bk_girl:28
  ↓
handleGirlSelectedCallback()
  Zjistí dostupné dny dívky (dnes → neděle)
  Pokud 1 den → rovnou do handleDateSelectedCallback()
  Pokud více dnů → zobrazí tlačítka dnů:
    [St 29.11. (10:00–21:00)]
    [Čt 30.11. (10:00–21:00)]
    [❌ Zrušit]
  ↓
bk_date:28:2026-11-29
  ↓
handleDateSelectedCallback()
```

### Od handleDateSelectedCallback() dál (obě cesty se spojují):

```
handleDateSelectedCallback(chatId, girlId, date)
  ↓
  Je klient registrovaný? (buildClientContext)
  ├── NE → vytvoří booking_draft se step='awaiting_name'
  │        → pošle "Jsi tu poprvé! Napiš své jméno:"
  │        → klient napíše jméno → handlePendingRegistration()
  │        → INSERT booking_clients + telegram_users + client_contacts
  │        → pokračuje startBookingFlow()
  │
  └── ANO → startBookingFlow(chatId, ctx, girlId, date, lang)
```

### startBookingFlow():
```
1. Zruší jakýkoliv aktivní draft pro tento chat
2. Zkontroluje, že dívka existuje a je aktivní
3. Zkontroluje, že existují volné sloty
   └── NE → "Žádné volné časy" + tlačítko [🔔 Upozornit mě] (waitlist)
4. Vytvoří booking_draft (session_id, step='select_duration', expires 30 min)
5. Zavolá showDurationSelection()
```

### showDurationSelection():
```
Je klient NOVÝ (trust_level='new', visits=0)?
├── ANO → auto-select 60 min (nebo první povolená délka)
│        → přeskočí duration selection
│        → rovnou offerSlot() s první volným časem
│
└── NE → zjistí dostupné délky (30/45/60/90/120, filtrované per-girl config)
         → filtruje délky, kde existují volné sloty
         → pokud 1 délka → auto-select, rovnou offerSlot()
         → pokud více → zobrazí:
           [Klasika (60 min) — 4500 CZK]
           [Premium (90 min) — 6500 CZK]
           [❌ Zrušit]
```

### Po výběru délky (bk_dur):
```
Uloží duration_minutes do draftu
Zjistí volné sloty pro vybranou délku
  ↓
offerSlot() — nabízí časy JEDEN PO DRUHÉM:
  ⏰ Emily — St 29.11. ve 10:15. Chceš?
  [✅ Ano] [❌ Ne, další]
  [⬅ Zpět] [❌ Zrušit]
```

### Klient přijme čas (bk_slot_yes):
```
Spočítá end_time (start + duration)
Zjistí cenu (denní/noční sazba, >= 22:00 nebo < 6:00 = noční)
Uloží start_time, end_time do draftu
Zjistí lokaci (z girl_schedules → locations)
  ↓
showConfirmation():
  Emily, St 29.11., 10:15–11:15 (60 min), Vinohrady — 4500 CZK. Potvrdíš?
  [✅ Potvrdit] [🏷️ Promokód]
  [❌ Zrušit]
```

### Klient odmítne čas (bk_slot_no):
```
Znovu načte volné sloty
Najde další slot PO odmítnutém čase
offerSlot() s dalším časem
  Pokud žádný další → "Žádné další volné časy" + [🔔 Upozornit mě]
```

### Promo kód (bk_promo):
```
1. Draft se přepne na step='enter_promo'
2. Bot pošle "Napiš promokód:"
3. Klient napíše text → handlePromoCodeInput() (zachyceno v telegram-bot.ts jako text message)
4. Validace: existuje? platný? nepřekročen max uses? min duration?
   ├── OK → uloží discount_code_id do draftu → re-show confirmation se slevou
   └── FAIL → chybová zpráva → re-show confirmation bez slevy
```

### Potvrzení (bk_ok):
```
handleConfirm():
1. Zkontroluje draft (step='confirm', všechna pole vyplněná)
2. Dedup: ignoruje pokud step != 'confirm' (double-click)
3. Zkontroluje kolize (jiný booking ve stejném čase)
   └── Kolize → "Čas je obsazený" → draft expiruje
4. Vytvoří slot_lock (expires +5 min)
5. Určí status:
   ├── Registrovaný klient (visits > 0) → 'confirmed'
   └── Nový klient → 'pending' (pokud booking < 1h → 'confirmed')
6. Spočítá slevu (pokud promo kód)
7. INSERT bookings_v2 (všechna pole)
8. Increment discount code usage (pokud promo)
9. Update slot_lock → locked_by = 'booking:{id}'
10. Mark draft as converted
11. Audit log
12. Pošle potvrzení klientovi:
    ├── Pending: "Rezervace LG-20261129-A1B2 přijata! Protože jsi poprvé, potvrď příchod."
    │   [✅ Potvrzuji příchod] [❌ Ruším]
    └── Confirmed: "Rezervace LG-20261129-A1B2 potvrzena! Těšíme se!"
        [❌ Ruším]
13. Notifikace operátorům (všichni s telegram_chat_id)
14. Notifikace dívce (pokud má TG link a pracuje ten den)
15. In-app notifikace pro admin dashboard
16. Schedule antispam reminder (booking_reminders, send_at = now + 30 min)
```

---

## 4. Zpět navigace (bk_back)

```
handleBack():
  Aktuální step?
  ├── 'confirm' → zpět na 'select_time' (resetuje start/end time, nabídne sloty znovu)
  └── 'select_time' → zpět na 'select_duration' (resetuje time + duration, showDurationSelection)
```

---

## 5. Zrušení (bk_cancel)

```
handleCancel():
  Expiruje draft (expires_at = now)
  Pošle "Rezervace zrušena. Napište kdykoliv..."
```

---

## 6. Klient ruší EXISTUJÍCÍ rezervaci (bk_remind_cancel)

```
handleClientCancel():
1. Najde booking podle ID + ověří že patří tomuto chatId
2. Zkontroluje status (jen 'pending' nebo 'confirmed' lze zrušit)
3. UPDATE bookings_v2 SET status = 'cancelled_client'
4. Smaže slot_lock
5. Pošle "Rezervace zrušena."
6. Audit log
7. Notifikace waitlistu:
   - Najde zájemce v booking_interest pro stejnou dívku/den
   - Pošle jim "🔥 Uvolnil se termín!"
   - Smaže booking_interest záznamy
```

---

## 7. Klient potvrzuje příchod (bk_remind_ok)

```
handleClientConfirm():
1. Najde booking podle ID + ověří chatId
2. Zkontroluje status == 'pending'
3. UPDATE bookings_v2 SET status = 'confirmed', confirmed_at = now
4. Pošle "✅ Emily, St 29.11., 10:15–11:15 — potvrzeno! Těšíme se!"
5. Audit log
```

---

## 8. Moje rezervace (bk_my_bookings)

```
handleMyBookings():
1. Najde booking_clients přes telegram_id
2. SELECT z bookings_v2 WHERE status IN ('pending','confirmed') AND date >= today
3. Pro každý booking pošle zprávu:
   ✅ Emily
   📅 St 29.11.
   ⏰ 10:15–11:15
   Stav: Potvrzena
   [❌ Ruším]
4. Pokud žádné → "Nemáš žádné aktivní rezervace."
```

---

## 9. Waitlist / "Upozornit mě" (bk_interest)

```
handleInterestRegistration():
1. Dedup: zkontroluje, zda chatId+girlId+date už existuje v booking_interest
2. INSERT booking_interest
3. Pošle "🔔 Upozorníme tě, až se uvolní termín u Emily na St 29.11."
```

**Kdy se notifikace posílá:**
- Když klient zruší booking → `handleClientCancel()` checkne booking_interest
- Když cron zruší nepotvrzený booking → cron endpoint checkne booking_interest

---

## 10. Cron job — remindery a expirace

**Endpoint:** `app/api/cron/booking-confirmations/route.ts` (GET, každých 15 min)
**Auth:** `Bearer {CRON_SECRET}`

### Step 0: Expire minulé bookings
```
UPDATE bookings_v2 SET status='expired' WHERE date < today AND status IN ('pending','confirmed')
Smaže slot_locks pro expirované bookings
```

### Step 1: Confirmation remindery (2h před)
```
Najde bookings kde:
  - needs_confirmation = 1
  - confirmation_sent_at IS NULL
  - confirmation_due_at <= now (UTC)
  - status = 'confirmed'
  - klient má telegram_id
Pošle:
  🔔 Potvrzení rezervace
  👩 Emily
  📅 St 29.11.
  ⏰ 10:15 — 11:15
  💰 4500 CZK
  Potvrď svou rezervaci...
  [✅ Potvrzuji příchod] [❌ Ruším]
Nastaví confirmation_sent_at = now
```

### Step 2: Expire pending bookings (1h před startem)
```
Najde bookings kde:
  - status = 'pending'
  - date = dnes
  - start_time <= now + 1h
UPDATE status = 'expired'
Smaže slot_lock
Pošle klientovi: "❌ Emily, St 29.11. v 10:15 — rezervace zrušena. Nepotvrdil/a jsi včas."
```

### Step 3: Cancel unconfirmed bookings (needs_confirmation, 1h před)
```
Najde bookings kde:
  - needs_confirmation = 1
  - confirmation_sent_at IS NOT NULL (reminder odeslán)
  - confirmed_at IS NULL (klient nepotvrdil)
  - status = 'confirmed'
  - date = dnes, start_time <= now + 1h
UPDATE status = 'expired'
Smaže slot_lock
Pošle klientovi notification
Notifikuje waitlist (booking_interest)
```

### Step 5: Antispam remindery (30 min po vytvoření)
```
Najde booking_reminders kde:
  - sent = 0
  - send_at <= now
Pokud booking je stále 'confirmed'/'pending':
  Pošle: "💬 Stále platí tvoje rezervace LG-...? Emily, St 29.11. v 10:15"
  [✅ Ano, přijdu] [❌ Ruším]
Nastaví sent = 1
```

---

## 11. Diagram: Kompletní callback strom

```
TEXT MESSAGE
  ├── /start LG_{token}  → deep link (klient)
  ├── /start GIRL_{token} → deep link (dívka)
  ├── /start USER_{token} → deep link (operátor)
  ├── [draft in enter_promo] → handlePromoCodeInput()
  ├── [draft in awaiting_name] → handlePendingRegistration() → startBookingFlow()
  └── DEFAULT → showAvailableGirlsMenu() → týdenní přehled

CALLBACK QUERY (bk_*)
  ├── bk_day:{date}            → handleDayDetailCallback() [detail dne se směnami]
  ├── bk_girl_date:{id}:{date} → handleDateSelectedCallback() [rovnou booking flow]
  ├── bk_week_menu             → showAvailableGirlsMenu() [zpět na přehled]
  ├── bk_girl:{id}             → handleGirlSelectedCallback() [výběr data]
  ├── bk_date:{id}:{date}      → handleDateSelectedCallback()
  ├── bk_interest:{id}:{date}  → handleInterestRegistration() [waitlist]
  ├── bk_my_bookings           → handleMyBookings()
  ├── bk_cancel_pre            → "Zrušeno."
  ├── bk_time:{session}:{time} → handleTimeSelected() [legacy]
  ├── bk_slot_yes:{s}:{time}   → draft → confirm → showConfirmation()
  ├── bk_slot_no:{s}:{time}    → offerSlot() [další čas]
  ├── bk_dur:{s}:{min}         → offerSlot() [první čas pro délku]
  ├── bk_promo:{session}       → "Napiš promokód:" (step=enter_promo)
  ├── bk_ok:{session}          → handleConfirm() [vytvoří booking]
  ├── bk_cancel:{session}      → handleCancel() [zruší draft]
  ├── bk_back:{session}        → handleBack() [předchozí krok]
  ├── bk_remind_ok:{bookingId} → handleClientConfirm() [potvrdí příchod]
  └── bk_remind_cancel:{id}    → handleClientCancel() [zruší booking]

NON-bk_ CALLBACK → handleAICallback() → Claude API (v praxi nepoužíváno)
```

---

## 12. DB tabulky zapojené ve flow

| Tabulka | Účel |
|---------|------|
| `booking_clients` | Klientská karta (nickname, telegram_id, trust_level, visits) |
| `telegram_users` | Propojení TG user → client |
| `client_contacts` | Kontaktní kanály klienta |
| `booking_drafts` | Aktivní booking session (step, session_id, expires_at) |
| `bookings_v2` | Reálné rezervace |
| `slot_locks` | Zámky slotů (proti double-booking) |
| `booking_interest` | Waitlist (notify when slot freed) |
| `booking_reminders` | Antispam remindery (30 min po bookingu) |
| `girls` | Dívky (profil, booking config) |
| `girl_schedules` | Týdenní rozvrh (day_of_week, start/end, location) |
| `schedule_exceptions` | Override pro konkrétní datum (unavailable/custom_hours) |
| `pricing_plans` | Ceník (duration, price, night_price) |
| `discount_codes` | Promo kódy |
| `telegram_links` | Propojení dívka ↔ TG chat (pro notifikace) |
| `telegram_rate_limits` | Rate limiting (20/min, 100/h) |
| `telegram_messages` | Historie konverzace (pro AI handler — aktuálně nepoužíváno) |

---

## 13. Co je aktuálně NEPOUŽÍVÁNO

1. **`handleAIMessage`** — importováno v telegram-bot.ts ale nikdy voláno pro text messages. AI conversational handler je kompletně obejit ve prospěch button-driven flow.
2. **`handleAICallback`** — voláno pro non-`bk_` callbacky, ale žádné aktuální tlačítko nemá non-bk_ prefix.
3. **Celý `lib/telegram-ai/handler.ts`** — Claude API client, conversation history, tool loop — vše mrtvý kód pro textové zprávy.
4. **`lib/telegram-ai/tools.ts`**, **`lib/telegram-ai/tool-handlers.ts`**, **`lib/telegram-ai/system-prompt.ts`** — AI tools, jejich handlery a system prompt — vše neaktivní (nikdy se nezavolá protože handleAIMessage se nevolá).
5. **`lib/telegram-ai/girls-composite.ts`** — generování composite obrázku, dříve používáno v showAvailableGirlsMenu, nyní nahrazeno textovým přehledem. Import by měl být odstraněn.
