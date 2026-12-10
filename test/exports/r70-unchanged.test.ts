import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../src/core/db';
import { finalizeDocument } from '../../src/core/numbering';
import type { Env } from '../../src/env';
import { sha256Hex } from '../../src/modules/expenses/files';
import { buildUnifiedFile } from '../../src/modules/exports/unified-file/build';
import { OWNER_ACTOR, db, makeDraft } from '../helpers';

/**
 * R70: recognition rates never reach the Unified File (BKMV). The bytes of a fixture are the same
 * with expenses, rates and fixed assets as without, and the hash below was taken from the build
 * before R70. A change to it means the registered file changed.
 */
const BEFORE_R70 = '97f85717e0f5c54e8e57f165ab98c9b476dcc2d5ac2d8ffb2343a3e198ff84aa';

const build = async () => {
  const r = await buildUnifiedFile({ ...env, SOFTWARE_REGISTRATION_NUMBER: '12345678', SOFTWARE_PRODUCER_VAT: '987654321' } as Env, '2027-01-05', '2027-01-05', {
    now: new Date('2026-12-15T08:30:00Z'),
    mainId: '123456789012345',
  });
  return `${r.iniText}\n${r.bkmvdata}`;
};
// The time a document was issued is the clock's, so it is blanked before hashing.
const hash = (text: string) => sha256Hex(new TextEncoder().encode(text).buffer as ArrayBuffer);

beforeAll(async () => {
  await run(db(), 'INSERT OR IGNORE INTO business_profile (id) VALUES (1)');
  await run(db(), "UPDATE business_profile SET tax_id = '123456782', name_he = 'עסק לדוגמה', address_he = 'הרצל 1 תל אביב' WHERE id = 1");
  const id = await makeDraft({ seriesId: '400', totalMinor: 100000, payments: [{ amountMinor: 100000, method: 'bank_transfer' }] });
  await run(db(), "UPDATE documents SET date = '2027-01-05' WHERE id = ?", id);
  await finalizeDocument(db(), id, { actor: OWNER_ACTOR });
});

describe('R70: the Unified File is unchanged', () => {
  it('is byte-identical with and without recognized expenses', async () => {
    const before = await build();
    await run(
      db(),
      `INSERT INTO expenses (status, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, rates_source, income_tax_bp, vat_bp, recognized_it_minor, vat_deductible_minor, vat_nondeductible_minor)
       VALUES ('filed', '2027-01-05', 'ILS', 11800, 1800, 11800, 'category', 8000, 0, 9440, 0, 1800)`,
    );
    await run(db(), "INSERT INTO fixed_assets (business_id, name, cost_ils_minor, depreciation_bp, income_tax_bp, in_service_date) VALUES (1, 'Computer', 100000, 3300, 10000, '2027-01-05')");
    await run(db(), "INSERT INTO business_tax_profile (business_id, vehicle_kind) VALUES (1, 'private_car')");
    expect(await build()).toBe(before);
  });

  it('matches the build before R70', async () => {
    expect(await hash((await build()).replace(/ 20\d{10} /, ' 000000000000 '))).toBe(BEFORE_R70);
  });
});
