# PLAN: Opravit girl_schedules day_of_week — spatne dny v produkci

**Datum:** 2026-09-20
**Priorita:** KRITICKA

---

## Problem

V produkci bot a kalendar ukazuji spatne divky na spatne dny:
1. V nedeli bot ukazuje Katy a Niku — NIKDO nema v nedeli pracovat (podle uzivatele)
2. Natalie se nema zobrazovat ale nekde je
3. Cely rozvrh je posunuty o 1 den dozadu

---

## Root cause analyza

### Chronologie udalosti:

1. **Seed script `seed-girl-schedules.mjs`** pouziva **Mon=0 konvenci** (radka 16: `for (let day = 0; day < 6; day++)`, radka 39: `jsDay === 0 ? 6 : jsDay - 1` pro zobrazeni).

2. **`schedules-data.json`** pouziva take **Mon=0 konvenci** (day=0 je pondeli).

3. **Admin schedule editor** (`lib/admin-actions.ts:1144`) pise `day_0`=pondeli..`day_6`=nedele → **Mon=0 konvenci**.

4. **Vsechny dotazy v kodu** (`booking-queries.ts:56`, `tool-handlers.ts:87` atd.) prevadi JS `getDay()` (0=Sun) na Mon=0: `jsDay === 0 ? 6 : jsDay - 1`.

5. **PROBLEM:** Commit `79896a6` pridal migraci `dow_js_to_mon` ktera PREDPOKLADALA ze data jsou v JS konvenci (0=Sun) a posunula vsechno: `CASE WHEN day_of_week = 0 THEN 6 ELSE day_of_week - 1 END`.

6. **Ale data UZ BYLA v Mon=0 konvenci!** Migrace je posunula o -1 den:
   - Pondeli (0) → Nedele (6)  ← SPATNE
   - Utery (1) → Pondeli (0)  ← SPATNE
   - Streda (2) → Utery (1)   ← SPATNE
   - atd.

### Dukaz:

Po migraci na **nedeli (day=6)** jsou VSECHNY divky co mely puvodne pondeli:
- Katy: puv. Po 16:30-22:30 → nyni Ne 16:30-22:30 ← **odpovida reportu uzivatele**
- Nika: puv. Po 16:30-22:30 → nyni Ne 16:30-22:30 ← **odpovida reportu uzivatele**
- Anetta, Dana, Eliska, Elizabeth, Emily, Luna, Lyra, Natalie, Sara — vsechny puv. pondeli → nyni nedele

**Navic:** Nika a Natalie mely v JSON den 6 (nedele) → po migraci den 5 (sobota). Takze skutecne nedelni smeny jsou te nyni v sobotu.

### Poznamka k Natalie:

Uzivatel rika "Natalie nema rozvrh" — ale v `schedules-data.json` Natalie MA 7 dnu (0-6). Mozne vysvetleni:
- Uzivatel myslel ze Natalie nema v nedeli pracovat
- Nebo Natalie byla manualne deaktivovana/smazana z rozvrhu adminem
- Nebo Natalie ma status != 'active'

---

## Reseni

### REVERT migrace — posunout vsechno o +1 den zpet

Protoze migrace posunula vse o -1 den, musime posunout o +1 den:

```sql
UPDATE girl_schedules
SET day_of_week = CASE WHEN day_of_week = 6 THEN 0 ELSE day_of_week + 1 END
```

**Toto je INVERZNI operace k puvodni migraci:**
- Puvodni: `WHEN 0 THEN 6 ELSE day-1`
- Revert: `WHEN 6 THEN 0 ELSE day+1`

### Krok 1: Upravit migraci v db.ts

**Soubor: `lib/db.ts`** — zmenit migraci `dow_js_to_mon`:

Soucasny kod (radka v migraci):
```ts
UPDATE girl_schedules
SET day_of_week = CASE WHEN day_of_week = 0 THEN 6 ELSE day_of_week - 1 END
```

Problem: migrace je chranena `_migrations` tabulkou — v produkci uz probehla a nepobeji znovu. Musime pridat NOVOU migraci:

```ts
// Revert: migration dow_js_to_mon was wrong — data was already in Mon=0.
// The migration shifted everything -1 day. Undo that by shifting +1.
try {
  const reverted = await client.execute({
    sql: `SELECT 1 FROM _migrations WHERE name = ?`,
    args: ['dow_revert_shift'],
  });
  if (reverted.rows.length === 0) {
    await client.execute(`
      UPDATE girl_schedules
      SET day_of_week = CASE WHEN day_of_week = 6 THEN 0 ELSE day_of_week + 1 END
    `);
    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['dow_revert_shift'],
    });
    console.log('[db] Reverted girl_schedules day_of_week shift (+1 day)');
  }
} catch (e) {
  console.error('[db] dow revert migration error:', e);
}
```

### Krok 2: Overit ze revert je spravny

Po revertu by data mela odpovidat `schedules-data.json`:

