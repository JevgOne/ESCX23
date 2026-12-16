# Implementation Plan: GCal Fuzzy Matching + Visit Count + Trust UI
**Date:** 2026-12-16
**Tasks:** TASK-1 (GCal fuzzy), TASK-2 (visit count), TASK-3 (trust UI redesign)

---

## TASK 1: Fix GCal Fuzzy Client Matching

### Problem
GCal events often have the girl's name as prefix in the summary (e.g. "Kristyna Cizinec140301").
- **Webhook** (`app/api/webhooks/gcal/route.ts` lines 110-132): extracts `clientName` by stripping "Rezervace:"/"Booking:" prefixes but does NOT strip the girl's name. The webhook knows `girlId` (from channel ID parsing at line 24-29) but never fetches girl name from DB.
- **Cron** (`app/api/cron/gcal-sync/route.ts` lines 137-141): correctly strips `girlName` via regex (`girlName` available from JOIN at line 47-48).
- Both paths then do exact match: `WHERE nickname = ?` (lines 118-119 in webhook, 146-147 in cron).
- Cron has a cleanup query (lines 31-43) that retroactively strips girl names from GCAL- client nicknames, but this only fixes already-created bad data.

### Root Cause
1. Webhook lacks girl name stripping (cron has it, webhook doesn't)
2. Both paths use exact `nickname = ?` match, missing partial matches

### Plan

#### Step 1: Webhook - fetch girl name and strip it (route.ts)

**File:** `app/api/webhooks/gcal/route.ts`

Before the event processing loop (before line 50), add a query to fetch the girl's name:

```ts
// After line 40 (const calendarId = ...)
const girlRow = await db.execute({
  sql: 'SELECT name FROM girls WHERE id = ?',
  args: [girlId],
});
const girlName = girlRow.rows[0]?.name ? String(girlRow.rows[0].name) : '';
```

Then update lines 110-113 to match what cron does (line 137-141):

```ts
const clientName = event.summary
  .replace(/^Rezervace:\s*/i, '')
  .replace(/^Booking:\s*/i, '')
  .replace(new RegExp(`^${girlName}\\s*`, 'i'), '')  // ADD THIS LINE
  .trim() || 'Google Calendar';
```

#### Step 2: Extract shared fuzzy client finder function

**New helper** in both files (or extract to `lib/gcal-client-match.ts`):

Create a shared function that both webhook and cron call:

```ts
// lib/gcal-client-match.ts
import { db } from './db';

/**
 * Find a booking client by nickname with fuzzy fallback.
 * Order of matching:
 * 1. Exact match on nickname
 * 2. Exact match on client_number
 * 3. LIKE match on nickname (startsWith or contains)
 * Returns client ID or null.
 */
export async function findClientFuzzy(clientName: string): Promise<number | null> {
  if (!clientName || clientName === 'Google Calendar') return null;

  // 1. Exact nickname match
  const exact = await db.execute({
    sql: 'SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1',
    args: [clientName],
  });
  if (exact.rows.length > 0) return Number(exact.rows[0].id);

  // 2. Exact client_number match (e.g. "LG-42" in event title)
  const byNumber = await db.execute({
    sql: 'SELECT id FROM booking_clients WHERE client_number = ? LIMIT 1',
    args: [clientName],
  });
  if (byNumber.rows.length > 0) return Number(byNumber.rows[0].id);

  // 3. Fuzzy: nickname starts with the client name or client name starts with nickname
  //    This handles cases like "Cizinec140301" matching "Cizinec" or vice versa
  const fuzzy = await db.execute({
    sql: `SELECT id, nickname FROM booking_clients
          WHERE nickname LIKE ? || '%'
             OR ? LIKE nickname || '%'
          ORDER BY total_visits DESC
          LIMIT 1`,
    args: [clientName, clientName],
  });
  if (fuzzy.rows.length > 0) return Number(fuzzy.rows[0].id);

  return null;
}
```

#### Step 3: Use `findClientFuzzy` in both webhook and cron

**Webhook** (`app/api/webhooks/gcal/route.ts` lines 116-132):

Replace:
```ts
const existingClient = await db.execute({
  sql: `SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1`,
  args: [clientName],
});

if (existingClient.rows.length > 0) {
  clientId = Number(existingClient.rows[0].id);
} else {
```

With:
```ts
const foundClientId = await findClientFuzzy(clientName);

if (foundClientId) {
  clientId = foundClientId;
} else {
```

**Cron** (`app/api/cron/gcal-sync/route.ts` lines 145-161): Same pattern replacement.

#### Step 4: Keep the cleanup query in cron (lines 31-43)

The existing cleanup query at cron lines 31-43 is still valuable as a safety net for any GCAL- clients that were created before the fix. Keep it.

### Files to change:
1. **NEW:** `lib/gcal-client-match.ts` — shared fuzzy matching function
2. **EDIT:** `app/api/webhooks/gcal/route.ts` — add girl name fetch + strip + use `findClientFuzzy`
3. **EDIT:** `app/api/cron/gcal-sync/route.ts` — use `findClientFuzzy` for client lookup

### Edge cases:
- Girl name is empty string -> regex replace is harmless (`/^\s*/i` matches nothing meaningful)
- clientName ends up as "Google Calendar" -> `findClientFuzzy` returns null, falls through to create new client
- Multiple fuzzy matches -> `ORDER BY total_visits DESC LIMIT 1` picks the most established client
- Very short nicknames (1-2 chars) could cause false fuzzy matches -> The LIKE approach is conservative enough (startsWith only, no wildcard prefix)

---

## TASK 2: Fix Visit Count Bug After Client Merge

### Problem
After merging duplicate clients, `total_visits` is summed from both clients (line 359 in `lib/client-actions.ts`):
```sql
total_visits = total_visits + ?
```
But this counter was manually incremented on each `completed` status change. When clients are merged, the bookings are moved to the keep client (`UPDATE bookings_v2 SET client_id = ? WHERE client_id = ?`), but `total_visits` becomes the SUM of both counters, which may not match the actual number of completed bookings.

Example: Client A has 2 visits (counter=2), Client B has 1 visit (counter=1). After merge, counter=3. But if one of those "visits" was counted in both clients (same real person, different client records), the actual completed bookings count might be only 2.

### Root Cause
`total_visits` is a manually-maintained counter that drifts from reality after merge operations. The merge sums counters instead of recomputing from actual bookings.

### Plan

#### Step 1: Fix `getClientDetail` to use computed count

**File:** `lib/client-queries.ts` lines 218-294

Add a computed visit count subquery to the `getClientDetail` SELECT. Change the query to include:

```sql
(SELECT COUNT(*) FROM bookings_v2 b WHERE b.client_id = bc.id
 AND b.status IN ('completed')) AS computed_visits
```

Then on line 276, use `computed_visits` instead of `bc.total_visits`:

```ts
totalVisits: Number(r.computed_visits ?? r.total_visits),
```

#### Step 2: Fix `getClientList` to use computed count

**File:** `lib/client-queries.ts` lines 182-196

Add same computed count to the list query SELECT:

```sql
(SELECT COUNT(*) FROM bookings_v2 b WHERE b.client_id = bc.id
 AND b.status IN ('completed')) AS computed_visits
```

And update the mapping at line 206:
```ts
totalVisits: Number(r.computed_visits ?? r.total_visits),
```

**Also update sort:** line 163 `'bc.total_visits DESC'` -> use subquery or keep as-is for performance (the stored counter is good enough for sort ordering). Actually, for correctness after merge, change to:
```ts
case 'visits':
  orderBy = '(SELECT COUNT(*) FROM bookings_v2 b2 WHERE b2.client_id = bc.id AND b2.status IN (\'completed\')) DESC';
  break;
```

#### Step 3: Fix the merge function to recompute instead of sum

**File:** `lib/client-actions.ts` lines 356-379

After moving bookings (line 334-336), replace the stats merge with a recompute:

```ts
// Recompute stats from actual bookings (instead of summing counters)
const statsRes = await db.execute({
  sql: `SELECT
          COUNT(*) FILTER (WHERE status = 'completed') AS visit_count,
          COALESCE(SUM(CASE WHEN status = 'completed' THEN price ELSE 0 END), 0) AS total_spent,
          COUNT(*) FILTER (WHERE status = 'no_show') AS no_show_count
        FROM bookings_v2 WHERE client_id = ?`,
  args: [keepId],
});
```

Note: SQLite doesn't support `FILTER`. Use CASE instead:
```sql
SELECT
  SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS visit_count,
  COALESCE(SUM(CASE WHEN status = 'completed' THEN price ELSE 0 END), 0) AS spent,
  SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS no_show_count
FROM bookings_v2 WHERE client_id = ?
```

Then update booking_clients with the computed values:
```ts
await db.execute({
  sql: `UPDATE booking_clients SET
          total_visits = ?,
          total_spent = ?,
          no_show_count = ?,
          notes = CASE ... END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
  args: [visitCount, spent, noShowCount, ..., keepId],
});
```

### Files to change:
1. **EDIT:** `lib/client-queries.ts` — `getClientDetail` and `getClientList` use computed COUNT
2. **EDIT:** `lib/client-actions.ts` — `mergeClients` recomputes stats from bookings

### Notes:
- The `total_visits` column still exists and is still incremented on booking completion — this is fine for non-merge cases
- The display layer now reads computed count, so it's always accurate
- Performance: subquery `COUNT(*)` per client is fine for detail page; for list page it adds slight overhead but booking_clients list is paginated (50 per page max)

---

## TASK 3: Redesign Trust & Reliability Meters — "WAU" Design

### Current State
Lines 252-337 in `app/booking/clients/[id]/page.tsx`: three plain progress bar cards in a row (`mc-meters-row` grid). Each has:
- Title + value header
- Simple 8px height progress bar
- Sub-text description

CSS is in STYLES constant (lines 781-833).

### Design Concept: "Glass Morphism Dashboard Cards"

Replace the 3 boring progress bars with visually striking cards that feel premium:

#### Card 1: Trust Level — Stepped Badge Progression
- Large circular badge in center showing current level icon
- 4 connected step indicators below (like a game achievement path)
- Each step lights up with its level color + glow effect
- Active level has pulsing animation
- Background: subtle gradient matching level color

#### Card 2: Reliability Score — Radial Gauge
- Circular SVG gauge (270deg arc, like a speedometer)
- Large percentage number in center
- Color transitions from red (0%) through yellow (50%) to green (100%)
- Below gauge: compact stats row (visits / no-shows)
- If banned: gauge shows red X, "BANOVANY" label

#### Card 3: Trust Score — Horizontal Power Bar with Threshold
- Full-width bar with gradient fill
- Animated glow on the fill edge
- Red danger zone marker at 20% (40/200 threshold)
- Score number displayed large
- Text label: "Duveryhodny" / "Nizka duveryhodnost" / "BLOKOVAN"
- Subtle background pattern for depth

### Implementation

#### Step 1: Replace JSX (lines 252-337)

Replace the `mc-meters-row` div with new markup:

```tsx
{/* TRUST & RELIABILITY — WOW DESIGN */}
<div className="mc-wow-meters">
  {/* Card 1: Trust Level */}
  <div className="mc-wow-card mc-wow-trust">
    <div className="mc-wow-bg" style={{ background: trust.bg }} />
    <div className="mc-wow-badge" style={{ 
      background: trustGradient,
      boxShadow: `0 0 30px ${trust.color}40`
    }}>
      <span className="mc-wow-badge-icon">
        {trust.level === 4 ? '★' : trust.level === 3 ? '◆' : trust.level === 2 ? '●' : '○'}
      </span>
      <span className="mc-wow-badge-label">{trust.label}</span>
    </div>
    <div className="mc-wow-steps">
      {['Novy', 'Overeny', 'Staly', 'VIP'].map((name, i) => (
        <div key={name} className={`mc-wow-step${trust.level >= i + 1 ? ' active' : ''}${trust.level === i + 1 ? ' current' : ''}`}>
          <div className="mc-wow-step-dot" style={trust.level >= i + 1 ? { background: trust.color } : undefined} />
          <span className="mc-wow-step-label">{name}</span>
        </div>
      ))}
    </div>
    <div className="mc-wow-sub">{trust.desc}</div>
  </div>

  {/* Card 2: Reliability — SVG radial gauge */}
  <div className="mc-wow-card mc-wow-reliability">
    <div className="mc-wow-gauge-wrap">
      <svg viewBox="0 0 120 120" className="mc-wow-gauge">
        {/* Background arc */}
        <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(168,156,176,0.1)"
          strokeWidth="10" strokeDasharray="236 78.5" strokeLinecap="round"
          transform="rotate(135 60 60)" />
        {/* Value arc */}
        <circle cx="60" cy="60" r="50" fill="none"
          stroke={client.isBanned ? '#ef4444' : reliabilityPct >= 80 ? '#4ade80' : reliabilityPct >= 50 ? '#fbbf24' : '#ef4444'}
          strokeWidth="10"
          strokeDasharray={`${(client.isBanned ? 0 : noHistory ? 0 : reliabilityPct) / 100 * 236} 314`}
          strokeLinecap="round"
          transform="rotate(135 60 60)"
          style={{ filter: `drop-shadow(0 0 6px ${reliabilityPct >= 80 ? '#4ade8060' : '#fbbf2460'})` }}
        />
      </svg>
      <div className="mc-wow-gauge-center">
        <span className="mc-wow-gauge-num" style={{
          color: client.isBanned ? '#ef4444' : noHistory ? 'var(--dim)' : reliabilityPct >= 80 ? '#4ade80' : reliabilityPct >= 50 ? '#fbbf24' : '#ef4444'
        }}>
          {client.isBanned ? '!' : noHistory ? '—' : `${reliabilityPct}%`}
        </span>
        <span className="mc-wow-gauge-label">Spolehlivost</span>
      </div>
    </div>
    <div className="mc-wow-gauge-stats">
      {client.isBanned
        ? <span style={{ color: '#ef4444', fontWeight: 700 }}>BANOVANY</span>
        : noHistory
        ? <span style={{ color: 'var(--dim)' }}>Bez historie</span>
        : <>{client.totalVisits} navstev · {client.noShowCount} no-show</>
      }
    </div>
  </div>

  {/* Card 3: Trust Score — Power bar */}
  <div className="mc-wow-card mc-wow-score">
    <div className="mc-wow-score-header">
      <span className="mc-wow-score-title">Trust Score</span>
      <span className="mc-wow-score-num" style={{
        color: client.trustScore >= 80 ? '#4ade80' : client.trustScore >= 40 ? '#fbbf24' : '#ef4444'
      }}>{client.trustScore}</span>
      <span className="mc-wow-score-max">/200</span>
    </div>
    <div className="mc-wow-bar-track">
      <div className="mc-wow-bar-fill" style={{
        width: `${Math.min(100, (client.trustScore / 200) * 100)}%`,
        background: client.trustScore >= 80
          ? 'linear-gradient(90deg, #22c55e, #4ade80)'
          : client.trustScore >= 40
          ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
          : 'linear-gradient(90deg, #dc2626, #ef4444)',
      }} />
      <div className="mc-wow-bar-glow" style={{
        left: `${Math.min(100, (client.trustScore / 200) * 100)}%`,
        background: client.trustScore >= 80 ? '#4ade80' : client.trustScore >= 40 ? '#fbbf24' : '#ef4444',
      }} />
      {/* Block threshold at 20% */}
      <div className="mc-wow-bar-threshold" />
    </div>
    <div className="mc-wow-score-status" style={{
      color: client.trustScore < 40 ? '#ef4444' : client.trustScore < 80 ? '#fbbf24' : '#4ade80'
    }}>
      {client.trustScore < 40 ? 'BLOKOVAN — nemuze rezervovat'
        : client.trustScore < 80 ? 'Nizka duveryhodnost'
        : 'Duveryhodny klient'}
    </div>
  </div>
