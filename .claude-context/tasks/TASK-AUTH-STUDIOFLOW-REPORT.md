# Report: StudioFlow autentizace a role

## 1. Autentizace — vlastni implementace (NE NextAuth)

**Soubor:** `lib/auth.ts`

Vlastni cookie-based session auth:
- Cookie: `escx23_session` (httpOnly, secure v produkci, sameSite: lax)
- Token: Base64url encoded `{userId}.{role}.{expiration}.{hmac_signature}`
- Secret: `SESSION_SECRET` env var (v dev random, v produkci musí být nastaven)
- HMAC-SHA256 pro podpis tokenu

### Session trvání
| Role | Max age |
|------|---------|
| admin | 8 hodin |
| manager | 8 hodin |
| operator | 8 hodin |
| girl | 72 hodin (3 dny) |
| "Remember me" | 7 dní (všechny role) |

### Rate limiting
- In-memory (resetuje se při deployi)
- Max 5 pokusů za 15 minut per IP
- Po překročení → redirect s `?error=ratelimit`

### Přihlašovací flow
Autentizace přes `authenticate(email, password)`:
1. Hledá `users` tabulku by email
2. Porovná bcrypt hash (`bcryptjs`, cost 12)
3. Vrátí `AuthUser` objekt nebo null

## 2. Role — 4 typy

**Definice:** `lib/auth.ts:47` — `AuthUser.role: 'admin' | 'manager' | 'operator' | 'girl'`

### Přístupy

| Stránka | admin | manager | operator | girl |
|---------|-------|---------|----------|------|
| `/booking/dashboard` | ANO | ANO | ANO (redirect na calendar) | redirect → /studio |
| `/booking/calendar` | ANO | ANO | ANO | redirect → /studio |
| `/booking/users` | ANO (admin-only) | redirect → calendar | redirect → calendar | redirect → /studio |
| `/booking/settings` | ANO (admin-only) | redirect → calendar | redirect → calendar | redirect → /studio |
| `/booking/audit` | ANO (admin-only) | redirect → calendar | redirect → calendar | redirect → /studio |
| `/studio/*` | redirect → /booking | redirect → /booking | redirect → /booking | ANO |

### Guard funkce (lib/auth.ts)
- **`requireBooking()`** (řádek 196) — admin, manager, operator → OK; girl → redirect /studio; nepřihlášen → /booking
- **`requireBookingAdmin()`** (řádek 211) — jen admin; manager/operator → /booking/calendar; girl → /studio
- **`requireAdmin()`** (řádek 161) — admin nebo manager → OK; jinak → /admin/login
- **`requireFullAdmin()`** (řádek 174) — jen admin; manager → /admin dashboard
- **`requireGirl()`** (řádek 186) — jen girl → OK; jinak → /studio/login

