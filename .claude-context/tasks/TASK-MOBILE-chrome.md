# Chrome Mobile Test Report — Task #5

**Date:** 2026-12-17  
**Tester:** TEST-CHROME agent  
**Server:** http://localhost:4040  
**Login:** testchrome@hairland.cz (dočasně povýšen na admin — /booking/girls vyžaduje admin roli)

---

## Přihlášení

- Login stránka: `http://localhost:4040/booking` (pozn: `/booking/login` vrací 404 — správná URL je `/booking`)
- Po přihlášení redirect na `/booking/dashboard` ✅

---

## `/booking/girls` — Testováno na všech viewportech

| Viewport | noHorizScroll | 12 řádků | Stats skryty | Sidebar offscreen | Bottom nav | Hamburger |
|----------|:---:|:---:|:---:|:---:|:---:|:---:|
| 320×481 (iPhone SE) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 375×725 (iPhone 14) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 393×765 (iPhone 14 Pro) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 414×809 (iPhone Plus) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 1280×813 (Desktop) | ✅ | ✅ | stats viditelné ✅ | sidebar onscreen (240px) ✅ | hidden ✅ | hidden ✅ |

**Detaily 320px (nejužší breakpoint):**
- `flex-wrap: wrap` na řádcích ✅
- Badge font-size: 9px (`<400px` breakpoint) ✅
- Avatar: 36×36px (`<600px` breakpoint) ✅
- Row padding: 10px 12px ✅
- Topbar title: 16px ✅
- Žádný řádek nepřetéká ✅

---

## `/cs/admin/divky/[id]` — Detail dívky (admin sekce)

Testováno na `/cs/admin/divky/20` (Sara). Login přes `/cs/admin/login` (testchrome@hairland.cz / Test123!).

| Viewport | Grid stacked (1 sloupec) | Foto šířka | Fields 1 sloupec | noHorizScroll | dt/dd overflow |
|----------|:---:|:---:|:---:|:---:|:---:|
| 320×481 (iPhone SE) | ✅ (288px 1fr) | 60% → 173px | ✅ 1fr | ✅ | ✅ |
| 375×725 (iPhone 14) | ✅ (343px 1fr) | 60% → 206px | ✅ 1fr | ✅ | ✅ |
| 414×809 (iPhone Plus) | ✅ (382px 1fr) | 60% → 229px | ✅ 1fr | ✅ | ✅ |
| 1280×813 (Desktop) | 2 sloupce (200px + 754px) | 200px fixní | 160px + 1fr | ✅ | ✅ |

**Detaily (375px):**
- `.girl-detail-grid`: přechází na `grid-template-columns: 1fr` — správně stacked ✅
- Fotka: max-width 60% s `margin: 0 auto` — centrovaná, šířka 206px ✅
- `.girl-detail-fields`: 1 sloupec (`1fr`) — DT nad DD, čitelné ✅
- DT font-size: 12px, DD font-size: 13px ✅
- 18 polí bez přetečení ✅

**320px:** `.girl-detail-fields` přechází na `grid-template-columns: 1fr` (jen 1 sloupec) ✅

Pozn: `/booking/girls/[id]` v booking sekci neexistuje (404) — detail je výhradně v admin sekci (`/cs/admin/divky/[id]`).

---

## Interakce (375px viewport)

| Akce | Výsledek |
|------|----------|
| Hamburger klik | Sidebar se posune dovnitř (left: −260 → 0) ✅ |
| Klik na overlay | Sidebar se zavře (left: 0 → −260) ✅ |
| Bottom nav „Dnes" link | Naviguje na /booking/dashboard ✅ |
| Bottom nav „Více" label | Otevírá sidebar ✅ |

---

## CSS / Layout

- `safe-area-inset-bottom` v bottom nav: `padding-bottom: max(6px, env(safe-area-inset-bottom))` ✅
- Content `padding-bottom: 72px` — obsah neschován za bottom nav ✅
- Všechny 3 breakpointy aktivní: 768px, 600px, 400px ✅
- `overflow-x: hidden` na body ✅
- Sidebar: `position: fixed`, skrytý translatem mimo obrazovku na mobilech ✅

---

## Závěr

**PASS** — obě stránky jsou plně mobilně responzivní na všech viewportech 320–414px i na desktopu 1280px+.

- `/booking/girls` list: stacked sidebar, bottom nav, hamburger ✅
- `/cs/admin/divky/[id]` detail: dvousloupcový grid stacked na 1 sloupec, fotka centrovaná, dl/dt/dd čitelné ✅
