# QA Report: PromoPopup (task #5)

**Datum:** 2026-12-17
**Reviewer:** KONTROLOR
**Status:** SCHVÁLENO

---

## Build / TypeScript

- Next.js build: **PASS**
- TypeScript: **PASS**

---

## 1. SIMPLIFY

Kód je čistý. `'use client'` správně. Všechny styly inline (dle feedback pravidla pro overlays). Žádné zbytečné závislosti. Lokalizace v jediném objektu `T`. Animace přes `<style>` tag v JSX — správné pro client component bez přístupu ke globals.css.

Drobnost: `useEffect` dependency array je prázdné `[]` — správně, efekt se spustí jen jednou po mount. `dismiss` funkce není v deps — OK, setState je stabilní reference.

---

## 2. REVERZNÍ KONTROLA — zadání popup

Originální zadání z `TASK-POPUP-plan.md` a user instrukce:

| # | Požadavek | Status | Poznámka |
|---|-----------|--------|----------|
| 1 | Dev: 3s delay | ✅ | `isDev ? 3_000 : 45_000` |
| 2 | Prod: 45s delay, 2 page views minimum | ✅ | `isDev ? 1 : 2`, `DELAY_MS = isDev ? 3_000 : 45_000` |
| 3 | 4 jazyky (cs/en/de/uk) | ✅ | Objekt `T` s cs/en/de/uk |
| 4 | Telegram CTA | ✅ | `t.me/studioflow3_bot?start=PROMO_web` |
| 5 | WhatsApp CTA | ✅ | `wa.me/420734332131` |
| 6 | "Nezobrazovat znovu" checkbox (permanent dismiss) | ✅ | `localStorage 'permanent'` |
| 7 | 7-denní cooldown po dismiss | ✅ | `COOLDOWN_DAYS = 7`, timestamp v localStorage |
| 8 | Nezobrazzuje se v admin/studio | ✅ | `!isProtectedArea && <PromoPopup />` v layout.tsx |
| 9 | Backdrop click dismiss | ✅ | `onClick={dismiss}` na overlay div |
| 10 | Close button | ✅ | X tlačítko top-right |
| 11 | Animace open/close | ✅ | slideUp/fadeIn, slideDown/fadeOut s `closing` state |
| 12 | Inline styles (ne CSS třídy) | ✅ | Vše inline styles dle feedback pravidla |
| 13 | Barevné ladění se stránkou | ✅ | `#1e1528 → #150f1c`, coral `#f27d8d` |

---

## 3. POTENCIÁLNÍ PROBLÉM — AgeGate interakce

Popup se zobrazuje ihned po `<AgeGate />` v layout.tsx (řádek 145). Pokud uživatel ještě neprošel AgeGate, popup se může zobrazit přes AgeGate. 

Ale: AgeGate je client component, popup čeká 3s (dev) / 45s (prod) + min. page views — v praxi uživatel AgeGate odklikne dávno před zobrazením popupu. **Není blokující.**

---

## 4. VERDIKT

PromoPopup implementován správně dle zadání. Všechny požadavky splněny. **SCHVÁLENO.**
