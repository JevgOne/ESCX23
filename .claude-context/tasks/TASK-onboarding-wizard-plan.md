# TASK-024: Onboarding Wizard — Implementační plán

Datum: 2026-09-26
Autor: plánovač (v2 — přepracováno na 5-krokový setup wizard)

---

## 1. Požadavky

1. Po schválení přihlášky na `/join` → admin klikne "Vytvořit profil" → systém automaticky vygeneruje přihlašovací údaje
2. Dívka dostane credentials (email/TG) a přihlásí se do Studio
3. První přihlášení → **5-krokový onboarding wizard** kde dívka aktivně nastaví svůj profil
4. Po dokončení wizardu → čeká na verifikaci adminem → pak teprve LIVE

---

## 2. Současný stav

### 2.1 Co existuje

| Komponenta | Soubor | Stav |
|------------|--------|------|
| Přihláška `/join` | `app/[locale]/join/actions.ts` → `submitApplication()` | Funkční — `girl_applications` (šifrované kontakty) |
| Admin schválení | `app/[locale]/(admin)/admin/aplikace/[id]/page.tsx` | Funkční — "Vytvořit profil" |
| Konverze přihlášky | `lib/admin-actions.ts` → `createGirlFromApplication()` (ř. 295) | Vytvoří `girls`, importuje služby, redirectuje na edit |
| DB sloupec | `users.force_password_change INTEGER DEFAULT 0` | Existuje (`lib/db.ts:820`) |
| Změna hesla | `lib/auth-actions.ts` → `changePassword()` (ř. ~125) | Funkční — SET `force_password_change = 0` |
| Auth | `lib/auth.ts` → `requireGirl()` (ř. 199) | Redirect → `/studio/login` |
| AuthUser | `lib/auth.ts:44` | `{ id, email, role, girl_id }` — NEMÁ `force_password_change` |
| getCurrentUser() | `lib/auth.ts:119` | SELECT bez `force_password_change` |
| Studio služby | `app/[locale]/studio/sluzby/page.tsx` | Editovatelné — `updateGirlServices()` |
| Studio jazyky | `app/[locale]/studio/jazyky/page.tsx` | Editovatelné — `updateGirlLanguages()` |
| Studio hashtagy | `app/[locale]/studio/hashtagy/page.tsx` | Editovatelné — `updateGirlHashtags()` |
| Studio zpráva | `app/[locale]/studio/zprava/page.tsx` | Editovatelné — `updatePersonalMessage()` |
| Studio hlas | `app/[locale]/studio/hlas/page.tsx` | Editovatelné — `uploadVoiceMessage()` |
| Studio program | `app/[locale]/studio/program/page.tsx` | Editovatelné — `updatePreferredProgram()` |
| Studio směny | `app/[locale]/studio/dostupnost/page.tsx` | Editovatelné — `submitShiftRequest()` |
| Studio fotky | `app/[locale]/studio/fotky/page.tsx` | **READ-ONLY** — "Fotky spravuje agentura" |
| Studio základní | `app/[locale]/studio/zakladni/page.tsx` | **READ-ONLY** — "Tyto údaje spravuje agentura" |
| Studio tělo | `app/[locale]/studio/telo/page.tsx` | **READ-ONLY** — "Tyto údaje spravuje agentura" |

### 2.2 Co CHYBÍ

1. `createGirlFromApplication()` NEVYTVÁŘÍ `users` záznam → dívka nemá login
2. Neexistuje generování hesla
3. Neexistuje odeslání přihlašovacích údajů (email/TG)
4. Neexistuje onboarding wizard
5. Studio layout NEMÁ redirect `force_password_change=1` → onboarding
6. `AuthUser` interface nemá `force_password_change`

### 2.3 Klíčové omezení

**Fotky a osobní údaje jsou read-only v Studio.** Dívka nemůže sama nahrát fotky ani editovat jméno/věk/bio/tělo — to dělá admin po konverzi přihlášky. Studio actions (`updateGirlBasic`, `updateGirlBody`) existují v `lib/studio-actions.ts` ale NEJSOU napojeny na Studio UI (stránky ukazují read-only).

