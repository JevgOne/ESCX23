# TASK-ARRIVAL: Nika nemůže potvrzovat příchod klienta — Research

## Stav: HOTOVO
**Datum:** 2026-12-18

---

## 1. Auth v booking sekci

**Soubor:** `lib/auth.ts`

Tři úrovně auth:

| Funkce | Povolené role | Kde se používá |
|--------|---------------|----------------|
| `requireBooking()` (L196) | admin, manager, operator | Všechny `/booking/*` stránky |
| `requireBookingAdmin()` (L211) | admin only | `/booking/girls`, `/booking/audit`, `/booking/users`, `/booking/settings` |
| `requireGirl()` (L186) | girl only | `/studio/*` stránky |

**Klíčové:** Pokud user s rolí `girl` přistoupí na `/booking/*`, je automaticky přesměrován na `/studio/dashboard`.

## 2. Role a oprávnění

| Role | Přístup | Může měnit status bookingu |
|------|---------|---------------------------|
| `admin` | `/booking/*` + `/admin/*` | Ano, z JAKÉHOKOLI stavu do jakéhokoli |
| `manager` | `/booking/*` (ne admin-only) | Ano, s omezenými přechody (viz bod 3) |
| `operator` | `/booking/*` (ne admin-only) | Ano, s omezenými přechody + MUSÍ zadat důvod u cancel |
| `girl` | Pouze `/studio/*` | Pouze vlastní bookings: confirmed→in_progress, in_progress→completed |

## 3. updateBookingStatus() — oprávnění

**Soubor:** `lib/booking-actions.ts`, L788-1036

```typescript
export async function updateBookingStatus(bookingId, newStatus, cancelReason?) {
  const user = await requireBooking(); // vyžaduje admin/manager/operator
  const isAdmin = user.role === 'admin';
  
  // Admin může měnit z JAKÉHOKOLI stavu
  if (!isAdmin) {
    const allowedTransitions = {
      pending: ['confirmed', 'declined', 'cancelled_client'],
      confirmed: ['completed', 'in_progress', 'no_show', 'cancelled_client', 'cancelled_girl', 'rescheduled'],
      in_progress: ['completed', 'no_show'],
    };
    // Pokud přechod není povolený → error
  }
  
  // Operator MUSÍ zadat cancel_reason pro cancelled/declined
  if (!isAdmin && ['cancelled_client', 'cancelled_girl', 'declined'].includes(newStatus)) {
    if (!cancelReason) return { error: 'Musis zadat duvod zruseni' };
  }
}
```

**Povolené přechody pro operator/manager:**
- `pending` → confirmed, declined, cancelled_client
- `confirmed` → **completed**, in_progress, no_show, cancelled_client, cancelled_girl, rescheduled
- `in_progress` → **completed**, no_show

**Takže operator/manager MŮŽE měnit confirmed → completed** (= "Přišel").

## 4. CalendarContextMenu — akce "Přišel"

**Soubor:** `components/booking/CalendarContextMenu.tsx`

### Jak se menu objevuje:
- **Pravé tlačítko myši** (`contextmenu` event) na element s `data-booking-id`
- Hledá booking blok v kalendáři (day view nebo week view)

### Podmínky zobrazení tlačítka "Přišel" (L314-321):
```tsx
{isActive && (
  <>
    <button className="ctx-item ctx-success" onClick={handleCompleted}>
      Prisel
    </button>
    ...
  </>
)}
```

Kde `isActive = ['confirmed', 'pending', 'in_progress'].includes(s)`.

### Co volá handleCompleted (L150-158):
```typescript
const handleCompleted = () => {
  if (!menu) return;
  const id = menu.bookingId;
  setMenu(null);
  startTransition(async () => {
    await updateBookingStatus(id, 'completed');
    router.refresh();
  });
};
```

Volá `updateBookingStatus(id, 'completed')` z `lib/booking-actions.ts` — to je server action, vyžaduje `requireBooking()`.

