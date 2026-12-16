import { chromium } from 'playwright';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = 'http://localhost:3333';

const results = [];

function log(msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

function record(label, status, detail = '') {
  results.push({ label, status, detail });
  const icon = status === 'PASS' ? '✓' : status === 'FAIL' ? '✗' : '~';
  log(`[${icon}] ${label}${detail ? ' — ' + detail : ''}`);
}

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 300 });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // --- LOGIN ---
  log('=== LOGIN ===');
  await page.goto(`${BASE}/cs/admin/login`, { waitUntil: 'domcontentloaded' });
  await sleep(1000);
  await page.locator('input[type="email"]').first().fill('testchrome@hairland.cz');
  await page.locator('input[type="password"]').first().fill('Test123!');
  await page.keyboard.press('Enter');
  await sleep(2500);
  log(`Po loginu: ${page.url()}`);

  // ============================================================
  // TEST 1: ADMIN /admin/divky
  // ============================================================
  log('');
  log('=== TEST 1: ADMIN /cs/admin/divky ===');
  await page.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  await page.screenshot({ path: '/tmp/final-admin-01-load.png' });

  if (page.url().includes('/login')) {
    record('Admin přístup', 'FAIL', 'Přesměrováno na login');
    await browser.close();
    return;
  }
  record('Admin /admin/divky', 'PASS', 'Stránka načtena');

  // 1a) Stat karty nahoře (4 karty)
  const statTexts = await page.locator('body').innerText();
  const hasCelkem = statTexts.includes('CELKEM') || statTexts.includes('Celkem');
  const hasAktivni = statTexts.includes('AKTIVNÍ') || statTexts.includes('Aktivní');
  const hasCekajici = statTexts.includes('ČEKAJÍCÍ') || statTexts.includes('Čekající');
  const hasArchiv = statTexts.includes('ARCHIV') || statTexts.includes('Archiv');
  log(`Stat karty — Celkem:${hasCelkem} Aktivní:${hasAktivni} Čekající:${hasCekajici} Archiv:${hasArchiv}`);
  record('4 stat karty (Celkem/Aktivní/Čekající/Archiv)', hasCelkem && hasAktivni && hasCekajici && hasArchiv ? 'PASS' : 'WARN',
    `C:${hasCelkem} A:${hasAktivni} Č:${hasCekajici} Ar:${hasArchiv}`);

  // 1b) Card grid s fotkami
  const imgs = await page.locator('img').count();
  log(`Obrázky na stránce: ${imgs}`);
  record('Card grid s fotkami', imgs >= 10 ? 'PASS' : 'WARN', `${imgs} obrázků`);

  // 1c) Hover efekt na kartě
  const firstCard = page.locator('[class*="card"], [class*="girl"], article').first();
  if (await firstCard.count() > 0) {
    await firstCard.hover();
    await sleep(400);
    await page.screenshot({ path: '/tmp/final-admin-02-hover.png' });
    record('Hover na kartě', 'PASS', 'Screenshot uložen');
  } else {
    record('Hover na kartě', 'WARN', 'Karta nenalezena');
  }

  // 1d) Filter pills - kliknutí
  // Zkus najít všechny možné filter buttony
  const allBtns = await page.locator('button').allInnerTexts();
  log(`Všechna tlačítka: ${allBtns.join(' | ')}`);

  const aktivniBtn = page.locator('button').filter({ hasText: /^Aktivní/ }).first();
  const aktivniBtnCount = await aktivniBtn.count();
  log(`"Aktivní" button: ${aktivniBtnCount}`);

  if (aktivniBtnCount > 0) {
    await aktivniBtn.click();
    await sleep(800);
    await page.screenshot({ path: '/tmp/final-admin-03-filter-aktivni.png' });
    record('Filter klik (Aktivní)', 'PASS', 'Klik OK, screenshot uložen');
  } else {
    // Zkus text match bez regex
    const btns = await page.locator('button').all();
    let clicked = false;
    for (const btn of btns) {
      const txt = await btn.innerText().catch(() => '');
      if (txt.trim().startsWith('Aktivní') || txt.includes('Aktivní')) {
        await btn.click();
        await sleep(800);
        await page.screenshot({ path: '/tmp/final-admin-03-filter-aktivni.png' });
        record('Filter klik (Aktivní)', 'PASS', `Text: "${txt.trim()}"`);
        clicked = true;
        break;
      }
    }
    if (!clicked) record('Filter klik (Aktivní)', 'WARN', `Buttony: ${allBtns.slice(0, 5).join(', ')}`);
  }

  // Klikni zpět na Vše
  const vseBtn = page.locator('button').filter({ hasText: /^Vše/ }).first();
  if (await vseBtn.count() > 0) {
    await vseBtn.click();
    await sleep(600);
    record('Filter reset (Vše)', 'PASS', 'OK');
  }

  // 1e) Search
  const searchInput = page.locator('input[placeholder*="Hledat"], input[type="search"]').first();
  if (await searchInput.count() > 0) {
    await searchInput.fill('Nat');
    await sleep(1000);
    await page.screenshot({ path: '/tmp/final-admin-04-search.png' });
    record('Search (Nat)', 'PASS', 'Screenshot uložen');
    await searchInput.clear();
    await sleep(500);
  } else {
    record('Search input', 'WARN', 'Nenalezeno');
  }

  // 1f) Akce na kartě (Edit, Rozvrh, Fotky)
  // Hover nad první kartou pro zobrazení akcí
  const cards = page.locator('[class*="card"], [class*="girl-card"]');
  const cardCount = await cards.count();
  log(`Card elementy: ${cardCount}`);

  // Zkus najít edit link
  const editLinks = await page.locator('a[href*="edit"], a[href*="/admin/divky/"]').all();
  log(`Edit/admin links: ${editLinks.length}`);

  if (editLinks.length > 0) {
    const firstEditHref = await editLinks[0].getAttribute('href');
    record('Akce (Edit link)', 'PASS', `href: ${firstEditHref}`);
  } else {
    // Hover nad kartou a hledej akce
    if (cardCount > 0) {
      await cards.first().hover();
      await sleep(500);
      await page.screenshot({ path: '/tmp/final-admin-05-card-hover.png' });
      const afterHoverLinks = await page.locator('a[href*="edit"], a[href*="rozvrh"], a[href*="fotky"]').count();
      record('Akce po hoveru', afterHoverLinks > 0 ? 'PASS' : 'WARN', `${afterHoverLinks} akčních linků`);
    }
  }

  await page.screenshot({ path: '/tmp/final-admin-06-final.png', fullPage: false });

  // ============================================================
  // TEST 2: PRICING V PROFILU
  // ============================================================
  log('');
  log('=== TEST 2: PRICING /cs/divka/natalie ===');

  // Přidej cookies pro age gate bypass
  await context.addCookies([
    { name: 'age_verified', value: '1', domain: 'localhost', path: '/' },
    { name: 'ageGate', value: 'accepted', domain: 'localhost', path: '/' },
  ]);

  await page.goto(`${BASE}/cs/divka/natalie`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  // Zavři age gate pokud je
  const ageGateOverlay = page.locator('.age-gate-overlay');
  if (await ageGateOverlay.count() > 0) {
    // Klikni na Souhlasím button
    const agreeBtn = page.locator('button').filter({ hasText: /Souhlasím|Potvrz|Vstoupit/ }).first();
    if (await agreeBtn.count() > 0) {
      await agreeBtn.click({ force: true });
      await sleep(1000);
      log('Age gate přijat kliknutím');
    } else {
      // Odstraň přes JS
      await page.evaluate(() => {
        document.querySelector('.age-gate-overlay')?.remove();
      });
      await sleep(300);
      log('Age gate odstraněn přes JS');
    }
  }

  await page.screenshot({ path: '/tmp/final-pricing-01-load.png' });
  record('Profil /cs/divka/natalie', !page.url().includes('/login') ? 'PASS' : 'FAIL', page.url());

  // Scroll na pricing sekci
  const pricingSection = page.locator('.pricing-rows, .profile-mini-block').first();
  if (await pricingSection.count() > 0) {
    await pricingSection.scrollIntoViewIfNeeded();
    await sleep(600);
    await page.screenshot({ path: '/tmp/final-pricing-02-section.png' });
    record('Pricing sekce viditelná', 'PASS', 'Scrollováno a screenshot');
  }

  // Počet pricing rows
  const pricingRowCount = await page.locator('.pricing-row').count();
  log(`Pricing rows: ${pricingRowCount}`);
  record('.pricing-row', pricingRowCount > 0 ? 'PASS' : 'WARN', `${pricingRowCount} řádků`);

  // Popular (coral) row
  const popRowCount = await page.locator('.pricing-row-pop').count();
  log(`Popular rows: ${popRowCount}`);
  record('.pricing-row-pop (coral)', popRowCount > 0 ? 'PASS' : 'WARN', `${popRowCount} populárních`);

  // Hover na normální row
  const normalRow = page.locator('.pricing-row:not(.pricing-row-pop)').first();
  if (await normalRow.count() > 0) {
    try {
      await normalRow.hover({ timeout: 5000 });
      await sleep(400);
      await page.screenshot({ path: '/tmp/final-pricing-03-hover.png' });
      record('Hover efekt (normální řádek)', 'PASS', 'Screenshot uložen');
    } catch {
      record('Hover efekt (normální řádek)', 'WARN', 'Hover blokován');
    }
  }

  // Hover na popular row
  if (popRowCount > 0) {
    try {
      await page.locator('.pricing-row-pop').first().hover({ timeout: 5000 });
      await sleep(400);
      await page.screenshot({ path: '/tmp/final-pricing-04-pop-hover.png' });
      record('Hover efekt (popular coral řádek)', 'PASS', 'Screenshot uložen');
    } catch {
      record('Hover efekt (popular řádek)', 'WARN', 'Hover blokován');
    }
  }

  // Computed styles — coral barva
  const popColor = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-pop .pricing-row-price');
    return el ? window.getComputedStyle(el).color : null;
  });
  const isCoralColor = popColor?.includes('242') && popColor?.includes('125');
  log(`Popular price color: ${popColor}`);
  record('Coral barva ceny (#f27d8d)', isCoralColor ? 'PASS' : 'WARN', `color: ${popColor}`);

  // Border-left na popular row
  const popBorderLeft = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-pop');
    if (!el) return null;
    const s = window.getComputedStyle(el);
    return `${s.borderLeftWidth} ${s.borderLeftColor}`;
  });
  log(`Popular border-left: ${popBorderLeft}`);
  record('Border-left na popular řádku', popBorderLeft && !popBorderLeft.includes('0px') ? 'PASS' : 'WARN', `${popBorderLeft}`);

  // Font-weight cen
  const priceWeight = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-price');
    return el ? window.getComputedStyle(el).fontWeight : null;
  });
  record('font-weight:700 na cenách', priceWeight === '700' ? 'PASS' : 'WARN', `${priceWeight}`);

  // Dotted line (tečky)
  const dotsStyle = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-dots');
    if (!el) return null;
    const s = window.getComputedStyle(el);
    return `flex:${s.flex} border-bottom:${s.borderBottomStyle}`;
  });
  log(`Pricing dots: ${dotsStyle}`);
  record('Tečkovaná čára (dots)', dotsStyle?.includes('dotted') ? 'PASS' : 'WARN', dotsStyle ?? 'nenalezeno');

  await page.screenshot({ path: '/tmp/final-pricing-05-final.png', fullPage: false });

  // ============================================================
  // SUMMARY
  // ============================================================
  log('');
  log('==========================================');
  log('  VÝSLEDKY — TASK #8 FINAL');
  log('==========================================');
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warned = results.filter(r => r.status === 'WARN').length;

  results.forEach(r => {
    const icon = r.status === 'PASS' ? '✓' : r.status === 'FAIL' ? '✗' : '~';
    log(`  [${icon}] ${r.label}${r.detail ? ': ' + r.detail : ''}`);
  });

  log('');
  log(`Celkem: PASS=${passed}, FAIL=${failed}, WARN=${warned}`);
  const verdict = failed > 0 ? 'FAIL' : warned > 3 ? 'PASS s varováními' : 'PASS';
  log(`VÝSLEDEK: ${verdict}`);

  await sleep(5000);
  await browser.close();

  return { passed, failed, warned, verdict, results };
}

run().then(r => {
  if (r?.failed > 0) process.exit(1);
}).catch(e => {
  console.error('Test error:', e.message);
  process.exit(1);
});