</div>
```

#### Step 2: Replace CSS (lines 781-833 in STYLES)

Remove old `.mc-meters-row`, `.mc-meter-card`, `.mc-meter-*` styles.

Add new styles:

```css
/* WOW Trust Meters */
.mc-wow-meters {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 14px;
  max-width: 1100px;
  margin: 0 auto 20px;
}
.mc-wow-card {
  position: relative;
  background: var(--bg-elev);
  border: 1px solid var(--line);
  border-radius: 18px;
  padding: 20px;
  overflow: hidden;
  transition: transform 0.2s, box-shadow 0.2s;
}
.mc-wow-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 32px rgba(0,0,0,0.15);
}

/* Card 1: Trust Badge */
.mc-wow-trust { text-align: center; }
.mc-wow-bg {
  position: absolute; inset: 0;
  opacity: 0.06; border-radius: 18px;
  pointer-events: none;
}
.mc-wow-badge {
  display: inline-flex; flex-direction: column;
  align-items: center; gap: 4px;
  padding: 16px 28px; border-radius: 16px;
  margin-bottom: 16px;
}
.mc-wow-badge-icon {
  font-size: 28px; color: #fff;
  text-shadow: 0 2px 8px rgba(0,0,0,0.2);
}
.mc-wow-badge-label {
  font-size: 11px; font-weight: 800; color: #fff;
  text-transform: uppercase; letter-spacing: 0.1em;
}
.mc-wow-steps {
  display: flex; justify-content: center; gap: 20px;
  margin-bottom: 10px;
}
.mc-wow-step {
  display: flex; flex-direction: column;
  align-items: center; gap: 4px;
}
.mc-wow-step-dot {
  width: 10px; height: 10px; border-radius: 50%;
  background: rgba(168,156,176,0.2);
  transition: all 0.3s;
}
.mc-wow-step.active .mc-wow-step-dot {
  transform: scale(1.2);
}
.mc-wow-step.current .mc-wow-step-dot {
  animation: mc-pulse 2s infinite;
  box-shadow: 0 0 0 4px rgba(255,255,255,0.1);
}
@keyframes mc-pulse {
  0%, 100% { box-shadow: 0 0 0 4px rgba(255,255,255,0.05); }
  50% { box-shadow: 0 0 0 8px rgba(255,255,255,0.1); }
}
.mc-wow-step-label {
  font-size: 9px; color: var(--dim);
  letter-spacing: 0.03em; font-weight: 600;
}
.mc-wow-step.active .mc-wow-step-label { color: var(--text); }

