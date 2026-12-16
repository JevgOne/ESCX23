# TASK: i18n pro Telegram bot (CZ/EN/UA)

## Cíl
Automatická detekce jazyka uživatele (čeština/angličtina/ukrajinština), uložení preference do DB, překlad všech textů botu (tlačítka, captions, potvrzení, cron notifikace). Kdykoli uživatel změní jazyk, bot se přepne.

---

## Architektura

### Princip
1. Nový soubor `lib/telegram-i18n.ts` — translation map + helper `t(lang, key, params?)`
2. Nový sloupec `language` v tabulce `booking_clients` (default `'cs'`)
3. Detekce jazyka z `from.language_code` v Telegram Update (Telegram poskytuje IETF jazyk uživatele)
4. Fallback detekce z textu uživatele (heuristika: unicode ranges pro cyrilici → `uk`, ASCII → `en`, default `cs`)
5. Všechny hardcoded texty nahrazeny voláním `t(lang, 'key')`

### Proč NE knihovna (i18next, next-intl)?
- Bot nepoužívá React/Next.js rendering — jsou to plain string → `sendMessage()`
- Jednoduché key-value stačí, žádný pluralizační systém není potřeba
- Texty jsou krátké, statické, ~60 klíčů celkem

---

## Krok 1: DB — přidat `language` sloupec

**Soubor:** `lib/db.ts` (sekce `SAFE_ALTERS`)

```sql
ALTER TABLE booking_clients ADD COLUMN language TEXT DEFAULT 'cs'
```

- Hodnoty: `'cs'` | `'en'` | `'uk'`
- Default `'cs'` — většina klientů jsou česky mluvící

---

## Krok 2: Translation map — `lib/telegram-i18n.ts`

Nový soubor. Struktura:

```typescript
type Lang = 'cs' | 'en' | 'uk';
type TranslationKey = string;

const translations: Record<Lang, Record<TranslationKey, string>> = {
  cs: { ... },
  en: { ... },
  uk: { ... },
};

export function t(lang: Lang, key: TranslationKey, params?: Record<string, string | number>): string {
  const template = translations[lang]?.[key] ?? translations['cs'][key] ?? key;
  if (!params) return template;
  return Object.entries(params).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);
}

export function detectLanguage(telegramLangCode?: string, text?: string): Lang { ... }

export function resolveLanguage(clientLang: Lang | null, telegramLangCode?: string): Lang { ... }
```

### Kompletní translation map (všechny hardcoded texty z kódu)

#### booking-flow.ts — booking flow texty

