# Task #12: Redesign hastagů v profilu — vizuálně odlišit od pricingu

## Problem
Hashtag chipy (`.profile-hashtag-link`) a pricing radky oba pouzivaji coral barvu → vizualne splyaji, uzivatel rika "to tam zapada".

## Soucasny stav

### Barevny system v profilu divky (desktop):
| Sekce | Barva | CSS |
|-------|-------|-----|
| Services included | Zelena (#22c55e) | `.mini-chip-included` |
| Services extra | Zluta (#fbbf24) | `.mini-chip-extra` |
| Style chipy | Coral (#f27d8d) | `.mini-chip-style` |
| Wardrobe chipy | Fialova (#c084fc) | `.mini-chip-wardrobe` |
| **Hashtag links** | **Coral (#f27d8d)** | `.profile-hashtag-link` |
| **Pricing popular** | **Coral (#f27d8d)** | `.pricing-row-pop` |
| Pricing Book | Zelena WA (#25d366) | `.pricing-row-book` |

### Hashtags (desktop) — `.profile-hashtag-link`:
```css
padding: 6px 14px; border-radius: 10px; font-size: 13px; font-weight: 500;
background: rgba(242,125,141,0.08); border: 1px solid rgba(242,125,141,0.18);
color: #f27d8d;
```

### Hashtags (mobile) — `.ig-hashtag`:
```css
padding: 4px 9px; border-radius: 6px; background: transparent;
color: var(--color-text-dim); font-size: 11px;
```

### Poradi v profile-info-col (ProfilDetails.tsx):
1. Status line (verified, stars, reviews)
2. Name + subtitle
3. Meta line (shift, location)
4. Stat hero (age, height, weight)
5. Pill badges (bust, eyes, hair, langs)
6. Bio
7. Voice
8. Services (zelene/zlute chipy)
9. Style/Wardrobe (coral/fialove chipy)
10. **Hashtags (coral chipy)** ← PROBLEM — splyva s pricing nize
11. **Pricing (coral ceny + zelene Book)** ← PROBLEM

## Reseni: Zmenit hashtags na blue/indigo paletu

Modra/indigo je jedina nepouzita barva v systemu profilu. Navic hashtag = #tag = asociace s modrou (Twitter/X, LinkedIn, Instagram hashtags = modre).

### Krok 1: CSS zmena — desktop hashtags
**Soubor:** `app/globals.css` — radky 10619-10627

Zmenit:
```css
.profile-hashtag-link {
  display: inline-flex; align-items: center;
  padding: 6px 14px; border-radius: 10px; font-size: 13px; font-weight: 500;
  background: rgba(99, 102, 241, 0.08);       /* indigo */
  border: 1px solid rgba(99, 102, 241, 0.18);
  color: #818cf8;                              /* indigo-400 */
  text-decoration: none;
  transition: background 0.2s, border-color 0.2s, transform 0.15s;
}
.profile-hashtag-link:hover {
  background: rgba(99, 102, 241, 0.15);
  border-color: rgba(99, 102, 241, 0.35);
  transform: translateY(-1px);
}
```

### Krok 2: CSS zmena — mobile hashtags (volitelne)
**Soubor:** `app/globals.css` — `.ig-hashtag` uvnitr `@media (max-width: 968px)`

Mobile hashtags jsou uz subtilni (color: text-dim, transparent bg), ale pro konzistenci muze byt hover taky indigo:
```css
.ig-hashtag {
  color: rgba(129, 140, 248, 0.7);  /* indigo-400 se snizennou opacity */
}
.ig-hashtag:hover, .ig-hashtag:active {
  color: #818cf8;
}
```

### Krok 3: Pridat label "Hashtags" (volitelne ale doporucene)
**Soubor:** `components/profil/ProfilDetails.tsx` — radek 498-505

Pridat nadpis pred hashtags aby se vizualne oddělily jako vlastni sekce:
```tsx
{hashtags.length > 0 && (
  <div className="profile-mini-block profile-desktop-only">
    <div className="profile-mini-label">
      {locale === 'cs' ? 'Vlastnosti' : locale === 'de' ? 'Eigenschaften' : locale === 'uk' ? 'Теги' : 'Tags'}
    </div>
    <div className="profile-hashtags-visible" style={{ marginTop: 0, paddingTop: 0, borderTop: 'none' }}>
      {hashtags.map((tag) => (
        <NextLink key={tag} href={`${hashtagPath}/${tag}`} className="profile-hashtag-link">
          #{tag}
        </NextLink>
      ))}
    </div>
  </div>
)}
```

**ALTERNATIVA (jednodussi):** Nechat bez wrapperu, jen zmenit barvu. Border-top na `.profile-hashtags-visible` uz vizualne oddeluje.

## Soubory k editaci

1. **`app/globals.css`** — zmenit `.profile-hashtag-link` a `.profile-hashtag-link:hover` z coral na indigo (radky 10619-10627)
2. **`app/globals.css`** — volitelne: zmenit `.ig-hashtag` barvu na mobilu
3. **`components/profil/ProfilDetails.tsx`** — volitelne: zabalit hashtags do `.profile-mini-block` s labelem

## Doporuceni

**Minimalni zmena (DOPORUCENA):** Pouze krok 1 — zmenit CSS barvu z coral na indigo. Zadna zmena v TSX. 1 soubor, 2 tridy.

Duvod: Staci zmenit barvu aby hashtags vizualne nesplyaly s pricing. Wrapper a label by pridaly zbytecnou komplexitu.

## Barevny system po zmene

| Sekce | Barva |
|-------|-------|
| Services included | Zelena |
| Services extra | Zluta |
| Style chipy | Coral |
| Wardrobe chipy | Fialova |
| **Hashtag links** | **Indigo (NOVE)** |
| Pricing popular | Coral |
| Pricing Book | Zelena WA |

Kazda sekce ma vlastni unikatni barvu → jasne vizualni odliseni.
