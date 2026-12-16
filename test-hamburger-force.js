const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 150 });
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

  // Find what the hamburger icon actually is
  console.log('=== Hamburger element info ===');
  const hambInfo = await page.$$eval('[class*="hamburger"], label[for="sf-sidebar-toggle"], .sf-topbar-hamburger, .sf-hamburger', els => 
    els.map(e => ({
      tag: e.tagName,
      class: e.className,
      id: e.id,
      visible: e.getBoundingClientRect().width > 0,
      rect: JSON.stringify(e.getBoundingClientRect())
    }))
  );
  console.log(JSON.stringify(hambInfo, null, 2));
  
  // Check topbar
  console.log('\n=== Topbar elements ===');
  const topbarEls = await page.$$eval('.sf-topbar *', els => 
    els.map(e => ({
      tag: e.tagName,
      class: e.className?.toString().substring(0,80),
      id: e.id,
      text: e.textContent?.trim().substring(0,30)
    })).slice(0, 20)
  );
  console.log(JSON.stringify(topbarEls, null, 2));

  // Try clicking at position of hamburger (top-left area based on screenshot)
  console.log('\n=== Click at topbar hamburger position ===');
  await page.screenshot({ path: '/tmp/hb-before.png' });
  
  // The ≡ icon appears at roughly x=40, y=28 based on screenshot
  await page.mouse.click(40, 28);
  await page.waitForTimeout(800);
  await page.screenshot({ path: '/tmp/hb-after-click.png' });
  
  // Check sidebar state after click
  const sidebarStyle = await page.$eval('.sf-sidebar', el => {
    const s = window.getComputedStyle(el);
    return { transform: s.transform, left: s.left, opacity: s.opacity };
  }).catch(() => null);
  console.log('Sidebar style after click:', JSON.stringify(sidebarStyle));

  // Check overlay
  const overlayVisible = await page.$eval('.sf-sidebar-overlay', el => {
    const s = window.getComputedStyle(el);
    return { opacity: s.opacity, display: s.display, pointerEvents: s.pointerEvents };
  }).catch(() => null);
  console.log('Overlay style after click:', JSON.stringify(overlayVisible));

  // Try force-clicking the label
  try {
    await page.locator('label[for="sf-sidebar-toggle"]').click({ force: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: '/tmp/hb-after-label-click.png' });
    console.log('Force label click: done');
  } catch (e) {
    console.log('Force label click error:', e.message);
  }

  await page.waitForTimeout(4000);
  await browser.close();
})().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
