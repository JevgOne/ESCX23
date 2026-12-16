# PLAN: STUDIOFLOW favicon jiný než LovelyGirls

**Datum:** 2026-09-20

---

## Analýza současného stavu

### LovelyGirls hlavní web (`app/[locale]/layout.tsx`):
- **favicon:** `app/favicon.ico` — Next.js auto-detekce (soubor v `app/`)
- **icon.png:** `app/icon.png` — 192px, obrázek ženy (silueta v coral/pink gradientu na tmavém pozadí)
- **icon.svg:** `app/icon.svg` — SVG verze stejného obrázku (silueta ženy)
- **apple-icon:** `/apple-icon.png` (v metadata: `{ url: '/apple-icon.png', sizes: '180x180' }`)
- Metadata explicitně definuje ikony:
  ```
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  }
  ```

### STUDIOFLOW studio panel (`app/studio/layout.tsx`):
- **manifest:** `/studio-manifest.json` — ikony: `icon-192.png`, `icon-512.png` (SF monogram, coral na dark bg)
- **apple-touch-icon:** `/apple-touch-icon.png` — SF monogram (existuje v `public/`)
- **favicon:** CHYBÍ! Žádná `icons` definice v metadata → dědí `app/favicon.ico` (silueta ženy z LovelyGirls)

### STUDIOFLOW booking panel (`app/booking/layout.tsx`):
- **metadata:** Jen `title` a `robots`. Žádný manifest, žádné ikony.
- **favicon:** CHYBÍ! → dědí `app/favicon.ico` (silueta ženy z LovelyGirls)

### PWA ikony (už existují v `public/`):
- `public/icon-192.png` — SF monogram (coral text na dark bg) ✅
- `public/icon-512.png` — SF monogram (coral text na dark bg) ✅
- `public/apple-touch-icon.png` — SF monogram ✅
- `public/studio-manifest.json` — odkazuje na icon-192/512 ✅

### Problém:
**STUDIOFLOW (booking + studio) používá favicon z LovelyGirls** (silueta ženy), protože `app/favicon.ico` je v root `app/` a Next.js ho automaticky servíruje jako default. Ani `/booking` ani `/studio` layout nepřepisuje `icons` v metadata.

---

## Plán implementace

### Krok 1: Vygenerovat SF favicon

Je potřeba vytvořit `favicon.ico` soubor se SF monogramem. Dvě možnosti:

**Možnost A: SVG favicon** (doporučeno — moderní browsery, ostrý na všech rozlišeních)
- Vytvořit `public/sf-favicon.svg` — jednoduchý SVG s "SF" textem na dark bg
- Barvy: coral (#f27d8d) text na dark (#0c0a0e) pozadí, rounded corners

**Možnost B: ICO soubor**
- Vytvořit `public/sf-favicon.ico` z icon-192.png (zmenšit na 32x32 a 16x16)
- Nutný image processing tool

**Doporučení:** Možnost A (SVG) — nemusíme generovat binární soubor, stačí textový SVG.

### Krok 2: Přidat icons do booking layout metadata

**`app/booking/layout.tsx`** — rozšířit metadata:

```tsx
export const metadata: Metadata = {
  title: { default: 'STUDIOFLOW', template: '%s · STUDIOFLOW' },
  robots: { index: false, follow: false, nocache: true },
  icons: {
    icon: [
      { url: '/sf-favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  manifest: '/studio-manifest.json',
};
```

### Krok 3: Přidat icons do studio layout metadata

**`app/studio/layout.tsx`** — rozšířit existující metadata:

```tsx
export const metadata: Metadata = {
  title: { default: 'Studio · STUDIOFLOW', template: '%s · Studio' },
  robots: { index: false, follow: false, nocache: true },
  manifest: '/studio-manifest.json',
  icons: {
    icon: [
      { url: '/sf-favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    title: 'STUDIOFLOW',
    statusBarStyle: 'black-translucent',
  },
};
```

### Krok 4: Vytvořit SVG favicon

**`public/sf-favicon.svg`** — nový soubor:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="6" fill="#0c0a0e"/>
  <text x="16" y="22" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="16" font-weight="800" fill="#f27d8d">SF</text>
</svg>
```

---

## Soubory k editaci/vytvořit

| Soubor | Změna |
|--------|-------|
| `public/sf-favicon.svg` | **NOVÝ** — SVG favicon se SF monogramem |
| `app/booking/layout.tsx` | Přidat `icons` a `manifest` do metadata |
| `app/studio/layout.tsx` | Přidat `icons.icon` do metadata (apple už tam je) |

**Celkem: 1 nový soubor (SVG), 2 editace metadata (~5 řádků každý)**

---

## Co NEMĚNIT

- `app/favicon.ico` — zůstane pro LovelyGirls hlavní web
- `app/icon.png`, `app/icon.svg` — zůstanou pro LovelyGirls
- `public/icon-192.png`, `public/icon-512.png` — PWA ikony, zůstanou
- `public/studio-manifest.json` — už existuje, OK
- `app/[locale]/layout.tsx` — LovelyGirls favicon zůstane

---

## Důležité poznámky

1. Next.js App Router: `app/favicon.ico` je automaticky servírovaný pro celou app. Specifické route segmenty mohou přepsat přes `icons` v `metadata` exportu.
2. SVG favicony fungují v Chrome, Firefox, Edge. Safari je nepodporuje pro tab ikonu (ale apple-touch-icon je pokrytý separátně).
3. Jako fallback pro starší browsery je `icon-192.png` jako PNG alternativa.
