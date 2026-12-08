#!/usr/bin/env node
// Demo data for trying the app and for screenshots: an invented business with twelve months of
// history, so every dashboard figure and chart has data. Every name is invented.
//
// Income: a steady monthly retainer, three project spikes paid against transaction invoices, small
// jobs, one slow month and two credit receipts. Open items: an overdue payment request, one due this
// month, one due next month, an open pro forma, a quote and a draft quote. Expenses: twelve months in
// several categories, and a café receipt with its photo waiting for review. A calendar year stays under the עוסק פטור
// turnover ceiling, so no receipt is refused.
//
// Usage: npm run seed:demo -- --local
//
// Local only. The script refuses to run without --local and refuses --remote outright. It applies
// the local migrations, starts `wrangler dev --local` on a spare port, creates documents through the
// real API (so numbering, the hash chain and the audit log are genuine), inserts expenses into the
// local D1, then stops the dev server. Documents are created in date order, because a series never
// goes back in time, and the older ones carry a back-date reason.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--remote') || !args.includes('--local')) {
  console.error('seed:demo writes demo data and runs against the LOCAL database only. Run: npm run seed:demo -- --local');
  process.exit(1);
}

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const OWNER = 'owner@example.com';
const isWindows = process.platform === 'win32';
const BACKDATE_REASON = 'Demo history';

function run(cmd, cmdArgs) {
  const res = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit', shell: isWindows, env: { ...process.env, CI: '1' } });
  if (res.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} failed`);
}

/** Runs SQL against the local D1 through a temp file, so no shell quoting touches the SQL. */
function d1(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'open-ledger-il-seed-'));
  const file = join(dir, 'seed.sql');
  writeFileSync(file, sql);
  try {
    const res = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', `--file=${file}`], {
      cwd: ROOT,
      encoding: 'utf8',
      shell: isWindows,
    });
    if (res.status !== 0) throw new Error(`d1 execute failed: ${res.stderr || res.stdout}`);
    return JSON.parse(res.stdout)[0]?.results ?? [];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function api(method, path, body) {
  const init = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}/api${path}`, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

async function waitForHealth(child) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('wrangler dev exited early.');
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('wrangler dev did not start within 2 minutes.');
}

const today = new Date().toISOString().slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');

/**
 * A date `monthsBack` months before this one, on `day` (capped at 28). In this month the day is
 * capped at today, so nothing bookkeeping is ever dated ahead.
 */
function dateAt(monthsBack, day) {
  const [y, m] = today.split('-').map(Number);
  const idx = y * 12 + (m - 1) - monthsBack;
  const d = Math.min(day, 28);
  const out = `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}-${pad(d)}`;
  return monthsBack === 0 && out > today ? today : out;
}
/** Like dateAt, but free to fall after today (due dates). */
function dueAt(monthsBack, day) {
  const [y, m] = today.split('-').map(Number);
  const idx = y * 12 + (m - 1) - monthsBack;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}-${pad(Math.min(day, 28))}`;
}

const line = (description, unitPriceMinor, quantityMilli = 1000, descriptionHe = null) => ({ description, descriptionHe, unitPriceMinor, quantityMilli });

/** A signature image drawn as a plain SVG squiggle. Invented, no real handwriting. */
const DEMO_SIGNATURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 90"><path d="M10 60 C 40 10, 60 90, 90 40 S 140 20, 150 55 S 200 70, 230 30" fill="none" stroke="#1f2937" stroke-width="3" stroke-linecap="round"/></svg>`;

