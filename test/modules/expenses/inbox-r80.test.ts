import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeDriveSource } from '../../../src/modules/expenses/fakes';
import type { Extractor } from '../../../src/modules/expenses/extractor';
import { INBOX_KEYS, INBOX_MAX_PER_HOUR, handleLedgerEmail, type IncomingEmail, processInboundEmail, pruneInbox } from '../../../src/modules/expenses/inbox';
import { checkSender } from '../../../src/modules/expenses/inbox-auth';
import type { Deps } from '../../../src/modules/expenses/service';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';

/** R80 task 4: the inbox checks who really sent the mail. */

let aiCalls = 0;
const extractor: Extractor = {
  extract: async () => {
    aiCalls++;
    return { supplierName: 'R80 Supplier', supplierId: null, documentNumber: null, date: '2026-12-01', currency: 'ILS', amount: '10.00', vatAmount: null, documentType: null };
  },
};
const deps: Deps = { drive: new FakeDriveSource(), extractor, fx: new FxRates(env.DB, new FakeFxHistory({})) };
const testEnv = { ...env, OWNER_EMAIL: 'owner@example.com' };
const OWNER = 'owner@example.com';

const PASS = 'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=example.com header.s=s1; spf=pass smtp.mailfrom=owner@example.com; dmarc=pass header.from=example.com';
const FAIL = 'Authentication-Results: mx.cloudflare.net; dkim=none; spf=fail smtp.mailfrom=owner@example.com; dmarc=fail header.from=example.com';

