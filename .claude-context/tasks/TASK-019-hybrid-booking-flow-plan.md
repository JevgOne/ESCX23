# TASK-019: Hybridní booking flow — plán

## Cíl
Šetřit Claude API kredity. AI (Claude) obsluhuje prvních ~6 zpráv konverzace (doporučení dívek, odpovědi na dotazy). Jakmile AI identifikuje kterou dívku klient chce + na jaký den → zavolá tool `startBookingFlow` → přepne se na TLAČÍTKA (inline keyboard) BEZ dalších Claude API volání.

---

## 1. Analýza současného stavu

### 1.1 Kdy se volá Claude API

**Každá textová zpráva od klienta** → `handleAIMessage()` v `lib/telegram-ai/handler.ts:140-288`:
- Zpráva projde rate limitem, spam checkem
- Načte se konverzační historie (posledních 20 zpráv)
- Zavolá se `client.messages.create()` (řádek 193-199) s modelem `claude-sonnet-4-6`
- Tool-use loop max 5 kol — každé kolo = 1 Claude API call
- **Každá zpráva = 1-6 Claude API volání** (1 base + max 5 tool rounds)

**Callback query (ne-bk_ prefix)** → `handleAICallback()` v `handler.ts:294-303`:
- Přeloží callback_data na text přes `callbackDataToText()`
- Zavolá `handleAIMessage()` → opět Claude API

### 1.2 Kdy se používají tlačítka BEZ Claude API

**Booking flow callbacks (prefix `bk_`)** → `handleBookingCallback()` v `booking-flow.ts:794-864`:
- `bk_time:{sessionId}:{HH:MM}` — výběr času
- `bk_dur:{sessionId}:{minutes}` — výběr délky
- `bk_ok:{sessionId}` — potvrzení
- `bk_cancel:{sessionId}` — zrušení
- `bk_back:{sessionId}` — krok zpět
- `bk_promo:{sessionId}` — zadání promo kódu
- `bk_remind_ok:{bookingId}` — klient potvrzuje příchod
- `bk_remind_cancel:{bookingId}` — klient ruší

Routing v `lib/telegram-bot.ts:121`: `if (data.startsWith('bk_'))` → přímo `handleBookingCallback()`, žádný Claude.

### 1.3 Tools které má Claude k dispozici

Definovány v `lib/telegram-ai/tools.ts:3-173`, celkem 12 tools:

| Tool | Účel | Claude API? |
|------|------|-------------|
| `getAvailableGirls` | Seznam dívek pracujících daný den + auto-posílá fotky | Ano (tool call) |
| `getGirlProfile` | Kompletní profil dívky | Ano |
| `searchGirls` | Hledání podle preferencí | Ano |
| `checkAvailability` | Volné sloty dívky | Ano |
| `getWeekSchedule` | Týdenní rozvrh | Ano |
| `getPricing` | Ceník | Ano |
| `getClientBookings` | Aktivní rezervace klienta | Ano |
| `cancelBooking` | Zrušení rezervace | Ano |
| `subscribeToGirl` | Přihlášení k notifikaci | Ano |
| `registerNewClient` | Registrace nového klienta | Ano |
| `sendGirlPhoto` | Poslat fotku dívky | Ano |
| **`startBookingFlow`** | **Spustí tlačítkový flow** | **Ano (ale poslední)** |

### 1.4 Booking drafts systém

`booking_drafts` tabulka uchovává stav probíhajícího booking flow:
- `session_id` — unikátní ID session (prefix `bk_`)
- `client_id`, `girl_id`, `date`, `start_time`, `end_time`, `duration_minutes`
- `step` — `select_time` → `select_duration` → `confirm` → `enter_promo`
- `expires_at` — 30 min TTL
- `is_converted` — zda se přeměnil na reálnou rezervaci
- `discount_code_id` — aplikovaný promo kód

### 1.5 Flow routing v telegram-bot.ts

`lib/telegram-bot.ts:35-154`:

1. **Text message** (`update.message?.text`):
   - Deep-link checks (`/start LG_`, `/start GIRL_`, `/start USER_`)
   - Promo code check (`handlePromoCodeInput`) — pokud klient zadává promo kód
   - **Jinak → `handleAIMessage()`** → Claude API
   
2. **Callback query** (`update.callback_query`):
   - `answerCallbackQuery()` vždy
   - `bk_` prefix → `handleBookingCallback()` (BEZ Claude)
   - Jiný prefix → `handleAICallback()` → Claude API

---

## 2. Co je UŽ hotové a funguje

Hybridní flow **je v podstatě už implementovaný!** Současný stav:

1. **AI fáze**: Klient píše přirozeně, Claude odpovídá, používá tools (getAvailableGirls, getGirlProfile, etc.)
2. **Přepnutí**: Claude zavolá `startBookingFlow` tool když ví dívku + den
3. **Tlačítková fáze**: `booking-flow.ts` řídí celý flow bez Claude:
   - Čas (bk_time) → Délka programu (bk_dur) → Potvrzení (bk_ok) / Promo (bk_promo)
4. **Callback routing**: `telegram-bot.ts` správně routuje `bk_*` mimo AI

### System prompt (`system-prompt.ts:38-41`) jasně říká:
```
4. Jakmile vis divku + den → startBookingFlow (tlacitka s casy, bot doresi sam)
5. Po startBookingFlow NEODPOVIDEJ textem — flow pokracuje automaticky
```

---

## 3. Identifikované problémy a optimalizace

### 3.1 PROBLÉM: AI někdy nevolá startBookingFlow dost brzo

Claude občas pokračuje v konverzaci i když už ví dívku + den, místo aby okamžitě zavolal `startBookingFlow`. Řešení: **posílit system prompt**.

### 3.2 PROBLÉM: Zbytečné Claude API cally při jednoduchých dotazech

Klient napíše "Ahoj" → Claude API call jen pro odpověď "Vítej v LG 😊". Řešení: **fast-path pro jednoduché zprávy** bez Claude API.

### 3.3 PROBLÉM: Callback non-bk_ jde přes Claude

Pokud bychom přidali víc tlačítek mimo booking flow (např. výběr dívky), stále by šly přes `handleAICallback()` → Claude API.

### 3.4 PROBLÉM: Chybí výběr DATA jako tlačítkový krok

Aktuální flow: AI musí znát **dívku + datum** aby zavolal `startBookingFlow`. Ale datum se často ptá AI konverzačně → zbytečné Claude API cally.

---

## 4. Plán implementace

### FÁZE A: Posílení system promptu (nízké riziko, okamžitý efekt)

**Soubor:** `lib/telegram-ai/system-prompt.ts`

**Změny v řádcích 36-41:**

Přidat explicitnější instrukce:
```
## Hlavni flow — STEDRY s startBookingFlow
1. Klient JMENUJE divku → OKAMZITE getGirlProfile + checkAvailability pro DNES
2. Pokud divka dnes pracuje → startBookingFlow(girlId, dnesniDatum) BEZ PTANI
3. Pokud divka dnes NEPRACUJE → getWeekSchedule, ukazat kdy pracuje, zeptat se na den
4. Jakmile mas divku + den → OKAMZITE startBookingFlow. NEPTEJ SE na cas — bot nabidne casy automaticky
5. Klient rika "chci se objednat" bez jmena → getAvailableGirls (fotky se posle auto), nech vybrat
6. Po startBookingFlow NEODPOVIDEJ textem — flow pokracuje automaticky pres tlacitka

KRITICKE: startBookingFlow volej CO NEJDRIVE. Nepokracuj v konverzaci kdyz uz vis divku + den.
Neoveruj dostupnost rucne — startBookingFlow sam ukaze volne casy.
```

### FÁZE B: Tlačítkový výběr dívky po getAvailableGirls (střední úspora)

**Problém:** Klient napíše "kdo dnes pracuje?" → AI zavolá `getAvailableGirls` → pošle fotky + text → klient napíše jméno → DALŠÍ Claude API call.

**Řešení:** Po `getAvailableGirls` přidat **inline keyboard s tlačítky dívek** přímo v odpovědi AI. Kliknutí na tlačítko → přímo `startBookingFlow` BEZ dalšího Claude API callu.

#### Implementace:

**1. Nový callback prefix `girl_select:`**

**Soubor: `lib/telegram-ai/tool-handlers.ts`**, funkce `getAvailableGirls()` (řádky 83-183):

Po řádku 182 (return), PŘED returnem přidat odeslání zprávy s tlačítky:

```typescript
// Po odeslání fotek, přidat tlačítka pro rychlý výběr
if (girls.length > 0 && girls.length <= 10) {
  const keyboard = girls.map((g) => [{
    text: `${g.name} (${g.shiftStart}–${g.shiftEnd})`,
    callback_data: `girl_select:${g.id}`,
  }]);
  await sendMessage(ctx.chatId, 'Vyber si divku:', {
    replyMarkup: { inline_keyboard: keyboard },
  });
}
```

**2. Nový callback handler v `booking-flow.ts`**

Přidat novou exportovanou funkci:

