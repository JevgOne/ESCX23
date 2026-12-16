# Plán: Bot menu — zobrazit dívky po dnech/směnách na zbytek týdne

## Zadání
Klient napíše cokoliv do bota → zobrazí se přehled zbytku týdne (dnes až neděle), rozdělený po dnech a směnách (ráno/odpoledne). U každé směny vidí kdo pracuje a klikne na dívku → pokračuje booking flow.

## Aktuální stav
- `showAvailableGirlsMenu()` v `booking-flow.ts:1122-1221` scanuje 7 dní, generuje composite image s fotkami všech dívek, pod ní inline keyboard s tlačítky dívek (2 per row) + "Moje rezervace"
- Composite image = vizuálně hezké, ale **neříká kdy kdo pracuje** — jen jména
- Po kliknutí na dívku → `handleGirlSelectedCallback` → ukáže dostupné dny → klient vybere den → booking flow

## Problém
Klient neví, kdo pracuje KTERÝ den a jakou směnu. Musí kliknout na každou dívku zvlášť, aby zjistil kdy má volno. User chce, aby se rovnou zobrazil přehled "Středa ráno: Emily, Caty / Středa odpoledne: Aneta / Čtvrtek..."

---

## Navrhovaný UX flow

### Varianta A: Zpráva per den (doporučeno)
Pro každý zbývající den (dnes → neděle) pošle **jednu zprávu** s textem + inline keyboard:

```
📅 Středa 28.11.

🌅 Ráno (10:00–14:00):
  💋 Emily    💋 Caty

🌇 Odpoledne (14:00–21:00):
  💋 Aneta    💋 Nika

[💋 Emily] [💋 Caty]
[💋 Aneta] [💋 Nika]
```

Callback data: `bk_girl:{girlId}:{date}` — přeskočí výběr dne, rovnou do booking flow pro konkrétní den.

**Výhody:** Přehledné, klient vidí celý den naráz, tlačítka jsou přímo pod popisem.
**Nevýhody:** Pokud pracuje 5+ dní, bude 5+ zpráv — Telegram to zvládne, ale je to hodně messages.

### Varianta B: Jedna zpráva s day-selection (alternativa)
Poslat jednu souhrnnou zprávu s tlačítky dnů:

```
📅 Tento týden:

St 28.11. — Emily, Caty, Aneta, Nika
Čt 29.11. — Emily, Luna, Natalie
Pá 30.11. — Caty, Nika, Nina
So 01.12. — Emily, Aneta

[St 28.11.] [Čt 29.11.]
[Pá 30.11.] [So 01.12.]
```

Klient klikne den → pošle se detail dne se směnami a tlačítky dívek (jako varianta A ale jen pro jeden den).

**Výhody:** Kompaktní, jen 1 zpráva.
**Nevýhody:** Extra krok (den → detail), klient nevidí směny bez kliknutí.

### Doporučení: **Varianta B** (kompaktní) s rozbalením per den

Důvod: User říká "dát na výběr kdo pracuje po zbytek týdne" — Varianta B dá přehled celého týdne v jedné zprávě. Varianta A by při 5 dnech poslala 5 zpráv, což je moc.

Po kliknutí na den se pošle detail se směnami (ráno/odpoledne) a tlačítky dívek → klient klikne na dívku → přeskočí `handleGirlSelectedCallback` (výběr dne) a jde rovnou do `handleDateSelectedCallback` s konkrétním dnem.

---

## Technický plán

### Definice směn
```
Ranní (🌅): shift_start < 14:00
Odpolední/večerní (🌇): shift_start >= 14:00
```
Pokud dívka má shift 10:00–21:00, zobrazí se v **obou** skupinách? Ne — zobrazí se ve skupině odpovídající jejímu **začátku směny**. Klient jí pak může bookovat kdykoliv během jejího shiftu.

Alternativa: shift 10:00-21:00 = "celodenní" (🌞). Ale to komplikuje UX. Jednodušší: podle start_time rozdělit do ráno/odpoledne.

**Doporučení:** Rozhodující je `shift_start`. Start < 14:00 → ranní, >= 14:00 → odpolední. Jednoduché a jednoznačné.

### Soubory ke změně

#### 1. `lib/telegram-ai/booking-flow.ts` — refactor `showAvailableGirlsMenu()`

**Stávající chování (řádky 1122-1221):**
- Scanuje 7 dní
- Sbírá všechny dívky do jedné mapy
- Generuje composite image (fotky v kruhu)
- Inline keyboard: tlačítka dívek + "Moje rezervace"

