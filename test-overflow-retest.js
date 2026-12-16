const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 100 });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'
  });
  const page = await context.newPage();

  // Login
  await page.goto('http://localhost:3000/booking');
  await page.waitForLoadState('domcontentloaded');
  await page.fill('input[name="email"]', 'info@lovelygirls.cz');
  await page.fill('input[name="password"]', 'admin123');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {}),
    page.click('button[type="submit"]')
  ]);

  await page.goto('http://localhost:3000/booking/calendar');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000);

  console.log('=== OVERFLOW RE-TEST ===');

  // Check body scroll width
  const bodyW = await page.evaluate(() => document.body.scrollWidth);
  const vw = await page.evaluate(() => window.innerWidth);
  console.log(`body.scrollWidth = ${bodyW}px`);
  console.log(`window.innerWidth = ${vw}px`);
  console.log(`overflow = ${bodyW > vw ? 'YES (BUG STILL EXISTS)' : 'NO (FIXED)'}`);

  // Check individual elements that might overflow
  const elements = [
    { name: 'sf-topbar', sel: '.sf-topbar' },
    { name: 'sf-main-area', sel: '.sf-main-area' },
    { name: 'sf-content', sel: '.sf-content' },
    { name: 'cal-date-bar / cal-days-row', sel: '.cal-date-bar, .cal-days-row, [class*="date-bar"], [class*="days-row"]' },
    { name: 'cal-stats-bar', sel: '.cal-stats-bar, [class*="stats"]' },
    { name: 'body', sel: 'body' },
  ];

  console.log('\n=== Per-element scroll widths ===');
  for (const { name, sel } of elements) {
    const result = await page.$$eval(sel, (els, vw) => {
      return els.map(el => ({
        class: el.className?.toString().substring(0, 60),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        overflow: el.scrollWidth > vw
      }));
    }, vw);
    if (result.length === 0) {
      console.log(`${name}: NOT FOUND`);
    } else {
      for (const r of result) {
        console.log(`${name}: scrollW=${r.scrollWidth} clientW=${r.clientWidth} overflow=${r.overflow ? 'YES' : 'no'}`);
      }
    }
  }

  // Try scrolling right to verify
  await page.screenshot({ path: '/tmp/overflow-retest-01.png' });
  await page.evaluate(() => window.scrollTo(100, 0));
  await page.waitForTimeout(300);
  const scrollX = await page.evaluate(() => window.scrollX);
  console.log(`\nAfter scrollTo(100,0): window.scrollX = ${scrollX} (0 = cannot scroll = FIXED)`);
  await page.screenshot({ path: '/tmp/overflow-retest-02-scrolled.png' });

  await page.waitForTimeout(3000);
  await browser.close();
})().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
