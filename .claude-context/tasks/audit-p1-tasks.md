# Audit P1 tasků — TASK-GSC-FIX, TASK-019, TASK-020

**Datum:** 2026-11-10
**Autor:** Plánovač

---

## 1. TASK-GSC-FIX: Opravit všechny GSC problémy

### Stav: HOTOVO (implementováno + nasazeno)

**Commit:** `9afc290` (2026-10-13) — "fix: GSC 301 redirects, GirlCard stats, schedule flat layout"

### Co je hotové:

1. **next.config.ts redirecty — kompletní:**
   - Sekce A: Staré profily `/girls/:slug`, `/girls-cz/:slug`, `/profily/:slug` → nové URL
   - Sekce B: Landing stránky `/cs/landing/*` → hashtagy/divky
   - Sekce C: Blog staré URL (`/blog-cs/:slug`, `/interview-cs/:slug` → blog index)
   - Sekce D: Staré locale/structural URL (`/cz/*` → `/cs/*`, `/home` → `/`)
   - **Sekce D2 (NOVÁ):** Location aliases — vinohrady→praha-2, zizkov→praha-3, smichov→praha-5, stare-mesto→praha-2, praha-1→praha-2 × 4 locales (20 redirectů)
   - Sekce E: WordPress-era URL + OG image paths
   - Sekce F: Staré sitemaps
   - **Sekce G (NOVÁ):** Legacy Secretstory URL — generováno programaticky pro všechny locales: `/sluzby/*`, `/praktiky/*`, `/profily/*`, `/landing/*`, mrtvé hashtagy, SERVICE_SLUG mapování na nové i staré cesty
   - Celkem: ~600+ redirect pravidel

2. **removed_girl_slugs mechanismus — funkční:**
   - Tabulka `removed_girl_slugs` se vytváří v `lib/db.ts`
   - Legacy slugy (linda, samantha, bibi, jennifer, atd.) se seedují automaticky
   - Funkce `wasGirlSlugRemoved()` v `lib/queries.ts` kontroluje zda slug patřil smazané dívce
   - Profil stránka (`app/[locale]/profil/[slug]/page.tsx:195`) při 404 kontroluje tuto tabulku a redirectuje na výpis dívek
   - Při smazání dívky (`deleteGirlById`) se slug automaticky zapisuje do tabulky

3. **Sitemap — kompletní:**
   - `app/sitemap.ts` generuje dynamický sitemap s hreflang alternáty pro 4 locales
   - Obsahuje: homepage, /divky, statické stránky, profily dívek (s image sitemap), pobočky, služby, blog posty, hashtagy (13 slugů)
   - Používá `NEXT_PUBLIC_SITE_URL = https://www.lovelygirls.cz`

4. **Interview redirecty opraveny:**
   - Konkrétní interview→blog redirecty (emou→ema, naty→naty)
   - Catch-all `/interview-cs/:slug` → `/cs/blog` (blog index, ne `:slug`)
   - Catch-all `/interview/:slug` → `/blog` (blog index)

### Co potenciálně chybí:

- **GSC re-crawl validace:** Plán zmiňuje "po nasazení znovu odeslat sitemap v GSC a nechat report doběhnout". Není jasné zda uživatel provedl ruční resubmit sitemap v GSC.
- **Nové 404 od října:** Od commitu `9afc290` (13.10.) uplynul téměř měsíc. Google mohl objevit nové mrtvé URL, ale ty se nedají zjistit bez čerstvého GSC exportu.
- **303× 404 z reportu:** Plán z října identifikoval jen ~14 zbývajících 404. Většina z 303 byla starých crawlů co zmizí po recrawlu. Pokud uživatel chce jistotu, potřebuje nový GSC export.

### Verdikt: **TASK JE DOKONČENÝ** — vše implementované a nasazené. Zbývá jen monitoring v GSC.

---

## 2. TASK-019: Hybridní booking flow — AI konverzace + tlačítka

### Stav: NEFUNKČNÍ — AI konverzace je odpojená, bot je jen button-only menu

**Uživatel potvrdil: booking flow nefunguje.**

### KRITICKÝ NÁLEZ: handleAIMessage() se NIKDY NEVOLÁ

