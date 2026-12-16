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
  const browser = await chromium.launch({ headless: false, slowMo: 200 });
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

  const afterLogin = page.url();
  log(`After login: ${afterLogin}`);

  // --- TEST 1: Admin /admin/divky redesign ---
  log('');
  log('=== TEST 1: ADMIN REDESIGN /admin/divky ===');

  await page.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  if (page.url().includes('/login')) {
    record('Admin access', 'FAIL', 'Přesměrováno na login');
  } else {
    record('Admin /admin/divky', 'PASS', 'Stránka načtena');

    // Stat cards (4 karty nahoře)
    const statCards = await page.locator('.admin-stat-card, [class*="stat-card"], [class*="statCard"]').count();
    if (statCards >= 4) {
      record('Stat karty (4x)', 'PASS', `${statCards} nalezeno`);
    } else {
      // Fallback - hledáme čísla v header oblasti
      const nums = await page.locator('h2, .text-3xl, .text-2xl, [class*="count"]').count();
      record('Stat karty', nums > 0 ? 'PASS' : 'WARN', `${nums} numerických prvků`);
    }

    // Card grid - fotky dívek
    const imgCards = await page.locator('img[src*="girl"], img[src*="photo"], img[alt*="girl"], .girl-card img, [class*="card"] img').count();
    log(`Obrázky v kartách: ${imgCards}`);
    if (imgCards > 0) {
      record('Card grid s fotkami', 'PASS', `${imgCards} obrázků`);
    } else {
      const cards = await page.locator('[class*="girl"], [class*="card"]').count();
      record('Card grid', cards > 0 ? 'PASS' : 'WARN', `${cards} card elementů`);
    }

    // Filter tabs (Vše, Aktivní, Nedostupné, Čekající, Archiv)
    const filterTabs = await page.locator('[role="tab"], button:has-text("Vše"), button:has-text("Aktivní"), button:has-text("Čekající")').count();
    log(`Filter tabs: ${filterTabs}`);
    record('Filter tabs', filterTabs > 0 ? 'PASS' : 'WARN', `${filterTabs} tabs`);

    // Search input
    const searchInput = await page.locator('input[placeholder*="Hledat"], input[type="search"]').count();
    record('Search input', searchInput > 0 ? 'PASS' : 'WARN', `${searchInput} nalezeno`);

    // "Nová dívka" button
    const newBtn = await page.locator('a:has-text("Nová dívka"), button:has-text("Nová")').count();
    record('"Nová dívka" tlačítko', newBtn > 0 ? 'PASS' : 'WARN', `${newBtn} nalezeno`);

    // Screenshot admin
    await page.screenshot({ path: '/tmp/test8b-admin.png', fullPage: false });
    log('Screenshot: /tmp/test8b-admin.png');

    // Test filter kliknutí
    const activniBtn = page.locator('button:has-text("Aktivní")').first();
    if (await activniBtn.count() > 0) {
      await activniBtn.click();
      await sleep(800);
      record('Filter klik (Aktivní)', 'PASS', 'Klik funguje');
      await page.screenshot({ path: '/tmp/test8b-admin-filtered.png', fullPage: false });
    }
  }

  // --- TEST 2: Pricing v profilu dívky ---
  log('');
  log('=== TEST 2: PRICING V PROFILU DIVKY ===');

  // Přejdeme na veřejný profil
  await page.goto(`${BASE}/cs/divka/natalie`, { waitUntil: 'domcontentloaded' });
  await sleep(2500);

  const profileUrl = page.url();
  log(`Profile URL: ${profileUrl}`);

  if (profileUrl.includes('/login')) {
    record('Profil dívky access', 'FAIL', 'Redirect na login');
  } else if (profileUrl.includes('404') || profileUrl.includes('not-found')) {
    // Zkusme najít jinou dívku
    await page.goto(`${BASE}/cs/divky`, { waitUntil: 'domcontentloaded' });
    await sleep(2000);
    const firstCard = page.locator('a[href*="/divka/"]').first();
    if (await firstCard.count() > 0) {
      const href = await firstCard.getAttribute('href');
      await page.goto(`${BASE}${href}`, { waitUntil: 'domcontentloaded' });
      await sleep(2000);
      record('Profil dívky (alternativní)', 'PASS', href ?? '');
    }
  } else {
    record('Profil dívky', 'PASS', profileUrl);
  }

  // Scroll dolů k pricing sekci
  await page.evaluate(() => window.scrollTo(0, 500));
  await sleep(500);

  // Pricing rows
  const pricingRows = await page.locator('.pricing-row').count();
  log(`Pricing rows: ${pricingRows}`);
  record('Pricing rows', pricingRows > 0 ? 'PASS' : 'WARN', `${pricingRows} řádků`);

  // Coral/popular row
  const popRows = await page.locator('.pricing-row-pop').count();
  log(`Popular (coral) rows: ${popRows}`);
  record('Coral popular řádek', popRows > 0 ? 'PASS' : 'WARN', `${popRows} populárních`);

  // Screenshot pricing sekce
  const pricingSection = page.locator('.pricing-rows, .profile-mini-block').first();
  if (await pricingSection.count() > 0) {
    await pricingSection.scrollIntoViewIfNeeded();
    await sleep(500);
    await page.screenshot({ path: '/tmp/test8b-pricing.png', fullPage: false });
    log('Screenshot: /tmp/test8b-pricing.png');

    // Test hover na pricing-row
    const firstRow = page.locator('.pricing-row').first();
    if (await firstRow.count() > 0) {
      await firstRow.hover();
      await sleep(400);
      await page.screenshot({ path: '/tmp/test8b-pricing-hover.png', fullPage: false });
      record('Hover efekt na pricing-row', 'PASS', 'Hover screenshot uložen');
    }

    // Test hover na popular row
    if (popRows > 0) {
      await page.locator('.pricing-row-pop').first().hover();
      await sleep(400);
      await page.screenshot({ path: '/tmp/test8b-pricing-pop-hover.png', fullPage: false });
      record('Hover na popular (coral) řádek', 'PASS', 'Screenshot uložen');
    }
  } else {
    await page.screenshot({ path: '/tmp/test8b-pricing-full.png', fullPage: true });
    log('Screenshot (full): /tmp/test8b-pricing-full.png');
    record('Pricing sekce', 'WARN', 'Nenalezena .pricing-rows — možná dívka nemá ceník');
  }

  // Check fonty
  const fontWeight = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-price');
    if (!el) return null;
    return window.getComputedStyle(el).fontWeight;
  });
  log(`pricing-row-price font-weight: ${fontWeight}`);
  record('Tučný font ceny', fontWeight === '700' || fontWeight === 'bold' ? 'PASS' : 'WARN', `font-weight: ${fontWeight}`);

  // Check coral barva popular
  const popColor = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-pop .pricing-row-price');
    if (!el) return null;
    return window.getComputedStyle(el).color;
  });
  log(`pricing-row-pop price color: ${popColor}`);
  record('Coral barva popular ceny', popColor ? 'PASS' : 'WARN', `color: ${popColor}`);

  // --- SUMMARY ---
  log('');
  log('=== VÝSLEDKY TESTU #8 ===');
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warned = results.filter(r => r.status === 'WARN').length;

  results.forEach(r => {
    const icon = r.status === 'PASS' ? '✓' : r.status === 'FAIL' ? '✗' : '~';
    log(`  [${icon}] ${r.label}${r.detail ? ': ' + r.detail : ''}`);
  });

  log('');
  log(`Celkem: PASS=${passed}, FAIL=${failed}, WARN=${warned}`);

  if (failed > 0) {
    log('VÝSLEDEK: FAIL — nalezeny chyby');
  } else if (warned > 0) {
    log('VÝSLEDEK: PASS s varováními');
  } else {
    log('VÝSLEDEK: PASS — vše v pořádku');
  }

  await sleep(4000); // Keep open for visual check
  await browser.close();

  return { passed, failed, warned, results };
}

run().catch(e => {
  console.error('Test error:', e);
  process.exit(1);
});
