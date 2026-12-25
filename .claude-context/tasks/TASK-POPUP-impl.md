# TASK-POPUP Implementation Report

## Status: DONE

## What was implemented

### New file: `components/PromoPopup.tsx`
- Client component (`'use client'`) with full inline styles
- Dev override: 3s delay, 1 page view minimum (production: 45s, 2 pages)
- localStorage cooldown: 7 days after dismiss, permanent if checkbox checked
- sessionStorage page view counter
- 4 locales: cs, en, de, uk
- Two CTAs: Telegram (`t.me/studioflow3_bot?start=PROMO_web`) + WhatsApp (`wa.me/420734332131`)
- Smooth open/close animations (slideUp/fadeIn, slideDown/fadeOut)
- Dark gradient background matching site theme (#1e1528 → #150f1c)
- Coral accent color (#f27d8d) matching site design
- Benefits list with checkmarks
- "Don't show again" checkbox for permanent dismissal
- Backdrop click to dismiss
- Close button (X) in top-right corner

### Modified file: `app/[locale]/layout.tsx`
- Added `import PromoPopup from '@/components/PromoPopup'`
- Added `{!isProtectedArea && <PromoPopup locale={locale} />}` after AgeGate
- Popup does NOT show in admin/studio areas

## Verification
- TypeScript: clean (only pre-existing e2e errors)
- Next.js build: compiled successfully
- NOT committed (per instructions - Vercel auto-deploys)

## How to test on localhost
1. `npm run dev`
2. Open any public page (e.g. `localhost:3000/cs`)
3. Popup appears after 3 seconds (dev override)
4. Test dismiss, "don't show again" checkbox, Telegram/WhatsApp links
5. Clear localStorage key `lg_promo_popup_dismissed` to re-trigger
