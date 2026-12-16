# Chrome Test Report — Klientský profil (Task #6)
**Datum:** 2026-12-01  
**Tester:** TEST-CHROME  
**Prostředí:** Produkce — lovelygirls.cz/booking (stará verze, nové změny nejsou pushnuty)  
**URL testovány:** /booking/clients/395, /booking/clients/13, /booking/clients?filter=banned

---

## 1. Login

| | |
|---|---|
| URL | lovelygirls.cz/booking (redirect z /booking/login → /booking) |
| Stav | OK — login stránka se načte, formulář funkční |
| Účet | testchrome@hairland.cz / Test123! |
| Pozn. | První pokus na /booking/login → 404. Správná URL je /booking. |

---

## 2. Trust Score zobrazení (klient LG-395, Cizinec140301)

**Stav: FUNGUJE (stará implementace)**

Přítomné elementy:
- `.mc-meter-card` × 2 (Duveryhodnost + Spolehlivost)
- `.mc-meter-track` + `.mc-meter-fill` s inline width% a barevným gradientem
- `.mc-meter-steps` s `.mc-meter-dot active` pro milestone body (Novy/Overeny/Staly/VIP)
- `.mc-meter-labels` s titulky a tooltip popisky

**Detail:**
- Duveryhodnost: hodnota "Staly", fill 75%, barva `#4ade80` (zelená), 3/4 dots active
- Spolehlivost: hodnota "100%", fill 100%, sub text "2 navstev / 0 no-show"

**ROZDÍL od specifikace:** Trust score zobrazuje kategorii (Staly/Novy/VIP), NE číselné skóre X/200. Threshold marker `/200` a číselný display chybí — to je nová funkcionalita která ještě není na produkci.

---

## 3. Girl Notes (sekce "Poznámky od dívek")

**Stav: NOVÉ FUNKCE NEJSOU NA PRODUKCI**

V DOM nalezeno:
- Sekce "INTERNI POZNAMKY" (admin poznámky) — přítomna, funkční
- Klient LG-13 (banned): poznámky viditelné — "Když jsem mu zavolal tvrdil..."
- Klient LG-395: "Zadne poznamky" + tlačítko "Upravit poznamky"

Girl notes (per-dívka poznámky) v DOM nenalezeny — nová implementace z Task #3 ještě není pushnutá.

---

## 4. Historie rezervací

**Stav: ZOBRAZUJE "Zatím žádné rezervace" u testovaných klientů**

- Klient LG-395 (2 návštěvy v metru) → "Zatim zadne rezervace."
- Klient LG-13 (banned, 0 návštěv) → "Zatim zadne rezervace."

**Poznámka:** Počítadlo "2 NAVSTEVY" v hero sekcí nepochází z tabulky rezervací v `/booking/clients/[id]` stránce. Cancelled reason a no-show červený badge nebylo možné otestovat bez rezervací v historii.

---

## 5. Klientský seznam — BANOVANY badge

**Stav: FUNGUJE**

- Filter "Neduveryh." → URL `/booking/clients?filter=banned` 
- Zobrazuje klienty s badge `.cl-badge.cl-badge-banned` text "BANOVANY"
- Avatar má třídu `.cl-avatar.banned`
- Testováno na klientu Import-13 (LG-13)

**POZNÁMKA:** Badge je "BANOVANY" (banned), NE "BLOCK". Zadání hovořilo o BLOCK badge pro trust < 40 — tato funkcionalita (automatický BLOCK podle skóre) není na produkci.

---

## 6. Mobilní test (375px šířka)

**Stav: OK — žádné vizuální rozbití**

| Test | Výsledek |
|---|---|
| Horizontální overflow | NE (scrollWidth = clientWidth = 375px) |
| Sidebar na mobilu | Schována (display:none) |
| Hamburger menu | `.sf-hamburger` label přítomen, 32×32px |
| Hlavní obsah | Viditelný |
| `.mc-hero` karta | 359×152px — OK |
| `.mc-meter-card` | 327×102px a 327×88px — OK |
| `.mc-meter-fill` | Správné rozměry (73.25px pro 25%, 293px pro 100%) |

Mobilní layout se nezlomil. Bottom navigation bar přítomný (📊 Dnes, ⚡ Rychlá, 📅 Kalendář, 👤 Klienti, ⚙️ Více).

---

## Souhrn

| Testovaná funkce | Stav |
|---|---|
| Login stránka | OK |
| Trust score meter (vizuál) | OK — funguje, ale bez číselného X/200 |
| Spolehlivost meter | OK |
| Admin interní poznámky | OK |
| Girl notes (per-dívka) | NENALEZENO — nová funkce zatím na produkci není |
| Historie rezervací | PRÁZDNÁ u testovaných klientů |
| Cancel reason v historii | NETESTOVATELNÉ (žádné rezervace) |
| No-show červený badge | NETESTOVATELNÉ (žádné rezervace) |
| BLOCK/BANOVANY badge v seznamu | OK — badge "BANOVANY" přítomen |
| Mobilní zobrazení 375px | OK — žádné rozbití |

---

## Bugs / Issues

1. **BUG-MINOR:** `/booking/login` vrací 404 — správná URL je `/booking`. Login redirect nefunguje.
2. **INFO:** Číselné trust score X/200 a threshold marker — nová funkcionalita z Task #2, zatím nepushnutá na produkci.
3. **INFO:** Girl notes sekce — nová funkcionalita z Task #3, zatím nepushnutá na produkci.
4. **OTÁZKA:** Klient 395 má "2 navstev" v hero metru ale 0 rezervací v historii — může jít o data z importu bez záznamu v booking tabulce.
