# EVZEN Review: Waitlist + Cancel Notify + Bug Fix

**Datum:** 2026-10-15
**Soubory:** `lib/telegram-ai/booking-flow.ts`, `lib/telegram-i18n.ts`

---

## Kontrola proti DOSLOVNEMU zadani uzivatele

### 1. "SARA NENI TENTO TYDEN V ROZVRHU TYVOLE"

**Pozadavek:** Bot nesmi ukazovat divky bez smen tento tyden.

**Kontrola `showAvailableGirlsMenu` (radky 1117-1224):**
- Skenuje 7 dni dopredu (radek 1130: `for (let i = 0; i < 7; i++)`)
- Pouziva `getCalendarGirls(dateStr)` pro kazdy den
- Filtruje `if (!girl.isWorking || !girl.shiftStart || !girl.shiftEnd) continue;` (radek 1136)
- Do mapy `girlShifts` se dostanou POUZE divky s aktivnimi smenami
- Pokud mapa prazdna: `flow.no_girls_today` (radek 1158)
- Pokud divka nema `photoUrl`, preskoci se (radek 1182)

**VYSLEDEK: SPLNENO.** Divka bez smen se v menu nezobrazi.

---

### 2. "TO MUSI MIT NEJAKY VZHLED A SYSTEM KURVA"

**Pozadavek:** Profesionalni vzhled: fotka + rozvrh + tlacitko.

**Kontrola `showAvailableGirlsMenu` (radky 1178-1219):**
- Kazda divka = `sendPhoto` s fotkou (radek 1209)
- Caption obsahuje:
  - Jmeno boldem `<b>${info.name}</b>` (radek 1187)
  - Vek: `${t(lang, 'caption.age', { age })}` (radek 1189)
  - Rating: hvezdicky `${extra.rating}/5` + pocet recenzi (radky 1191-1192)
  - Escort badge pokud relevantni (radek 1196)
  - Rozvrh: kazda smena na novem radku s ikonou `${shift.label} ${shift.start}-${shift.end}` (radky 1201-1203)
  - Lokace pokud neni escort (radek 1204-1206)
- Inline keyboard s tlacitkem `btn.book` = "Rezervovat" (radek 1213)

**VYSLEDEK: SPLNENO.** Kazda divka = karta s fotkou, rozvrhem tydne, a tlacitkem "Rezervovat".

---

### 3. "on chce zrusit rezervaci treba hodinu po tom co si ji udela"

**Pozadavek:** Klient musi mit cancel tlacitko po vytvoreni rezervace.

**Kontrola `handleConfirm` (radky 732-752):**
- **Pending booking** (radek 732-742): Inline keyboard obsahuje DVE tlacitka:
  - `btn.confirm_arrival` = "Potvrzuji prichod" (callback `bk_remind_ok:{bookingId}`)
  - `btn.cancel_booking` = "Rusim" (callback `bk_remind_cancel:{bookingId}`)
- **Confirmed booking** (radky 744-751): Inline keyboard obsahuje:
  - `btn.cancel_booking` = "Rusim" (callback `bk_remind_cancel:{bookingId}`)

**Kontrola `handleClientCancel` (radky 1644-1731):**
- Overuje ze booking patri klientovi (`bc.telegram_id = ?`)
- Akceptuje cancel pro `pending` i `confirmed` bookings (radek 1662)
- Nastavi status `cancelled_client`, release slot_lock, posle potvrzeni

**VYSLEDEK: SPLNENO.** Cancel tlacitko je pritomne u obou typu bookingu (pending i confirmed) ihned po vytvoreni.

---

### 4. "aby se zrusila co nejdrive a nabidla se nekomu jinemu kdo projevi zajem ten den o rezervaci k te slecne"

**Pozadavek:** Po cancelu notify zajemcum z booking_interest.

**Kontrola `handleClientCancel` (radky 1693-1731):**
- Po uspesnem cancelu hledá zajemce:
  ```sql
  SELECT DISTINCT bi.telegram_chat_id, bc.language
  FROM booking_interest bi
  LEFT JOIN booking_clients bc ON bc.telegram_id = bi.telegram_chat_id
  WHERE bi.girl_id = ? AND bi.date = ?
    AND bi.telegram_chat_id != ?
    AND bi.created_at > datetime('now', '-7 days')
  ```
