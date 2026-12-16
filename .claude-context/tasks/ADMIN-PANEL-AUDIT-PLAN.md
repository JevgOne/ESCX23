# Admin Panel Audit & Improvement Plan

**Date:** 2026-10-08
**Scope:** Full visual/UX audit of `/admin/*` pages
**Already done (DO NOT touch):** Sidebar groups + SVG icons, Dashboard StatCards with SVG icons, Fotky API route fix

---

## 1. OVERALL ASSESSMENT

The admin panel is **functional and well-structured**. The sidebar, dashboard, and most CRUD pages follow a consistent pattern using `AdminTopbar`, `DataTable`, and shared CSS classes. However, there are several areas where visual polish, consistency, and UX can be improved.

### What works well:
- Sidebar: clean grouped navigation with SVG icons and notification badges
- Dashboard: stat cards with tones (default/warn/good), quick action cards
- DataTable component: reusable, consistent across pages
- Mobile responsive: hamburger sidebar, table horizontal scroll, 480px card layout
- Edit form (girl): excellent sectioned design with numbered steps (gf2 system)
- Login page: polished glassmorphism design
- Schedule page: rich interactive UI with 7-day grid, mobile list view, shift presets
- Stories page: dedicated CSS classes, proper card grid with status indicators

### Issues found:

---

## 2. CONSISTENCY PROBLEMS

### 2.1 Hardcoded locale `/cs/` in links (CRITICAL)
**Files affected:** divky/page.tsx, blog/page.tsx, faq/page.tsx, pobocky/page.tsx, cenik/page.tsx, slevy/page.tsx, aplikace/page.tsx
**Problem:** Action button hrefs use hardcoded `/cs/admin/...` instead of `/${locale}/admin/...`. This breaks for `en`, `de`, `uk` locales.
**Examples:**
- `divky/page.tsx:95`: `href={'/cs/admin/divky/${row.id}/edit'}`
- `blog/page.tsx:90`: `href={'/cs/admin/blog/${row.id}'}`
- `aplikace/page.tsx:219`: `const detailHref = '/cs/admin/aplikace/${app.id}'`

**Fix:** Replace all hardcoded `/cs/` with `/${locale}/` in DataTable column renderers. Pass `locale` to column definitions or render functions.

**Priority:** HIGH — functional bug, not just visual

