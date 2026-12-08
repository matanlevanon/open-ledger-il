import type { Env } from '../../env';
import { demoTexts } from './config';

/** R26, R29: the pages a visitor sees before the app: the gate (Screen A), the privacy notice, the code page, the preparing page. */

export type Lang = 'en' | 'he';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * R63: the Open Ledger look (BRAND.md, the R61 token values). Every colour lives in the one :root
 * block. Inter and Heebo load from /fonts in this Worker's own assets, never from an outside host.
 * The symbol, the wordmark and the dashboard shot are static files under /demo.
 */
const STYLE = `
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/inter-latin.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:Heebo;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/heebo-hebrew.woff2) format('woff2');unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F}
:root{--page:#F6F8FB;--card:#FFFFFF;--ink:#172B3D;--muted:#5F6F85;--line:#E3E8EF;--navy:#142E4A;--navy-deep:#0B1727;--on-navy:#C9D6E4;--white:#FFFFFF;--danger:#C23B3B;--accent:#20B69B;--accent-hover:#1CA08A;--accent-ink:#0E7865}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:16px/1.55 Inter,Heebo,system-ui,"Segoe UI",Arial,sans-serif;-webkit-font-smoothing:antialiased}
.top{max-width:1080px;margin:0 auto;padding:22px 20px 0;display:flex;align-items:center}
.brand{display:inline-flex;align-items:center;gap:10px;text-decoration:none}
.brand .mark{width:30px;height:30px}.brand .word{height:22px;width:auto}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
main{max-width:460px;margin:0 auto;padding:28px 16px 48px}
main.split{max-width:1080px;display:grid;grid-template-columns:minmax(0,440px) minmax(0,1fr);gap:28px;align-items:stretch;padding:28px 20px 48px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:26px}
.panel{background:var(--navy);color:var(--white);border-radius:10px;padding:28px;display:flex;flex-direction:column;gap:20px;overflow:hidden}
.panel h2{color:var(--white);margin:0;font-size:20px}
.panel ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.panel li{position:relative;padding-inline-start:22px;color:var(--on-navy);font-size:15px}
.panel li::before{content:'';position:absolute;inset-inline-start:0;top:.55em;width:8px;height:8px;border-radius:50%;background:var(--accent)}
.panel .shot{margin-top:auto;border-radius:8px;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.16)}
.panel img{display:block;width:100%;height:auto}
h1{font-size:24px;line-height:1.25;margin:0 0 8px;color:var(--navy)}h2{font-size:18px;margin:20px 0 6px;color:var(--navy)}
.muted{color:var(--muted);font-size:14px}
label.f{display:block;font-size:14px;font-weight:500;color:var(--ink);margin:16px 0 6px}
input[type=text],input[type=email]{width:100%;min-height:44px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font:inherit}
input::placeholder{color:var(--muted)}
input[aria-invalid=true]{border-color:var(--danger)}
:focus-visible{outline:2px solid var(--navy);outline-offset:2px}
input:focus-visible{outline:2px solid var(--navy);outline-offset:1px}
.check{display:flex;gap:8px;align-items:flex-start;margin-top:16px;font-size:14px}.check input{margin-top:3px;width:18px;height:18px;flex:none;accent-color:var(--navy)}
button{width:100%;min-height:48px;margin-top:18px;padding:12px;font:inherit;font-weight:600;border:0;border-radius:8px;background:var(--accent);color:var(--navy);cursor:pointer}
button:hover{background:var(--accent-hover);color:var(--navy-deep)}button:disabled{opacity:.6;cursor:progress}
a{color:var(--navy);font-weight:500}.err{color:var(--danger);font-size:14px;margin:10px 0 0}.links{text-align:center;margin-top:12px}
.prose p,.prose li{font-size:15px}
@media (max-width:860px){main.split{grid-template-columns:1fr;max-width:520px;padding:20px 16px 40px;gap:20px}.panel{padding:22px;gap:14px}.panel .shot{max-height:220px}}
`;

const BRAND_ALT = 'Open Ledger';

function shell(lang: Lang, title: string, body: string, head = '', split = false): string {
  return `<!doctype html><html lang="${lang}" dir="${lang === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<link rel="preload" href="/fonts/${lang === 'he' ? 'heebo-hebrew' : 'inter-latin'}.woff2" as="font" type="font/woff2" crossorigin>${head}
<style>${STYLE}</style></head><body><header class="top"><a class="brand" href="/?lang=${lang}"><img class="mark" src="/demo/open-ledger-symbol.svg" alt="" width="30" height="30"><img class="word" src="/demo/open-ledger-wordmark.svg" alt="" width="59" height="22"><span class="sr-only">${BRAND_ALT}</span></a></header><main${split ? ' class="split"' : ''}>${body}</main></body></html>`;
}

