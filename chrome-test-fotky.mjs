import { chromium } from 'playwright';

const sleep = ms => new Promise(r => setTimeout(r, ms));

const BASE = 'https://www.lovelygirls.cz';
const TEST_URL = `${BASE}/cs/admin/divky/58/fotky`;
const EMAIL = 'info@lovelygirls.cz';
const PASSWORD = 'Admin2026!';

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 400 });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const results = [];
  let consoleErrors = [];

  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  // ======== PŘIHLÁŠENÍ ========
  console.log('\n=== KROK 1: Přihlášení ===');
  await page.goto(`${BASE}/cs/admin/login`);
  await sleep(2000);

  try {
    await page.fill('input[type="email"], input[name="email"]', EMAIL);
    await page.fill('input[type="password"], input[name="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await sleep(3000);
    console.log('Po přihlášení URL:', page.url());
    results.push({ test: 'Login', status: 'OK', url: page.url() });
  } catch (e) {
    console.log('CHYBA přihlášení:', e.message);
    results.push({ test: 'Login', status: 'FAIL', error: e.message });
  }

  // ======== NAVIGACE NA STRÁNKU FOTEK ========
  console.log('\n=== KROK 2: Načtení stránky fotek ===');
  consoleErrors = [];
  await page.goto(TEST_URL);
  await sleep(3000);

  const currentUrl = page.url();
  console.log('Aktuální URL:', currentUrl);

  // Zkontrolovat, jestli jsme na správné stránce (ne redirect na login)
  if (currentUrl.includes('/login')) {
    results.push({ test: 'Stránka fotek - načtení', status: 'FAIL', error: 'Redirect na login — přihlášení selhalo' });
    console.log('FAIL: Přesměrováno na login');
  } else {
    // Zkontrolovat "unexpected response" error
    const bodyText = await page.textContent('body');
    const hasUnexpectedError = bodyText.includes('An unexpected response was received from the server');
    const hasServerError = bodyText.includes('Server Error') || bodyText.includes('500') || bodyText.includes('Internal Server Error');

    if (hasUnexpectedError) {
      results.push({ test: 'Stránka fotek - načtení', status: 'FAIL', error: 'Chyba: "An unexpected response was received from the server"' });
      console.log('FAIL: Nalezena chyba "unexpected response"');
    } else if (hasServerError) {
      results.push({ test: 'Stránka fotek - načtení', status: 'FAIL', error: 'Server error na stránce' });
      console.log('FAIL: Server error');
    } else {
      results.push({ test: 'Stránka fotek - načtení', status: 'OK', note: 'Žádný server error' });
      console.log('OK: Stránka načtena bez erroru');
    }
  }

  // ======== SIDEBAR ========
  console.log('\n=== KROK 3: Sidebar ========');
  const hasSidebar = await page.$('nav, aside, [class*="sidebar"], [class*="Sidebar"]');
  if (hasSidebar) {
    results.push({ test: 'Sidebar', status: 'OK' });
    console.log('OK: Sidebar nalezen');
  } else {
    results.push({ test: 'Sidebar', status: 'WARN', note: 'Sidebar nenalezen přes selektor' });
    console.log('WARN: Sidebar nenalezen — ověřte vizuálně');
  }

  // ======== UPLOAD TLAČÍTKO / FORMULÁŘ ========
  console.log('\n=== KROK 4: Upload formulář ===');
  const hasUploadInput = await page.$('input[type="file"]');
  if (hasUploadInput) {
    results.push({ test: 'Upload formulář', status: 'OK' });
    console.log('OK: Input[type=file] nalezen');
  } else {
    results.push({ test: 'Upload formulář', status: 'WARN', note: 'Nenalezen file input' });
    console.log('WARN: Upload input nenalezen');
  }

  // ======== TLAČÍTKA HLAVNÍ / DRUHÁ / SMAZAT ========
  console.log('\n=== KROK 5: Action tlačítka ===');
  const bodyText2 = await page.textContent('body');
  const hasMainBtn = bodyText2.includes('Hlavní') || bodyText2.includes('hlavní');
  const hasSecondBtn = bodyText2.includes('Druhá') || bodyText2.includes('druhá');
  const hasDeleteBtn = bodyText2.includes('Smazat') || bodyText2.includes('smazat');

  console.log('Hlavní:', hasMainBtn ? 'OK' : 'NENALEZENO');
  console.log('Druhá:', hasSecondBtn ? 'OK' : 'NENALEZENO');
  console.log('Smazat:', hasDeleteBtn ? 'OK' : 'NENALEZENO');

  results.push({
    test: 'Action tlačítka',
    status: (hasMainBtn && hasSecondBtn && hasDeleteBtn) ? 'OK' : 'WARN',
    hlavni: hasMainBtn,
    druha: hasSecondBtn,
    smazat: hasDeleteBtn
  });

  // ======== API ROUTE TEST ========
  console.log('\n=== KROK 6: Test API route /api/admin/photos ===');
  try {
    const apiResponse = await page.evaluate(async () => {
      const res = await fetch('/api/admin/photos?girlId=58', { method: 'GET' });
      return { status: res.status, ok: res.ok };
    });
    console.log('API /api/admin/photos status:', apiResponse.status);
    results.push({
      test: 'API route /api/admin/photos',
      status: apiResponse.status === 200 || apiResponse.status === 401 ? 'OK' : 'WARN',
      httpStatus: apiResponse.status
    });
  } catch (e) {
    results.push({ test: 'API route /api/admin/photos', status: 'FAIL', error: e.message });
    console.log('FAIL API route:', e.message);
  }

  // ======== CONSOLE ERRORS ========
  console.log('\n=== KROK 7: Console errors ===');
  if (consoleErrors.length > 0) {
    console.log('Console errors nalezeny:', consoleErrors);
    results.push({ test: 'Console errors', status: 'WARN', errors: consoleErrors });
  } else {
    console.log('Žádné console errors');
    results.push({ test: 'Console errors', status: 'OK' });
  }

  // ======== VÝSLEDKY ========
  console.log('\n========== VÝSLEDKY TESTŮ ==========');
  for (const r of results) {
    const icon = r.status === 'OK' ? '✓' : r.status === 'WARN' ? '⚠' : '✗';
    console.log(`${icon} ${r.test}: ${r.status}`, r.error || r.note || '');
  }

  const failed = results.filter(r => r.status === 'FAIL');
  const warned = results.filter(r => r.status === 'WARN');
  console.log(`\nCelkem: ${results.length} testů, ${failed.length} FAIL, ${warned.length} WARN`);

  await sleep(5000);
  await browser.close();
  return results;
}

run().catch(console.error);