### 2.2 Mixed styling approaches
**Problem:** Some pages use CSS classes, others use heavy inline styles, and the SEO page uses `style jsx` (CSS-in-JS).
- **Inline style pages:** divky, recenze, cenik, pobocky, faq — all use inline styles for layout (flex, gap, margin)
- **SEO page:** Uses `style jsx` with its own color scheme (#1f1f23 bg, #d4af37 gold accent) — completely different design language from the rest of the admin
- **Schedules + Aplikace:** Use `<style dangerouslySetInnerHTML>` with dedicated CSS classes — good but scattered

**Recommendation:** Move common layout patterns (toolbar with search + filter + button, section headings) into shared CSS classes in `globals.css`. The SEO page needs a complete restyle to match the admin design system.

### 2.3 Inconsistent empty states
- Dashboard: no empty state handling
- Recenze: centered text "Žádné recenze nečekají na schválení."
- Verifikace: same pattern as recenze
- Notifikace: emoji bell + text
- Stories: emoji + text + CTA link
- DataTable: "Žádná data" in table cell

**Recommendation:** Create a shared `AdminEmptyState` component with icon, message, and optional CTA.

---

## 3. VISUAL IMPROVEMENTS

### 3.1 SEO page redesign (HIGH priority)
**File:** `app/[locale]/(admin)/admin/seo/page.tsx`
**Problem:** This is a `'use client'` page with its own design system:
- Gold (#d4af37) accent color instead of coral/magenta
- Dark background #1f1f23 instead of CSS variables
- Inline event handlers (onMouseOver/onMouseOut) instead of CSS :hover
- `style jsx` instead of globals.css classes
- Emoji-based buttons ("🔍 Skenovat web")
- translateY hover transforms (too playful for admin)
- The SEO score circle (60px) is oversized for table cells
- Uses its own `.stat-card` scoped styles that conflict with the global `.stat-card`

**Fix:** Rewrite to use admin design system (coral/magenta theme, admin-btn-* classes, DataTable or custom table with .data-table classes). Keep it `use client` for client-side filtering but restyle completely.

### 3.2 Topbar doesn't show user info
**File:** `components/admin/AdminTopbar.tsx`
**Problem:** The `user` prop is optional and most pages pass only `title`. The topbar shows just "Admin" as fallback. The user pill is almost always invisible because no page passes the `user` prop.
**Fix:** AdminTopbar should fetch user info itself (via `getCurrentUser()`) or the layout should pass it down. Since AdminTopbar is a client component alternative needed — or make it a server component that reads the user.

### 3.3 Dashboard "Rychlé akce" heading
**File:** `app/[locale]/(admin)/admin/page.tsx:66-68`
**Problem:** Uses inline style for section heading. Should use a shared `.admin-section-title` class.
**Also:** "Member applications" text at line 105 is in English, should be "Žádosti o členství" (which is the subtitle, but the title is wrong).

### 3.4 Notification page uses emoji icons
**File:** `app/[locale]/(admin)/admin/notifikace/page.tsx:8-11`
**Problem:** TYPE_ICON uses emoji (★, 📋, 📅) while the rest of the admin uses SVG icons.
**Also:** Empty state uses 🔔 emoji.
**Fix:** Replace with SVG icons matching the sidebar icon style.

### 3.5 Photo grid action buttons visibility
**File:** CSS `.photo-card-actions` opacity: 0, shown on hover
**Problem:** On touch devices, hover doesn't work. The action buttons (Hlavní/Druhá/Smazat) are invisible until hover.
**Fix:** Show buttons always on mobile (media query to set opacity: 1), or add a visible trigger.

---

## 4. UX IMPROVEMENTS

### 4.1 Delete confirmations missing
**Files:** blog, faq, pobocky, cenik, slevy — all have delete buttons as plain form submits
**Problem:** No confirmation before delete. User can accidentally delete a FAQ item, blog post, pricing plan, etc.
**Fix:** Add `onclick="return confirm('Opravdu smazat?')"` to delete buttons, or a more elegant CSS-only confirmation pattern.

### 4.2 No success/error feedback after actions
**Problem:** Most form actions (approve review, delete blog post, mark notification read) redirect without showing success feedback. The user has no confirmation that their action worked.
**Fix:** Use `searchParams` with `?success=1` pattern (already used for errors in some pages) and show a green toast/banner.

### 4.3 DataTable missing data-label for mobile cards
**File:** `components/admin/DataTable.tsx`
**Problem:** At 480px, the CSS uses `td::before { content: attr(data-label) }` but DataTable doesn't set `data-label` attribute on `<td>` elements.
**Fix:** Add `data-label={col.label}` to each `<td>` in DataTable.

**Priority:** HIGH — mobile card layout is currently broken (no labels)

### 4.4 Divky page hardcoded search behavior
**File:** `app/[locale]/(admin)/admin/divky/page.tsx:133-158`
**Problem:** The search and filter bar layout is done with heavy inline styles. The UX is good but filter pills don't preserve search query and search doesn't preserve filter.
**Fix:** Combine `q` and `status` params in both the search form hidden inputs and filter pill hrefs. Already partially done (line 135) but filter pill links should also include `q` param.

### 4.5 Rozvrh page is very long (1180 lines)
**File:** `app/[locale]/(admin)/admin/schedules/page.tsx`
**Problem:** Single file handles 3 tabs (Rozvrhy, Ke schválení, Override) with 544 lines of inline CSS. Hard to maintain.
**Recommendation:** Extract tab content into separate components. Move CSS to globals.css (the `sched-*` classes are well-namespaced and ready for extraction).

### 4.6 Blog edit form might be missing
**Note:** `blog/[id]/page.tsx` exists (edit page), but from the blog list action "Edit" links to it. Need to verify this form uses the gf2 design system or admin-form classes for consistency.

---

## 5. MOBILE RESPONSIVENESS

### 5.1 Current state: GOOD
The admin has 4 responsive breakpoints:
- `≤900px`: sidebar hamburger, schedule mobile list
- `≤820px`: aplikace card layout
- `≤768px`: admin padding reduction, stat card 2-col, table scrolling
- `≤480px`: card-based table layout, bigger buttons, narrow sidebar

### 5.2 Issues:
- **DataTable data-label missing** (see 4.3) — card layout has no labels
- **Photo card actions hidden on touch** (see 3.5)
- **SEO page responsive is separate** — needs to be part of admin responsive system
- **Inline style layouts don't adapt** — the `display: flex; gap: 12px` toolbar patterns in divky, blog, etc. may overflow on narrow screens. The `flexWrap: 'wrap'` is present on some but not all.

---

## 6. PRIORITIZED TASK LIST

### MUST FIX (bugs/broken):
1. **Hardcoded `/cs/` locale in links** — functional bug across 7+ pages
2. **DataTable missing data-label** — mobile card layout is labelless
3. **Photo actions hidden on touch devices** — mobile usability

### SHOULD FIX (visual polish):
4. **SEO page complete restyle** — design inconsistency
5. **Notification page: emoji → SVG** — consistency
6. **Dashboard "Member applications" → Czech** — language consistency
7. **Delete confirmation dialogs** — UX safety
8. **AdminTopbar user info** — always shows "Admin" instead of real user
9. **Success feedback after actions** — UX

### NICE TO HAVE (optimization):
10. **Extract schedule CSS to globals.css** — maintainability
11. **Shared AdminEmptyState component** — consistency
12. **Admin section heading class** — reduce inline styles
13. **Move inline toolbar styles to CSS classes** — reduce JSX verbosity

---

## 7. IMPLEMENTATION NOTES

- All changes should maintain **server-side rendering** (no new `'use client'` unless required)
- Keep existing `admin-*` CSS class naming convention
- Do NOT touch sidebar or StatCard (already improved)
- SEO page is the biggest visual outlier and highest-impact improvement
- The gf2 form system (girl edit) is excellent — consider extending pattern to other edit forms (blog, FAQ, pobocky)
- The DataTable data-label fix is a one-line change with high mobile impact
