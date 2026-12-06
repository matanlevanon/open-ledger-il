import { env } from 'cloudflare:workers';
import * as forgeModule from 'node-forge';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run, todayIsrael } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { applySections, renderMarkdown, sectionProblem, sectionsIn } from '../../../src/modules/contracts/markdown';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { RATES } from '../../fixtures/documents/rates';

/** R50 task 3: page breaks, label tables and optional sections in contracts. */

const forge = (forgeModule as unknown as { default?: typeof forgeModule }).default ?? forgeModule;
function makeIdentity() {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
  cert.validity.notAfter = new Date('2030-01-01T00:00:00Z');
  const subject = [{ name: 'commonName', value: 'Sample Business' }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { SIGNING_KEY_PEM: forge.pki.privateKeyToPem(keys.privateKey), SIGNING_CERT_PEM: forge.pki.certificateToPem(cert) };
}

const OWNER = 'owner@example.com';
const TODAY = todayIsrael();
const engine = new FakeContractPdfEngine();
const fx = new FxRates(env.DB, new FakeFxHistory(RATES));
const documentsOptions: DocumentsModuleOptions = { fx: () => fx, ceiling: { async check() {} }, today: () => TODAY };
const options: ContractsOptions = { documentsOptions, engineFor: () => engine, mailerFor: () => null };
const app = createApp({
  modules: [createClientsModule({ today: () => TODAY }), createDocumentsModule(documentsOptions), createBusinessesModule(documentsOptions), createContractsModule(options), createContractsPublicModule(options)],
});
let identity: { SIGNING_KEY_PEM: string; SIGNING_CERT_PEM: string };

async function ok(method: string, path: string, body?: unknown) {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, ...identity, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' },
  );
  const text = await res.text();
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return JSON.parse(text);
}

async function publicPage(url: string) {
  const res = await app.request(url.replace('https://ledger.test', ''), { headers: { 'User-Agent': 'Mozilla/5.0 Safari', 'CF-Connecting-IP': '84.229.1.2' } }, { ...env, ...identity, PUBLIC_APP_URL: 'https://ledger.test' });
  return res.text();
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef =>
  ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f }) as FieldDef;

const FIELDS: FieldDef[] = [
  field({ key: 'client_name', kind: 'client', source: 'name', required: true }),
  field({ key: 'case_note', kind: 'owner_input', inputType: 'multiline', required: true }),
  field({ key: 'reference_contact', kind: 'signer_input', inputType: 'name', labelEn: 'Reference contact', required: true }),
  field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', labelEn: 'Your name', required: true }),
  field({ key: 'client_signature', kind: 'signature', party: 'client', required: true }),
];

/** Seven sections, a page each. About, cases and references are optional. */
const BODY = [
  ':::section key="cover" label="Cover"',
  '# Proposal for {{client_name}}',
  ':::',
  '---page---',
  ':::section key="about" label="About us" optional',
  '# About us',
  ':::labels',
  '| Founded | 2019 |',
  '| Team | Five |',
  ':::',
  '---page---',
  ':::section key="cases" label="Case studies" optional',
  '# Cases',
  '{{case_note}}',
  ':::',
  '---page---',
  ':::section key="refs" label="References" optional',
  '# References',
  'Contact: {{reference_contact}}',
  ':::',
  '---page---',
  ':::section key="scope" label="Scope"',
  '# Scope',
  ':::',
  '---page---',
  ':::section key="price" label="Price"',
  '# Price',
  ':::',
  '---page---',
  ':::section key="sign" label="Signature"',
  'Name: {{signer_name}}',
  '',
  '{{client_signature}}',
  ':::',
].join('\n');

let clientId = 0;
let templateId = 0;

beforeAll(async () => {
  identity = makeIdentity();
  await run(env.DB, "UPDATE businesses SET name_en = 'Sample Business', tax_id = '123456782', email = 'hello@sample.example' WHERE id = 1");
  clientId = (await ok('POST', '/clients', { nameEn: 'Sections Ltd', companyId: '515555555', country: 'IL', email: 'office@sections.example' })).client.id;
  templateId = (await ok('POST', '/contracts/templates', { name: 'Sectioned proposal', kind: 'contract', bodyEn: BODY, fields: FIELDS })).template.id;
});

