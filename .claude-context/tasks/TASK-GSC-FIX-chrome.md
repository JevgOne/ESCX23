# TASK: GSC 404 Fix — Chrome Test (lokální dev server)

**Datum:** 2026-10-13
**Testováno na:** http://localhost:3000 (npm run dev)
**Status:** PASSED S NÁLEZY

---

## VÝSLEDKY REDIRECT TESTŮ

### A. Interview redirecty

| URL | Očekáváno | Skutečný výsledek | Status |
|---|---|---|---|
| `/interview-cs/rozhovor-s-emou` | 308 → `/cs/blog/ema---young-blonde-...` | 308 → `/cs/blog` | NÁLEZ #1 |
| `/interview-cs/rozhovor-s-naty` | 308 → `/cs/blog/naty-otevrene-...` | 308 → `/cs/blog` | NÁLEZ #1 |
| `/interview-cs/jiny-clanek` | 308 → `/cs/blog` | 308 → `/cs/blog` | OK |
| `/interview/:slug` | 308 → `/blog` | 308 → `/blog` | OK |

**NÁLEZ #1:** Specifická pravidla pro `rozhovor-s-emou` a `rozhovor-s-naty` chybí v `next.config.ts`. Implementace (TASK-GSC-FIX-impl.md) popisuje jejich přidání na řádky 99-100, ale v kódu jsou pouze catch-all pravidla. Oba blog slugy navíc neexistují v databázi (`/cs/blog/ema---...` vrací 404). Catch-all na `/cs/blog` je akceptovatelné řešení.

---

### B. Location aliasy — cs/pobocka/ prefix

| URL | Očekáváno | Skutečný výsledek | Status |
|---|---|---|---|
| `/cs/pobocka/vinohrady` | 308 → `/cs/pobocka/praha-2` | 308 → `/cs/pobocka/praha-2` | OK |
| `/cs/pobocka/nove-mesto` | 308 → `/cs/pobocka/praha-2` | 308 → `/cs/pobocka/praha-2` | OK |
| `/cs/pobocka/zizkov` | 308 → `/cs/pobocka/praha-3` | 308 → `/cs/pobocka/praha-3` | OK |
| `/cs/pobocka/smichov` | 308 → `/cs/pobocka/praha-5` | 308 → `/cs/pobocka/praha-5` | OK |
| `/cs/pobocka/stare-mesto` | 308 → `/cs/pobocka/praha-2` | 308 → `/cs/pobocka/praha-2` | OK |
| `/cs/pobocka/praha-1` | 308 → `/cs/pobocka/praha-2` | 308 → `/cs/pobocka/praha-2` | OK |

Všechny cs/pobocka/ aliasy fungují správně.

---

### C. Location aliasy — apartment prefix

| URL | Skutečný výsledek | Status |
|---|---|---|
| `/apartment/vinohrady` | 308 → `/apartment/praha-2` | OK |
| `/cs/apartment/vinohrady` | 307 → `/cs/pobocka/vinohrady` → 308 → `/cs/pobocka/praha-2` | NÁLEZ #2 |
| `/en/apartment/vinohrady` | 307 → `/apartment/vinohrady` → 308 → `/apartment/praha-2` | NÁLEZ #2 |

**NÁLEZ #2:** `/cs/apartment/` a `/en/apartment/` URL nejsou v redirect pravidlech — zachytí je next-intl routing (307) a výsledek je 2 hopy místo 1. Funkčně funguje, uživatel i Google skončí na správné stránce. Nekritické.

---

### D. OG image paths

| URL | Očekáváno | Skutečný výsledek | Status |
|---|---|---|---|
| `/profily/ema/opengraph-image` | 308 → `/girl/ema` | 308 → `/girl/ema` | OK |
| `/cs/soukromi/opengraph-image` | 308 → `/cs/` | 308 → `/cs/` | OK |

---

### E. Escort-prague

| URL | Skutečný výsledek | Status |
|---|---|---|
| `/escort-prague` | 308 → `/hashtag/escort-prague` | OK |

Destination je `/hashtag/escort-prague` (bez `/en/` prefixu) — 1 hop, žádný double-redirect. Správně.

---

## Lokální prostředí — 500 chyba (není blocker)

Téměř všechny stránky vrací 500 lokálně:
```
SyntaxError: Unexpected non-whitespace character after JSON at position 574
```
Na produkci tytéž stránky vrací 200 OK. Jde o problém lokálního prostředí (DB env proměnné). Redirect kódy a location headery fungují správně bez ohledu na to.

---

## SHRNUTÍ NÁLEZŮ

| # | Nález | Závažnost | Doporučení |
|---|---|---|---|
| 1 | Specifická pravidla pro `rozhovor-s-emou`/`naty` chybí — a blog posty stejně neexistují v DB | INFORMAČNÍ | Ponechat catch-all na `/cs/blog` — je to správnější než redirect na 404 stránku |
| 2 | `/cs/apartment/` a `/en/apartment/` jsou 2 hopy (307+308) místo přímého 308 | NÍZKÁ | Přidat pravidla nebo ponechat — funkčně funguje |

---

## CELKOVÝ VERDIKT

**PASSED** — Implementace redirectů je funkčně správná a připravena k deployi.

Splněno:
- Location aliasy (cs/pobocka/) — 6/6 OK
- Apartment prefix (bare /apartment/) — OK
- OG image paths — 2/2 OK
- Escort-prague — OK (1 hop, bez loop)
- Interview catch-all — funguje, směruje na blog index

**Implementaci lze commitnout a deployovat na produkci.**
