# TASK: Escort režim — Implementace

**Datum:** 2026-12-17
**Status:** HOTOVO (čeká na review)

---

## Změny oproti plánu

1. **Barva:** FIALOVÁ (#a855f7) místo zlaté (#f59e0b)
2. **Budoucí dny:** Escort lze nastavit na libovolný den (ne jen dnes) — jak v TodayPanel, tak v den-override page
3. **Lokace:** Escort dívka zobrazuje "Hlavní město Praha" (cs) / "Prague" (en/de) / "Прага" (uk) místo konkrétního apartmánu

---

## Implementované soubory

### 1. DB migrace
- **`lib/db.ts`** — Named migration `schedule_exceptions_escort`: recreate schedule_exceptions s `'escort'` v CHECK constraint

### 2. Admin akce
- **`app/[locale]/(admin)/admin/divky/[id]/dostupnost/actions.ts`**
  - `setEscortDay(formData)` — nastaví escort na libovolný den (formData.date, default dnes)
  - `removeEscortDay(formData)` — zruší escort na daný den
  - `setTodayOff` upraven — nyní přijímá volitelný `date` parametr pro den-override page

### 3. Admin UI
- **`components/admin/schedule/TodayPanel.tsx`**
  - Nový stav `'Escort (online)'` s fialovou tečkou (`.today-status-escort`)
  - Tlačítko "Escort dnes" / "Zrušit escort" (toggle)
- **`app/[locale]/(admin)/admin/divky/[id]/dostupnost/den/[date]/page.tsx`**
  - Plně funkční override editor pro konkrétní den
  - Tlačítka: "Nastavit Escort" / "Zrušit escort" + "Volno"
  - Zobrazuje aktuální stav dne

### 4. Datové rozhraní
- **`lib/queries.ts`**
  - `GirlCard` interface — přidáno `isEscortToday: boolean`
  - `GirlTodaySchedule` interface — přidáno `isEscortToday: boolean`
  - `WeekDaySchedule` interface — přidáno `isEscort: boolean`

### 5. Query funkce (6 funkcí)
- **`lib/queries.ts`**
  - `getGirlsWithToday()` — escort exception → status='working', null times, isEscortToday=true
  - `getGirlsForService()` — escort exception logika
  - `getGirlsForDay()` — escort dívky v rozvrhu (zobrazí se v libovolný den)
  - `getGirlScheduleForToday()` — vrací isEscortToday pro profil page
  - `getGirlsForListing()` — SQL status_rank + mapping (escort = rank 1 = working)
  - `getGirlsForHashtag()` — escort logika pro hashtag landing pages
  - `getGirlWeeklySchedule()` — escort dny v týdenním rozvrhu

### 6. Veřejné komponenty
- **`components/girl/GirlCard.tsx`**
  - Fialový escort badge: "Escort" (bez času)
  - Lokace: "Hlavní město Praha" místo apartmánu
  - Badge se zobrazuje pro všechny dny (ne jen 'working')
- **`components/profil/ProfilHero.tsx`**
  - Props: `isEscortToday?: boolean`
  - StatusText: "Dnes Escort" / "Today Escort" / atd.
  - Lokace: "Hlavní město Praha" pro escort-day dívky
- **`components/profil/ProfilStickyCta.tsx`**
  - Props: `isEscortToday?: boolean`
  - Sticky bar: "Dnes Escort" + lokace "Hlavní město Praha"
- **`components/profil/ProfilWeekSchedule.tsx`**
  - Escort dny v týdenním kalendáři — fialová tečka + text "Escort"

### 7. Profil page
- **`app/[locale]/profil/[slug]/page.tsx`**
  - Předává `isEscortToday` do ProfilHero i ProfilStickyCta
  - Fallback objekty zahrnují `isEscortToday: false`

### 8. Booking queries
- **`lib/booking-queries.ts`**
  - Escort dívky v kalendáři: `isWorking: true`, `locationName: 'Escort'`
  - SQL sort: escort dívky řazeny jako working

### 9. Telegram bot
- **`lib/telegram-ai/tool-handlers.ts`**
  - Escort-day dívky rozpoznány přes `isEscortDay`
  - Caption: "Escort" místo hodin

### 10. CSS
- **`app/globals.css`**
  - `.girl-photo-time-escort` — fialové pozadí + okraj (#a855f7)
  - `.girl-photo-time-escort .girl-photo-dot` — fialová pulsující tečka
  - `.today-btn-escort` — fialový gradient button v admin
  - `.today-status-escort .today-status-dot` — fialová tečka v admin panelu

---

## TypeScript check: PASS
## Next.js build: PASS
## Commit: NE (čeká na review)