/** R63: the navy panel beside the gate and code forms. Below the form on a phone. */
const PANEL = {
  en: {
    h: 'What you get in the demo',
    points: ['A sample business with a year of real-looking data.', 'Nothing to install. It opens in your browser.', 'Your drafts are deleted 30 minutes after you leave.'],
    alt: 'The Open Ledger dashboard with the sample business',
  },
  he: {
    h: 'מה מקבלים בהדגמה',
    points: ['עסק לדוגמה עם שנה של נתונים שנראים אמיתיים.', 'אין מה להתקין. הכול נפתח בדפדפן.', 'הטיוטות שלכם נמחקות 30 דקות אחרי שתצאו.'],
    alt: 'לוח הבקרה של Open Ledger עם העסק לדוגמה',
  },
};

function panel(lang: Lang): string {
  const t = PANEL[lang];
  return `<aside class="panel" aria-label="${esc(t.h)}"><h2>${esc(t.h)}</h2><ul>${t.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><div class="shot"><img src="/demo/dashboard${lang === 'he' ? '-he' : ''}.webp" alt="${esc(t.alt)}" width="1440" height="960" loading="lazy" decoding="async"></div></aside>`;
}

const G = {
  en: {
    title: (p: string) => `Try ${p}`,
    lead: 'A full Ledger with sample clients, invoices and contracts. The sample data is read-only. Your own drafts are private and deleted 30 minutes after you leave.',
    name: 'Name',
    namePh: 'Your name',
    email: 'Email',
    emailPh: 'you@company.com',
    enter: 'Enter the demo',
    privacy: 'Privacy notice',
    other: 'עברית',
    codeHint: 'We email you a 6-digit code to enter.',
    noRealData: 'Do not enter real personal data in the demo.',
  },
  he: {
    title: (p: string) => `נסו את ${p}`,
    lead: 'Ledger מלא עם לקוחות, חשבוניות והסכמים לדוגמה. נתוני הדוגמה לקריאה בלבד. הטיוטות שלכם פרטיות ונמחקות 30 דקות אחרי שתצאו.',
    name: 'שם',
    namePh: 'השם שלך',
    email: 'אימייל',
    emailPh: 'you@company.com',
    enter: 'כניסה להדגמה',
    privacy: 'הודעת פרטיות',
    other: 'English',
    codeHint: 'נשלח אליכם במייל קוד בן 6 ספרות לכניסה.',
    noRealData: 'אל תזינו בהדגמה מידע אישי אמיתי.',
  },
};

export function gatePageHtml(env: Env, lang: Lang, opts: { error?: string | null; name?: string; email?: string } = {}): string {
  const t = G[lang];
  const texts = demoTexts(env);
  const siteKey = (env.TURNSTILE_SITE_KEY ?? '').trim();
  const turnstile = siteKey ? `<div class="cf-turnstile" data-sitekey="${esc(siteKey)}" data-language="${lang}" style="margin-top:14px"></div>` : '';
  // The app opens in the language picked here.
  const remember = `<script>try{localStorage.setItem('open-ledger-il-locale','${lang}')}catch(e){}</script>`;
  const head = remember + (siteKey ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : '');
  return shell(
    lang,
    t.title(texts.product),
    `<div class="card">
<h1>${esc(t.title(texts.product))}</h1>
<p class="muted">${esc(t.lead)}</p>
<form method="post" action="/api/demo/enter" onsubmit="var b=this.querySelector('button[type=submit]');if(b.disabled)return false;b.disabled=true">
<input type="hidden" name="lang" value="${lang}">
<label class="f" for="name">${esc(t.name)}</label><input type="text" id="name" name="name" required maxlength="200" autocomplete="name" placeholder="${esc(t.namePh)}" value="${esc(opts.name ?? '')}">
<label class="f" for="email">${esc(t.email)}</label><input type="email" id="email" name="email" required maxlength="200" autocomplete="email" placeholder="${esc(t.emailPh)}" value="${esc(opts.email ?? '')}">
${env.MAIL_API_KEY ? `<p class="muted" style="margin:6px 0 0">${esc(t.codeHint)}</p>` : ''}
<label class="check"><input type="checkbox" name="consent" value="yes"><span>${esc(lang === 'he' ? texts.consentHe : texts.consentEn)}</span></label>
${turnstile}
${opts.error ? `<p class="err" role="alert">${esc(opts.error)}</p>` : ''}
<button class="btn-accent" type="submit">${esc(t.enter)}</button>
</form>
<p class="muted links">${esc(t.noRealData)}</p>
<p class="muted links"><a href="/privacy?lang=${lang}">${esc(t.privacy)}</a> · <a href="/?lang=${lang === 'he' ? 'en' : 'he'}">${esc(t.other)}</a></p>
</div>${panel(lang)}`,
    head,
    true,
  );
}