### Role detail
- **admin** — plný přístup ke všemu (booking + studio settings + users + audit)
- **manager** — plný přístup k bookingům, ale NE users/settings/audit
- **operator** — booking + calendar + clients, eskalace z bota; NE users/settings/audit. Po přihlášení redirect na /booking/calendar
- **girl** — přístup jen do /studio/* (vlastní rozvrh, notifikace, nastavení). Má `girl_id` propojení na girls tabulku. Force password change po prvním přihlášení.

## 3. Vytvoření nového operátora

### A) Přes admin UI — `/booking/users`
- Stránka zobrazuje seznam uživatelů (admin, manager, operator)
- **Chybí formulář na vytvoření nového uživatele!** Stránka jen zobrazuje existující, s odkazem "Upravit" na `/booking/users/{id}`
- Existuje funkce `createUser()` v `lib/user-actions.ts:77` (server action), ale **žádná stránka ji nevolá**

### B) Přes admin-actions — konverze girl application
- `lib/admin-actions.ts:424` — při schválení přihlášky dívky se vytvoří user s role='girl', vygeneruje se heslo, girl_id se propojí

### C) Přes admin-actions — bulk import
- `lib/admin-actions.ts:1833` — bulk import uživatelů z externích dat

### D) Přes SQL / db.ts migrations
- `lib/db.ts` — migrace kopíruje existující users, ale nevytváří seed data pro operátory

### E) Programaticky — `createUser()` API
```typescript
// lib/user-actions.ts:77
createUser({
  email: 'operatorka@lovelygirls.cz',
  password: 'heslo123',
  role: 'operator',
  displayName: 'Nikola',
})
```
Funkce existuje, je chráněná `requireBookingAdmin()`, ale **není dostupná z UI** — musí se volat programaticky nebo přes budoucí "Přidat uživatele" formulář.

## 4. Users tabulka — schema

**Definice:** `lib/db.ts:341-352`

```sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin', 'manager', 'operator', 'girl')),
  girl_id INTEGER,          -- propojení na girls.id (jen pro role='girl')
  display_name TEXT,
  is_active INTEGER DEFAULT 1,
  telegram_chat_id TEXT,    -- pro notifikace z bota (přidáno migrací)
  force_password_change INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
```

## 5. Existující operátoři v DB

Nelze zjistit bez SQL query (jsem plánovač). Ale z kódu vyplývá:

- **Login stránka** (`app/booking/page.tsx:170`) má placeholder `operatorka@lovelygirls.cz` → naznačuje že minimálně jeden operátor by měl existovat
- **Settings page** (`app/booking/settings/page.tsx:37-41`) načítá operátory z DB pro zobrazení Telegram statusu
- **Users page** (`app/booking/users/page.tsx:22-27`) zobrazuje jen admin/manager/operator (ne girl)

### SQL pro ověření
```sql
-- Všichni uživatelé a jejich role
SELECT id, email, role, display_name, is_active, telegram_chat_id, created_at
FROM users
ORDER BY role, email;

-- Jen operátoři
SELECT id, email, display_name, is_active, telegram_chat_id
FROM users
WHERE role = 'operator';

-- Girl účty s propojením
SELECT u.id, u.email, u.role, u.girl_id, g.name AS girl_name, u.is_active
FROM users u
LEFT JOIN girls g ON g.id = u.girl_id
WHERE u.role = 'girl';
```

## 6. Studio login (/studio)

**Přihlášení dívek:**
- Login formulář není na `/studio` — layout (`app/studio/layout.tsx:150-157`) nepřihlášenou redirectuje na `/booking`
- Dívky se přihlašují přes **stejný login** na `/booking` → `loginBooking()` je detekuje (role='girl') a redirectne na `/studio/dashboard`
- Po prvním přihlášení: `force_password_change` → redirect na `/studio/settings?force=1`

## 7. Telegram propojení uživatelů

Operátoři/manažeři mohou propojit svůj Telegram účet:
- Admin vygeneruje deep link: `https://t.me/studioflow3_bot?start=USER_{token}`
- Token je HMAC-based (`generateUserLinkToken(userId)` z `lib/telegram.ts`)
- Uživatel klikne → bot zavolá `handleUserDeepLinkActivation()` → uloží `telegram_chat_id` do `users` tabulky
- Slouží pro příjem notifikací (eskalace z bota, nové bookings)

## Nalezené problémy

### P2: Chybí UI pro vytvoření nového uživatele
- `createUser()` server action existuje ale není z žádné stránky volána
- Admin nemůže přidat nového operátora/manažera přes UI
- **Workaround:** Přímý SQL INSERT nebo programatické volání `createUser()`

### P3: Studio login redirect matoucí
- Girl nemá vlastní login stránku — redirectuje z `/studio` na `/booking` login
- Na `/booking` login stránce nic neindikuje že jde použít i pro girl přihlášení
- Placeholder je `operatorka@lovelygirls.cz` — girl by nevěděla kam jít