async function seedDocuments() {
  const existing = await api('GET', '/documents?tab=all');
  if ((existing.items ?? []).length > 0) {
    console.log('The local database already holds documents. Skipping the document seed.');
    return;
  }

  await api('PUT', '/ops/business', {
    nameEn: 'Sample Business Ltd',
    nameHe: 'עסק לדוגמה בע"מ',
    taxId: '123456782',
    taglineEn: 'Design & Consulting',
    taglineHe: 'עיצוב וייעוץ',
    addressEn: '1 Example Street, Tel Aviv',
    addressHe: 'רחוב הדוגמה 1, תל אביב',
    email: 'billing@example.com',
    phone: '+972-50-000-0000',
    website: 'example.com',
    bankDetails: 'Example Bank, branch 001, account 000000',
  });
  const form = new FormData();
  form.append('file', new File([DEMO_SIGNATURE_SVG], 'signature.svg', { type: 'image/svg+xml' }));
  await api('POST', '/ops/business/signature', form);

  const client = async (input) => (await api('POST', '/clients', input)).client.id;
  const acme = await client({ nameEn: 'Acme Ltd', nameHe: 'אקמי בע"מ', companyId: '515123456', email: 'accounts@acme.example', addressEn: '2 Example Street, Haifa' });
  const example = await client({ nameEn: 'Example Client', email: 'hello@client.example', country: 'US', foreignResident: true, addressEn: '10 Sample Avenue, Springfield' });
  const northwind = await client({ nameEn: 'Northwind Traders', nameHe: 'נורת\'ווינד', email: 'ap@northwind.example' });
  const harbor = await client({ nameEn: 'Blue Harbor Studio', nameHe: 'סטודיו נמל כחול', email: 'studio@harbor.example' });

  const create = async (input) => (await api('POST', '/documents', input)).document.id;
  const finalize = (id) => api('POST', `/documents/${id}/finalize`, { backdateReason: BACKDATE_REASON });
  const receipts = {};
  let count = 0;

  /** Each step carries its date. They run sorted by date, so every series moves forward in time. */
  const steps = [];
  const at = (date, fn) => steps.push({ date, fn });

  const receipt = (date, clientId, label, amountMinor, method, key) =>
    at(date, async () => {
      const id = await create({ type: '400', clientId, date, lines: [line(label, amountMinor)], payments: [{ method, paidOn: date, amountMinor }] });
      await finalize(id);
      if (key) receipts[key] = id;
      count++;
    });

  // The retainer, every month on the 2nd.
  for (let k = 11; k >= 0; k--) receipt(dateAt(k, 2), northwind, 'Monthly consulting retainer', 450000, 'bank_transfer');

  // Small jobs. Month 4 back is the slow month: the retainer only.
  const small = [
    [11, 16, example, 'Landing page review', 320000, 'card'],
    [10, 12, harbor, 'Logo refresh', 245000, 'bank_transfer'],
    [8, 18, harbor, 'Brand guidelines', 380000, 'bank_transfer', 'guidelines'],
    [7, 9, example, 'Icon set', 195000, 'card', 'icons'],
    [5, 21, acme, 'Workshop follow-up', 360000, 'bank_transfer'],
    [3, 14, harbor, 'Packaging concepts', 420000, 'bank_transfer'],
    [1, 17, example, 'Pitch deck design', 445000, 'card'],
    [0, 7, harbor, 'Social media templates', 580000, 'bank_transfer'],
  ];
  for (const [k, day, c, label, amount, method, key] of small) receipt(dateAt(k, day), c, label, amount, method, key);

  // Project spikes: a transaction invoice early in the month, paid two weeks later.
  const projects = [
    [9, 'Website redesign', 'עיצוב אתר מחדש', 980000],
    [6, 'Brand workshop and identity', 'סדנת מיתוג וזהות', 840000],
    [2, 'Product launch campaign', 'קמפיין השקה', 1260000],
  ];
  for (const [k, label, labelHe, amount] of projects) {
    let invoiceId;
    at(dateAt(k, 6), async () => {
      invoiceId = await create({ type: '300', clientId: acme, date: dateAt(k, 6), dueDate: dateAt(k, 20), lines: [line(label, amount, 1000, labelHe)] });
      await finalize(invoiceId);
      count++;
    });
    at(dateAt(k, 20), async () => {
      await api('POST', `/documents/${invoiceId}/record-payment`, {
        date: dateAt(k, 20),
        payments: [{ method: 'bank_transfer', paidOn: dateAt(k, 20), amountMinor: amount }],
        backdateReason: BACKDATE_REASON,
      });
      count++;
    });
  }

  // Two credit receipts: a discount after delivery, and a duplicate charge refunded in full.
  at(dateAt(7, 15), async () => {
    await api('POST', `/documents/${receipts.guidelines}/credit`, {
      mode: 'partial',
      amountMinor: 120000,
      date: dateAt(7, 15),
      reason: 'Discount agreed after delivery',
      refundMethod: 'bank_transfer',
      backdateReason: BACKDATE_REASON,
    });
    count++;
  });
  at(dateAt(7, 22), async () => {
    await api('POST', `/documents/${receipts.icons}/credit`, { mode: 'full', date: dateAt(7, 22), reason: 'Duplicate charge', refundMethod: 'card', backdateReason: BACKDATE_REASON });
    count++;
  });

  // Open items. One request overdue, one due this month, one due next month, a pro forma with no due date.
  at(dateAt(2, 12), async () => {
    const id = await create({ type: 'PR', clientId: harbor, date: dateAt(2, 12), dueDate: dateAt(2, 26), lines: [line('Illustration package', 380000)] });
    await finalize(id);
    count++;
  });
  at(dateAt(1, 15), async () => {
    const id = await create({ type: 'QT', clientId: acme, date: dateAt(1, 15), lines: [line('Brand workshop', 450000, 1000, 'סדנת מיתוג'), line('Design review', 80000, 2000, 'סקירת עיצוב')] });
    await finalize(id);
    count++;
  });
  at(dateAt(0, 1), async () => {
    const id = await create({ type: 'PR', clientId: northwind, date: dateAt(0, 1), dueDate: dueAt(0, 26), lines: [line('Quarterly strategy session', 420000)] });
    await finalize(id);
    count++;
  });
  at(dateAt(0, 3), async () => {
    const id = await create({ type: '300', clientId: acme, date: dateAt(0, 3), lines: [line('Annual report design', 950000, 1000, 'עיצוב דוח שנתי')] });
    await finalize(id);
    count++;
  });
  at(dateAt(0, 4), async () => {
    const id = await create({ type: 'PR', clientId: example, date: dateAt(0, 4), dueDate: dueAt(-1, 10), lines: [line('Website audit', 290000)] });
    await finalize(id);
    count++;
  });

  steps.sort((a, b) => a.date.localeCompare(b.date));
  for (const s of steps) await s.fn();

  await create({ type: 'QT', clientId: example, lines: [line('Follow-up workshop', 300000)] });
  console.log(`Seeded the business profile, 4 clients, ${count} final documents over twelve months and a draft quote.`);
}

