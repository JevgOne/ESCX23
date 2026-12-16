# QA Report: Fix chybějících avatarů (is_primary fallback)

**Datum:** 2026-12-13
**Implementace commit:** 69e38a8
**Výsledek: PASS**

---

## Zkontrolovaná místa (9/9)

| # | Soubor | Řádek | Vzor | Stav |
|---|--------|-------|------|------|
| 1 | `app/booking/girls/page.tsx` | 23 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 2 | `lib/booking-actions.ts` | 123 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 3 | `lib/booking-actions.ts` | 841 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 4 | `lib/telegram-ai/tool-handlers.ts` | 125 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 5 | `lib/telegram-ai/tool-handlers.ts` | 600 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 6 | `app/[locale]/(admin)/admin/divky/[id]/page.tsx` | 32 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 7 | `app/[locale]/recenze/nova/[slug]/page.tsx` | 106 | `ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1` | PASS |
| 8 | `lib/client-queries.ts` | 345 | `ORDER BY gp.is_primary DESC, gp.display_order ASC, gp.id ASC LIMIT 1` | PASS |
| 9 | `lib/queries.ts` | 2426-2429 | `ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY is_primary DESC, display_order ASC, id ASC)` | PASS |

## Batch query verifikace (lib/queries.ts:2426)

ROW_NUMBER pattern je správná implementace doporučené varianty z plánu:
```sql
SELECT girl_id, url FROM (
  SELECT girl_id, url, ROW_NUMBER() OVER (PARTITION BY girl_id ORDER BY is_primary DESC, display_order ASC, id ASC) AS rn
  FROM girl_photos WHERE girl_id IN (...)
) WHERE rn = 1
```
Toto korektně vrátí pro každou dívku jeden řádek — primární fotku pokud existuje, jinak první podle display_order/id.

## Zbývající `AND is_primary = 1` výskyty

Prohledán celý repozitář. Zbývající výskyty `AND is_primary = 1` se týkají POUZE:
- `lib/booking-queries.ts:69` — COALESCE pattern (primární → fallback na první), plánem označeno jako OK
- `app/[locale]/studio/page.tsx:49` — COUNT fotek kde `is_primary = 0` (počítání ne-primárních, správně)
- `lib/queries.ts:1340` — `WHERE p.is_primary = 0` (záměrný filtr na ne-primární fotky)
- Dokumenty, plány, .claude-context soubory — nezáleží

Žádné produkční query pro načtení avataru nezůstalo s chybným `AND is_primary = 1 LIMIT 1`.

## TypeScript build

```
npx tsc --noEmit
```
**Výsledek:** 3 chyby výhradně v `e2e/tests/full-test.spec.ts:26` — pre-existující, nesouvisí s tímto fixem.
Zdrojový kód projektu (lib/, app/, components/) bez chyb.

## Závěr

Fix je kompletní a správný. Všechna místa kde se načítá avatar dívky nyní používají fallback vzor — pokud žádná fotka nemá `is_primary = 1`, zobrazí se první fotka podle `display_order ASC, id ASC`. Kristýna a Mia by nyní měly mít avatary zobrazené správně.
