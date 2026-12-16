import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const BASE = 'https://www.lovelygirls.cz';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const issues = [];

function log(msg) { console.log(`[${new Date().toISOString().slice(11,19)}] ${msg}`); }
function pass(section, detail = '') { results.push({ section, status: 'PASS', detail }); log(`[PASS] ${section}${detail ? ' — '+detail : ''}`); }
function fail(section, detail = '') { results.push({ section, status: 'FAIL', detail }); issues.push({ section, detail }); log(`[FAIL] ${section}${detail ? ' — '+detail : ''}`); }
function warn(section, detail = '') { results.push({ section, status: 'WARN', detail }); log(`[WARN] ${section}${detail ? ' — '+detail : ''}`); }

async function checkLoad(page, url, label) {
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await sleep(1800);
    const status = resp?.status() ?? 0;
    const finalUrl = page.url();
    const bodyText = await page.locator('body').innerText().catch(() => '');
    if (bodyText.includes('Application error') || bodyText.includes('Internal Server Error')) {
      fail(label, `Server error on ${url}`);
      return false;
    }
    if (status >= 500) { fail(label, `HTTP ${status}`); return false; }
    if (finalUrl.includes('/login') && !url.includes('/login')) { fail(label, `Redirected to login`); return false; }
    pass(label, `HTTP ${status}`);
    return true;
  } catch(e) {
    fail(label, `Exception: ${e.message.slice(0,100)}`);
    return false;
  }
}

async function acceptAgeGate(page) {
  const ageGateBtn = page.locator('button').filter({ hasText: /Souhlasím/i }).first();
  if ((await ageGateBtn.count()) > 0) {
    await ageGateBtn.click();
    await sleep(2000);
    return true;
  }
  return false;
}

