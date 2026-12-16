# TASK-002: "NEW ON SITE" rotace — zobrazit všechny nové dívky

## Problém

Na homepage (`app/[locale]/page.tsx`) je komponenta `<FeaturedNew>` která zobrazuje sekci "NEW ON SITE". Aktuálně zobrazuje **jen 1 dívku**, i když jsou 2 nové.

### Root cause

1. **`getNewGirl()`** (`lib/queries.ts:2537`) — query vrací 10 řádků, ale funkce iteruje a **vrátí první match** (`return` v řádku 2548-2556). Vždy vrátí jen 1 dívku.

2. **`FeaturedNew` komponenta** (`components/home/FeaturedNew.tsx:19`) — volá `const girl = await getNewGirl()` (singular) a renderuje jen jednu kartu.

### Jak funguje "new" status

- `computeIsNew()` (`lib/queries.ts:16`) — dívka je "new" pokud:
  - `is_new=1` NEBO `badge_type='new'`
  - A `created_at` je do 14 dnů
- Cron `cleanup-new-badge` (`app/api/cron/cleanup-new-badge/route.ts`) — denně maže `is_new` po 14 dnech

## Plán implementace

### Krok 1: Nová query `getNewGirls()` (plural)

**Soubor:** `lib/queries.ts`

Přidat novou funkci `getNewGirls(): Promise<NewGirl[]>` vedle stávající `getNewGirl()`:

```typescript
/** Get ALL active girls with is_new=1 (or badge_type='new') within 14 days. */
export async function getNewGirls(): Promise<NewGirl[]> {
  const res = await db.execute(
    `SELECT g.slug, g.name, g.age, g.height, g.weight, g.bust, g.is_new, g.badge_type, g.ethnicity, g.created_at,
            (SELECT url FROM girl_photos WHERE girl_id = g.id ORDER BY is_primary DESC, display_order ASC, id ASC LIMIT 1) AS primary_photo
     FROM girls g
     WHERE g.status = 'active' AND (g.vip = 0 OR g.vip IS NULL)
     ORDER BY g.is_new DESC, g.badge_type = 'new' DESC, g.created_at DESC
     LIMIT 10`
  );
  const girls: NewGirl[] = [];
  for (const r of res.rows) {
    if (computeIsNew(r.is_new, r.created_at, r.badge_type)) {
      girls.push({
        slug: String(r.slug),
        name: String(r.name),
        age: Number(r.age),
        height: r.height != null ? Number(r.height) : null,
        weight: r.weight != null ? Number(r.weight) : null,
        bust: r.bust != null ? Number(r.bust) : null,
        primaryPhoto: r.primary_photo ? String(r.primary_photo) : null,
      });
    }
  }
  return girls;
}
```

Starou `getNewGirl()` lze ponechat (nebo smazat pokud se nepoužívá jinde — ověřit grep).

### Krok 2: Upravit `FeaturedNew` komponentu

**Soubor:** `components/home/FeaturedNew.tsx`

Změnit ze single girl na array a přidat client-side rotaci:

**Varianta A — Zobrazit všechny najednou (doporučeno pro 2-3 dívky):**

Pokud jsou jen 2-3 nové dívky, nejjednodušší je zobrazit je všechny vedle sebe nebo pod sebou. Není potřeba rotace.

```tsx
import { getNewGirls } from '@/lib/queries';

export default async function FeaturedNew({ locale }: FeaturedNewProps) {
  const t = await getTranslations({ locale, namespace: 'homepage.featuredNew' });
  const girls = await getNewGirls();
  const M = META[locale] ?? META.en;

  if (girls.length === 0) return null;

  return (
    <div className="featured-new">
      {girls.map((girl) => (
        <Link
          key={girl.slug}
          href={{ pathname: '/profil/[slug]', params: { slug: girl.slug } }}
          className="featured-card"
        >
          {/* ... stávající obsah karty, jen s girl místo statické proměnné */}
        </Link>
      ))}
    </div>
  );
}
```

**Varianta B — Auto-rotace (carousel):**

Pokud uživatel chce rotaci (jedno okno, střídání dívek), potřebujeme client komponentu:

1. Server komponenta načte `girls[]` a předá do client komponenty
2. Client komponenta střídá dívky pomocí `setInterval` (např. každých 5 sekund)
3. Přidat CSS transition pro plynulý přechod

### Krok 3: CSS úpravy

**Soubor:** `app/globals.css`

Pro Variantu A (všechny najednou):
- `.featured-new` — přidat `display: flex; flex-direction: column; gap: 16px;` pro více karet pod sebou
- Každá `.featured-card` zůstane stejná

Pro Variantu B (rotace):
- Přidat `.featured-card` fade in/out animace
- Přidat indikátor (tečky) pro počet dívek

## Doporučení

**Varianta A** (zobrazit všechny) je nejjednodušší a nejspolehlivější:
- Žádný client JS navíc
- Server component zůstane
- Uživatel vidí obě dívky okamžitě
- Minimální CSS změny

Pokud uživatel opravdu chce rotaci ("točení"), implementovat Variantu B.

## Soubory k editaci

| Soubor | Změna |
|--------|-------|
| `lib/queries.ts` | Přidat `getNewGirls()` |
| `components/home/FeaturedNew.tsx` | Přepsat na array/rotaci |
| `app/globals.css` | Gap/layout pro více karet (Varianta A) nebo animace (Varianta B) |

## Poznámky

- `getNewGirl()` se možná používá jinde — ověřit grepem před smazáním
- `computeIsNew()` je sdílená utility, neměnit
- Stávající design karty (`.featured-card`) je na jednu dívku, layout pro 2+ je potřeba otestovat na mobilu
