# RESEARCH: Volné termíny StudioFlow na profilu

**Datum:** 2026-12-16
**Zadání:** Uživatel říká: "potřebuju nějak vymyslet jestli můžeme volné termíny ze systemu studioflow můžeme zrcadlit někde na profilu? ale nevím jestli by to nebylo zbytečné"

---

## 1. JAK SE POČÍTAJÍ VOLNÉ TERMÍNY

### Datový flow

```
girl_schedules (týdenní rozvrh)
  + schedule_exceptions (denní overrides)
  = směna (shiftStart → shiftEnd)

směna
  - bookings_v2 (potvrzené/probíhající rezervace)
  - booking_drafts (rozpracované rezervace, 30min expiry)
  - slot_locks (krátkodobé zámky proti race conditions)
  - GCal blocked events (synchronizované z Google Calendar)
  = VOLNÉ SLOTY
```

### Existující funkce

1. **`getAvailableSlots()` v `lib/telegram-ai/booking-flow.ts:2573`**
   - Používá TG bot pro zobrazení volných časů klientovi
   - Volá `getCalendarGirls(date)` → zjistí směnu
   - Pak DB query na bookings + drafts + locks + GCal
   - `computeFreeSlots()` → pole volných časů (15min grid)

2. **`getAvailableSlots()` v `lib/booking-actions.ts:195`**
   - Používá operátorský booking panel
   - Stejná logika, vrací `{ time: string; available: boolean }[]`

3. **Per-girl config:**
   - `booking_start_offset` — kolik minut po začátku směny začít nabízet (Emily: 30min)
   - `booking_break_minutes` — pauza mezi rezervacemi (default 15min)
   - `booking_allowed_durations` — povolené délky (30/45/60/90/120 min)

### Co se aktuálně zobrazuje na profilu

Profil (`/profil/[slug]`) už zobrazuje:
- **Dnešní status:** "Dnes 10:00–16:00" / "Později 16:30" (ProfilHero, ProfilStickyCta)
- **Týdenní rozvrh:** Widget "Tento týden" s dny/časy (ProfilDetails:533-578)
- **Lokace:** Kde pracuje dnes (Praha 2, Praha 3...)
- **NEZOBRAZUJE:** Volné sloty / obsazenost / "Příští volný termín v 14:30"

---

## 2. ANALÝZA: DÁVÁ TO SMYSL?

### Argumenty PRO

| Výhoda | Popis |
|--------|-------|
| Urgency / FOMO | "Zbývají 3 volné termíny" → konverzní tlačítko |
| Transparentnost | Klient vidí že dívka je populární (sociální důkaz) |
| Méně telefonátů | Klient ví kdy je volno, nemusí volat aby se ptal |
| Bot onboarding | CTA "Rezervuj online" → Telegram bot → přímý booking |

### Argumenty PROTI

| Problém | Závažnost |
|---------|-----------|
| **Realtime zátěž** | VYSOKÁ — slot data se mění s každou rezervací/draftem, stránka by musela být uncached (`dynamic = 'force-dynamic'`) nebo se revalidovat často |
| **Falešný pocit přesnosti** | STŘEDNÍ — sloty se mění v reálném čase (draft expiruje za 30min), zobrazené info může být zastaralé za minutu |
| **Privátní data** | STŘEDNÍ — veřejné zobrazení obsazenosti prozrazuje business informace (kolik má rezervací) |
| **Zbytečnost pro telefonáty** | NÍZKÁ — většina klientů volá/píše, ne self-service booking |
| **UI complexity** | STŘEDNÍ — slot grid na profilu je hodně informací, musí se dobře navrhnout aby nepřehlcoval |

### Stav bookingového systému

Booking systém funguje INTERNĚ (operátorky + TG bot). Veřejný web NEMÁ žádný booking flow. Klient volá telefon nebo píše přes WhatsApp/Telegram. Zobrazit volné sloty na profilu by znamenalo:

1. **Bez CTA:** Jen informativní "2 volné termíny dnes" → klient volá
2. **S CTA na bota:** "Rezervuj online přes Telegram" → přesměrování na TG bota
3. **Plný web booking:** Nový formulář na webu → masivní práce (neexistuje)

---

## 3. DOPORUČENÍ: NE PRO MVP, ANO JAKO LIGHT VERZE