| Divka | Puvodni (JSON) | Po migraci (SPATNE) | Po revertu (SPRAVNE) |
|-------|----------------|---------------------|----------------------|
| Katy  | Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5 | Ne=6,Po=0,Ut=1,St=2,Ct=3,Pa=4 | Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5 |
| Nika  | Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5,Ne=6 | Ne=6,Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5 | Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5,Ne=6 |
| Emily | Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5 | Ne=6,Po=0,Ut=1,St=2,Ct=3,Pa=4 | Po=0,Ut=1,St=2,Ct=3,Pa=4,So=5 |

### Krok 3: Odstranit puodni spatnou migraci (optional ale doporuceno)

Puodni migrace (`dow_js_to_mon`) muze zpusobit zmatky. Implementator by mel:
- Zakomentovat nebo odstranit kod migrace `dow_js_to_mon` z `db.ts`
- Ponechat `_migrations` zaznam (protoze revert migrace ocekava ze uz probehla)
- Pridat komentar: `// REMOVED — was based on wrong assumption that data used JS convention`

### Krok 4: Overit s uzivatelem kdo ma v nedeli pracovat

Podle `schedules-data.json` (Mon=0) maji v NEDELI (day=6) pracovat:
- **Natalie:** 10:00-16:00
- **Nika:** 16:30-22:30

Uzivatel ale rika "NIKDO nema v nedeli pracovat". Bud:
- **A)** schedules-data.json je spatne — nikdo nema nedeli
- **B)** Uzivatel myslel ze aktualne (po spatne migraci) nikdo NEMEL v nedeli pracovat (ale vsichni tam jsou)

**DOPORUCENI:** Po revertu se uzivatele zeptat: "Natalie a Nika maji v nedeli rozvrh — je to spravne?" Pokud ne, smazat:
```sql
DELETE FROM girl_schedules WHERE day_of_week = 6;
```

### Krok 5: Zjistit skutecny stav Natalie

Moznosti:
1. Natalie ma status != 'active' v `girls` tabulce → nebude se zobrazovat
2. Natalie nemá schedules v produkční DB (smazány adminem)
3. Natalie je aktivní ale schedules byly posunute

**Implementator by mel zkontrolovat:** 
```sql
SELECT id, name, status FROM girls WHERE name = 'Natalie';
SELECT * FROM girl_schedules WHERE girl_id = (SELECT id FROM girls WHERE name = 'Natalie');
```

---

## Soubory k editaci

| Soubor | Zmena |
|--------|-------|
| `lib/db.ts` | Pridat novou migraci `dow_revert_shift` (+1 den), zakomentovat starou |

**Celkem: 1 soubor, ~20 radku**

---

## Dulezite poznamky

1. **Migrace je idempotentni** — pouziva `_migrations` tabulku, takze se spusti jen jednou.

2. **Admin editor pise ve spravne konvenci** (Mon=0). Pokud admin od posledniho deploye editoval rozvrh nekterych divek, TY divky MAJI spravna data (protoze editor pise spravne). Revert migrace by je posunul SPATNE. **RESENI:** Revert migrace by mel byt omezeneny na radky ktere NEBYLY editovany po migraci. Ale to je slozite zjistit (nemame `updated_at` na girl_schedules... nebo mozna mame).

3. **KRITICKY BOD:** Pokud admin od deploye 79896a6 EDITOVAL rozvrhy nekterych divek pres admin editor, ty rozvrhy jsou SPRAVNE (editor pise Mon=0 primo). Revert by je rozbil. Implementator musi zjistit jestli od commitu 79896a6 nekdo editoval rozvrhy v adminu.

4. **Bezpecnejsi alternativa:** Misto revertu smazat VSECHNY girl_schedules a znovu naimportovat z `schedules-data.json`. To by garantovalo spravna data. ALE — pokud admin editoval nejake rozvrhy (zmenil smeny, pridal/ubral dny), ty zmeny by se ztratily.

5. **NEJBEZPECNEJSI RESENI:** Pouzit fix-data endpoint `GET /api/admin/fix-data` ke stazeni aktualnich dat z produkce, rucne porovnat s ocekavanym rozvrhem, a napsat presne UPDATE prikazy pro kazdu divku. To je nejpracnejsi ale eliminuje riziko dalsiho posunu.

---

## Doporuceny postup (pro team-lead)

1. **OKAMZITE:** Stahni aktualni rozvrhy z produkce (`GET /api/admin/fix-data`)
2. **OKAMZITE:** Zeptej se uzivatele na spravny rozvrh kazde divky (kdo pracuje kdy)
3. **POTOM:** Implementator napise presne SQL opravy podle odpovedi uzivatele
4. **ALTERNATIVNE:** Pokud uzivatel potvrdí ze `schedules-data.json` je spravny a nikdo od deploye needitoval rozvrhy v adminu → pouzij revert migraci (Krok 1)

---

## Overeni po oprave

Bot by mel na nedeli ukazat:
- Pokud schedules-data.json je spravne: Natalie (10:00-16:00) a Nika (16:30-22:30)
- Pokud nikdo nema nedeli: zadne divky

Kalendar v booking systemu by mel odpovidat.