export function codePageHtml(lang: Lang, email: string, error?: string | null): string {
  const en = lang === 'en';
  return shell(
    lang,
    en ? 'Check your email' : 'בדקו את המייל',
    `<div class="card">
<h1>${en ? 'Check your email' : 'בדקו את המייל'}</h1>
<p class="muted">${en ? `We emailed a 6-digit code to ${esc(email)}. Type it to enter the demo.` : `שלחנו קוד בן 6 ספרות אל ${esc(email)}. הקלידו אותו כדי להיכנס להדגמה.`}</p>
<form method="post" action="/api/demo/verify" onsubmit="var b=this.querySelector('button[type=submit]');if(b.disabled)return false;b.disabled=true">
<input type="hidden" name="lang" value="${lang}"><input type="hidden" name="email" value="${esc(email)}">
<label class="f" for="code">${en ? 'Code' : 'קוד'}</label><input type="text" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required autofocus${error ? ' aria-invalid="true" aria-describedby="code-err"' : ''}>
${error ? `<p class="err" id="code-err" role="alert">${esc(error)}</p>` : ''}
<button class="btn-accent" type="submit">${en ? 'Enter the demo' : 'כניסה להדגמה'}</button>
</form>
<p class="muted links">${en ? 'No email? Check the spam folder, or' : 'לא הגיע מייל? בדקו בספאם, או'} <a href="/?lang=${lang}">${en ? 'start over for a new code' : 'התחילו מחדש לקוד חדש'}</a></p>
</div>${panel(lang)}`,
    '',
    true,
  );
}

export function messagePageHtml(lang: Lang, title: string, body: string): string {
  return shell(lang, title, `<div class="card"><h1>${esc(title)}</h1><p>${esc(body)}</p><p class="links"><a href="/">${lang === 'he' ? 'לדף הפתיחה' : 'Back to the demo'}</a></p></div>`);
}

/** A privacy notice template. Plain: what is stored, why, for how long, and how to unsubscribe. */
export function privacyPageHtml(env: Env, lang: Lang): string {
  const t = demoTexts(env);
  const contact = (env.DEMO_PRIVACY_CONTACT ?? '').trim();
  if (lang === 'he') {
    return shell(
      'he',
      'הודעת פרטיות',
      `<div class="card prose"><h1>הודעת פרטיות</h1>
<p>ההדגמה של ${esc(t.product)} מופעלת על ידי ${esc(t.sender)}.</p>
<h2>מה נשמר</h2><ul><li>השם והאימייל שהזנתם בכניסה.</li><li>כתובת ה-IP, סוג הדפדפן ושעת הכניסה.</li><li>התשובה לתיבת העדכונים, נוסח התיבה ושעת התשובה, ואם אישרתם או הסרתם את עצמכם.</li><li>מה שיצרתם בתוך ההדגמה.</li></ul>
<h2>למה</h2><p>כדי לפתוח לכם את ההדגמה עם טיוטות פרטיות, ולמנוע שימוש לרעה. עדכונים והצעות נשלחים רק אם סימנתם את התיבה ואישרתם במייל.</p>
<h2>לכמה זמן</h2><p>מה שיצרתם בהדגמה נמחק 30 דקות אחרי שיצאתם, ובכל מקרה כל לילה ב-03:00. השם, האימייל ותיעוד ההסכמה נשמרים עד שתבקשו למחוק אותם.</p>
<h2>הסרה</h2><p>בכל מייל מאיתנו יש קישור הסרה.${contact ? ` אפשר גם לכתוב אל ${esc(contact)}.` : ''}</p>
<p class="links"><a href="/?lang=he">חזרה</a> · <a href="/privacy?lang=en">English</a></p></div>`,
    );
  }
  return shell(
    'en',
    'Privacy notice',
    `<div class="card prose"><h1>Privacy notice</h1>
<p>The ${esc(t.product)} demo is run by ${esc(t.sender)}.</p>
<h2>What we store</h2><ul><li>The name and email you type at the gate.</li><li>Your IP address, browser type and the time you entered.</li><li>Your answer to the updates box, the exact text of the box and the time, and whether you confirmed or unsubscribed.</li><li>What you create inside the demo.</li></ul>
<h2>Why</h2><p>To open the demo for you with private drafts and to stop abuse. Updates and offers go out only if you ticked the box and confirmed by email.</p>
<h2>For how long</h2><p>What you create in the demo is deleted 30 minutes after you leave, and every night at 03:00 Israel time in any case. Your name, email and consent record stay until you ask us to delete them.</p>
<h2>Unsubscribe</h2><p>Every email from us has an unsubscribe link.${contact ? ` You can also write to ${esc(contact)}.` : ''}</p>
<p class="links"><a href="/?lang=en">Back</a> · <a href="/privacy?lang=he">עברית</a></p></div>`,
  );
}

/** R29: shown while the sample data builds. It reloads itself every 5 seconds. */
export function preparingPageHtml(lang: Lang): string {
  const en = lang === 'en';
  return shell(
    lang,
    en ? 'Preparing the sample data' : 'מכינים את נתוני הדוגמה',
    `<div class="card"><h1>${en ? 'Preparing the sample data, one moment' : 'מכינים את נתוני הדוגמה, רגע אחד'}</h1><p class="muted">${en ? 'This page refreshes by itself.' : 'הדף מתרענן לבד.'}</p></div>`,
    '<meta http-equiv="refresh" content="5">',
  );
}

export function misconfiguredPageHtml(): string {
  return shell('en', 'Demo misconfigured', '<div class="card"><h1>Demo misconfigured</h1><p>This demo is not available right now.</p></div>');
}
