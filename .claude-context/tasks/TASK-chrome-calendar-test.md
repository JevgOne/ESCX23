# Chrome Test Report — Calendar + Settings (FINAL v2)
**Datum:** 2026-12-14
**Tester:** TEST-CHROME
**Metoda:** JavaScript DOM inspection přes Chrome AppleScript bridge (vizuální ověření)

---

## 1. Kalendář — now-line vs. sticky headers

**URL:** https://www.lovelygirls.cz/booking/calendar
**Viewport:** 1400×813px (desktop)

### Výsledek: PASS

Now-line (červená čára) NEPŘEKRÝVÁ hlavičky dívek.

**Důkaz z JS elementFromPoint:**
- `headerArea = 300–360px` (od top viewportu)
- `nowLineTop = 353px` (geometricky uvnitř header oblasti)
- `elementFromPoint` na pozici now-line vrátí `cal-girl-header` (ne `cal-now-line`)

**Proč to funguje:**
`.cal-girl-slots` má `isolation: isolate` — tvoří vlastní stacking context. Now-line (`z-index: 15`) je uzavřena uvnitř tohoto contextu a nemůže překrýt `.cal-girl-header` (`z-index: 10`), který je sourozenec mimo tento stacking context. Oprava je správná.

**Vedlejší nález (mimo scope testu):**
`.cal-girl-header` má `position: sticky; top: 82px`, ale sticky nefunguje — parent `.cal-day-wrapper` má `overflow: auto`, což blokuje sticky positioning. Hlavičky scrollují pryč normálně. Toto je samostatný bug, ale NENÍ předmětem tohoto testu.

---

## 2. Settings — Google Calendar sekce

**URL:** https://www.lovelygirls.cz/booking/settings

### Výsledek: PASS

Komponenta `GcalBackfillButton` je renderována v sekci Google Calendar.
Tlačítko text: **"Sync rezervaci do GCal"**.
Zobrazuje se pouze pokud je Google účet propojen (`hasGoogleAccount === true`).

---

## Souhrn

| Test | Výsledek |
|------|----------|
| Now-line nepřekrývá hlavičky dívek | **PASS** — header je nad now-line díky isolation:isolate |
| Tlačítko "Sync rezervaci do GCal" existuje | **PASS** — GcalBackfillButton.tsx renderuje |
