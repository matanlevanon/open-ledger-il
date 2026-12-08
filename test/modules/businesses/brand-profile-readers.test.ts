import { describe, expect, it } from 'vitest';

/**
 * R56 task 1: every printed or sent item reads brand-level values through `brandProfile`
 * (src/modules/businesses/brand-profile.ts). This scan fails when other code names a brand-level
 * column of the business or of a brand, or a settings key that moved to the brand.
 */

const SOURCES = import.meta.glob('../../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const BRAND_LEVEL = [
  /\bsignature_r2_key\b/,
  /\bbank_details\b/,
  /\bpayment_link_(stripe|paypal)\b/,
  /\bsending\.(cc_emails|stripe_payment_link|paypal_payment_link)\b/,
  /\b(sender_name|sender_email|bcc_emails|text_whatsapp|text_(document|reminder|contract)_email)\b/,
  /\bbusinessReplyTo\b/,
  /FROM businesses\b[^`'"]*\b(payment_instructions|payment_method_ids|signature_r2_key)\b/,
  /\b(payment_instructions|payment_method_ids)\b[^`'"]*FROM businesses\b/,
];

/** Files allowed to name these, and why. */
const ALLOWED: Record<string, string> = {
  'src/modules/businesses/brand-profile.ts': 'the one place brand values resolve and are written',
  'src/modules/ops/settings-service.ts': 'Settings > Business keeps its form fields, read and written through brand-profile',
  'src/modules/businesses/brand-copy.ts': 'R57 Copy from another brand: copies brand-level values between brands, never resolves them for print',
  'src/modules/ops/routes.ts': 'serves the signature image named by getBusinessProfile, which reads the brand',
};

/** Words the scan must not trip on: the Resend API field, which is a request key and not a column. */
const IGNORE = [/\breply_to: email\.replyTo\b/];

describe('R56 brand-level values are read in one place', () => {
  it('the scan sees the source tree', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(Object.keys(SOURCES).some((f) => f.endsWith('businesses/brand-profile.ts'))).toBe(true);
  });

  it('no code outside brandProfile names a brand-level value', () => {
    const found: string[] = [];
    for (const [path, src] of Object.entries(SOURCES)) {
      const file = path.replace(/^(\.\.\/)+/, '');
      if (ALLOWED[file]) continue;
      src.split('\n').forEach((line, i) => {
        const clean = IGNORE.reduce((l, re) => l.replace(re, ''), line);
        if (BRAND_LEVEL.some((re) => re.test(clean))) found.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(found).toEqual([]);
  });
});