**Nové chování — fáze 1 (týdenní přehled):**

```typescript
export async function showAvailableGirlsMenu(chatId: string, lang: Lang = 'cs'): Promise<void> {
  const today = getPragueToday();
  const todayDate = new Date(today + 'T12:00:00');
  const todayDow = todayDate.getDay(); // 0=Sun
  const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;

  // Collect girl data per day
  type DayInfo = { date: string; label: string; girls: { id: number; name: string; shiftStart: string }[] };
  const days: DayInfo[] = [];

  for (let i = 0; i <= daysUntilSunday; i++) {
    const d = new Date(todayDate.getTime() + i * 86400000);
    const dateStr = formatDateStr(d);
    const calGirls = await getCalendarGirls(dateStr);
    const working = calGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd);

    // Filter out fully booked girls
    const withSlots = [];
    for (const g of working) {
      const slots = await getAvailableSlots(g.id, dateStr);
      if (slots.length > 0) withSlots.push(g);
    }

    if (withSlots.length > 0) {
      days.push({
        date: dateStr,
        label: formatDate(dateStr, lang),
        girls: withSlots.map(g => ({ id: g.id, name: g.name, shiftStart: g.shiftStart! })),
      });
    }
  }

  if (days.length === 0) {
    await sendMessage(chatId, t(lang, 'flow.no_girls_today'));
    return;
  }

  // Build summary message
  let text = `<b>✨ ${t(lang, 'flow.week_overview')}</b>\n`;
  for (const day of days) {
    const names = day.girls.map(g => g.name).join(', ');
    text += `\n📅 <b>${day.label}</b> — ${names}`;
  }

  // Inline keyboard: one button per day
  const keyboard = days.map(d => [{
    text: `📅 ${d.label} (${d.girls.length})`,
    callback_data: `bk_day:${d.date}`,
  }]);
  keyboard.push([{ text: `📋 ${t(lang, 'btn.my_bookings')}`, callback_data: 'bk_my_bookings' }]);

  await sendMessage(chatId, text, {
    replyMarkup: { inline_keyboard: keyboard },
  });
}
```

#### 2. `lib/telegram-ai/booking-flow.ts` — nová funkce `handleDayDetailCallback()`

Po kliknutí na den → detail se směnami a tlačítky dívek:

```typescript
async function handleDayDetailCallback(
  chatId: string,
  date: string,
  lang: Lang = 'cs',
): Promise<void> {
  const calGirls = await getCalendarGirls(date);
  const working = calGirls.filter(g => g.isWorking && g.shiftStart && g.shiftEnd);

  // Filter fully booked
  const withSlots = [];
  for (const g of working) {
    const slots = await getAvailableSlots(g.id, date);
    if (slots.length > 0) withSlots.push(g);
  }

  if (withSlots.length === 0) {
    await sendMessage(chatId, t(lang, 'error.no_slots_day', { date: formatDate(date, lang) }));
    return;
  }

  // Split into morning (start < 14:00) and afternoon (start >= 14:00)
  const morning = withSlots.filter(g => {
    const h = parseInt(g.shiftStart!.split(':')[0], 10);
    return h < 14;
  });
  const afternoon = withSlots.filter(g => {
    const h = parseInt(g.shiftStart!.split(':')[0], 10);
    return h >= 14;
  });

  let text = `📅 <b>${formatDate(date, lang)}</b>\n`;
  if (morning.length > 0) {
    text += `\n🌅 ${t(lang, 'shift.morning')}:\n`;
    text += morning.map(g => `  💋 ${g.name} (${g.shiftStart}–${g.shiftEnd})`).join('\n');
  }
  if (afternoon.length > 0) {
    text += `\n🌇 ${t(lang, 'shift.afternoon')}:\n`;
    text += afternoon.map(g => `  💋 ${g.name} (${g.shiftStart}–${g.shiftEnd})`).join('\n');
  }

  // Buttons: girl name, 2 per row. Callback includes date to skip date selection.
  const allGirls = [...morning, ...afternoon];
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < allGirls.length; i += 2) {
    const row = [{ text: `💋 ${allGirls[i].name}`, callback_data: `bk_girl_date:${allGirls[i].id}:${date}` }];
    if (i + 1 < allGirls.length) {
      row.push({ text: `💋 ${allGirls[i + 1].name}`, callback_data: `bk_girl_date:${allGirls[i + 1].id}:${date}` });
    }
    buttons.push(row);
  }
  buttons.push([{ text: t(lang, 'btn.back'), callback_data: 'bk_week_menu' }]);

  await sendMessage(chatId, text, {
    replyMarkup: { inline_keyboard: buttons },
  });
}
```

