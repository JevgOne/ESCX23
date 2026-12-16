# QA: Booking flow fixy + neaktivní holky (Task #22)

**QA provedeno:** 2026-12-02
**Kontrolor:** kontrolor
**Soubory:** `lib/telegram-ai/booking-flow.ts`, `app/booking/girls/page.tsx`
**Status:** PASS

---

## #11 — Slot generation 30min grid

**Řádek 2204:** `for (let m = roundedShiftStart; m < shiftEndMin; m += 30)`

- Iterace po 30 minutách — PASS
- `roundedShiftStart = Math.ceil(shiftStartMin / 15) * 15` — správné zaokrouhlení start offsetu
- Po blokaci: `Math.ceil((b.end + breakMinutes) / 15) * 15` přidává kandidáty po blocích

## #13 — Antispam bypass guard

**Řádky 1908–1913:**
```ts
if (needsConfirmation && (step === 0 || step === 2)) {
  await sendMessage(chatId, `👍 <b>${girlName}</b>...`);
  ...
}
```

- Guard zabraňuje antispam reminderu obejít two-step confirmation — PASS
- Komentář: `// Do NOT let antispam reminder bypass the proper confirmation steps`

## #14 — Conflict check UNION ALL (bookings + locks + drafts)

**Řádky 549–564:**
```sql
SELECT id, 'booking' AS src FROM bookings_v2 ...
UNION ALL
SELECT id, 'lock' AS src FROM slot_locks ...
UNION ALL
SELECT id, 'draft' AS src FROM booking_drafts ...
```

- Všechny 3 tabulky zahrnuty jedním dotazem — PASS
- Drafts filtrované: `session_id != ?` (vylučuje sebe), `step = 'confirm'`, `is_converted = 0`

## #15 — Batch queries v filterGirlsWithSlots

**Řádky 2241–2262:** `Promise.all([bookingsAll, draftsAll, locksAll, configsAll])`

- 4 dotazy najednou pro všechny holky na daný den — PASS
- Komentář: `// Uses 3 queries total ... instead of 3 per girl`
- Voláno z `showWeekOverview` (řádek 1151) a `showDaySlots` (řádek 1194)

## #16 — Slot lock error logging

**Řádek 707:** `.catch((e) => console.error('[booking-flow] slot lock update failed:', e))`

- UPDATE slot_lock po vytvoření bookingu má logging — PASS
- INSERT slot_lock catch (řádek 597): záměrně bez logu — selhání = race condition, uživatel dostane `flow.slot_locked` zprávu a draft expiruje (správné chování)

## #17 — Trust score recheck v handleConfirm

**Řádky 537–546:**
```ts
// Recheck trust score at confirm time (may have changed since flow start)
const trustCheck = await db.execute({ sql: 'SELECT trust_score FROM booking_clients WHERE id = ?', ... });
if (Number(trustCheck.rows[0]?.trust_score ?? 100) < 40) {
  await sendMessage(chatId, t(lang, 'error.blocked_low_trust'));
  await expireDraft(sessionId);
  return;
}
```

- Recheck při potvrzení (nejen při startu flow) — PASS

## #18 — Orphaned drafts cleanup

**Řádky 1320–1325:**
```ts
// Expire any existing registration drafts for this chat (prevent orphans)
await db.execute({
  sql: `UPDATE booking_drafts SET expires_at = datetime('now', '-1 second')
        WHERE telegram_chat_id = ? AND step IN ('awaiting_name', 'awaiting_phone') ...`
})
```

- Čistí awaiting_name + awaiting_phone drafty při startu nové registrace — PASS

## #19 — client_number retry loop

**Řádky 1383–1403:** `for (let attempt = 0; attempt < 3; attempt++)`

- 3 pokusy při UNIQUE constraint kolizi — PASS
- `console.warn('[booking-flow] client_number collision ..., retrying...')` při kolizi
- Po 3 neúspěšných pokusech hodí výjimku (`if (attempt === 2) throw e`)

## #21 — WHERE g.status = 'active' v booking/girls

**`app/booking/girls/page.tsx` řádek 25:** `WHERE g.status = 'active'`

- Neaktivní a skryté holky se nezobrazují v StudioFlow girls listu — PASS

---

## Build

```
✓ Compiled successfully in 4.1s
Finished TypeScript in 5.1s — 0 errors
```

---

## Souhrn

| Fix | Kde | Stav |
|-----|-----|------|
| #11: 30min grid | booking-flow.ts:2204 | PASS |
| #13: antispam guard | booking-flow.ts:1908 | PASS |
| #14: UNION ALL conflict check | booking-flow.ts:549–564 | PASS |
| #15: batch queries filterGirlsWithSlots | booking-flow.ts:2241 | PASS |
| #16: slot lock error log | booking-flow.ts:707 | PASS |
| #17: trust score recheck | booking-flow.ts:537 | PASS |
| #18: orphaned drafts cleanup | booking-flow.ts:1320 | PASS |
| #19: client_number retry loop | booking-flow.ts:1383 | PASS |
| #21: WHERE status='active' | booking/girls/page.tsx:25 | PASS |
| Build | — | PASS |

**Celkový verdikt: APPROVED**
