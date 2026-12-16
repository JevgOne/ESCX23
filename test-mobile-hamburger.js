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
  await page.waitForTimeout(1500);

  // === CHECK 1: Hamburger visible ===
  const hamburgerLabel = await page.$('label[for="sf-sidebar-toggle"]');
  const hamburgerVisible = hamburgerLabel ? await hamburgerLabel.isVisible() : false;
  console.log('CHECK hamburger (label[for=sf-sidebar-toggle]):', !!hamburgerLabel, 'visible:', hamburgerVisible);

  // === CHECK 2: Bottom navigation ===
  const bottomNav = await page.$('.sf-bottom-nav');
  const bottomNavVisible = bottomNav ? await bottomNav.isVisible() : false;
  console.log('CHECK bottom nav (.sf-bottom-nav):', !!bottomNav, 'visible:', bottomNavVisible);
  if (bottomNav) {
    const text = await bottomNav.textContent();
    console.log('Bottom nav content:', text?.trim().substring(0, 150));
  }

  // === CHECK 3: Sidebar hidden on mobile ===
  const sidebar = await page.$('.sf-sidebar');
  let sidebarTransform = null;
  if (sidebar) {
    sidebarTransform = await sidebar.evaluate(el => {
      const style = window.getComputedStyle(el);
      return { transform: style.transform, display: style.display, position: style.position };
    });
  }
  console.log('CHECK sidebar:', !!sidebar, JSON.stringify(sidebarTransform));

  // Screenshot before hamburger click
  await page.screenshot({ path: '/tmp/ham-01-before.png' });

  // === CHECK 4: Click hamburger ===
  if (hamburgerLabel) {
    await hamburgerLabel.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/tmp/ham-02-open.png' });
    
    // Check sidebar after click
    const sidebarAfter = await page.$('.sf-sidebar');
    let sidebarAfterStyle = null;
    if (sidebarAfter) {
      sidebarAfterStyle = await sidebarAfter.evaluate(el => {
        const style = window.getComputedStyle(el);
        return { transform: style.transform, left: style.left };
      });
    }
    console.log('CHECK sidebar after hamburger click:', JSON.stringify(sidebarAfterStyle));

    // Click overlay to close
    const overlay = await page.$('.sf-sidebar-overlay');
    if (overlay) {
      await overlay.click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: '/tmp/ham-03-closed.png' });
      console.log('CHECK overlay click to close: done');
    } else {
      console.log('CHECK overlay: NOT FOUND');
    }
  }

  // === CHECK 5: Mobile list vs grid ===
  const mobileList = await page.$('[class*="mobile-list"], [class*="MobileList"], .cal-mobile-day-list');
  console.log('CHECK mobile list component:', !!mobileList);
  if (mobileList) {
    const visible = await mobileList.isVisible();
    console.log('Mobile list visible:', visible);
  }

  // Check if grid is hidden on mobile
  const grid = await page.$('.cal-day-wrapper, .cal-grid, [class*="cal-grid"]');
  console.log('CHECK cal grid element:', !!grid);
  if (grid) {
    const visible = await grid.isVisible();
    console.log('Cal grid visible on mobile (should be false):', visible);
  }

  // === CHECK 6: Horizontal overflow ===
  const bodyW = await page.evaluate(() => document.body.scrollWidth);
  const vw = await page.evaluate(() => window.innerWidth);
  console.log(`CHECK overflow: body=${bodyW}px viewport=${vw}px overflow=${bodyW > vw ? 'YES (BUG)' : 'NO (ok)'}`);

  // === CHECK 7: Day view default ===
  const urlParams = await page.evaluate(() => new URLSearchParams(window.location.search).get('view'));
  console.log('CHECK URL view param:', urlParams);
  const denBtn = await page.$('button:has-text("Den"), .view-btn.active, [data-view="day"]');
  console.log('CHECK Den button/day view active:', !!denBtn);

  await page.waitForTimeout(4000);
  await browser.close();
})().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
