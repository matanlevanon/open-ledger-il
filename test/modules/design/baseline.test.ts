import { describe, expect, it } from 'vitest';
import { contractCases, documentCases, documentHtml } from '../../fixtures/design/baseline-cases';
import baseline from '../../fixtures/design/baseline.json';

async function sha(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** R50 task 1: no design means today's look. The HTML is identical to the pre-R50 renderer, to the byte. */
describe('R50 default rendering is byte-identical to before designs', () => {
  const expected = baseline as Record<string, string>;

  it('covers every document type, variant, language and status, and the seeded contracts', () => {
    expect(Object.keys(expected).length).toBe(documentCases().length + contractCases().length);
  });

  it('documents render the same bytes with no design', async () => {
    const changed: string[] = [];
    for (const c of documentCases()) if ((await sha(documentHtml(c))) !== expected[`doc:${c.name}`]) changed.push(c.name);
    expect(changed).toEqual([]);
  });

  it('contracts render the same bytes with no design', async () => {
    const changed: string[] = [];
    for (const c of contractCases()) if ((await sha(c.html())) !== expected[`contract:${c.name}`]) changed.push(c.name);
    expect(changed).toEqual([]);
  });
});
