import { env } from 'cloudflare:workers';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { safeCellText } from '../../../src/core/cell-safety';
import { createApp } from '../../../src/index';
import { modules } from '../../../src/modules';
import { INBOX_MAX_BODY_BYTES, readBodyCapped } from '../../../src/modules/expenses/inbox';
import { UNIFIED_ENTRY_MAX_BYTES, UNIFIED_ZIP_MAX_BYTES, extractUnifiedFile } from '../../../src/modules/import/zip';
import { toolErrorMessage } from '../../../src/modules/mcp/index';
import { toCsv } from '../../../src/modules/reports/csv';
import { buildXlsx } from '../../../src/modules/reports/xlsx';
import { isPublicApiPath } from '../../../src/modules/sending/public-paths';
import { NotFoundError } from '../../../src/core/errors';

/** R80 task 7: the smaller fixes. */

describe('R80: formula injection', () => {
  it('a text cell that could run as a formula gets a leading apostrophe', () => {
    for (const bad of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '\rx', '=HYPERLINK("http://x")']) expect(safeCellText(bad)).toBe(`'${bad}`);
    for (const ok of ['Acme Ltd', '-120.50', '-5', '12', '', 'a=b']) expect(safeCellText(ok)).toBe(ok);
  });

  it('CSV: numbers stay numbers, text is escaped', () => {
    const csv = toCsv(['name', 'amount'], [['=cmd|calc', -250], ['-12.40', 3]]);
    expect(csv).toBe("name,amount\r\n'=cmd|calc,-250\r\n-12.40,3\r\n");
  });

  it('XLSX: text cells are escaped, number cells stay numbers', () => {
    const files = unzipSync(buildXlsx([{ name: 'S', rows: [['@SUM(1)', -7]] }]));
    const sheet = strFromU8(files[Object.keys(files).find((n) => n.includes('worksheets'))!]!);
    expect(sheet).toContain('<t xml:space="preserve">&apos;@SUM(1)</t>');
    expect(sheet).toContain('<v>-7</v>');
  });
});

describe('R80: unified-file ZIP import', () => {
  const ini = new TextEncoder().encode('A000');
  const data = new TextEncoder().encode('C100');

  it('reads only INI.TXT and BKMVDATA.TXT', () => {
    const zip = zipSync({ 'x/INI.TXT': ini, 'x/BKMVDATA.TXT': data, 'x/other.bin': new Uint8Array(10) });
    const parts = extractUnifiedFile(zip.buffer as ArrayBuffer);
    expect(parts.iniText).toBe('A000');
    expect(parts.bkmvdataText).toBe('C100');
  });

  it('refuses a ZIP over the upload cap', () => {
    expect(() => extractUnifiedFile(new ArrayBuffer(UNIFIED_ZIP_MAX_BYTES + 1))).toThrow('larger than 20 MB');
  });

  it('refuses an entry that inflates past the entry cap', () => {
    const big = new Uint8Array(UNIFIED_ENTRY_MAX_BYTES + 1);
    const zip = zipSync({ 'INI.TXT': ini, 'BKMVDATA.TXT': big }, { level: 9 });
    expect(zip.byteLength).toBeLessThan(UNIFIED_ZIP_MAX_BYTES);
    expect(() => extractUnifiedFile(zip.buffer as ArrayBuffer)).toThrow('larger than 50 MB');
  });
});

describe('R80: public API paths', () => {
  it('matches /api/inbox exactly or with a trailing slash', () => {
    expect(isPublicApiPath('/api/inbox')).toBe(true);
    expect(isPublicApiPath('/api/inbox/')).toBe(true);
    expect(isPublicApiPath('/api/inboxes')).toBe(false);
    expect(isPublicApiPath('/api/inbox-admin')).toBe(false);
    expect(isPublicApiPath('/api/inbox/x')).toBe(false);
    expect(isPublicApiPath('/api/sending/public/d/abc')).toBe(true);
  });
});

describe('R80: /api/inbox reads the body only after the header checks, under a cap', () => {
  const app = createApp({ modules });
  const inboxEnv = { ...env, INBOX_SECRET: 'test-secret', DEV_AUTH_EMAIL: undefined };

  it('refuses a request with no signature before reading the body', async () => {
    let pulled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled = true;
        controller.close();
      },
    }, { highWaterMark: 0 });
    const res = await app.request('/api/inbox', { method: 'POST', body, duplex: 'half' } as RequestInit, inboxEnv);
    expect(res.status).toBe(401);
    expect(pulled).toBe(false);
  });

  it('refuses a declared length over the cap', async () => {
    const res = await app.request(
      '/api/inbox',
      {
        method: 'POST',
        headers: {
          'X-Inbox-Timestamp': String(Math.floor(Date.now() / 1000)),
          'X-Inbox-Signature': 'a'.repeat(64),
          'Content-Length': String(INBOX_MAX_BODY_BYTES + 1),
        },
        body: 'x',
      },
      inboxEnv,
    );
    expect(res.status).toBe(401);
  });

  it('stops reading at the cap', async () => {
    const chunk = new Uint8Array(1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    expect(await readBodyCapped(body, 4096)).toBeNull();
    expect(sent).toBeLessThanOrEqual(6 * 1024);
    const small = new Response('hello').body;
    expect(new TextDecoder().decode((await readBodyCapped(small, 4096))!)).toBe('hello');
  });
});

describe('R80: MCP tool errors', () => {
  it('an unexpected error gives a generic message with an id, never the database text', () => {
    const message = toolErrorMessage(new Error('D1_ERROR: no such column: secret_column'));
    expect(message).toMatch(/^Something went wrong\. Error id [0-9a-f]{8}\.$/);
    expect(message).not.toContain('D1_ERROR');
  });

  it('a domain error keeps its own message', () => {
    expect(toolErrorMessage(new NotFoundError('Client', 7))).toContain('Client');
  });
});