```typescript
/**
 * Handle girl selection from inline keyboard.
 * Starts booking flow for today's date automatically.
 */
export async function handleGirlSelectCallback(
  chatId: string,
  girlId: number,
): Promise<boolean> {
  // Get client context
  const clientResult = await db.execute({
    sql: `SELECT bc.id, bc.trust_level, bc.total_visits, bc.nickname, bc.client_number
          FROM booking_clients bc WHERE bc.telegram_id = ? LIMIT 1`,
    args: [chatId],
  });
  
  if (clientResult.rows.length === 0) {
    await sendMessage(chatId, 'Pro rezervaci se nejdriv zaregistruj. Napis mi sve jmeno.');
    return true;
  }
  
  const client = clientResult.rows[0];
  const ctx: ClientContext = {
    chatId,
    telegramUsername: null,
    isRegistered: true,
    clientId: Number(client.id),
    nickname: client.nickname ? String(client.nickname) : null,
    clientNumber: client.client_number ? String(client.client_number) : null,
    totalVisits: Number(client.total_visits ?? 0),
    trustLevel: String(client.trust_level ?? 'new'),
    isBanned: false,
    favoriteGirls: [],
  };
  
  // Use today's date
  const today = getPragueToday();
  
  try {
    await startBookingFlow(chatId, ctx, girlId, today);
    return true;
  } catch (error) {
    // Girl might not be available today — show date selection
    await handleGirlDateSelection(chatId, girlId);
    return true;
  }
}
```

**3. Nový callback prefix `girl_date:` pro výběr data**

Pokud dívka dnes nepracuje, ukážeme tlačítka s daty kdy pracuje:

```typescript
async function handleGirlDateSelection(
  chatId: string,
  girlId: number,
): Promise<void> {
  // Get girl name
  const girlResult = await db.execute({
    sql: "SELECT name FROM girls WHERE id = ? AND status = 'active' LIMIT 1",
    args: [girlId],
  });
  if (girlResult.rows.length === 0) {
    await sendMessage(chatId, 'Divka nenalezena.');
    return;
  }
  const girlName = String(girlResult.rows[0].name);
  
  // Find next 7 days when girl works
  const workingDays: Array<{ date: string; label: string }> = [];
  const today = getPragueNow();
  
  for (let i = 0; i < 7 && workingDays.length < 5; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    
    const slots = await getAvailableSlots(girlId, dateStr);
    if (slots.length > 0) {
      const dayNames = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];
      const label = i === 0 ? 'Dnes' : i === 1 ? 'Zitra' : `${dayNames[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
      workingDays.push({ date: dateStr, label });
    }
  }
  
  if (workingDays.length === 0) {
    await sendMessage(chatId, `${girlName} tento tyden nepracuje. Napis mi a pomuzem ti najit nekoho jineho.`);
    return;
  }
  
  const keyboard = workingDays.map((wd) => [{
    text: wd.label,
    callback_data: `girl_date:${girlId}:${wd.date}`,
  }]);
  keyboard.push([{ text: '❌ Zrusit', callback_data: 'girl_cancel' }]);
  
  await sendMessage(chatId, `<b>${girlName}</b> — vyber den:`, {
    replyMarkup: { inline_keyboard: keyboard },
  });
}
```

**4. Routing v `telegram-bot.ts`**

**Soubor: `lib/telegram-bot.ts`**, v callback_query sekci (řádky 119-143):

PŘED `bk_` check (řádek 121) přidat:

```typescript
// Girl selection callbacks — no Claude API
if (data.startsWith('girl_select:') || data.startsWith('girl_date:') || data === 'girl_cancel') {
  try {
    const handled = await handleGirlCallback(chatId, data);
    if (handled) {
      return {
        type: 'girl_select_callback',
        from: displayName,
        text: data,
        response: 'done',
      };
    }
  } catch (err) {
    console.error('[telegram-bot] Girl select callback error:', err);
  }
}
```

A nový import + handler:

```typescript
import { handleGirlSelectCallback } from './telegram-ai/booking-flow';

