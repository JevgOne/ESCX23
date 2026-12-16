# QA — Onboarding Wizard (Task #28)

Datum: 2026-09-27
Kontrolor: agent/kontrolor
Výsledek: **PASS** (11/11 bodů, 1 drobný nález — není blocker)

---

## 1. page.tsx — 5 kroků, Server Component, URL params navigace

**Status: PASS**

- `force-dynamic` přítomen (řádek 10) ✓
- Server Component — žádný `'use client'` ✓
- Branding: STUDIOFLOW (logo "SF", `<span className="ob-brand">STUDIOFLOW</span>`, řádek 105) ✓
- 5 kroků implementováno: Step1 (heslo), Step2 (profil), Step3 (služby), Step4 (směny), Step5 (hotovo) ✓
- URL params navigace: `?step=N` přes `<a href="...?step=N">` ✓
- Ochrana kroku 1: `user.force_password_change ? 1 : Math.max(1, Math.min(5, rawStep))` — při force=1 vždy step 1, nelze přeskočit ✓

**NÁLEZ (drobný, není blocker):** CSS je inlinováno přes `<style dangerouslySetInnerHTML={{ __html: onboardingCSS }} />` (řádek 100) místo globals.css nebo CSS module. Funguje, ale je to anti-pattern v Next.js. Doporučeno přesunout do globals.css při refaktoru.

---

## 2. actions.ts — onboardingStep1, onboardingStep3, completeOnboarding

**Status: PASS**

### onboardingStep1
- Ověří current password přes `authenticate(user.email, currentPassword)` ✓
- Validace: missing / short (min 8) / mismatch — redirect na `?error=X` ✓
- bcrypt hash (cost 12) nového hesla ✓
- `UPDATE users SET password_hash = ?, force_password_change = 0` ✓
- Ukládá `personal_message` do `girls` tabulky (max 160 znaků, volitelné) ✓
- Redirect na `?step=2` po úspěchu ✓

### onboardingStep3
- `db.batch([DELETE girl_services, ...INSERT girl_services])` ✓
- UPDATE languages jako JSON array ✓
- UPDATE hashtags jako JSON array ✓
- UPDATE preferred_program_id ✓
- Redirect na `?step=4` ✓

### completeOnboarding
- Ověří roli girl ✓
- Redirect na `/${locale}/studio` ✓

---

## 3. studio/layout.tsx — redirect logika force_password_change

**Status: PASS**

```typescript
if (user.force_password_change && !pathname.includes('/studio/onboarding')) {
  redirect(`/${locale}/studio/onboarding`);
}
```

- Redirect nastane pro všechny `/studio/*` stránky kromě `/studio/login` a `/studio/onboarding` ✓
- Login stránka přeskočena přes `isLogin` guard ✓

---

## 4. lib/auth.ts — AuthUser rozšíření

**Status: PASS**

`AuthUser` interface (řádek 44–50):
```typescript
export interface AuthUser {
  id: number;
  email: string;
  role: 'admin' | 'manager' | 'operator' | 'girl';
  girl_id: number | null;
  force_password_change: boolean;
}
```

- `getCurrentUser()` čte `force_password_change` z DB, mapuje `Number(...) === 1` ✓
- `authenticate()` stejný pattern ✓

---

## 5. lib/admin-actions.ts — createGirlFromApplication()

**Status: PASS**

- Auto heslo: `crypto.randomBytes(4).toString('hex')` = 8-char hex ✓
- bcrypt hash (cost 12) ✓
- `INSERT INTO users (email, password_hash, role, girl_id, force_password_change) VALUES (?, ?, 'girl', ?, 1)` ✓
- Email fallback: `${slug}@lovelygirls.cz` pokud aplikace nemá email ✓
- TG doručení: `sendOnboardingCredentialsTG()` — best-effort, obaleno try/catch ✓
- Lookup `chat_id` přes `telegram_links` tabulku (neexposes plaintext TG handle) ✓
- Správa kolizí username: try/catch s console.error ✓

---

## 6. TypeScript check

**Status: PASS**

```
npx tsc --noEmit → 3 chyby pouze v e2e/tests/full-test.spec.ts (TS18047)
```

0 nových chyb z onboarding implementace.

---

## Celkový souhrn

| Bod | Status |
|-----|--------|
| page.tsx 5 kroků + Server Component | **PASS** |
| URL params navigace + force guard | **PASS** |
| onboardingStep1 (heslo + personal_message) | **PASS** |
| onboardingStep3 (služby + jazyky + hashtagy + program) | **PASS** |
| completeOnboarding (redirect studio) | **PASS** |
| studio/layout.tsx redirect force_password_change | **PASS** |
| lib/auth.ts AuthUser.force_password_change | **PASS** |
| createGirlFromApplication — auto heslo | **PASS** |
| users INSERT force_password_change=1 | **PASS** |
| TG doručení credentials | **PASS** |
| TypeScript | **PASS** |
| CSS inline dangerouslySetInnerHTML | **DROBNÝ NÁLEZ** (není blocker) |

**OVERALL: PASS** — implementace plně odpovídá zadání. Jediný nález je kosmetický (inline CSS), neblokuje funkčnost.