Wizard proto NEMŮŽE obsahovat "upload fotek" jako povinný krok — místo toho informuje dívku že fotky spravuje agentura.

---

## 3. Flow po schválení přihlášky

```
Dívka vyplní /join → girl_applications (status=pending)
    ↓
Admin otevře /admin/aplikace/[id] → klikne "Vytvořit profil"
    ↓
EXISTUJÍCÍ — createGirlFromApplication():
  1. Vytvoří girls záznam (stage name, profil z aplikace)
  2. Importuje služby → girl_services
  3. Nastaví application.status='approved', converted_to_girl_id
  4. Redirect → /admin/divky/{id}/edit (admin doladí profil + nahraje fotky)
    ↓
NOVÉ — rozšířit createGirlFromApplication():
  5. Vytvořit users záznam (email, role='girl', girl_id, force_password_change=1)
  6. Vygenerovat heslo: crypto.randomBytes(4).toString('hex') → 8 znaků
  7. Hash hesla (bcrypt, 12 rounds)
  8. Username = email z aplikace (fallback: slug@lovelygirls.cz)
  9. Odeslat credentials přes TG a/nebo email
    ↓
Dívka se přihlásí → force_password_change=1 → redirect na /studio/onboarding
    ↓
5-krokový wizard → dívka nastaví profil
    ↓
Profil čeká na finální verifikaci adminem → admin přepne na LIVE
```

---

## 4. Onboarding Wizard — 5 kroků

**Stránka:** `app/[locale]/studio/onboarding/page.tsx`
**Trigger:** `users.force_password_change = 1` → redirect z Studio layout
**URL:** `/studio/onboarding?step=1` ... `?step=5`
**UX:** Progress bar (krok X / 5), tlačítko "Další →" / "← Zpět", funguje bez JS (URL params)

### Krok 1: Změna hesla + osobní zpráva

**Cíl:** Zabezpečit účet + napsat úvodní zprávu pro klienty

**Povinné:**
- Změna hesla: staré (generované) → nové (min 8 znaků) + potvrzení
- Volá existující `changePassword()` z `lib/auth-actions.ts`
- Po úspěchu: `force_password_change = 0`

**Volitelné (ve stejném kroku):**
- Osobní zpráva (max 160 znaků) — citát na profilu
- Volá existující `updatePersonalMessage()` z `lib/studio-actions.ts`

**UI:**
- Formulář s heslem nahoře, textarea pro zprávu dole
- Tlačítko "Další →" aktivní až po úspěšné změně hesla
- Success banner: "Heslo změněno!"

### Krok 2: Fotky a profil — informace

**Cíl:** Informovat co admin nastavil + co může dívka doplnit

**Sekce A: Tvůj profil (read-only přehled):**
- Zobrazit: jméno, věk, bio — data z `girls` (importováno z přihlášky)
- Zobrazit: výška, váha, prsa, oči, vlasy — data z `girls`
- Info box: "Tyto údaje nastavil admin podle tvé přihlášky. Pokud potřebuješ změnu, kontaktuj management."

**Sekce B: Tvoje fotky:**
- Zobrazit grid existujících fotek (admin je nahrál po konverzi)
- Pokud 0 fotek: žlutý banner "Fotky zatím nemáš — admin je nahraje. Kontaktuj management."
- Pokud >0 fotek: zelený banner "Admin nahrál X fotek. Nové fotky posílej managementu ke schválení."

**Sekce C: Doplň sám (navigace):**
- Tlačítko na hlasovou zprávu: "Nahraj audio pozdrav →" (link na `/studio/hlas` po dokončení wizardu)
- Tlačítko na videa: "Přidej videa →" (link na `/studio/videa` po dokončení wizardu)
- Info: "Tyto věci můžeš kdykoliv upravit v menu."

### Krok 3: Služby — co nabízíš

**Cíl:** Dívka vybere/potvrdí služby které nabízí

**UI:** Embedovaný formulář stejný jako `/studio/sluzby` — checkboxy po kategoriích:
- Základní, Orální, Speciální, Masáže, Extra, Typ setkání
- Předvyplněné z přihlášky (import proběhl v `createGirlFromApplication`)
- Dívka může přidat/odebrat služby
- Volá existující `updateGirlServices()` z `lib/studio-actions.ts`