### Plné "slot grid" na profilu: **NE**

Zobrazovat konkrétní volné sloty (14:00, 14:30, 15:00...) na veřejném profilu **nedoporučuji**:
- Příliš granulární data pro veřejnost
- Cache problém (data zastarávají okamžitě)
- Přetížení UI — profil už má hodně informací
- Klient stejně musí volat/psát (žádný web booking flow)

### Light verze: "Volné termíny dnes" indikátor — **ANO, stojí za úvahu**

Jednoduchý indikátor na profilu, který řekne:
- "Dnes má volné termíny" (zelená) / "Dnes plně obsazena" (červená)
- Volitelně: "Zbývají 3 volné termíny" (číslo bez konkrétních časů)

**Implementace light verze:**

```typescript
// Nová funkce v lib/queries.ts nebo booking-queries.ts:
export async function getGirlSlotAvailability(girlId: number, date: string): Promise<{
  hasSlots: boolean;
  slotCount: number;  // přibližný počet
}> {
  // Volat existující getAvailableSlots() z booking-flow.ts
  const slots = await getAvailableSlots(girlId, date);
  return { hasSlots: slots.length > 0, slotCount: slots.length };
}
```

**UI na profilu:**
```
┌────────────────────────────┐
│ ✓ Dnes volné termíny       │  ← zelená, pokud hasSlots
│ Rezervace: +420... / TG bot│  ← CTA
└────────────────────────────┘
```

nebo

```
┌────────────────────────────┐
│ ✗ Dnes plně obsazena        │  ← červená
│ Zítra: 10:00–16:00         │  ← fallback na zítřejší směnu
└────────────────────────────┘
```

### Nejlepší varianta: **Počet volných termínů v badge**

Místo slotů zobrazit jednoduchý badge přímo v ProfilHero nebo ProfilStickyCta:

```
Dnes 10:00–16:00 · 5 volných termínů
```

nebo pokud je obsazená:

```
Dnes 10:00–16:00 · plně obsazena
```

**Výhody:**
- Minimální UI změna (1 řádek textu navíc)
- Konverzní motivace (FOMO efekt)
- Neprozrazuje konkrétní časy
- Cache: stačí revalidate=60 (1 minuta), nemusí být realtime

---

## 4. TECHNICKÉ PŘEKÁŽKY

### Performance

`getAvailableSlots()` dělá 4 DB queries + 1 GCal API call. Na profilu je to navíc k existujícím ~10 queries. Ale profil už je `dynamic = 'force-dynamic'`, takže cache není problém.

**Řešení:** Volat slot check POUZE pro dnešní den a POUZE pro dívky co mají směnu (status working/later).

### Cache

Profil stránka je uncached (dynamic). Slot data se mění s každou rezervací. Pro light verzi ("5 volných termínů") je tolerance na staleness ~1-5 minut akceptovatelná.

### GCal dependency

`getAvailableSlots()` v booking-flow.ts volá `getGCalBlockedRangesCached()` — tohle cached (5min). Pro profil je to OK, ale přidává latenci (~200ms) pokud cache miss.

**Alternativa:** Pro profil slot badge vypustit GCal check a počítat jen z DB (bookings + drafts + locks). Méně přesné ale rychlejší.

---

## 5. ZÁVĚREČNÉ DOPORUČENÍ

| Varianta | Doporučení | Důvod |
|----------|------------|-------|
| Plné slot grid | **NE** | Přetíží UI, cache problém, žádný web booking |
| Light badge ("5 volných") | **ANO, nízká priorita** | Minimální práce (~2h), FOMO efekt, žádný UX harm |
| Nic | **Validní** | Uživatel sám pochybuje, booking je přes telefon/bot |

**Moje doporučení: Odložit na později.** Uživatel sám pochybuje ("nevím jestli by to nebylo zbytečné"). Aktuálně to není blocker — klienti volají/píšou. Pokud se v budoucnu spustí veřejný web booking nebo se zvýší počet TG bot rezervací, light verze s badge dává smysl.

Pokud uživatel chce implementovat TEĎ, nejlepší varianta je **badge "X volných termínů"** v ProfilStickyCta pod "Dnes 10:00–16:00". Implementace: ~2h, 3 soubory (queries + ProfilStickyCta + ProfilDetails).
