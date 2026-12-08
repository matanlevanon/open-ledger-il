import { describe, expect, it } from 'vitest';
import type { Env } from '../../../src/env';
import {
  codePageHtml,
  gatePageHtml,
  messagePageHtml,
  misconfiguredPageHtml,
  preparingPageHtml,
  privacyPageHtml,
} from '../../../src/modules/demo/pages';

/**
 * R63 Part E: the demo pages wear the Open Ledger brand. Every colour sits in the one :root block,
 * and the fonts load from this Worker's own /fonts path, never from an outside host.
 */
const env = { DEMO_SENDER_NAME: 'Sample Business Ltd' } as unknown as Env;

const pages: Array<[string, string]> = [
  ['gate en', gatePageHtml(env, 'en')],
  ['gate he', gatePageHtml(env, 'he', { error: 'Check the form.' })],
  ['code en', codePageHtml('en', 'you@example.com', 'Wrong code')],
  ['code he', codePageHtml('he', 'you@example.com')],
  ['message', messagePageHtml('en', 'Done', 'All set.')],
  ['privacy', privacyPageHtml(env, 'he')],
  ['preparing', preparingPageHtml('en')],
  ['misconfigured', misconfiguredPageHtml()],
];

describe('R63 demo pages in the Open Ledger brand', () => {
  it.each(pages)('%s: no hex colour outside the :root block', (_name, html) => {
    const roots = html.match(/:root\{[^}]*\}/g) ?? [];
    expect(roots).toHaveLength(1);
    const outside = html.replace(roots[0]!, '');
    expect(outside.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it.each(pages)('%s: fonts load from the Worker, not an outside host', (_name, html) => {
    const urls = [...html.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!.replace(/['"]/g, ''));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u.startsWith('/fonts/')).toBe(true);
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|https?:\/\/[^"')\s]*\.woff2/);
    expect(html).toMatch(/font:16px\/1\.55 Inter,Heebo,system-ui/);
  });

  it('the gate keeps its form, consent, privacy link and language switch, with a teal sign-in button and the navy panel', () => {
    const html = gatePageHtml(env, 'en');
    expect(html).toContain('action="/api/demo/enter"');
    expect(html).toContain('name="consent"');
    expect(html).toContain('href="/privacy?lang=en"');
    expect(html).toContain('href="/?lang=he"');
    expect(html).toContain('<button class="btn-accent" type="submit">Enter the demo</button>');
    expect(html).toContain('<aside class="panel"');
    expect(html).toContain('src="/demo/dashboard.webp"');
    expect(html).toContain('src="/demo/open-ledger-symbol.svg"');
    expect(html).toContain('<main class="split">');
    const he = gatePageHtml(env, 'he');
    expect(he).toContain('dir="rtl"');
    expect(he).toContain('src="/demo/dashboard-he.webp"');
  });

  it('the code page marks a wrong code on the field', () => {
    const html = codePageHtml('en', 'you@example.com', 'Wrong code');
    expect(html).toContain('aria-invalid="true" aria-describedby="code-err"');
    expect(html).toContain('id="code-err" role="alert"');
    expect(codePageHtml('en', 'you@example.com')).not.toContain('aria-invalid="true"');
  });
});