| Klíč | CZ (aktuální) | EN | UK |
|------|---------------|-----|-----|
| `error.must_register` | `Pro rezervaci musis byt registrovany klient. Rekni mi sve jmeno a zaregistruji te.` | `You must be a registered client to book. Tell me your name and I'll register you.` | `Щоб забронювати, потрібна реєстрація. Напишіть своє ім'я і я вас зареєструю.` |
| `error.past_date` | `Nelze bookovat v minulosti. Dnes je {today}.` | `Cannot book in the past. Today is {today}.` | `Не можна бронювати в минулому. Сьогодні {today}.` |
| `error.girl_not_found` | `Divka nenalezena.` | `Girl not found.` | `Дівчину не знайдено.` |
| `error.no_slots` | `{name} nema v {date} zadne volne casy.` | `{name} has no available slots on {date}.` | `{name} не має вільних слотів на {date}.` |
| `flow.select_time` | `Vyber cas:` | `Select time:` | `Оберіть час:` |
| `flow.draft_expired` | `Tato rezervace vyprsela. Zacni prosim znovu.` | `This reservation has expired. Please start again.` | `Це бронювання закінчилось. Почніть, будь ласка, знову.` |
| `flow.no_time_for_program` | `V {time} uz neni dost casu na zadny program. Vyber jiny cas:` | `Not enough time at {time} for any program. Select another time:` | `О {time} вже недостатньо часу для програми. Оберіть інший час:` |
| `flow.select_duration` | `Vyber delku programu:` | `Select program duration:` | `Оберіть тривалість програми:` |
| `flow.confirm_question` | `Potvrdis?` | `Confirm?` | `Підтвердити?` |
| `flow.slot_taken` | `Tento cas je bohužel uz obsazeny. Zacni prosim znovu.` | `This time slot is already taken. Please start again.` | `Цей час вже зайнятий. Почніть, будь ласка, знову.` |
| `flow.slot_locked` | `Slot je prave obsazovany nekym jinym. Zkus jiny cas.` | `Slot is being booked by someone else. Try another time.` | `Цей слот бронює хтось інший. Спробуйте інший час.` |
| `flow.booking_pending` | `Rezervace {code} prijata!\n\n{summary}\n\nProtoze jsi u nas poprve, prosim potvrd svuj prichod kliknutim nize. Pokud nepotvrdis do 1h pred terminem, misto uvolnime.` | `Booking {code} received!\n\n{summary}\n\nSince this is your first visit, please confirm your arrival by clicking below. If you don't confirm 1h before the appointment, the slot will be released.` | `Бронювання {code} прийнято!\n\n{summary}\n\nОскільки це ваш перший візит, підтвердіть прихід натисканням кнопки нижче. Якщо не підтвердите за 1 год до початку, місце буде звільнено.` |
| `flow.booking_confirmed` | `Rezervace {code} potvrzena!\n\n{summary}\n\nTesime se na tebe!` | `Booking {code} confirmed!\n\n{summary}\n\nWe look forward to seeing you!` | `Бронювання {code} підтверджено!\n\n{summary}\n\nЧекаємо на вас!` |
| `flow.cancelled` | `Rezervace zrusena. Napiste kdykoliv, pokud si budete chtit znovu zarezervovat 😊` | `Reservation cancelled. Write anytime to book again 😊` | `Бронювання скасовано. Напишіть будь-коли для нового бронювання 😊` |
| `flow.enter_promo` | `Napis promokod:` | `Enter promo code:` | `Введіть промокод:` |
| `flow.promo_invalid` | `Kod {code} neni platny. Zkus jiny, nebo pokracuj bez slevy.` | `Code {code} is not valid. Try another or continue without discount.` | `Код {code} недійсний. Спробуйте інший або продовжуйте без знижки.` |
| `flow.promo_used` | `Kod {code} uz byl vyuzit. Zkus jiny.` | `Code {code} has been used. Try another.` | `Код {code} вже використаний. Спробуйте інший.` |
| `flow.promo_min_duration` | `Kod {code} plati od {min} min. Tvuj program je {current} min.` | `Code {code} requires minimum {min} min. Your program is {current} min.` | `Код {code} діє від {min} хв. Ваша програма {current} хв.` |
| `flow.no_girls_today` | `Dnes bohužel nikdo nemá volný termín 😔 Nový rozvrh v pondělí.` | `Unfortunately no one is available today 😔 New schedule on Monday.` | `На жаль, сьогодні ніхто не доступний 😔 Новий розклад у понеділок.` |
| `flow.who_choose` | `Koho si vybereš?` | `Who do you choose?` | `Кого оберете?` |
| `flow.girl_not_found_short` | `Dívka nenalezena.` | `Girl not found.` | `Дівчину не знайдено.` |
| `flow.no_dates_this_week` | `{name} nemá tento týden volné termíny 😔` | `{name} has no available dates this week 😔` | `{name} не має вільних дат цього тижня 😔` |
| `flow.select_day` | `Vyber den:` | `Select day:` | `Оберіть день:` |
| `flow.first_visit_name` | `Jsi tu poprvé! Napiš své jméno:` | `First time here! Write your name:` | `Ви тут вперше! Напишіть своє ім'я:` |
| `flow.name_too_short` | `Napiš své jméno (alespoň 2 znaky):` | `Write your name (at least 2 characters):` | `Напишіть своє ім'я (мінімум 2 символи):` |
| `flow.welcome` | `Vítej, {name}! 😊` | `Welcome, {name}! 😊` | `Ласкаво просимо, {name}! 😊` |
| `flow.cancelled_pre` | `Zrušeno. Napiš kdykoliv pro novou nabídku 😊` | `Cancelled. Write anytime for a new offer 😊` | `Скасовано. Напишіть будь-коли для нової пропозиції 😊` |
| `flow.no_more_slots` | `{name} uz nema zadne volne casy. Zkus jiny den.` | `{name} has no more available slots. Try another day.` | `{name} вже не має вільних слотів. Спробуйте інший день.` |
| `flow.error_generic` | `Nastala chyba. Zkus to znovu.` | `An error occurred. Try again.` | `Сталася помилка. Спробуйте ще раз.` |
| `flow.booking_error` | `Omlouvam se, nastala chyba pri zpracovani rezervace. Zkus to prosim znovu.` | `Sorry, an error occurred while processing your booking. Please try again.` | `Вибачте, сталася помилка при обробці бронювання. Спробуйте ще раз.` |

