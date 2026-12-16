import { chromium } from 'playwright';

const BASE_URL = 'https://www.lovelygirls.cz';

async function testStickyBar(browser) {
  console.log('\n=== TEST 1: Sticky Contact Bar na mobilu ===');

  // Mobile viewport (iPhone 12)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  // Najdi profil dívky - zkus přímo URL
  console.log('Navigace na hlavní stránku...');
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Screenshot hlavní stránky
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-01-homepage-mobile.png', fullPage: false });
  console.log('Screenshot: homepage mobile OK');

  // Hledej link na profil dívky
  const girlLinks = await page.$$eval('a[href*="/girls/"]', links =>
    links.map(l => l.href).filter(h => h.includes('/girls/')).slice(0, 3)
  );
  console.log('Nalezené profily:', girlLinks);

  if (girlLinks.length === 0) {
    console.log('WARN: Nenalezeny žádné profily dívek, zkouším /girls');
    await page.goto(`${BASE_URL}/girls`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-02-girls-list.png', fullPage: false });

    const girlLinks2 = await page.$$eval('a[href*="/girls/"]', links =>
      links.map(l => l.href).filter(h => h.match(/\/girls\/[^?]+$/)).slice(0, 3)
    );
    console.log('Profily z /girls:', girlLinks2);

    if (girlLinks2.length > 0) {
      await page.goto(girlLinks2[0], { waitUntil: 'networkidle' });
    }
  } else {
    await page.goto(girlLinks[0], { waitUntil: 'networkidle' });
  }

  await page.waitForTimeout(2000);
  const currentUrl = page.url();
  console.log('Profil URL:', currentUrl);

  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-03-profile-top.png', fullPage: false });

  // Scroll dolů aby se sticky bar ukázal
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-04-profile-scrolled.png', fullPage: false });

  // Zkontroluj zda sticky bar existuje v DOM
  const stickySelectors = [
    '[class*="sticky"]',
    '[class*="contact-bar"]',
    '[class*="fixed"]',
    'div[style*="position: fixed"]',
    'div[style*="position:fixed"]',
  ];

  let stickyFound = false;
  let stickyInfo = [];

  for (const sel of stickySelectors) {
    const elements = await page.$$(sel);
    if (elements.length > 0) {
      for (const el of elements) {
        const box = await el.boundingBox();
        const visible = await el.isVisible();
        const text = await el.innerText().catch(() => '');
        stickyInfo.push({ selector: sel, visible, box, text: text.slice(0, 100) });
        if (visible) stickyFound = true;
      }
    }
  }

  // Scroll na konec stránky
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-05-profile-bottom.png', fullPage: false });

  // Zkus najít jakýkoliv kontaktní element dole
  const bottomElements = await page.evaluate(() => {
    const allFixed = Array.from(document.querySelectorAll('*')).filter(el => {
      const style = window.getComputedStyle(el);
      return style.position === 'fixed' || style.position === 'sticky';
    });
    return allFixed.map(el => ({
      tag: el.tagName,
      className: el.className?.toString().slice(0, 100),
      text: el.innerText?.slice(0, 80),
      rect: el.getBoundingClientRect(),
    })).slice(0, 20);
  });

  console.log('\n--- Výsledky sticky bar testu ---');
  console.log('Sticky/Fixed elementy:', JSON.stringify(bottomElements, null, 2));
  console.log('Sticky selectors nalezeny:', stickyInfo);
  console.log('Sticky bar viditelný:', stickyFound);

  if (!stickyFound) {
    console.log('BUG POTVRZEN: Sticky contact bar se nezobrazuje na mobilu!');
  } else {
    console.log('OK: Sticky bar nalezen a viditelný');
  }

  await context.close();
  return { stickyFound, bottomElements, currentUrl };
}

async function main() {
  // Vytvoř složku pro výsledky
  const { mkdirSync } = await import('fs');
  mkdirSync('/Users/zen/Projects/ESCX23/.claude-context/tasks', { recursive: true });

  const browser = await chromium.launch({
    headless: false,
    slowMo: 500,
  });

  try {
    const stickyResult = await testStickyBar(browser);

    // Ulož výsledky
    const { writeFileSync } = await import('fs');
    const report = {
      timestamp: new Date().toISOString(),
      test1_sticky_bar: {
        url: stickyResult.currentUrl,
        stickyFound: stickyResult.stickyFound,
        fixedElements: stickyResult.bottomElements,
        result: stickyResult.stickyFound ? 'PASS' : 'FAIL - sticky bar chybí na mobilu',
      },
      test2_fuzzy_matching: {
        note: 'Fuzzy matching v Telegram botu (@studioflow3_bot) nelze automatizovat přes Playwright — Telegram vyžaduje přihlášení. Testuje se manuálně.',
        result: 'MANUAL - vyžaduje ruční test v Telegram klientovi',
      },
    };

    writeFileSync(
      '/Users/zen/Projects/ESCX23/.claude-context/tasks/TASK-017-chrome-test.json',
      JSON.stringify(report, null, 2)
    );

    console.log('\n=== SOUHRN ===');
    console.log('Test 1 (sticky bar):', report.test1_sticky_bar.result);
    console.log('Test 2 (fuzzy matching):', report.test2_fuzzy_matching.result);
    console.log('\nReport uložen do .claude-context/tasks/TASK-017-chrome-test.json');

  } finally {
    await browser.close();
  }
}

main().catch(console.error);
