const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 400 });
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  
  // === Login ===
  await page.goto('http://localhost:3333/booking');
  await page.waitForLoadState('networkidle');
  await page.fill('input[name="email"]', 'admin@lovelygirls.cz');
  await page.fill('input[name="password"]', 'admin123');
  await page.click('button[type="submit"]');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);

  // === Quick booking on mobile ===
  console.log('\n--- QUICK BOOKING MOBILE FLOW ---');
  await page.goto('http://localhost:3333/booking/quick');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q-01-step1-day.png' });
  
  // Click DNES button
  const dnesBtn = await page.waitForSelector('button:has-text("DNES"), .qb-day:has-text("DNES")', { timeout: 5000 });
  if (dnesBtn) {
    await dnesBtn.click();
    await page.waitForTimeout(1500);
    console.log('Clicked DNES');
  }
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q-02-after-dnes.png' });
  
  // Check if girls appeared
  const bodyText = await page.innerText('body');
  console.log('Body has "qb-girl" class content:', bodyText.includes('Rebeca') || bodyText.includes('Sara') || bodyText.includes('Eliška'));
  
  // Look for girl buttons with .qb-girl class
  const girlBtns = await page.$$('.qb-girl');
  console.log('Girl buttons (.qb-girl):', girlBtns.length);
  
  if (girlBtns.length > 0) {
    const girlTexts = await Promise.all(girlBtns.map(b => b.textContent()));
    console.log('Girl buttons content:', girlTexts.map(t => t?.trim().substring(0, 40)));
    
    // Click first girl
    await girlBtns[0].click();
    await page.waitForTimeout(2000);
    console.log('Clicked first girl');
    
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q-03-after-girl.png' });
    
    // Check time slots
    const timeSlots = await page.$$('.qb-time');
    console.log('Time slots (.qb-time):', timeSlots.length);
    
    if (timeSlots.length > 0) {
      const timeTexts = await Promise.all(timeSlots.map(t => t.textContent()));
      const times = timeTexts.map(t => t?.trim()).filter(Boolean);
      console.log('All time slots:', times.sort());
      
      const non30 = times.filter(t => t?.endsWith(':15') || t?.endsWith(':45'));
      console.log('Non-30min slots (:15/:45):', non30.length > 0 ? non30 : 'NONE — 30min grid only');
      
      // Click first available time
      const availSlot = timeSlots.find(async s => {
        const cls = await s.getAttribute('class');
        return cls && !cls.includes('unavail');
      });
      if (availSlot) {
        await availSlot.click();
        await page.waitForTimeout(1000);
        console.log('Clicked first available time slot');
      } else {
        await timeSlots[0].click();
        await page.waitForTimeout(1000);
      }
      
      await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q-04-after-time.png' });
    }
  } else {
    console.log('NO GIRL BUTTONS FOUND — checking for ZITRA with more girls');
    // Try ZITRA (3 divky)
    const zitraBtn = await page.$('button:has-text("ZITRA"), .qb-day:has-text("ZITRA")');
    if (zitraBtn) {
      await zitraBtn.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q-02b-zitra.png' });
      
      const girlBtns2 = await page.$$('.qb-girl');
      console.log('After ZITRA click, girl buttons:', girlBtns2.length);
      if (girlBtns2.length > 0) {
        const girlTexts2 = await Promise.all(girlBtns2.map(b => b.textContent()));
        console.log('Girls on ZITRA:', girlTexts2.map(t => t?.trim().substring(0, 40)));
        
        await girlBtns2[0].click();
        await page.waitForTimeout(2000);
        
        const timeSlots2 = await page.$$('.qb-time');
        console.log('Time slots after ZITRA girl select:', timeSlots2.length);
        if (timeSlots2.length > 0) {
          const timeTexts2 = await Promise.all(timeSlots2.map(t => t.textContent()));
          const times2 = timeTexts2.map(t => t?.trim()).filter(Boolean);
          console.log('Times on ZITRA:', times2.sort());
          const non30_2 = times2.filter(t => t?.endsWith(':15') || t?.endsWith(':45'));
          console.log('Non-30min on ZITRA:', non30_2.length > 0 ? non30_2 : 'NONE');
        }
        await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q-03b-zitra-girl.png' });
      }
    }
  }
  
  // === Dashboard: check "Dnes pracuji" section and Timeline ===
  console.log('\n--- DASHBOARD DETAIL CHECK ---');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  // Check Timeline
  const timeline = await page.$('[class*="timeline"], [class*="Timeline"], [class*="wa-timeline"]');
  console.log('Timeline element:', !!timeline);
  
  // Check waffle cells
  const waCells = await page.$$('.wa-cell');
  console.log('Timeline cells (.wa-cell):', waCells.length);
  
  // Check + buttons in timeline  
  const addBtns = await page.$$('.wa-cell-add, button:has-text("+")');
  console.log('Add buttons in timeline:', addBtns.length);
  
  // Timeline click on + button
  if (addBtns.length > 0) {
    await addBtns[0].click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-d-01-timeline-click.png' });
    console.log('After timeline + click, URL:', page.url());
  }
  
  // Go back and scroll to bottom nav
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  
  // Bottom nav details
  const bottomNavLinks = await page.$$eval('nav a, [class*="bottom"] a', els => 
    els.map(el => ({ href: el.getAttribute('href'), text: el.textContent?.trim().substring(0, 30) }))
  );
  console.log('Bottom nav links:', JSON.stringify(bottomNavLinks.slice(0, 10)));
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-d-02-mobile-bottom.png', fullPage: true });
  
  console.log('\n--- DONE ---');
  await browser.close();
})().catch(err => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
