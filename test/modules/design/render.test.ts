import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { type RenderDesign, documentDesignCss, loadRenderDesign, prepareDesign } from '../../../src/modules/design/render';
import { type DesignSpec, defaultSpec } from '../../../src/modules/design/schema';
import { FakePdfEngine } from '../../../src/modules/pdf/engine';
import { renderDocument } from '../../../src/modules/pdf/render';
import { pdfForSend, renderAndStore } from '../../../src/modules/pdf/store';
import { insertClient, insertDocument } from '../../fixtures/pdf/db';
import { sampleRenderDocument } from '../../fixtures/pdf/sample';
import { OWNER_ACTOR, db, makeSeries } from '../../helpers';
import { api } from './helpers';

/** R50 task 3: rendering with a design. */

function design(spec: Partial<DesignSpec> = {}, id = 900): RenderDesign {
  return {
    id,
    hash: 'a'.repeat(64),
    spec: { ...defaultSpec(), ...spec },
    fontCss: '',
    headingStack: "'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif",
    bodyStack: "'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif",
    firstImage: null,
    restImage: null,
  };
}

/** A spread of designs: every enum value appears at least once. */
const VARIANTS: Partial<DesignSpec>[] = [
  {},
  { table: 'striped', totals: 'filled', header: { logo: 'left', logoSize: 'L', details: 'block', tagline: false }, headings: { uppercase: true, letterSpacing: 'wider', size: 'L' } },
  { table: 'minimal', header: { logo: 'center', logoSize: 'S', details: 'line', tagline: true }, headings: { uppercase: false, letterSpacing: 'wide', size: 'S' }, margins: 'wide' },
  { background: { kind: 'fill', fill: '#f6f1ea', panel: '#ffffff', first: null, rest: null }, footer: { en: 'Studio line', he: 'שורת סטודיו' } },
  { background: { kind: 'panel', fill: '#e9e4dc', panel: '#ffffff', first: null, rest: null } },
  { background: { kind: 'images', fill: '#ffffff', panel: '#ffffff', first: null, rest: null }, fonts: { heading: { family: 'bodoni-moda', weight: 'regular' }, body: { family: 'heebo', weight: 'light' } } },
];

const LOCKED = ['class="doc-title"', 'class="copy-date"', 'class="allocation"', 'class="signature-block"', 'class="computerized"', 'class="badge"', 'class="ltr-nums"'];

describe('R50 locked elements', () => {
  it('stay in the HTML in every design, and the design CSS never hides or shrinks them', () => {
    for (const v of VARIANTS) {
      const d = design(v);
      for (const doc of [
        sampleRenderDocument({ type: '305', kind: 'invoice', allocationNumber: '123456789', signed: true, design: d }),
        sampleRenderDocument({ type: '320', kind: 'invoice_receipt', allocationNumber: '987654321', signed: true, langVariant: 'bilingual', design: d }),
      ]) {
        for (const variant of ['client', 'filed'] as const) {
          const html = renderDocument(doc, variant);
          for (const cls of LOCKED.filter((c) => c !== 'class="ltr-nums"')) expect(html, `${cls} ${JSON.stringify(v)}`).toContain(cls);
        }
      }
      const proforma = renderDocument(sampleRenderDocument({ type: '300', design: d }), 'client');
      expect(proforma).toContain('class="print-note"');

      const css = documentDesignCss(d);
      const hidden = [...css.matchAll(/([^{}]+)\{[^}]*display:\s*none/g)].map((m) => m[1]!.trim());
      expect(hidden.every((sel) => sel === '.tagline')).toBe(true);
      expect(css).not.toMatch(/visibility|opacity|position:\s*(absolute|fixed)/);
      for (const m of css.matchAll(/font-size:\s*([\d.]+)pt/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(8);
    }
  });

  it('escapes the free footer line', () => {
    const html = renderDocument(sampleRenderDocument({ design: design({ footer: { en: '<b>Studio</b> & "co"', he: '' } }) }), 'client');
    expect(html).toContain('<div class="design-footer" dir="auto">&lt;b&gt;Studio&lt;/b&gt; &amp; &quot;co&quot;</div>');
    expect(html).not.toContain('<b>Studio</b>');
  });
});

describe('R50 fonts and pages', () => {
  it('Hebrew and English sections both use the chosen fonts, with the Hebrew pair after a Latin face', async () => {
    const spec = { ...defaultSpec(), fonts: { heading: { family: 'playfair-display', weight: 'bold' as const }, body: { family: 'heebo', weight: 'light' as const } } };
    const d = await prepareDesign(env.DB, env.FILES, 1, { id: 901, hash: 'b'.repeat(64), spec });
    for (const doc of [sampleRenderDocument({ design: d }), sampleRenderDocument({ langVariant: 'bilingual', design: d })]) {
      const html = renderDocument(doc, 'client');
      expect(html).toContain("body { font-family: 'od-heebo', 'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif; font-weight: 300;");
      expect(html).toContain("font-family: 'od-playfair-display', 'od-frank-ruhl-libre', 'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif; font-weight: 700;");
    }
  });

  it('puts the first background image on page 1 and the other on the rest', async () => {
    const png = (n: number) => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, n]);
    const refs = [];
    for (const n of [1, 2]) {
      const bytes = png(n);
      const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
      await env.FILES.put(`design/images/${sha}.png`, bytes);
      refs.push({ sha256: sha, type: 'image/png' as const });
    }
    const spec = { ...defaultSpec(), background: { kind: 'images' as const, fill: '#ffffff', panel: '#ffffff', first: refs[0]!, rest: refs[1]! } };
    const d = await prepareDesign(env.DB, env.FILES, 1, { id: 902, hash: 'c'.repeat(64), spec });
    const css = documentDesignCss(d);
    expect(css).toContain(`@page { background: url("${d.restImage}") 0 0 / 100% 100% no-repeat; }`);
    expect(css).toContain(`@page :first { background: url("${d.firstImage}") 0 0 / 100% 100% no-repeat; }`);
    expect(d.firstImage).not.toBe(d.restImage);
  });
});

