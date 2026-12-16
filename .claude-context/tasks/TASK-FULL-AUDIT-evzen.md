# EVŽEN FULL AUDIT: Všechny necommitnuté změny v session
**Datum:** 2026-11-28
**Validátor:** Evžen THE KING

---

## Přehled změněných souborů (git diff HEAD)

| Soubor | +/- | Typ změny |
|--------|-----|-----------|
| lib/telegram-ai/booking-flow.ts | +202/-… | Weekly menu přepis + registrace fix |
| lib/telegram-ai/tool-handlers.ts | +2/-2 | safeEncrypt + lang parametr |
| lib/telegram-ai/types.ts | +1 | lang field v ClientContext |
| lib/telegram-ai/context.ts | +3/-1 | lang z DB + language sloupec v SELECT |
| lib/telegram-ai/tools.ts | +1/-1 | de/ru removal |
| lib/telegram-ai/system-prompt.ts | +13/-4 | Stručnější prompt, 150 znaků |
| lib/telegram-i18n.ts | +16/-2 | getClientLang → null + nové i18n klíče |
| lib/telegram-bot.ts | +5/-8 | Language detection fix |
| TASK-QUEUE.md | - | Administrace (nerelevantní) |
| .claude-context/tasks/* | - | Reporty (nerelevantní) |
| test-results/.last-run.json | - | Test metadata (nerelevantní) |

---

## 1. lib/telegram-ai/tool-handlers.ts

### Změna A: safeEncrypt pro client_contacts (řádek 574)
```
- args: [clientId, ctx.chatId, ctx.telegramUsername],
+ args: [clientId, safeEncrypt(ctx.chatId), ctx.telegramUsername],
```
**Verdikt: ✅ SPRÁVNĚ.** `value_encrypted` sloupec očekává šifrovanou hodnotu. Všechny ostatní zápisy do `*_encrypted` sloupců používají `safeEncrypt()`. Opravena bezpečnostní díra (P0-1).

### Změna B: ctx.lang předáno do startBookingFlow (řádek 653)
```
- const result = await startBookingFlow(ctx.chatId, ctx, girlId, date);
+ const result = await startBookingFlow(ctx.chatId, ctx, girlId, date, ctx.lang);
```
**Verdikt: ✅ SPRÁVNĚ.** Bez toho by AI-initiated booking flow vždy používal defaultní 'cs'. Teď respektuje jazyk klienta.

**Hrozba: ŽÁDNÁ.** Obě změny jsou chirurgické, mění jen argumenty, neovlivňují flow.

---

## 2. lib/telegram-ai/types.ts

### Změna: Přidán `lang` field do ClientContext (řádek 12)
```
+ lang: 'cs' | 'en' | 'uk';
```
**Verdikt: ✅ SPRÁVNĚ.** Typ odpovídá `Lang` typu z `telegram-i18n.ts`. Všechny tři podporované jazyky pokryty.

**Hrozba: ŽÁDNÁ.** Čistě typová změna, neovlivňuje runtime.

---

## 3. lib/telegram-ai/context.ts

### Změna A: Default `lang: 'cs'` v initial context (řádek 23)
```
+ lang: 'cs',
```

### Změna B: `bc.language` přidáno do SELECT (řádek 31)
```
- SELECT bc.id, bc.nickname, bc.client_number, bc.total_visits, bc.trust_level, bc.is_banned
+ SELECT bc.id, bc.nickname, bc.client_number, bc.total_visits, bc.trust_level, bc.is_banned, bc.language
```

### Změna C: Lang z DB přiřazen do kontextu (řádek 81)
```
+ lang: (c.language === 'en' || c.language === 'uk') ? c.language : 'cs',
```

**Verdikt: ✅ SPRÁVNĚ.** Default je 'cs' (safe fallback). DB hodnota se čte a validuje — pokud je 'en' nebo 'uk', použije se; jinak 'cs'. Odpovídá 3-jazykovému systému.

**Hrozba: ŽÁDNÁ.** Pokud `bc.language` je NULL nebo neznámá hodnota, fallback na 'cs' je korektní.

---

## 4. lib/telegram-ai/tools.ts

### Změna: Odstraněno de/ru z language description (řádek 40)
```
- language: { type: 'string', description: 'Jazyk: cs, en, de, uk, ru' },
+ language: { type: 'string', description: 'Jazyk: cs, en, uk' },
```
**Verdikt: ✅ SPRÁVNĚ.** i18n podporuje jen cs/en/uk. de a ru neměly žádné překlady — zmínka v tool description klamala AI, které by se mohlo pokusit odpovídat německy/rusky.

**Hrozba: ŽÁDNÁ.**

---

## 5. lib/telegram-ai/system-prompt.ts

### Změny:
1. Přidáno `## Osobnost — STRUCNOST JE PRIORITA` s explicitními pravidly
2. `1-2 vety na zpravu. NIKDY vic nez 3.`
3. `Max 150 znaku na zpravu (krome tool resultu)`
4. `1 emoji max` (dřív 1-2)
5. `Odpovez v jazyce klienta (cs/en/uk)` — odstraněno de/ru
6. `NEOPISUJ co jsi udelala. Proste to udelej a rekni vysledek kratce.`
7. Format sekce: `MAX 150 znaku` (dřív 300)
8. Přidány příklady dobrých/špatných odpovědí

**Verdikt: ✅ SPRÁVNĚ.** Přímo odpovídá zadání uživatele ("musí to bejt stručné na tu rezervaci"). Příklady pomáhají AI dodržet styl. 150 znaků je agresivní limit ale vynucuje stručnost.

**Hrozba: ŽÁDNÁ.** Prompt-only změna, neovlivňuje logiku. Pokud je 150 znaků příliš málo pro některé odpovědi, AI to překročí jen u tool resultů (výjimka je v promptu).

---

## 6. lib/telegram-i18n.ts

### Změna A: `getClientLang` návratový typ `Lang | null` (řádek 52)
```
- export async function getClientLang(chatId: string): Promise<Lang> {
+ export async function getClientLang(chatId: string): Promise<Lang | null> {
```
A default fallback:
```
- return 'cs';
+ return null;
```

**Verdikt: ✅ SPRÁVNĚ.** Umožňuje rozlišit "klient nemá preferenci" (null) od "klient chce česky" ('cs'). Volající kód v telegram-bot.ts pak rozhoduje: `dbLang ?? detectLanguage(...)`.

### Změna B: 4 nové i18n klíče ve všech 3 jazycích
- `flow.week_overview`: "Tento týden" / "This week" / "Цього тижня"
- `shift.morning`: "Dopoledne" / "Morning" / "Ранок"
- `shift.afternoon`: "Odpoledne" / "Afternoon" / "Після обіду"
- `error.no_slots_day`: "Na {date} bohužel nikdo nemá volný termín." / EN / UK

**Verdikt: ✅ SPRÁVNĚ.** Všechny klíče přítomny ve všech 3 jazycích. Placeholder `{date}` je korektně substituován v `t()` funkci (řádek 16-19). Klíče odpovídají novému weekly menu v booking-flow.ts.

**Hrozba: ŽÁDNÁ.**

---

## 7. lib/telegram-bot.ts

### Změna: Language detection respektuje DB preferenci
```
BYLO:
let lang: Lang = await getClientLang(chatId);
const detected = detectLanguage(langCode, text);
if (detected !== lang) {
  lang = detected;
  updateClientLang(chatId, lang).catch(() => {});
}

JE:
const dbLang = await getClientLang(chatId);
let lang: Lang = dbLang ?? detectLanguage(langCode, text);
if (!dbLang && lang !== 'cs') {
  updateClientLang(chatId, lang).catch(() => {});
}
```

**Verdikt: ✅ SPRÁVNĚ.** Starý kód přepisoval DB preferenci VŽDY — pokud klient napsal anglické slovo, přepnul se do EN. Nový kód: DB preference vítězí; detection se volá JEN pro nové klienty (dbLang === null). Update se dělá jen pokud nový klient + jazyk není 'cs'.

### Změna: Callback language fallback
```
- const cbLang: Lang = await getClientLang(chatId);
+ const cbLang: Lang = await getClientLang(chatId) ?? 'cs';
```

**Verdikt: ✅ SPRÁVNĚ.** Nutné kvůli změně návratového typu na `Lang | null`. Fallback na 'cs' je korektní.

**Hrozba: ŽÁDNÁ.**

---

## 8. lib/telegram-ai/booking-flow.ts (NEJVĚTŠÍ ZMĚNA)

### Změna A: Import cleanup
```
- import { sendPhoto, sendPhotoBuffer } from '../telegram';
- import { generateGirlsComposite } from './girls-composite';
+ (odstraněno — už se nepoužívá)
+ import { hashForSearch } from '../crypto'; (přidáno)
```

**Verdikt: ✅ SPRÁVNĚ.** Ověřeno: `sendPhoto`, `sendPhotoBuffer`, `generateGirlsComposite` se v booking-flow.ts již nikde nevolají. `hashForSearch` je potřeba pro P0-2 fix.

### Změna B: `showAvailableGirlsMenu` kompletní přepis (řádky 1121-1230)

**STARÉ chování:**
- Scanoval 7 dnů, sbíral dívky do mapy
- Generoval composite image (kruhové fotky)
- Posílal fotku + inline buttons s dívkami
- Nefiltroval plně zarezervované dívky

**NOVÉ chování:**
- Scanuje od dneška do neděle (konec týdne)
- Pro každý den kontroluje `getAvailableSlots()` — filtruje plně zarezervované
- Posílá TEXT summary (ne fotku) s přehledem týdne
- Inline buttons: jeden per den → klik na den ukáže detail
- Detail dne: rozděleno na Dopoledne/Odpoledne, girl buttons s `bk_girl_date:{girlId}:{date}`

**Verdikt: ✅ SPRÁVNĚ funkčně.** Weekly overview je lepší UX — klient vidí celý týden místo jen jednoho dne.

**⚠️ POTENCIÁLNÍ PROBLÉM — Performance:**
Pro každou dívku každého dne se volá `getAvailableSlots()`. Pokud je 5 dívek × 7 dní = 35 DB dotazů. V `handleDayDetailCallback` se to volá znovu. Toto ale není regrese — starý kód nevolal slot check vůbec (zobrazoval i plně zarezervované), takže filtrování je vylepšení za cenu výkonu.

**⚠️ DROBNOST:** Starý kód zobrazoval fotky dívek (composite image). Nový kód posílá pouze text + tlačítka. Fotky dívek klient uvidí až po výběru (v booking flow). Jde o **záměrnou designovou změnu** — odstraněn import `generateGirlsComposite`.

### Změna C: Nové callback handlery v `handleBookingCallback` (řádky 1438-1468)

Přidáno 3 nové callbacks:
1. `bk_day:{YYYY-MM-DD}` → `handleDayDetailCallback` ✅
2. `bk_girl_date:{girlId}:{date}` → `handleDateSelectedCallback` (přeskočí date selection) ✅
3. `bk_week_menu` → `showAvailableGirlsMenu` (tlačítko zpět) ✅

**Verdikt: ✅ SPRÁVNĚ.** Callback handling je kompletní. `handleDateSelectedCallback` existuje (řádek 1308) a přijímá (chatId, girlId, date, lang). `btn.back` klíč existuje ve všech 3 jazycích.

### Změna D: `handlePendingRegistration` kompletní registrace (P0-2)

Přidáno:
- `telegram_id_encrypted` + `telegram_id_hmac` v booking_clients INSERT ✅
- `telegram_users` INSERT s encrypted/HMAC poli ✅
- `client_contacts` INSERT s `safeEncrypt(chatId)` ✅
- `result.lastInsertRowid` pro `clientId` ✅

**Verdikt: ✅ SPRÁVNĚ.** Teď vytváří kompletní záznamy shodné s `handleRegisterNewClient` v tool-handlers.ts.

**⚠️ DROBNÁ NEKONZISTENCE (z QA reportu):** `client_contacts` INSERT v booking-flow.ts nemá `telegram_username` sloupec (5 sloupců), zatímco tool-handlers.ts má 6 sloupců (včetně username). Username bude NULL. QA toto identifikoval a označil jako nekritické — username se doplní asynchronně v context.ts:62-68.

**Hrozba: ŽÁDNÁ kritická.** Registrace je kompletní, šifrování správné.

### Změna E: `startBookingFlow` volání s lang (řádek 1421)
```
await startBookingFlow(chatId, ctx, girlId, date, lang);
```
**Verdikt: ✅ SPRÁVNĚ.** Po registraci pokračuje booking flow se správným jazykem.

---

## Celkové shrnutí

### ✅ BEZPEČNÉ ZMĚNY (žádné riziko):
| Soubor | Změna | Riziko |
|--------|-------|--------|
| tool-handlers.ts | safeEncrypt + lang | ŽÁDNÉ |
| types.ts | lang field | ŽÁDNÉ |
| context.ts | lang z DB | ŽÁDNÉ |
| tools.ts | de/ru removal | ŽÁDNÉ |
| system-prompt.ts | stručnější prompt | ŽÁDNÉ |
| telegram-i18n.ts | null return + nové klíče | ŽÁDNÉ |
| telegram-bot.ts | DB preference wins | ŽÁDNÉ |

### ⚠️ ZMĚNY VYŽADUJÍCÍ POZORNOST:
| Soubor | Změna | Pozornost |
|--------|-------|-----------|
| booking-flow.ts | Weekly menu přepis | Fotky dívek se už neposílají v přehledu |
| booking-flow.ts | getAvailableSlots per girl/day | Performance (až 35 DB dotazů) |
| booking-flow.ts | client_contacts bez username | Nekritická nekonzistence |

### ❌ CHYBĚJÍCÍ ZMĚNY (z auditu neprovedeno):
| Issue | Popis | Závažnost |
|-------|-------|-----------|
| P1-4 | `handleAIMessage` se nevolá pro textové zprávy | ⚠️ VYSOKÁ — viz předchozí validace |

---

## Závěr

**Všechny provedené změny jsou korektní a nerozebíjejí existující funkčnost.** Žádná změna neodstraňuje něco co by neměla — odstraněné importy (`sendPhoto`, `sendPhotoBuffer`, `generateGirlsComposite`) se již nepoužívají.

Jediný otevřený bod zůstává P1-4 (textové zprávy nejdou k AI handleru) — identifikováno v předchozí validaci, čeká na rozhodnutí uživatele.

---

**Evžen THE KING — full audit hotový.**