async function handleGirlCallback(chatId: string, data: string): Promise<boolean> {
  if (data === 'girl_cancel') {
    await sendMessage(chatId, 'OK. Napis kdykoliv pro novou rezervaci 😊');
    return true;
  }
  
  if (data.startsWith('girl_select:')) {
    const girlId = parseInt(data.slice(12), 10);
    return await handleGirlSelectCallback(chatId, girlId);
  }
  
  if (data.startsWith('girl_date:')) {
    const parts = data.split(':');
    const girlId = parseInt(parts[1], 10);
    const date = parts[2];
    // Build minimal context and start booking flow
    // ... (similar to handleGirlSelectCallback but with specific date)
    return true;
  }
  
  return false;
}
```

### FÁZE C: Fast-path pro jednoduché zprávy (volitelná optimalizace)

**Problém:** "Ahoj", "Hi", "Diky" → plný Claude API call za odpověď 1 větou.

**Soubor: `lib/telegram-ai/handler.ts`**, na začátek `handleAIMessage()` po spam checku (řádek 158):

```typescript
// Fast-path for simple greetings — no Claude API needed
const fastReply = getFastReply(userText);
if (fastReply) {
  await saveMessage(String(chatId), 'user', userText);
  await saveMessage(String(chatId), 'assistant', fastReply);
  await sendMessage(chatId, fastReply);
  return;
}
```

Nová funkce:
```typescript
const FAST_REPLIES: Record<string, string> = {
  // Greetings
  'ahoj': 'Vitej v LG 😊',
  'cau': 'Vitej v LG 😊',
  'hi': 'Welcome to LG 😊',
  'hello': 'Welcome to LG 😊',
  'hey': 'Welcome to LG 😊',
  'hallo': 'Willkommen bei LG 😊',
  // Thanks
  'diky': 'Neni zac 😊',
  'dekuju': 'Neni zac 😊',
  'thanks': 'You\'re welcome 😊',
  'thank you': 'You\'re welcome 😊',
  'danke': 'Bitte 😊',
};

function getFastReply(text: string): string | null {
  const normalized = text.trim().toLowerCase().replace(/[!?.,:;]+$/, '');
  return FAST_REPLIES[normalized] ?? null;
}
```

---

## 5. Souhrn změn po souborech

### `lib/telegram-ai/system-prompt.ts`
- **Řádky 36-41**: Přepsat sekci "Hlavni flow" na agresivnější instrukce pro startBookingFlow
- Přidat `KRITICKE:` blok

### `lib/telegram-ai/tool-handlers.ts`
- **Po řádku 181** (`getAvailableGirls`): Přidat inline keyboard s tlačítky dívek
- Import `sendMessage` z `../telegram` (už importován `sendPhoto`, přidat `sendMessage`)

### `lib/telegram-ai/booking-flow.ts`
- **Přidat export**: `handleGirlSelectCallback()` — handler pro `girl_select:` callback
- **Přidat privátní**: `handleGirlDateSelection()` — tlačítka s daty kdy dívka pracuje
- **Přidat do `handleBookingCallback()`**: routing pro `girl_select:`, `girl_date:`, `girl_cancel`

### `lib/telegram-bot.ts`
- **Řádky 119-135** (callback_query sekce): Přidat routing pro `girl_select:`, `girl_date:`, `girl_cancel` PŘED `bk_` check
- Nový import `handleGirlSelectCallback` z booking-flow

### `lib/telegram-ai/handler.ts` (FÁZE C, volitelná)
- **Po řádku 158**: Přidat fast-path pro jednoduché zprávy
- Nová funkce `getFastReply()`
- Nový objekt `FAST_REPLIES`

---

## 6. Očekávaná úspora Claude API volání

| Scénář | Současný stav | Po implementaci | Úspora |
|--------|--------------|-----------------|--------|
| Klient: "Ahoj" | 1 API call | 0 (fast-path) | 100% |
| Klient: "Kdo dnes?" → vybere dívku tlačítkem | 2 API calls (list + jméno) | 1 API call (list) + 0 (tlačítko) | 50% |
| Klient: "Chci Nikolu" → booking | 2-3 API calls | 1-2 API calls (lepší prompt = méně kol) | 33-50% |
| Klient: "Díky" | 1 API call | 0 (fast-path) | 100% |

**Celkový odhad:** 30-50% méně Claude API volání pro typickou booking konverzaci.

---

## 7. Co se NEMĚNÍ

- Celý `booking-flow.ts` step systém (select_time → select_duration → confirm) — funguje perfektně
- `booking_drafts` DB tabulka a schema
- Rate limiting a spam check
- Promo code flow
- Client self-confirm/cancel flow (bk_remind_*)
- Notifikace operátorům a dívkám
- Deep-link aktivace

---

## 8. Pořadí implementace

1. **FÁZE A** (system-prompt.ts) — 5 min, okamžitý efekt
2. **FÁZE B** (girl_select tlačítka) — 30 min, hlavní úspora
3. **FÁZE C** (fast-path) — 15 min, volitelná bonus úspora

---

## 9. Rizika

| Riziko | Mitigace |
|--------|----------|
| Tlačítka `girl_select` expirují (Telegram 48h limit) | Callback handler gracefully padne zpět na AI |
| Nový klient klikne na girl_select ale není registrovaný | Handler detekuje, pošle zprávu "zaregistruj se" |
| Dívka nemá volné sloty pro dnes | `handleGirlDateSelection()` ukáže alternativní dny |
| Fast-path mismatch (klient myslel něco jiného) | Pouze exactní shody krátkých frází |
