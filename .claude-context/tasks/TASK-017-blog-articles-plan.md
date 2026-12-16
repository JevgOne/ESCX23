# TASK-017: Blog — 12 článků, předepsat drafty do DB

**Datum:** 2026-09-28
**Status:** Plán aktualizovaný

---

## 1. STAV K 28. ZÁŘÍ 2026

### Kompletní plán existuje:
- `TASK-017-blog-plan-sept.md` — detailní plán 12 článků ze 3. září 2026

### Co je HOTOVÉ:
- **Články 1-4 (IDs 50-53)** — napsané v `data/blog-sept-2026.sql`
  - ID 50: `co-je-escort-agentura` (8.9., status: draft)
  - ID 51: `nejlepsi-ctvrti-praha-navsteva` (15.9., status: draft)
  - ID 52: `recenze-proc-jsou-dulezite` (22.9., status: draft)
  - ID 53: `escort-pro-cizince-praha` (29.9., status: draft)
- **7 tagů vytvořeno** v blog-sept-2026.sql (pruvodce, bezpecnost, praha, tipy, recenze, turistika, lokace)

### Co CHYBÍ (8 článků):
| # | ID | Datum | Slug | CS titulek |
|---|-----|-------|------|------------|
| 5 | 54 | 6.10. | `duo-escort-praha` | Duo setkání v Praze |
| 6 | 55 | 13.10. | `jak-funguje-rezervace` | Jak funguje rezervace u LovelyGirls |
| 7 | 56 | 20.10. | `podzimni-praha-intimni-pruvodce` | Podzimní Praha: Intimní průvodce |
| 8 | 57 | 27.10. | `eroticka-masaz-vs-escort` | Erotická masáž vs. escort setkání |
| 9 | 58 | 3.11. | `pravni-ramec-escort-cesko` | Právní rámec escort služeb v ČR |
| 10 | 59 | 10.11. | `10-duvodu-lovelygirls` | 10 důvodů proč LovelyGirls |
| 11 | 60 | 17.11. | `adventni-praha-romanticke-setkani` | Adventní Praha |
| 12 | 61 | 24.11. | `silvestrovska-noc-escort-praha` | Silvestrovská noc |

---

## 2. EXISTUJÍCÍ INVENTÁŘ (~30+ článků)

### blog-seed.sql (IDs 1-15) — published May 2026:
Obecné průvodce, GFE, apartmány, první návštěva, ceník, etiketa, bezpečnost, VIP, diskrétní setkání.

### blog-restore-guides.sql (IDs 16-18) — restored legacy:
Ceny escortu, outcall průvodce, kalendář dostupnosti.

### blog-restore-stories.sql (IDs 30-36) — restored stories/interviews:
Erotické povídky (3x), rozhovory se společnicemi (4x).

### blog-lady4love.sql (ID 40) — partner:
Guest post Lady4Love.

### blog-sept-2026.sql (IDs 50-53) — draft:
Prvních 4 z 12 nových článků.

### blog-restore-legacy.sql (IDs 8,10,12,13,14,15) — přepisy:
Přepsané verze 6 článků z blog-seed.sql.

### blog-upgrade-live.sql — UPDATE:
Přepsaný obsah pro IDs 3, 4, 5.

**TÉMATA K VYHNUTÍ (už pokrytá):** Obecný průvodce escort, výběr společnice, GFE, apartmány, první návštěva, ceník/ceny, etiketa, bezpečnost, VIP escort, diskrétní setkání, outcall/hotel, kalendář, recenze, povídky, rozhovory, výběr platformy, čtvrti Prahy, pro turisty.

---

## 3. IMPLEMENTAČNÍ POSTUP PRO 8 ZBÝVAJÍCÍCH ČLÁNKŮ

### Krok 1: Vytvořit nové tagy

