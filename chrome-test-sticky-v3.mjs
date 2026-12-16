import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';

const BASE_URL = 'https://www.lovelygirls.cz';

async function acceptAgeGate(page) {
  // Čekej na age gate a klikni na "I agree" tlačítko
  try {
    const agreeBtn = await page.waitForSelector('button:has-text("I agree"), button:has-text("agree"), .age-gate-overlay button[class*="btn"], .age-gate-overlay button[class*="agree"]', { timeout: 3000 });
    if (agreeBtn) {
      const text = await agreeBtn.innerText().catch(() => '');
      console.log('Klikám na age gate button:', text);
      await agreeBtn.click();
      await page.waitForTimeout(1500);
      return true;
    }
  } catch (e) {
    // Zkus najít jakékoliv tlačítko v age gate overlay kromě Privacy/Terms
    const overlay = await page.$('.age-gate-overlay');
    if (overlay) {
      const buttons = await overlay.$$('button');
      for (const btn of buttons) {
        const text = await btn.innerText().catch(() => '');
        if (!text.toLowerCase().includes('privacy') && !text.toLowerCase().includes('terms') && !text.toLowerCase().includes('leave')) {
          console.log('Klikám na age gate button (fallback):', text);
          await btn.click();
          await page.waitForTimeout(1500);
          return true;
        }
      }
    }
  }
  return false;
}

async function testStickyBarOnProfile(browser) {
  console.log('\n=== TEST 1: Sticky Contact Bar na profilu dívky (mobile 390x844) ===');

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  // Přejdi přímo na profil
  await page.goto(`${BASE_URL}/profile/victoria`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Přijmi age gate
  const accepted = await acceptAgeGate(page);
  console.log('Age gate přijat:', accepted);
  await page.waitForTimeout(2000);

  // Screenshot po age gate
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v3-01-after-agegate.png' });

  const currentUrl = page.url();
  console.log('URL po přijetí:', currentUrl);

  // Scroll dolů
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v3-02-scrolled-400.png' });

  await page.evaluate(() => window.scrollTo(0, 800));
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v3-03-scrolled-800.png' });

  // Full page screenshot
  await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/sticky-v3-04-fullpage.png', fullPage: true });

  // Analyzuj fixed/sticky elementy
  const fixedElements = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('*')).filter(el => {
      const style = window.getComputedStyle(el);
      return style.position === 'fixed' || style.position === 'sticky';
    }).map(el => ({
      tag: el.tagName,
      className: el.className?.toString().slice(0, 150),
      text: el.innerText?.slice(0, 100).replace(/\n/g, ' ').trim(),
      position: window.getComputedStyle(el).position,
      display: window.getComputedStyle(el).display,
      visibility: window.getComputedStyle(el).visibility,
      opacity: window.getComputedStyle(el).opacity,
      zIndex: window.getComputedStyle(el).zIndex,
      rect: {
        x: Math.round(el.getBoundingClientRect().x),
        y: Math.round(el.getBoundingClientRect().y),
        width: Math.round(el.getBoundingClientRect().width),
        height: Math.round(el.getBoundingClientRect().height),
      },
    }));
  });

  console.log('\nVšechny fixed/sticky elementy:');
  fixedElements.forEach(el => {
    const visible = el.visibility !== 'hidden' && el.display !== 'none' && el.opacity !== '0';
    console.log(`  [${el.position}] ${el.tag}.${el.className?.split(' ').slice(0, 2).join('.')} | "${el.text?.slice(0, 50)}" | visible:${visible} | rect:${el.rect.x},${el.rect.y} ${el.rect.width}x${el.rect.height}`);
  });

  // Hledej contact/bottom bar
  const contactBar = fixedElements.find(el =>
    el.className?.toLowerCase().includes('contact') ||
    el.className?.toLowerCase().includes('bottom-bar') ||
    el.className?.toLowerCase().includes('sticky-bar') ||
    (el.text?.toLowerCase().includes('call') && el.text?.toLowerCase().includes('telegram'))
  );

  console.log('\nContact/sticky bar:', contactBar ? 'NALEZEN' : 'NENALEZEN');
  if (contactBar) {
    console.log('  Detail:', JSON.stringify(contactBar));
  }

  // Zkontroluj zda age gate je pryč
  const ageGatePresent = await page.$('.age-gate-overlay');
  const ageGateVisible = ageGatePresent ? await ageGatePresent.isVisible() : false;
  console.log('Age gate stále přítomen:', ageGateVisible);

  await context.close();
  return { fixedElements, contactBar, profileUrl: currentUrl, ageGateVisible };
}

async function main() {
  mkdirSync('/Users/zen/Projects/ESCX23/.claude-context/tasks', { recursive: true });

  const browser = await chromium.launch({
    headless: false,
    slowMo: 200,
  });

  try {
    const result = await testStickyBarOnProfile(browser);

    const isContactBarVisible = result.contactBar &&
      result.contactBar.visibility !== 'hidden' &&
      result.contactBar.display !== 'none' &&
      result.contactBar.opacity !== '0' &&
      !result.ageGateVisible;

    const report = {
      timestamp: new Date().toISOString(),
      profileUrl: result.profileUrl,
      ageGateStillVisible: result.ageGateVisible,
      contactBarFound: !!result.contactBar,
      contactBarVisible: isContactBarVisible,
      contactBarDetail: result.contactBar,
      allFixedElements: result.fixedElements,
      result: isContactBarVisible
        ? `PASS — sticky contact bar viditelný na profilu dívky (mobile)`
        : result.contactBar
          ? `FAIL — contact bar v DOM ale SKRYTÝ nebo blokovaný age gatem`
          : `FAIL — sticky contact bar na profilu dívky CHYBÍ (mobile viewport 390x844)`,
    };

    writeFileSync(
      '/Users/zen/Projects/ESCX23/.claude-context/tasks/TASK-017-sticky-report.json',
      JSON.stringify(report, null, 2)
    );

    console.log('\n=== FINÁLNÍ VÝSLEDEK ===');
    console.log(report.result);
    console.log('Screenshots v .claude-context/tasks/sticky-v3-*.png');

  } finally {
    await browser.close();
  }
}

main().catch(console.error);
