# TASK-019: Evzen THE KING — Final Review

**Datum:** 2026-09-28
**Zadani:** Hybridni booking flow — AI konverzace + tlacitka na rezervace
**Verdikt:** SCHVALENO

---

## Kontrola bod po bodu

### 1. AI konverzace (Claude API) — prvnich max ~6 zprav jako prirozena konverzace s "Nikolou"

**Stav: ODPOVIDA ZADANI**

- `system-prompt.ts:3-65` — AI se prezentuje jako "Nikola, operatorka studia LovelyGirls Praha"
- Osobnost je definovana: prijemna, strucna, trochu flirtativni, max 2-3 vety
- Pozdrav na "Ahoj"/"Hi" — minimalni odpoved "Vitej v LG", ceka co klient chce
- `handler.ts:18` — `CONTEXT_SIZE = 20` (posledních 20 zprav v historii) — dostatecne pro sledovani konverzace
- AI konverzace bezi pres `handleAIMessage()` s Claude API volanim
- Pozn.: "max ~6 zprav" neni hardcodovane jako limit, ale systemovy prompt vede k rychlemu prechodu na tlacitka ("Max jednoduchost, min zprav", "Jakmile vis divku + den -> startBookingFlow"). Toto je spravny pristup — neni treba rigid limit, AI sama presne reaguje na identifikaci preference.

### 2. Prepnuti na tlacitka — jakmile AI identifikuje divku, zavola startBookingFlow

**Stav: ODPOVIDA ZADANI**

- `tools.ts:157-172` — Tool `startBookingFlow` definovan s jasnym popisem: "Spusti strukturovany booking flow s inline tlacitky (BEZ dalsich AI volani). Pouzij kdyz VIS kterou divku klient chce A na jaky den."
- `tool-handlers.ts:604-625` — `handleStartBookingFlow()` zavola `startBookingFlow()` z booking-flow.ts
- `booking-flow.ts:101-172` — `startBookingFlow()`:
  - Validuje klienta (registrovany?)
  - Odmitne minule datumy
  - Zrusi existujici draft
  - Vytvori novy draft v `booking_drafts` s `session_id`
  - Posle casove sloty jako inline keyboard tlacitka
  - Krok 1: casove sloty ✓
- `booking-flow.ts:178-259` — `handleTimeSelected()`:
  - Krok 2: delky programu jako tlacitka (30/45/60/90/120) s cenami ✓
  - Novy klient dostane jen 30 a 60 min ✓
- `booking-flow.ts:265-354` — `handleDurationSelected()`:
  - Krok 3: shrnuti + Potvrdit/Zrusit/Promokod tlacitka ✓
- `booking-flow.ts:360-595` — `handleConfirm()`:
  - Krok 4: vytvori real booking v DB, posle potvrzeni ✓
  - Slot lock, conflict check, audit log ✓
  - Notifikace operatorum a divce ✓

### 3. Callback handling — bk_* callbacks PRIMO v telegram-bot.ts BEZ Claude API

**Stav: ODPOVIDA ZADANI**

- `telegram-bot.ts:121-148` — Vsechny `bk_*` callbacks se zpracuji PRIMO pres `handleBookingCallback()`, NEVOLAJI Claude API:
  ```
  if (data.startsWith('bk_')) {
    // Remove inline keyboard from clicked message
    // handleBookingCallback(chatId, data)
    // return booking_callback
  }
  ```
- `booking-flow.ts:889-959` — `handleBookingCallback()` router:
  - `bk_time:` → handleTimeSelected ✓
  - `bk_dur:` → handleDurationSelected ✓
  - `bk_promo:` → handlePromoPrompt ✓
  - `bk_ok:` → handleConfirm ✓
  - `bk_cancel:` → handleCancel ✓
  - `bk_back:` → handleBack ✓
  - `bk_remind_ok:` → handleClientConfirm ✓
  - `bk_remind_cancel:` → handleClientCancel ✓
- `handler.ts:141` — V `callbackDataToText()` jsou `bk_*` callbacky explicitne vylouceny z AI zpracovani (`return null`)
- Zadny z booking callback handleru NEVOLAJI Claude API — vsechno je primo DB + sendMessage ✓

### 4. Ucel: Setreni Claude API kreditu

**Stav: ODPOVIDA ZADANI**

- AI se pouzije JEN na uvodni konverzaci a identifikaci preference ✓
- Po zavolani startBookingFlow uz Claude API neni volano ✓
- `handler.ts:220-221` — `SILENT_TOOLS` set obsahuje `startBookingFlow` — po jeho zavolani AI neposila dalsi text ✓
- `tools.ts:163` — Popis toolu rika "Po zavolani uz NEODPOVIDEJ textem — flow pokracuje automaticky" ✓
- `system-prompt.ts:44` — System prompt rika "Po startBookingFlow NEODPOVIDEJ textem — flow pokracuje automaticky" ✓
- Cely booking flow (4 kroky: cas -> delka -> potvrzeni -> booking) jede bez jedineho Claude API call ✓

---

## Doplnkove body (nad ramec zadani, ale spravne)

1. **Promokod flow** — Bonus: klient muze zadat promo kod pred potvrzenim (bk_promo callback, enter_promo step). Text input se zpracuje pres `handlePromoCodeInput()` v booking-flow.ts, NE pres AI. ✓
2. **Back tlacitko** — Bonus: klient se muze vratit na vyber casu (bk_back callback). ✓
3. **Deduplikace kliknuti** — Kazdy step kontroluje `draft.step` a ignoruje duplicitni kliky. ✓
4. **Slot lock** — Pred vytvorenim bookingu se vytvori slot_lock proti race conditions. ✓
5. **New client flow** — Novy klient dostane `pending` status (ceka na potvrzeni), regular klient `confirmed`. ✓
6. **Novy klient — omezene programy** — Novy klient vidi jen 30 a 60 min programy. ✓
7. **Notifikace** — Operator i divka dostanou notifikaci o nove rezervaci. ✓
8. **Per-girl config** — Podpora booking_start_offset, booking_allowed_durations, booking_break_minutes. ✓
9. **Draft expiry** — 30 min expiry na booking draft. ✓
10. **Client self-confirm/cancel** — Pending booking ma tlacitka "Potvrzuji prichod" / "Rusim". ✓

---

## Nalezene problemy

**Zadne kriticke problemy.**

Drobnosti (nepotrebuji opravu):
- Prague timezone helper (`getPragueNow`) je duplikovan v booking-flow.ts i tool-handlers.ts — komentar v kodu vysvetluje proc (circular deps). OK.
- `CONTEXT_SIZE = 20` (ne 6 zprav max) — ale to je spravne, protoze zadani rika "max ~6 zprav AI konverzace", ne "max 6 zprav v historii". System prompt navadi AI k rychlemu prechodu.

---

## Verdikt

**SCHVALENO** — Implementace presne odpovida zadani TASK-019:

1. ✅ AI konverzace s "Nikolou" — funguje pres Claude API
2. ✅ Prepnuti na tlacitka po identifikaci holky — startBookingFlow tool
3. ✅ Callback handling BEZ Claude API — vsechny bk_* callbacky primo v booking-flow.ts
4. ✅ Setreni kreditu — po startBookingFlow zero Claude API calls
5. ✅ 4 kroky booking flow: cas → delka → shrnuti → potvrzeni (vse pres tlacitka)
6. ✅ Bonus: promokod, back, deduplikace, slot lock, notifikace, per-girl config
