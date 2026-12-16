const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 150 });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'
  });
  const page = await context.newPage();

  // Collect console errors
  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => consoleErrors.push('PAGE ERROR: ' + err.message));

  console.log('=== TEST: Girl login anetta@lovelygirls.cz ===');

  await page.goto('http://localhost:3000/booking');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(800);

  console.log('URL before login:', page.url());
  await page.screenshot({ path: '/tmp/girl-01-login-page.png' });

  // Fill credentials
  await page.fill('input[name="email"]', 'anetta@lovelygirls.cz');
  await page.fill('input[name="password"]', 'Test123!');
  await page.screenshot({ path: '/tmp/girl-02-filled.png' });

  // Submit and wait for navigation or error
  const navigationPromise = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(e => ({ timeout: true, message: e.message }));
  await page.click('button[type="submit"]');
  const navResult = await navigationPromise;

  await page.waitForTimeout(1500);

  const urlAfter = page.url();
  console.log('Navigation result:', JSON.stringify(navResult));
  console.log('URL after submit:', urlAfter);

  await page.screenshot({ path: '/tmp/girl-03-after-submit.png' });

  // Check for error message on page
  const errorEl = await page.$('.login-error, [class*="error"]');
  if (errorEl) {
    const errorText = await errorEl.textContent();
    console.log('Error message on page:', errorText?.trim());
  } else {
    console.log('No error message on page');
  }

  // Check what's on the page now
  const bodyText = await page.evaluate(() => document.body.innerText.substring(0, 300));
  console.log('Page body text (first 300 chars):', bodyText);

  // Console errors
  console.log('\nConsole errors:', consoleErrors.length ? consoleErrors : 'none');

  await page.waitForTimeout(4000);
  await browser.close();
})().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