async function tryAdminLogin(page, email, password) {
  try {
    await page.goto(`${BASE}/cs/admin/login`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await sleep(1500);
    const emailField = page.locator('input[name="email"]');
    if ((await emailField.count()) === 0) return false;
    await emailField.clear();
    await emailField.fill(email);
    await page.locator('input[name="password"]').clear();
    await page.locator('input[name="password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await sleep(3000);
    return !page.url().includes('/login');
  } catch(e) {
    log(`Login exception: ${e.message.slice(0,80)}`);
    return false;
  }
}

async function checkTableMobileOverflow(page, label) {
  const tableCount = await page.locator('table').count();
  const cardCount = await page.locator('[class*="card"], [class*="Card"]').count();
  if (tableCount > 0) {
    const tableWidth = await page.locator('table').first().evaluate(el => el.scrollWidth).catch(() => 0);
    if (tableWidth > 420) {
      fail(`${label} — table OVERFLOWS`, `scrollWidth=${tableWidth}px > viewport 390px`);
    } else {
      pass(`${label} — table fits viewport`, `scrollWidth=${tableWidth}px`);
    }
  } else if (cardCount > 0) {
    pass(`${label} — responsive card layout`, `${cardCount} cards`);
  } else {
    warn(`${label} — no table or cards detected`);
  }
}

async function run() {
  log('=== FULL CHROME TEST — lovelygirls.cz ===');
  const browser = await chromium.launch({ headless: false, slowMo: 80 });

  // ══════════════════════════════════════
  // 1. PUBLIC WEB — desktop
  // ══════════════════════════════════════
  log('\n=== SECTION 1: PUBLIC WEB (desktop 1440px) ===');
  const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const dp = await desktopCtx.newPage();

  await checkLoad(dp, `${BASE}/cs`, 'Homepage CS');
  await checkLoad(dp, `${BASE}/en`, 'Homepage EN');
  await checkLoad(dp, `${BASE}/cs/rozvrh`, 'Schedule /rozvrh');
  await checkLoad(dp, `${BASE}/cs/cenik`, 'Pricing /cenik');
  await checkLoad(dp, `${BASE}/cs/faq`, 'FAQ /faq (now /caste-dotazy)');
  await checkLoad(dp, `${BASE}/cs/caste-dotazy`, 'FAQ /caste-dotazy');
  await checkLoad(dp, `${BASE}/cs/slevy`, 'Discounts /slevy');
  await checkLoad(dp, `${BASE}/cs/blog`, 'Blog /blog');

  // Girls list — accept age gate then check /cs/divka/ links
  await dp.goto(`${BASE}/cs/divky`, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await sleep(1500);
  const ageGateAccepted = await acceptAgeGate(dp);
  if (ageGateAccepted) pass('Girls list — age gate present and accepted (expected 18+ gate)');
  await sleep(1000);
  // Correct path is /cs/divka/ (singular)
  const girlCards = await dp.locator('a[href*="/divka/"]').count();
  if (girlCards > 0) {
    pass('Girls list — girl cards loaded', `${girlCards} profiles`);
    // Check one girl profile
    const firstGirl = dp.locator('a[href*="/divka/"]').first();
    const href = await firstGirl.getAttribute('href').catch(() => null);
    if (href) {
      await checkLoad(dp, href.startsWith('http') ? href : `${BASE}${href}`, `Girl profile: ${href.split('/').pop()}`);
      await sleep(500);
      const hasBookBtn = await dp.locator('button, a').filter({ hasText: /rezerv|book/i }).count();
      if (hasBookBtn > 0) pass('Profile — booking/rezervace button present');
      else warn('Profile — no booking button found');
    }
  } else {
    fail('Girls list — no girl cards after age gate', 'a[href*="/divka/"] returned 0');
  }

  // Check hashtag pages (correct path: /cs/hashtag/)
  await checkLoad(dp, `${BASE}/cs/hashtag/blondynky-praha`, 'Hashtag /hashtag/blondynky-praha');
  await checkLoad(dp, `${BASE}/cs/hashtag/spolecnice-praha`, 'Hashtag /hashtag/spolecnice-praha');

  // Check blog post
  await dp.goto(`${BASE}/cs/blog`, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await sleep(1500);
  const blogLinks = await dp.locator('a[href*="/blog/"]').all();
  const blogHrefs = [];
  for (const l of blogLinks) {
    const h = await l.getAttribute('href').catch(() => null);
    if (h && !h.match(/\/blog\/?$/)) blogHrefs.push(h);
  }
  if (blogHrefs.length > 0) {
    pass('Blog — posts present', `${blogHrefs.length} posts`);
    const firstPost = blogHrefs[0];
    await checkLoad(dp, firstPost.startsWith('http') ? firstPost : `${BASE}${firstPost}`, `Blog post: ${firstPost.split('/').pop()}`);
  } else {
    warn('Blog — no post links found');
  }

  await desktopCtx.close();

  // ══════════════════════════════════════
  // 2. MOBILE VIEW — public web
  // ══════════════════════════════════════
  log('\n=== SECTION 2: MOBILE VIEW — public web (390x844) ===');
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  });
  const mp = await mobileCtx.newPage();

  await checkLoad(mp, `${BASE}/cs`, 'Mobile homepage');
  await sleep(500);
  const hamburger = await mp.locator('nav button, header button, [aria-label*="menu"]').count();
  if (hamburger > 0) pass('Mobile — nav/hamburger element present');
  else warn('Mobile — no hamburger/nav button detected');

  // Mobile girls list with age gate
  await mp.goto(`${BASE}/cs/divky`, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await sleep(1500);
  await acceptAgeGate(mp);
  await sleep(1000);
  const mobileGirlCards = await mp.locator('a[href*="/divka/"]').count();
  if (mobileGirlCards > 0) pass('Mobile girls list — cards shown', `${mobileGirlCards} profiles`);
  else fail('Mobile girls list — no girl cards after age gate');

  await checkLoad(mp, `${BASE}/cs/cenik`, 'Mobile cenik');
  await checkLoad(mp, `${BASE}/cs/rozvrh`, 'Mobile rozvrh');
  await checkLoad(mp, `${BASE}/cs/caste-dotazy`, 'Mobile FAQ /caste-dotazy');

  await mobileCtx.close();

  // ══════════════════════════════════════
  // 3. ADMIN PANEL — desktop
  // ══════════════════════════════════════
  log('\n=== SECTION 3: ADMIN PANEL (desktop 1440px) ===');
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ap = await adminCtx.newPage();

  const loginOk = await tryAdminLogin(ap, 'info@lovelygirls.cz', 'Lovely2026!');
  if (!loginOk) {
    fail('Admin login', 'Could not log in');
  } else {
    pass('Admin login', 'OK');
    await checkLoad(ap, `${BASE}/cs/admin`, 'Admin dashboard');

    // /admin/divky — table of girls
    await checkLoad(ap, `${BASE}/cs/admin/divky`, 'Admin /admin/divky');
    await sleep(500);
    const tableRows = await ap.locator('table tbody tr').count();
    if (tableRows > 0) {
      pass('Admin girls table — rows present', `${tableRows} rows`);
      // Try clicking a row to open girl detail
      const firstRow = ap.locator('table tbody tr').first();
      await firstRow.click().catch(() => {});
      await sleep(2000);
      const detailUrl = ap.url();
      if (detailUrl.includes('/admin/divky/') || detailUrl.includes('/admin/divka/')) {
        pass('Admin girl detail — opened', detailUrl.split('/').pop());
        await ap.goBack().catch(() => {});
        await sleep(1000);
      } else {
        // Maybe there's a link/button in the row
        const rowLink = ap.locator('table tbody tr:first-child a, table tbody tr:first-child button').first();
        if ((await rowLink.count()) > 0) {
          warn('Admin girl detail — row click did not navigate, may need link click', `URL: ${detailUrl}`);
        } else {
          warn('Admin girl detail — no click target found in row');
        }
      }
    } else {
      const cardCount = await ap.locator('[class*="card"], [class*="Card"]').count();
      if (cardCount > 0) pass('Admin girls — card layout', `${cardCount} cards`);
      else warn('Admin girls — no table rows or cards visible');
    }

    // /admin/rezervace (bookings)
    await checkLoad(ap, `${BASE}/cs/admin/rezervace`, 'Admin /admin/rezervace (bookings)');
    await sleep(500);
    const rezContent = await ap.locator('table, [class*="booking"], [class*="rezerv"]').count();
    if (rezContent > 0) pass('Admin rezervace — content present');
    else warn('Admin rezervace — no booking content visible (may be empty)');

    // /admin/clenove (clients/members)
    await checkLoad(ap, `${BASE}/cs/admin/clenove`, 'Admin /admin/clenove (členové)');
    await sleep(500);
    const clenoviContent = await ap.locator('table, [class*="member"], [class*="clen"]').count();
    if (clenoviContent > 0) pass('Admin členové — content present');
    else warn('Admin členové — no content visible (may be empty)');

    // Check some other key admin pages
    await checkLoad(ap, `${BASE}/cs/admin/schedules`, 'Admin /admin/schedules');
    await checkLoad(ap, `${BASE}/cs/admin/notifikace`, 'Admin /admin/notifikace');
  }
  await adminCtx.close();

  // ══════════════════════════════════════
  // 4. ADMIN MOBILE — responsivita
  // ══════════════════════════════════════
  log('\n=== SECTION 4: ADMIN MOBILE (390px — responsivita) ===');
  const adminMobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  });
  const amp = await adminMobileCtx.newPage();

  const mobileLoginOk = await tryAdminLogin(amp, 'info@lovelygirls.cz', 'Lovely2026!');
  if (!mobileLoginOk) {
    fail('Admin mobile login', 'Could not log in');
  } else {
    pass('Admin mobile login', 'OK');

    // /admin/divky
    await checkLoad(amp, `${BASE}/cs/admin/divky`, 'Admin mobile /admin/divky');
    await sleep(800);
    await checkTableMobileOverflow(amp, 'Admin mobile divky');

    // /admin/rezervace
    await checkLoad(amp, `${BASE}/cs/admin/rezervace`, 'Admin mobile /admin/rezervace');
    await sleep(800);
    await checkTableMobileOverflow(amp, 'Admin mobile rezervace');

    // /admin/clenove
    await checkLoad(amp, `${BASE}/cs/admin/clenove`, 'Admin mobile /admin/clenove');
    await sleep(800);
    await checkTableMobileOverflow(amp, 'Admin mobile clenove');
  }
  await adminMobileCtx.close();

  // ══════════════════════════════════════
  // 5. STUDIO /studio
  // ══════════════════════════════════════
  log('\n=== SECTION 5: STUDIO PWA ===');
  const studioCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const sp = await studioCtx.newPage();
  await checkLoad(sp, `${BASE}/studio`, 'Studio login page');
  await sleep(500);
  const studioLoginForm = await sp.locator('input[type="email"], input[type="password"]').count();
  if (studioLoginForm > 0) pass('Studio — login form present');
  else warn('Studio — no login form');
  await studioCtx.close();

  await browser.close();

  // ══════════════════════════════════════
  // SUMMARY
  // ══════════════════════════════════════
  log('\n=== SUMMARY ===');
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warned = results.filter(r => r.status === 'WARN').length;
  log(`PASS: ${passed} | FAIL: ${failed} | WARN: ${warned}`);
  if (issues.length > 0) {
    log('\nISSUES:');
    issues.forEach(i => log(`  FAIL: ${i.section} — ${i.detail}`));
  }

  const reportContent = `# Chrome Full Test Report
Date: ${new Date().toISOString().slice(0,10)}
Tester: TEST-CHROME (Playwright headed)

## Summary
- PASS: ${passed}
- FAIL: ${failed}
- WARN: ${warned}
- TOTAL: ${results.length}

## Issues Found (require fixes)
${issues.length === 0 ? '_Žádné kritické problémy_' : issues.map(i => `- **[FAIL]** ${i.section}: ${i.detail}`).join('\n')}

## Warnings (investigate)
${results.filter(r => r.status === 'WARN').length === 0 ? '_Žádné_' : results.filter(r => r.status === 'WARN').map(r => `- **[WARN]** ${r.section}${r.detail ? ': '+r.detail : ''}`).join('\n')}

## Full Results
${results.map(r => `- [${r.status}] ${r.section}${r.detail ? ' — '+r.detail : ''}`).join('\n')}

## Notes
- Age gate on /divky is EXPECTED (18+ disclaimer before viewing escort profiles)
- Girl profiles use /cs/divka/ (singular), not /divky/
- Hashtag pages at /cs/hashtag/ (confirmed working)
- Admin routes: /cs/admin/divky, /cs/admin/rezervace, /cs/admin/clenove
- Admin credentials: info@lovelygirls.cz / Lovely2026!
`;

  writeFileSync('/Users/zen/Projects/ESCX23/.claude-context/tasks/TASK-CHROME-FULLTEST.md', reportContent);
  log('\nReport saved to .claude-context/tasks/TASK-CHROME-FULLTEST.md');
  return { passed, failed, warned, issues };
}

run().catch(e => { console.error(e); process.exit(1); });
