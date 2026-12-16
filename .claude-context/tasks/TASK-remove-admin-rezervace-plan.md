# TASK: Odstranit admin/rezervace stránku kompletně

**Datum:** 2026-12-13
**Status:** Plán připraven

---

## Co se maže

Uživatel explicitně schválil smazání. Rezervace se spravují ve STUDIOFLOW, admin/rezervace je zbytečná.

---

## Soubory k editaci/smazání

### 1. SMAZAT: Stránka

**Soubor:** `app/[locale]/(admin)/admin/rezervace/page.tsx`
- Celý soubor smazat (165 řádků)
- Importuje `getBookings` z `lib/queries` — ověřit zda se volá jinde

### 2. EDITOVAT: Admin sidebar — odstranit odkaz

**Soubor:** `components/admin/AdminSidebar.tsx` řádek 33
```
Smazat řádek:
{ href: '/admin/rezervace', label: 'Rezervace', icon: '...', managerCanSee: true },
```

### 3. EDITOVAT: Admin layout — odstranit z managerCanSee pole

**Soubor:** `app/[locale]/(admin)/admin/layout.tsx` řádek 22
```
Smazat '/admin/rezervace' z pole povolených cest.
```

### 4. EDITOVAT: GCal redirect URLs (3 soubory)

Tyto soubory mají fallback redirect na `/cs/admin/rezervace`. Přesměrovat na `/cs/admin` nebo `/cs/admin/schedules`:

| Soubor | Řádek | Změna |
|--------|-------|-------|
| `app/api/gcal/auth/route.ts` | 18 | `'/cs/admin/rezervace'` → `'/cs/admin/schedules'` |
| `app/api/gcal/callback/route.ts` | 13, 17, 27, 32 | `'/cs/admin/rezervace...'` → `'/cs/admin/schedules...'` |
| `app/api/gcal/disconnect/route.ts` | 23 | `'/cs/admin/rezervace'` → `'/cs/admin/schedules'` |

### 5. VOLITELNĚ: CSS cleanup

**Soubor:** `app/globals.css` řádky 8553-8590
- CSS třídy `rez-wrap`, `rez-table`, `rez-card-row`, `rez-row`, `rez-card`, `rez-card-*` jsou používány POUZE na admin/rezervace stránce
- Bezpečné smazat ~40 řádků CSS

### 6. VOLITELNĚ: `getBookings` v lib/queries.ts

Ověřit zda `getBookings()` se volá ještě někde jinde. Pokud ne, smazat funkci.

---

## Co se NEMAŽE

- `/cs/studio/rezervace` (StudioSidebar.tsx řádek 28) — to je STUDIOFLOW rezervace, zůstává!
- Booking systém (booking-actions.ts, booking-flow.ts) — zůstává, to je backend
- GCal API endpointy — zůstávají, jen redirect URLs se mění

---

## Implementační pořadí

1. Smazat `app/[locale]/(admin)/admin/rezervace/page.tsx`
2. Editovat `components/admin/AdminSidebar.tsx` — odstranit řádek s `/admin/rezervace`
3. Editovat `app/[locale]/(admin)/admin/layout.tsx` — odstranit z pole
4. Editovat 3 GCal route soubory — změnit redirect URLs
5. (Optional) Smazat rez-* CSS z globals.css
6. (Optional) Smazat `getBookings` z queries.ts pokud se nepoužívá jinde

## Riziko

**NÍZKÉ** — stránka je self-contained, žádné jiné stránky ji neimportují. GCal redirecty jsou jen fallbacky. Jediná pozornost: nezasáhnout studio/rezervace.
