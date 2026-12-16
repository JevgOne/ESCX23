const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 300 });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  
  // === Login ===
  console.log('--- Login ---');
  await page.goto('http://localhost:3333/booking');
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-01-login.png' });
  
  const loginForm = await page.$('input[name="email"], input[type="email"]');
  if (loginForm) {
    await page.fill('input[name="email"]', 'admin@lovelygirls.cz');
    await page.fill('input[name="password"]', 'admin123');
    await page.click('button[type="submit"]');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
  }
  
  console.log('After login URL:', page.url());
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-02-after-login.png' });
  
  if (page.url().includes('error=invalid')) {
    console.log('ERROR: Login still failed');
    // Try info@ with Admin2026! just in case
    await page.fill('input[name="email"]', 'info@lovelygirls.cz');
    await page.fill('input[name="password"]', 'Admin2026!');
    await page.click('button[type="submit"]');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
    console.log('After 2nd attempt URL:', page.url());
    if (page.url().includes('error=invalid') || page.url().endsWith('/booking')) {
      await browser.close();
      process.exit(1);
    }
  }

  // === TEST 1: Dashboard Desktop ===
  console.log('\n--- DASHBOARD (desktop 1280x800) ---');
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  console.log('URL:', page.url());
  
  const pageText = await page.innerText('body').catch(() => '');
  
  // Headings
  const headings = await page.$$eval('h1, h2, h3, h4', els => els.map(el => el.textContent?.trim()).filter(Boolean));
  console.log('Headings:', JSON.stringify(headings));
  
  // Weekly overview check
  console.log('Has "Týdenní přehled":', pageText.includes('Týdenní přehled'));
  console.log('Has "přehled":', pageText.includes('přehled'));
  console.log('Has "Dostupnost":', pageText.includes('Dostupnost') || pageText.includes('dostupnost'));
  
  // 7-day grid check
  const dayNames = ['Pondělí','Úterý','Středa','Čtvrtek','Pátek','Sobota','Neděle','Mon','Tue','Wed','Thu','Fri','Sat','Sun','Po','Út','St','Čt','Pá','So','Ne'];
  const daysFound = dayNames.filter(d => pageText.includes(d));
  console.log('Days found:', daysFound);
  
  // Color check
  const allClasses = await page.$$eval('*', els => [...new Set(els.flatMap(el => [...el.classList]))]);
  const colorClasses = allClasses.filter(c => c.match(/green|yellow|red|gray|grey|bg-/));
  console.log('Color-related classes:', colorClasses.slice(0, 20));
  
  // Clickable cells
  const cursors = await page.$$('[class*="cursor-pointer"]');
  console.log('cursor-pointer elements:', cursors.length);
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-03-dashboard-desktop.png', fullPage: true });

  // === TEST 2: Dashboard Mobile ===
  console.log('\n--- DASHBOARD (mobile 375x812) ---');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(500);
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-04-dashboard-mobile.png' });
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-05-dashboard-mobile-scroll.png' });
  
  const bodyScrollW = await page.evaluate(() => document.body.scrollWidth);
  const vpW = await page.evaluate(() => window.innerWidth);
  console.log('Horizontal overflow check:', bodyScrollW, 'vs', vpW, '→', bodyScrollW > vpW + 5 ? 'OVERFLOW (bad)' : 'OK');
  
  // Bottom nav
  const bottomNavEl = await page.$('nav[class*="bottom"], [class*="bottom-nav"], [class*="bottomNav"], [class*="BottomNav"], nav:last-of-type');
  console.log('Bottom nav element:', !!bottomNavEl);
  
  // === TEST 3: Quick Booking Mobile ===
  console.log('\n--- QUICK BOOKING (mobile 375x812) ---');
  await page.goto('http://localhost:3333/booking/quick');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  console.log('URL:', page.url());
  const quickHeadings = await page.$$eval('h1, h2, h3', els => els.map(el => el.textContent?.trim()).filter(Boolean));
  console.log('Headings:', JSON.stringify(quickHeadings));
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-06-quick-mobile.png' });
  
  const quickText = await page.innerText('body').catch(() => '');
  
  // Times check
  const allTimes = quickText.match(/\b\d{1,2}:\d{2}\b/g);
  const uniqueTimes = allTimes ? [...new Set(allTimes)].sort() : [];
  console.log('All times on page:', uniqueTimes.slice(0, 25));
  
  const non30min = uniqueTimes.filter(t => t.endsWith(':15') || t.endsWith(':45'));
  console.log('Non-30min times (:15/:45):', non30min.length > 0 ? non30min : 'NONE — only 30min grid');
  
  // Girl ordering
  const girlNames = ['Emily','Katy','Alina','Sandra','Michaela','Nicole','Veronika','Anna','Jana','Eva','Tereza','Lucie','Petra','Markéta','Natasha','Kristyna'];
  const foundGirls = girlNames.filter(n => quickText.includes(n));
  console.log('Girls visible:', foundGirls);
  
  // Scroll and check more
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-07-quick-mobile-scroll.png' });
  
  // Desktop quick
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-08-quick-desktop.png', fullPage: true });
  
  const desktopQuickText = await page.innerText('body').catch(() => '');
  const desktopTimes = desktopQuickText.match(/\b\d{1,2}:\d{2}\b/g);
  const desktopUniTimes = desktopTimes ? [...new Set(desktopTimes)].sort() : [];
  console.log('Desktop quick - times:', desktopUniTimes.slice(0, 25));
  const desktopNon30 = desktopUniTimes.filter(t => t.endsWith(':15') || t.endsWith(':45'));
  console.log('Desktop non-30min times:', desktopNon30.length > 0 ? desktopNon30 : 'NONE');
  
  console.log('\n--- DONE ---');
  await browser.close();
})().catch(err => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
