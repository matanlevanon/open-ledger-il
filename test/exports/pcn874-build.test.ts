import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../src/core/db';
import { finalizeDocument } from '../../src/core/numbering';
import { createApp } from '../../src/index';
import { createExportsModule } from '../../src/modules/exports';
import { buildPcn874, pcn874Closing, pcn874Header, pcn874Row, pcn874Totals, shekels, type Pcn874Row } from '../../src/modules/exports/pcn874/build';
import type { Env } from '../../src/env';
import { OWNER_ACTOR, db } from '../helpers';

/** R73 task 4: the Tax Authority's 874 layout (specs/law/IncomeTax_IncomeTaxSoftwareHousesInfo_874-eng.pdf). */
const VAT = '514713288';
const build = (month: string, biz = 2) => buildPcn874({ ...env } as Env, month, biz, { createdOn: '2026-12-11' });
const lines = (text: string) => text.split('\r\n').slice(0, -1);

async function client(nameEn: string, vat: string | null, foreign = 0): Promise<number> {
  return (await run(db(), 'INSERT INTO clients (business_id, name_en, vat_number, foreign_resident) VALUES (2, ?, ?, ?)', nameEn, vat, foreign)).lastRowId;
}

async function sale(type: string, date: string, clientId: number | null, beforeVat: number, vat: number, biz = 2): Promise<number> {
  const { lastRowId } = await run(
    db(),
    `INSERT INTO documents (business_id, type, series_id, date, currency, subtotal_minor, vat_amount_minor, total_minor, client_id) VALUES (?, ?, ?, ?, 'ILS', ?, ?, ?, ?)`,
    biz,
    type,
    `p${biz}-${type}`,
    date,
    beforeVat,
    vat,
    beforeVat + vat,
    clientId,
  );
  await run(db(), "INSERT INTO document_lines (document_id, position, description_en, unit_price_minor, line_total_minor) VALUES (?, 1, 'Work', ?, ?)", lastRowId, beforeVat, beforeVat);
  await finalizeDocument(db(), lastRowId, { actor: OWNER_ACTOR });
  return lastRowId;
}

interface Input {
  date?: string;
  number?: string | null;
  gross: number;
  vat: number;
  deducted: number;
  allocation?: string;
  category?: number;
  supplier?: number;
  status?: string;
}
const supplier = async (name: string, taxId: string | null, country = 'IL') =>
  (await run(db(), 'INSERT INTO suppliers (business_id, name, tax_id, country) VALUES (2, ?, ?, ?)', name, taxId, country)).lastRowId;
async function input(i: Input) {
  await run(
    db(),
    `INSERT INTO expenses (business_id, supplier_id, category_id, status, document_number, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, allocation_number, rates_source, vat_deductible_minor, recognized_it_minor)
     VALUES (2, ?, ?, ?, ?, ?, 'ILS', ?, ?, ?, ?, 'category', ?, 0)`,
    i.supplier ?? supplierId,
    i.category ?? null,
    i.status ?? 'filed',
    i.number === undefined ? 'A-77/1' : i.number,
    i.date ?? '2026-10-12',
    i.gross,
    i.vat,
    i.gross,
    i.allocation ?? null,
    i.deducted,
  );
}

let supplierId = 0;
let acme = 0;

