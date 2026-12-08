#!/usr/bin/env node
// Renders the 1200x630 Open Graph card of every page into site/assets/og/, with headless Chromium.
// Run after python3 scripts/build-site.py, which lists the pages in site-reports/og-pages.json.
// Usage: CHROME=<path to chrome or chrome-headless-shell> node scripts/render-og.mjs
// The cards are committed, so the Workers Builds build needs no browser.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME;
if (!chrome) {
  console.error('Set CHROME to a Chrome or chrome-headless-shell executable.');
  process.exit(1);
}
const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
const host = new URL(config.siteUrl).host;
const pages = JSON.parse(readFileSync(join(ROOT, 'site-reports', 'og-pages.json'), 'utf8'));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fontDir = join(ROOT, 'site', 'assets', 'fonts');
const work = join(tmpdir(), `og-${process.pid}`);
mkdirSync(work, { recursive: true });

// R62: the Open Ledger brand (BRAND.md). The symbol and wordmark from site/assets/brand, navy text on
// the light brand surface, one teal rule. Inter for Latin and Heebo for Hebrew, both self-hosted.
const brandDir = join(ROOT, 'site', 'assets', 'brand');
const fileUrl = (dir, name) => pathToFileURL(join(dir, name)).href;
const symbol = `<img src="${fileUrl(brandDir, 'open-ledger-symbol.svg')}" width="76" height="76" alt="">`;
const wordmark = `<img src="${fileUrl(brandDir, 'open-ledger-wordmark.svg')}" height="56" alt="">`;

function card(p) {
  const rtl = p.lang === 'he';
  const fontFace =
    `@font-face{font-family:Inter;font-weight:100 900;src:url(${fileUrl(fontDir, 'inter-latin.woff2')}) format('woff2')}` +
    `@font-face{font-family:Heebo;font-weight:100 900;src:url(${fileUrl(fontDir, 'heebo-hebrew.woff2')}) format('woff2');unicode-range:U+0590-05FF,U+20AA,U+FB1D-FB4F}`;
  return `<!doctype html><html lang="${p.lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
${fontFace}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{background:#F6F8FB;color:#172B3D;font-family:${rtl ? 'Heebo,Inter' : 'Inter,Heebo'},"Segoe UI",Arial,sans-serif;display:flex;flex-direction:column;justify-content:space-between;padding:60px 72px;box-sizing:border-box;border-top:12px solid #142E4A}
.top{display:flex;align-items:center;gap:18px;direction:ltr}
.top img{display:block}
h1{font-size:${p.title.length > 34 ? 58 : 70}px;line-height:1.12;margin:0;font-weight:700;letter-spacing:-.02em;max-width:1040px;color:#142E4A}
.rule{width:88px;height:6px;background:#20B69B;border-radius:3px;margin-bottom:28px}
.kicker{font-size:28px;color:#5F6F85;margin-top:22px;max-width:1040px;line-height:1.38}
.foot{display:flex;justify-content:space-between;align-items:center;font-size:26px;color:#0E7865;font-weight:600}
.foot span{color:#5F6F85;font-weight:500;direction:ltr}
</style></head><body>
<div class="top">${symbol}${wordmark}</div>
<div><div class="rule"></div><h1>${esc(p.title)}</h1><div class="kicker">${esc(p.kicker)}</div></div>
<div class="foot"><b>${rtl ? 'רשומה ברשות המסים' : 'Registered with the Israel Tax Authority'}</b><span>${esc(host)}</span></div>
</body></html>`;
}

mkdirSync(join(ROOT, 'site', 'assets', 'og'), { recursive: true });
const all = [...pages, { file: 'og/default.png', title: 'Open Ledger IL', kicker: pages.find((p) => p.file === 'og/he-home.png')?.kicker ?? '', lang: 'he' }];
for (const p of all) {
  const html = join(work, `${p.file.replace(/[/\\]/g, '_')}.html`);
  writeFileSync(html, card(p));
  const out = join(ROOT, 'site', 'assets', p.file);
  execFileSync(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files', '--virtual-time-budget=3000', '--window-size=1200,630', `--screenshot=${out}`, pathToFileURL(html).href], { stdio: 'ignore' });
  console.log('rendered', p.file);
}
// The 512x512 logo the Organization structured data points at: the app icon, with the white plate.
const logoHtml = join(work, 'logo.html');
writeFileSync(logoHtml, `<!doctype html><html><head><style>html,body{margin:0;width:512px;height:512px;background:transparent}div{position:relative;width:512px;height:512px}b{position:absolute;inset:51px;background:#fff}img{position:absolute;inset:0;width:512px;height:512px}</style></head><body><div><b></b><img src="${fileUrl(brandDir, 'open-ledger-app-icon.svg')}" alt=""></div></body></html>`);
execFileSync(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files', '--default-background-color=00000000', '--window-size=512,512', `--screenshot=${join(ROOT, 'site', 'assets', 'logo.png')}`, pathToFileURL(logoHtml).href], { stdio: 'ignore' });
console.log('rendered logo.png');
rmSync(work, { recursive: true, force: true });