function mail(subject: string, authLines: string[], attachments = 1): string {
  const parts: string[] = [];
  for (let i = 0; i < attachments; i++) {
    parts.push('--x', `Content-Type: application/pdf; name="r${i}.pdf"`, `Content-Disposition: attachment; filename="r${i}.pdf"`, 'Content-Transfer-Encoding: base64', '', btoa(`%PDF-1.4 ${subject} ${i}`));
  }
  return [...authLines, 'From: Shop <shop@vendor.test>', 'To: receipts@acme.test', `Subject: ${subject}`, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="x"', '', ...parts, '--x--', ''].join('\r\n');
}

const raw = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

function message(text: string, to = 'receipts@acme.test', from = OWNER): IncomingEmail & { rejected: string | null } {
  const bytes = new TextEncoder().encode(text);
  const m = {
    from,
    to,
    rawSize: bytes.byteLength,
    raw: new Blob([bytes]).stream(),
    rejected: null as string | null,
    setReject(reason: string) {
      m.rejected = reason;
    },
  };
  return m;
}

const expensesFor = async (subject: string) => (await env.DB.prepare('SELECT id FROM expenses WHERE notes LIKE ?').bind(`%${subject}%`).all()).results.length;
const lastOutcome = async () => (await env.DB.prepare('SELECT outcome FROM inbox_events ORDER BY id DESC LIMIT 1').first<{ outcome: string }>())?.outcome;

beforeEach(async () => {
  aiCalls = 0;
  await env.DB.prepare('DELETE FROM inbox_arrivals').run();
  await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(INBOX_KEYS.privateAddress).run();
});

describe('R80: the sender check reads Cloudflare\'s own results', () => {
  it('a forged sender with a failing result is dropped, with no expense and no AI call', async () => {
    const subject = `Forged ${Date.now()}`;
    const result = await processInboundEmail(testEnv, deps, raw(mail(subject, [FAIL])), OWNER);
    expect(result.outcome).toBe('unverified');
    expect(await expensesFor(subject)).toBe(0);
    expect(aiCalls).toBe(0);
    expect(await lastOutcome()).toBe('unverified');
  });

  it('a message with no authentication results is dropped', async () => {
    const result = await processInboundEmail(testEnv, deps, raw(mail(`None ${Date.now()}`, [])), OWNER);
    expect(result.outcome).toBe('unverified');
    expect(aiCalls).toBe(0);
  });

  it('a passing sender is accepted', async () => {
    const subject = `Passing ${Date.now()}`;
    const result = await processInboundEmail(testEnv, deps, raw(mail(subject, [PASS])), OWNER);
    expect(result.outcome).toBe('expense');
    expect(await expensesFor(subject)).toBe(1);
    expect(aiCalls).toBe(1);
  });

  it('only the first field counts: a pass the sender added below a fail does not', () => {
    expect(checkSender(mail('x', [FAIL, PASS]), OWNER).verified).toBe(false);
    expect(checkSender(mail('x', [PASS.replace('mx.cloudflare.net', 'mx.forger.test')]), OWNER).verified).toBe(false);
  });

  it('a pass for another domain does not count, a subdomain does', () => {
    expect(checkSender(mail('x', ['Authentication-Results: mx.cloudflare.net; dkim=pass header.d=forger.test; spf=pass smtp.mailfrom=x@forger.test']), OWNER).verified).toBe(false);
    expect(checkSender(mail('x', ['Authentication-Results: mx.cloudflare.net; dkim=pass header.d=mail.example.com']), OWNER)).toEqual({ verified: true, by: 'dkim' });
    expect(checkSender(mail('x', ['Authentication-Results: mx.cloudflare.net (comment); spf=pass (mx.cloudflare.net: domain of owner@example.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=owner@example.com']), OWNER)).toEqual({ verified: true, by: 'spf' });
  });

  it('the Gmail forwarding confirmation goes through the same check', async () => {
    const google = 'forwarding-noreply@google.com';
    const forged = await processInboundEmail(testEnv, deps, raw(mail('Gmail Forwarding Confirmation (#123456789)', [FAIL])), google);
    expect(forged.outcome).toBe('unverified');
    const good = await processInboundEmail(testEnv, deps, raw(mail('Gmail Forwarding Confirmation (#123456789)', ['Authentication-Results: mx.cloudflare.net; dkim=pass header.d=google.com'])), google);
    expect(good.outcome).toBe('confirmation');
  });
});

describe('R80: private inbox address', () => {
  it('refuses mail to the plain address while a private one is set', async () => {
    const privateAddress = 'receipts+0123456789abcdef@acme.test';
    await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind(INBOX_KEYS.privateAddress, privateAddress, new Date().toISOString()).run();
    const subject = `Plain ${Date.now()}`;
    const plain = message(mail(subject, [PASS]), 'receipts@acme.test');
    await handleLedgerEmail(plain, testEnv, deps);
    expect(plain.rejected).toBe('Unknown address');
    expect(await expensesFor(subject)).toBe(0);
    expect(aiCalls).toBe(0);

    const subject2 = `Private ${Date.now()}`;
    const priv = message(mail(subject2, [PASS]), privateAddress);
    await handleLedgerEmail(priv, testEnv, deps);
    expect(priv.rejected).toBeNull();
    expect(await expensesFor(subject2)).toBe(1);
  });
});

describe('R80: caps', () => {
  it('over 30 messages an hour, nothing is processed and one event is logged', async () => {
    for (let i = 0; i < INBOX_MAX_PER_HOUR; i++) await env.DB.prepare('INSERT INTO inbox_arrivals (business_id) VALUES (1)').run();
    await env.DB.prepare("DELETE FROM inbox_events WHERE outcome = 'capped'").run();
    const first = await processInboundEmail(testEnv, deps, raw(mail(`Cap ${Date.now()}`, [PASS])), OWNER);
    const second = await processInboundEmail(testEnv, deps, raw(mail(`Cap2 ${Date.now()}`, [PASS])), OWNER);
    expect(first.outcome).toBe('capped');
    expect(second.outcome).toBe('capped');
    expect(aiCalls).toBe(0);
    const capped = await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_events WHERE outcome = 'capped'").first<{ n: number }>();
    expect(capped!.n).toBe(1);
  });

  it('over 10 attachments in one message, nothing is processed', async () => {
    await env.DB.prepare("DELETE FROM inbox_events WHERE outcome = 'capped'").run();
    const subject = `Many ${Date.now()}`;
    const result = await processInboundEmail(testEnv, deps, raw(mail(subject, [PASS], 11)), OWNER);
    expect(result.outcome).toBe('capped');
    expect(await expensesFor(subject)).toBe(0);
    expect(aiCalls).toBe(0);
  });

  it('inbox events older than 90 days are pruned', async () => {
    const old = new Date(Date.now() - 91 * 86_400_000).toISOString();
    await env.DB.prepare("INSERT INTO inbox_events (at, sender, outcome, business_id) VALUES (?, 'old@x.test', 'ignored', 1)").bind(old).run();
    await pruneInbox(env.DB);
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_events WHERE sender = 'old@x.test'").first<{ n: number }>();
    expect(left!.n).toBe(0);
  });
});