- Filtruje VEN klienta ktery canceloval (`bi.telegram_chat_id != ?`)
- Posle kazdemu zajemci zpravu s detaily uvolneneho slotu (radky 1715-1722):
  - `cron.freed_slot` = "Uvolnil se termin!"
  - Jmeno divky, cas, datum
  - `cron.freed_slot_cta` = "Chces rezervovat? Napis mi"
- Po notifikaci maze zaznamy: `DELETE FROM booking_interest WHERE girl_id = ? AND date = ?` (radky 1726-1729)
- Cely blok obaleny try/catch — cancel sam o sobe uspeje i kdyz notifikace selze (radek 1730)

**Kontrola cron (booking-confirmations/route.ts):**
- Cron taky notifikuje zajemce pri expiraci nepotvrzenych bookingu (radky 190-219) — duplicitni logika, OK

**VYSLEDEK: SPLNENO.** Zajemci z booking_interest jsou notifikovani okamzite po cancelu.

---

### 5. "zmackne teda to dostat upozorneni nebo jak to bylo"

**Pozadavek:** Tlacitko "Upozornit me" kdyz nejsou volne sloty.

**Kontrola — tlacitko `btn.notify_me` v kodu:**

| Misto | Radek | Situace | Tlacitko |
|-------|-------|---------|----------|
| `startBookingFlow` | 141-148 | `slotsCheck.length === 0` | `bk_interest:{girlId}:{date}` |
| `showDurationSelection` (new client, no slots) | 207-213 | slots po auto-select 60min = 0 | `bk_interest:{girlId}:{date}` |
| `showDurationSelection` (filtered=0) | 229-237 | `filteredDurations.length === 0` | `bk_interest:{girlId}:{date}` |
| `showDurationSelection` (single dur, no slots) | 248-257 | jediny duration, slots = 0 | `bk_interest:{girlId}:{date}` |
| `offerSlot` (no more) | 308-316 | `index >= slots.length` | `bk_interest:{girlId}:{date}` |
| `bk_dur` handler | 1534-1541 | slots po vyberu duration = 0 | `bk_interest:{girlId}:{date}` |

**Kontrola `handleInterestRegistration` (radky 1737-1770):**
- Deduplikace: kontroluje existujici zaznam (radek 1744-1751)
- Pokud existuje: `flow.interest_already` = "Uz te mame v seznamu."
- INSERT do `booking_interest` (radek 1763-1766)
- Potvrzeni: `flow.interest_registered` = "Upozornime te, az se uvolni termin u {name} na {date}."

**Kontrola callback routeru (radky 1418-1427):**
- `bk_interest:{girlId}:{date}` je zaregistrovany v `handleBookingCallback`

**Kontrola i18n:**
- `btn.notify_me`: cs="Upozornit me", en="Notify me", uk="Сповiстити мене" — vsechny 3 jazyky OK
- `flow.interest_registered`: vsechny 3 jazyky OK
- `flow.interest_already`: vsechny 3 jazyky OK
- `flow.slot_freed_cancel`: vsechny 3 jazyky OK

**VYSLEDEK: SPLNENO.** "Upozornit me" tlacitko se zobrazuje vsude kde dojdou sloty (6 mist v kodu).

---

## Latentni bug fix: awaiting_name

**Kontrola `handleDateSelectedCallback` (radky 1291-1320):**
- Pro neregistrovaneho klienta generuje `sessionId` (radek 1302): `reg_${Date.now()}_...`
- INSERT do `booking_drafts` vcetne `session_id` (radek 1304-1308)
- Step = `'awaiting_name'`

**Kontrola `handlePendingRegistration` (radky 1326-1386):**
- Hleda drafty ve stepu `awaiting_name`
- Po registraci expiruje draft a pokracuje s booking flow

**VYSLEDEK: Bug opraveny** — sessionId se generuje pred insertem.

---

## CELKOVY VERDIKT

# SCHVALENO

Vsech 5 bodu ze zadani je implementovano spravne:
1. Divky bez smen se neukazuji
2. Fotka + rozvrh + tlacitko Rezervovat
3. Cancel tlacitko u pending i confirmed bookingu
4. Waitlist notifikace pri cancelu
5. "Upozornit me" tlacitko kdyz dojdou sloty

Zadne chybejici funkce, zadne nesrovnalosti se zadanim.
