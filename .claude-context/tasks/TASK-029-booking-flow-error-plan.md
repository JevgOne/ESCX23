# PLAN: Opravit booking flow error po výběru času

**Datum:** 2026-09-21
**Priorita:** KRITICKÁ

---

## Problém

Po kliknutí na čas v booking flow bot odpovídá "Omlouvam se, neco se pokazilo. Zkus to znovu." místo zobrazení délky programu.

Screenshot kontext: Uživatel vybral Kim, Po 21.9., zobrazily se časy (12:00-15:30). Po kliknutí na čas → error.

---

## Root cause analýza

### Flow při kliknutí na čas:

1. Telegram pošle callback_query s data = `bk_time:{sessionId}:{HH}:{MM}`
2. `telegram-bot.ts:121` → `data.startsWith('bk_')` → true
3. `handleBookingCallback(chatId, data)` → `handleTimeSelected(chatId, sessionId, time)`
4. `handleTimeSelected`:
   - `getDraft(sessionId, chatId)` — SQL dotaz na `booking_drafts`
   - UPDATE draft → `step = 'select_duration'`
   - `getAvailableDurations(girlId, date, time)`:
     - `getCalendarGirls(date)` — SQL dotaz
     - `getGirlBookingConfig(girlId)` — SQL dotaz na `booking_start_offset, booking_allowed_durations, booking_break_minutes`
     - SQL dotaz na `bookings_v2` (next booking collision)
     - Loop: SQL dotaz na `pricing_plans` pro každou délku (až 5 dotazů)
   - `sendMessage(chatId, msg, { replyMarkup })` — HTTP call na Telegram API

### Nalezené problémy:

#### BUG 1 (KRITICKÝ): Chybějící error message při selhání booking callbacku

**Soubor: `lib/telegram-bot.ts:132-134`**

```typescript
} catch (err) {
  console.error('[telegram-bot] Booking callback error:', err);
  // ← ŽÁDNÁ zpráva uživateli! Uživatel nevidí NIC.
}
```

Když `handleBookingCallback` hodí výjimku, error se zaloguje ale uživateli se NEPOŠLE žádná zpráva. Uživatel nevidí žádnou odpověď, je zmatený, napíše něco ručně → AI handler produkuje "neco se pokazilo".

**Oprava:**
```typescript
} catch (err) {
  console.error('[telegram-bot] Booking callback error:', err);
  await sendMessage(chatId, 'Omlouvam se, neco se pokazilo s rezervaci. Zkus to znovu.').catch(() => {});
}
```

#### BUG 2 (PRAVDĚPODOBNÝ ROOT CAUSE): `getAvailableDurations` vrací prázdné pole

Pokud `maxAvailable` ≤ 0 nebo menší než nejkratší povolená délka, `durations.filter((d) => d <= maxAvailable)` vrátí prázdné pole.

**Kdy to nastane:**
- Girl nemá schedule pro daný den (po migraci day_of_week) → `girl` je undefined → `shiftEnd = '23:59'`
- ALE: `startTime` (vybraný čas) je blízko konce směny → `maxDuration` je velmi malý
- Nebo: příliš blízko další rezervaci → `maxAvailable` je záporný po odečtení `breakMinutes`

**Konkrétní scénář s Kim:**
- Kim vybrala časy 12:00-15:30. To znamená shift je cca 12:00-16:00 nebo podobně.
- Pokud uživatel klikne na 15:30, `maxDuration = 16:00 - 15:30 = 30 min`
- Pokud je další booking za 20 min, `maxAvailable = 20 - 10 (break) = 10` → ŽÁDNÁ délka neprošla filtr
- `durations` je prázdné pole → keyboard je prázdný → uživatel vidí jen Zpět/Zrušit
- Ale to by nemělo hodit výjimku — uživatel by měl vidět zprávu

**Soubor: `lib/telegram-ai/booking-flow.ts:186-192`**

**Oprava:** Přidat kontrolu na prázdné durations:
```typescript
const durations = await getAvailableDurations(draft.girlId, draft.date, time);

if (durations.length === 0) {
  await sendMessage(chatId, `Na ${time} neni dostatek casu pro zadny program. Vyber jiny cas.`);
  // Go back to time selection
  await handleBack(chatId, sessionId);
  return;
}
```

#### BUG 3 (MÉNĚ PRAVDĚPODOBNÝ): `getGirlBookingConfig` failuje na chybějících sloupcích

