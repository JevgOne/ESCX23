const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 500 });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto('http://localhost:3333/booking');
  await page.waitForLoadState('networkidle');
  await page.fill('input[name="email"]', 'info@lovelygirls.cz');
  await page.fill('input[name="password"]', 'Admin2026!');
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/login-verify-01.png' });
  await page.click('button[type="submit"]');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  console.log('URL after login:', page.url());
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/login-verify-02.png' });
  await browser.close();
})().catch(err => { console.error(err.message); process.exit(1); });
