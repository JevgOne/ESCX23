# TASK-MOBILE-ADMIN: Admin panel mobile CSS fixes

**Created:** 2026-12-02
**Status:** Plan ready for implementation

---

## Root cause analysis

### Problem 1: Girl detail grid doesn't stack (769-900px gap)

**Symptom:** On tablet widths (769–900px), the two-column girl detail grid doesn't stack to single column.

**Root cause — BREAKPOINT MISMATCH:**
- `.admin-sidebar` hides into hamburger at `max-width: 900px` (line 15468)
- `.girl-detail-grid` stacks to `1fr` only at `max-width: 768px` (line 15662)
- **Gap zone 769–900px:** sidebar is STILL visible (230px wide), so `.admin-main` content area = `~540–670px`. But `.girl-detail-grid` still uses `grid-template-columns: 200px 1fr`, meaning the right column gets only ~308–438px — too cramped for the cards (Telegram link, credentials form, profile data).

**Wait — correction:** At 769–900px the sidebar is **hidden** (hamburger kicks in at ≤900px). So `.admin-main` = full viewport width (~769-900px minus padding). The grid is `200px 1fr`, so right column = ~505-636px. That's actually usable on tablet.

**BUT** — re-reading the sidebar CSS more carefully:
- Line 15468: `@media (max-width: 900px)` → sidebar becomes fixed/off-screen, hamburger shown
- Line 2152-2167: `.admin-shell` is flex, `.admin-sidebar` is 230px
- At `min-width: 901px`, sidebar is always visible inline (230px)

So at **901–1024px** (common tablet landscape), sidebar is **visible** (230px) + padding (32px * 2) = 294px. Content area = `viewport - 294px`. At 901px: content = ~607px. Grid = `200px 1fr` = 200px + 407px. At 1024px: content = ~730px, right col = ~530px.

This is the actual problem zone: **901px+ narrow desktop/tablet** where sidebar is always visible but content is tight. At 768px and below the grid stacks fine.

**But the user specifically said "two-column doesn't stack"** — this means they're seeing the grid still as two columns when they expect it to stack. The most likely scenario: they're testing on a phone (~375-430px) or small tablet and the CSS simply isn't working. Let me check for CSS specificity conflicts.

**REAL root cause found — CSS CONFLICT:**
1. At `@media (max-width: 768px)` (line 15587): `.data-table` gets `display: block` — card layout
2. At `@media (max-width: 768px)` (line 15633): `.admin-main table` gets `display: block; overflow-x: auto`
3. The `.admin-main table` rule (line 15633) **overrides** the card layout! It sets `display: block` on the `<table>` itself but doesn't undo the `thead { display: none }` etc. — however `.admin-main table th, .admin-main table td` sets `white-space: nowrap` which **prevents wrapping** in the card layout cells.

For the girl-detail-grid: The stacking rule at line 15662 IS correct (`grid-template-columns: 1fr` at 768px). The issue is likely that it works, BUT the content inside the stacked column still overflows (long URLs, Telegram activation link with `word-break: break-all` — this should be fine).

**Let me re-examine:** The user said "two-column doesn't stack". The girl-detail-grid default is `200px 1fr`. At 768px it becomes `1fr`. If there's NO issue with the CSS applying, it SHOULD stack. The only way it wouldn't stack:

1. A later rule overrides it — checking the "ADMIN PANEL — MOBILE RESPONSIVE OVERHAUL" block (line 17412+): **NO girl-detail-grid override** in that block. So the 768px rule at line 15662 should be the final word.

2. The breakpoint of 768px doesn't match what they consider "mobile" — they might be testing at 800-900px where the sidebar is hidden but grid is still 2-col.

**CONCLUSION:** The girl-detail-grid stacking breakpoint (768px) should be raised to match the sidebar hide breakpoint (900px) so that when the sidebar hides, the detail grid also stacks. Between 769-900px the grid is 2-col with no sidebar, which is actually OK space-wise, but the user expects stacking.

### Problem 2: DataTable unusable on mobile — CSS conflicts