**Soubor: `lib/telegram-ai/booking-flow.ts:37-49`**

Dotaz `SELECT booking_start_offset, booking_allowed_durations, booking_break_minutes FROM girls` může selhat pokud sloupce neexistují. ALE: sloupce se přidávají v `OPTIONAL_MIGRATIONS` (db.ts:50-52) a `startBookingFlow` volá stejnou funkci přes `getAvailableSlots` → pokud by sloupce neexistovaly, už by selhalo zobrazení časů.

**Nicméně** — na Vercel serverless může callback dorazit na JINOU instanci, která ještě neprovedla migrace. Migrace běží jednou za proces (`global.__db_migrated`).

**Bezpečnější oprava:** Zabalit `getGirlBookingConfig` do try-catch s fallbackem:
```typescript
async function getGirlBookingConfig(girlId: number): Promise<GirlBookingConfig> {
  try {
    const result = await db.execute({
      sql: 'SELECT booking_start_offset, booking_allowed_durations, booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
      args: [girlId],
    });
    const row = result.rows[0];
    return {
      startOffset: row?.booking_start_offset ? Number(row.booking_start_offset) : 0,
      allowedDurations: row?.booking_allowed_durations
        ? JSON.parse(String(row.booking_allowed_durations)) as number[]
        : null,
      breakMinutes: row?.booking_break_minutes ? Number(row.booking_break_minutes) : BREAK_MINUTES,
    };
  } catch {
    // Fallback if columns don't exist yet
    return { startOffset: 0, allowedDurations: null, breakMinutes: BREAK_MINUTES };
  }
}
```

#### BUG 4 (EDGE CASE): `startTime` mimo rozsah směny

V `getAvailableDurations` (booking-flow.ts:1108-1112):
```typescript
const [sh, sm] = startTime.split(':').map(Number);
const [eh, em] = shiftEnd.split(':').map(Number);
const startMin = sh * 60 + sm;
const endMin = eh * 60 + em;
const maxDuration = endMin - startMin;
```

Pokud `girl` je undefined (girl není na směně ten den kvůli day_of_week bugu), `shiftEnd = '23:59'`. Pak `maxDuration = 23*60+59 - startMin` → velké číslo → všechny durations projdou. To by neměl být problém.

ALE: pokud girl JE na směně ale `shiftEnd` je PŘED `startTime` (např. shift 10:00-12:00 a uživatel nějak kliknul na 15:30), pak `maxDuration` je ZÁPORNÉ → filter odstraní všechny durations → prázdné pole.

Otázka: jak by se mohl zobrazit čas 15:30 pokud shift končí v 12:00? Odpověď: `getAvailableSlots` by to neměl vrátit. ALE: pokud se shift ZMĚNIL mezi `startBookingFlow` a `handleTimeSelected` (admin změnil rozvrh mezitím), sloty by mohly být nekonzistentní.

---

## Soubory k editaci

| Soubor | Změna | Bug |
|--------|-------|-----|
| `lib/telegram-bot.ts` | Přidat error message při selhání booking callbacku (řádek 132-134) | BUG 1 |
| `lib/telegram-ai/booking-flow.ts` | Přidat kontrolu prázdných durations v `handleTimeSelected` (po řádku 186) | BUG 2 |
| `lib/telegram-ai/booking-flow.ts` | Zabalit `getGirlBookingConfig` do try-catch s fallbackem (řádek 36-49) | BUG 3 |

**Celkem: 2 soubory, ~15 řádků kódu**

---

## Implementační kroky

### Krok 1: Opravit chybějící error message (BUG 1 — NEJDŮLEŽITĚJŠÍ)

**Soubor: `lib/telegram-bot.ts`** — řádek 132-134

Současný kód:
```typescript
} catch (err) {
  console.error('[telegram-bot] Booking callback error:', err);
}
```

Změnit na:
```typescript
} catch (err) {
  console.error('[telegram-bot] Booking callback error:', err);
  try {
    await sendMessage(chatId, 'Omlouvam se, neco se pokazilo s rezervaci. Zkus to prosim znovu.');
  } catch { /* can't send */ }
}
```

### Krok 2: Ošetřit prázdné durations (BUG 2)

**Soubor: `lib/telegram-ai/booking-flow.ts`** — ve funkci `handleTimeSelected`, po řádku 186

