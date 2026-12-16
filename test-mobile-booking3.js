const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ 
    headless: false,
    slowMo: 100
  });
  
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'
  });
  
  const page = await context.newPage();
  
  console.log('=== TEST: Login as admin info@lovelygirls.cz ===');
  
  await page.goto('http://localhost:3000/booking');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1000);
  
  await page.fill('input[name="email"]', 'info@lovelygirls.cz');
  await page.fill('input[name="password"]', 'admin123');
  await page.screenshot({ path: '/tmp/login-filled2.png' });
  
  // Submit and wait
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(e => console.log('Nav:', e.message)),
    page.click('button[type="submit"]')
  ]);
  
  console.log('After login URL:', page.url());
  await page.screenshot({ path: '/tmp/after-login2.png' });
  
  // Navigate to calendar
  await page.goto('http://localhost:3000/booking/calendar');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000);
  
  console.log('Calendar URL:', page.url());
  await page.screenshot({ path: '/tmp/calendar-mobile.png', fullPage: true });
  
  // Detailed element discovery
  console.log('\n=== All elements with class containing nav/bottom/hamburger/sidebar/mobile ===');
  const allEls = await page.$$eval('*', els => {
    const interesting = [];
    for (const el of els) {
      const cls = el.className?.toString() || '';
      const id = el.id || '';
      if (cls.match(/nav|bottom|hamburger|sidebar|mobile|menu-toggle/i) || 
          id.match(/nav|bottom|hamburger|sidebar|mobile|menu/i)) {
        interesting.push({
          tag: el.tagName,
          class: cls.substring(0, 100),
          id: id
        });
      }
    }
    return interesting.slice(0, 30);
  });
  console.log(JSON.stringify(allEls, null, 2));
  
  // Check overflow
  const bodyW = await page.evaluate(() => document.body.scrollWidth);
  const vw = await page.evaluate(() => window.innerWidth);
  console.log(`\nHorizontal overflow: body=${bodyW}, viewport=${vw}, overflow=${bodyW > vw}`);
  
  // Get all top-level CSS classes on body children
  console.log('\n=== Direct children of body ===');
  const bodyChildren = await page.$$eval('body > *', els => 
    els.map(e => ({ tag: e.tagName, class: e.className?.toString().substring(0, 80), id: e.id }))
  );
  console.log(JSON.stringify(bodyChildren, null, 2));
  
  await page.waitForTimeout(4000);
  await browser.close();
})().catch(err => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
