# QA Report: Weekly menu v botu + bot fixy
**Datum:** 2026-11-29
**Kontrolor:** QA agent
**Task:** #12

---

## Metoda kontroly
- Čtení zdrojových souborů (booking-flow.ts, telegram-bot.ts, telegram-i18n.ts)
- Grep na klíčové funkce a callback prefixes
- `npm run build` — plný produkční build

---

## Build check

```
npm run build
▲ Next.js 16.2.6 (Turbopack)
✓ Compiled successfully in 5.3s
  Running TypeScript ...
  Finished TypeScript in 5.5s ...
✓ Generating static pages (383/383)
```

**PASS — build čistý, žádné chyby ani varování.**

---

## Reverzní kontrola

### 1. showAvailableGirlsMenu() — textový přehled týdne + day buttons ✅

**Soubor:** `lib/telegram-ai/booking-flow.ts:1121-1176`

- Iteruje dny od dneška do neděle (`daysUntilSunday`) ✅
- Pro každý den volá `getCalendarGirls(dateStr)` + filtruje `isWorking && shiftStart && shiftEnd` ✅
- Dívky bez volných slotů jsou odfiltrovány (`getAvailableSlots`) ✅
- Textový výpis: `flow.week_overview` heading + jeden řádek na den s jmény dívek ✅
- Keyboard: jeden button na den → `bk_day:{date}` + `bk_my_bookings` ✅
- Žádný `sendPhoto`, žádný `generateGirlsComposite` — čistě textový ✅

**Zadání splněno:** "dá mu na výběr kdo pracuje po zbytek týdne" — zobrazí dnešní den až do neděle.

---

### 2. handleDayDetailCallback() — detail dne se směnami ✅

**Soubor:** `lib/telegram-ai/booking-flow.ts:1178-1235`

- Znovu filtruje dívky s volnými sloty ✅
- Rozdělení na ráno/odpoledne podle `shiftStart` hodiny:
  - Ráno: `h < 14` → `shift.morning` label ✅
  - Odpoledne: `h >= 14` → `shift.afternoon` label ✅
- Textový výpis se jménem dívky a časem směny `(shiftStart–shiftEnd)` ✅
- Buttons: 2 dívky na řádek → `bk_girl_date:{girlId}:{date}` ✅
- Zpětné tlačítko: `btn.back` → `bk_week_menu` ✅

**Zadání splněno:** "ráno/odpolední" rozdělení implementováno správně.

---

### 3. Nové callbacky v handleBookingCallback() ✅

**Soubor:** `lib/telegram-ai/booking-flow.ts:1441-1463`

| Callback | Implementace |
|----------|-------------|
| `bk_day:{date}` | ✅ ř. 1442 — volá `handleDayDetailCallback` |
| `bk_girl_date:{girlId}:{date}` | ✅ ř. 1449 — volá `handleDateSelectedCallback` |
| `bk_week_menu` | ✅ ř. 1460 — volá `showAvailableGirlsMenu` |

Všechny tři callbacky zachyceny v `handleBookingCallback` (prefix `bk_`), routovány přes `telegram-bot.ts:145`.

---

### 4. bk_girl_date přeskočí výběr dne → handleDateSelectedCallback ✅

**Soubor:** `lib/telegram-ai/booking-flow.ts:1448-1457`

```ts
if (callbackData.startsWith('bk_girl_date:')) {
  const parts = callbackData.split(':');
  if (parts.length >= 3) {
    const girlId = parseInt(parts[1], 10);
    const date = parts[2];
    await handleDateSelectedCallback(chatId, girlId, date, lang);
    return true;
  }
}
```

`handleDateSelectedCallback` je na ř. 1308 — přijímá `girlId + date` a jde přímo na výběr doby trvání (přeskočí krok výběru dne). ✅

---

### 5. i18n klíče v telegram-i18n.ts (cs/en/uk) ✅

| Klíč | cs | en | uk |
|------|----|----|-----|
| `flow.week_overview` | ✅ "Tento týden" | ✅ "This week" | ✅ "Цього тижня" |
| `shift.morning` | ✅ "Dopoledne" | ✅ "Morning" | ✅ "Ранок" |
| `shift.afternoon` | ✅ "Odpoledne" | ✅ "Afternoon" | ✅ "Після обіду" |
| `error.no_slots_day` | ✅ "Na {date} bohužel..." | ✅ "No available slots on {date}." | ✅ "На {date} немає вільних..." |

Všechny 4 nové klíče přítomny ve všech 3 jazycích.

---

### 6. Nepoužívané importy odstraněny ✅

**Soubor:** `lib/telegram-ai/booking-flow.ts:1-26`

Importy:
```ts
import { sendMessage } from '../telegram';
```

- `sendPhoto` — **NENÍ importován** ✅
- `sendPhotoBuffer` — **NENÍ importován** ✅
- `generateGirlsComposite` — **NENÍ importován** ✅

Grep potvrdil: žádný výskyt těchto symbolů v celém souboru.

---

## Simplify — nalezené problémy

### Drobná nekonzistence: prázdný den vs. error.no_slots_day
- `showAvailableGirlsMenu` pro prázdné dny: `t(lang, 'flow.no_girls_today')` — text nepřesný pokud jsou prázdné dny uprostřed týdne (ne jen dnes)
- `handleDayDetailCallback` pro prázdný den: `t(lang, 'error.no_slots_day', { date })` — správnější
- Pokud user klikne na den který byl dostupný, ale slot byl mezitím odebrán, chybová zpráva je OK
- **Závažnost: velmi nízká**, nepotřebuje opravit nyní

### Parsing bk_girl_date — potenciální edge case
`callbackData.split(':')` na `bk_girl_date:123:2026-11-29` vrátí 3 části správně. Datum neobsahuje `:`, takže parsing je spolehlivý. ✅

---

## Celkový verdikt

| Kontrolní bod | Status |
|---------------|--------|
| showAvailableGirlsMenu — text + day buttons | ✅ PASS |
| handleDayDetailCallback — ráno/odpoledne + girl buttons | ✅ PASS |
| Nové callbacky bk_day, bk_girl_date, bk_week_menu | ✅ PASS |
| bk_girl_date přeskakuje výběr dne | ✅ PASS |
| i18n klíče cs/en/uk | ✅ PASS |
| Odstraněny sendPhoto/sendPhotoBuffer/generateGirlsComposite | ✅ PASS |
| npm run build | ✅ PASS (clean) |

**Všechny body splněny. Implementace odpovídá zadání.**