#### 3. `lib/telegram-ai/booking-flow.ts` — nové callbacky v `handleBookingCallback()`

Přidat do routeru:

```typescript
// bk_day:{YYYY-MM-DD} — day selected from week overview
if (callbackData.startsWith('bk_day:')) {
  const date = callbackData.slice(7);
  await handleDayDetailCallback(chatId, date, lang);
  return true;
}

// bk_girl_date:{girlId}:{YYYY-MM-DD} — girl+date selected, skip date selection
if (callbackData.startsWith('bk_girl_date:')) {
  const parts = callbackData.split(':');
  if (parts.length >= 3) {
    const girlId = parseInt(parts[1], 10);
    const date = parts[2];
    await handleDateSelectedCallback(chatId, girlId, date, lang);
    return true;
  }
}

// bk_week_menu — back to week overview
if (callbackData === 'bk_week_menu') {
  await showAvailableGirlsMenu(chatId, lang);
  return true;
}
```

#### 4. `lib/telegram-i18n.ts` — nové překlady

```typescript
// cs
'flow.week_overview': 'Tento týden',
'shift.morning': 'Dopoledne',
'shift.afternoon': 'Odpoledne',
'error.no_slots_day': 'Na {date} bohužel nikdo nemá volný termín.',

// en
'flow.week_overview': 'This week',
'shift.morning': 'Morning',
'shift.afternoon': 'Afternoon',
'error.no_slots_day': 'No available slots on {date}.',

// uk
'flow.week_overview': 'Цього тижня',
'shift.morning': 'Ранок',
'shift.afternoon': 'Після обіду',
'error.no_slots_day': 'На {date} немає вільних слотів.',
```

### Co se NEZMĚNÍ
- `lib/telegram-bot.ts` — stále volá `showAvailableGirlsMenu(chatId, lang)`, žádná změna
- `handleDateSelectedCallback` — stávající funkce, nový callback `bk_girl_date` ji volá přímo
- `startBookingFlow` — beze změny
- Zbytek booking flow (duration, slot offer, confirm) — beze změny

### Co se ODSTRANÍ
- Composite image generace (`generateGirlsComposite`) z `showAvailableGirlsMenu` — nahrazeno textovým přehledem. Kompozitní obrázek se neposílá v týdenním přehledu (byl by zmatený). Dá se případně ponechat v `handleDayDetailCallback` pro vizuál, ale doporučuji textový přehled — je rychlejší a informativnější.

---

## Telegram API limity
- Max 100 buttons per message → při 7 dnech a max 10 dívkách = max ~40 tlačítek → OK
- Callback data max 64 bytes → `bk_girl_date:99:2026-12-01` = 29 bytes → OK
- Max 4096 chars per message → textový přehled s 7 dny a 5 dívkami ≈ 500 znaků → OK

## Komplikace a edge cases
1. **Dnes je neděle** → jen 1 den zbývá (dnes)
2. **Žádná dívka nepracuje zbytek týdne** → zpráva "Tento týden nikdo nemá volno, nový rozvrh v pondělí"
3. **Dívka pracuje celodenní směnu (10:00-21:00)** → zařadí se do "dopoledne" (shift_start < 14:00), ale v detailu dne se zobrazí plný shift čas. Klient ji může bookovat kdykoliv.
4. **Performance**: pro každý den se volá `getCalendarGirls()` + pro každou dívku `getAvailableSlots()` → až 7×N DB dotazů. S ~5 dívkami a 5 dny = ~30 dotazů. Akceptovatelné, ale při >10 dívkách může být pomalejší. `getCalendarGirls` je jednoduchý SQL, `getAvailableSlots` dělá 3 queries per girl per day.

---

## Implementační kroky (pro implementátora)

1. Přidat i18n klíče do `lib/telegram-i18n.ts` (cs/en/uk)
2. Refaktorovat `showAvailableGirlsMenu()` v `booking-flow.ts` — nahradit composite image textovým přehledem + day buttons
3. Přidat `handleDayDetailCallback()` v `booking-flow.ts` — detail dne se směnami
4. Přidat `bk_day:`, `bk_girl_date:`, `bk_week_menu` callbacky do `handleBookingCallback()`
5. Otestovat v TG: celý flow od textu → přehled týdne → klik den → klik dívka → booking flow