#### Tlačítka (button labels)

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `btn.cancel` | `❌ Zrusit` | `❌ Cancel` | `❌ Скасувати` |
| `btn.cancel_short` | `❌ Zrušit` | `❌ Cancel` | `❌ Скасувати` |
| `btn.back` | `⬅ Zpet` | `⬅ Back` | `⬅ Назад` |
| `btn.confirm` | `✅ Potvrdit` | `✅ Confirm` | `✅ Підтвердити` |
| `btn.promo` | `🏷️ Promokod` | `🏷️ Promo code` | `🏷️ Промокод` |
| `btn.confirm_arrival` | `✅ Potvrzuji prichod` | `✅ Confirming arrival` | `✅ Підтверджую прихід` |
| `btn.cancel_booking` | `❌ Rusim` | `❌ Cancel` | `❌ Скасувати` |
| `btn.yes_coming` | `✅ Ano, prijdu` | `✅ Yes, I'm coming` | `✅ Так, прийду` |
| `btn.book_girl` | `📅 {name}` | `📅 {name}` | `📅 {name}` |

#### booking-flow.ts — buildGirlCaption

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `caption.age` | `{age} let` | `{age} y.o.` | `{age} років` |
| `caption.reviews` | `{count} recenzí` | `{count} reviews` | `{count} відгуків` |
| `caption.escort` | `🚗 Escort` | `🚗 Escort` | `🚗 Ескорт` |

#### booking-flow.ts — confirmations/status

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `status.confirmed` | `Potvrzena` | `Confirmed` | `Підтверджено` |
| `status.pending` | `Ceka na potvrzeni` | `Awaiting confirmation` | `Очікує підтвердження` |
| `status.already_confirmed` | `uz je potvrzena` | `is already confirmed` | `вже підтверджено` |
| `status.not_active` | `uz neni aktivni` | `is no longer active` | `вже не активне` |
| `confirm.success` | `potvrzeno! Tesime se na tebe!` | `confirmed! We look forward to seeing you!` | `підтверджено! Чекаємо на вас!` |
| `confirm.not_found` | `Rezervace nenalezena.` | `Reservation not found.` | `Бронювання не знайдено.` |
| `cancel.client_done` | `Rezervace zrusena. Napis kdykoliv pro novou rezervaci 😊` | `Reservation cancelled. Write anytime for a new booking 😊` | `Бронювання скасовано. Напишіть будь-коли для нового бронювання 😊` |