Chybějící tagy (v blog-sept-2026.sql nejsou):
```sql
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('sluzby', 'Služby', 'Services');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('duo', 'Duo', 'Duo');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('rezervace', 'Rezervace', 'Booking');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('sezonna', 'Sezónní', 'Seasonal');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('lifestyle', 'Lifestyle', 'Lifestyle');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('porovnani', 'Porovnání', 'Comparison');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('pravo', 'Právo', 'Legal');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('faq', 'FAQ', 'FAQ');
INSERT OR IGNORE INTO blog_tags (slug, name_cs, name_en) VALUES ('o-nas', 'O nás', 'About Us');
```

### Krok 2: Napsat 8 článků do SQL souboru

Vytvořit `data/blog-oct-nov-2026.sql` s 8 INSERT OR REPLACE statements (IDs 54-61).

Každý článek musí mít:
- `title_cs`, `title_en` — SEO optimalizované titulky
- `excerpt_cs`, `excerpt_en` — 1-2 věty pro kartičku na blogu
- `content_cs`, `content_en` — plný HTML obsah (~800-1200 slov)
- `meta_description_cs`, `meta_description_en` — max 155 znaků
- `author` = 'Redakce'
- `status` = 'draft'
- `reading_time_min` — cca 200 slov/min
- `published_at` = plánované pondělí 10:00:00 CET
- Tag links přes `blog_post_tags`

### Krok 3: SQL formát (vzor z blog-sept-2026.sql)

```sql
INSERT OR REPLACE INTO blog_posts (id, slug, title_cs, title_en, excerpt_cs, excerpt_en, content_cs, content_en, meta_description_cs, meta_description_en, author, status, reading_time_min, published_at)
VALUES (
  54,
  'duo-escort-praha',
  'CS titulek...',
  'EN title...',
  'CS excerpt...',
  'EN excerpt...',
  'CS <h2>...</h2><p>...</p>...',
  'EN <h2>...</h2><p>...</p>...',
  'CS meta...',
  'EN meta...',
  'Redakce', 'draft', 5, '2026-10-06 10:00:00'
);
INSERT OR IGNORE INTO blog_post_tags (post_id, tag_id) VALUES (54, (SELECT id FROM blog_tags WHERE slug = 'sluzby'));
INSERT OR IGNORE INTO blog_post_tags (post_id, tag_id) VALUES (54, (SELECT id FROM blog_tags WHERE slug = 'duo'));
```

---

## 4. DETAILY PER ČLÁNEK

### ČLÁNEK 5 — ID 54 (6.10.)
**Slug:** `duo-escort-praha`
- **CS:** Duo setkání v Praze: Vše co potřebujete vědět
- **EN:** Duo Meeting in Prague: Everything You Need to Know
- **Keywords:** duo escort Praha, two girls escort Prague, threesome Prague
- **Osnova:**
  - Co je duo setkání — definice, rozdíl od běžného
  - Jak to funguje — domluva, výběr dvojice
  - Ceník — doporučení 90-120 min
  - Které společnice nabízí duo (filtr na /divky)
  - Tipy pro first-timers — komunikace, nastavení očekávání
  - FAQ: Je duo dražší? Můžu si vybrat obě? Minimální délka?
- **Linky:** /divky, /cenik, /sluzba/threesome_fmf
- **Čtení:** 5 min | **Tagy:** sluzby, duo

### ČLÁNEK 6 — ID 55 (13.10.)
**Slug:** `jak-funguje-rezervace`
- **CS:** Jak funguje rezervace u LovelyGirls: Od kontaktu po setkání
- **EN:** How Booking Works at LovelyGirls: From First Contact to Meeting
- **Keywords:** jak rezervovat escort Praha, booking escort Prague
- **Osnova:**
  - 5 kroků: profily → WhatsApp/Telegram → výběr programu → adresa → příchod
  - WhatsApp vs Telegram — co je rychlejší
  - Storno podmínky
  - Last-minute vs předem
  - FAQ: Mohu změnit čas? Musím platit předem? Co když se zpozdím?
- **Linky:** /rozvrh, /kontakt, /divky, /cenik
- **Čtení:** 4 min | **Tagy:** pruvodce, rezervace

