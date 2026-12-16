import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';

const BASE_URL = 'https://www.lovelygirls.cz';

async function acceptAgeGate(page) {
  try {
    const btn = await page.waitForSelector('button:has-text("I agree")', { timeout: 4000 });
    if (btn) {
      await btn.click();
      await page.waitForTimeout(1500);
      return true;
    }
  } catch {}
  return false;
}

async function testProfile(browser, url, label) {
  console.log(`\n=== ${label} ===`);
  console.log('URL:', url);

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await acceptAgeGate(page);
  await page.waitForTimeout(1500);

  const finalUrl = page.url();
  console.log('Final URL:', finalUrl);

  await page.screenshot({ path: `/Users/zen/Projects/ESCX23/.claude-context/tasks/katy-01-${label}-top.png` });
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/Users/zen/Projects/ESCX23/.claude-context/tasks/katy-02-${label}-scroll.png` });

  const fixedElements = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('*')).filter(el => {
      const s = window.getComputedStyle(el);
      return s.position === 'fixed' || s.position === 'sticky';
    }).map(el => {
      const s = window.getComputedStyle(el);
      return {
        tag: el.tagName,
        className: el.className?.toString().slice(0, 120),
        text: el.innerText?.slice(0, 80).replace(/\n/g, ' ').trim(),
        position: s.position,
        display: s.display,
        visibility: s.visibility,
        opacity: s.opacity,
        rect: {
          x: Math.round(el.getBoundingClientRect().x),
          y: Math.round(el.getBoundingClientRect().y),
          w: Math.round(el.getBoundingClientRect().width),
          h: Math.round(el.getBoundingClientRect().height),
        },
      };
    });
  });

  console.log('Fixed/sticky elementy:');
  fixedElements.forEach(el => {
    const hidden = el.display === 'none' || el.visibility === 'hidden' || el.opacity === '0';
    console.log(`  [${el.position}${hidden ? ' HIDDEN' : ''}] .${el.className?.split(' ')[0]} | "${el.text?.slice(0,50)}" | ${el.rect.x},${el.rect.y} ${el.rect.w}x${el.rect.h}`);
  });

  const stickyBar = fixedElements.find(el =>
    el.className?.includes('sticky') ||
    el.className?.includes('contact-bar') ||
    (el.className?.includes('bottom') && el.text?.match(/call|whatsapp|telegram/i))
  );

  const mobileBottomBar = fixedElements.find(el => el.className?.includes('mobile-bottom-bar'));

  console.log('Sticky/contact bar:', stickyBar ? `NALEZEN (.${stickyBar.className?.split(' ')[0]})` : 'NENALEZEN');
  console.log('Mobile-bottom-bar:', mobileBottomBar ? `NALEZEN, display:${mobileBottomBar.display}, visibility:${mobileBottomBar.visibility}` : 'NENALEZEN');

  await context.close();
  return { fixedElements, stickyBar, mobileBottomBar, finalUrl };
}

async function main() {
  mkdirSync('/Users/zen/Projects/ESCX23/.claude-context/tasks', { recursive: true });

  const browser = await chromium.launch({ headless: false, slowMo: 200 });

  try {
    // Test na /en/girls/katy (URL z nového zadání)
    const r1 = await testProfile(browser, `${BASE_URL}/en/girls/katy`, 'mobile-katy-en');

    // Test desktop viewportu pro srovnání
    console.log('\n=== Desktop srovnání ===');
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page2 = await ctx2.newPage();
    await page2.goto(`${BASE_URL}/en/girls/katy`, { waitUntil: 'networkidle' });
    await page2.waitForTimeout(1500);
    try {
      const btn = await page2.waitForSelector('button:has-text("I agree")', { timeout: 3000 });
      await btn.click();
      await page2.waitForTimeout(1000);
    } catch {}

    await page2.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/katy-03-desktop.png' });

    const desktopFixed = await page2.evaluate(() => {
      return Array.from(document.querySelectorAll('*')).filter(el => {
        const s = window.getComputedStyle(el);
        return s.position === 'fixed' || s.position === 'sticky';
      }).map(el => {
        const s = window.getComputedStyle(el);
        return {
          className: el.className?.toString().slice(0, 120),
          text: el.innerText?.slice(0, 60).replace(/\n/g, ' ').trim(),
          display: s.display,
          visibility: s.visibility,
        };
      });
    });

    console.log('Desktop fixed/sticky:');
    desktopFixed.forEach(el => {
      console.log(`  .${el.className?.split(' ')[0]} | "${el.text?.slice(0,50)}" | display:${el.display}`);
    });

    await ctx2.close();

    // Souhrn
    const report = {
      timestamp: new Date().toISOString(),
      mobile: {
        url: r1.finalUrl,
        viewport: '390x844 (iPhone 12)',
        mobileBottomBar: r1.mobileBottomBar ? {
          found: true,
          display: r1.mobileBottomBar.display,
          visibility: r1.mobileBottomBar.visibility,
          opacity: r1.mobileBottomBar.opacity,
          text: r1.mobileBottomBar.text,
        } : { found: false },
        stickyContactBar: r1.stickyBar ? { found: true, className: r1.stickyBar.className } : { found: false },
      },
      desktop: {
        fixedElements: desktopFixed.map(e => e.className?.split(' ')[0]),
      },
    };

    writeFileSync(
      '/Users/zen/Projects/ESCX23/.claude-context/tasks/TASK-017-katy-report.json',
      JSON.stringify(report, null, 2)
    );

    console.log('\n=== VÝSLEDEK ===');
    console.log('Mobile bottom-bar:', report.mobile.mobileBottomBar.found
      ? `PŘÍTOMEN (display:${report.mobile.mobileBottomBar.display})`
      : 'NEPŘÍTOMEN');
    console.log('Report:', '/Users/zen/Projects/ESCX23/.claude-context/tasks/TASK-017-katy-report.json');

  } finally {
    await browser.close();
  }
}

main().catch(console.error);