**Navíc pod formulářem:**
- Výběr jazyků (embedovaný z `/studio/jazyky`) — volá `updateGirlLanguages()`
- Výběr hashtagů (embedovaný z `/studio/hashtagy`) — volá `updateGirlHashtags()`
- Doporučený program (embedovaný z `/studio/program`) — volá `updatePreferredProgram()`

**Poznámka implementátorovi:** Neimportovat celé stránky — extrahovat formulářové části do sdílených komponent nebo přímo inlinovat v onboarding page. Stávající server actions lze volat přímo.

### Krok 4: Směny — přihlas se na první směny

**Cíl:** Dívka si vybere první směny (min 2)

**UI:** Embedovaný formulář stejný jako `/studio/dostupnost`:
- 2 týdny dopředu (tento + příští)
- Typy: Ranní (10–16), Odpolední (16:30–22:30), Celý den (10–22)
- Min 2 směny povinně — zelený/žlutý counter
- Volá existující `submitShiftRequest()` z `app/[locale]/studio/dostupnost/actions.ts`

**Informační box:**
- "Směny zadávej každou neděli do 22:00"
- "Admin schválí → zobrazíš se na webu"
- "Schválené směny nelze rušit"

**Validace:** Tlačítko "Další →" aktivní i s 0 směnami (dívka nemusí vybírat hned pokud ještě neví). Žlutý banner: "Doporučujeme vybrat alespoň 2 směny hned."

### Krok 5: Dokončení — shrnutí + co dál

**Cíl:** Přehled co je nastaveno, co chybí, co se bude dít

**Sekce A: Shrnutí nastavení** (zelené fajfky / žluté vykřičníky):
- ✅ Heslo změněno
- ✅/⚠ Osobní zpráva: nastavena / nenastavena
- ✅/⚠ Služby: X vybraných / žádné
- ✅/⚠ Jazyky: X vybraných / žádné
- ✅/⚠ Směny: X přihlášených / žádné
- ℹ️ Fotky: X nahraných adminem / čeká na admin
- ℹ️ Profil: nastavil admin z přihlášky

**Sekce B: Co se bude dít:**
1. "Admin ověří tvůj profil a fotky"
2. "Po verifikaci přepne tvůj profil na LIVE"
3. "Začneš dostávat rezervace!"

**Sekce C: Důležité pravidla:**
- Směny: min 2/týden, deadline neděle 22:00
- Úklid: 12-bodový checklist, deadline ranní 16:30 / odpolední+celý den 22:30, pokuta 500 Kč
- Dashboard: sleduj rezervace, potvrzuj příchod klientů ("Klient dorazil")
- Pokud nic nepotvrdíš → booking se automaticky dokončí (klient byl)

**Sekce D: Telegram bot (informativní):**
- "Přes StudioFlow bot ti budou chodit upozornění"
- Odkaz: `https://t.me/studioflow3_bot`
- "Otevři Telegram → najdi @studioflow3_bot → klikni Start"

**Sekce E: PWA instalace:**
- iOS: "Safari → Sdílet → Přidat na plochu"
- Android: "Chrome → Menu → Přidat na domovskou obrazovku"

**CTA tlačítka:**
- **"Přejít do Studia →"** → redirect na `/studio` (dashboard)

**Po kliknutí na CTA:** Nastavit `onboarding_completed = 1` (volitelný nový sloupec v `users` nebo prostě přestat redirectovat protože `force_password_change` je už 0)

---

## 5. DB změny

### 5.1 Žádné nové tabulky

Vše se vejde do existujícího schématu.

### 5.2 AuthUser rozšíření

**Soubor:** `lib/auth.ts`