async function sendWith(dropped: string[], values: Record<string, unknown> = {}) {
  const created = await ok('POST', '/contracts', {
    clientId,
    templateId,
    language: 'en',
    values: { ...values, __dropped_sections: dropped },
    signer: { name: 'Dana Cohen', email: 'dana@sections.example' },
  });
  const id = created.contract.id as number;
  const sent = await ok('POST', `/contracts/${id}/send`, { channel: 'link' });
  const row = (await first<{ sent_pdf_r2_key: string }>(env.DB, 'SELECT sent_pdf_r2_key FROM contracts WHERE id = ?', id))!;
  const object = await env.FILES.get(row.sent_pdf_r2_key);
  const pdf = await PDFDocument.load(new Uint8Array(await object!.arrayBuffer()));
  return { id, url: sent.url as string, pages: pdf.getPageCount(), html: engine.renders.at(-1)! };
}

describe('R50 optional sections', () => {
  it('the template lists its sections', async () => {
    const { templates } = await ok('GET', '/contracts/templates');
    const t = templates.find((x: any) => x.id === templateId);
    expect(t.sections.map((s: any) => [s.key, s.optional])).toEqual([
      ['cover', false], ['about', true], ['cases', true], ['refs', true], ['scope', false], ['price', false], ['sign', false],
    ]);
  });

  it('all seven kept gives seven pages, three dropped gives four, and no blank page', async () => {
    const all = await sendWith([], { case_note: 'Two retail launches.' });
    expect(all.pages).toBe(7);
    expect(all.html).toContain('<table class="md-table md-labels">');
    const some = await sendWith(['about', 'cases', 'refs']);
    expect(some.pages).toBe(4);
    expect(some.html).not.toContain('About us');
    expect(some.html).not.toMatch(/<div class="page-break"><\/div>\s*<div class="page-break">/);
  });

  it('a dropped section takes its fields with it: no required owner value, no signer box', async () => {
    const kept = await sendWith(['about'], { case_note: 'Kept.' });
    expect(await publicPage(kept.url)).toContain('Reference contact');
    const dropped = await sendWith(['cases', 'refs']);
    expect(await publicPage(dropped.url)).not.toContain('Reference contact');
    await expect(sendWith([])).rejects.toThrow(/case_note|required/i);
  });

  it('a fixed section is never dropped, and an unknown key is refused', async () => {
    const kept = await sendWith(['scope', 'about'], { case_note: 'x' });
    expect(kept.html).toContain('<h1>Scope</h1>');
    await expect(sendWith(['Bad Key!'])).rejects.toThrow(/400|422/);
  });
});

describe('R50 markdown additions', () => {
  const hook = (key: string) => `[${key}]`;
  it('---page--- inside a paragraph stays text, alone it breaks only between content', () => {
    expect(renderMarkdown('one\n---page--- two', hook)).toBe('<p>one<br>---page--- two</p>');
    expect(renderMarkdown('---page---\none\n\n---page---\n\n---page---\ntwo\n---page---', hook)).toBe('<p>one</p>\n<div class="page-break"></div>\n<p>two</p>');
  });

  it(':::labels marks the next table only', () => {
    const html = renderMarkdown(':::labels\n| A | b |\n\n| C | d |', hook);
    expect(html).toBe('<table class="md-table md-labels"><tbody><tr><td>A</td><td>b</td></tr></tbody></table>\n<table class="md-table"><tbody><tr><td>C</td><td>d</td></tr></tbody></table>');
  });

  it('checks section markers', () => {
    expect(sectionProblem(':::section key="a"\nx\n:::')).toBeNull();
    expect(sectionProblem(':::section key="a"\nx')).toMatch(/Close section a/);
    expect(sectionProblem(':::section key="a"\n:::section key="b"\n:::')).toMatch(/before section b/);
    expect(sectionProblem(':::')).toMatch(/closes no section/);
    expect(sectionsIn(':::section key="a" label="About" optional\n:::')).toEqual([{ key: 'a', label: 'About', optional: true }]);
    expect(applySections(':::section key="a" optional\nhide\n:::\nshow', new Set(['a']))).toBe('show');
  });
});