beforeAll(async () => {
  await run(db(), "INSERT INTO businesses (id, name_en, entity_type, tax_id) VALUES (2, 'Murshe', 'osek_murshe', ?)", VAT);
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (2, 'patur', '2020-01-01'), (2, 'murshe', '2026-09-10')");
  for (const t of ['305', '330', '400']) await run(db(), 'INSERT INTO series (id, business_id, doc_type, name_en) VALUES (?, 2, ?, ?)', `p2-${t}`, t, t);
  acme = await client('Acme', '516179157');
  const abroad = await client('Abroad Inc', null, 1);
  const walkIn = await client('Walk in', null);
  supplierId = await supplier('Office Shop', '515555555');
  const asset = (await first<{ id: number }>(db(), 'SELECT id FROM expense_categories WHERE fixed_asset = 1 ORDER BY id LIMIT 1'))!.id;

  const invoice = await sale('305', '2026-10-05', acme, 1_000_050, 180_009);
  await run(
    db(),
    "INSERT INTO ita_allocations (document_id, invoice_id, environment, status, confirmation_number, short_number) VALUES (?, 'i-1', 'sandbox', 'approved', '9000000123456789', '123456789')",
    invoice,
  );
  await sale('305', '2026-10-06', abroad, 500_000, 0);
  await sale('305', '2026-10-07', walkIn, 20_000, 3_600);
  await sale('305', '2026-10-08', null, 20_000, 3_600);
  await sale('330', '2026-10-20', acme, -100_000, -18_000);
  // A receipt is not a sale in this file.
  await sale('400', '2026-10-21', acme, 10_000, 0);

  await input({ gross: 118_000, vat: 18_000, deducted: 18_000, allocation: '12345678901' });
  await input({ date: '2026-10-13', number: '2', gross: 118_000, vat: 18_000, deducted: 12_000 });
  await input({ date: '2026-10-14', number: '3', gross: 236_000, vat: 36_000, deducted: 36_000, category: asset });
  await input({ date: '2026-10-15', number: '4', gross: -59_000, vat: -9_000, deducted: -9_000 });
  // Not in the file: a new expense, and one with no VAT deducted.
  await input({ date: '2026-10-16', number: '5', gross: 118_000, vat: 18_000, deducted: 18_000, status: 'new' });
  await input({ date: '2026-10-17', number: '6', gross: 118_000, vat: 18_000, deducted: 0 });
});

const ROW: Pcn874Row = { entry: 'S', party: VAT, date: '2026-10-05', group: '0000', reference: 42, vat: 900, beforeVat: 5000, allocation: null };

describe('pcn874 layout', () => {
  it('pcn874 header is 131 characters', () => {
    expect(pcn874Header(VAT, '2026-10', '2026-12-11', pcn874Totals([ROW]))).toHaveLength(131);
  });

  it('pcn874 transaction row is 60 characters', () => {
    expect(pcn874Row(ROW)).toBe('S51471328820261005' + '0000' + '000000042' + '000000900' + '+' + '0000005000' + '000000000');
    expect(pcn874Row(ROW)).toHaveLength(60);
  });

  it('pcn874 closing row is X and the VAT number', () => {
    expect(pcn874Closing(VAT)).toBe(`X${VAT}`);
  });

  it('amounts are whole shekels', () => {
    expect([shekels(49), shekels(50), shekels(149), shekels(-50), shekels(-149), shekels(0)]).toEqual([0, 1, 1, -1, -1, 0]);
  });

  it('credit rows carry minus', () => {
    expect(pcn874Row({ ...ROW, vat: -180, beforeVat: -1000 }).slice(31, 51)).toBe('000000180-0000001000');
  });

  it('keeps the rightmost 9 digits of a long reference and allocation number', () => {
    const line = pcn874Row({ ...ROW, reference: 'INV-12345678901', allocation: '9000000123456789' });
    expect(line.slice(22, 31)).toBe('345678901');
    expect(line.slice(-9)).toBe('123456789');
  });
});

