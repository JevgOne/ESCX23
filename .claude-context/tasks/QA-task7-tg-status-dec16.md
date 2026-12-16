# QA Report — TASK #7: TG Connection Status in Client Card
**Datum:** 2026-12-16
**Kontrolor:** kontrolor agent
**Soubor:** `app/booking/clients/[id]/page.tsx`

---

## Výsledek: SCHVÁLENO

---

## 1. JSX — řádky 211-220

```tsx
<span className={`mc-hero-tg${client.telegramUserId ? (client.telegramActive ? ' active' : ' inactive') : ''}`}
  title={client.telegramUserId
    ? `${client.telegramName ?? 'Telegram'} — ${client.telegramActive ? 'aktivni' : 'neaktivni'}${client.telegramLastInteraction ? `, posl. ${fmtDate(client.telegramLastInteraction)}` : ''}`
    : 'Telegram nepropojeny'
  }>
  <svg ...Telegram icon.../>
  {client.telegramUserId
    ? (client.telegramActive ? 'TG aktivni' : 'TG neaktivni')
    : 'TG nepropojeny'}
</span>
```

**3 stavy — ověřeno:**

| Stav | Podmínka | CSS třída | Text | Title |
|------|----------|-----------|------|-------|
| Nepropojený | `!client.telegramUserId` | `mc-hero-tg` (bez modifikátoru) | "TG nepropojeny" | "Telegram nepropojeny" |
| Aktivní | `telegramUserId && telegramActive` | `mc-hero-tg active` | "TG aktivni" | `${name} — aktivni [+ posl. interakce]` |
| Neaktivní | `telegramUserId && !telegramActive` | `mc-hero-tg inactive` | "TG neaktivni" | `${name} — neaktivni [+ posl. interakce]` |

Všechny 3 stavy pokryty správně.

**Title tooltip** obsahuje jméno, stav i datum poslední interakce (pokud existuje) — dobrý UX detail.

**Fallback:** `client.telegramName ?? 'Telegram'` — bezpečný fallback pro případ null jména.

---

## 2. CSS — řádky 788-805

**Základní stav (nepropojený):**
- Šedý text (`var(--dim)`) + šedé pozadí `rgba(168,156,176,0.08)` — nenápadný, neutrální

**Active:**
- Modrá `#229ED9` (Telegram brand color) + modré pozadí — jednoznačně identifikovatelný

**Inactive:**
- Žlutá `#fbbf24` + žluté pozadí — vizuální varování bez alarmu

Barevné kódování je intuitivní a konzistentní se zbytkem UI (zelená=ok, žlutá=pozor, šedá=absence).

---

## 3. TypeScript check

Stejný výsledek jako u předchozích tasků:
```
e2e/tests/full-test.spec.ts(26,31): error TS18047: 'sidebarText' is possibly 'null'
e2e/tests/full-test.spec.ts(26,66): ...
e2e/tests/full-test.spec.ts(26,102): ...
```
Pre-existující chyby v e2e testech. Produkční kód bez TS chyb.

---

## 4. Drobné poznámky

Žádné funkční problémy. Implementace je čistá a minimální.

Jediná drobná poznámka: `client.telegramUserId` (string | null) se používá jako boolean guard — funkční v JS/TS, ale přesnější by bylo `client.telegramUserId !== null`. Nulová priorita.

---

## Závěr

TASK #7 je implementován správně a úplně. Všechny 3 stavy (active/inactive/nepropojený) jsou pokryty, CSS barevné kódování intuitivní, tooltip poskytuje dostatečný kontext.

**SCHVÁLENO.**
