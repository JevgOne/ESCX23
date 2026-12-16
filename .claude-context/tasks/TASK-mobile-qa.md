# QA Report — Mobile Fix P1 + P2 (Girl Detail Admin)

**Datum:** 2026-12-13  
**Kontrolor:** kontrolor  
**Soubory:** `app/[locale]/(admin)/admin/divky/[id]/page.tsx`, `app/globals.css`

---

## P1 — iOS auto-zoom fix (fontSize: '16px')

**Zadání:** `inputStyle` musí mít `fontSize: '16px'` (ne `'14px'`)

**Nález:**

```tsx
// page.tsx:101
const inputStyle = {
  width: '100%',
  background: 'rgba(0,0,0,0.3)',
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: '8px',
  padding: '9px 12px',
  color: '#fff',
  fontSize: '16px',   // ✅ SPRÁVNĚ
  boxSizing: 'border-box' as const
};
```

**Verdict: PASS** — `fontSize: '16px'` je nastaveno korektně. iOS auto-zoom nenastane.

---

## P2 — Fotka na mobile (max-width: 180px)

**Zadání:** V `@media (max-width: 900px)` musí být `.girl-detail-grid > div:first-child { max-width: 180px; }`

**Nález:**

```css
/* globals.css:15907-15913 */
@media (max-width: 900px) {
  /* ... */
  .girl-detail-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  .girl-detail-grid > div:first-child {
    max-width: 180px;   /* ✅ SPRÁVNĚ */
  }
  .girl-detail-fields {
    grid-template-columns: 1fr;
    ...
  }
}
```

**Verdict: PASS** — `max-width: 180px` je nastaveno ve správném media query bloku.

---

## Reverzní kontrola proti původnímu zadání

| Zadání | Plánovačův nález | Stav po implementaci |
|--------|-----------------|----------------------|
| Girl detail two-column doesn't stack on mobile | Stacking funguje (900px breakpoint v globals.css) | POTVRZEN — `.girl-detail-grid { grid-template-columns: 1fr; }` existuje |
| Girls list table unusable on mobile | List JIŽ funguje (card grid, ne tabulka) | POTVRZEN — plánovač správně identifikoval, implementace nebyla potřeba |
| iOS auto-zoom na inputech | P1: fontSize musí být 16px | OPRAVENO — `fontSize: '16px'` v `inputStyle` |
| Fotka příliš velká na mobile | P2: max-width: 180px pro první sloupec | OPRAVENO — CSS pravidlo existuje ve správném breakpointu |

---

## Závěr

**Obě opravy (P1 + P2) jsou implementovány správně.**

- P1 PASS: `inputStyle.fontSize = '16px'` na řádku 101 v `page.tsx`
- P2 PASS: `.girl-detail-grid > div:first-child { max-width: 180px; }` v `@media (max-width: 900px)` v `globals.css` (řádky 15911-15913)

Žádné další problémy nebyly nalezeny. Implementace je v souladu se zadáním.

---

# QA Report — Task #14 (OAuth + Rezervace removal + Dashboard)

**Datum:** 2026-12-13

## Build

**BUILD PASS** — `npm run build` proběhl bez chyb a warningů. Všechny routes renderují (admin/rezervace není v buildu).

## 1. OAuth fix (db.ts migrace + gcal.ts scope)

- `lib/db.ts` — migrace přidává `gcal_calendar_id` na `girls` tabulku a vytváří `google_calendar_tokens` tabulku se sloupcem `user_id`. Obě operace idempotentní (`try/catch`). **PASS**
- `lib/gcal.ts` — `SCOPES = ['https://www.googleapis.com/auth/calendar']` (full access, ne readonly). **PASS**

## 2. Admin/rezervace removal

- `app/[locale]/(admin)/admin/rezervace/` — adresář **neexistuje** (smazán). **PASS**
- `components/admin/AdminSidebar.tsx` — žádná reference na `rezervace`. **PASS**
- `app/[locale]/(admin)/admin/layout.tsx` — žádná reference na `rezervace`. **PASS**

## 3. PLNO → Skončila fix (dashboard)

- `app/booking/dashboard/page.tsx:529` — `{girl.isShiftOver ? 'Skončila' : 'PLNO'}`. Podmíněný label správně implementován. **PASS**

## Celkový verdict

**VŠECHNY KONTROLY PROŠLY — BUILD OK, připraveno k commitu.**