#### telegram-bot.ts — deep-link aktivace

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `deeplink.invalid` | `Odkaz neni platny. Napiste nam a pomuzeme vam.` | `Invalid link. Contact us and we'll help you.` | `Посилання недійсне. Напишіть нам і ми допоможемо.` |
| `deeplink.already_linked` | `Tento ucet je jiz propojen s jinym Telegram chatem.` | `This account is already linked to another Telegram chat.` | `Цей акаунт вже прив'язаний до іншого Telegram чату.` |
| `deeplink.success_title` | `Vas ucet byl uspesne propojen!` | `Your account has been successfully linked!` | `Ваш акаунт успішно прив'язано!` |
| `deeplink.welcome` | `Vitejte, {name}. Nyni muzete pres tento chat:` | `Welcome, {name}. You can now use this chat to:` | `Вітаємо, {name}. Тепер ви можете через цей чат:` |
| `deeplink.features` | `  Vytvaret rezervace\n  Sledovat oblibene divky\n  Dostavat upozorneni na novy rozvrh` | `  Make bookings\n  Follow favorite girls\n  Get new schedule notifications` | `  Створювати бронювання\n  Стежити за улюбленими дівчатами\n  Отримувати сповіщення про новий розклад` |
| `deeplink.hint` | `Napiste cokoliv a nase operatorka vam pomuze.` | `Write anything and our operator will help you.` | `Напишіть будь-що і наш оператор вам допоможе.` |
| `deeplink.girl_success` | `Propojeno!` | `Connected!` | `Підключено!` |
| `deeplink.girl_welcome` | `Vitej, {name}. Tvuj Telegram je propojen s tvym profilem.\nOd ted budes dostavat notifikace o novych rezervacich.` | `Welcome, {name}. Your Telegram is now linked to your profile.\nFrom now on you'll receive new booking notifications.` | `Вітаємо, {name}. Ваш Telegram прив'язаний до вашого профілю.\nВідтепер ви отримуватимете сповіщення про нові бронювання.` |
| `deeplink.user_welcome` | `Vitejte, {name}. Vas Telegram je propojen s vasim uctem.\nOd ted budete dostavat notifikace o novych rezervacich a eskalacich.` | `Welcome, {name}. Your Telegram is linked to your account.\nYou'll now receive notifications about new bookings and escalations.` | `Вітаємо, {name}. Ваш Telegram прив'язаний до вашого акаунту.\nВідтепер ви отримуватимете сповіщення про нові бронювання та ескалації.` |
| `deeplink.admin_invalid` | `Odkaz neni platny. Kontaktujte spravce.` | `Invalid link. Contact the administrator.` | `Посилання недійсне. Зверніться до адміністратора.` |

#### telegram.ts — outgoing notifications

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `notif.new_booking` | `📅 Nová rezervace` | `📅 New booking` | `📅 Нове бронювання` |
| `notif.booking_cancelled` | `❌ Zrušená rezervace` | `❌ Cancelled booking` | `❌ Скасоване бронювання` |
| `notif.reminder_1h` | `⏰ Připomenutí — za 1 hodinu` | `⏰ Reminder — in 1 hour` | `⏰ Нагадування — за 1 годину` |

#### cron/booking-confirmations/route.ts

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `cron.confirm_title` | `🔔 Potvrzeni rezervace` | `🔔 Booking confirmation` | `🔔 Підтвердження бронювання` |
| `cron.confirm_body` | `Potvrd prosim svou rezervaci. Pokud nepotvrdis do 1h pred terminem, misto bude nabidnuto nekomu jinemu.` | `Please confirm your booking. If you don't confirm 1h before the appointment, the slot will be offered to someone else.` | `Підтвердіть, будь ласка, ваше бронювання. Якщо не підтвердите за 1 год до початку, місце буде запропоновано комусь іншому.` |
| `cron.expired` | `{name}, {date} v {time} — rezervace zrusena. Nepotvrdil/a jsi vcas. Napis kdykoliv pro novy termin 😊` | `{name}, {date} at {time} — booking cancelled. You didn't confirm in time. Write anytime for a new slot 😊` | `{name}, {date} о {time} — бронювання скасовано. Ви не підтвердили вчасно. Напишіть будь-коли для нового часу 😊` |
| `cron.freed_slot` | `🔥 Uvolnil se termin!` | `🔥 A slot has opened up!` | `🔥 Звільнився час!` |
| `cron.freed_slot_cta` | `Chces rezervovat? Napis mi 😊` | `Want to book? Write me 😊` | `Хочете забронювати? Напишіть мені 😊` |
| `cron.antispam_check` | `💬 Stale plati tvoje rezervace {code}? {name}, {date} v {time}` | `💬 Is your booking {code} still valid? {name}, {date} at {time}` | `💬 Ваше бронювання {code} ще актуальне? {name}, {date} о {time}` |

