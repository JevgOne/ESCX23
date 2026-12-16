const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ 
    headless: false,
    slowMo: 200
  });
  
  // Mobile viewport - iPhone 12 Pro
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'
  });
  
  const page = await context.newPage();
  
  console.log('=== TEST: Mobile login ===');
  
  await page.goto('http://localhost:3000/booking');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1000);
  
  // Try admin login
  const emailInput = await page.$('input[name="email"]');
  const passInput = await page.$('input[name="password"]');
  
  if (!emailInput || !passInput) {
    console.log('Login form not found, maybe already logged in');
    console.log('Current URL:', page.url());
  } else {
    await emailInput.fill('admin@lovelygirls.cz');
    await passInput.fill('admin123');
    
    await page.screenshot({ path: '/tmp/login-filled.png' });
    
    // Submit form and wait for navigation
    await Promise.all([
      page.waitForNavigation({ timeout: 10000 }).catch(e => console.log('Nav timeout:', e.message)),
      page.click('button[type="submit"]')
    ]);
    
    console.log('After submit URL:', page.url());
    await page.screenshot({ path: '/tmp/after-submit.png' });
  }
  
  // Go directly to calendar
  await page.goto('http://localhost:3000/booking/calendar');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000);
  
  console.log('Calendar URL:', page.url());
  await page.screenshot({ path: '/tmp/calendar-1.png', fullPage: true });
  
  // Check elements
  const elements = {
    'Bottom nav (.sf-bottom-nav)': '.sf-bottom-nav',
    'Bottom nav (.booking-bottom-nav)': '.booking-bottom-nav', 
    'Hamburger (.sf-hamburger)': '.sf-hamburger',
    'Hamburger (#sf-menu-toggle)': '#sf-menu-toggle',
    'Mobile list (.cal-mobile-list)': '.cal-mobile-list',
    'Sidebar (.sf-sidebar)': '.sf-sidebar',
    'Grid (.cal-day-wrapper)': '.cal-day-wrapper',
  };
  
  console.log('\n=== Element checks ===');
  for (const [name, selector] of Object.entries(elements)) {
    const el = await page.$(selector);
    if (el) {
      const visible = await el.isVisible();
      console.log(`${name}: EXISTS, visible=${visible}`);
    } else {
      console.log(`${name}: NOT FOUND`);
    }
  }
  
  // Check for ANY nav elements
  console.log('\n=== All nav-like elements ===');
  const navEls = await page.$$eval('nav, [class*="nav"], [class*="bottom"], [class*="hamburger"], [class*="menu"]', els => 
    els.map(e => ({ tag: e.tagName, class: e.className, id: e.id })).slice(0, 20)
  );
  console.log(JSON.stringify(navEls, null, 2));
  
  // Check overflow
  const bodyScrollWidth = await page.evaluate(() => document.body.scrollWidth);
  const viewportWidth = await page.evaluate(() => window.innerWidth);
  console.log(`\nOverflow: body=${bodyScrollWidth}px, viewport=${viewportWidth}px, overflow=${bodyScrollWidth > viewportWidth ? 'YES' : 'NO'}`);
  
  await page.waitForTimeout(3000);
  await browser.close();
})().catch(err => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