describe('pcn874 for a month', () => {
  it('matches the spec byte for byte', async () => {
    const { text } = await build('2026-10');
    expect(text).toBe(
      [
        `O${VAT}202610120261211+00000009401+000001692+00000000000+000000000000000004+00000005000+000000210+000000360000000004+00000001122`,
        'S51617915720261005000000000000100000' + '1800+0000010001123456789',
        'Y99999999920261006000000000000200000' + '0000+0000005000000000000',
        'S51617915720261020000000000000100000' + '0180-0000001000000000000',
        'L00000000020261031000000000000200000' + '0072+0000000400000000000',
        'T51555555520261012000000000077100000' + '0180+0000001000345678901',
        'T51555555520261013000000000000200000' + '0120+0000001000000000000',
        'T51555555520261014000000000000300000' + '0360+0000002000000000000',
        'T51555555520261015000000000000400000' + '0090-0000000500000000000',
        `X${VAT}`,
        '',
      ].join('\r\n'),
    );
    expect(lines(text).map((l) => l.length)).toEqual([131, 60, 60, 60, 60, 60, 60, 60, 60, 10]);
  });

  it('partial input VAT uses the deducted amount', async () => {
    const row = lines((await build('2026-10')).text).find((l) => l.startsWith('T') && l.includes('20261013'))!;
    expect(row.slice(31, 40)).toBe('000000120');
    expect(row.slice(41, 51)).toBe('0000001000');
  });

  it('equipment inputs go to header field 13', async () => {
    const { report } = await build('2026-10');
    expect(report.totals).toMatchObject({ otherInputVat: 210, equipmentInputVat: 360 });
  });

  it('unidentified sales aggregate into one L row', async () => {
    const rows = lines((await build('2026-10')).text).filter((l) => l.startsWith('L'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.slice(1, 31)).toBe('000000000' + '20261031' + '0000' + '000000002');
  });

  it('header totals equal the rows', async () => {
    const { text } = await build('2026-10');
    const [header, ...rest] = lines(text) as [string, ...string[]];
    let sales = 0;
    let salesVat = 0;
    let zero = 0;
    let inputVat = 0;
    for (const l of rest.slice(0, -1)) {
      const sign = l[40] === '-' ? -1 : 1;
      const vat = sign * Number(l.slice(31, 40));
      const before = sign * Number(l.slice(41, 51));
      if (l[0] === 'T') inputVat += vat;
      else if (l[0] === 'Y') zero += before;
      else [sales, salesVat] = [sales + before, salesVat + vat];
    }
    const num = (at: number, width: number) => Number(header.slice(at, at + width));
    expect(num(25, 12)).toBe(sales);
    expect(num(37, 10)).toBe(salesVat);
    expect(num(78, 12)).toBe(zero);
    expect(num(90, 10) + num(100, 10)).toBe(inputVat);
    expect(num(119, 12)).toBe(salesVat - inputVat);
  });

  it('says which expenses are not filed yet', async () => {
    expect((await build('2026-10')).report.warnings).toContain('1 expense(s) in this month are not filed yet. They are not in the file.');
  });

  it('an input with no supplier VAT number or no document number is left out and listed', async () => {
    await input({ date: '2026-11-02', number: null, gross: 118_000, vat: 18_000, deducted: 18_000 });
    await input({ date: '2026-11-03', supplier: await supplier('No number', null), gross: 118_000, vat: 18_000, deducted: 18_000 });
    await input({ date: '2026-11-04', supplier: await supplier('Abroad', null, 'US'), gross: 118_000, vat: 18_000, deducted: 18_000 });
    const { text, report } = await build('2026-11');
    expect(lines(text)).toHaveLength(2);
    expect(report.errors).toHaveLength(2);
    expect(report.errors[0]).toContain('no document number');
    expect(report.errors[1]).toContain('no supplier VAT number');
  });

  it('a sale above 5,000 ILS with no customer VAT number is an error, and a bad check digit a warning', async () => {
    await sale('305', '2026-11-05', null, 500_100, 90_018);
    await sale('305', '2026-11-06', await client('Typo', '514713289'), 10_000, 1_800);
    const { report } = await build('2026-11');
    expect(report.errors.some((e) => e.includes('above 5000 ILS'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('514713289 fails the check digit'))).toBe(true);
  });

  it('a month with nothing in it is a header and a closing row', async () => {
    expect(lines((await build('2026-12')).text).map((l) => l[0])).toEqual(['O', 'X']);
  });

  it('patur business is refused', async () => {
    await expect(build('2026-10', 1)).rejects.toThrow('files no PCN874');
  });

  it('a month before the switch is refused, and the month of the switch starts on its date', async () => {
    await expect(build('2026-08')).rejects.toThrow('2026-09-10');
    expect((await build('2026-09')).report.from).toBe('2026-09-10');
  });

  it('downloads as PCN874.TXT', async () => {
    await run(db(), "INSERT INTO users (email, role) VALUES ('p874@example.com', 'owner') ON CONFLICT DO NOTHING");
    await run(db(), "INSERT INTO user_businesses (user_id, business_id, role) SELECT id, 2, 'owner' FROM users WHERE email = 'p874@example.com'");
    const res = await createApp({ modules: [createExportsModule()] }).request('/api/exports/pcn874?month=2026-10', { headers: { 'X-Business-Id': '2' } }, { ...env, DEV_AUTH_EMAIL: 'p874@example.com' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('PCN874.TXT');
  });
});
