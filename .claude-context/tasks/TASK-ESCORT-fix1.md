# TASK-ESCORT Bug Fixes — Implementation Report

## Status: DONE

## BUG-1: Escort girls invisible in booking system

**Files fixed:**
- `lib/booking-actions.ts` — `getAvailableGirls()`: added escort branch with synthetic shift 10:00-22:30, `isWorking: true`, location "Escort"
- `lib/booking-actions.ts` — `getAvailableSlots()`: added escort branch so slots are generated (10:00-22:30)

## BUG-2: TG bot says escort girl "nepracuje"

**Files fixed:**
- `lib/telegram-ai/tool-handlers.ts` — `checkAvailability()`: removed `!girl.shiftStart || !girl.shiftEnd` guard, escort shows as "Escort (10:00-22:30)"
- `lib/telegram-ai/tool-handlers.ts` — `getWeekSchedule()`: same fix, escort days show shift "Escort (10:00-22:30)" with null location

## BUG-3: Escort girls filtered out in TG bot

**Files fixed:**
- `lib/telegram-ai/tool-handlers.ts` — `getAvailableGirls()` filter: changed from `g.isWorking && g.shiftStart && g.shiftEnd` to `g.isWorking`
- `lib/telegram-ai/tool-handlers.ts` — today time filter: null `shiftEnd` guard (escort always passes)
- `lib/telegram-ai/booking-flow.ts` — `getAvailableSlots()`: escort uses synthetic 10:00-22:30 instead of returning []
- `lib/telegram-ai/booking-flow.ts` — `filterGirlsWithSlots()`: same filter fix + fallback to 10:00/22:30 for null shifts

## Verification
- TypeScript: clean
- Next.js build: compiled successfully
- NOT committed (per instructions)
