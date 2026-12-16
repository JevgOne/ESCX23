# Task #1: Admin /admin/divky — Vizualni redesign

## Analyzovane soubory

| Soubor | Role |
|--------|------|
| `app/[locale]/(admin)/admin/divky/page.tsx` | Hlavni stranka se seznamem divek |
| `components/admin/DataTable.tsx` | Genericka tabulkova komponenta (NEMENIT) |
| `components/admin/AdminTopbar.tsx` | Topbar s nadpisem + logout |
| `components/admin/StatCard.tsx` | Stat karta (pouzita na dashboardu) |
| `app/globals.css` | Vsechny admin CSS tridy |
| `lib/queries.ts` | `getAllGirlsForAdmin()` query + `AdminGirlRow` interface |

## Soucasny stav

Stranka pouziva generickou `DataTable` komponentu s 7 sloupci:
- Foto (40x50px thumbnail), Jmeno, Slug, Status, Fotky (cislo), Upraveno, Akce (4 tlacitka)
- Search bar + 5 filter pills + tlacitko "Nova divka"
- Text "X zaznamu"

## Identifikovane problemy

1. **Thumbnaily prilis male** — 40x50px v tabulce, skoro neviditelne
2. **Prilis mnoho inline stylu** v page.tsx — neprehledne, nekonzistentni
3. **Akce radku nevyrazne** — 4 male tlacitka (Edit, Rozvrh, Fotky, Detail) vedle sebe, tezko klikatelne
4. **Chybi stat karty nahore** — dashboard je ma, tato stranka ne, vypada prazdne a "flat"
5. **Slug sloupec zbytecny** — admin nepotrebuje slug na prvni pohled v seznamu
6. **Pocet fotek bez kontextu** — jen cislo, zadna vizualni indikace
7. **Tabulkovy layout je na mobilu nepohodlny** — DataTable card layout funguje, ale je genericky
8. **Chybi rychle vizualni rozliseni** — status badge je maly, barvy splyaji s dark pozadim

## Plan implementace

### Krok 1: Nova query `getGirlStatusCounts()`
**Soubor:** `lib/queries.ts`

Pridat novou funkci pro stat karty:
```ts
export async function getGirlStatusCounts(): Promise<Record<string, number>> {
  const result = await db.execute(`SELECT status, COUNT(*) as cnt FROM girls GROUP BY status`);
  const counts: Record<string, number> = {};
  for (const row of result.rows) {
    counts[String(row.status)] = Number(row.cnt);
  }
  return counts;
}
```

### Krok 2: Stat karty nad seznam
**Soubor:** `app/[locale]/(admin)/admin/divky/page.tsx`

- Import `StatCard` z `@/components/admin/StatCard`
- Import `getGirlStatusCounts` z `@/lib/queries`
- Volat `const counts = await getGirlStatusCounts()` vedle existujiciho `getAllGirlsForAdmin`
- Pridat `stat-cards-grid` div se 4 StatCard: Celkem, Aktivni, Cekajici, Archivovane
- SVG ikony konzistentni s dashboardem (pouzit stejne paths)

### Krok 3: Nahradit DataTable za card-grid layout
**Soubor:** `app/[locale]/(admin)/admin/divky/page.tsx`

Misto `<DataTable columns={...} rows={girls} />` vytvorit primo card grid:

```tsx
<div className="admin-girl-grid">
  {girls.length === 0 ? (
    <div className="admin-girl-empty">Zadne divky nenalezeny</div>
  ) : (
    girls.map((girl) => (
      <div key={girl.id} className="admin-girl-card">
        {/* Fotka — cela sirka karty, aspect-ratio 3:4 */}
        <div className="admin-girl-card-photo-wrap">
          {girl.primaryPhoto ? (
            <img src={girl.primaryPhoto} alt={girl.name} className="admin-girl-card-photo" />
          ) : (
            <div className="admin-girl-card-no-photo">Bez fotky</div>
          )}
          <StatusBadge status={girl.status} />
        </div>
        
        <div className="admin-girl-card-body">
          <div className="admin-girl-card-name">
            {girl.name}
            {girl.isNew && <span className="girl-badge new">NOVA</span>}
            {girl.isTop && <span className="girl-badge top">TOP</span>}
            {girl.isFeatured && <span className="girl-badge featured">VIP</span>}
          </div>
          <div className="admin-girl-card-meta">
            {girl.age} let · {girl.photoCount} fotek · {relativeTime(girl.updatedAt ?? girl.createdAt)}
          </div>
          <div className="admin-girl-card-actions">
            {girl.status === 'archived' ? (
              <form action={restoreGirl}>
                <input type="hidden" name="id" value={girl.id} />
                <button type="submit" className="admin-action-btn edit">Obnovit</button>
              </form>
            ) : (
              <>
                <a href={`/${locale}/admin/divky/${girl.id}/edit`} className="admin-action-btn edit">Edit</a>
                <a href={`/${locale}/admin/divky/${girl.id}/dostupnost`} className="admin-action-btn">Rozvrh</a>
                <a href={`/${locale}/admin/divky/${girl.id}/fotky`} className="admin-action-btn">Fotky</a>
                <a href={`/${locale}/admin/divky/${girl.id}`} className="admin-action-btn">Detail</a>
              </>
            )}
          </div>
        </div>
      </div>
    ))
  )}
</div>
```

Odebrat: import `DataTable`, funkci `getColumns()`, nepotrebne importy

### Krok 4: Nove CSS tridy
**Soubor:** `app/globals.css` — pridat za `.admin-action-btn.danger:hover` (~radek 2922)

```css
/* ===== Admin Girl Card Grid ===== */
.admin-girl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
}

.admin-girl-card {
  background: var(--color-bg-card);
  border: 1px solid var(--color-line);
  border-radius: 14px;
  overflow: hidden;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.admin-girl-card:hover {
  border-color: var(--color-line-mid);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
}

.admin-girl-card-photo-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  background: var(--color-bg-elev);
  overflow: hidden;
}

.admin-girl-card-photo {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.admin-girl-card-no-photo {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-dim);
  font-size: 13px;
}

.admin-girl-card-photo-wrap .status-badge {
  position: absolute;
  top: 10px;
  left: 10px;
  backdrop-filter: blur(8px);
  background: rgba(0, 0, 0, 0.5);
}

.admin-girl-card-body {
  padding: 14px 16px;
}

.admin-girl-card-name {
  font-weight: 600;
  font-size: 15px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.admin-girl-card-meta {
  font-size: 12px;
  color: var(--color-text-dim);
  margin-top: 6px;
}

.admin-girl-card-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--color-line);
}

.admin-girl-empty {
  grid-column: 1 / -1;
  text-align: center;
  padding: 48px 24px;
  color: var(--color-text-dim);
  font-size: 14px;
}
```

### Krok 5: Responsive CSS
**Soubor:** `app/globals.css` — pridat do existujicich media queries

V `@media (max-width: 768px)` (~radek 15573):
```css
.admin-girl-grid {
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}
```

V `@media (max-width: 480px)` (~radek 15727):
```css
.admin-girl-grid {
  grid-template-columns: 1fr;
}
```

### Krok 6: Vylepsit filter bar
**Soubor:** `app/[locale]/(admin)/admin/divky/page.tsx`

- Presunout inline styly do CSS trid (pouzit existujici + nove)
- Filter pills: pridat pocty z `counts` objektu: `Aktivni (${counts.active ?? 0})`
- Zachovat search + "Nova divka" tlacitko

## Soubory k editaci (shrnuti)

1. **`lib/queries.ts`** — nova funkce `getGirlStatusCounts()`
2. **`app/[locale]/(admin)/admin/divky/page.tsx`** — hlavni zmeny: stat karty, card grid misto DataTable, vylepseny filter bar
3. **`app/globals.css`** — nove `.admin-girl-*` tridy + responsive doplnky

## Dulezite poznamky

- `DataTable` komponentu **NEMAZAT** — pouziva se jinde
- `StatusBadge` funkce zustava, pouzije se uvnitr karty (absolutne pozicovana na fotce)
- Zachovat **vsechny funkce**: search, filtrovani, akce (edit/rozvrh/fotky/detail), restoreGirl
- Styl **konzistentni** s existujicim admin designem: dark theme, coral/magenta gradients, border-radius 14px
- Na mobilech se karty stackuji: 3-4 → 2 → 1 sloupec