#### cron/send-schedule-reminders/route.ts

| Klíč | CZ | EN | UK |
|------|-----|-----|-----|
| `cron.new_week` | `📅 Nový týden — nové termíny!` | `📅 New week — new slots!` | `📅 Новий тиждень — нові слоти!` |
| `cron.girl_has_slots` | `{name} má tento týden volné termíny.` | `{name} has available slots this week.` | `{name} має вільні слоти цього тижня.` |
| `cron.book_hint` | `Napiš /booking pro rezervaci.` | `Write /booking to book.` | `Напишіть /booking для бронювання.` |

#### Staff notifications (zůstávají CZ — interní)

Texty pro operátory a dívky (sendBookingCreatedNotifications) zůstávají v češtině — jsou interní a nejdou klientovi.

---

## Krok 3: Detekce jazyka

### Zdroje pro detekci (priorita):
1. **Uložená preference v DB** (`booking_clients.language`) — nejvyšší priorita
2. **Telegram `from.language_code`** — při prvním kontaktu (mapování: `cs`→`cs`, `uk`/`ua`→`uk`, vše ostatní→`en`)
3. **Heuristika z textu** — pokud uživatel napíše cyrilicí → `uk`, ASCII s CZ znaky (ě,š,č,ř,ž,ý,á,í,é,ú,ů,ď,ť,ň) → `cs`, jinak → `en`

### Automatické přepínání
Při každé textové zprávě:
1. Zkontroluj `from.language_code` z Telegram Update
2. Pokud se liší od uložené preference a odpovídá jednomu ze 3 jazyků → aktualizuj DB
3. Alternativně: pokud text obsahuje výrazné znaky jiného jazyka (cyrilice vs. latinky) → aktualizuj

### Implementace v `telegram-bot.ts`

Rozšířit `TelegramUpdate` interface:
```typescript
from?: { id: number; first_name?: string; username?: string; language_code?: string };
```

V `handleUpdate()` — po identifikaci chatId:
```typescript
const lang = await resolveClientLanguage(chatId, from?.language_code);
```

Předat `lang` do všech booking-flow funkcí.

---

## Krok 4: Propagace jazyka do funkcí

### Approach: `lang` parameter ve všech veřejných funkcích

**booking-flow.ts** — všechny exportované funkce dostanou `lang: Lang` parametr:

- `startBookingFlow(chatId, ctx, girlId, date, lang)`
- `handleTimeSelected(chatId, sessionId, time, lang)`
- `handleDurationSelected(chatId, sessionId, durationMinutes, lang)`
- `handleConfirm(chatId, sessionId, lang)`
- `handleCancel(chatId, sessionId, lang)`
- `showAvailableGirlsMenu(chatId, lang)`
- `handleGirlSelectedCallback(chatId, girlId, lang)`
- `handleDateSelectedCallback(chatId, girlId, date, lang)`
- `handlePendingRegistration(chatId, text, lang)`
- `handleBookingCallback(chatId, callbackData, lang)`
- `handlePromoCodeInput(chatId, text, lang)` — returns boolean
- `buildGirlCaption(opts)` — přidat `lang` do opts

**telegram-bot.ts** — `handleUpdate()` resolvuje `lang` a předá dál.