/* Card 2: Radial Gauge */
.mc-wow-reliability { text-align: center; }
.mc-wow-gauge-wrap {
  position: relative;
  width: 120px; height: 120px;
  margin: 0 auto 10px;
}
.mc-wow-gauge { width: 100%; height: 100%; }
.mc-wow-gauge circle { transition: stroke-dasharray 0.8s ease; }
.mc-wow-gauge-center {
  position: absolute; top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center;
}
.mc-wow-gauge-num {
  font-size: 24px; font-weight: 900; line-height: 1;
}
.mc-wow-gauge-label {
  font-size: 9px; color: var(--dim); text-transform: uppercase;
  letter-spacing: 0.06em; font-weight: 600; margin-top: 2px;
}
.mc-wow-gauge-stats {
  font-size: 11px; color: var(--dim); text-align: center;
}

/* Card 3: Power Bar */
.mc-wow-score-header {
  display: flex; align-items: baseline; gap: 6px;
  margin-bottom: 14px;
}
.mc-wow-score-title {
  font-size: 11px; color: var(--dim); text-transform: uppercase;
  letter-spacing: 0.06em; font-weight: 700; flex: 1;
}
.mc-wow-score-num { font-size: 28px; font-weight: 900; line-height: 1; }
.mc-wow-score-max { font-size: 14px; color: var(--dim); font-weight: 600; }
.mc-wow-bar-track {
  position: relative; height: 12px; border-radius: 6px;
  background: rgba(168,156,176,0.1);
  overflow: visible; margin-bottom: 10px;
}
.mc-wow-bar-fill {
  position: absolute; top: 0; left: 0; height: 100%;
  border-radius: 6px;
  transition: width 0.6s ease;
}
.mc-wow-bar-glow {
  position: absolute; top: -4px;
  width: 20px; height: 20px; border-radius: 50%;
  transform: translateX(-50%);
  opacity: 0.4; filter: blur(8px);
  pointer-events: none;
}
.mc-wow-bar-threshold {
  position: absolute; left: 20%; top: -2px; bottom: -2px;
  width: 2px; background: #ef4444; opacity: 0.5;
  border-radius: 1px;
}
.mc-wow-score-status {
  font-size: 11px; font-weight: 700;
  letter-spacing: 0.03em;
}
.mc-wow-sub {
  font-size: 11px; color: var(--dim); margin-top: 4px; text-align: center;
}