describe('R50 each group renders with its own design', () => {
  it('quotes, requests and tax documents each take their group design', async () => {
    const ids: Record<string, number> = {};
    for (const [group, accent] of [['quotes', '#111111'], ['requests', '#222222'], ['tax', '#333333'], ['contracts', '#444444']] as const) {
      ids[group] = (await api('POST', '/', { name: `Group ${group}`, spec: { ...defaultSpec(), colors: { ...defaultSpec().colors, accent } } })).body.id;
    }
    await api('PUT', '/assignments', { groups: ids });
    for (const [group, accent] of [['quotes', '#111111'], ['requests', '#222222'], ['tax', '#333333'], ['contracts', '#444444']] as const) {
      const d = await loadRenderDesign(env.DB, env.FILES, 1, group);
      expect(d?.id).toBe(ids[group]);
      expect(documentDesignCss(d!)).toContain(`.badge, .badge .icon { color: ${accent}; }`);
    }
    await api('PUT', '/assignments', { groups: { quotes: null, requests: null, tax: null, contracts: null } });
  });

  it('records the design in the stored PDF, and an old finalized PDF is never re-rendered after a design change', async () => {
    const seriesId = await makeSeries();
    const draftId = await insertDocument(seriesId, { clientId: await insertClient() });
    await finalizeDocument(db(), draftId, { actor: OWNER_ACTOR });
    const first1 = (await api('POST', '/', { name: 'Before', spec: { ...defaultSpec(), totals: 'filled' } })).body.id;
    await api('PUT', '/assignments', { groups: { tax: first1 } });

    const engine = new FakePdfEngine();
    const options = { ownerTaxId: null, files: env.FILES, env };
    const stored = await renderAndStore(db(), env.FILES, engine, draftId, 'client', options);
    expect(stored.html).toContain(`R50 document design ${first1}`);
    const row = await first<{ pdf_hashes: string }>(env.DB, 'SELECT pdf_hashes FROM documents WHERE id = ?', draftId);
    const entry = JSON.parse(row!.pdf_hashes).at(-1);
    expect(entry.designId).toBe(first1);
    expect(entry.designHash).toMatch(/^[0-9a-f]{64}$/);

    // The owner changes the design. The stored original goes out as it was, byte for byte.
    await api('PATCH', `/${first1}`, { spec: { ...defaultSpec(), totals: 'plain', table: 'minimal' } });
    const out = await pdfForSend(db(), env.FILES, engine, draftId, 'client', options);
    expect(out.key).toBe(stored.key);
    expect(out.bytes).toEqual(stored.bytes);
    const object = await env.FILES.get(stored.key);
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(stored.bytes);
    await api('PUT', '/assignments', { groups: { tax: null } });
  });

  it('without a design the document renders today\'s look and records no design', async () => {
    await run(env.DB, "DELETE FROM settings WHERE key = 'design.default_id'");
    const seriesId = await makeSeries();
    const draftId = await insertDocument(seriesId);
    await finalizeDocument(db(), draftId, { actor: OWNER_ACTOR });
    const stored = await renderAndStore(db(), env.FILES, new FakePdfEngine(), draftId, 'filed', { ownerTaxId: null, files: env.FILES, env });
    expect(stored.html).not.toContain('R50 document design');
    const row = await first<{ pdf_hashes: string }>(env.DB, 'SELECT pdf_hashes FROM documents WHERE id = ?', draftId);
    expect(JSON.parse(row!.pdf_hashes).at(-1).designId).toBeUndefined();
  });
});
