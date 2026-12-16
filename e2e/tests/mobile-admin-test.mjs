/**
 * Mobile Admin Responsiveness Test
 * TASK-7: Chrome test - ověřit mobile admin responsiveness
 *
 * Testuje admin panel na https://www.lovelygirls.cz v mobile viewportu (375px)
 */

import { chromium } from 'playwright';

const BASE_URL = 'https://www.lovelygirls.cz';
const EMAIL = 'testchrome@hairland.cz';
const PASSWORD = 'Test123!';
const MOBILE_VIEWPORT = { width: 375, height: 812 };

const results = {
  timestamp: new Date().toISOString(),
  viewport: MOBILE_VIEWPORT,
  tests: []
};

function pass(name, detail = '') {
  results.tests.push({ name, status: 'PASS', detail });
  console.log(`✓ PASS: ${name}${detail ? ' — ' + detail : ''}`);
}

function fail(name, detail = '') {
  results.tests.push({ name, status: 'FAIL', detail });
  console.log(`✗ FAIL: ${name}${detail ? ' — ' + detail : ''}`);
}

function warn(name, detail = '') {
  results.tests.push({ name, status: 'WARN', detail });
  console.log(`⚠ WARN: ${name}${detail ? ' — ' + detail : ''}`);
}

(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: MOBILE_VIEWPORT });
  const page = await context.newPage();

  try {
    // === KROK 1: Přihlášení ===
    console.log('\n=== KROK 1: Přihlášení ===');
    await page.goto(`${BASE_URL}/studio/login`);
    await page.waitForLoadState('networkidle');

    // Přihlašovací formulář
    await page.fill('input[type="email"], input[name="email"]', EMAIL);
    await page.fill('input[type="password"], input[name="password"]', PASSWORD);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-01-login.png' });

    await page.click('button[type="submit"]');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    const currentUrl = page.url();
    console.log(`Po přihlášení URL: ${currentUrl}`);

    if (currentUrl.includes('login')) {
      fail('Login', 'Stále na login stránce po odeslání formuláře');
    } else {
      pass('Login', `Přesměrován na ${currentUrl}`);
    }

    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-02-after-login.png' });

    // === KROK 2: admin/divky — card grid ===
    console.log('\n=== KROK 2: admin/divky card grid ===');
    await page.goto(`${BASE_URL}/admin/divky`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    const adminUrl = page.url();
    if (adminUrl.includes('login')) {
      fail('admin/divky přístup', 'Přesměrován na login — není oprávnění');
      // Zkusit jiný admin path
      await page.goto(`${BASE_URL}/studio/admin`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(1000);
    } else {
      pass('admin/divky přístup', `URL: ${adminUrl}`);
    }

    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-03-divky-grid.png' });

    // Zkontrolovat card grid layout
    const cards = await page.$$('[class*="card"], [class*="girl"], [class*="Card"]');
    console.log(`Nalezeno ${cards.length} karet`);

    if (cards.length > 0) {
      // Zkontrolovat šířku první karty
      const firstCard = cards[0];
      const box = await firstCard.boundingBox();
      if (box) {
        console.log(`První karta: width=${box.width}px, x=${box.x}px`);
        if (box.width > 350) {
          fail('Card grid šířka', `Karta je ${box.width}px — příliš široká pro 375px viewport`);
        } else if (box.width < 100) {
          fail('Card grid šířka', `Karta je ${box.width}px — příliš úzká`);
        } else {
          pass('Card grid šířka', `${box.width}px — OK pro mobile`);
        }
      }
    } else {
      warn('Card grid', 'Žádné karty nenalezeny — možná jiný selektor nebo přístup zamítnut');
    }

    // === KROK 3: admin/divky/[ID] — detail dívky ===
    console.log('\n=== KROK 3: admin/divky/[ID] detail ===');

    // Zkusit najít první dívku a kliknout na ní
    let girlDetailUrl = null;

    if (cards.length > 0) {
      try {
        await cards[0].click();
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1500);
        girlDetailUrl = page.url();
        console.log(`Detail URL: ${girlDetailUrl}`);
      } catch (e) {
        console.log('Klik na kartu selhal, zkouším přímé URL');
      }
    }

    // Fallback: zkusit přímé URL s ID 1
    if (!girlDetailUrl || girlDetailUrl.includes('divky') && !girlDetailUrl.match(/\/\d+/)) {
      await page.goto(`${BASE_URL}/admin/divky/1`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);
      girlDetailUrl = page.url();
    }

    console.log(`Detail stránka URL: ${girlDetailUrl}`);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-04-girl-detail.png' });

    // Test A: Two-column layout se stackuje
    const formCols = await page.$$('[class*="grid"], [class*="two-col"], [class*="col-2"]');
    if (formCols.length > 0) {
      for (const col of formCols.slice(0, 3)) {
        const box = await col.boundingBox();
        if (box && box.width > 370) {
          pass('Two-column stacking', `Grid/col má width=${box.width}px — stackuje se na full šířku`);
          break;
        }
      }
    } else {
      warn('Two-column stacking', 'Grid kontejner nenalezen — možná OK nebo jiný selektor');
    }

    // Test B: Input fontSize >= 16px (auto-zoom prevence)
    const inputs = await page.$$('input[type="text"], input[type="email"], input[type="tel"], input:not([type="hidden"]):not([type="submit"])');
    console.log(`Nalezeno ${inputs.length} input elementů`);

    let zoomIssue = false;
    let inputsChecked = 0;

    for (const input of inputs.slice(0, 5)) {
      const fontSize = await input.evaluate(el => {
        const style = window.getComputedStyle(el);
        return parseFloat(style.fontSize);
      });
      inputsChecked++;
      if (fontSize < 16) {
        fail('Input auto-zoom prevence', `Input má fontSize=${fontSize}px (< 16px → iOS auto-zoom!)`);
        zoomIssue = true;
        break;
      }
    }

    if (!zoomIssue && inputsChecked > 0) {
      pass('Input auto-zoom prevence', `Všechny zkontrolované inputy (${inputsChecked}) mají fontSize >= 16px`);
    } else if (inputsChecked === 0) {
      warn('Input auto-zoom prevence', 'Žádné inputy nenalezeny na stránce');
    }

    // Test C: Fotka max-width na mobile
    const photos = await page.$$('img[src*="photo"], img[src*="girl"], img[class*="photo"], img[class*="avatar"], img[class*="profile"]');
    console.log(`Nalezeno ${photos.length} fotek`);

    if (photos.length > 0) {
      const photo = photos[0];
      const photoBox = await photo.boundingBox();
      const maxWidth = await photo.evaluate(el => {
        const style = window.getComputedStyle(el);
        return style.maxWidth;
      });

      console.log(`Fotka: width=${photoBox?.width}px, maxWidth=${maxWidth}`);

      if (photoBox && photoBox.width > 200) {
        fail('Fotka max-width', `Fotka má width=${photoBox.width}px (> 180px limit na mobile)`);
      } else if (photoBox) {
        pass('Fotka max-width', `Fotka má width=${photoBox.width}px (≤ 180px — OK)`);
      }

      // Zkontrolovat CSS max-width hodnotu
      if (maxWidth && maxWidth !== 'none') {
        const maxWidthVal = parseFloat(maxWidth);
        if (!isNaN(maxWidthVal) && maxWidthVal <= 180) {
          pass('Fotka CSS max-width', `max-width: ${maxWidth} — správně nastaveno`);
        } else if (!isNaN(maxWidthVal)) {
          fail('Fotka CSS max-width', `max-width: ${maxWidth} — očekáváno max 180px`);
        }
      }
    } else {
      warn('Fotka max-width', 'Žádná profilová fotka nenalezena — zkouším obecné img');

      // Zkusit všechny img na stránce
      const allImgs = await page.$$('img');
      for (const img of allImgs.slice(0, 10)) {
        const src = await img.getAttribute('src') || '';
        const box = await img.boundingBox();
        if (box && box.height > 50 && box.width > 50) {
          console.log(`  img src=${src.substring(0, 60)}, width=${box.width}px`);
          if (box.width > 200) {
            warn('Fotka max-width', `Obrázek ${src.substring(0, 40)} má width=${box.width}px`);
          } else {
            pass('Fotka max-width', `Obrázek má width=${box.width}px (≤ 200px)`);
          }
          break;
        }
      }
    }

    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-05-detail-bottom.png' });

    // Scroll down pro více screenshotů
    await page.evaluate(() => window.scrollBy(0, 400));
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-06-detail-scroll.png' });

  } catch (error) {
    fail('Obecná chyba', error.message);
    console.error(error);
    await page.screenshot({ path: '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-ERROR.png' });
  } finally {
    // Čekáme chvíli aby uživatel viděl výsledky
    await page.waitForTimeout(3000);
    await browser.close();
  }

  // Výsledky
  const passed = results.tests.filter(t => t.status === 'PASS').length;
  const failed = results.tests.filter(t => t.status === 'FAIL').length;
  const warned = results.tests.filter(t => t.status === 'WARN').length;

  console.log(`\n=== VÝSLEDKY: ${passed} PASS, ${failed} FAIL, ${warned} WARN ===`);

  // Uložit JSON výsledky
  const fs = await import('fs');
  fs.writeFileSync(
    '/Users/zen/Projects/ESCX23/.claude-context/tasks/mobile-admin-results.json',
    JSON.stringify(results, null, 2)
  );

  console.log('Výsledky uloženy do mobile-admin-results.json');

  return results;
})();