**Symptom:** Girls list table is unusable on mobile.

**Root cause — THREE CONFLICTING MEDIA QUERY BLOCKS:**

1. **Block A** — `@media (max-width: 768px)` (lines 15416-15437):
   - `.data-table { min-width: 600px; }` — forces horizontal scroll, keeps table layout
   - Makes first column sticky

2. **Block B** — `@media (max-width: 768px)` (lines 15586-15614):
   - `.data-table thead { display: none; }` — hides header
   - `.data-table, .data-table tbody, .data-table tr, .data-table td { display: block; }` — card layout
   - `td::before { content: attr(data-label) }` — labels

3. **Block C** — `@media (max-width: 768px)` (lines 17418-17580) — "MOBILE RESPONSIVE OVERHAUL":
   - `.data-table { display: block; overflow-x: auto; }` — scroll layout (contradicts card layout!)
   - `.data-table thead th, .data-table tbody td { padding: 10px 12px; font-size: 13px; }` — table cell styling (assumes table layout)

4. **Block D** — `@media (max-width: 480px)` (lines 17582-17636):
   - Full card layout AGAIN (duplicates Block B)

**THE CONFLICT:**
- Block A sets `min-width: 600px` → forces table wider than viewport → horizontal scroll
- Block B tries to make it card layout → `display: block` on all elements
- Block C (later in file, wins by cascade) sets `.data-table { display: block; overflow-x: auto }` which is for SCROLL behavior, and sets padding/font on `th` and `td` assuming TABLE layout

**Result:** At 768px, Block B's card layout rules apply, BUT Block C's `.data-table { display: block; overflow-x: auto }` and cell padding rules fight with it. More critically:
- Block A's `min-width: 600px` on `.data-table` PERSISTS even with card layout, potentially causing the card to be 600px wide and scrollable
- Block C's `.admin-main table { display: block; overflow-x: auto }` and `.admin-main table th, .admin-main table td { white-space: nowrap }` (line 15640) conflicts with card layout's wrapping needs

**Additional issue:** The DataTable wrapper uses inline `style={{ overflowX: 'auto' }}` on the outer `<div>`, but the class is NOT `data-table-wrap` — it's just a plain `<div>`. The CSS rule `.data-table-wrap` (line 15417) targets a class that doesn't exist in the JSX. So the sticky first-column styling from Block A never applies (no `.data-table-wrap` class).

### Problem 3: Missing viewport meta on admin layout

The root layout (`app/[locale]/layout.tsx`) does NOT export a `viewport` configuration. Next.js 16 App Router adds a default viewport meta tag, which should include `width=device-width, initial-scale=1`. However, the Studio layout explicitly sets it (line 28-34 of `app/studio/layout.tsx`). The admin layout does NOT set it explicitly. This is likely fine since Next.js default handles it, but should be verified.

---

## Fix plan

### Fix 1: Raise girl-detail-grid stacking breakpoint to 900px

**File:** `app/globals.css`
**What:** Move the `.girl-detail-grid` and `.girl-detail-fields` mobile overrides from the `@media (max-width: 768px)` block to `@media (max-width: 900px)`.

**Changes:**
1. Remove lines 15661-15672 (the girl-detail rules inside the 768px block)
2. Add them inside the existing `@media (max-width: 900px)` block (after line 15536, before the closing `}` of the 900px block):

```css
/* Inside @media (max-width: 900px) — after admin-topbar-pill rule */
.girl-detail-grid {
  grid-template-columns: 1fr;
  gap: 16px;
}
.girl-detail-fields {
  grid-template-columns: 1fr;
  gap: 4px 0;
}
.girl-detail-fields dt {
  margin-top: 8px;
}
```

**Why 900px:** This matches the sidebar hamburger breakpoint. When sidebar hides, detail page stacks — consistent UX. At 901px+ the sidebar is visible and there's enough room for 2-col.

### Fix 2: Resolve DataTable CSS conflicts — single card layout at 768px

**File:** `app/globals.css`

