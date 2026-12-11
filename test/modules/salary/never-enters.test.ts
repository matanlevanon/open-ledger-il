import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, run } from '../../../src/core/db';
import type { Env } from '../../../src/env';
import { finalizeDocument } from '../../../src/core/numbering';
import { verifyChain } from '../../../src/core/hashchain';
import { ceilingMeter } from '../../../src/modules/ceiling/meter';
import { turnoverIls } from '../../../src/modules/dashboard';
import { buildPcn874 } from '../../../src/modules/exports/pcn874/build';
import { buildUnifiedFile } from '../../../src/modules/exports/unified-file/build';
import { vatDueIn } from '../../../src/modules/vat-report/source';
import { advanceBaseReport } from '../../../src/modules/reports/advance-base';
import { yearComparison } from '../../../src/modules/reports/aggregates';
import { REPORT_IDS, runReport } from '../../../src/modules/reports/catalog';
import { profitLossReport } from '../../../src/modules/reports/profit-loss';
import { OWNER_ACTOR, db, makeDraft } from '../../helpers';

/** R70 task 8b: salary is not business income. Every figure below is the same with payslips as without. */
const FROM = '2027-01-01';
const TO = '2027-01-31';

/** The answer, or why there is none, so a builder that refuses is compared too. */
const answer = async (fn: () => Promise<unknown>) => JSON.stringify(await fn().catch((e: Error) => `refused: ${e.message}`));

const FIGURES: Record<string, () => Promise<unknown>> = {
  'issued documents': () => all(db(), 'SELECT id, type, number, total_minor, hash FROM documents ORDER BY id'),
  'the hash chain': () => verifyChain(db()),
  PCN874: () => buildPcn874({ ...env } as Env, FROM.slice(0, 7), 1),
  'the Unified File': async () => {
    const r = await buildUnifiedFile({ ...env, SOFTWARE_REGISTRATION_NUMBER: '12345678', SOFTWARE_PRODUCER_VAT: '987654321' } as Env, FROM, TO, { now: new Date('2027-02-01T08:30:00Z'), mainId: '123456789012345' });
    return r.iniText + r.bkmvdata;
  },
  'the VAT due': () => vatDueIn(db(), { from: FROM, to: TO }, 1),
  'the osek patur ceiling': async () => [await ceilingMeter(db(), TO, 1), await turnoverIls(db(), FROM, TO, 1)],
  'the advance payment base': () => advanceBaseReport(db(), FROM, TO, 1),
  'profit and loss': () => profitLossReport(db(), FROM, TO, 1),
  'the year comparison': () => yearComparison(db(), TO, 1),
};

const before: Record<string, string> = {};
const reportsBefore: Record<string, string> = {};
const report = (id: string) => answer(() => runReport(db(), id, { from: FROM, to: TO, today: TO, filters: {}, businessId: 1 }));

beforeAll(async () => {
  await run(db(), 'INSERT OR IGNORE INTO business_profile (id) VALUES (1)');
  await run(db(), "UPDATE business_profile SET tax_id = '123456782', name_he = 'עסק לדוגמה', address_he = 'הרצל 1 תל אביב' WHERE id = 1");
  const id = await makeDraft({ seriesId: '400', totalMinor: 100000, payments: [{ amountMinor: 100000, method: 'bank_transfer' }] });
  await run(db(), "UPDATE documents SET date = '2027-01-05' WHERE id = ?", id);
  await finalizeDocument(db(), id, { actor: OWNER_ACTOR });
  for (const [name, fn] of Object.entries(FIGURES)) before[name] = await answer(fn);
  for (const id of REPORT_IDS) reportsBefore[id] = await report(id);
  const { lastRowId } = await run(db(), "INSERT INTO employers (business_id, name) VALUES (1, 'Orchid Example Ltd')");
  await run(
    db(),
    "INSERT INTO salary_slips (business_id, employer_id, period_month, status, gross_minor, taxable_minor, income_tax_minor, net_minor) VALUES (1, ?, '2027-01', 'filed', 987654321, 987654321, 1, 987654320)",
    lastRowId,
  );
  await run(db(), "INSERT INTO salary_annual_106 (business_id, employer_id, year, status, gross_minor, taxable_minor) VALUES (1, ?, 2027, 'filed', 987654321, 987654321)", lastRowId);
});

