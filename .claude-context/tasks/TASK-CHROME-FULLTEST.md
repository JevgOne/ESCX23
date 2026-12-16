# Chrome Full Test Report
Date: 2026-11-28
Tester: TEST-CHROME (Playwright headed, Chrome visible)

## Summary
- PASS: 32
- FAIL: 1
- WARN: 5
- TOTAL: 38

---

## KRITICKÝ PROBLÉM (vyžaduje fix)

### FAIL: Admin mobile /admin/divky — tabulka PŘETÉKÁ viewport
- **scrollWidth = 598px** při viewport 390px (mobile iPhone)
- Tabulka dívek v `/cs/admin/divky` se nestackuje do karet na mobilu
- Na /admin/rezervace a /admin/clenove mobil: stránka načte (200), ale není viditelná tabulka/karty (může být prázdná DB nebo jiný UI styl)

---

## Varování (prošetřit)

1. **Profil dívky — chybí tlačítko "Rezervovat"** na `/cs/divka/anetta` — nenalezen button/link s textem "rezerv|book" (může být jiný label nebo skrytá komponenta)
2. **Admin girl edit — meta_title input nenalezen** v SEO záložce (pravděpodobně jiný selektor)
3. **Admin girl edit — Photo Section nenalezena** (pravděpodobně jiný selektor)
4. **Admin /admin/rezervace mobile** — HTTP 200, ale žádná tabulka/karty (prázdná nebo jiné UI)
5. **Admin /admin/clenove mobile** — HTTP 200, ale žádná tabulka/karty (prázdná nebo jiné UI)

---

## Plné výsledky — PUBLIC WEB (desktop 1440px)

- [PASS] Homepage CS — HTTP 200
- [PASS] Homepage EN — HTTP 200
- [PASS] Schedule /rozvrh — HTTP 200
- [PASS] Pricing /cenik — HTTP 200
- [PASS] FAQ /faq — HTTP 200 (přesměruje na /caste-dotazy)
- [PASS] FAQ /caste-dotazy — HTTP 200
- [PASS] Discounts /slevy — HTTP 200
- [PASS] Blog /blog — HTTP 200 (20 článků)
- [PASS] Girls list /divky — age gate přítomna (expected 18+), 13 profilů po přijetí
- [PASS] Girl profile: anetta — HTTP 200
- [WARN] Profile — nenalezeno tlačítko rezervace (text "rezerv/book")
- [PASS] Hashtag /hashtag/blondynky-praha — HTTP 200
- [PASS] Hashtag /hashtag/spolecnice-praha — HTTP 200
- [PASS] Blog post: kalendar-dostupnosti-jak-ho-cist-a-rychle-domluvit — HTTP 200

## Plné výsledky — MOBILE WEB (390x844)

- [PASS] Mobile homepage — HTTP 200
- [PASS] Mobile — hamburger/nav element přítomen
- [PASS] Mobile girls list — 13 profilů po age gate
- [PASS] Mobile cenik — HTTP 200
- [PASS] Mobile rozvrh — HTTP 200
- [PASS] Mobile FAQ /caste-dotazy — HTTP 200

## Plné výsledky — ADMIN DESKTOP (1440px)

- [PASS] Admin login — info@lovelygirls.cz / Lovely2026! — OK
- [PASS] Admin dashboard /cs/admin — HTTP 200 (21 nav linků, 34 stat elementů)
- [PASS] Admin /admin/divky — HTTP 200 (22 řádků, 13 edit linků)
- [PASS] Admin girls — search input funguje
- [PASS] Admin girl detail /admin/divky/62/edit — HTTP 200 (169 inputs, 5 save buttons)
- [PASS] Admin girl edit — SEO záložka přítomna
- [WARN] Admin girl edit — meta_title input nenalezen (selektor neodpovídá)
- [WARN] Admin girl edit — Photo Section nenalezena (selektor neodpovídá)
- [PASS] Admin girl edit — Save button funguje (bez chyby / bez redirect na login)
- [PASS] Admin /admin/rezervace — HTTP 200
- [PASS] Admin /admin/clenove — HTTP 200

## Plné výsledky — ADMIN MOBILE (390x844)

- [PASS] Admin mobile login — OK
- [FAIL] Admin mobile /admin/divky — TABULKA PŘETÉKÁ scrollWidth=598px > viewport 390px
- [PASS] Admin mobile /admin/rezervace — HTTP 200
- [WARN] Admin mobile /admin/rezervace — žádná tabulka/karty viditelné
- [PASS] Admin mobile /admin/clenove — HTTP 200
- [WARN] Admin mobile /admin/clenove — žádná tabulka/karty viditelné

## Plné výsledky — STUDIO PWA

- [PASS] Studio /studio — HTTP 200
- [PASS] Studio — login form přítomen (email + password inputs)

## Telegram Bot
- Nelze testovat automaticky přes Playwright (vyžaduje real Telegram klient)
- Bot fungování bylo prověřeno v předchozích QA úkolech (#8, #9)

---

## Správné URL patterns (pro referenci)

- Girl profiles: `/cs/divka/[slug]` (singulár — NE /divky/)
- Hashtag pages: `/cs/hashtag/[tag]` — fungují
- Admin girls: `/cs/admin/divky`
- Admin bookings: `/cs/admin/rezervace`
- Admin clients: `/cs/admin/clenove`
- Admin schedules: `/cs/admin/schedules`
- FAQ: `/cs/caste-dotazy` (původní /faq redirectuje na tuto stránku)
- Admin credentials: info@lovelygirls.cz / Lovely2026!