function seedExpenses() {
  const count = d1('SELECT COUNT(*) AS n FROM expenses')[0]?.n ?? 0;
  if (count > 0) {
    console.log('The local database already holds expenses. Skipping the expense seed.');
    return;
  }
  d1(`INSERT INTO suppliers (name, tax_id, country, default_currency) VALUES
    ('Cloud Hosting Co', NULL, 'US', 'USD'),
    ('Design Tools Inc', NULL, 'US', 'USD'),
    ('Office Supplies Ltd', '514000000', 'IL', 'ILS'),
    ('Example Telecom', '520000000', 'IL', 'ILS'),
    ('City Rail', '500000001', 'IL', 'ILS'),
    ('Example Ads', '516000000', 'IL', 'ILS'),
    ('Sample Accounting Office', '517000000', 'IL', 'ILS'),
    ('Example Bank', '520000002', 'IL', 'ILS'),
    ('Learning Hub', '518000000', 'IL', 'ILS')`);

  const rows = [];
  let n = 1;
  /** One expense. ILS amounts carry the VAT the supplier's invoice shows. USD amounts convert at a fixed demo rate. */
  const add = (sup, cat, status, date, type, cur, amount, vat) => {
    const usd = cur === 'USD';
    const ils = usd ? Math.round(amount * 3.7) : amount;
    const rate = usd ? `'3.700000'` : 'NULL';
    const rateDate = usd ? `'${date}'` : 'NULL';
    const src = usd ? `'demo'` : 'NULL';
    rows.push(
      `((SELECT id FROM suppliers WHERE name = '${sup}'), (SELECT id FROM expense_categories WHERE key = '${cat}'), '${status}', 'D-${1000 + n++}', '${date}', '${type}', '${cur}', ${amount}, ${vat}, ${ils}, ${rate}, ${rateDate}, ${src}, 'Demo data')`,
    );
  };

  for (let k = 11; k >= 0; k--) {
    add('Cloud Hosting Co', 'software', 'filed', dateAt(k, 2), 'Invoice', 'USD', k > 5 ? 2000 : 2400, 0);
    add('Example Telecom', 'communication', 'filed', dateAt(k, 8), 'Tax invoice', 'ILS', 11800, 1800);
    if (k > 0) {
      add('Design Tools Inc', 'software', 'filed', dateAt(k, 14), 'Invoice', 'USD', 5400, 0);
      add('Example Bank', 'bank_fees', 'filed', dateAt(k, 28), 'Receipt', 'ILS', 2500, 0);
    }
  }
  for (const k of [11, 8, 5, 2]) add('Sample Accounting Office', 'professional_services', 'filed', dateAt(k, 20), 'Tax invoice', 'ILS', 180000, 27458);
  add('Office Supplies Ltd', 'equipment', 'filed', dateAt(10, 5), 'Tax invoice', 'ILS', 354000, 54000);
  add('Office Supplies Ltd', 'equipment', 'filed', dateAt(3, 11), 'Tax invoice', 'ILS', 124000, 18915);
  add('City Rail', 'travel', 'filed', dateAt(9, 17), 'Receipt', 'ILS', 42000, 0);
  add('City Rail', 'travel', 'filed', dateAt(5, 9), 'Receipt', 'ILS', 68000, 0);
  add('City Rail', 'travel', 'filed', dateAt(2, 23), 'Receipt', 'ILS', 39000, 0);
  add('Example Ads', 'advertising', 'filed', dateAt(8, 3), 'Tax invoice', 'ILS', 150000, 22881);
  add('Example Ads', 'advertising', 'filed', dateAt(1, 3), 'Tax invoice', 'ILS', 120000, 18305);
  add('Learning Hub', 'education', 'filed', dateAt(6, 12), 'Tax invoice', 'ILS', 95000, 14492);

  d1(`INSERT INTO expenses (supplier_id, category_id, status, document_number, document_date, document_type, currency, amount_minor, vat_amount_minor, amount_ils_minor, fx_rate, fx_rate_date, fx_source, notes) VALUES
    ${rows.join(',\n    ')}`);
  console.log(`Seeded 9 suppliers and ${rows.length} filed expenses over twelve months.`);
}

