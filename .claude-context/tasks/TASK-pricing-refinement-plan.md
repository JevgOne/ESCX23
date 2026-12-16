# Task #2: Profile Pricing Section Refinement

## Analyzovane soubory

| Soubor | Role |
|--------|------|
| `components/profil/ProfilPricing.tsx` | Pricing komponenta v profilu divky |
| `components/profil/ProfilDetails.tsx` | Rodic — pouziva ProfilPricing |
| `app/globals.css` | CSS tridy `.pricing-rows`, `.pricing-row`, atd. (radky 10650-10700) |

## Soucasny stav

Pricing sekce v profilu divky ma tuto strukturu:
- Wrapper `.profile-mini-block` (padding 16px 18px, border, border-radius 14px)
- Label row: "Cenik" vlevo + "Kompletni cenik →" link vpravo
- Seznam radku `.pricing-rows`:
  - Kazdy radek: `[duration min] [title] [........dots........] [price CZK] [★]`
  - Popularni radek ma coral cenu a svetlejsi text

## Identifikovane problemy

1. **Teckovana cara** (`.pricing-row-dots`) — vizualne slaba, `border-bottom: 1px dotted rgba(255,255,255,0.1)` je na dark pozadi temer neviditelna
2. **Prilis male fonty** — duration 12px, name 12px, price 14px — vsechno splyna, chybi hierarchie
3. **Chybi vizualni oddeleni popularnich radku** — jen zmena barvy textu, ale radek nevycniva
4. **Zadny background/hover efekt** na radcich — staticke, bez interaktivity
5. **Duration a name na jednom radku** — kdyz je title dlouhy, cely radek je stesnany
6. **Star symbol ★ je prilis maly** (11px) a nenapada
7. **Cely blok je vizualne "flat"** — `.profile-mini-block` ma `background: rgba(255,255,255,0.02)` coz je prakticky transparentni
8. **Chybi spacing** — padding 7px 0 mezi radky je tesny

## Plan implementace

### Varianta A: Vylepsene radky (mena zmena, zachovava strukturu)

**Soubor:** `app/globals.css` — upravit existujici tridy (radky 10650-10700)

```css
/* Pricing rows — clean list in profile */
.pricing-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pricing-row {
  display: flex;
  align-items: center;         /* center misto baseline */
  gap: 10px;                   /* zvetsit z 8px */
  padding: 10px 12px;          /* vice paddingu + horizontalni */
  border-bottom: none;         /* zrusit border-bottom */
  border-radius: 8px;          /* zakulacene rohy */
  transition: background 0.15s;
}

.pricing-row:hover {
  background: rgba(255, 255, 255, 0.03);
}

.pricing-row:last-child { border-bottom: none; }

.pricing-row-dur {
  font-size: 13px;             /* zvetsit z 12px */
  font-weight: 700;            /* vice tucne */
  color: var(--color-text);    /* svetlejsi */
  min-width: 56px;
  flex-shrink: 0;
}

.pricing-row-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--color-text-dim);  /* trochu svetlejsi nez 0.4 alpha */
  flex-shrink: 0;
}

.pricing-row-dots {
  flex: 1;
  border-bottom: 1px dotted rgba(255, 255, 255, 0.15);  /* svetlejsi tecky */
  min-width: 20px;             /* vice prostoru */
  margin-bottom: 2px;
}

.pricing-row-price {
  font-size: 15px;             /* zvetsit z 14px */
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  flex-shrink: 0;
}

.pricing-row-star {
  color: var(--color-coral);
  font-size: 13px;             /* zvetsit z 11px */
  flex-shrink: 0;
}

/* Popularni radek — vizualne odlisit */
.pricing-row-pop {
  background: rgba(242, 125, 141, 0.06);  /* jemne coral pozadi */
  border: 1px solid rgba(242, 125, 141, 0.12);
}

.pricing-row-pop .pricing-row-price {
  color: var(--color-coral);
  font-size: 16px;             /* jeste vetsi */
}

.pricing-row-pop .pricing-row-dur {
  color: var(--color-coral);   /* duration taky coral */
}

.pricing-row-pop .pricing-row-name {
  color: var(--color-text-muted);
}
```

### Varianta B: Card-style pricing (vetsi zmena, modernejs)

Misto radku pouzit male karty/chipy:

**Soubor:** `components/profil/ProfilPricing.tsx` + `app/globals.css`

Zmenit strukturu na:
```tsx
<div className="pricing-cards">
  {plans.map((p) => (
    <div key={String(p.id)} className={`pricing-card${pop ? ' pricing-card-pop' : ''}`}>
      <div className="pricing-card-dur">{String(p.duration)} min</div>
      {title && <div className="pricing-card-name">{title}</div>}
      <div className="pricing-card-price">{price} {cur}</div>
      {pop && <div className="pricing-card-badge">★ Popular</div>}
    </div>
  ))}
</div>
```

```css
.pricing-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

.pricing-card {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--color-line);
  border-radius: 10px;
  padding: 12px 14px;
  text-align: center;
  transition: border-color 0.15s;
}

.pricing-card:hover {
  border-color: var(--color-line-mid);
}

.pricing-card-dur {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}

.pricing-card-name {
  font-size: 11px;
  color: var(--color-text-dim);
  margin-bottom: 6px;
}

.pricing-card-price {
  font-size: 17px;
  font-weight: 700;
  color: var(--color-text);
}

.pricing-card-pop {
  background: rgba(242, 125, 141, 0.08);
  border-color: rgba(242, 125, 141, 0.2);
}

.pricing-card-pop .pricing-card-price {
  color: var(--color-coral);
}

.pricing-card-badge {
  margin-top: 6px;
  font-size: 10px;
  font-weight: 700;
  color: var(--color-coral);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
```

## Doporuceni

**Doporucuji Variantu A** (vylepsene radky) protoze:
- Mene invazvini zmena
- Zachovava layout ktery uzivatele znaji z /cenik stranky
- Radkovy format je standardni pro cenikove tabulky (duration → price)
- Card grid muze byt confusing kdyz je vic nez 5 programu

Pokud uzivatel chce radikalnejsi zmenu, implementovat Variantu B.

## Soubory k editaci

### Varianta A (doporucena):
1. **`app/globals.css`** — upravit `.pricing-row*` tridy (radky 10650-10700)
   - Neni treba menit ProfilPricing.tsx, struktura HTML zustava stejna

### Varianta B (alternativni):
1. **`components/profil/ProfilPricing.tsx`** — zmenit HTML strukturu
2. **`app/globals.css`** — pridat nove `.pricing-card*` tridy

## Dulezite poznamky
- Pricing se zobrazuje na profilu divky — desktop i mobile
- Pouziva `.profile-mini-block` wrapper ktery sdili s dalsimi bloky (sluzby, styl)
- Na mobile (<=520px) profil stackuje do jednoho sloupce, pricing se zobrazi pod fotkou
- Zmeny v CSS tridach ovlivni i /cenik stranku POUZE pokud tam pouzivaji stejne tridy — ZKONTROLOVAT