describe('R70: salary never enters', () => {
  for (const name of Object.keys(FIGURES)) {
    it(name, async () => {
      expect(await answer(FIGURES[name]!)).toBe(before[name]);
    });
  }

  it('the figures were real: a document is in them', () => {
    expect(before['issued documents']).toContain('100000');
    expect(before['the osek patur ceiling']).toContain('100000');
    expect(before['the Unified File']).not.toContain('refused');
  });

  it('any report of the catalog', async () => {
    expect(REPORT_IDS.length).toBeGreaterThan(5);
    expect(REPORT_IDS.filter((id) => /salar|payslip|employer/i.test(id))).toEqual([]);
    for (const id of REPORT_IDS) expect(await report(id), id).toBe(reportsBefore[id]);
  });
});

/**
 * R76 narrows R70: business figures never include payslips. `salary_slips` is read by the
 * dashboard Salary card and, in reports, only by `reports/salary-income.ts`, which the Income
 * report and Income by payment method call when the user ticks Include payslips.
 */
const OPT_IN = ['modules/reports/salary-income.ts'];
/** The reports files that show the opt-in section. They never name a salary table. */
const OPT_IN_SCREENS = ['modules/reports/catalog.ts', 'modules/reports/exporters.ts', 'modules/reports/income.ts', 'modules/reports/routes.ts'];

describe('R70: no report reads salary_slips', () => {
  const sources = import.meta.glob('../../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const readers = Object.entries(sources)
    .filter(([, text]) => /salary_slips|salary_annual_106|salary_files|\bemployers\b|modules\/salary|\.\/salary/.test(text))
    .map(([file]) => file.replace('../../../src/', ''))
    .sort();

  it('only the salary screen, the dashboard, the API, the demo sample and the backup know it', () => {
    expect(readers).toEqual(
      [
        'modules/api/openapi.ts',
        'modules/api/queries.ts',
        'modules/api/routes.ts',
        'modules/dashboard/index.ts',
        'modules/demo/sample.ts',
        'modules/index.ts',
        'modules/mcp/tools.ts',
        'modules/ops/backup.ts',
        ...OPT_IN_SCREENS,
        ...OPT_IN,
        'modules/salary/extractor.ts',
        'modules/salary/fakes.ts',
        'modules/salary/index.ts',
        'modules/salary/routes.ts',
        'modules/salary/service.ts',
        'modules/salary/types.ts',
      ]
        .filter((f) => readers.includes(f))
        .sort(),
    );
  });

  it('in reports, only salary-income.ts names a salary table, and only the reports routes call it', () => {
    const reports = Object.keys(sources).map((f) => f.replace('../../../src/', '')).filter((f) => f.startsWith('modules/reports/'));
    expect(reports.filter((f) => /salary_slips|salary_annual_106|salary_files|\bemployers\b/.test(sources[`../../../src/${f}`]!))).toEqual(OPT_IN);
    const callers = reports.filter((f) => /import \{[^}]*\b(payslipSection|payslipOptions)\b[^}]*\} from '\.\/salary-income'/.test(sources[`../../../src/${f}`]!));
    expect(callers).toEqual(['modules/reports/routes.ts']);
  });

  it('no report, export, pack or business export file names it', () => {
    const optIn = new Set([...OPT_IN, ...OPT_IN_SCREENS].map((f) => `../../../src/${f}`));
    const closed = Object.keys(sources).filter((f) => /modules\/(reports|exports|business-export|ceiling|legal-mode|documents)\//.test(f) && !optIn.has(f));
    expect(closed.length).toBeGreaterThan(20);
    expect(closed.filter((f) => /salar|payslip|\bemployers\b/i.test(sources[f]!))).toEqual([]);
  });
});
