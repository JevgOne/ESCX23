const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 300 });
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
  console.log('Login URL:', page.url());

  // === Quick booking — click DNES (4 dívky) ===
  console.log('\n--- QUICK BOOKING: select DNES ---');
  await page.goto('http://localhost:3333/booking/quick');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q1-day-select.png' });
  
  // Click "DNES" button (has 4 divek)
  const dnesBtn = await page.$('button:has-text("DNES")');
  if (dnesBtn) {
    await dnesBtn.click();
    await page.waitForTimeout(1000);
  }
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q2-after-day-click.png' });
  
  // Check step 2 — girl list
  const step2Text = await page.innerText('body').catch(() => '');
  
  // Times visible after selecting day
  const times = step2Text.match(/\b\d{1,2}:\d{2}\b/g);
  const uniqueTimes = times ? [...new Set(times)].sort() : [];
  console.log('Times after day select:', uniqueTimes.slice(0, 20));
  const non30 = uniqueTimes.filter(t => t.endsWith(':15') || t.endsWith(':45'));
  console.log('Non-30min times:', non30.length > 0 ? non30 : 'NONE (only 30min grid)');
  
  // Girls visible
  const girlNames = ['Emily','Katy','Alina','Sandra','Michaela','Nicole','Veronika','Anna','Jana','Rebeca','Sara','Anetta','Luna','Eliska','Natalie','Nika','Dana','Elizabeth','Lyra'];
  const foundGirls = girlNames.filter(n => step2Text.includes(n));
  console.log('Girls visible after day select:', foundGirls);
  
  const headings = await page.$$eval('h1, h2, h3, [class*="step"]', els => els.map(el => el.textContent?.trim()).filter(Boolean));
  console.log('Headings/steps:', headings.slice(0, 10));
  
  // Scroll to see more
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q3-after-day-scroll.png' });
  
  // Click on a girl card if visible
  const girlCard = await page.$('[class*="girl"], [class*="Girl"], button:has-text("Rebeca"), button:has-text("Sara")');
  if (girlCard) {
    const girlText = await girlCard.textContent();
    console.log('Clicking girl card:', girlText?.trim().substring(0, 50));
    await girlCard.click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q4-after-girl-click.png' });
    
    const step3Text = await page.innerText('body').catch(() => '');
    const timesStep3 = step3Text.match(/\b\d{1,2}:\d{2}\b/g);
    const uniqueTimesStep3 = timesStep3 ? [...new Set(timesStep3)].sort() : [];
    console.log('Times after girl select:', uniqueTimesStep3.slice(0, 25));
    const non30Step3 = uniqueTimesStep3.filter(t => t.endsWith(':15') || t.endsWith(':45'));
    console.log('Non-30min times in step 3:', non30Step3.length > 0 ? non30Step3 : 'NONE');
  } else {
    console.log('No girl card found to click');
    // Check what buttons exist
    const btns = await page.$$eval('button', els => els.map(el => el.textContent?.trim().substring(0, 60)).filter(Boolean));
    console.log('Available buttons:', JSON.stringify(btns.slice(0, 15)));
  }
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-q5-final.png', fullPage: true });
  
  // === Dashboard: check clickable cells in Týdenní přehled ===
  console.log('\n--- DASHBOARD: check grid cell clicks ---');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  // Find the green cells in týdenní přehled
  const greenCells = await page.$$('[class*="bg-green"], [style*="background"]');
  console.log('Green/colored cells:', greenCells.length);
  
  // Look for cells with text like "6h", "5h"
  const hourCells = await page.$$eval('*', els => 
    els.filter(el => el.children.length === 0 && /^\d+h$/.test(el.textContent?.trim() || ''))
       .slice(0, 5)
       .map(el => ({ tag: el.tagName, class: el.className.substring(0, 100), text: el.textContent?.trim() }))
  );
  console.log('Hour cells (like "6h"):', JSON.stringify(hourCells));
  
  // Try clicking the first hour cell
  if (hourCells.length > 0) {
    const firstHCell = await page.$(`${hourCells[0].tag.toLowerCase()}:has-text("${hourCells[0].text}")`);
    if (firstHCell) {
      await firstHCell.click();
      await page.waitForTimeout(1500);
      console.log('After clicking hour cell, URL:', page.url());
      await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-d1-after-cell-click.png' });
    }
  }
  
  // Check colors more carefully
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  const colorInfo = await page.$$eval('[class*="bg-"]', els => 
    [...new Set(els.map(el => [...el.classList].find(c => c.startsWith('bg-'))))]
      .filter(Boolean)
      .slice(0, 20)
  );
  console.log('bg- classes used:', colorInfo);
  
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sf-d2-dashboard-colors.png', fullPage: true });
  
  console.log('\n--- DONE ---');
  await browser.close();
})().catch(err => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
