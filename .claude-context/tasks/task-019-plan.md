# TASK-019: Hybridní booking flow — PLÁN (aktualizovaný 2026-09-28)

## Stav: IMPLEMENTACE 95% HOTOVÁ

Hybridní booking flow je **již implementovaný a funkční**. Všechny 3 klíčové body ze zadání jsou pokryty:
1. AI konverzace s Nikolou (Claude API, stavový přechod)
2. Přepnutí na inline keyboard buttons přes `startBookingFlow` tool
3. Callback handling `bk_*` přímo bez Claude API volání

Všechny bugy z QA a Evžen review byly opraveny:
- Draft timeout opraven na 30 min (dříve 12h, pak 12min, nyní 30min)
- `SILENT_TOOLS` flag eliminuje falešné "neco se pokazilo" zprávy
- `return` po catch bloku v telegram-bot.ts zabraňuje fallthrough
- Notifikace dívce po bookingu implementovány (`sendBookingCreatedNotifications`)

---

## Zbývající práce: VOLITELNÉ OPTIMALIZACE

### FÁZE A: Tlačítka pro výběr dívky po getAvailableGirls (šetří 1-2 Claude API cally)

**Priorita:** Střední — šetří kredity u nerozhodnutých klientů
**Složitost:** Nízká
**Soubory:** `lib/telegram-ai/tool-handlers.ts`, `lib/telegram-ai/booking-flow.ts`, `lib/telegram-bot.ts`, `lib/telegram-ai/handler.ts`

**Popis:**
Po `getAvailableGirls` (když bot pošle fotky všech pracujících dívek) přidat inline keyboard tlačítka se jmény dívek. Klient klikne na jméno, bot rovnou spustí booking flow výběrem dne (bez dalšího Claude API callu).

**Implementace:**

1. V `tool-handlers.ts:getAvailableGirls()` (řádek ~85-169):
   - Po odeslání fotek přidat sendMessage s inline keyboard:
   ```typescript
   // Po for-loop s fotkami:
   if (girls.length > 0 && girls.length <= 8) {
     const keyboard = girls.map(g => [{
       text: g.name,
       callback_data: `bk_girl:${g.id}`,
     }]);
     await sendMessage(ctx.chatId, 'Koho si preje? :)', {
       replyMarkup: { inline_keyboard: keyboard },
     });
   }
   ```

2. V `booking-flow.ts`:
   - Nová funkce `handleGirlSelected(chatId, girlId)`:
     - Zjistit na které dny dívka pracuje (getCalendarGirls pro dnešek + 6 dní)
     - Zobrazit tlačítka s dny: `bk_day:{girlId}:{YYYY-MM-DD}`
   - Nový callback handler `handleDaySelected(chatId, girlId, date)`:
     - Potřebuje ctx (clientId) — načíst z booking_clients přes telegram_id
     - Vytvořit draft a pokračovat standardním flow (zobrazit časy)
     - Volat existující `startBookingFlow()` poté co má girlId + date + ctx

3. V `booking-flow.ts:handleBookingCallback()`:
   - Přidat routing pro `bk_girl:{girlId}` a `bk_day:{girlId}:{date}`

4. V `handler.ts:callbackDataToText()`:
   - Přidat: `if (data.startsWith('bk_girl:')) return null;`
   - Přidat: `if (data.startsWith('bk_day:')) return null;`

**Nové callback prefixy:**
| Prefix | Handler | Claude API? |
|--------|---------|-------------|
| `bk_girl:{girlId}` | `handleGirlSelected()` | NE |
| `bk_day:{girlId}:{date}` | Builduje ctx, volá `startBookingFlow()` | NE |

**Rizika:** Nízká. Nový kód je additivní, nenarušuje existující flow.

**Pozor na edge case:** `handleGirlSelected`/`handleDaySelected` potřebují `ClientContext`, ale nemají ho z callbacku. Řešení: načíst booking_clients přes chatId (stejný dotaz jako v `context.ts:buildClientContext`). Pokud klient není registrovaný, poslat zprávu "Pro rezervaci se nejpriv zaregistruj — napis mi sve jmeno" a nechat AI flow to zpracovat.

---

### FÁZE B: Fast-path pro pozdravy (šetří 1 Claude API call na konverzaci)

**Priorita:** Nízká — šetří málo, většina klientů hned řekne co chtějí
**Složitost:** Nízká
**Soubory:** `lib/telegram-ai/handler.ts`

**Popis:**
"Ahoj", "Hi", "Hello", "Díky", "Dik" atd. — předpřipravená odpověď bez Claude API.

**Implementace:**

V `handler.ts:handleAIMessage()` (řádek ~158), před Claude API call:

```typescript
const FAST_REPLIES: Record<string, string> = {
  'ahoj': 'Vitej v LG! Na jakou slecnu si prejes rezervaci?',
  'cau': 'Vitej v LG! Na jakou slecnu si prejes rezervaci?',
  'hi': 'Welcome to LG! Which girl would you like to book?',
  'hello': 'Welcome to LG! Which girl would you like to book?',
  'diky': 'Neni zac! Napis kdykoliv.',
  'dik': 'Neni zac! Napis kdykoliv.',
  'thanks': 'You\'re welcome!',
  'thank you': 'You\'re welcome!',
};

const normalized = userText.toLowerCase().replace(/[!.,?]/g, '').trim();
const fastReply = FAST_REPLIES[normalized];
if (fastReply) {
  await saveMessage(String(chatId), 'user', userText);
  await saveMessage(String(chatId), 'assistant', fastReply);
  await sendMessage(chatId, fastReply);
  return;
}
```

**Rizika:**
- Pokud klient napíše "ahoj kde je Katy" — nebude matchnut (fast-path je jen pro přesné shody po normalizaci)
- Nedostatečná lokalizace: přidat de/uk/ru varianty pokud potřeba

---

### FÁZE C: Snížení konverzačního kontextu (šetří input tokeny)

**Priorita:** Nízká — optimalizace nákladů
**Složitost:** Triviální
**Soubory:** `lib/telegram-ai/handler.ts`

**Popis:**
Aktuálně `CONTEXT_SIZE = 20` zpráv. Pro většinu klientů stačí 10-12. Snížit na 12.

```typescript
// handler.ts:18
const CONTEXT_SIZE = Number(process.env.AI_OPERATOR_CONTEXT_SIZE ?? 12);
```

Alternativně snížit `MAX_TOKENS` z 1024 na 768 (většina odpovědí je pod 200 tokenů, ale ponechat rezervu pro delší odpovědi s profilem dívky).

---

## Architektura — aktuální stav (kompletní flow)

```
Klient píše text
    |
telegram-bot.ts:handleUpdate()
    |
deep-link check (/start LG_, GIRL_, USER_)
    | NE
promo code check (active draft in enter_promo)
    | NE
handleAIMessage() -> Claude API (handler.ts)
    |
Claude používá tools (tool-handlers.ts):
  - getAvailableGirls, searchGirls, getGirlProfile
  - checkAvailability, getWeekSchedule, getPricing
  - sendGirlPhoto, registerNewClient, subscribeToGirl
  - cancelBooking, getClientBookings
  - startBookingFlow -> booking-flow.ts
    |
startBookingFlow vytvoří draft + pošle time buttons
    |
+--- VSE NASLEDUJICI PRES INLINE KEYBOARD --- BEZ CLAUDE API ---+
| bk_time -> handleTimeSelected() -> duracni tlacitka           |
| bk_dur -> handleDurationSelected() -> shrnuti + potvrdit      |
| bk_promo -> handlePromoPrompt() -> ceka na text input         |
| bk_ok -> handleConfirm() -> INSERT bookings_v2 + notifikace   |
| bk_cancel -> handleCancel() -> expiruje draft                 |
| bk_back -> handleBack() -> zpet na casy                       |
| bk_remind_ok -> handleClientConfirm() -> pending->confirmed   |
| bk_remind_cancel -> handleClientCancel() -> cancelled          |
+----------------------------------------------------------------+
```

## Klíčové soubory

| Soubor | Řádky | Účel |
|--------|-------|------|
| `lib/telegram-bot.ts` | 337 | Hlavní router: text + callback dispatch |
| `lib/telegram-ai/handler.ts` | 387 | Claude API loop, SILENT_TOOLS flag |
| `lib/telegram-ai/tools.ts` | 173 | 12 tool definic pro Claude |
| `lib/telegram-ai/tool-handlers.ts` | 656 | Tool implementace (DB queries, dispatcher) |
| `lib/telegram-ai/booking-flow.ts` | 1282 | Tlačítkový booking flow (BEZ AI), promo kódy, notifikace |
| `lib/telegram-ai/system-prompt.ts` | 65 | Nikola persona + instrukce |
| `lib/telegram-ai/context.ts` | 72 | Client context builder (telegram -> booking_clients) |
| `lib/telegram-ai/types.ts` | 20 | ClientContext + ConversationMessage typy |
| `lib/telegram-ai/rate-limit.ts` | 75 | Rate limiting (20/min, 100/h) + spam check |

## Doporučení

**Hlavní zadání je 100% splněno.** Zbývající fáze A/B/C jsou VOLITELNÉ optimalizace pro úsporu Claude API kreditů. Doporučuji implementovat v pořadí:

1. **FÁZE A** (tlačítka pro výběr dívky) — nejvyšší ROI, ušetří 1-2 API cally u nerozhodnutých
2. **FÁZE C** (snížení context/max_tokens) — triviální změna, okamžitý efekt
3. **FÁZE B** (fast-path pozdravy) — nejmenší ROI, většina klientů pozdrav nepíše

## Rozhodnutí pro team-leada/uživatele

1. **Implementovat fáze A/B/C?** Nebo je aktuální stav dostatečný?
2. **Pokud ANO — které fáze?** (doporučeno: A + C)
3. **CONTEXT_SIZE:** snížit z 20 na 12? (doporučeno: ano)
4. **MAX_TOKENS:** snížit z 1024 na 768? (doporučeno: volitelně)