### ČLÁNEK 7 — ID 56 (20.10.)
**Slug:** `podzimni-praha-intimni-pruvodce`
- **CS:** Podzimní Praha: Intimní průvodce pro chladnější večery
- **EN:** Autumn Prague: An Intimate Guide for Cooler Evenings
- **Keywords:** Prague autumn, escort Prague October November
- **Osnova:**
  - Podzim v Praze — barvy, atmosféra, méně turistů
  - Restaurace a vinárny blízko apartmánů
  - Víkendový plán: večeře → setkání → noční Praha
  - Delší programy na podzim (90-120 min)
  - GFE ideální pro chladné večery
  - FAQ: Je v říjnu méně obsazeno? Funguje rozvrh normálně?
- **Linky:** /rozvrh, /divky, /hashtag/gfe-praha, /cenik
- **Čtení:** 5 min | **Tagy:** praha, sezonna, lifestyle

### ČLÁNEK 8 — ID 57 (27.10.)
**Slug:** `eroticka-masaz-vs-escort`
- **CS:** Erotická masáž vs. escort setkání: Jaký je rozdíl
- **EN:** Erotic Massage vs. Escort Meeting: What's the Difference
- **Keywords:** erotická masáž Praha, erotic massage vs escort Prague
- **Osnova:**
  - Definice obojího
  - Rozsah služeb — masáž je jednosměrná, escort je interaktivní
  - Soukromí a prostředí
  - Cenové srovnání
  - Flexibilita a personalizace
  - Kdy zvolit co
  - FAQ: Nabízíte erotickou masáž? Je masáž součástí escort setkání?
- **Linky:** /sluzba/erotic_massage, /divky, /cenik
- **Čtení:** 5 min | **Tagy:** sluzby, porovnani

### ČLÁNEK 9 — ID 58 (3.11.)
**Slug:** `pravni-ramec-escort-cesko`
- **CS:** Právní rámec escort služeb v ČR: Co říká zákon
- **EN:** Legal Framework of Escort Services in Czech Republic
- **Keywords:** je escort legální, escort zákon ČR, legal escort Czech Republic
- **Osnova:**
  - Český zákon — co říká o poskytování společenských služeb
  - Co je legální, co ne — jasná hranice
  - Perspektiva klienta — žádné riziko pro klienta
  - Compliance agentur — registrace, daně, hygiena
  - Srovnání s jinými EU zeměmi (Německo, Rakousko, Nizozemsko)
  - Ochrana soukromí klienta
  - FAQ: Hrozí mi něco? Potřebuji se registrovat? Je to legální i pro cizince?
- **Linky:** /faq, /podminky, /soukromi
- **Čtení:** 6 min | **Tagy:** pravo, bezpecnost, faq

### ČLÁNEK 10 — ID 59 (10.11.)
**Slug:** `10-duvodu-lovelygirls`
- **CS:** 10 důvodů proč si klienti vybírají LovelyGirls Praha
- **EN:** 10 Reasons Why Clients Choose LovelyGirls Prague
- **Keywords:** nejlepší escort Praha, best escort agency Prague
- **Osnova:**
  1. Ověřené fotografie — skutečný vzhled
  2. Transparentní ceník — žádné skryté poplatky
  3. Soukromé apartmány v centru
  4. Recenze od reálných klientů
  5. Profesionální recepce
  6. Live rozvrh — víte kdo je dostupná
  7. Slevy a členský program
  8. Maximální diskrétnost
  9. Legální a transparentní provoz
  10. Kvalita služeb — standard kvality
  - FAQ: Existuje členský program? Mohu získat slevu?
- **Linky:** /divky, /recenze, /cenik, /slevy, /faq, /o-nas
- **Čtení:** 5 min | **Tagy:** pruvodce, o-nas

