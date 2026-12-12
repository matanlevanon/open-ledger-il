import { all, run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { OWNER_ACTOR, db } from '../../helpers';

/**
 * R79: one business with every case the reports must agree on. Receipts, tax invoices,
 * invoice/receipts, a pro forma, a payment request, a quote, credits with a refund, a cancelled
 * document, a draft, partial payments, a payment in another month than its document, foreign
 * currency with different document and payment rates, imported documents of each kind, expenses
 * with partial recognition, and a payslip. All names are made up.
 */

export const BIZ = 790;
export const FROM = '2032-01-01';
export const TO = '2032-12-31';
export const TODAY = '2033-01-15';

interface Doc {
  type: string;
  date: string;
  client: number | null;
  subtotal: number;
  vat?: number;
  currency?: string;
  ils?: number;
  fxRate?: string;
  due?: string;
  line?: string;
  payments?: { on: string; amount: number; method?: string; ils?: number }[];
  pays?: { source: number; amount: number; kind?: 'payment' | 'credit' };
  final?: boolean;
}

async function doc(d: Doc): Promise<number> {
  const vat = d.vat ?? 0;
  const total = d.subtotal + vat;
  const { lastRowId: id } = await run(
    db(),
    `INSERT INTO documents (business_id, type, series_id, date, currency, subtotal_minor, vat_amount_minor, total_minor, total_ils_minor, fx_rate, due_date, client_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    BIZ,
    d.type,
    `r79-${d.type}`,
    d.date,
    d.currency ?? 'ILS',
    d.subtotal,
    vat,
    total,
    d.ils ?? ((d.currency ?? 'ILS') === 'ILS' ? total : null),
    d.fxRate ?? null,
    d.due ?? null,
    d.client,
  );
  await run(db(), 'INSERT INTO document_lines (document_id, position, description_en, unit_price_minor, line_total_minor) VALUES (?, 1, ?, ?, ?)', id, d.line ?? 'Consulting', d.subtotal, d.subtotal);
  for (const p of d.payments ?? []) {
    await run(
      db(),
      'INSERT INTO payments (document_id, method, paid_on, amount_minor, currency, amount_ils_minor) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      p.method ?? 'bank_transfer',
      p.on,
      p.amount,
      d.currency ?? 'ILS',
      // The app stores the ILS amount of an ILS payment too.
      p.ils ?? ((d.currency ?? 'ILS') === 'ILS' ? p.amount : null),
    );
  }
  if (d.pays) {
    await run(
      db(),
      'INSERT INTO document_links (source_id, target_id, kind, amount_minor, currency) VALUES (?, ?, ?, ?, ?)',
      d.pays.source,
      id,
      d.pays.kind ?? 'payment',
      d.pays.amount,
      d.currency ?? 'ILS',
    );
    // The app records what a receipt pays or a credit reverses on the document too.
    await run(db(), 'INSERT INTO document_meta (document_id, source_id, source_kind) VALUES (?, ?, ?)', id, d.pays.source, d.pays.kind ?? 'payment');
  }
  if (d.final !== false) await finalizeDocument(db(), id, { actor: OWNER_ACTOR });
  return id;
}

async function imported(docType: string, date: string, name: string, before: number, vat: number, paid: 'paid' | 'unpaid', currency = 'ILS', ils?: number) {
  await run(
    db(),
    `INSERT INTO external_documents (business_id, source, original_number, doc_type, issue_date, client_name_text, currency,
       amount_before_vat_minor, vat_amount_minor, total_minor, total_ils_minor, paid_status, r2_key, sha256)
     VALUES (?, 'sumit', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'k', ?)`,
    BIZ,
    `r79-${docType}-${date}`,
    docType,
    date,
    name,
    currency,
    before,
    vat,
    before + vat,
    ils ?? (currency === 'ILS' ? before + vat : null),
    paid,
    `r79-${date}-${docType}`,
  );
}

async function expense(e: { date: string; supplier: number; category: number; currency?: string; amount: number; vat: number; ils: number | null; fxRate?: string; deductible?: number; recognized?: number; fixed: number | null; status?: string }) {
  await run(
    db(),
    `INSERT INTO expenses (business_id, supplier_id, category_id, status, document_number, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, fx_rate,
       rates_source, vat_deductible_minor, recognized_it_minor, is_fixed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    BIZ,
    e.supplier,
    e.category,
    e.status ?? 'filed',
    `r79-${e.date}`,
    e.date,
    e.currency ?? 'ILS',
    e.amount,
    e.vat,
    e.ils,
    e.fxRate ?? null,
    e.recognized === undefined ? null : 'category',
    e.deductible ?? null,
    e.recognized ?? null,
    e.fixed,
  );
}

let seeded = false;

/** Seeds the business once per test file. */
export async function seedReconciliation(): Promise<void> {
  if (seeded) return;
  seeded = true;
  await run(db(), "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (?, 'Reconcile Example Ltd', 'דוגמה', 'osek_murshe')", BIZ);
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (?, 'murshe', '2020-01-01')", BIZ);
  await run(db(), "INSERT OR IGNORE INTO users (email, role) VALUES ('owner@example.com', 'owner')");
  await run(db(), "INSERT OR IGNORE INTO user_businesses (user_id, business_id, role) SELECT u.id, b.id, 'owner' FROM users u, businesses b WHERE u.email = 'owner@example.com' AND b.id IN (1, ?)", BIZ);
  for (const t of ['QT', 'PR', '300', '400', '405', '305', '320', '330']) await run(db(), 'INSERT INTO series (id, business_id, doc_type, name_en) VALUES (?, ?, ?, ?)', `r79-${t}`, BIZ, t, t);
  const client = async (name: string) => (await run(db(), 'INSERT INTO clients (business_id, name_en) VALUES (?, ?)', BIZ, name)).lastRowId;
  const alpha = await client('Alpha Example Ltd');
  const beta = await client('Beta Example Ltd');
  const gamma = await client('Gamma Example Ltd');

  // A receipt, paid on its date.
  const r1 = await doc({ type: '400', date: '2032-02-10', client: alpha, subtotal: 1_000_000, payments: [{ on: '2032-02-10', amount: 1_000_000 }] });
  // A tax invoice, paid in part by a receipt in another month.
  const inv = await doc({ type: '305', date: '2032-03-05', client: beta, subtotal: 2_000_000, vat: 360_000, line: 'Design' });
  await doc({ type: '400', date: '2032-04-10', client: beta, subtotal: 1_000_000, payments: [{ on: '2032-04-10', amount: 1_000_000 }], pays: { source: inv, amount: 1_000_000 } });
  // An invoice/receipt paid by card.
  await doc({ type: '320', date: '2032-05-01', client: alpha, subtotal: 500_000, vat: 90_000, payments: [{ on: '2032-05-01', amount: 590_000, method: 'card' }] });
  // A pro forma, unpaid and late.
  await doc({ type: '300', date: '2032-06-01', client: gamma, subtotal: 300_000, due: '2032-06-15' });
  // A payment request in dollars at 3.70, paid in part at 3.75.
  const pr = await doc({ type: 'PR', date: '2032-06-10', client: gamma, subtotal: 100_000, currency: 'USD', fxRate: '3.700000', due: '2032-07-10' });
  await doc({ type: '400', date: '2032-07-03', client: gamma, subtotal: 40_000, currency: 'USD', ils: 148_000, payments: [{ on: '2032-07-03', amount: 40_000, ils: 150_000 }], pays: { source: pr, amount: 40_000 } });
  // A quote counts nowhere.
  await doc({ type: 'QT', date: '2032-06-20', client: gamma, subtotal: 100_000 });
  // A credit on the first receipt, with the money refunded.
  await doc({ type: '405', date: '2032-08-01', client: alpha, subtotal: -200_000, payments: [{ on: '2032-08-01', amount: -200_000 }], pays: { source: r1, amount: 200_000, kind: 'credit' } });
  // A tax invoice credited in full.
  const inv2 = await doc({ type: '305', date: '2032-09-01', client: beta, subtotal: 100_000, vat: 18_000 });
  await doc({ type: '330', date: '2032-09-15', client: beta, subtotal: -100_000, vat: -18_000, pays: { source: inv2, amount: 118_000, kind: 'credit' } });
  // A cancelled receipt and a draft.
  const cancelled = await doc({ type: '400', date: '2032-10-01', client: alpha, subtotal: 500_000, payments: [{ on: '2032-10-01', amount: 500_000 }] });
  await run(db(), "UPDATE documents SET status = 'cancelled', cancelled_at = '2032-10-02T00:00:00Z', cancel_reason = 'Typo' WHERE id = ?", cancelled);
  await doc({ type: '400', date: '2032-10-05', client: alpha, subtotal: 777_000, final: false });
  // A receipt paid in the next month, and one paid after the period.
  await doc({ type: '400', date: '2032-11-28', client: alpha, subtotal: 120_000, payments: [{ on: '2032-12-02', amount: 120_000 }] });
  await doc({ type: '400', date: '2032-12-30', client: beta, subtotal: 250_000, payments: [{ on: '2033-01-02', amount: 250_000 }] });

  // Imported documents of each kind.
  await imported('Quote', '2032-03-01', 'Old Example Client', 50_000, 0, 'unpaid');
  await imported('Payment Request', '2032-03-02', 'Waiting Example Client', 60_000, 0, 'unpaid');
  await imported('Pro Forma Invoice', '2032-03-03', 'Old Example Client', 70_000, 0, 'paid');
  await imported('Tax Invoice', '2032-03-04', 'Open Example Client', 100_000, 18_000, 'unpaid');
  await imported('Invoice/Receipt', '2032-03-05', 'Old Example Client', 200_000, 36_000, 'paid');
  await imported('Receipt', '2032-03-06', 'Old Example Client', 80_000, 0, 'paid');
  await imported('Credit', '2032-03-07', 'Old Example Client', 10_000, 1_800, 'paid');
  await imported('Receipt', '2032-03-08', 'Abroad Example Client', 10_000, 0, 'paid', 'USD', 36_500);

  // Expenses: rates applied in part, one legacy ILS row with no ILS amount stored, one in dollars.
  const cats = await all<{ id: number }>(db(), 'SELECT id FROM expense_categories WHERE fixed_asset = 0 ORDER BY id LIMIT 2');
  const supplier = async (name: string) => (await run(db(), 'INSERT INTO suppliers (business_id, name) VALUES (?, ?)', BIZ, name)).lastRowId;
  const office = await supplier('Office Example Shop');
  const cloud = await supplier('Cloud Example Inc');
  await expense({ date: '2032-02-15', supplier: office, category: cats[0]!.id, amount: 118_000, vat: 18_000, ils: 118_000, deductible: 18_000, recognized: 100_000, fixed: 1 });
  await expense({ date: '2032-05-20', supplier: cloud, category: cats[1]!.id, amount: 59_000, vat: 9_000, ils: null, deductible: 6_000, recognized: 25_000, fixed: 0, status: 'new' });
  await expense({ date: '2032-07-07', supplier: cloud, category: cats[0]!.id, currency: 'USD', amount: 20_000, vat: 0, ils: 74_000, fxRate: '3.700000', fixed: null });
  await expense({ date: '2032-07-08', supplier: cloud, category: cats[0]!.id, amount: 99_000, vat: 0, ils: 99_000, fixed: 0, status: 'not_expense' });

  // A payslip. It never enters a business figure.
  const employer = (await run(db(), "INSERT INTO employers (business_id, name) VALUES (?, 'Example Employer Ltd')", BIZ)).lastRowId;
  await run(
    db(),
    `INSERT INTO salary_slips (business_id, employer_id, period_month, status, gross_minor, income_tax_minor, national_insurance_minor, health_tax_minor, net_minor)
     VALUES (?, ?, '2032-04', 'filed', 1000000, 100000, 40000, 20000, 840000), (?, ?, '2032-02', 'filed', 500000, 50000, 20000, 10000, 420000)`,
    BIZ,
    employer,
    BIZ,
    employer,
  );
}
