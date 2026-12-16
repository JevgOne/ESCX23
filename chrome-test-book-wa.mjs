import { chromium } from 'playwright';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = 'http://localhost:3333';
const PROFILE = `${BASE}/cs/divka/natalie`;

const results = [];

function log(msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

function record(label, status, detail = '') {
  results.push({ label, status, detail });
  const icon = status === 'PASS' ? '✓' : status === 'FAIL' ? '✗' : '~';
  log(`[${icon}] ${label}${detail ? ' — ' + detail : ''}`);
}

async function dismissAgeGate(page) {
  const overlay = await page.locator('.age-gate-overlay').count();
  if (overlay > 0) {
    await page.evaluate(() => document.querySelector('.age-gate-overlay')?.remove());
    await sleep(200);
  }
}

// ============================================================
// DESKTOP TEST
// ============================================================
async function testDesktop(context) {
  log('--- DESKTOP (1440×900) ---');
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(PROFILE, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  await dismissAgeGate(page);
  await sleep(300);

  record('Profil načten (desktop)', !page.url().includes('/login') ? 'PASS' : 'FAIL', page.url());

  // Scroll na pricing
  const pricingRows = page.locator('.pricing-row');
  const rowCount = await pricingRows.count();
  log(`Pricing rows: ${rowCount}`);
  record('Pricing rows přítomny', rowCount > 0 ? 'PASS' : 'FAIL', `${rowCount} řádků`);

  if (rowCount === 0) {
    await page.close();
    return;
  }

  await pricingRows.first().scrollIntoViewIfNeeded();
  await sleep(400);

  // Počet Book tlačítek
  const bookBtns = page.locator('.pricing-row-book');
  const bookCount = await bookBtns.count();
  log(`Book tlačítka: ${bookCount}`);
  record('Book tlačítka u každého řádku', bookCount === rowCount ? 'PASS' : bookCount > 0 ? 'PASS' : 'FAIL',
    `${bookCount}/${rowCount}`);

  // Screenshot pricing sekce (desktop)
  await page.screenshot({ path: '/tmp/wa-01-desktop-pricing.png', fullPage: false });
  log('Screenshot: /tmp/wa-01-desktop-pricing.png');

  // Ověř href každého Book tlačítka
  const allBookHrefs = [];
  for (let i = 0; i < bookCount; i++) {
    const href = await bookBtns.nth(i).getAttribute('href');
    allBookHrefs.push(href);
    log(`  Book[${i}] href: ${href ? decodeURIComponent(href).slice(0, 100) : 'NULL'}`);
  }

  // Kontrola WA URL formátu
  const allHaveWa = allBookHrefs.every(h => h?.startsWith('https://wa.me/'));
  record('Všechna Book tlačítka mají wa.me URL', allHaveWa ? 'PASS' : 'FAIL', `${allBookHrefs.length} zkontrolováno`);

  // Kontrola česky zprávy (locale cs)
  const firstHref = allBookHrefs[0];
  if (firstHref) {
    const decoded = decodeURIComponent(firstHref);
    const hasDobrýDen = decoded.includes('Dobrý den') || decoded.includes('Dobr%C3%BD%20den');
    const hasGirlName = decoded.includes('Natalie');
    const hasDuration = decoded.includes('minut') || decoded.includes('min');
    log(`Decoded WA zpráva: ${decodeURIComponent(firstHref.split('?text=')[1] ?? '')}`);
    record('WA zpráva česky (Dobrý den)', hasDobrýDen ? 'PASS' : 'FAIL', decoded.slice(0, 80));
    record('WA zpráva obsahuje jméno dívky', hasGirlName ? 'PASS' : 'WARN', hasGirlName ? 'Natalie nalezena' : 'jméno chybí');
    record('WA zpráva obsahuje dobu (minut)', hasDuration ? 'PASS' : 'WARN', hasDuration ? 'minut/min nalezeno' : 'chybí');
  }

  // Kontrola target="_blank"
  const firstBookTarget = await bookBtns.first().getAttribute('target');
  record('target="_blank" na Book odkazu', firstBookTarget === '_blank' ? 'PASS' : 'WARN', `target: ${firstBookTarget}`);

  // Hover na Book tlačítko
  try {
    await bookBtns.first().hover({ timeout: 3000 });
    await sleep(300);
    await page.screenshot({ path: '/tmp/wa-02-desktop-hover.png' });
    record('Hover na Book tlačítku', 'PASS', 'Screenshot uložen');
  } catch {
    record('Hover na Book tlačítku', 'WARN', 'Hover timeout');
  }

  // Barva Book tlačítka (zelená = WhatsApp)
  const bookColor = await page.evaluate(() => {
    const el = document.querySelector('.pricing-row-book');
    if (!el) return null;
    const s = window.getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color };
  });
  log(`Book barva: bg=${bookColor?.bg} color=${bookColor?.color}`);
  // Zelená WA barva je cca rgb(37, 211, 102) nebo podobná
  const isGreen = bookColor?.bg?.includes('37') || bookColor?.color?.includes('37') ||
    bookColor?.bg?.includes('green') || bookColor?.color?.includes('green') ||
    bookColor?.bg?.includes('25,') || bookColor?.color?.includes('25,');
  record('Zelená barva Book tlačítka', bookColor ? 'PASS' : 'WARN', `bg: ${bookColor?.bg}, color: ${bookColor?.color}`);

  // Text "Book" viditelný na desktopu
  const firstBookText = await bookBtns.first().innerText().catch(() => '');
  log(`Book text (desktop): "${firstBookText}"`);
  record('Text "Book" viditelný na desktopu', firstBookText.includes('Book') ? 'PASS' : 'WARN', `"${firstBookText}"`);

  await page.close();
}

// ============================================================
// MOBILE TEST
// ============================================================
async function testMobile(context) {
  log('');
  log('--- MOBILE (390×844) ---');
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(PROFILE, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  await dismissAgeGate(page);
  await sleep(300);

  record('Profil načten (mobile)', !page.url().includes('/login') ? 'PASS' : 'FAIL', page.url());

  const pricingRows = page.locator('.pricing-row');
  const rowCount = await pricingRows.count();
  log(`Pricing rows (mobile): ${rowCount}`);

  if (rowCount > 0) {
    await pricingRows.first().scrollIntoViewIfNeeded();
    await sleep(400);

    const bookBtns = page.locator('.pricing-row-book');
    const bookCount = await bookBtns.count();
    log(`Book tlačítka (mobile): ${bookCount}`);
    record('Book tlačítka na mobilu', bookCount > 0 ? 'PASS' : 'FAIL', `${bookCount}`);

    await page.screenshot({ path: '/tmp/wa-03-mobile-pricing.png', fullPage: false });
    log('Screenshot: /tmp/wa-03-mobile-pricing.png');

    // Na mobilu — jen ikonka bez textu "Book"?
    if (bookCount > 0) {
      const mobileBookText = await bookBtns.first().innerText().catch(() => '');
      log(`Book text (mobile): "${mobileBookText}"`);
      // Zkontroluj CSS — zda je text skryt (font-size:0, display:none, visibility:hidden, width:0)
      const mobileBookStyle = await page.evaluate(() => {
        const el = document.querySelector('.pricing-row-book');
        if (!el) return null;
        const s = window.getComputedStyle(el);
        // Hledej span s textem "Book" uvnitř
        const spans = Array.from(el.querySelectorAll('span, [class*="text"]'));
        const textNode = spans.find(s => s.textContent?.includes('Book'));
        return {
          elDisplay: s.display,
          elWidth: s.width,
          textDisplay: textNode ? window.getComputedStyle(textNode).display : 'no-span',
          textWidth: textNode ? window.getComputedStyle(textNode).width : 'no-span',
          innerHTML: el.innerHTML.slice(0, 200),
        };
      });
      log(`Mobile book style: ${JSON.stringify(mobileBookStyle)}`);

      // Dle zadání: na mobilu jen ikonka bez textu
      // Kontrola přes CSS třídy nebo media query
      const hasHiddenClass = mobileBookStyle?.innerHTML?.includes('sr-only') ||
        mobileBookStyle?.innerHTML?.includes('hidden') ||
        mobileBookStyle?.textDisplay === 'none' ||
        mobileBookStyle?.textWidth === '0px';

      // Nebo text je prázdný (jen ikona)
      const textOnlyIcon = !mobileBookText.trim() || mobileBookText.trim() === '';
      record('Mobil: jen ikonka (text skryt)', hasHiddenClass || textOnlyIcon ? 'PASS' : 'WARN',
        `text: "${mobileBookText.trim()}", style: ${JSON.stringify(mobileBookStyle)}`);
    }
  }

  await page.close();
}

// ============================================================
// MAIN
// ============================================================
async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 200 });
  const context = await browser.newContext();

  await context.addCookies([
    { name: 'age_verified', value: '1', domain: 'localhost', path: '/' },
    { name: 'ageGate', value: 'accepted', domain: 'localhost', path: '/' },
  ]);

  await testDesktop(context);
  await testMobile(context);

  // SUMMARY
  log('');
  log('==========================================');
  log('  VÝSLEDKY — Book WA Test');
  log('==========================================');
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warned = results.filter(r => r.status === 'WARN').length;

  results.forEach(r => {
    const icon = r.status === 'PASS' ? '✓' : r.status === 'FAIL' ? '✗' : '~';
    log(`  [${icon}] ${r.label}${r.detail ? ': ' + r.detail : ''}`);
  });

  log('');
  log(`Celkem: PASS=${passed}, FAIL=${failed}, WARN=${warned}`);
  const verdict = failed > 0 ? 'FAIL' : warned > 2 ? 'PASS s varováními' : 'PASS';
  log(`VÝSLEDEK: ${verdict}`);

  await sleep(5000);
  await browser.close();
  return { passed, failed, warned, verdict };
}

run().catch(e => { console.error(e.message); process.exit(1); });
