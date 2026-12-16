# Test Report: Studio Features — Task #39

**Datum:** 2026-09-27T06:41:51.404Z
**Base URL:** http://localhost:8080
**Celkový výsledek:** ✅ PASS — 29 OK, 2 varování, 0 chyb

## Přehled sekcí

✅ Studio Login: 6 OK, 0 warn, 0 fail
✅ Přihlášení: 1 OK, 0 warn, 0 fail
✅ Onboarding: 10 OK, 0 warn, 0 fail
⚠️ Dostupnost: 4 OK, 1 warn, 0 fail
✅ Uklid: 3 OK, 0 warn, 0 fail
✅ Admin Login: 1 OK, 0 warn, 0 fail
⚠️ Admin Schedules: 3 OK, 1 warn, 0 fail
✅ Mobile: 1 OK, 0 warn, 0 fail

## Detailní výsledky

| # | Sekce | Status | Detail |
|---|-------|--------|--------|
| 1 | Studio Login | ✅ OK | Branding "SF" nebo "STUDIOFLOW" v HTML nalezeno |
| 2 | Studio Login | ✅ OK | Text "STUDIOFLOW" viditelný na stránce |
| 3 | Studio Login | ✅ OK | Popis interního systému nalezen |
| 4 | Studio Login | ✅ OK | Email input nalezen |
| 5 | Studio Login | ✅ OK | Password input nalezen |
| 6 | Studio Login | ✅ OK | Submit button nalezen |
| 7 | Přihlášení | ✅ OK | Anetta (girl) přihlášena — přesměrování na: http://localhost:8080/cs/studio |
| 8 | Onboarding | ✅ OK | Step 1 dostupný |
| 9 | Onboarding | ✅ OK | Step 1 — heslo/password formulář nalezen |
| 10 | Onboarding | ✅ OK | Step 2 dostupný |
| 11 | Onboarding | ✅ OK | Step 2 — profil formulář nalezen |
| 12 | Onboarding | ✅ OK | Step 3 dostupný |
| 13 | Onboarding | ✅ OK | Step 3 — služby nalezeny |
| 14 | Onboarding | ✅ OK | Step 4 dostupný |
| 15 | Onboarding | ✅ OK | Step 4 — směny/dostupnost nalezeny |
| 16 | Onboarding | ✅ OK | Step 5 dostupný |
| 17 | Onboarding | ✅ OK | Progress stepper nalezen (16 prvků) |
| 18 | Dostupnost | ✅ OK | Grid s 50 buňkami nalezen (2 týdny) |
| 19 | Dostupnost | ✅ OK | Všechny typy směn: Ranní, Odpolední, Celý den |
| 20 | Dostupnost | ✅ OK | Seniority banner text nalezen |
| 21 | Dostupnost | ✅ OK | Kapacitní indikátor nalezen: 0/3 |
| 22 | Dostupnost | ⚠️ WARN | Disabled prvky pro plné směny nenalezeny |
| 23 | Uklid | ✅ OK | Stránka dostupná — zobrazuje stav uzavření směn (bez aktivní směny dnes) |
| 24 | Uklid | ✅ OK | Stránka existuje, není 404 |
| 25 | Uklid | ✅ OK | Submit tlačítko nalezeno |
| 26 | Admin Login | ✅ OK | Admin přihlášen — URL: http://localhost:8080/cs/admin |
| 27 | Admin Schedules | ✅ OK | Všechny 3 taby nalezeny |
| 28 | Admin Schedules | ✅ OK | Override tab — formulář nalezen (8 prvků) |
| 29 | Admin Schedules | ✅ OK | "Ke schválení" tab kliknuto |
| 30 | Admin Schedules | ⚠️ WARN | Smazat tlačítko nenalezeno (možná žádné záznamy) |
| 31 | Mobile | ✅ OK | Login — žádný horizontální overflow |

## Statistiky

- Celkem: 31
- ✅ OK: 29
- ⚠️ Varování: 2
- ❌ Chyb: 0

## Screenshots

Uloženy: `.claude-context/tasks/screenshot-*.png`

## Poznámky

- Přihlášení testováno s: anetta@lovelygirls.cz / test123 (girl role), admin@lovelygirls.cz / test123 (admin)
- Chráněné routes vyžadují přihlášení — redirect na /cs/studio/login je správné chování
- Varování "Redirect na login" znamená, že session nebyla zachována mezi page.goto() voláními