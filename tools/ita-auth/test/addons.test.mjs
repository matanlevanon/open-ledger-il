// R51: GET /addons passes the shop's signed add-on grant on unchanged. Against an in-memory SQLite
// stand-in for D1 and a fake licence service. Run from this folder: node test/addons.test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import broker from '../src/index.js';

const sq = new DatabaseSync(':memory:');
for (const f of ['0001_clients.sql', '0002_licences.sql']) sq.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  first: async () => sq.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sq.prepare(sql).all(...args) }),
  run: async () => { const r = sq.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
});
const DB = { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((x) => x.run())) };

const SHOP = 'https://shop.example.test';
const SHOP_SECRET = 'shop-secret-shop-secret-shop-secret';
const ACCT_A = 'a'.repeat(32);
const ACCT_B = 'b'.repeat(32);
const b64u = (s) => Buffer.from(s).toString('base64url');

// The fake shop signs nothing: the broker never checks the signature, it passes the grant on.
const licences = new Map([
  ['OL-AAAA-BBBB-CCCC-DDDD', { id: 1, status: 'new', addons: ['design'] }],
  ['OL-EEEE-FFFF-GGGG-HHHH', { id: 2, status: 'new', addons: [] }],
]);
let shopDown = false;
let checks = 0;
let grantAccount = null;
function shop(path, body) {
  if (path === '/licence/activate') {
    const l = licences.get(body.key);
    if (l.status === 'new') Object.assign(l, { status: 'bound', accountId: body.accountId, taxId: body.taxId });
    return Response.json({ ok: true, licenceId: l.id, status: 'bound' });
  }
  checks++;
  const l = [...licences.values()].find((x) => x.id === body.licenceId);
  const ok = l.status === 'bound' && l.accountId === body.accountId && l.taxId === body.taxId;
  const addons = ok ? l.addons : [];
  const payload = b64u(JSON.stringify({ licenceId: l.id, accountId: grantAccount ?? l.accountId, taxId: l.taxId, addons, issuedAt: 'x', expiresAt: 'y' }));
  return Response.json({ ok, status: l.status, addons, grant: { alg: 'Ed25519', payload, signature: `sig-of-${payload.slice(0, 8)}` } });
}
globalThis.fetch = async (input, init = {}) => {
  const u = String(input);
  if (!u.startsWith(SHOP)) throw new Error(`unexpected fetch ${u}`);
  if (shopDown) throw new TypeError('fetch failed');
  return shop(new URL(u).pathname, JSON.parse(init.body));
};
console.log = () => {};

const env = { DB, PUBLIC_URL: 'https://ita-auth.example.com', REGISTER_SECRET: 's'.repeat(44), LICENCE_URL: SHOP, LICENCE_SECRET: SHOP_SECRET };
const call = (path, init = {}) => broker.fetch(new Request(`https://ita-auth.example.com${path}`, init), env);
const ok = (c, m) => { process.stdout.write(`${c ? 'PASS' : 'FAIL'} ${m}\n`); if (!c) process.exitCode = 1; };
const register = async (body, headers = {}) => (await call('/register', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })).json();
const addons = (name, key) => call('/addons', { headers: { 'X-Ita-Client': name, 'X-Ita-Client-Key': key } });

const licensed = await register({ origin: 'https://ledger.one.co.il', licence: 'OL-AAAA-BBBB-CCCC-DDDD', accountId: ACCT_A, taxId: '123456782' });
const basic = await register({ origin: 'https://ledger.two.co.il', licence: 'OL-EEEE-FFFF-GGGG-HHHH', accountId: ACCT_B, taxId: '000000018' });
const noLicence = await register({ origin: 'https://ledger.old.co.il', business: 'Old' }, { 'X-Ita-Broker-Admin': env.REGISTER_SECRET });

let r = await addons(licensed.name, licensed.key);
let body = await r.json();
ok(r.status === 200 && body.addons.join() === 'design', 'licensed client: the add-on list');
const payload = JSON.parse(Buffer.from(body.grant.payload, 'base64url').toString());
ok(body.grant.signature === `sig-of-${body.grant.payload.slice(0, 8)}` && payload.accountId === ACCT_A && payload.taxId === '123456782', 'licensed client: the grant is passed on unchanged');
r = await addons(licensed.name, licensed.key);
ok(r.status === 200 && checks === 1, 'the licence check and its grant are cached');

r = await addons(basic.name, basic.key);
body = await r.json();
ok(r.status === 200 && body.addons.length === 0 && body.grant, 'a key without the add-on: a signed empty list');

r = await addons(noLicence.name, noLicence.key);
body = await r.json();
ok(r.status === 200 && body.addons.length === 0 && body.grant === null, 'unlicensed client: an empty list and no grant');

r = await addons(licensed.name, 'wrong-key');
ok(r.status === 401, 'wrong client key: 401');
r = await addons('nobody', 'x');
ok(r.status === 401, 'unknown client: 401');
r = await call('/addons', { headers: { 'X-Ita-Client': licensed.name } });
ok(r.status === 401, 'no client key: 401');

// The cache runs out, the shop goes down: the last grant stands.
const realNow = Date.now;
Date.now = () => realNow() + 11 * 60_000;
shopDown = true;
r = await addons(licensed.name, licensed.key);
body = await r.json();
ok(r.status === 200 && body.addons.join() === 'design' && body.grant, 'shop down with a cached grant: the cached grant');

// A client never checked, with the shop down: nothing to pass on.
licences.set('OL-JJJJ-KKKK-MMMM-NNNN', { id: 3, status: 'new', addons: ['design'] });
shopDown = false;
const fresh = await register({ origin: 'https://ledger.three.co.il', licence: 'OL-JJJJ-KKKK-MMMM-NNNN', accountId: ACCT_A, taxId: '000000026' });
shopDown = true;
r = await addons(fresh.name, fresh.key);
ok(r.status === 503, 'shop down with no grant yet: 503');
shopDown = false;

// A grant naming another account than the install registered with is not passed on.
grantAccount = ACCT_B;
r = await addons(fresh.name, fresh.key);
body = await r.json();
ok(r.status === 200 && body.addons.length === 0 && body.grant === null, 'a grant for another account: not passed on');
Date.now = realNow;

// Paused install.
sq.prepare("UPDATE clients SET status = 'paused' WHERE name = ?").run(licensed.name);
r = await addons(licensed.name, licensed.key);
ok(r.status === 401, 'paused install: 401');
