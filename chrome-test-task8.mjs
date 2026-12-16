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

  const emailInput = page.locator('input[type="email"], input[name="email"]').first();
  const passInput = page.locator('input[type="password"]').first();

  await emailInput.fill('info@lovelygirls.cz');
  await passInput.fill('Lovely2026!');
  await page.keyboard.press('Enter');
  await sleep(2000);

  const afterLogin = page.url();
  log(`After login URL: ${afterLogin}`);

  if (afterLogin.includes('/login')) {
    // Try testchrome account
    await emailInput.fill('testchrome@hairland.cz');
    await passInput.fill('Test123!');
    await page.keyboard.press('Enter');
    await sleep(2000);
  }

  const finalLoginUrl = page.url();
  log(`Final URL after login: ${finalLoginUrl}`);

  // --- TEST 1: Admin /admin/divky ---
  log('');
  log('=== TEST 1: ADMIN /admin/divky ===');

  await page.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  const adminUrl = page.url();
  if (adminUrl.includes('/login')) {
    record('Admin /admin/divky access', 'FAIL', 'Redirected to login');
  } else {
    record('Admin /admin/divky access', 'PASS', adminUrl);

    // Check card grid
    const cards = await page.locator('[class*="card"], [class*="grid"] > *, .girl-card, [data-testid*="girl"]').count();
    log(`Found ${cards} card-like elements`);
    if (cards > 0) {
      record('Card grid present', 'PASS', `${cards} cards found`);
    } else {
      // Try alternative selectors
      const anyGrid = await page.locator('.grid, [class*="grid"]').count();
      record('Card grid present', anyGrid > 0 ? 'PASS' : 'WARN', `grid elements: ${anyGrid}`);
    }

    // Check stat cards (numbers/stats at top)
    const statElements = await page.locator('[class*="stat"], [class*="Stat"], [class*="count"], h2 + p, .text-3xl, .text-2xl').count();
    log(`Stat-like elements: ${statElements}`);
    record('Stat cards present', statElements > 0 ? 'PASS' : 'WARN', `${statElements} stat elements`);

    // Check for filter/search elements
    const filterElements = await page.locator('input[type="search"], input[placeholder*="Hledat"], input[placeholder*="filtr"], select, [class*="filter"], [class*="Filter"]').count();
    log(`Filter elements: ${filterElements}`);
    record('Filter/search present', filterElements > 0 ? 'PASS' : 'WARN', `${filterElements} filter elements`);

    // Check action buttons
    const actionBtns = await page.locator('button, a[href*="edit"], a[href*="new"]').count();
    log(`Action buttons: ${actionBtns}`);
    record('Action buttons present', actionBtns > 0 ? 'PASS' : 'WARN', `${actionBtns} buttons`);

    // Screenshot
    await page.screenshot({ path: '/tmp/test8-admin-divky.png', fullPage: false });
    log('Screenshot saved: /tmp/test8-admin-divky.png');

    // Scroll down to see more
    await page.mouse.wheel(0, 500);
    await sleep(1000);
    await page.screenshot({ path: '/tmp/test8-admin-divky-scroll.png', fullPage: false });
  }

  // --- TEST 2: Pricing v profilu dívky ---
  log('');
  log('=== TEST 2: PRICING V PROFILU DIVKY ===');

  // Navigate to first girl profile from admin
  await page.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  // Try to find a link to a girl profile
  const girlLinks = page.locator('a[href*="/divky/"], a[href*="/girls/"]');
  const girlLinksCount = await girlLinks.count();
  log(`Girl profile links found: ${girlLinksCount}`);

  if (girlLinksCount > 0) {
    const firstGirlHref = await girlLinks.first().getAttribute('href');
    log(`Navigating to: ${firstGirlHref}`);
    await page.goto(`${BASE}${firstGirlHref}`, { waitUntil: 'domcontentloaded' });
    await sleep(2000);
    record('Girl profile navigation', 'PASS', firstGirlHref);
  } else {
    // Try public profile page
    await page.goto(`${BASE}/cs/divky`, { waitUntil: 'domcontentloaded' });
    await sleep(2000);
    const pubLinks = page.locator('a[href*="/divky/"]');
    const pubCount = await pubLinks.count();
    if (pubCount > 0) {
      const href = await pubLinks.first().getAttribute('href');
      log(`Public profile link: ${href}`);
      await page.goto(`${BASE}${href}`, { waitUntil: 'domcontentloaded' });
      await sleep(2000);
      record('Girl profile navigation (public)', 'PASS', href);
    } else {
      record('Girl profile navigation', 'WARN', 'No girl profile links found');
    }
  }

  const profileUrl = page.url();
  log(`Profile URL: ${profileUrl}`);

  if (!profileUrl.includes('/login')) {
    // Check pricing table/section
    const pricingSection = await page.locator('[class*="pric"], [class*="Pric"], table, .pricing, #pricing').count();
    log(`Pricing elements: ${pricingSection}`);
    record('Pricing section present', pricingSection > 0 ? 'PASS' : 'WARN', `${pricingSection} pricing elements`);

    // Check for coral/popular row
    const coralRows = await page.locator('[class*="coral"], [class*="popular"], [class*="Popular"], [class*="highlight"]').count();
    log(`Coral/popular elements: ${coralRows}`);
    record('Coral popular row', coralRows > 0 ? 'PASS' : 'WARN', `${coralRows} elements`);

    // Screenshot pricing area
    await page.screenshot({ path: '/tmp/test8-pricing.png', fullPage: false });
    log('Screenshot saved: /tmp/test8-pricing.png');

    // Try hover on pricing rows
    const tableRows = page.locator('tr, [class*="row"]');
    const rowCount = await tableRows.count();
    log(`Table rows for hover test: ${rowCount}`);

    if (rowCount > 2) {
      await tableRows.nth(1).hover();
      await sleep(500);
      await page.screenshot({ path: '/tmp/test8-pricing-hover.png', fullPage: false });
      record('Pricing hover interaction', 'PASS', 'Hover screenshot captured');
    } else {
      record('Pricing hover interaction', 'WARN', `Only ${rowCount} rows found`);
    }

    // Check fonts (look for specific font classes or computed styles)
    const fontElements = await page.locator('[class*="font"], [style*="font"]').count();
    log(`Font-related elements: ${fontElements}`);
    record('Font styling present', fontElements > 0 ? 'PASS' : 'WARN', `${fontElements} elements`);

    // Full page screenshot
    await page.screenshot({ path: '/tmp/test8-pricing-full.png', fullPage: true });
  }

  // --- SUMMARY ---
  log('');
  log('=== VÝSLEDKY ===');
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warned = results.filter(r => r.status === 'WARN').length;

  results.forEach(r => {
    const icon = r.status === 'PASS' ? '✓' : r.status === 'FAIL' ? '✗' : '~';
    log(`  [${icon}] ${r.label}${r.detail ? ': ' + r.detail : ''}`);
  });

  log('');
  log(`Celkem: PASS=${passed}, FAIL=${failed}, WARN=${warned}`);

  await sleep(3000); // Keep browser open for visual inspection
  await browser.close();

  return { passed, failed, warned, results };
}

run().catch(e => {
  console.error('Test error:', e);
  process.exit(1);
});
