// R63: the calls to action on the built site, and the contrast of every text colour the home page
// puts on its new colour blocks. Reads the committed site/ folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, SITE, pages } from './site-files.mjs';

const read = (p) => readFileSync(join(SITE, p), 'utf8');
const HOME = { en: read('en/index.html'), he: read('index.html') };
const PRICING = { en: read('en/pricing/index.html'), he: read('pricing/index.html') };
const PRICING_PATH = { en: '/en/pricing/#options', he: '/pricing/#options' };

/** Every <a> in a piece of HTML: { cls, href, text, attrs }. */
function links(html) {
  return [...html.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, text]) => ({
    attrs,
    cls: (attrs.match(/class="([^"]*)"/) ?? [])[1] ?? '',
    href: (attrs.match(/href="([^"]*)"/) ?? [])[1] ?? '',
    text: text.trim(),
  }));
}

const HERO = {
  en: ['See setup options', 'Try the live demo', 'Read the deploy guide'],
  he: ['לאפשרויות ההתקנה', 'נסו את ההדגמה', 'למדריך ההתקנה'],
};

for (const lang of ['en', 'he']) {
  test(`${lang}: the hero has the three buttons, setup first in btn-accent, demo navy, guide outline`, () => {
    const block = HOME[lang].match(/<div class="cta hero-cta">([\s\S]*?)<\/div>/);
    assert.ok(block, 'no hero buttons');
    const a = links(block[1]);
    assert.deepEqual(a.map((x) => x.text), HERO[lang]);
    assert.match(a[0].cls, /\bbtn-accent\b/);
    assert.match(a[0].cls, /\bbtn-lg\b/);
    assert.equal(a[0].href, PRICING_PATH[lang]);
    assert.match(a[1].cls, /\bbtn-primary\b/);
    assert.doesNotMatch(a[1].cls, /btn-accent/);
    assert.match(a[1].attrs, /data-demo/);
    assert.match(a[2].cls, /\bbtn-ghost\b/);
    assert.doesNotMatch(a[2].cls, /btn-lg/);
    assert.match(a[2].href, /\/help\/before-you-start\/$/);
  });

  test(`${lang}: a price line from the config sits under the hero buttons`, () => {
    const line = HOME[lang].match(/<p class="price-line"[^>]*>([\s\S]*?)<\/p>/);
    assert.ok(line, 'no price line');
    const p = CONFIG.prices;
    const fmt = (n) => `₪${n.toLocaleString('en-US')}`;
    assert.ok(line[1].includes(fmt(p.setup)));
    if (p.setupRegular > p.setup) assert.ok(line[1].includes(`<s class="was">${fmt(p.setupRegular)}</s>`));
    if (CONFIG.shopLive) assert.ok(line[1].includes(fmt(p.installer)));
    else assert.ok(!line[1].includes(fmt(p.installer)));
  });

  test(`${lang}: every setup call to action outside the pricing cards is btn-accent and opens the pricing options`, () => {
    const setup = links(HOME[lang]).filter((x) => /data-setup/.test(x.attrs) && !/data-placement="pricing"/.test(x.attrs));
    assert.ok(setup.length >= 4, `only ${setup.length} setup buttons`);
    for (const x of setup) {
      assert.match(x.cls, /\bbtn-accent\b/, x.text);
      assert.equal(x.href, PRICING_PATH[lang], x.text);
    }
  });

  test(`${lang}: no Get the code button on the home page, a text link inside the free option on the pricing page`, () => {
    const label = lang === 'en' ? 'Get the code' : 'לקוד';
    assert.equal(links(HOME[lang]).filter((x) => x.text === label).length, 0);
    const code = links(PRICING[lang]).filter((x) => x.text === label);
    assert.equal(code.length, 1);
    assert.equal(code[0].cls, 'code-link');
    assert.equal(code[0].href, CONFIG.repoUrl);
    assert.match(code[0].attrs, /data-code data-placement="pricing"/);
  });
}

test('no demo button anywhere on the site carries btn-accent', () => {
  for (const p of pages()) {
    for (const x of links(p.html).filter((l) => /data-demo/.test(l.attrs))) assert.doesNotMatch(x.cls, /btn-accent/, `${p.path} ${x.text}`);
  }
});

test('the home page text keeps 4.5:1 contrast on every colour block R63 adds', () => {
  const root = HOME.en.match(/:root \{([\s\S]*?)\}/)[1];
  const tok = Object.fromEntries([...root.matchAll(/--([a-z0-9-]+): (#[0-9a-f]{6})/g)].map(([, k, v]) => [k, v]));
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const white = '#ffffff';
  const pairs = [
    ['lead and price line on the top of the hero band', tok['text-dim'], tok['hero-top']],
    ['headline promise on the hero band', tok['accent-ink'], tok['hero-top']],
    ['badge text on its teal fill', tok['text-dim'], tok['badge-tint']],
    ['btn-accent text', tok.primary, tok.accent],
    ['btn-accent hover text', tok['primary-deep'], tok['accent-hover']],
    ['btn-primary text', white, tok.primary],
    ['phone band headings', white, tok.primary],
    ['phone band captions and lead', tok['on-navy'], tok.primary],
    ['muted text on the page', tok['text-mute'], tok.bg],
  ];
  for (const [name, fg, bg] of pairs) {
    assert.ok(fg && bg, `missing token for ${name}`);
    assert.ok(ratio(fg, bg) >= 4.5, `${name}: ${fg} on ${bg} is ${ratio(fg, bg).toFixed(2)}:1`);
  }
});
