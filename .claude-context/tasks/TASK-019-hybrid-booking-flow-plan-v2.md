# TASK-019: Hybridní booking flow — analýza a plán v2

## Závěr analýzy

**Hybridní booking flow je UŽ PLNĚ IMPLEMENTOVANÝ a funkční.** Všechny 3 body ze zadání jsou pokryty.

---

## 1. Stav implementace vs zadání

### Bod 1: AI konverzace (Claude API) — prvních ~6 zpráv ✅ HOTOVO

**Soubor:** `lib/telegram-ai/handler.ts:157-333`

- Každá textová zpráva klienta → `handleAIMessage()` → Claude API call
- Model: `claude-sonnet-4-6` (konfigurovatelný přes `AI_OPERATOR_MODEL`)
- Max 5 tool-use roundů na zprávu (konstanta `MAX_TOOL_ROUNDS = 5`)
- Konverzační historie: posledních 20 zpráv (`CONTEXT_SIZE = 20`)
- System prompt (`system-prompt.ts:3-65`) definuje osobnost "Nikoly" — operátorky studia
- Claude má k dispozici 12 tools pro: zjišťování rozvrhu, hledání dívek, posílání fotek, registraci klientů

### Bod 2: Přepnutí na tlačítka — AI zavolá startBookingFlow ✅ HOTOVO

**Soubor:** `lib/telegram-ai/tools.ts:156-172` — tool definice `startBookingFlow`

Popis toolu jasně říká:
```
Spusti strukturovany booking flow s inline tlacitky (BEZ dalsich AI volani).
Pouzij kdyz VIS kterou divku klient chce A na jaky den.
Po zavolani uz NEODPOVIDEJ textem — flow pokracuje automaticky.
```

**Soubor:** `lib/telegram-ai/tool-handlers.ts:596-617` — `handleStartBookingFlow()`
- Zavolá `startBookingFlow()` z `booking-flow.ts`
- Vrátí Claude instrukci `NEODPOVIDEJ textem, flow pokracuje automaticky`

**Soubor:** `lib/telegram-ai/booking-flow.ts:100-171` — `startBookingFlow()`

Flow po zavolání:
1. Validace klienta (musí být registrovaný)
2. Kontrola data (ne v minulosti)
3. Zrušení existujícího aktivního draftu
4. Získání volných slotů přes `getAvailableSlots()`
5. Vytvoření `booking_drafts` záznamu (session_id, step='select_time', 30min expiry)
6. Odeslání zprávy s inline keyboard — časové sloty jako tlačítka (max 3 na řádek)

Kroky booking flow (BEZ Claude API):
- **Krok 1** (`handleTimeSelected`, řádek 177-258): Klient klikne čas → zobrazí délky programu jako tlačítka
- **Krok 2** (`handleDurationSelected`, řádek 264-311): Klient klikne délku → zobrazí shrnutí + Potvrdit/Promokód/Zrušit
- **Krok 3** (`handleConfirm`, řádek 359-594): Klient potvrdí → vytvoří booking v `bookings_v2`, slot lock, audit log, notifikace

Bonusové kroky:
- **Promokód** (`handlePromoPrompt` + `handlePromoCodeInput`): Klient zadá kód → validace → přepočet ceny → znovu shrnutí
- **Zpět** (`handleBack`): Návrat na výběr času
- **Zrušení** (`handleCancel`): Expiruje draft

### Bod 3: Callback handling přímo bez Claude API ✅ HOTOVO

**Soubor:** `lib/telegram-bot.ts:120-143`

```typescript
// Booking flow callbacks (bk_*) — handle directly, no Claude API
if (data.startsWith('bk_')) {
  // Remove inline keyboard from clicked message (prevents re-clicks)
  // → handleBookingCallback()
}
```

**Soubor:** `lib/telegram-ai/booking-flow.ts:888-958` — `handleBookingCallback()`

Routuje 8 callback prefixů:
| Prefix | Handler | Claude API? |
|--------|---------|-------------|
| `bk_time:{sessionId}:{HH:MM}` | `handleTimeSelected()` | ❌ NE |
| `bk_dur:{sessionId}:{minutes}` | `handleDurationSelected()` | ❌ NE |
| `bk_ok:{sessionId}` | `handleConfirm()` | ❌ NE |
| `bk_cancel:{sessionId}` | `handleCancel()` | ❌ NE |
| `bk_back:{sessionId}` | `handleBack()` | ❌ NE |
| `bk_promo:{sessionId}` | `handlePromoPrompt()` | ❌ NE |
| `bk_remind_ok:{bookingId}` | `handleClientConfirm()` | ❌ NE |
| `bk_remind_cancel:{bookingId}` | `handleClientCancel()` | ❌ NE |