/**
 * The expense waiting for review: a photographed café receipt, so the review screen shows the file
 * above the fields. The image is invented and lives in scripts/demo-assets. Its object goes into the
 * local R2 under the same content-addressed key the app uses, and the fields match the receipt.
 */
const RECEIPT_FILE = join(ROOT, 'scripts', 'demo-assets', 'receipt-bean-street.jpg');
const RECEIPT_DATE = '2026-09-29';

/**
 * Meals is not a default category, so the demo business adds it as its own (R48), through the API.
 * It runs before any `wrangler d1 execute`, which the local dev server does not survive reliably.
 */
async function seedMealsCategory() {
  const { categories } = await api('GET', '/expenses/categories');
  if (!categories.some((c) => c.name_en === 'Meals')) {
    await api('POST', '/expenses/business-categories', { nameEn: 'Meals', nameHe: 'ארוחות' });
  }
}

function seedReviewReceipt() {
  const bytes = readFileSync(RECEIPT_FILE);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (d1(`SELECT COUNT(*) AS n FROM expense_files WHERE sha256 = '${sha}'`)[0]?.n > 0) {
    console.log('The receipt waiting for review is already there. Skipping it.');
    return;
  }
  const key = `expenses/${sha}.jpg`;
  run('npx', ['wrangler', 'r2', 'object', 'put', `open-ledger-il-files/${key}`, '--local', '--file=scripts/demo-assets/receipt-bean-street.jpg', '--content-type=image/jpeg']);
  d1(`INSERT INTO suppliers (name, tax_id, country, default_currency)
      SELECT 'Bean Street Cafe', '515000000', 'IL', 'ILS' WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE name = 'Bean Street Cafe');
    INSERT INTO expense_files (source, r2_key, filename, content_type, size_bytes, sha256)
      VALUES ('upload', '${key}', 'receipt-bean-street.jpg', 'image/jpeg', ${bytes.length}, '${sha}');
    INSERT INTO expenses (file_id, supplier_id, category_id, status, document_number, document_date, document_type, currency, amount_minor, vat_amount_minor, amount_ils_minor, read_status, notes)
      VALUES ((SELECT MAX(id) FROM expense_files), (SELECT id FROM suppliers WHERE name = 'Bean Street Cafe'), (SELECT id FROM expense_categories WHERE key LIKE 'b%:meals-%' ORDER BY id DESC LIMIT 1),
        'new', '20417', '${RECEIPT_DATE}', 'Receipt', 'ILS', 4800, 0, 4800, 'read', 'Demo data');
    UPDATE expense_files SET expense_id = (SELECT MAX(id) FROM expenses) WHERE id = (SELECT MAX(id) FROM expense_files);`);
  console.log('Seeded the Bean Street Cafe receipt, waiting for review.');
}

async function main() {
  if (!existsSync(join(ROOT, 'web', 'dist', 'index.html'))) run('npm', ['run', 'build:web']);
  run('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local']);

  const child = spawn(
    'npx',
    ['wrangler', 'dev', '--local', '--port', String(PORT), '--var', 'ENVIRONMENT:development', '--var', `DEV_AUTH_EMAIL:${OWNER}`, '--var', `OWNER_EMAIL:${OWNER}`],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], shell: isWindows },
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  try {
    await waitForHealth(child);
    await seedDocuments();
    await seedMealsCategory();
    seedExpenses();
    seedReviewReceipt();
    console.log(`Done. Start the app with "npm run dev" and sign in as ${OWNER} (dev bypass in .dev.vars).`);
  } catch (err) {
    console.error(log.slice(-4000));
    throw err;
  } finally {
    if (isWindows && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
