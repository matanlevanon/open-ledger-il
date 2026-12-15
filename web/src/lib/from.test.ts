import { describe, expect, it } from 'vitest';
import { FINANCY_DASHBOARD_PATH, safeFrom, withFrom } from './from';

describe('R81: the page a Back link returns to', () => {
  it('an outside from value is ignored', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example/expenses/bank',
      '/\\evil.example',
      '/\t/evil.example',
      '\\\\evil.example',
      'javascript:alert(1)',
      '/settings',
      '/expenses/bank/../../settings',
      'expenses/bank',
      `/expenses/bank?q=${'a'.repeat(500)}`,
      '',
      null,
    ]) {
      expect(safeFrom(bad), String(bad)).toBeNull();
      expect(withFrom('/income/documents/1', bad)).toBe('/income/documents/1');
    }
  });

  it('keeps a page it knows, with its filters, through one more page', () => {
    const bank = withFrom('/expenses/bank?status=unmatched', FINANCY_DASHBOARD_PATH);
    const doc = withFrom('/income/documents/1', bank);
    const back = safeFrom(new URL(doc, 'https://x.example').searchParams.get('from'))!;
    expect(back).toBe(bank);
    expect(safeFrom(new URL(back, 'https://x.example').searchParams.get('from'))).toBe(FINANCY_DASHBOARD_PATH);
  });
});
