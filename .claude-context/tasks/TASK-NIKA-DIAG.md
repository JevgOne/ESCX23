# TASK-NIKA-DIAG: Diagnostika GCal importu pro Niku (girl_id=25)

## Stav: DIAGNOSTIKA HOTOVA
**Datum:** 2026-12-18
**DB:** Lokální `data/app.db` (1.2 MB, aktualizováno 2026-12-18 16:15)

---

## DŮLEŽITÉ UPOZORNĚNÍ: Lokální vs. produkční DB

Lokální `data/app.db` je **fallback databáze** — `TURSO_DATABASE_URL` a `TURSO_AUTH_TOKEN` jsou v `.env.local` **PRÁZDNÉ**. Produkční DB je na Turso (`libsql://escx23-prod.aws-eu-west-1.turso.io`), ale přihlašovací údaje nejsou lokálně dostupné.

**Níže uvedené výsledky jsou z LOKÁLNÍ DB** — produkční stav se může lišit! Uživatel říká že Nika MÁ připojený GCal, ale v lokální DB to tak není.

---

## Výsledky diagnostických dotazů

### 1. `google_calendar_tokens WHERE girl_id = 25`
```
PRÁZDNÝ VÝSLEDEK — žádný per-girl token
```

### 2. `girls WHERE id = 25`
```
id=25, name=Nika, gcal_calendar_id=NULL, status=active
```
**gcal_calendar_id je NULL** — v lokální DB nemá přiřazený kalendář.

### 3. `gcal_sync_state WHERE girl_id = 25`
```
PRÁZDNÝ VÝSLEDEK — žádný sync state
```
Nikdy neproběhl sync pro Niku (v lokální DB).

### 4. Bookings pro Niku (posledních 20)
```
id  | date       | start  | end   | status    | source     | google_event_id
25  | 2026-10-16 | 15:00  | 16:00 | confirmed | ics_import | NULL
24  | 2026-10-16 | 10:00  | 11:00 | confirmed | ics_import | NULL
28  | 2026-10-14 | 12:30  | 13:30 | completed | ics_import | NULL
27  | 2026-10-14 | 11:15  | 12:15 | completed | ics_import | NULL
26  | 2026-10-14 | 13:40  | 14:40 | completed | ics_import | NULL
23  | 2026-10-14 | 16:15  | 17:15 | completed | ics_import | NULL
22  | 2026-10-14 | 10:00  | 11:00 | completed | ics_import | NULL
21  | 2026-10-14 | 15:00  | 16:00 | completed | ics_import | NULL
19  | 2026-09-25 | 10:00  | 11:00 | completed | ics_import | NULL
15  | 2026-09-23 | 15:00  | 16:00 | completed | ics_import | NULL
14  | 2026-09-23 | 10:00  | 11:00 | completed | ics_import | NULL
```
**11 bookingů, VŠECHNY `ics_import`, ŽÁDNÝ `gcal_import`!**
Všechny mají `google_event_id = NULL`.

### 5. Počet GCal importů
```
source=gcal_import: 0
source=ics_import: 11
```
**NULA GCal importů** — automatický GCal sync nikdy pro Niku nefungoval (v lokální DB).

### 6. Porovnání VŠECH aktivních dívek
```
id | name      | gcal_calendar_id | per_girl_cal | has_sync | last_sync_at
41 | Anetta    | NULL             | NULL         | 0        | NULL
42 | Dana      | NULL             | NULL         | 0        | NULL
21 | Elizabeth | NULL             | NULL         | 0        | NULL
44 | Eliška   | NULL             | NULL         | 0        | NULL
28 | Emily     | NULL             | NULL         | 0        | NULL
31 | Katy      | NULL             | NULL         | 0        | NULL
22 | Luna      | NULL             | NULL         | 0        | NULL
43 | Lyra      | NULL             | NULL         | 0        | NULL
26 | Natalie   | NULL             | NULL         | 0        | NULL
25 | Nika      | NULL             | NULL         | 0        | NULL
27 | Rebeca    | NULL             | NULL         | 0        | NULL
20 | Sara      | NULL             | NULL         | 0        | NULL
```
**ŽÁDNÁ dívka nemá GCal připojený v lokální DB!**
- `google_calendar_tokens`: 0 řádků
- `gcal_shared_token`: 0 řádků
- `gcal_sync_state`: 0 řádků

### 7. DB soubory
```
data/app.db  — 1,290,240 bytes, modified 2026-12-18 16:15
dev.db       — 0 bytes (empty)
```

---

## ZÁVĚR

### Lokální DB NEODPOVÍDÁ produkci

V lokální DB:
- **Žádný** `google_calendar_tokens` záznam (pro žádnou dívku)
- **Žádný** `gcal_shared_token` (sdílený Google účet)
- **Žádný** `gcal_sync_state` (sync nikdy neběžel)
- Všechny Nikiny bookings jsou z `ics_import` (manuální jednorázový import v `lib/db.ts` migration)
- `girls.gcal_calendar_id` je NULL pro VŠECHNY dívky

Uživatel říká že Nika MÁ připojený kalendář → tato data existují **pouze na produkční Turso DB**.

### Co je potřeba

**Pro skutečnou diagnostiku je potřeba přístup k produkční Turso DB:**

1. **Získat Turso credentials** — buď:
   - `turso db tokens create escx23-prod` (Turso CLI)
   - Nebo z Vercel dashboard → Environment Variables → TURSO_AUTH_TOKEN
   
2. **Spustit diagnostické dotazy na produkci:**
   ```bash
   turso db shell escx23-prod
   # nebo
   curl -H "Authorization: Bearer $TURSO_AUTH_TOKEN" \
     "$TURSO_DATABASE_URL/v2/pipeline" \
     -d '{"requests":[{"type":"execute","stmt":{"sql":"SELECT * FROM google_calendar_tokens WHERE girl_id = 25"}}]}'
   ```

3. **Nebo použít produkční cron endpoint:**
   ```bash
   curl -H "Authorization: Bearer a2df2eaa68d407606a321af66b248509ec7beaa789fc210d559e6f74f8d5390f" \
     "https://www.lovelygirls.cz/api/cron/gcal-sync"
   ```
   Toto spustí sync a vrátí JSON s výsledky — z logu uvidíme kolik dívek má GCal.

---

## Alternativa: Vytvořit admin diagnostický endpoint

Pokud nechceme přistupovat přímo k Turso, můžeme vytvořit dočasný admin API endpoint:

```
GET /api/admin/gcal-diag?girl_id=25
```

Který by vrátil:
1. Záznam z `google_calendar_tokens`
2. `girls.gcal_calendar_id`
3. `gcal_sync_state`
4. Posledních 10 bookingů z `gcal_import`
5. Stav `gcal_shared_token`

Tento endpoint by byl chráněný `requireBookingAdmin()` a byl by smazán po vyřešení problému.
