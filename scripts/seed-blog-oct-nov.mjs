/**
 * Seed blog articles (IDs 54-61) into production via API endpoint.
 * Usage: node scripts/seed-blog-oct-nov.mjs
 */
import fs from 'node:fs';

const BASE = process.env.SITE_URL || 'https://www.lovelygirls.cz';
const SECRET = process.env.IMPORT_SECRET;

if (!SECRET) {
  console.error('Set IMPORT_SECRET env var first');
  process.exit(1);
}

const sql = fs.readFileSync('data/blog-oct-nov-2026.sql', 'utf8');

// SQL splitter: track quote state, handle '' escapes, strip leading comment lines
const statements = [];
let current = '';
let inString = false;
for (let i = 0; i < sql.length; i++) {
  const ch = sql[i];
  if (ch === "'") {
    if (inString && sql[i + 1] === "'") {
      current += "''";
      i++;
      continue;
    }
    inString = !inString;
  }
  if (ch === ';' && !inString) {
    let stmt = current.trim();
    // Strip leading comment-only lines (they get accumulated before the real statement)
    while (stmt.startsWith('--')) {
      const nlIdx = stmt.indexOf('\n');
      if (nlIdx === -1) { stmt = ''; break; }
      stmt = stmt.substring(nlIdx + 1).trim();
    }
    if (stmt) statements.push(stmt);
    current = '';
  } else {
    current += ch;
  }
}
let last = current.trim();
while (last.startsWith('--')) {
  const nlIdx = last.indexOf('\n');
  if (nlIdx === -1) { last = ''; break; }
  last = last.substring(nlIdx + 1).trim();
}
if (last) statements.push(last);

console.log(`Parsed ${statements.length} SQL statements`);

// Send in batches of 10 to avoid payload limits
const BATCH = 10;
let totalOk = 0;
let totalFail = 0;

for (let b = 0; b < statements.length; b += BATCH) {
  const batch = statements.slice(b, b + BATCH);
  const resp = await fetch(`${BASE}/api/admin/seed-blog`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${SECRET}`,
    },
    body: JSON.stringify({ statements: batch }),
  });

  if (resp.status !== 200) {
    console.error(`Batch ${b}-${b + batch.length}: HTTP ${resp.status}`);
    console.error(await resp.text());
    totalFail += batch.length;
    continue;
  }

  const result = await resp.json();
  const ok = result.results?.filter(r => r.ok).length ?? 0;
  const fail = result.results?.filter(r => !r.ok) ?? [];
  totalOk += ok;
  totalFail += fail.length;

  if (fail.length > 0) {
    for (const f of fail) {
      console.error(`  FAIL [${b + f.i}]: ${f.error}`);
      // Show first 200 chars of the failing statement
      console.error(`  SQL: ${statements[b + f.i]?.substring(0, 200)}...`);
    }
  }
  console.log(`Batch ${b}-${b + batch.length - 1}: ${ok}/${batch.length} OK`);
}

console.log(`\nDone. ${totalOk} OK, ${totalFail} failed out of ${statements.length}`);