**Step 2a:** Remove Block A's conflicting `min-width: 600px` rule (lines 15421-15422). The `.data-table { min-width: 600px; }` forces the table to be wider than the screen, which breaks card layout. Also remove the sticky first-column rules (lines 15424-15433) since they're meaningless in card layout.

Actually, we should keep Block A's scroll behavior for NON-admin tables (generic `.data-table` might be used elsewhere). **Better approach:** Remove Block A entirely and let Block B (card layout) be the sole 768px behavior for `.data-table`.

**Step 2b:** Remove Block C's conflicting table rules at 768px (lines 17540-17553). These rules set `.data-table { display: block; overflow-x: auto }` and table-layout cell padding, which conflicts with the card layout in Block B. The card layout from Block B should be the only behavior at 768px.

**Step 2c:** Remove the `.admin-main table th, .admin-main table td { white-space: nowrap }` rule (lines 15638-15642) OR make it NOT apply to `.data-table`. This rule prevents text wrapping in card layout cells.

Change to:
```css
.admin-main table:not(.data-table) th,
.admin-main table:not(.data-table) td {
  white-space: nowrap;
  font-size: 12px;
}
```

**Step 2d:** Remove Block D (480px card layout duplicate, lines 17590-17636). It duplicates Block B and is unnecessary — Block B already handles card layout at 768px.

**Step 2e:** Ensure the card layout Block B is complete and clean. The existing rules at lines 15586-15614 are good. Just make sure no later rules override them.

### Fix 3: Add `.data-table-wrap` class to DataTable component (optional)

**File:** `components/admin/DataTable.tsx`

The outer `<div>` has `style={{ overflowX: 'auto' }}` but no className. Add `className="data-table-wrap"` so CSS can target it. However, since we're using card layout (not scroll) on mobile, this is low priority. If we decide to keep scroll behavior for wider tablets, this matters.

**Decision:** Skip this for now. Card layout at 768px is the target.

### Fix 4: Explicit viewport export for admin layout (optional)

**File:** `app/[locale]/(admin)/admin/layout.tsx`

Add viewport export matching the Studio layout:
```ts
import type { Viewport } from 'next';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};
```

**Decision:** Optional — Next.js default viewport should work. Only add if testing reveals zoom/scaling issues on admin pages.

---

## Implementation order

1. **Fix 1** — girl-detail-grid breakpoint (simple, one move)
2. **Fix 2a-2e** — DataTable CSS conflict resolution (careful, must test)
3. **Fix 4** — viewport export (optional, quick)

## Estimated line changes

- ~12 lines removed from 768px block (girl-detail rules + conflicting data-table rules)
- ~8 lines added to 900px block (girl-detail rules)
- ~20 lines removed from "MOBILE RESPONSIVE OVERHAUL" block (conflicting data-table rules)
- ~15 lines removed from 480px block (duplicate card layout)
- ~2 lines changed (admin-main table specificity fix)
- Net: **~45 lines removed, ~10 lines added**

## Risk assessment

- **Low risk:** Fix 1 (breakpoint raise) — straightforward, only affects girl detail page
- **Medium risk:** Fix 2 (DataTable conflicts) — removing CSS rules could affect other admin pages that use DataTable. Need to verify which pages use it:
  - `/admin/divky` — girls list (primary target)
  - `/admin/rezervace` — bookings list
  - `/admin/recenze` — reviews list
  - `/admin/stories` — stories list
  - Any other admin list pages

All these should benefit from card layout on mobile, so removing the conflicting scroll rules is safe.

## Testing checklist

- [ ] Girl detail page stacks to 1 column at 900px and below
- [ ] Girl detail page shows 2 columns at 901px+ (with sidebar visible)
- [ ] Girls list shows card layout at 768px and below
- [ ] Card layout shows data-label pseudo-elements correctly
- [ ] Card layout text wraps properly (no `white-space: nowrap` interference)
- [ ] No horizontal scroll on card layout
- [ ] Other admin DataTable pages (bookings, reviews) also work in card layout
- [ ] 480px narrow phone — cards still look good, buttons are touch-friendly
- [ ] Admin pages at 1024px+ desktop — no changes, table layout intact
