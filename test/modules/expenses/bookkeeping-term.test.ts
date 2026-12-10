import { describe, expect, it } from 'vitest';

/** R70: the Hebrew word for bookkeeping. The other form is built here from its letters, so this file never holds it. */
const NOT_THIS = ['הנה', 'לת', ' ', 'חשבונות'].join('');
const files = {
  ...(import.meta.glob('../../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  ...(import.meta.glob('../../../web/src/i18n/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  ...(import.meta.glob('../../../src/modules/{expenses,reports,salary}/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
};

describe('R70: the Hebrew word for bookkeeping', () => {
  it('reads every seed and every i18n file', () => {
    expect(Object.keys(files).filter((f) => f.includes('/migrations/')).length).toBeGreaterThan(50);
    expect(Object.keys(files).filter((f) => f.includes('/i18n/')).length).toBeGreaterThan(10);
    expect(Object.values(files).join('')).toContain('ניהול חשבונות');
  });

  it('is never written the other way', () => {
    const wrong = Object.entries(files)
      .filter(([, text]) => text.includes(NOT_THIS))
      .map(([file]) => file);
    expect(wrong).toEqual([]);
  });
});
