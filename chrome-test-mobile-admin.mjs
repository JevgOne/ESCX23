import { chromium } from 'playwright';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = 'http://localhost:3333';

const CREDENTIALS = { email: 'testchrome@hairland.cz', password: 'Test123!' };

const results = [];

function log(msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

function record(page, status, detail = '') {
  results.push({ page, status, detail });
  const icon = status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : 'WARN';
  log(`[${icon}] ${page}${detail ? ' — ' + detail : ''}`);
}

async function tryLogin(page) {
  await page.goto(`${BASE}/cs/admin/login`, { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  const emailField = page.locator('input[type="email"], input[name="email"]');
  if ((await emailField.count()) === 0) return false;
  await emailField.fill(CREDENTIALS.email);
  await page.locator('input[type="password"]').fill(CREDENTIALS.password);
  await page.locator('button[type="submit"]').click();
  await sleep(3000);
  return !page.url().includes('/login');
}

async function checkHorizontalScroll(page, label) {
  const hasHScroll = await page.evaluate(() => {
    return document.documentElement.scrollWidth > document.documentElement.clientWidth;
  });
  if (hasHScroll) {
    const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientW = await page.evaluate(() => document.documentElement.clientWidth);
    record(label + ' — Horizontal scroll', 'FAIL', `scrollWidth=${scrollW} > clientWidth=${clientW}`);
  } else {
    record(label + ' — Horizontal scroll', 'PASS', 'No horizontal overflow');
  }
  return !hasHScroll;
}

async function checkColumnsStack(page, label) {
  // Check that columns are stacked (each grid/flex child occupies full width)
  const colInfo = await page.evaluate(() => {
    const containers = document.querySelectorAll('table, [class*="grid"], [class*="flex"]');
    const results = [];
    for (const container of Array.from(containers).slice(0, 5)) {
      const rect = container.getBoundingClientRect();
      results.push({
        tag: container.tagName,
        cls: container.className.slice(0, 60),
        width: Math.round(rect.width),
        scrollWidth: Math.round(container.scrollWidth),
      });
    }
    return results;
  });
  log(`Column containers: ${JSON.stringify(colInfo)}`);

  // Check if any table/grid has scrollWidth > viewport width
  const viewportWidth = 390; // iPhone 14 Pro
  const overflowing = colInfo.filter(c => c.scrollWidth > viewportWidth + 10);
  if (overflowing.length > 0) {
    record(label + ' — Column layout', 'WARN', `${overflowing.length} elements overflow viewport: ${JSON.stringify(overflowing.map(c => c.tag + '.' + c.cls.split(' ')[0]))}`);
  } else {
    record(label + ' — Column layout', 'PASS', 'All containers fit viewport');
  }
}

async function checkReadability(page, label) {
  // Check font sizes of important text elements
  const textInfo = await page.evaluate(() => {
    const selectors = ['h1', 'h2', 'h3', 'td', 'th', 'p', '[class*="title"]', '[class*="name"]'];
    const results = [];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const style = window.getComputedStyle(el);
        results.push({
          sel,
          fontSize: style.fontSize,
          text: el.textContent?.trim().slice(0, 30),
        });
      }
    }
    return results;
  });
  log(`Text elements: ${JSON.stringify(textInfo)}`);

  const tinyText = textInfo.filter(t => {
    const size = parseFloat(t.fontSize);
    return size < 11;
  });

  if (tinyText.length > 0) {
    record(label + ' — Text readability', 'WARN', `Small text (<11px): ${JSON.stringify(tinyText.map(t => t.sel + ':' + t.fontSize))}`);
  } else {
    record(label + ' — Text readability', 'PASS', 'All text >= 11px');
  }
}

async function run() {
  log('=== MOBILE ADMIN CHROME TEST ===');
  log(`Target: ${BASE}`);
  log('Viewport: iPhone 14 Pro (390x844)');

  const browser = await chromium.launch({ headless: false, slowMo: 100 });

  // Mobile viewport — iPhone 14 Pro
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await ctx.newPage();

  // ===== LOGIN =====
  log('\n=== LOGIN ===');
  const loggedIn = await tryLogin(page);
  if (!loggedIn) {
    record('Admin Login', 'FAIL', `URL after login: ${page.url()}`);
    log('CRITICAL: Login failed — cannot test admin panel');
    await browser.close();
    printSummary();
    return;
  }
  record('Admin Login', 'PASS', `Logged in as ${CREDENTIALS.email}`);

  // ===== TEST 1: /cs/admin/divky — Girls List =====
  log('\n=== TEST 1: Girls List /cs/admin/divky ===');
  await page.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  const divkyUrl = page.url();
  if (divkyUrl.includes('/login')) {
    record('/cs/admin/divky', 'FAIL', 'Redirected to login');
  } else {
    record('/cs/admin/divky', 'PASS', `Loaded: ${divkyUrl}`);

    // Count rows/items
    const rowCount = await page.locator('tr[data-href], tbody tr, [class*="girl-row"], [class*="girl-item"]').count();
    const anyRows = await page.locator('table tbody tr, [class*="row"]').count();
    log(`Girl rows: ${rowCount}, any rows: ${anyRows}`);
    if (rowCount > 0 || anyRows > 0) {
      record('/cs/admin/divky — Data rows', 'PASS', `${rowCount || anyRows} rows visible`);
    } else {
      record('/cs/admin/divky — Data rows', 'WARN', 'No rows found');
    }

    await checkHorizontalScroll(page, '/cs/admin/divky');
    await checkColumnsStack(page, '/cs/admin/divky');
    await checkReadability(page, '/cs/admin/divky');

    // Screenshot
    await page.screenshot({ path: '/tmp/mobile-admin-divky.png', fullPage: true });
    log('Screenshot: /tmp/mobile-admin-divky.png');
  }

  // ===== TEST 2: /cs/admin/divky/{id} — Girl Detail =====
  log('\n=== TEST 2: Girl Detail /cs/admin/divky/{id} ===');

  // Find first girl link
  await page.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
  await sleep(1500);

  let girlDetailUrl = null;
  const girlLinks = page.locator('a[href*="/admin/divky/"]');
  const girlLinksCount = await girlLinks.count();
  log(`Girl links found: ${girlLinksCount}`);

  if (girlLinksCount > 0) {
    const href = await girlLinks.first().getAttribute('href');
    girlDetailUrl = href?.startsWith('http') ? href : BASE + href;
    log(`Opening girl detail: ${girlDetailUrl}`);
  } else {
    // Try direct URL with ID 1
    girlDetailUrl = `${BASE}/cs/admin/divky/1`;
    log(`No girl links found, trying: ${girlDetailUrl}`);
  }

  await page.goto(girlDetailUrl, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  const detailUrl = page.url();
  if (detailUrl.includes('/login')) {
    record('/cs/admin/divky/{id}', 'FAIL', 'Redirected to login');
  } else {
    record('/cs/admin/divky/{id}', 'PASS', `Loaded: ${detailUrl}`);

    // Check form inputs
    const inputCount = await page.locator('input, textarea, select').count();
    log(`Form inputs: ${inputCount}`);
    if (inputCount > 0) {
      record('/cs/admin/divky/{id} — Form inputs', 'PASS', `${inputCount} inputs`);
    } else {
      record('/cs/admin/divky/{id} — Form inputs', 'WARN', 'No form inputs');
    }

    await checkHorizontalScroll(page, '/cs/admin/divky/{id}');
    await checkColumnsStack(page, '/cs/admin/divky/{id}');
    await checkReadability(page, '/cs/admin/divky/{id}');

    // Check if two-column layout stacks to single on mobile
    const twoColCheck = await page.evaluate(() => {
      const cols = document.querySelectorAll('[class*="col-"], [class*="grid-cols"], .md\\:grid-cols-2, .lg\\:grid-cols-2');
      const results = [];
      for (const col of Array.from(cols).slice(0, 3)) {
        const rect = col.getBoundingClientRect();
        const style = window.getComputedStyle(col);
        results.push({
          cls: col.className.slice(0, 50),
          width: Math.round(rect.width),
          display: style.display,
          gridTemplateColumns: style.gridTemplateColumns,
        });
      }
      return results;
    });
    log(`Two-col layout check: ${JSON.stringify(twoColCheck)}`);

    // If grid-template-columns is "1fr" or single value, columns are stacked
    const isStacked = twoColCheck.every(c =>
      !c.gridTemplateColumns || c.gridTemplateColumns === 'none' ||
      (c.gridTemplateColumns.split(' ').length === 1)
    );
    if (twoColCheck.length > 0) {
      if (isStacked) {
        record('/cs/admin/divky/{id} — Columns stacked', 'PASS', 'Grid uses single column on mobile');
      } else {
        record('/cs/admin/divky/{id} — Columns stacked', 'WARN', `Grid may still be multi-column: ${JSON.stringify(twoColCheck.map(c => c.gridTemplateColumns))}`);
      }
    } else {
      record('/cs/admin/divky/{id} — Columns stacked', 'PASS', 'No multi-column grid detected');
    }

    // Screenshot
    await page.screenshot({ path: '/tmp/mobile-admin-divky-detail.png', fullPage: true });
    log('Screenshot: /tmp/mobile-admin-divky-detail.png');

    // Scroll down and take another screenshot
    await page.evaluate(() => window.scrollTo(0, 500));
    await sleep(500);
    await page.screenshot({ path: '/tmp/mobile-admin-divky-detail-scroll.png', fullPage: false });
    log('Screenshot (scrolled): /tmp/mobile-admin-divky-detail-scroll.png');
  }

  // ===== ALSO TEST WITH ANDROID VIEWPORT =====
  log('\n=== Additional: Android Viewport (360x800) ===');
  const ctxAndroid = await browser.newContext({
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  });
  const pageAndroid = await ctxAndroid.newPage();

  // Login again for Android context
  const loggedInAndroid = await tryLogin(pageAndroid);
  if (loggedInAndroid) {
    await pageAndroid.goto(`${BASE}/cs/admin/divky`, { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    const androidHScroll = await pageAndroid.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (androidHScroll) {
      const sw = await pageAndroid.evaluate(() => document.documentElement.scrollWidth);
      const cw = await pageAndroid.evaluate(() => document.documentElement.clientWidth);
      record('Android /cs/admin/divky — Horizontal scroll', 'FAIL', `scrollWidth=${sw} > clientWidth=${cw}`);
    } else {
      record('Android /cs/admin/divky — Horizontal scroll', 'PASS', 'No horizontal overflow on Android');
    }
    await pageAndroid.screenshot({ path: '/tmp/mobile-admin-android-divky.png', fullPage: true });
    log('Screenshot: /tmp/mobile-admin-android-divky.png');
  } else {
    record('Android login', 'FAIL', 'Could not login on Android context');
  }

  await sleep(2000);
  await browser.close();

  printSummary();
}

function printSummary() {
  console.log('\n' + '='.repeat(70));
  console.log('MOBILE ADMIN CHROME TEST — RESULTS');
  console.log('='.repeat(70));

  const pass = results.filter(r => r.status === 'PASS');
  const fail = results.filter(r => r.status === 'FAIL');
  const warn = results.filter(r => r.status === 'WARN');

  console.log(`\nSUMMARY: PASS=${pass.length}  FAIL=${fail.length}  WARN=${warn.length}\n`);

  if (fail.length > 0) {
    console.log('--- FAILURES ---');
    fail.forEach(r => console.log(`  [FAIL] ${r.page}: ${r.detail}`));
  }
  if (warn.length > 0) {
    console.log('\n--- WARNINGS ---');
    warn.forEach(r => console.log(`  [WARN] ${r.page}: ${r.detail}`));
  }
  if (pass.length > 0) {
    console.log('\n--- PASSED ---');
    pass.forEach(r => console.log(`  [PASS] ${r.page}`));
  }

  console.log('\n' + '='.repeat(70));
  console.log('JSON_RESULTS:' + JSON.stringify(results));
}

run().catch(e => {
  console.error('FATAL:', e.message);
  process.exit(1);
});
