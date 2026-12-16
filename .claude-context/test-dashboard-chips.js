const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 400 });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // Login
  await page.goto('http://localhost:3333/booking');
  await page.waitForLoadState('networkidle');
  await page.fill('input[name="email"]', 'info@lovelygirls.cz');
  await page.fill('input[name="password"]', 'Admin2026!');
  await page.click('button[type="submit"]');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  console.log('Login URL:', page.url());

  // Dashboard
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);

  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-01-dashboard-top.png' });
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-02-dashboard-scroll.png', fullPage: false });
  await page.evaluate(() => window.scrollTo(0, 0));

  // --- 1. Per-girl s barevnými chipy ---
  const bodyText = await page.innerText('body').catch(() => '');
  console.log('\n--- 1. Per-girl přehled ---');

  // Check for colored chips / slots
  const greenChips = await page.$$('[class*="green"], [class*="free"], [class*="volno"]');
  const redChips = await page.$$('[class*="red"], [class*="booked"], [class*="obsaz"]');
  const orangeChips = await page.$$('[class*="orange"], [class*="yellow"], [class*="pending"]');
  console.log('Green chips:', greenChips.length);
  console.log('Red chips:', redChips.length);
  console.log('Orange chips:', orangeChips.length);

  // Check chip/slot classes
  const allClasses = await page.$$eval('*', els =>
    [...new Set(els.flatMap(el => [...el.classList]))]
      .filter(c => c.match(/chip|slot|free|booked|pending|volno|obsaz|green|red|orange|yellow/i))
  );
  console.log('Relevant classes:', allClasses.slice(0, 30));

  // Check time buttons with colors
  const timeButtons = await page.$$eval('button, a', els =>
    els.filter(el => /^\d{1,2}:\d{2}$/.test(el.textContent?.trim() || ''))
       .slice(0, 5)
       .map(el => ({ text: el.textContent?.trim(), class: el.className.substring(0, 100) }))
  );
  console.log('Time buttons sample:', JSON.stringify(timeButtons));

  // --- 2. Click zelený chip ---
  console.log('\n--- 2. Click zelený chip (volno) ---');
  // Try green time slot
  const greenSlot = await page.$('[class*="green"] button, [class*="free"] button, button[class*="green"], a[class*="green"]');
  if (greenSlot) {
    const txt = await greenSlot.textContent();
    console.log('Clicking green slot:', txt?.trim());
    await greenSlot.click();
    await page.waitForTimeout(1500);
    console.log('URL after green click:', page.url());
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-03-green-click.png' });
    // Check for modal or new page
    const modal = await page.$('[class*="modal"], [role="dialog"], [class*="Modal"]');
    console.log('Modal opened:', !!modal);
    // Go back
    if (page.url().includes('new') || page.url().includes('create')) {
      await page.goBack();
      await page.waitForTimeout(1000);
    } else if (modal) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
  } else {
    // Try clicking a time chip directly
    const timeChip = await page.$('button:has-text("10:00"), a:has-text("10:00")');
    if (timeChip) {
      const cls = await timeChip.getAttribute('class');
      console.log('Clicking 10:00 chip, class:', cls?.substring(0, 100));
      await timeChip.click();
      await page.waitForTimeout(1500);
      console.log('URL after 10:00 click:', page.url());
      await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-03-timechip-click.png' });
      const modal = await page.$('[class*="modal"], [role="dialog"]');
      console.log('Modal opened:', !!modal);
      if (modal) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      } else if (page.url() !== 'http://localhost:3333/booking/dashboard') {
        await page.goBack();
        await page.waitForTimeout(1000);
      }
    } else {
      console.log('No green/time chip found');
    }
  }

  // --- 3. Click červený/oranžový chip ---
  console.log('\n--- 3. Click červený/oranžový chip (obsazeno/pending) ---');
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);

  const redSlot = await page.$('[class*="red"] button, button[class*="red"], [class*="booked"], [class*="obsaz"]');
  if (redSlot) {
    const txt = await redSlot.textContent();
    console.log('Clicking red slot:', txt?.trim());
    await redSlot.click();
    await page.waitForTimeout(1500);
    console.log('URL after red click:', page.url());
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-04-red-click.png' });
    const modal = await page.$('[class*="modal"], [role="dialog"]');
    console.log('Modal opened:', !!modal);
    if (modal) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    } else if (page.url() !== 'http://localhost:3333/booking/dashboard') {
      await page.goBack();
      await page.waitForTimeout(1000);
    }
  } else {
    console.log('No red chip found — checking for any non-green time slots');
    // Find time chips that are NOT green
    const allTimeChips = await page.$$eval('button, a', els =>
      els.filter(el => /^\d{1,2}:\d{2}$/.test(el.textContent?.trim() || ''))
         .map(el => ({ text: el.textContent?.trim(), class: el.className.substring(0, 100) }))
    );
    console.log('All time chips:', JSON.stringify(allTimeChips.slice(0, 15)));
  }

  // --- 4. Click na jiný den v tabech ---
  console.log('\n--- 4. Day tabs ---');
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);

  // Look for day tabs
  const dayTabs = await page.$$('[class*="tab"], [role="tab"], nav button, [class*="day-tab"], [class*="DayTab"]');
  console.log('Day tabs found:', dayTabs.length);

  if (dayTabs.length > 0) {
    const tabTexts = await Promise.all(dayTabs.slice(0, 7).map(t => t.textContent()));
    console.log('Tab texts:', tabTexts.map(t => t?.trim().substring(0, 20)));

    // Click second tab (tomorrow)
    if (dayTabs.length > 1) {
      await dayTabs[1].click();
      await page.waitForTimeout(1500);
      console.log('URL after tab click:', page.url());
      await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-05-day-tab.png' });
      const afterTabText = await page.innerText('body').catch(() => '');
      console.log('Page updated after tab click (different content):', afterTabText.length > 100);
    }
  } else {
    // Check for date buttons / day switcher
    const dateBtns = await page.$$eval('button', els =>
      els.filter(el => /\d{1,2}\.\d{1,2}/.test(el.textContent?.trim() || ''))
         .map(el => ({ text: el.textContent?.trim().substring(0, 20), class: el.className.substring(0, 60) }))
    );
    console.log('Date buttons:', JSON.stringify(dateBtns.slice(0, 10)));
    if (dateBtns.length > 1) {
      const secondDateBtn = await page.$(`button:has-text("${dateBtns[1].text?.split('.')[0]}.")`);
      if (secondDateBtn) {
        await secondDateBtn.click();
        await page.waitForTimeout(1500);
        await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-05-date-btn.png' });
        console.log('Clicked second date button');
      }
    }
  }

  // --- 5. Mobile 375px ---
  console.log('\n--- 5. Mobile 375px ---');
  await page.goto('http://localhost:3333/booking/dashboard');
  await page.waitForLoadState('networkidle');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(1000);

  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-06-mobile-top.png' });
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/dc-07-mobile-scroll.png' });

  const mobileScrollW = await page.evaluate(() => document.body.scrollWidth);
  const mobileVpW = await page.evaluate(() => window.innerWidth);
  console.log('Mobile overflow:', mobileScrollW > mobileVpW + 5 ? `OVERFLOW (${mobileScrollW}px > ${mobileVpW}px)` : 'OK');

  console.log('\n--- DONE ---');
  await browser.close();
})().catch(err => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