### Problém s context menu na mobilu:
- **Context menu se otevírá přes `contextmenu` event** = pravé tlačítko myši
- Na mobilních zařízeních je to **long-press**, ale některé prohlížeče to interpretují jako nativní kontextové menu (kopírovat/vložit)
- CalendarMobileList nemá žádné inline akce — klik vede na BookingDetailOverlay

## 5. BookingDetailOverlay — alternativní cesta

**Soubor:** `components/booking/BookingDetailOverlay.tsx`

Na mobilu místo context menu se kliknutím na booking otevře detail overlay. Ten má:

```tsx
// L18: const isAdmin = userRole === 'admin';
// L24: const isFinalized = ['completed', 'no_show', 'cancelled_...'].includes(b.status);

{isFinalized && !isAdmin ? (
  // "Uzavreno" — žádná akce
) : isFinalized && isAdmin ? (
  // Admin může zrušit i finalizovanou
) : (
  // Aktivní booking — tlačítka:
  <button onClick={() => handleAction('completed')}>Dokonceno</button>
  <button onClick={() => handleAction('no_show')}>No-show</button>
  <button onClick={() => handleAction('cancelled_client')}>Zrusit</button>
)}
```

**Tlačítko "Dokonceno"** = ekvivalent "Přišel". Viditelné pro VŠECHNY role (admin/manager/operator) u aktivních bookingů.

Volá `handleAction('completed')` → `doStatusChange('completed')` → `updateBookingStatus(b.id, 'completed')`.

**Pro admina:** Bez potvrzení (line 86-87, confirmMsg je undefined pro 'completed').
**Pro operátora:** Bez potvrzení (cancel akce vyžadují reason, completed ne).

## 6. Možné příčiny problému "Nika nemůže potvrzovat"

### Scénář A: Nika je GIRL (role = 'girl')
- **Přístup k /booking/* je ZABLOKOVANÝ** — redirect na /studio/dashboard
- Nika vidí jen Studio Dashboard
- Tam je `StudioBookingActions` s tlačítkem "Klient dorazil"
- **ALE** dva bugy v `app/studio/dashboard/page.tsx`:
  1. **L57:** Confirmed bookings po konci end_time → auto-classified jako `done` → tlačítko zmizí
  2. **L271:** Jen `next` a `in_progress` bookings zobrazují akční tlačítka, `later` bookings ne

### Scénář B: Nika je OPERATOR (role = 'operator')
- Přístup k /booking/calendar — ANO
- Context menu "Přišel" — funguje na desktopu (pravé tlačítko)
- Na mobilu: context menu nemusí fungovat (long-press interference)
- BookingDetailOverlay: tlačítko "Dokonceno" by mělo být viditelné
- **Možný problém:** Na mobilu chybí spolehlivá cesta k "Přišel"

### Scénář C: Nika nemá účet
- Pokud nikdo nevytvořil účet přes admin panel (admin/divky/25 → Přihlašovací údaje)
- Nemůže se přihlásit vůbec

## 7. DOPORUČENÍ — potřebujeme vědět od uživatele

1. **Jakou roli má Nika?** — girl nebo operator?
2. **Kde se pokouší potvrdit?** — Studio Dashboard nebo Booking Calendar?
3. **Co vidí?** — Chybí tlačítko? Chybová hláška? Redirect?
4. **Desktop nebo mobil?**

## 8. Nejpravděpodobnější příčina

Nika je **girl** a používá **Studio Dashboard**. Bugy v `classifyBooking()` způsobují, že:
- Pokud booking skončil (end_time < now) a není confirmed → tlačítko zmizí
- Pokud má víc bookingů za den → jen první má tlačítko

**Fix:** `app/studio/dashboard/page.tsx`
- L57: Odstranit `if (currentMin >= eh * 60 + em && status === 'confirmed') return 'done';`
- L271: Přidat `|| detailBooking.state === 'later'` do podmínky zobrazení StudioBookingActions
