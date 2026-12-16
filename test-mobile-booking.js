const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ 
    headless: false,
    args: ['--start-maximized']
  });
  
  // Mobile viewport - iPhone 12 Pro
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'
  });
  
  const page = await context.newPage();
  
  console.log('=== TEST: Mobile layout /booking ===');
  
  // 1. Navigate to login
  await page.goto('http://localhost:3000/booking');
  await page.waitForLoadState('networkidle');
  console.log('URL after load:', page.url());
  
  // Screenshot login
  await page.screenshot({ path: '/tmp/test-01-login.png' });
  console.log('Screenshot: /tmp/test-01-login.png');
  
  // 2. Login as operator
  await page.fill('input[name="email"]', 'operatorka@lovelygirls.cz');
  await page.fill('input[name="password"]', 'oper123');
  await page.click('button[type="submit"]');
  
  await page.waitForLoadState('networkidle');
  console.log('URL after login:', page.url());
  
  await page.screenshot({ path: '/tmp/test-02-after-login.png' });
  console.log('Screenshot: /tmp/test-02-after-login.png');
  
  // 3. Navigate to calendar
  await page.goto('http://localhost:3000/booking/calendar');
  await page.waitForLoadState('networkidle');
  console.log('URL calendar:', page.url());
  
  await page.screenshot({ path: '/tmp/test-03-calendar-mobile.png', fullPage: true });
  console.log('Screenshot: /tmp/test-03-calendar-mobile.png');
  
  // 4. Check bottom navigation
  const bottomNav = await page.$('.sf-bottom-nav');
  console.log('Bottom nav exists:', !!bottomNav);
  if (bottomNav) {
    const isVisible = await bottomNav.isVisible();
    console.log('Bottom nav visible:', isVisible);
    const text = await bottomNav.textContent();
    console.log('Bottom nav text:', text?.trim().substring(0, 200));
  }
  
  // 5. Check hamburger menu
  const hamburger = await page.$('.sf-hamburger, .hamburger-btn, [class*="hamburger"]');
  console.log('Hamburger button exists:', !!hamburger);
  if (hamburger) {
    const isVisible = await hamburger.isVisible();
    console.log('Hamburger visible:', isVisible);
  }
  
  // 6. Check if sidebar is hidden on mobile
  const sidebar = await page.$('.sf-sidebar, [class*="sidebar"]');
  console.log('Sidebar element exists:', !!sidebar);
  if (sidebar) {
    const isVisible = await sidebar.isVisible();
    console.log('Sidebar visible on mobile (should be false):', isVisible);
  }
  
  // 7. Check horizontal overflow
  const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
  const viewportWidth = await page.evaluate(() => window.innerWidth);
  console.log('Body scroll width:', bodyWidth, '/ Viewport width:', viewportWidth);
  console.log('Horizontal overflow:', bodyWidth > viewportWidth ? 'YES (bug)' : 'NO (ok)');
  
  // 8. Check mobile list view  
  const mobileList = await page.$('.cal-mobile-list, [class*="mobile-list"], [class*="MobileList"]');
  console.log('Mobile list view exists:', !!mobileList);
  if (mobileList) {
    const isVisible = await mobileList.isVisible();
    console.log('Mobile list visible:', isVisible);
  }
  
  // 9. Check day view is default on mobile
  const currentView = await page.evaluate(() => {
    // Check URL params
    return window.location.search;
  });
  console.log('URL params:', currentView);
  
  // Check if day view is active
  const dayViewEl = await page.$('[data-view="day"].active, .view-day.active, .cal-day-view');
  console.log('Day view element:', !!dayViewEl);
  
  // Screenshot final state
  await page.screenshot({ path: '/tmp/test-04-calendar-full.png', fullPage: true });
  console.log('Screenshot: /tmp/test-04-calendar-full.png');
  
  // 10. Try clicking hamburger if exists
  if (hamburger) {
    await hamburger.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/tmp/test-05-hamburger-open.png' });
    console.log('Screenshot after hamburger click: /tmp/test-05-hamburger-open.png');
    
    const sidebarAfter = await page.$('.sf-sidebar, [class*="sidebar"]');
    if (sidebarAfter) {
      const isVisible = await sidebarAfter.isVisible();
      console.log('Sidebar visible after hamburger click:', isVisible);
    }
  }
  
  console.log('\n=== TEST COMPLETE ===');
  
  // Keep browser open 3 seconds for visual inspection
  await page.waitForTimeout(3000);
  await browser.close();
})().catch(err => {
  console.error('TEST ERROR:', err.message);
  process.exit(1);
});