Přidat po `const durations = await getAvailableDurations(...)`:
```typescript
if (durations.length === 0) {
  // No durations fit — go back to time selection
  await sendMessage(chatId, 'Na tento cas neni dostatek volneho casu. Vyber prosim jiny cas.');
  // Reset draft back to select_time
  await db.execute({
    sql: `UPDATE booking_drafts
          SET step = 'select_time', start_time = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE session_id = ?`,
    args: [sessionId],
  });
  // Re-show time slots
  const slots = await getAvailableSlots(draft.girlId, draft.date);
  if (slots.length > 0) {
    const keyboard = buildTimeSlotKeyboard(sessionId, slots);
    await sendMessage(chatId, `⏰ <b>${draft.girlName}</b> — ${formatDate(draft.date)}\n\nVyber cas:`, {
      replyMarkup: {
        inline_keyboard: [
          ...keyboard,
          [{ text: '❌ Zrusit', callback_data: `bk_cancel:${sessionId}` }],
        ],
      },
    });
  } else {
    await sendMessage(chatId, `${draft.girlName} uz nema zadne volne casy.`);
    await expireDraft(sessionId);
  }
  return;
}
```

### Krok 3: Zabezpečit getGirlBookingConfig (BUG 3)

**Soubor: `lib/telegram-ai/booking-flow.ts`** — funkce `getGirlBookingConfig` (řádek 36-49)

Zabalit DB dotaz do try-catch:
```typescript
async function getGirlBookingConfig(girlId: number): Promise<GirlBookingConfig> {
  try {
    const result = await db.execute({
      sql: 'SELECT booking_start_offset, booking_allowed_durations, booking_break_minutes FROM girls WHERE id = ? LIMIT 1',
      args: [girlId],
    });
    const row = result.rows[0];
    return {
      startOffset: row?.booking_start_offset ? Number(row.booking_start_offset) : 0,
      allowedDurations: row?.booking_allowed_durations
        ? JSON.parse(String(row.booking_allowed_durations)) as number[]
        : null,
      breakMinutes: row?.booking_break_minutes ? Number(row.booking_break_minutes) : BREAK_MINUTES,
    };
  } catch {
    // Fallback if columns don't exist yet (cold start on instance without migrations)
    return { startOffset: 0, allowedDurations: null, breakMinutes: BREAK_MINUTES };
  }
}
```

---

## Ověření po opravě

1. **Test booking flow end-to-end:**
   - AI identifikuje dívku → zavolá `startBookingFlow`
   - Uživatel vidí časy → klikne na čas
   - Uživatel vidí délky programu (30/45/60/90/120 min s cenami)
   - Pokud žádná délka neprojde → uživatel vidí "neni dostatek volneho casu" + zpět na časy
   
2. **Test error handling:**
   - Simulovat selhání DB → uživatel vidí error message (ne tiché selhání)

3. **Test s Vercel logs:**
   - Po deployi zkontrolovat `[telegram-bot] Booking callback error:` logy pro přesný stacktrace

---

## Důležité poznámky

1. **Error message "Omlouvam se, neco se pokazilo. Zkus to znovu."** je z `handler.ts:301` — to je v `handleAIMessage`, NE v booking callbacku. Uživatel pravděpodobně viděl "nic" po kliknutí na čas (BUG 1 — žádná error message), pak ručně napsal → AI handler vrátil "neco se pokazilo".

2. **Vercel logy** by ukázaly přesný stacktrace chyby (`[telegram-bot] Booking callback error: ...`). Implementátor by měl doporučit uživateli zkontrolovat Vercel dashboard → Functions → Logs.

3. **Kim** — tato dívka není v `schedules-data.json` seed datech. Pravděpodobně byla přidána přes admin UI. Její rozvrh je tedy přímo v DB, nezávisle na seedu.

4. **day_of_week bug (Task #25)** — pokud Kim byla přidána přes admin UI, její rozvrh by měl být ve SPRÁVNÉ Mon=0 konvenci (admin editor píše správně). Ale pokud její schedules prošly migrací `dow_js_to_mon`, byly taky posunuty o -1 den. Záleží kdy byla přidána — před nebo po migraci.

5. **location_id v INSERT do bookings_v2 (Evžen tip)** — INSERT v `handleConfirm` (booking-flow.ts:396-403) neobsahuje `location_id`. Sloupec je nullable (db.ts:493), takže INSERT NESPADNE, ale booking nemá lokaci. Tohle je bug v kroku 4 (potvrzení), NE v kroku 2 (výběr času). Opravit přesunutím location query (řádky 440-448) PŘED INSERT a přidáním `location_id` do INSERT.
