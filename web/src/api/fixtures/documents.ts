import type { DocListItem } from '../../features/documents/api';

/** R61: a short payment-request list for VITE_MOCK=1, so the list screen renders in screenshots. Invented data. */
function doc(over: Partial<DocListItem>): DocListItem {
  return {
    id: 1,
    related: [],
    type: 'PR',
    type_name_en: 'Payment request',
    kind: 'demand',
    number: 41,
    display_number: 'PR-0041',
    status: 'final',
    state: 'open',
    date: '2026-09-02',
    due_date: '2026-09-16',
    client_id: 1,
    client_name_en: 'Acme Ltd',
    client_name_he: null,
    currency: 'ILS',
    total_minor: 300000,
    total_ils_minor: null,
    fx_rate: null,
    fx_rate_date: null,
    fx_source: null,
    remaining_minor: 300000,
    paid_minor: 0,
    overdue: true,
    notes: null,
    payment_instructions: null,
    payment_method_ids: null,
    lang_variant: 'en',
    cancel_reason: null,
    hash: null,
    ...over,
  };
}

export const documentsFixture = () => ({
  items: [
    doc({}),
    doc({ id: 2, number: 44, display_number: 'PR-0044', client_name_en: 'Northwind Inc', currency: 'USD', total_minor: 65000, total_ils_minor: 242000, remaining_minor: 65000, date: '2026-09-10', due_date: '2026-09-24' }),
    doc({ id: 3, number: 47, display_number: 'PR-0047', client_name_en: 'Beta Studio', total_minor: 180000, remaining_minor: 180000, date: '2026-09-25', due_date: '2026-10-25', overdue: false }),
    doc({ id: 4, number: null, display_number: null, status: 'draft', state: 'draft', client_name_en: 'Gamma Labs', total_minor: 95000, remaining_minor: null, date: '2026-09-27', due_date: null, overdue: false }),
  ],
  summary: { overdue: { ILS: 300000, USD: 65000 }, due_soon: { ILS: 180000 }, open: { ILS: 480000, USD: 65000 } },
});
