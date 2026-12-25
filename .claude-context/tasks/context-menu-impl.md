# Calendar Context Menu — Implementation Report

**Date:** 2026-12-17
**Task:** #11 — Pridat "Zruseno divkou" a "Neprisel" do praveho tlacitka mysi v kalendari

---

## What was done

### `components/booking/CalendarContextMenu.tsx`

**New handlers:**
- `handleNoShow()` — confirm() dialog, calls `updateBookingStatus(id, 'no_show')`, router.refresh()
- `handleCancelledGirl()` — prompt() for reason, calls `updateBookingStatus(id, 'cancelled_girl', reason)`, router.refresh()
- `handleCancelledClient()` — renamed from old `handleDelete`, confirm() dialog, calls `updateBookingStatus(id, 'cancelled_client')`

**New menu order:**
1. Detail (eye icon)
2. Posunout cas (clock icon)
3. Prehodit na jinou divku (people icon)
4. --- separator ---
5. **Neprisel** (orange/warning triangle icon) — `.ctx-warn`
6. **Zruseno divkou** (pink/purple X icon) — `.ctx-purple`
7. --- separator ---
8. **Zrusit klientem** (red trash icon, danger) — renamed from "Smazat"

**New CSS classes:**
- `.ctx-warn` — orange text (#f59e0b), orange hover background
- `.ctx-purple` — pink/fuchsia text (#d946ef), pink hover background

**Other changes:**
- Menu height estimate increased from 200px to 320px (viewport bounds check)

---

## Files changed

| File | Change |
|------|--------|
| `components/booking/CalendarContextMenu.tsx` | 3 new handlers, 2 new menu items, 2 new CSS classes, renamed "Smazat" → "Zrusit klientem" |

---

## Verification

- TypeScript compiles cleanly
- No unused functions (old `handleDelete` fully replaced)
