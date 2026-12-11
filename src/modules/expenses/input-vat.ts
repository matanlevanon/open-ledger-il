import { convert } from '../../core/money';

/**
 * The input VAT the business deducts on one expense, in ILS. One rule for the VAT due, the periodic
 * report and PCN874: the deductible VAT stored since R70, or a legacy expense's yes/no flag.
 */
export interface InputVatRow {
  amount_minor: number;
  amount_ils_minor: number | null;
  vat_amount_minor: number;
  currency: string;
  fx_rate: string | null;
  deductible: number | null;
  input_vat_reclaimable: number;
  fixed_asset: number;
}

/** The columns of InputVatRow over `expenses e`. `fixed_asset` is 1 for an expense whose category is a fixed asset (R70). */
export const INPUT_VAT_COLUMNS = `e.amount_minor, e.amount_ils_minor, e.vat_amount_minor, e.currency, e.fx_rate, e.input_vat_reclaimable,
            CASE WHEN e.rates_source IN ('category', 'manual') THEN COALESCE(e.vat_deductible_minor, 0) END AS deductible,
            COALESCE((SELECT bc.fixed_asset FROM business_expense_categories bc JOIN expense_categories k ON k.key = bc.category_key WHERE k.id = e.category_id AND bc.business_id = e.business_id),
                     (SELECT c.fixed_asset FROM expense_categories c WHERE c.id = e.category_id), 0) AS fixed_asset`;

export function inputVatIlsMinor(e: InputVatRow): number {
  if (e.deductible !== null) return e.deductible;
  if (e.input_vat_reclaimable !== 1) return 0;
  if (e.currency === 'ILS') return e.vat_amount_minor;
  return e.fx_rate ? convert(e.vat_amount_minor, e.fx_rate) : 0;
}
