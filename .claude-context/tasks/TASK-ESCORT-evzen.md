# EVŽEN REVIEW: Escort režim

**Datum:** 2026-12-17
**Reviewer:** EVŽEN THE KING
**Status:** SCHVÁLENO S DROBNOU VÝHRADOU

---

## Doslovné zadání uživatele vs. implementace

| # | Doslovné zadání | Implementace | Verdikt |
|---|----------------|--------------|---------|
| 1 | "potřebuju zapinat profily holkam i na escort" | Admin TodayPanel: tlačítko "Escort dnes" / "Zrušit escort" (`setEscortDay`/`removeEscortDay` v actions.ts) | **OK** |
| 2 | "nebudou mít jako dobu od do" | `schedule_exceptions` s `exception_type = 'escort'`, null `start_time`/`end_time` | **OK** |
| 3 | "badge bude místo Dnes 10:00 - 16:00 tak třeba **Dnes Escort**" | ProfilHero: `${todayLbl} Escort` = "Dnes Escort" — **OK**. ProfilStickyCta: `${L.today} Escort` = "Dnes Escort" — **OK**. **GirlCard: zobrazuje pouze "Escort" BEZ prefixu "Dnes"** — NESEDÍ s doslovným zadáním. | **DROBNÁ ODCHYLKA** |
| 4 | "i dopředu aby byly normalne i v kalendaři" | `setEscortDay` přijímá libovolné datum (ne jen dnes). Den-override page `/dostupnost/den/[date]/page.tsx` s tlačítky "Nastavit Escort" / "Zrušit escort". Týdenní rozvrh (`ProfilWeekSchedule.tsx`) zobrazuje escort dny fialovou tečkou + text "Escort". | **OK** |
| 5 | "bez lokace, jenom Hlavní mesto Praha třeba" | `ESCORT_LOC_LABEL = { cs: 'Hlavní město Praha', en: 'Prague', de: 'Prag', uk: 'Прага' }` v GirlCard, ProfilHero, ProfilStickyCta | **OK** |
| 6 | barva fialová (#a855f7) ne zlatá | CSS: `.girl-photo-time-escort` = #a855f7, `.today-btn-escort` = #a855f7 gradient, `.today-status-escort` = #a855f7 | **OK** |
| 7 | "bude potřeba aby na to fungoval i Telegram bot" | `tool-handlers.ts`: escort dívky v getAvailableGirls (filtr opraven na `g.isWorking`), checkAvailability (guard opraven), getWeekSchedule (guard opraven), caption "Escort (10:00-22:30)". `booking-flow.ts`: getAvailableSlots + filterGirlsWithSlots s fallback 10:00/22:30. | **OK** (po fix1) |
| 8 | "na rezervace atd, přidala se ta holka do systemu rezervací a tak dale" | `booking-actions.ts`: getAvailableGirls escort branch s synthetic 10:00-22:30, getAvailableSlots escort branch 10:00-22:30. `booking-queries.ts`: getCalendarGirls s `isWorking: true` a `isEscortDay`. | **OK** (po fix1) |
| 9 | syntetický rozsah 10:00-22:30 | `booking-actions.ts` řádky 294-296 a 360-361: `shiftStart = '10:00'; shiftEnd = '22:30'` | **OK** |

---

## Drobná odchylka: GirlCard badge

**Zadání:** "badge bude místo **Dnes** 10:00 - 16:00 tak třeba **Dnes** Escort"

**Implementace GirlCard.tsx řádek 138:**
```tsx
{ESCORT_LABEL[locale] ?? 'Escort'}
```
Zobrazuje pouze **"Escort"** bez prefixu **"Dnes"**.

**Srovnání s ostatními komponentami:**
- ProfilHero (řádek 209): `${todayLbl} ${ESCORT_BADGE_LABEL}` = **"Dnes Escort"** — SPRÁVNĚ
- ProfilStickyCta (řádek 70): `${L.today} Escort` = **"Dnes Escort"** — SPRÁVNĚ
- GirlCard (řádek 138): `Escort` — **CHYBÍ "Dnes"**

**Hodnocení:** Dívka na normální směně v GirlCard zobrazuje "Dnes 10:00 — 16:00" (řádek 144: `{todayLabel} {girl.shiftFrom} — {girl.shiftTo}`). Escort by tedy logicky měl být "Dnes Escort" (s `{todayLabel}` prefixem), přesně jak říká doslovné zadání. Nicméně je to malá vizuální odchylka, ne funkční bug.

**Doporučení:** Opravit GirlCard řádek 138 na `{todayLabel} {ESCORT_LABEL[locale] ?? 'Escort'}` pro konzistenci s ostatními komponentami a doslovným zadáním.

---

## Kontrola QA bugů (fix1)

Kontrolor našel 3 kritické bugy v prvním QA. Implementátor je opravil (TASK-ESCORT-fix1.md). Kontrolor to potvrdil (TASK-ESCORT-fix1-qa.md: SCHVÁLENO). Ověřuji v kódu:

| Bug | Opraveno | Ověření |
|-----|----------|---------|
| BUG-1: booking-actions escort neviditelný | ANO | `booking-actions.ts:288-296` + `359-361` — syntetický 10:00-22:30 |
| BUG-2: TG bot checkAvailability + getWeekSchedule | ANO | `tool-handlers.ts:92,323,365` — guard bez shiftStart/shiftEnd |
| BUG-3: TG bot filtr shiftStart/shiftEnd | ANO | `tool-handlers.ts:85,92` — filtr na `g.isWorking` |

---

## DB migrace

`lib/db.ts` řádek 1600+: Named migration `schedule_exceptions_escort` — recreate tabulky s `CHECK(exception_type IN ('unavailable', 'custom_hours', 'escort'))`. Vzor odpovídá existujícím migracím. **OK.**

---

## VERDIKT

**SCHVÁLENO S DROBNOU VÝHRADOU.**

Všechny funkční požadavky z doslovného zadání uživatele jsou splněny:
- Admin zapínání/vypínání escort na libovolný den
- Badge bez hodin, jen "Escort" (resp. "Dnes Escort" na profilu)
- Lokace "Hlavní město Praha"
- Fialová barva #a855f7
- Telegram bot funguje (po fix1)
- Rezervace fungují (po fix1) se syntetickým rozsahem 10:00-22:30

**Jediná odchylka:** GirlCard badge zobrazuje "Escort" bez "Dnes" prefixu, zatímco zadání explicitně říká "Dnes Escort". Ostatní komponenty (ProfilHero, ProfilStickyCta) mají "Dnes Escort" správně. Doporučuji opravit pro plnou konzistenci, ale NEBLOKUJE merge.