**V `lib/telegram-ai/handler.ts:139-151`** (`callbackDataToText`):
```typescript
// Booking flow callbacks — handled directly in telegram-bot.ts, never via AI
if (data.startsWith('bk_')) return null;
```
Booking callbacks vrací `null` → `handleAICallback()` je ignoruje → žádné Claude API volání.

---

## 2. Architektura — kompletní flow diagram

```
Klient píše text
    ↓
telegram-bot.ts:handleUpdate()
    ↓
deep-link check (/start LG_, GIRL_, USER_)  → deep-link activation
    ↓
promo code check (active draft in enter_promo) → handlePromoCodeInput()
    ↓
handleAIMessage() → Claude API (handler.ts)
    ↓
Claude uses tools (tool-handlers.ts):
  - getAvailableGirls, searchGirls, getGirlProfile
  - checkAvailability, getWeekSchedule, getPricing
  - sendGirlPhoto, registerNewClient
  - subscribeToGirl, cancelBooking, getClientBookings
  - startBookingFlow → booking-flow.ts
    ↓
startBookingFlow creates draft + sends time buttons
    ↓ ↓ ↓ ↓ ↓ ↓ ↓ ↓
[ALL FOLLOWING VIA INLINE KEYBOARD — NO CLAUDE API]
    ↓
bk_time → handleTimeSelected() → shows duration buttons
    ↓
bk_dur → handleDurationSelected() → shows confirmation
    ↓
bk_ok → handleConfirm() → creates booking in bookings_v2
bk_promo → handlePromoPrompt() → waits for text input
bk_cancel → handleCancel() → expires draft
bk_back → handleBack() → returns to time selection
```

---

## 3. Co by šlo DÁLE optimalizovat (navrženo v existujícím plánu v1)

### 3.1 FÁZE A: Silnější system prompt — nízké riziko ⏳ VOLITELNÉ

Současný prompt v `system-prompt.ts:36-41` je dobrý, ale mohl by být explicitnější v tom, KDYKOLIV Claude ví dívku + den, aby OKAMŽITĚ volal `startBookingFlow` bez dalšího ptaní.

### 3.2 FÁZE B: Tlačítka pro výběr dívky po getAvailableGirls ⏳ VOLITELNÉ

Po `getAvailableGirls` by se kromě fotek mohly přidat inline keyboard tlačítka s dívkami. Kliknutí → rovnou `startBookingFlow` BEZ dalšího Claude API callu. Detailní implementace je v plánu v1 (sekce 4, FÁZE B).

### 3.3 FÁZE C: Fast-path pro pozdravy ⏳ VOLITELNÉ

"Ahoj", "Hi", "Díky" → odpověď bez Claude API. Detailní implementace v plánu v1 (sekce 4, FÁZE C).

---

## 4. Doporučení

**Hybridní booking flow ze zadání je 100% hotový.** Všechny 3 body jsou implementovány:
1. ✅ AI konverzace s Nikolou (Claude API, max ~6 zpráv)
2. ✅ Přepnutí na tlačítka přes `startBookingFlow` tool
3. ✅ Callback handling `bk_*` přímo bez Claude API

**Žádná další implementace není nutná** pro splnění zadání. Fáze A/B/C jsou volitelné optimalizace pro úsporu Claude API kreditů.

---

## 5. Klíčové soubory

| Soubor | Účel | Řádky |
|--------|------|-------|
| `lib/telegram-bot.ts` | Hlavní router — text + callback | 324 |
| `lib/telegram-ai/handler.ts` | AI zpracování (Claude API loop) | 380 |
| `lib/telegram-ai/tools.ts` | 12 tool definic pro Claude | 173 |
| `lib/telegram-ai/tool-handlers.ts` | Tool implementace (DB queries) | 649 |
| `lib/telegram-ai/booking-flow.ts` | Tlačítkový booking flow (bez AI) | 1281 |
| `lib/telegram-ai/system-prompt.ts` | Nikola persona + pravidla | 65 |
| `lib/telegram-ai/context.ts` | Client context builder | 72 |
| `lib/telegram-ai/types.ts` | TypeScript typy | 20 |
| `lib/telegram-ai/rate-limit.ts` | Rate limiting + spam check | 73 |
| `lib/telegram.ts` | Telegram Bot API wrapper | 186 |
