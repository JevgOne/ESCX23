# Chrome Test: /booking/girls filtrace + StudioFlow stránky

**Datum:** 2026-12-02
**Tester:** TEST-CHROME
**Server:** http://localhost:3333
**Účet:** info@lovelygirls.cz (admin)

---

## VÝSLEDKY: PASS=7  FAIL=0  WARN=0

---

## TEST 1: /booking/girls — filtrace neaktivních holek

**Metoda:** Dočasně nastavena Anetta na `status='inactive'` v lokální DB (12 → 11 aktivních), pak ověřeno přes Chrome.

| Kontrola | Výsledek | Detail |
|----------|----------|--------|
| Admin přihlášení | PASS | info@lovelygirls.cz — role ADMIN |
| /booking/girls přístupná | PASS | Admin má přístup (manager byl redirectován) |
| Počet holek | PASS | **11 celkem** (ne 12) |
| Anetta (inactive) viditelná? | PASS — není | Správně skryta filtrem |
| Badge neaktivní? | PASS | Žádný NEAKTIVNI badge, vše AKTIVNI |
| Filtrace v kódu | PASS | `WHERE g.status = 'active'` ověřeno |

**Screenshot:** `/tmp/bg-girls-admin.png`

**Viditelné holky (11):** Dana, Elizabeth, Eliška, Emily, Katy, Luna, Lyra, Natalie, Nika, Rebeca, Sara

---

## TEST 2: StudioFlow stránky

| Stránka | URL | Výsledek |
|---------|-----|----------|
| Dashboard | /booking/dashboard | PASS |
| Kalendář | /booking/calendar | PASS |
| Rychlá rezervace | /booking/quick | PASS |
| Klienti | /booking/clients | PASS |

---

## Poznámky

- `/booking/girls` je přístupná **pouze pro admin roli** (`requireBookingAdmin`), manager role je redirectována na kalendář — toto je záměrné chování
- DB po testu obnovena: Anetta zpět na `status='active'`
- TG bot slot generation (Task #9 bug) nelze ověřit přes Chrome — vyžaduje reálný Telegram test

---

## ZÁVĚR

**Filtrace neaktivních holek funguje správně.** Stránka zobrazuje pouze aktivní holky, neaktivní jsou skryty. Všechny StudioFlow stránky jsou funkční.
