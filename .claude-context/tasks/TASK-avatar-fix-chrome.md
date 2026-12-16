# Chrome Test Report: Fix avatarů v STUDIOFLOW girls listu

**Datum:** 2026-12-13
**Tester:** TEST-CHROME
**Commit:** 69e38a8
**URL:** https://www.lovelygirls.cz/booking/girls
**Výsledek: PASS**

---

## Přihlášení

- Použit účet: `info@lovelygirls.cz / Lovely2026!`
- Pozn.: `testchrome@hairland.cz` vrací `error=invalid` (účet je z jiného projektu)
- Redirect po přihlášení: `/booking/dashboard` → OK

---

## Výsledky avatarů (12 dívek)

| Dívka | Má foto | Avatar src |
|-------|---------|-----------|
| Alina | ANO | girls/62/1796044707798-...webp |
| Anetta | ANO | girls/41/1781886676034-...webp |
| Katy | ANO | girls/31/1766987005779.jpg |
| Kim | ANO | girls/46/1779618571371.jpg |
| **Kristýna** | **ANO** | girls/64/1796915077994-...webp |
| **Mia** | **ANO** | girls/60/1793957717376-...webp |
| Natalie | ANO | girls/26/1766927460248.jpg |
| Natálka | ANO | girls/59/1793691613189-...webp |
| Nika | ANO | girls/25/1781852134764-...jpg |
| Sharon | ANO | girls/58/1791456620609-...webp |
| Vanessa | ANO | girls/63/1795683276805-...webp |
| Viktoria | ANO | girls/50/1781887671745-...webp |

**Žádné iniciály** — všechny dívky zobrazují foto avatar.

---

## Závěr

Fix avatarů (commit 69e38a8) funguje korektně v produkci. Fallback na `is_primary DESC, display_order ASC, id ASC` zajišťuje zobrazení fotky i pro dívky bez explicitně označené primární fotky (Kristýna, Mia).