```typescript
// ZMĚNA: AuthUser interface (ř. 44)
export interface AuthUser {
  id: number;
  email: string;
  role: 'admin' | 'manager' | 'operator' | 'girl';
  girl_id: number | null;
  force_password_change: boolean;  // PŘIDAT
}

// ZMĚNA: getCurrentUser() (ř. 119) — přidat do SELECT
sql: 'SELECT id, email, role, girl_id, force_password_change FROM users WHERE id = ? LIMIT 1'

// ZMĚNA: return objekt
return {
  id: Number(row.id),
  email: String(row.email),
  role,
  girl_id: row.girl_id != null ? Number(row.girl_id) : null,
  force_password_change: Number(row.force_password_change ?? 0) === 1,
};
```

### 5.3 Volitelný sloupec: onboarding_step

Pro tracking kde dívka skončila (aby mohla pokračovat po refreshi):

```sql
ALTER TABLE users ADD COLUMN onboarding_step INTEGER NOT NULL DEFAULT 0;
-- 0 = nezačala, 1-5 = aktuální krok, 6 = dokončeno
```

**Alternativa:** Neukládat — wizard vždy začne od kroku 1 (heslo). Po změně hesla `force_password_change=0`, další kroky jsou volitelné. Pokud dívka zavře browser uprostřed, po dalším přihlášení vidí dashboard (heslo už má změněné). Zbytek nastaví přes normální Studio menu.

**Doporučení:** Jednodušší varianta bez `onboarding_step` — krok 1 (heslo) je povinný gate, kroky 2-5 jsou "nice to have" walkthrough. Po změně hesla se `force_password_change` nastaví na 0 a wizard pokračuje v URL params bez DB persistnce.

---

## 6. Rozšíření createGirlFromApplication()

**Soubor:** `lib/admin-actions.ts`, řádek ~405 (za `UPDATE girl_applications`, před `adminRedirect`)

```typescript
// ── NOVÉ KROKY ──

// 5. Vygenerovat heslo
const crypto = await import('crypto');
const password = crypto.randomBytes(4).toString('hex'); // 8 znaků hex
const bcryptMod = await import('bcryptjs');
const passwordHash = await bcryptMod.hash(password, 12);

// 6. Username = email z aplikace, fallback: slug@lovelygirls.cz
const username = (email || `${slug}@lovelygirls.cz`).toLowerCase();

// 7. Vytvořit users záznam
await db.execute({
  sql: `INSERT INTO users (email, password_hash, role, girl_id, force_password_change)
        VALUES (?, ?, 'girl', ?, 1)`,
  args: [username, passwordHash, newId],
});

// 8. Odeslat přihlašovací údaje
const studioUrl = 'https://www.lovelygirls.cz/cs/studio';

// 8a. Telegram (pokud má)
const tg = app.telegram ? String(app.telegram).trim() : null;
if (tg) {
  try {
    await sendTelegramCredentials(tg, username, password, studioUrl);
  } catch (e) {
    console.error('[onboarding] Failed to send TG credentials:', e);
  }
}

// 8b. Email (pokud má)
if (email) {
  try {
    await sendCredentialsEmail(email, username, password, studioUrl);
  } catch (e) {
    console.error('[onboarding] Failed to send email credentials:', e);
  }
}
```

### 6.1 Nové helper funkce

**`sendCredentialsEmail(email, username, password, studioUrl)`** — Resend:
- Subject: "Tvůj přístup do Studio — LovelyGirls"
- Body: Studio URL + username + heslo + "Při prvním přihlášení si heslo změníš"

**`sendTelegramCredentials(telegram, username, password, studioUrl)`** — TG bot zpráva:
- Text: "Vítej v LovelyGirls! Přihlas se do Studio: {url}\nLogin: {username}\nHeslo: {password}\nPři prvním přihlášení si heslo změníš."

Umístění: `lib/admin-actions.ts` (inline) nebo `lib/email.ts` (pokud existuje centralizované místo pro emaily).

---

## 7. Studio layout redirect

**Soubor:** `app/[locale]/studio/layout.tsx`

Změna v řádku ~27 (po `requireGirl()`):

```typescript
// STÁVAJÍCÍ:
if (!isLogin) {
  await requireGirl();
}

// NOVÉ:
if (!isLogin) {
  const user = await requireGirl();
  // Redirect na onboarding pokud první přihlášení
  if (user.force_password_change) {
    const hdrs = await headers();
    const pathname = hdrs.get('x-pathname') ?? '';
    // Neredirectovat pokud už jsme na onboarding (nekonečná smyčka)
    if (!pathname.includes('/studio/onboarding')) {
      const { redirect } = await import('next/navigation');
      redirect(`/${locale}/studio/onboarding`);
    }
  }
}
```