**telegram.ts** — notifikační funkce dostanou `lang`:
- `notifyGirlNewBooking` — zůstane CZ (interní)
- `notifyGirlBookingCancelled` — zůstane CZ (interní)
- `sendBookingReminder` — zůstane CZ (klientský reminder je v cronu)

**cron routes** — potřebují číst `booking_clients.language`:
- `booking-confirmations/route.ts` — JOIN na `booking_clients` pro `language`
- `send-schedule-reminders/route.ts` — JOIN na `booking_clients` pro `language`

---

## Krok 5: Uložení `lang` na draft pro callback queries

Callback queries (kliknutí na tlačítko) nemají `from.language_code` spolehlivě. Řešení:

1. Při vytvoření booking_draft uložit `language` do draftu
2. Při zpracování callbacku číst `language` z draftu nebo z `booking_clients`

Alternativa (jednodušší): vždy číst z `booking_clients` tabulky při každém callbacku — jeden extra SELECT, ale spolehlivější.

**Doporučení:** Číst z `booking_clients` — je to jen 1 query navíc a draft nemusí existovat (např. `bk_girl`, `bk_date` nemají draft).

Helper funkce:
```typescript
async function getClientLang(chatId: string): Promise<Lang> {
  const result = await db.execute({
    sql: 'SELECT language FROM booking_clients WHERE telegram_id = ? LIMIT 1',
    args: [chatId],
  });
  return (result.rows[0]?.language as Lang) ?? 'cs';
}
```

Pro neregistrované uživatele (ještě nemají záznam v DB) → použij `from.language_code` z callbacku, nebo default `'cs'`.

---

## Pořadí implementace

1. **`lib/telegram-i18n.ts`** — nový soubor s translation map + `t()` + `detectLanguage()` + `getClientLang()`
2. **`lib/db.ts`** — ALTER TABLE pro `language` sloupec
3. **`lib/telegram-bot.ts`** — rozšířit `TelegramUpdate.from` o `language_code`, resolve lang v `handleUpdate()`, předat do booking-flow
4. **`lib/telegram-ai/booking-flow.ts`** — nahradit všechny hardcoded texty voláním `t(lang, key, params)`
5. **`lib/telegram.ts`** — notification funkce (jen klientské, ne interní)
6. **`app/api/cron/booking-confirmations/route.ts`** — JOIN na language, přeložit texty
7. **`app/api/cron/send-schedule-reminders/route.ts`** — JOIN na language, přeložit texty

---

## Závislosti

- **Žádné nové knihovny** — čistý TypeScript
- **Žádné breaking changes** — default je `'cs'`, stávající klienti bez language sloupce dostanou CZ
- **Bez migrace dat** — ALTER TABLE + DEFAULT stačí

## Rizika

- `from.language_code` nemusí být vždy přítomen (starší Telegram klienti) → fallback na `'cs'`
- Ukrajinština vs. ruština — oba používají cyrilici, ale `language_code` je spolehlivější než heuristika textu
- Tlačítka mají limit 64 bytů na `callback_data` — překlad tlačítek nemění callback_data, jen `text` label → OK

## Rozsah změn

| Soubor | Typ změny | Rozsah |
|--------|-----------|--------|
| `lib/telegram-i18n.ts` | **NOVÝ** | ~200 řádků (translations + helpers) |
| `lib/db.ts` | ALTER | +1 řádek v SAFE_ALTERS |
| `lib/telegram-bot.ts` | EDIT | ~15 řádků (language_code + resolve + pass) |
| `lib/telegram-ai/booking-flow.ts` | EDIT | ~80 řádků (nahradit hardcoded texty) |
| `lib/telegram.ts` | EDIT | ~20 řádků (notification funkce) |
| `app/api/cron/booking-confirmations/route.ts` | EDIT | ~30 řádků (JOIN + překlady) |
| `app/api/cron/send-schedule-reminders/route.ts` | EDIT | ~10 řádků (JOIN + překlady) |

**Celkem: ~360 řádků změn / nových, 7 souborů**
