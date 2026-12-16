import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';

const BASE_URL = 'https://www.lovelygirls.cz';

async function acceptAgeGate(page) {
  const ageGate = await page.$('.age-gate-overlay');
  if (ageGate) {
    console.log('Age gate nalezen, přijímám...');
    // Hledej tlačítko pro přijetí
    const btn = await page.$('.age-gate-overlay button, .age-gate-overlay [class*="accept"], .age-gate-overlay [class*="enter"], .age-gate-overlay a');
    if (btn) {
      const text = await btn.innerText().catch(() => '');
      console.log('Age gate button text:', text);
      await btn.click();
      await page.waitForTimeout(1000);
    } else {
      // Zkus klik na celý overlay
      const buttons = await page.$$('button');
      for (const b of buttons) {
        const t = await b.innerText().catch(() => '');
        console.log('Button:', t);
      }
    }
  }
}

async function testStickyBarOnProfile(browser) {
  console.log('\n=== TEST 1: Sticky Contact Bar na profilu dívky (mobile) ===');

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  // Přejdi na homepage
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  // Přijmi age gate
  await acceptAgeGate(page);
  await page.waitForTimeout(1000);

  // Screenshot po age gate
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v2-01-after-agegate.png' });

  // Přejdi na /girls
  await page.goto(`${BASE_URL}/girls`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await acceptAgeGate(page);
  await page.waitForTimeout(1000);

  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v2-02-girls-list.png' });

  // Najdi profily
  const girlLinks = await page.$$eval('a', links =>
    links.map(l => l.href)
      .filter(h => h.match(/lovelygirls\.cz\/(cs\/|en\/)?girls\/[^?#]+$/))
      .slice(0, 5)
  );
  console.log('Profily:', girlLinks);

  let profileUrl = girlLinks[0];

  if (!profileUrl) {
    // Zkus přímý URL
    profileUrl = `${BASE_URL}/girls/victoria`;
    console.log('Žádné profily nenalezeny, zkouším:', profileUrl);
  }

  await page.goto(profileUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await acceptAgeGate(page);
  await page.waitForTimeout(1000);

  const finalUrl = page.url();
  console.log('Profil URL:', finalUrl);

  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v2-03-profile-top.png' });

  // Scroll dolů
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v2-04-profile-scroll300.png' });

  await page.evaluate(() => window.scrollTo(0, 800));
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v2-05-profile-scroll800.png' });

  // Analyzuj fixed/sticky elementy
  const fixedElements = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('*')).filter(el => {
      const style = window.getComputedStyle(el);
      return style.position === 'fixed' || style.position === 'sticky';
    }).map(el => ({
      tag: el.tagName,
      className: el.className?.toString().slice(0, 150),
      text: el.innerText?.slice(0, 100).replace(/\n/g, ' '),
      visible: el.offsetParent !== null || el.getBoundingClientRect().height > 0,
      rect: {
        x: Math.round(el.getBoundingClientRect().x),
        y: Math.round(el.getBoundingClientRect().y),
        width: Math.round(el.getBoundingClientRect().width),
        height: Math.round(el.getBoundingClientRect().height),
      },
      position: window.getComputedStyle(el).position,
      display: window.getComputedStyle(el).display,
    }));
  });

  console.log('\nFixed/Sticky elementy na profilu:');
  fixedElements.forEach(el => {
    console.log(`  [${el.position}] ${el.tag}.${el.className?.split(' ')[0]} — "${el.text?.slice(0, 60)}" — visible:${el.visible} rect:${JSON.stringify(el.rect)}`);
  });

  // Hledej contact bar specificky
  const contactBar = fixedElements.find(el =>
    el.className?.toLowerCase().includes('contact') ||
    el.className?.toLowerCase().includes('sticky') ||
    el.className?.toLowerCase().includes('bottom') ||
    el.text?.toLowerCase().includes('call') ||
    el.text?.toLowerCase().includes('telegram') ||
    el.text?.toLowerCase().includes('whatsapp')
  );

  console.log('\nContact bar:', contactBar ? JSON.stringify(contactBar) : 'NENALEZEN');

  await context.close();
  return { fixedElements, contactBar, profileUrl: finalUrl };
}

async function main() {
  mkdirSync('/Users/zen/Projects/ESCX23/.claude-context/tasks', { recursive: true });

  const browser = await chromium.launch({
    headless: false,
    slowMo: 300,
  });

  try {
    const result = await testStickyBarOnProfile(browser);

    const report = {
      timestamp: new Date().toISOString(),
      profileUrl: result.profileUrl,
      fixedElementsCount: result.fixedElements.length,
      fixedElements: result.fixedElements,
      contactBarFound: !!result.contactBar,
      contactBar: result.contactBar,
      result: result.contactBar
        ? `PASS — contact bar nalezen: ${result.contactBar.className}`
        : 'FAIL — sticky/fixed contact bar na profilu dívky CHYBÍ (mobile viewport 390x844)',
    };

    writeFileSync(
      '/Users/zen/Projects/ESCX23/.claude-context/tasks/TASK-017-sticky-test.json',
      JSON.stringify(report, null, 2)
    );

    console.log('\n=== VÝSLEDEK ===');
    console.log(report.result);

  } finally {
    await browser.close();
  }
}

main().catch(console.error);
