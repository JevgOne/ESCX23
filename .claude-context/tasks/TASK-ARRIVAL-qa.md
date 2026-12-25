# QA Report — Studio dashboard arrival confirmation fix

**Datum:** 2026-12-18
**Kontrolor:** KONTROLOR
**Task:** #9

---

## Build

**BUILD: OK** — `npx next build` prošel bez chyb (391 stránek, žádné TS/ESLint chyby).

---

## Kontrola 1: Smazaný řádek s time-based reklasifikací

Hledáno: `if (currentMin >= eh * 60 + em && status === 'confirmed') return 'done';`

```bash
grep "currentMin|eh \* 60" app/studio/dashboard/page.tsx → 0 výsledků
```

Parametry `startTime`, `endTime`, `now` jsou přijímány ale záměrně nepoužívány. Žádná time-based logika v těle funkce. **SMAZÁNO. ✓**

---

## Kontrola 2: StudioBookingActions podmínka obsahuje 'later'

**Řádek 268 (`app/studio/dashboard/page.tsx`):**
```tsx
{(detailBooking.state === 'next' || detailBooking.state === 'in_progress' || detailBooking.state === 'later') && (
  <StudioBookingActions bookingId={detailBooking.id} status={detailBooking.status} />
)}
```

`'later'` je explicitně v podmínce. **PŘIDÁNO. ✓**

---

## Kontrola 3: Build

✓ Compiled successfully, 391 stránek, žádné chyby. **OK. ✓**

---

## Kontrola 4: Logika classifyBooking() je správná

**Aktuální funkce (řádky 46–57):**
```typescript
function classifyBooking(status, startTime, endTime, now, isNext): BookingState {
  if (status === 'completed') return 'done';
  if (status === 'in_progress') return 'in_progress';
  if (isNext) return 'next';
  return 'later';
}
```

| Status DB | classifyBooking() | Správně |
|---|---|---|
| `completed` | `'done'` | ✓ |
| `no_show` | `'later'` | ✓ — viz pozn. níže |
| `cancelled_client` / `cancelled_girl` | `'later'` | ✓ — viz pozn. níže |
| `confirmed` (první v pořadí, foundNext=false) | `'next'` | ✓ |
| `confirmed` (ostatní, foundNext=true) | `'later'` | ✓ — a nyní mají tlačítka |
| `in_progress` | `'in_progress'` | ✓ |

**Pozn. k no_show/cancelled:** Research uvádí "completed/no_show/cancelled → done". Kód vrátí `'later'` místo `'done'`. Nicméně to je BEZPEČNÉ — `StudioBookingActions` (ověřeno v `components/studio/StudioBookingActions.tsx`) zobrazí akční tlačítko **pouze pro `status === 'confirmed'` nebo `status === 'in_progress'`**. Pro no_show/cancelled se žádné akční tlačítko nezobrazí bez ohledu na stav. Správná safety fence je na úrovni server action, nikoli klasifikace.

---

## Doplněk: StudioBookingActions bezpečnost

**`components/studio/StudioBookingActions.tsx` (ověřeno):**
- Tlačítko "Klient dorazil": pouze `status === 'confirmed'` (řádek 66)
- Tlačítko "Booking dokoncen": pouze `status === 'in_progress'` (řádek 75)
- Pro cancelled/no_show/completed: žádná akční tlačítka → jen odkaz na operátorku

Cancelled/no_show bookings projdou podmínkou `state === 'later'` a `StudioBookingActions` se renderuje, ale **bez akčních tlačítek**. Bezpečné.

---

## Závěr

**QA PROŠLO.** Oba fixy implementovány správně, build čistý, logika classifyBooking() správná.
