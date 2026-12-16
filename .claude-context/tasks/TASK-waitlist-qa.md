# QA Report: Waitlist + Cancel Notify + Bug Fix

**Datum:** 2026-10-15
**Task:** #3
**Kontrolor:** kontrolor agent
**Výsledek: PASS**

---

## 1. Build Check (npx tsc --noEmit)

**Výsledek: PASS**

Jediné errory (3x `TS18047`) jsou v `e2e/tests/full-test.spec.ts` — pre-existující problém nesouvisející s naší implementací. Produkční kód (`lib/`, `app/`) je bez chyb.

---

## 2. Simplify — zbytečná složitost, duplicity

**Výsledek: PASS — žádné problémy**

### DB migrace (lib/db.ts)
- Migrace `booking_drafts_awaiting_name` (řádky 750–788) je správná.
- Dvojitá ochrana: kontroluje `_migrations` tabulku + `tableDef2.includes("'awaiting_name'")` — robustní, ne zbytečná.
- Předchozí migrace (řádky 704–748) už `awaiting_name` přidala do `booking_drafts_new`, takže nová migrace správně přeskočí pokud je `awaiting_name` již v TABLE SQL.

### handleInterestRegistration (booking-flow.ts:1737)
- Čistá funkce, deduplikace SELECT + INSERT + sendMessage — žádná duplicita.
- Správně oddělená od `handleClientCancel`.

### handleClientCancel (booking-flow.ts:1644)
- SELECT byl rozšířen o `b.girl_id, b.date, b.start_time, b.end_time, g.name AS girl_name` — JOIN girls přidán.
- Notify blok (řádky 1693–1730) je v try/catch, chyby jsou silent — správně.
- `sendMessage` (bez await) + `.catch(() => {})` — notifikace jsou fire-and-forget, správný pattern.

### Tlačítka "Upozornit me" — 5 míst:
- Řádek 145: `startBookingFlow` — žádné sloty celkem
- Řádek 210: `showDurationSelection` — nový klient, 0 slotů pro auto-dur
- Řádky 232 + 252: `showDurationSelection` — 0 durations / 1 duration ale 0 slotů
- Řádek 311: `offerSlot` — index >= slots.length
- Plán říkal "4× místa" — implementováno 5 míst (řádky 145, 210, 232, 252, 311). Místo u `handleGirlSelectedCallback` (dates.length === 0) přidáno NENÍ — ale to záměrně: tam nemáme konkrétní `date`, pouze `girlId`, takže `bk_interest:{girlId}:???` by byl neplatný. Správné rozhodnutí.

### i18n (telegram-i18n.ts)
- Všechny 4 klíče přidány ve 3 jazycích: `btn.notify_me`, `flow.interest_registered`, `flow.interest_already`, `flow.slot_freed_cancel`.
- `flow.slot_freed_cancel` je přidán ale NEPOUŽÍVÁ se v kódu (cancel notifikace používá `cron.freed_slot`). Není chyba — cron.freed_slot je silnější verze s `<b>`. Ale klíč je mrtvý kód.

---

## 3. Debug — runtime problémy a edge cases

**Výsledek: PASS — 1 minor poznámka**

### handleDateSelectedCallback (booking-flow.ts:1302)
- `session_id` generován jako `reg_${Date.now()}_${randomPart}` — UNIQUE constraint splněn.
- `client_id` vynechán (NULL) — tabulka to dovoluje (`client_id INTEGER` bez NOT NULL).
- Správně.

### bk_interest callback (booking-flow.ts:1419)
- `parts.length >= 3` — ochrana před malformed callback_data.
- `girlId = parseInt(parts[1], 10)` — správně.
- `date = parts[2]` — bez validace formátu, ale callback_data generuje vždy `YYYY-MM-DD` (z `bk_interest:${girlId}:${date}` kde `date` je z `formatDate`/`dateStr`).

### Race condition (cancel + cron):
- Plan identifikoval: pokud cron expiruje booking ve stejný čas jako client cancel → oba notifikují a pak DELETE booking_interest.
- Implementace: cancel dělá `DELETE FROM booking_interest WHERE girl_id = ? AND date = ?` — smaže po notifikaci. Pokud cron běží souběžně a přečte booking_interest před DELETE, pošle duplicitní notifikace. Přijatelné riziko, bylo zdokumentováno v plánu.

### Minor — `flow.slot_freed_cancel` nepoužitý klíč
- Přidán v i18n ale v kódu se nevyskytuje. Používá se `cron.freed_slot` (silnější, s `<b>` tagem). Nejedná se o bug, jen mrtvý i18n klíč.

---

## 4. Reverzní kontrola — plán vs. implementace

| # | Co plán říkal | Stav |
|---|--------------|------|
| 1 | DB migrace: `awaiting_name` do CHECK | ✅ Implementováno (db.ts:750-788) |
| 2 | Fix: `handleDateSelectedCallback` — pridat `session_id` | ✅ Implementováno (booking-flow.ts:1302) |
| 3 | i18n: 4 nové klíče ve 3 jazycích | ✅ Implementováno (telegram-i18n.ts) |
| 4 | Nova funkce `handleInterestRegistration` | ✅ Implementováno (booking-flow.ts:1737) |
| 5 | Callback handler `bk_interest` | ✅ Implementováno (booking-flow.ts:1419) |
| 6 | 4× "Upozornit me" tlačítko | ✅ Implementováno (5 míst — viz analýza výše) |
| 7 | Rozšířit `handleClientCancel` SELECT + notify waitlist | ✅ Implementováno (booking-flow.ts:1644) |
| 8 | `showAvailableGirlsMenu` rewrite | ✅ Hotovo, správně (booking-flow.ts:1117) |

---

## Shrnutí

**PASS** — Implementace je kompletní a odpovídá plánu bod po bodu. Build check projde (produkční kód bez TS chyb). Žádné kritické ani závažné bugy. Jediný drobný nález je mrtvý i18n klíč `flow.slot_freed_cancel` — neblokující.

### Nálezy (neblokující):
1. `flow.slot_freed_cancel` je přidán do i18n ale není používán v kódu. Lze ponechat nebo smazat.