V `lib/telegram-bot.ts` je `handleAIMessage` importován (řádek 7) ale **nikdy použit**. Textový handler na řádcích 44-127 dělá toto:

```
1. Deep-link check (/start LG_, GIRL_, USER_) → return
2. Promo code check (handlePromoCodeInput) → return pokud handled
3. Registration check (handlePendingRegistration) → return pokud handled
4. showAvailableGirlsMenu(chatId, lang) → VŽDY se zavolá
5. return — KONEC, handleAIMessage se NIKDY NEZAVOLÁ
```

Komentář na řádku 114: `"// Default: show available girls menu (button-driven, no AI)"`
Komentář ve funkci `showAvailableGirlsMenu` (booking-flow.ts:1119): `"This is the MAIN entry point — called for /start and all text messages. No AI involved, pure button flow."`

**Důsledek:** Bot funguje POUZE jako button-driven menu. Klient napíše cokoliv → dostane menu s dostupnými dívkami. Žádná AI konverzace s "Nikolou", žádné rozpoznání preference, žádný automatický startBookingFlow.

### Co EXISTUJE v kódu (ale je nepoužité):

1. **AI konverzace infrastruktura — kompletní ale mrtvá:**
   - `lib/telegram-ai/handler.ts` — handleAIMessage() s Claude API voláním, tool-use loop, conversation history
   - `lib/telegram-ai/system-prompt.ts` — osobnost Nikoly, pravidla pro booking flow
   - `lib/telegram-ai/tools.ts` — 11 tools včetně startBookingFlow
   - `lib/telegram-ai/tool-handlers.ts` — handlery pro všech 11 tools

2. **Button-driven booking flow — FUNKČNÍ (to jediné co funguje):**
   - `lib/telegram-ai/booking-flow.ts` — 1400+ řádků
   - `showAvailableGirlsMenu()` — zobrazí menu s dívkami a dny
   - `handleBookingCallback()` — zpracuje bk_* callbacky (duration, slot, confirm, cancel)
   - Flow: menu → bk_girl → bk_day → bk_dur → bk_slot_yes/no → bk_ok/cancel

3. **Callback handling — FUNKČNÍ:**
   - `telegram-bot.ts:146` — `bk_*` callbacky jdou přímo na handleBookingCallback()
   - Bez Claude API, čistě button-driven

### Co CHYBÍ pro funkční hybridní flow:

1. **HLAVNÍ BUG:** V `telegram-bot.ts` řádek 114-126 — `showAvailableGirlsMenu()` nahradila `handleAIMessage()`. Potřeba buď:
   - a) Vrátit handleAIMessage() jako default handler (hybridní flow dle zadání)
   - b) Nebo definovat jasnou podmínku: kdy jde text do AI a kdy do menu

2. **Rozhodnutí potřebné od uživatele:**
   - Chce hybridní flow (AI + tlačítka) jak bylo v zadání TASK-019?
   - Nebo chce čistě button-driven flow bez AI (šetří Claude kredity)?
   - Pokud hybridní: jak rozlišit kdy použít AI a kdy menu?

### Architektura — aktuální stav vs. plán:

```
PLÁN (TASK-019):                          REALITA:
Klient píše text                          Klient píše text
    |                                          |
handleAIMessage()                         showAvailableGirlsMenu()
    |                                          |
Claude API → tools                        Zobraz menu s dívkami
    |                                          |
startBookingFlow →                        bk_girl callback →
button flow (bk_*)                        button flow (bk_*)
```

### Verdikt: **TASK NENÍ DOKONČENÝ** — kód pro AI konverzaci existuje ale je odpojený. Bot funguje pouze jako button menu. Potřeba rozhodnutí zda obnovit hybridní flow nebo ponechat button-only.

---

## 3. TASK-020: Profesionální klientské karty — multi-kanálová identita

### Stav: HOTOVO (plně implementováno)

### Co je hotové:

1. **Multi-kanálová identita — DB + tabulka `client_contacts`:**
   - `lib/db.ts:1221` — tabulka `client_contacts` (id, client_id, channel, value_encrypted, value_hmac, label, is_primary, telegram_username, verified)
   - Kanály: phone, whatsapp, telegram, email
   - Šifrování: AES-256-GCM pro hodnoty, HMAC pro vyhledávání
   - **Migrace dat:** automaticky migruje existující kontakty z booking_clients + telegram_users do client_contacts
   - P1 šifrování: telegram_username_encrypted

