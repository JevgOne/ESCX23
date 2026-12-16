# TASK-CRON-CONFIRM: Analýza chybějící potvrzovací notifikace

**Created:** 2026-12-02
**Status:** Analýza hotová — žádný bug

---

## Situace

Uživatel udělal rezervaci u Aliny 1.12. (Út) na 16:30-17:30 přes TG bota. Vše proběhlo v 11:40 — booking vytvořen, žádost o potvrzení přišla okamžitě, klient potvrdil okamžitě. Ale žádný CRON reminder před příchodem nepřišel.

---

## 1. Cron konfigurace (vercel.json)

```json
{
  "path": "/api/cron/booking-confirmations",
  "schedule": "*/15 * * * *"
}
```

Cron běží každých 15 minut. Auth přes `Bearer ${CRON_SECRET}` header. **Konfigurace je správná.**

---

## 2. Confirmation flow — dvě větve

### Větev A: Nový klient (needs_confirmation=1)

Booking vytvořen jako `status=pending`, `confirmation_step=0`.

| Step | Kdy | Co se stane |
|------|-----|-------------|
| 0→1 | `confirmation_due_at` (start - 2h) | Cron pošle 2h reminder s tlačítky |
| 1→cancel NEBO 1→2 | +5 min po step 1 | Klient nepotvrdí → auto-cancel. Potvrdí → step=2 |
| 2→3 | 1h před startem | Cron pošle 2. reminder |
| 3→cancel NEBO 3→4 | +5 min po step 3 | Klient nepotvrdí → auto-cancel. Potvrdí → step=4, status=confirmed |

### Větev B: Vracející se klient (needs_confirmation=0)

Booking vytvořen jako `status=confirmed`, `confirmation_step=0`.

| Step | Kdy | Co se stane |
|------|-----|-------------|
| 0→1 | 1h před startem | Cron Step 1e pošle 1h reminder s tlačítky (ALE jen pokud `confirmed_at IS NULL`) |

**Podmínka Step 1e (řádek 179-184):**
```sql
WHERE b.needs_confirmation = 0
  AND b.status = 'confirmed'
  AND b.confirmed_at IS NULL    ← KLÍČOVÉ
  AND b.confirmation_step = 0
  AND b.date = ? AND b.start_time <= ?
```

---

## 3. Co se stalo u Aliny (1.12., 16:30)

**Booking vytvořen v 11:40.** Uživatel říká "vše proběhlo okamžitě" — to znamená:

### Určení větve:
- `isNewClient` = `visits === 0 || trustLevel === 'new'` (řádek 200/584)
- Pokud uživatel NENÍ nový klient → Větev B (confirmed, needs_confirmation=0)
- Pokud uživatel JE nový klient → Větev A (pending, needs_confirmation=1)

### Problém "okamžité potvrzení":
- Uživatel říká že žádost o potvrzení přišla OKAMŽITĚ v 11:40
- **Větev A:** Cron posílá 2h reminder teprve v `confirmation_due_at` = 16:30 - 2h = **14:30**. Nemohl přijít v 11:40!
- **Jediné co přijde v 11:40:** Antispam reminder (30 min po vytvoření = 12:10) — NE, to taky ne
- **Co přijde IHNED:** Potvrzení vytvoření bookingu (řádek 731-743) s tlačítkem "Zrušit rezervaci"

**HYPOTÉZA:** Uživatel zaměnil potvrzení vytvoření (okamžitá zpráva "Vaše rezervace #CODE je vytvořena") za žádost o potvrzení. Skutečná žádost o potvrzení přijde teprve od cronu.

### Pokud je vracející se klient (Větev B):
- Booking je rovnou `confirmed`, `needs_confirmation=0`
- Step 1e reminder přijde 1h před startem = **15:30**
- **ALE:** Step 1e kontroluje `confirmed_at IS NULL`. Pokud klient klikl na "Potvrzuji příchod" na antispam reminderu (12:10), `confirmed_at` se nastaví a Step 1e SE NEPOŠLE!

### Pokud je nový klient (Větev A):
- confirmation_due_at = 14:30 → 2h reminder přijde v ~14:30 (cron interval 15 min)
- Pokud potvrdil → step=2
- 1h reminder přijde v ~15:30 (step 2→3)
- Pokud potvrdil → step=4, status=confirmed
- **Po step=4 žádný další reminder NEEXISTUJE**

---

## 4. ROOT CAUSE: Po potvrzení klientem žádný arrival reminder neexistuje

**Pro nové klienty (Větev A):**
- Po step=4 (klient 2x potvrdil) → booking je `confirmed` s `confirmation_step=4`
- **Žádný další reminder "jdete k nám za hodinu" SE NEPOSÍLÁ**
- Step 1e (řádek 173-228) kontroluje `needs_confirmation = 0` — nový klient má `needs_confirmation = 1`, takže Step 1e ho IGNORUJE

**Pro vracející se klienty (Větev B):**
- Step 1e pošle 1h reminder, ALE jen pokud `confirmed_at IS NULL`
- Pokud klient potvrdil antispam reminder (klik na bk_remind_ok), `confirmed_at` se nastaví (řádek 1805) → Step 1e se nepošle

**ZÁVĚR:** Systém NEMÁ "pre-arrival reminder" jako samostatný krok. Confirmation flow končí po posledním potvrzení. Jediný "reminder" je buď:
- Antispam check (30 min po vytvoření)
- 2h/1h confirmation requests (pro nové klienty)
- 1h reminder pro vracející se klienty (ale jen pokud ještě neklikli confirm)

---

## 5. TG bot — komu posílá zprávy

**Při vytvoření bookingu** (řádek 745-854):
1. **Klientovi** → potvrzení vytvoření s tlačítkem "Zrušit" (řádek 737-743)
2. **Operátorům** → notifikace o nové rezervaci (řádek 816-824, role='operator')
3. **Dívce** → notifikace o nové rezervaci, ALE jen pokud má směnu v daný den (řádek 827-854)

**Cron remindery:**
- Všechny confirmation remindery jdou **KLIENTOVI** (přes `bc.telegram_id`)
- Step 6 (arrival escalation) jde **MANAŽERŮM/ADMINŮM** (řádek 550-556)
- Klientovi se neposílá "divka nepotvrdila příchod"

---

## 6. Doporučení

Pokud chceme aby klient dostal "arrival reminder" (např. "Za hodinu máte schůzku s Alinou"):

**Chybí feature:** Po úspěšném confirmation flow (step=4 pro nové, nebo confirmed pro vracející se) by měl existovat **finální reminder ~1h nebo ~30min před startem** bez požadavku na další akci.

**Navrhované řešení:** Přidat nový cron step (nebo rozšířit Step 1e) který pošle informační reminder (bez tlačítek) pro všechny confirmed bookings s `date = today` a `start_time` za 30-60 minut, bez ohledu na `confirmed_at` nebo `needs_confirmation`.
