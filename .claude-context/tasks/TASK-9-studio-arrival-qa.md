# QA Report — Studio dashboard arrival confirmation fix

**Datum:** 2026-12-18
**Kontrolor:** KONTROLOR
**Task:** #9

---

## Build

**BUILD: OK** — `npx next build` prošel bez chyb. ✓ Compiled successfully in 5.4s.

---

## Fix 1: classifyBooking() neklasifikuje confirmed bookings jako done po konci času

**Soubor:** `app/studio/dashboard/page.tsx:46–57`

**Ověření:**
```
function classifyBooking(status, startTime, endTime, now, isNext):
  if status === 'completed' → 'done'
  if status === 'in_progress' → 'in_progress'
  if isNext → 'next'
  return 'later'
```

Parametry `startTime`, `endTime`, `now` jsou přijímány ale záměrně nepoužívány — čas konce se **netestuje vůbec**. Pouze `status === 'completed'` (explicitně nastavený DB status) vrátí `'done'`.

Confirmed booking po konci času → `isNext` = false (foundNext už true nebo b.status !== 'confirmed') → vrátí `'later'`. Nikdy `'done'`. **FIX OVĚŘEN. ✓**

---

## Fix 2: StudioBookingActions se zobrazuje i pro state 'later'

**Soubor:** `app/studio/dashboard/page.tsx:268–273`

**Ověření:**
```tsx
{(detailBooking.state === 'next' ||
  detailBooking.state === 'in_progress' ||
  detailBooking.state === 'later') && (
  <StudioBookingActions bookingId={detailBooking.id} status={detailBooking.status} />
)}
```

`'later'` je explicitně v podmínce. StudioBookingActions se zobrazí pro `next`, `in_progress` i `later`. Pro `done` se nezobrazí (správně — hotové rezervace akce nepotřebují). **FIX OVĚŘEN. ✓**

---

## Logika klasifikace — konzistence

Volání `classifyBooking` na řádku 200:
```ts
classifyBooking(b.status, b.startTime, b.endTime, now, !foundNext && b.status === 'confirmed')
```

`isNext` = `true` pouze pro první confirmed booking v řadě (foundNext=false). Jakmile je jeden označen jako `next`, všechny další confirmed jdou do `later`. **Správné chování. ✓**

---

## Závěr

Oba fixy jsou správně implementovány. Build prošel. Žádné problémy.