2. **Klientský adresář — `/booking/clients`:**
   - `app/booking/clients/page.tsx` — seznam klientů s:
     - Vyhledávání (search autocomplete)
     - Filtry: Všichni/VIP/Stálí/Noví/Nedůvěryhodní
     - Řazení: Jméno/Návštěvy/Poslední návštěva/Útrata
     - Stránkování
     - Trust badge (VIP/Stálý/Ověřený/Nový)
     - Channel ikony (TEL/WA/TG/@)
   - `app/api/booking/clients/search/route.ts` — API pro autocomplete vyhledávání

3. **Klientská karta — `/booking/clients/[id]`:**
   - `app/booking/clients/[id]/page.tsx` — detail klienta (982+ řádků, redesign v2):
     - Hero header s gradientem podle trust level
     - 4 stat karty (návštěvy, útrata, body, no-show)
     - Trust/reliability progress bary
     - Kontaktní sekce (multi-channel, šifrované s decrypt)
     - Oblíbené dívky (girlStats)
     - Historie bookingů (timeline)
     - Poznámky (ClientNotes komponenta)
     - Trust akce (ClientTrustActions — změna úrovně, ban)

4. **Deduplikace klientů:**
   - `components/booking/ClientDuplicates.tsx` — panel s potenciálními duplikáty
   - `components/booking/MergeConfirmDialog.tsx` — dialog pro merge
   - `lib/client-actions.ts:findDuplicates()` — detekce duplikátů (phone, telegram, name)
   - `lib/client-actions.ts:mergeClients()` — sloučení klientů (admin only)

5. **Deep-link propojení WA→Telegram:**
   - `lib/telegram-bot.ts:198` — handleDeepLinkActivation()
   - Klient dostane WA odkaz `t.me/studioflow3_bot?start=LG_{token}`
   - Bot propojí Telegram chat_id s existující klientskou kartou přes `deep_link_token`

6. **Kontaktní sekce s multi-channel zobrazením:**
   - `lib/client-queries.ts:getClientContacts()` — načtení všech kontaktů klienta
   - `components/booking/ContactSection.tsx` — zobrazení + správa kontaktů
   - Kanály: TEL, TG, WA, ADM, SMS

### Co chybí:

- Nic zásadního. Všechny 4 body ze zadání (multi-kanálová identita, řazení, klientská karta, deduplikace) jsou implementované.
- Admin panel na `/booking/clients` (ne `/admin/clients`) — stránky jsou v booking sekci (STUDIOFLOW), ne přímo v admin panelu. To je architektonické rozhodnutí, ne chyba.

### Verdikt: **TASK JE DOKONČENÝ** — kompletní implementace multi-kanálové identity, klientského adresáře, karet a deduplikace.

---

## Shrnutí

| Task | Stav v TASK-QUEUE | Skutečný stav | Verdikt |
|------|-------------------|---------------|---------|
| TASK-GSC-FIX | zpracovává se | Implementováno + nasazeno (commit 9afc290) | **HOTOVO** — přepsat na "hotovo" |
| TASK-019 | zpracovává se | AI handler odpojený, bot je jen button menu | **NEFUNKČNÍ** — handleAIMessage() se nikdy nevolá |
| TASK-020 | čeká | Plně implementováno (DB, UI, merge, deep-link) | **HOTOVO** — přepsat na "hotovo" |

**Doporučení:**
- TASK-GSC-FIX → přepsat na "hotovo"
- TASK-019 → ponechat "zpracovává se", potřeba opravit telegram-bot.ts (vrátit handleAIMessage nebo definovat hybridní logiku)
- TASK-020 → přepsat na "hotovo"

**TASK-019 root cause:** V `lib/telegram-bot.ts:114-126` byl `handleAIMessage()` nahrazen `showAvailableGirlsMenu()`. Import existuje (řádek 7) ale funkce se nikde nevolá. Všechny AI komponenty (handler.ts, system-prompt.ts, tools.ts, tool-handlers.ts) jsou kompletní ale mrtvý kód.