### ČLÁNEK 11 — ID 60 (17.11.)
**Slug:** `adventni-praha-romanticke-setkani`
- **CS:** Adventní Praha: Romantická setkání v nejkrásnějším období
- **EN:** Advent Prague: Romantic Encounters During the Most Beautiful Time
- **Keywords:** escort Prague December, advent Prague, Christmas Prague escort
- **Osnova:**
  - Advent magie v Praze — vánoční trhy, atmosféra
  - Romantický plán: Staroměstské náměstí → večeře → setkání
  - Delší programy v zimě (90-120 min, GFE)
  - Provozní doba přes svátky
  - Tipy pro turisty v prosinci
  - FAQ: Fungujete 24.12.? Mohu zajít na vánoční trhy se společnicí?
- **Linky:** /rozvrh, /divky, /cenik
- **Čtení:** 5 min | **Tagy:** praha, sezonna, lifestyle

### ČLÁNEK 12 — ID 61 (24.11.)
**Slug:** `silvestrovska-noc-escort-praha`
- **CS:** Silvestrovská noc: Exkluzivní společnice pro oslavu Nového roku
- **EN:** New Year's Eve in Prague: Exclusive Companions for Your Celebration
- **Keywords:** escort Prague New Year, Silvester escort Praha, NYE Prague
- **Osnova:**
  - Proč oslavit Silvestr v Praze se společnicí
  - Overnight programy — speciální nabídka
  - Jak rezervovat (brzy! Silvestr je nejžádanější noc roku)
  - Restaurace a bary blízko apartmánů
  - GFE pro romantický Silvestr
  - Bezpečnost na Silvestra
  - FAQ: Jak daleko předem rezervovat? Je overnight dražší?
- **Linky:** /cenik, /divky, /hashtag/gfe-praha, /kontakt
- **Čtení:** 5 min | **Tagy:** praha, sezonna, lifestyle

---

## 5. CONTENT GUIDELINES

### Styl:
- **Tón:** Profesionální, přístupný, NIKDY vulgární. Vykání.
- **SEO:** Keyword v titulku, prvním odstavci, min. 2 nadpisech
- **FAQ:** Min. 1 FAQ sekce s `<h3>` otázkami
- **Autor:** "Redakce"
- **Délka:** ~800-1200 slov CS, ~800-1200 slov EN
- **Reading time:** ~200 slov/min

### HTML formát:
```html
<h2 id="sekce-slug">Nadpis</h2>
<p>Text s <strong>důležitými</strong> pojmy.</p>
<ul><li><strong>Bod</strong> — vysvětlení</li></ul>
<h3>FAQ otázka?</h3>
<p>Odpověď.</p>
```

### Interní linky:
- CS: `<a href="/cs/divky">společnice</a>`
- EN: `<a href="/girls">companions</a>` (EN je default locale, bez /en/ prefixu)

### Copywriter agenti:
- `copywriter-cs` — píše content_cs, excerpt_cs, meta_description_cs, title_cs
- `copywriter-en` — píše content_en, excerpt_en, meta_description_en, title_en
- Instrukce: `.claude/agents/copywriter-{cs,en}.md`
- EN verze NENÍ překlad — je to nativní EN text se stejnou strukturou

---

## 6. DELIVERABLE

Jeden SQL soubor: **`data/blog-oct-nov-2026.sql`**

Obsahuje:
1. INSERT OR IGNORE pro 9 nových tagů
2. 8x INSERT OR REPLACE pro blog_posts (IDs 54-61)
3. Tag assignments přes blog_post_tags

Po nahrání do DB se články automaticky publikují cron jobem `/api/cron/publish-blog` (hourly, draft→published když published_at <= now()).

---

## 7. POZNÁMKY

- Články 50-53 v `blog-sept-2026.sql` mají `status: 'draft'` — pokud ještě nejsou published, je potřeba ověřit zda cron job běží
- ID rozsah 54-61 je bezpečný (žádná kolize s existujícími daty)
- Blog je pouze CS + EN (DE/UK redirectují automaticky na EN)
- Auto-publish cron: `/api/cron/publish-blog` — hourly check
- Existující detailní plán: `TASK-017-blog-plan-sept.md` (z 3.9.2026) — tento soubor ho rozšiřuje a aktualizuje
