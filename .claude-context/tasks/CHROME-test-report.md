# CHROME TEST REPORT — Manager view + Location badges
**Datum:** 2026-09-20  
**Tester:** test-chrome (Playwright headed Chrome)  
**Login:** testchrome@hairland.cz / Test123! (role: MANAŽERKA)  
**Viewport:** 390×844 mobile

---

## VÝSLEDKY

### 1. Login ✓ PASS
- Přihlášení jako testchrome@hairland.cz proběhlo úspěšně
- Redirect na `/booking/dashboard`
- Header ukazuje "testchrome · MANAŽERKA"

---

### 2. Dashboard — sekce "Dnešní přehled" ✓ PASS
- Sekce **"Dnes"** je PRVNÍ věc pod H1 "Dashboard"
- Zobrazuje 3 dnešní rezervace (testovací data):
  - 10:00 Sara · TestKli... · **Nové Město, Praha 2** (modrý badge)
  - 11:00 Elizabeth · TestK... · **Žižkov, Praha 3** (modrý badge)
  - 14:00 Luna · TestKlient · **Anděl, Praha 5** (modrý badge)
- Celkem 12 location badges na dashboardu (dnešní + čekající + poslední rezervace)
- Barva badgů: `rgb(96, 165, 250)` modrá ✓

---

### 3. Bottom nav — "Dnes" první ✓ PASS
Pořadí položek:
1. 📊 **Dnes** → /booking/dashboard ← PRVNÍ ✓
2. ⚡ Rychlá → /booking/quick
3. 📅 Kalendář → /booking/calendar
4. 👤 Klienti → /booking/clients
5. 🕑 Směny → /booking/schedule

---

### 4. Calendar day view — lokace badge ✓ PASS
- 3 modré badges v header slečen (třídy `cal-wg-girl-loc`)
- Text: "Nové Město, Praha 2"
- Barva: `rgb(96, 165, 250)` ✓
- Booking bloky v denním sloupci badge neobsahují (pouze girl header)

---

### 5. Calendar week view — pod jménem slečny ✓ PASS
- Výchozí pohled je "Týden"
- 3 modré badges pod jmény: Natalie, Nika, Rebeca — "Nové Město, Praha 2"
- Badges viditelné ve sloupci dívky vlevo

---

### 6. Calendar mobile list ✓ PASS
- URL: /booking/calendar?view=list
- 3 modré badges přítomny

---

### 7. Quick booking — girl pills ✗ CHYBÍ
- Stránka `/booking/quick` zobrazuje pouze výběr dne (krok 1)
- V kroku 1 NEJSOU zobrazeny dívky ani lokace badges
- Lokace badge u girl pills v quick booking **NENÍ viditelná**

---

### 8. Booking detail overlay ✓ PASS
- Kliknutí na rezervaci Sara otevřelo detail overlay
- Badge **"Nové Město, Praha 2"** viditelný hned za cenou: "60 min / 2 500 Kč · Nové Město, Praha 2"
- CSS třída: `bdo-loc-badge`, barva: `rgb(96, 165, 250)` ✓

---

## SOUHRN

| Test | Status |
|------|--------|
| Login jako manager | ✓ PASS |
| Dashboard — Dnes sekce první | ✓ PASS |
| Bottom nav — Dnes první | ✓ PASS |
| Lokace badge — dashboard (dnešní) | ✓ PASS |
| Lokace badge — dashboard (čekající) | ✓ PASS |
| Lokace badge — dashboard (poslední) | ✓ PASS |
| Lokace badge — calendar day view | ✓ PASS |
| Lokace badge — calendar week view | ✓ PASS |
| Lokace badge — calendar mobile list | ✓ PASS |
| Lokace badge — quick booking girl pills | ✗ CHYBÍ |
| Lokace badge — booking detail overlay | ✓ PASS |

**10/11 testů PASS. 1 problém: quick booking krok 1 nezobrazuje girl pills s lokací.**
