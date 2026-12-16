# TASK-FIX-TRUST-LEVEL: Cizinec140301 má 2 návštěvy ale trust level Stálý

## Stav: ANALYZOVÁNO
**Datum:** 2026-12-01

---

## Analýza konkrétního klienta

Klient Cizinec140301 (LG-395):
- **total_visits = 2**
- **trust_level = 'regular'** (Stálý)
- Podle `calculateTrustLevel()`: 2 visits → `verified`, ne `regular`

### Jak se to mohlo stát:

**Varianta 1 (nejpravděpodobnější): Admin manuálně nastavil trust level**
- `ClientTrustActions` komponenta umožňuje adminovi měnit trust level tlačítky
- `updateClientTrustLevel()` v `client-actions.ts` akceptuje jakýkoliv validní level
- Admin mohl kliknout na "Stálý" v UI

**Varianta 2: Bug v auto-progresi (systémový problém)**
- Existují DVA code paths pro dokončení bookingu, z nichž jen JEDEN aktualizuje trust level

---

## NALEZENÝ BUG: Chybějící trust recalculation v booking-actions.ts

### Problém:
V `lib/booking-actions.ts`, funkce `updateBookingStatus()`:

**Když admin/operator změní status na `completed` (řádky 619-630):**
```typescript
if (newStatus === 'completed') {
  await db.execute({
    sql: 'UPDATE booking_clients SET total_visits = total_visits + 1 ...',
    args: [Number(booking.client_id)],
  });
  // Chybí: updateTrustScore(clientId, 'completed_visit')
  // Chybí: calculateTrustLevel() + UPDATE trust_level
}
```

**Porovnání s `lib/studio-booking-actions.ts` (když dívka kompletuje):**
```typescript
// 1. Increment total_visits ✓
// 2. updateTrustScore(clientId, 'completed_visit') ✓  ← CHYBÍ v booking-actions.ts
// 3. calculateTrustLevel(visits, noShows) ✓             ← CHYBÍ v booking-actions.ts
// 4. UPDATE trust_level ✓                               ← CHYBÍ v booking-actions.ts
// 5. checkLoyaltyDiscount ✓                             ← CHYBÍ v booking-actions.ts
```

### Důsledky:
- Bookings dokončené přes admin/operator panel: **trust level se nikdy auto-aktualizuje**
- Trust score se nikdy nezvýší (+10 za completed visit)
- Loyalty discount se nikdy nekontroluje
- Klient může mít 10 návštěv ale stále trust_level = 'new'

### Také chybí pro no_show:
Admin no_show (řádek 609-617) správně volá `updateTrustScore(clientId, 'no_show')`, ALE nevolá `calculateTrustLevel()` pro auto-demotion.

---

## IMPLEMENTAČNÍ PLÁN

### Fix 1: Přidat trust recalculation do booking-actions.ts

**Soubor:** `lib/booking-actions.ts`, za blok na řádcích 619-630

```typescript
if (newStatus === 'completed') {
  const clientId = Number(booking.client_id);
  
  // Existing: increment visits + spent
  await db.execute({ ... }); // existing code
  
  // ADD: Trust score +10
  const { updateTrustScore } = await import('./trust-score');
  await updateTrustScore(clientId, 'completed_visit', undefined, bookingId).catch(() => {});
  
  // ADD: Recalculate trust level
  const { calculateTrustLevel, checkLoyaltyDiscount } = await import('./booking-loyalty');
  const clientRes = await db.execute({
    sql: 'SELECT total_visits, no_show_count, trust_level, telegram_id FROM booking_clients WHERE id = ?',
    args: [clientId],
  });
  if (clientRes.rows.length > 0) {
    const c = clientRes.rows[0];
    const visits = Number(c.total_visits);
    const noShows = Number(c.no_show_count);
    const currentTrust = String(c.trust_level);
    
    const newTrust = calculateTrustLevel(visits, noShows);
    if (newTrust !== currentTrust) {
      await db.execute({
        sql: 'UPDATE booking_clients SET trust_level = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        args: [newTrust, clientId],
      });
    }
    
    // Check loyalty discount
    const telegramId = c.telegram_id ? String(c.telegram_id) : null;
    const discount = checkLoyaltyDiscount(visits, newTrust);
    if (discount.eligible && telegramId) {
      const { sendMessage } = await import('./telegram');
      await sendMessage(telegramId, [
        `🎉 Gratulujeme! Toto byla vase ${discount.visitNumber}. navsteva!`,
        `💰 Ziskali jste slevu ${discount.amount} Kc na dalsi rezervaci.`,
        '',
        'Sleva bude automaticky aplikovana pri dalsi rezervaci.',
      ].join('\n')).catch(() => {});
    }
  }
}
```

### Fix 2: Přidat trust recalculation i pro no_show
Po řádku 616, přidat recalculation.

### Fix 3 (volitelný): Opravit konkrétního klienta
Buď:
- Admin ručně změní trust level zpět na 'verified' v UI
- Nebo jednorázový SQL: `UPDATE booking_clients SET trust_level = 'verified' WHERE client_number = 'LG-395' AND total_visits < 5`
- Nebo refaktoring: přidat cron/migration co přepočítá trust level pro VŠECHNY klienty

### Fix 4: regularSince nekonzistence v client-queries.ts
Řádek 287: `regularSince: Number(r.total_visits) >= 3 ? 3 : null`
- Používá threshold 3, ale regular level vyžaduje 5
- Mělo by být `>= 5 ? 5 : null` (nebo lépe: kontrolovat skutečný trust_level)

---

## SOUBORY K EDITACI

| Soubor | Řádky | Změna |
|--------|-------|-------|
| `lib/booking-actions.ts` | ~619-630 | Přidat trust score + trust level recalculation + loyalty check |
| `lib/booking-actions.ts` | ~609-617 | Přidat trust level recalculation po no-show |
| `lib/client-queries.ts` | ~287 | Fix regularSince threshold (3→5) |

## RIZIKOVÁ ÚROVEŇ
**MEDIUM** — business logika (trust level + loyalty), ale změna je additivní (přidáváme chybějící volání, neměníme existující). Testovat na staging.