---

## 8. Soubory — přehled změn

| Soubor | Změna | Typ |
|--------|-------|-----|
| `app/[locale]/studio/onboarding/page.tsx` | NOVÝ — 5-krokový wizard (heslo→profil→služby→směny→hotovo) | Server Component |
| `app/[locale]/studio/onboarding/actions.ts` | NOVÝ — `completeOnboarding()` | Server Action |
| `lib/auth.ts` | Rozšířit `AuthUser` + `getCurrentUser()` o `force_password_change` | Editace |
| `lib/admin-actions.ts` | Rozšířit `createGirlFromApplication()` — users záznam + heslo + credentials | Editace |
| `app/[locale]/studio/layout.tsx` | Redirect `force_password_change=1` → `/studio/onboarding` | Editace |

---

## 9. Implementační poznámky

1. **Onboarding page je Server Component** — žádné `'use client'` pokud to není nutné
2. **Step tracking přes URL params:** `?step=1` ... `?step=5` — funguje bez JS
3. **Krok 1 je jediný povinný gate** — po změně hesla `force_password_change=0`, kroky 2-5 jsou walkthrough
4. **Formuláře v krocích 3-4:** Neimportovat celé stránky — volat existující server actions přímo z onboarding page
5. **bcrypt rounds = 12** — konzistentní s `lib/auth.ts:51`
6. **Username uniqueness:** Try/catch při INSERT do `users` — logovat warning pokud email existuje
7. **Read-only data v kroku 2:** Data pocházejí z přihlášky (importováno createGirlFromApplication). Dívka vidí co admin nastavil — nemůže editovat.
8. **Fotky:** Dívka NEMŮŽE nahrávat fotky sama — `/studio/fotky` je read-only. Krok 2 jen informuje.

---

## 10. Rizika

| Riziko | Dopad | Mitigace |
|--------|-------|----------|
| Admin zapomene nahrát fotky před onboardingem | Dívka vidí prázdný profil v kroku 2 | Žlutý banner "Fotky zatím nemáš — admin je nahraje" |
| Email/TG doručení selže | Dívka nedostane credentials | Try/catch + admin vidí username v `/admin/divky/{id}`, může ručně sdělit |
| Username kolize (email už existuje v users) | INSERT selže | Try/catch, error message pro admina: "Účet s tímto emailem už existuje" |
| Dívka zavře browser uprostřed wizardu | Ztratí progress kroků 2-5 | Krok 1 (heslo) je persisted (force_password_change=0). Kroky 2-5 nastaví přes normální Studio. |
| Admin konvertuje přihlášku bez stage name | Slug generace selže | Existující validace: `if (!name) throw new Error('Vyplň umělecké jméno')` |

---

## 11. Akceptační kritéria

1. Admin klikne "Vytvořit profil" → vytvoří se `girls` + `users` záznam s `force_password_change=1`
2. Dívka dostane přihlašovací údaje (email a/nebo TG)
3. Po přihlášení se zobrazí onboarding wizard (ne dashboard)
4. **Krok 1:** Dívka změní heslo → `force_password_change = 0`, může pokračovat
5. **Krok 2:** Vidí svůj profil (read-only), fotky (pokud admin nahrál), info co může doplnit
6. **Krok 3:** Vybere/potvrdí služby, jazyky, hashtagy, program → uloží se do DB
7. **Krok 4:** Vybere první směny (min 2 doporučeno) → shift_requests v DB
8. **Krok 5:** Vidí shrnutí, pravidla (úklid, směny, dashboard), TG bot info, PWA instrukce
9. Po dokončení redirect na dashboard → normální Studio
10. Celý wizard funguje bez JavaScriptu (URL params, `<form>`, `<a>`)
11. TypeScript: `npx tsc --noEmit` projde bez chyb
12. Build: `npx next build` projde bez chyb