/* Responsive */
@media (max-width: 900px) {
  .mc-wow-meters { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 600px) {
  .mc-wow-meters { grid-template-columns: 1fr; }
  .mc-wow-gauge-wrap { width: 100px; height: 100px; }
  .mc-wow-gauge-num { font-size: 20px; }
}
```

### Files to change:
1. **EDIT:** `app/booking/clients/[id]/page.tsx` — replace lines 252-337 (JSX) and lines 781-833 (CSS) with new design

### Notes:
- All CSS is inline in STYLES constant (no external files needed)
- SVG radial gauge is pure CSS/SVG, no JS needed
- Pulse animation is CSS-only
- Responsive breakpoints match existing ones (900px and 600px)
- Keep all existing computed values (trustPct, reliabilityPct, etc.) — they're still used

---

## Implementation Order

1. **TASK 1** first (GCal fuzzy) — creates new file + edits 2 files, isolated change
2. **TASK 2** second (visit count) — edits 2 files, depends on understanding query structure
3. **TASK 3** last (trust UI) — single file edit but large, purely visual

## Testing Checklist

### TASK 1:
- [ ] GCal webhook creates booking with girl name stripped from client nickname
- [ ] Existing client "Cizinec" matches event "Kristyna Cizinec"
- [ ] New client created when no fuzzy match found
- [ ] Empty event summary defaults to "Google Calendar"
- [ ] TypeScript compiles without errors

### TASK 2:
- [ ] Client detail shows computed visit count from bookings_v2
- [ ] After merge, visit count matches actual completed bookings
- [ ] Client list still sorts correctly by visits
- [ ] No N+1 query issues on list page

### TASK 3:
- [ ] Trust badge shows correct level with glow
- [ ] Radial gauge renders correct arc percentage
- [ ] Trust score bar shows threshold marker
- [ ] Banned client shows red state correctly
- [ ] New client with no history shows correct defaults
- [ ] Mobile responsive layout works (1 column on <600px)
- [ ] Hover effects work on all cards
