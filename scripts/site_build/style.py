"""The product site's CSS, inlined in every page, and the favicon."""

# R62: the header logo is the Open Ledger symbol and wordmark (site/assets/brand, the files from
# Brand/open-ledger, without their C2PA metadata). build.py writes the <img> tags with fingerprinted URLs.
CSS = '''
:root { /* Open Ledger tokens (Brand/open-ledger/BRAND.md), the same values as the app's tokens.css. */
  --primary: #142e4a; --primary-hover: #1c4266; --primary-deep: #0b1727; --hero-top: #eaf1f9; --badge-tint: #e6f6f2; --on-navy: #c9d6e4; --accent: #20b69b; --accent-hover: #1ca08a; --accent-ink: #0e7865; --accent-tint: #e6f5f1;
  --bg: #f6f8fb; --bg-2: #eef2f6; --surface: #ffffff; --surface-2: #eef2f6; --border: #e3e8ef; --border-soft: #e3e8ef;
  --text: #172b3d; --text-dim: #5f6f85; --text-mute: #5f6f85; --blue: #142e4a; --blue-soft: #e8f0f8; --green: #0e7865; --green-2: #0e7865;
  --success: #147a55; --success-tint: #e6f3ee; --warning: #946112; --warning-tint: #f8efe3; --info: #2f6daa;
  --orange: #946112; --purple: #2f6daa; --radius: 10px; --maxw: 1160px; --shadow: 0 24px 56px -32px rgba(20,46,74,.38); color-scheme: light; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: Inter, Heebo, system-ui, "Segoe UI", Arial, sans-serif; font-weight: 400; line-height: 1.6; font-size: 16px; -webkit-font-smoothing: antialiased; }
a { color: inherit; }
img { max-width: 100%; height: auto; display: block; }
code { direction: ltr; unicode-bidi: isolate; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .9em; background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px; padding: 1px 6px; }
.wrap { max-width: var(--maxw); margin: 0 auto; padding: 0 22px; }
header { position: sticky; top: 0; z-index: 40; background: rgba(255,255,255,.94); backdrop-filter: blur(12px); border-bottom: 1px solid var(--border-soft); }
.nav { display: flex; align-items: center; justify-content: space-between; gap: 18px; height: 68px; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: -.01em; text-decoration: none; white-space: nowrap; }
.brand img { display: block; flex: 0 0 auto; }
.brand .mark { width: 30px; height: 30px; }
.brand .word { height: 22px; width: auto; }
@media (max-width: 380px) { .brand .word { display: none; } }
.nav-links { display: flex; gap: 24px; font-size: 14.5px; font-weight: 500; color: var(--text-dim); }
.nav-links a { text-decoration: none; }
.nav-links a:hover { color: var(--text); }
.nav-end { display: flex; align-items: center; gap: 10px; }
.lang { font-size: 14px; color: var(--text-dim); text-decoration: none; padding: 8px 10px; }
.lang:hover { color: var(--text); }
@media (max-width: 1080px) { .nav-links { display: none; } }
/* Phones: a menu button opens the same links in a panel under the sticky header. */
.menu-btn { display: none; width: 44px; height: 44px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); cursor: pointer; align-items: center; justify-content: center; padding: 0; }
.menu-btn span, .menu-btn span::before, .menu-btn span::after { display: block; width: 18px; height: 2px; background: var(--text); border-radius: 2px; position: relative; content: ''; transition: transform .2s, opacity .2s; }
.menu-btn span::before { position: absolute; top: -6px; }
.menu-btn span::after { position: absolute; top: 6px; }
.menu-btn[aria-expanded=true] span { background: transparent; }
.menu-btn[aria-expanded=true] span::before { transform: translateY(6px) rotate(45deg); }
.menu-btn[aria-expanded=true] span::after { transform: translateY(-6px) rotate(-45deg); }
.mobile-nav { display: none; }
@media (max-width: 1080px) {
  .menu-btn { display: inline-flex; }
  .nav-end .lang { display: none; }
  .mobile-nav.open { display: block; border-top: 1px solid var(--border-soft); background: var(--surface); box-shadow: 0 12px 24px -16px rgba(15,23,42,.35); }
  .mobile-nav a { display: flex; align-items: center; min-height: 48px; padding: 0 22px; text-decoration: none; color: var(--text); font-size: 16px; border-bottom: 1px solid var(--border-soft); }
  .mobile-nav a[aria-current=page] { font-weight: 600; color: var(--primary); box-shadow: inset 3px 0 0 var(--accent); }
  .mobile-nav .mobile-cta { display: flex; gap: 10px; padding: 14px 22px; border-bottom: 1px solid var(--border-soft); }
  .mobile-nav .mobile-cta a { flex: 1; min-height: 44px; padding: 0 12px; border-bottom: 0; justify-content: center; font-size: 15px; }
  .mobile-nav .mobile-cta a.btn-primary { color: #ffffff; }
  .mobile-nav .mobile-cta a.btn-accent { color: var(--primary); }
}
@media (max-width: 1080px) { .nav-end .nav-gh, .nav-end .nav-demo { display: none; } }
@media (max-width: 480px) { .nav-end .btn-sm { display: none; } }
.mobile-cta { display: none; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px; padding: 0 18px; border-radius: 8px; font-weight: 600; font-size: 15px; line-height: 1.2; text-decoration: none; border: 1px solid transparent; cursor: pointer; transition: border-color .15s, background .15s, color .15s; }
.btn:focus-visible, a:focus-visible, button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.btn-primary { background: var(--primary); color: #ffffff; }
.btn-primary:hover { background: var(--primary-hover); }
.btn-ghost { background: var(--surface); border-color: var(--border); color: var(--text); }
/* R63: the setup call to action. Teal with navy text (white on teal fails 4.5:1). The same on the navy bands. */
.btn-accent { background: var(--accent); color: var(--primary); }
.btn-accent:hover { background: var(--accent-hover); color: var(--primary-deep); } /* navy on the hover teal is 4.2:1, the deep navy 5.5:1 */
.btn-ghost:hover { border-color: var(--text-mute); }
.btn-sm { min-height: 36px; padding: 0 14px; font-size: 14px; border-radius: 8px; }
.hero { padding: 72px 0 44px; text-align: center; }
.badge { display: inline-flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--text-dim); background: var(--badge-tint); border: 1px solid #cdebe3; border-radius: 8px; padding: 6px 12px; margin-bottom: 22px; font-weight: 500; }
.badge b { color: var(--accent-ink); font-weight: 600; }
.badge .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); flex: 0 0 auto; }
h1, h2 { text-wrap: balance; }
h1 { font-size: clamp(32px, 4.6vw, 44px); line-height: 1.15; letter-spacing: -.02em; margin: 0 0 16px; font-weight: 700; color: var(--primary); }
.lead { font-size: clamp(16px, 2vw, 19px); color: var(--text-dim); max-width: 680px; margin: 0 auto 28px; }
.cta { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; margin-bottom: 26px; }
.shot { margin: 48px auto 0; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: var(--shadow); background: var(--surface); }
.shot img { width: 100%; }
.shot-cap { font-size: 13px; color: var(--text-mute); text-align: center; margin-top: 12px; }
section { padding: 88px 0; }
section + section { border-top: 1px solid var(--border-soft); }
section.plain { padding-top: 24px; border-top: 0; }
.sec-head { text-align: center; max-width: 620px; margin: 0 auto 40px; }
.sec-head.sub { margin-top: 80px; }
.eyebrow { font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--accent-ink); font-weight: 600; margin-bottom: 10px; }
[dir=rtl] .eyebrow, [dir=rtl] th { letter-spacing: 0; }
h2 { font-size: clamp(24px, 3vw, 30px); line-height: 1.25; letter-spacing: -.015em; margin: 0 0 10px; font-weight: 700; color: var(--primary); }
h3 { color: var(--text); }
.sec-head p { color: var(--text-dim); margin: 0; font-size: 17px; }
.sec-head p:empty { display: none; }
#financy a:not(.btn) { color: var(--blue); text-underline-offset: 3px; }
/* Hero links: three equal secondary buttons under the demo button. */
.cta-links .btn { min-width: 0; }
.btn-setup { border-color: var(--border); color: var(--primary); }
.btn-setup:hover { border-color: var(--primary); }
/* Highlights: six items, no boxes. */
.features { display: grid; grid-template-columns: repeat(3, 1fr); gap: 36px 40px; max-width: 980px; margin: 0 auto; }
@media (max-width: 860px) { .features { grid-template-columns: repeat(2, 1fr); gap: 28px 24px; } }
@media (max-width: 520px) { .features { grid-template-columns: 1fr; } }
.feat .ico { width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; margin-bottom: 12px; background: var(--accent-tint); font-size: 18px; color: var(--accent-ink); }
.feat h3 { margin: 0 0 6px; font-size: 16px; font-weight: 600; letter-spacing: -.01em; }
.feat p { margin: 0; color: var(--text-dim); font-size: 15px; }
/* Every feature: closed groups the reader opens. */
.flist { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px 32px; max-width: 1080px; margin: 0 auto; align-items: start; }
@media (max-width: 960px) { .flist { grid-template-columns: repeat(2, 1fr); } }
/* Every group open, so crawlers and readers see the whole list. Headings line up across a row. */
.fgroup { border-top: 2px solid var(--border); padding-top: 14px; }
.fgroup h3 { margin: 0 0 10px; font-size: 16px; font-weight: 650; }
.fgroup ul { list-style: none; margin: 0; padding: 0; }
.fgroup li { position: relative; padding-inline-start: 22px; margin: 6px 0; color: var(--text-dim); font-size: 14.5px; line-height: 1.5; }
.fgroup li::before { content: '\\2713'; position: absolute; inset-inline-start: 0; color: var(--green); font-weight: 700; }
/* Phones: two narrow columns, smaller text, so the list fits in a few screens. */
@media (max-width: 640px) {
  .flist { gap: 20px 16px; }
  .fgroup { padding-top: 10px; }
  .fgroup h3 { font-size: 14px; margin-bottom: 6px; }
  .fgroup li { font-size: 12.5px; line-height: 1.4; margin: 4px 0; padding-inline-start: 16px; }
}
/* Phones, right under the main screenshot. */
/* R63: the phone strip. A centred row on desktop. On a phone one line that scrolls sideways and snaps to each phone. */
.phones { display: flex; justify-content: center; align-items: flex-start; gap: 28px; max-width: 1000px; margin: 0 auto; }
.phone { margin: 0; flex: 0 1 220px; min-width: 0; }
@media (max-width: 900px) {
  .phones { justify-content: flex-start; overflow-x: auto; scroll-snap-type: x mandatory; gap: 16px; margin: 0 -22px; padding: 4px 22px 14px; scrollbar-width: none; }
  .phones::-webkit-scrollbar { display: none; }
  .phone { flex: 0 0 58%; scroll-snap-align: center; }
}
.phone .frame { background: #0b1727; border-radius: 30px; padding: 8px; box-shadow: var(--shadow); }
.phone img { width: 100%; height: auto; border-radius: 23px; }
.phone figcaption { padding: 14px 4px 0; text-align: center; font-size: 13.5px; color: var(--text-mute); line-height: 1.45; }
.phone figcaption b { display: block; color: var(--text); font-size: 15px; font-weight: 650; margin-bottom: 2px; }
@media (max-width: 620px) { .phone .frame { border-radius: 22px; padding: 5px; } .phone img { border-radius: 18px; } .phone figcaption { font-size: 12px; } .phone figcaption b { font-size: 13.5px; } }
/* Screenshots: image first, one caption line. */
.gallery { display: grid; grid-template-columns: 1fr 1fr; gap: 40px 28px; align-items: start; }
@media (max-width: 820px) { .gallery { grid-template-columns: 1fr; } }
.gcard { margin: 0; }
.gcard img { width: 100%; border: 1px solid var(--border); border-radius: 10px; }
.gcard figcaption { padding: 12px 2px 0; color: var(--text-dim); font-size: 14.5px; }
.gcard figcaption b { color: var(--text); font-weight: 650; }
/* Rules: a checked list in two columns. */
.rules { list-style: none; padding: 0; margin: 0 auto; max-width: 980px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px 40px; }
@media (max-width: 760px) { .rules { grid-template-columns: 1fr; } }
.rules li { position: relative; padding-inline-start: 34px; }
.rules li::before { content: '\\2713'; position: absolute; inset-inline-start: 0; top: 1px; width: 22px; height: 22px; border-radius: 50%; background: var(--success-tint); color: var(--success); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
.rules b { display: block; font-weight: 650; margin-bottom: 2px; }
.rules span { color: var(--text-dim); font-size: 14.5px; }
/* How it works: numbered steps without boxes. */
.steps { list-style: none; counter-reset: step; padding: 0; margin: 0 auto 36px; max-width: 980px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px 40px; }
@media (max-width: 760px) { .steps { grid-template-columns: 1fr; } }
.step { counter-increment: step; }
.path-h { max-width: 980px; margin: 8px auto 18px; font-size: 19px; font-weight: 650; }
.table-scroll { overflow-x: auto; max-width: 980px; margin: 0 auto; }
table.compare { min-width: 640px; }
table.compare td, table.compare th { padding-inline: 10px; }
table.compare th[scope=row] { color: var(--text); font-size: 14.5px; text-transform: none; letter-spacing: 0; font-weight: 650; }
table.compare td:nth-child(3), table.compare thead th:nth-child(3) { background: var(--blue-soft); }
.step::before { content: counter(step); width: 32px; height: 32px; border-radius: 8px; background: var(--primary); color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 14px; margin-bottom: 12px; }
.step h3 { margin: 0 0 6px; font-size: 17px; font-weight: 650; }
.step p { margin: 0; color: var(--text-dim); font-size: 15px; }
.cmd { display: flex; align-items: center; gap: 12px; max-width: 640px; margin: 0 auto; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px 12px 12px 16px; direction: ltr; }
.cmd code { font-size: 13px; color: var(--text-dim); overflow-x: auto; white-space: nowrap; flex: 1; text-align: left; background: none; border: 0; padding: 0; }
.cmd button { background: var(--surface-2); border: 1px solid var(--border); color: var(--text-dim); border-radius: 8px; padding: 7px 12px; font: inherit; font-size: 13px; cursor: pointer; flex: 0 0 auto; }
.cmd button:hover { color: var(--text); border-color: var(--text-mute); }
.cmd-note { font-size: 13px; color: var(--text-mute); margin-top: 10px; text-align: center; }
table { width: 100%; max-width: 980px; margin: 0 auto; border-collapse: collapse; font-size: 14.5px; font-variant-numeric: tabular-nums; }
th, td { text-align: start; padding: 13px 4px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { color: var(--text-mute); font-weight: 500; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; }
td:first-child { width: 36%; padding-inline-end: 18px; }
td b { font-weight: 600; }
td span { color: var(--text-dim); }
.tag { display: inline-block; font-size: 11.5px; font-weight: 600; border-radius: 6px; padding: 1px 8px; margin-inline-start: 8px; border: 1px solid var(--border); color: var(--text-mute); vertical-align: 1px; }
.tag.req { color: var(--accent-ink); border-color: var(--accent); }
@media (max-width: 620px) { td { display: block; border-bottom: 0; padding: 4px 0; width: auto !important; } tr { display: block; border-bottom: 1px solid var(--border); padding: 10px 0; } thead { display: none; } }
/* Workers Paid, registration and limits, closed by default. */
.more { max-width: 980px; margin: 28px auto 0; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
.more summary { cursor: pointer; padding: 16px 20px; font-weight: 600; }
.more-body { padding: 0 20px 18px; color: var(--text-dim); font-size: 14.5px; }
.more-body h3 { color: var(--text); font-size: 15.5px; margin: 18px 0 6px; }
.more-body p { margin: 0 0 8px; }
.more-body ul { margin: 0; padding-inline-start: 20px; }
.more-body li { margin: 4px 0; }
.more-body a { color: var(--blue); }
.refs { border-top: 1px solid var(--border-soft); margin-top: 12px; padding-top: 10px; font-size: 13px; color: var(--text-mute); }
.refs b { color: var(--text-dim); font-weight: 600; }
.refs ol { margin: 6px 0 0; padding-inline-start: 20px; }
.refs q { color: var(--text-dim); unicode-bidi: isolate; }
.more-body sup a { text-decoration: none; font-size: 11px; }
.refs li:target { background: var(--surface-2); border-radius: 6px; }
/* Pricing. */
#options { background: var(--bg-2); }
.plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; max-width: 1080px; margin: 0 auto; }
@media (max-width: 900px) { .plans { grid-template-columns: 1fr; max-width: 520px; } }
.plan { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 28px; display: flex; flex-direction: column; }
.plans-2 { grid-template-columns: repeat(2, 1fr); max-width: 860px; }
@media (max-width: 720px) { .plans-2 { grid-template-columns: 1fr; } }
.plan-main { border: 2px solid var(--primary); }
.plan h3 { margin: 0; font-size: 16px; font-weight: 600; }
.price { font-size: 36px; font-weight: 700; letter-spacing: -.02em; margin: 6px 0 14px; color: var(--primary); font-variant-numeric: tabular-nums; }
.price span { font-size: 15px; font-weight: 500; color: var(--text-mute); }
.price .was { font-size: 22px; font-weight: 600; color: var(--text-mute); text-decoration: line-through; margin-inline-end: 6px; }
.promo { display: inline-block; font-size: 13px; font-weight: 700; padding: 4px 10px; border-radius: 6px; background: var(--warning-tint); color: var(--warning); margin-bottom: 8px; }
.plan ul { list-style: none; margin: 0 0 22px; padding: 0; flex: 1; }
.plan li { position: relative; padding-inline-start: 22px; margin: 8px 0; color: var(--text-dim); font-size: 15px; }
.plan li::before { content: '\\2713'; position: absolute; inset-inline-start: 0; color: var(--green); font-weight: 700; }
.plan li.limit { background: var(--warning-tint); color: var(--warning); font-weight: 600; border-radius: 6px; padding: 6px 10px; padding-inline-start: 32px; }
.plan li.limit::before { content: '\\2212'; inset-inline-start: 12px; top: 6px; color: var(--warning); }
.final { text-align: center; }
.final .cta { margin-top: 26px; margin-bottom: 0; }
footer { border-top: 1px solid var(--border-soft); padding: 34px 0 46px; color: var(--text-mute); font-size: 14px; }
.foot-pages { display: flex; flex-wrap: wrap; gap: 4px 22px; margin-bottom: 18px; }
.foot-pages a { color: var(--text); text-decoration: none; font-weight: 600; padding: 8px 0; }
.foot-pages a:hover { color: var(--accent-ink); }
.foot { display: flex; justify-content: space-between; align-items: center; gap: 18px; flex-wrap: wrap; }
.foot a { color: var(--text-dim); text-decoration: none; margin-inline-end: 18px; display: inline-block; padding: 6px 0; }
.foot a:hover { color: var(--text); }
.toast { position: fixed; left: 50%; bottom: 26px; transform: translate(-50%, 20px); opacity: 0; pointer-events: none; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 10px 18px; font-size: 14px; transition: opacity .2s, transform .2s; }
.toast.on { opacity: 1; transform: translate(-50%, 0); }
.btn-lg { min-height: 48px; padding: 0 28px; font-size: 16px; border-radius: 8px; }
.cta-demo { margin-bottom: 10px; }
.demo-note { font-size: 14px; color: var(--text-mute); margin: 0 0 22px; }
/* R63: the hero buttons and the price line under them. On a phone the buttons stack full width, setup first. */
.hero-cta { align-items: center; margin-bottom: 14px; }
.price-line { font-size: 14px; color: var(--text-dim); margin: 0 0 8px; }
.price-line b { color: var(--text); font-weight: 600; }
.price-line .was { color: var(--text-mute); margin-inline-end: 2px; }
.mid-cta { padding: 44px 0 40px; background: var(--surface); text-align: center; }
.mid-cta .cta { margin-bottom: 14px; }
.mid-cta .price-line { margin: 0; }
@media (max-width: 640px) { .mid-cta .cta { flex-direction: column; align-items: stretch; } .mid-cta .btn { width: 100%; } }
.code-link { display: inline-block; margin-top: 12px; font-size: 14px; font-weight: 600; color: var(--accent-ink); text-align: center; }
@media (max-width: 640px) { .hero-cta { flex-direction: column; align-items: stretch; } .hero-cta .btn { width: 100%; } }
@media (max-width: 640px) { .btn-demo { width: 100%; } .cta-links { flex-direction: column; } .cta-links .btn { width: 100%; } }
.setup-form { max-width: 860px; margin: 24px auto 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 24px; display: grid; gap: 14px; grid-template-columns: 1fr 1fr; scroll-margin-top: 84px; }
.setup-form h3 { grid-column: 1 / -1; margin: 0; }
.setup-form label { display: grid; gap: 6px; font-size: 14px; color: var(--text-dim); }
.setup-form .full { grid-column: 1 / -1; }
.setup-form input, .setup-form select, .setup-form textarea { font: inherit; min-height: 42px; padding: 9px 12px; border: 1px solid var(--border); border-radius: 8px; background: #fff; color: var(--text); }
.setup-form .hp { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
.setup-form .status { grid-column: 1 / -1; margin: 0; font-size: 14px; color: var(--text-dim); }
@media (max-width: 640px) { .setup-form { grid-template-columns: 1fr; } }
/* R62 home: the product frame, cards, the showcase, the final band and the footer. */
.hero-shot { max-width: 1080px; margin: 44px auto 0; position: relative; isolation: isolate; }
/* R63: the hero on a soft brand band, with a faint teal glow behind the dashboard frame. Light mode only. */
.hero-band { background: linear-gradient(180deg, var(--hero-top) 0%, var(--bg) 78%); overflow-x: clip; } /* the glow never widens the page */
.hero-shot::before { content: ''; position: absolute; z-index: -1; inset: -12% -8% -6%; background: radial-gradient(ellipse at 50% 45%, rgba(32,182,155,.16), rgba(32,182,155,0) 62%); pointer-events: none; }
h1 .promise { color: var(--accent-ink); }
/* R63: the phone strip on a navy band, white headings and captions, the phones on top. */
.phones-band { background: var(--primary); border-top: 0; }
section + section.phones-band, .phones-band + section { border-top: 0; }
.phones-band .sec-head h2 { color: #ffffff; }
.phones-band .sec-head p, .phones-band .eyebrow { color: var(--on-navy); }
.phones-band .phone .frame { box-shadow: 0 0 0 1px rgba(255,255,255,.16), 0 24px 48px -28px rgba(0,0,0,.6); }
.phones-band .phone figcaption { color: var(--on-navy); }
.phones-band .phone figcaption b { color: #ffffff; }
.browser { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow); overflow: hidden; }
.browser-bar { display: flex; gap: 6px; align-items: center; height: 30px; padding: 0 14px; border-bottom: 1px solid var(--border); background: var(--bg); direction: ltr; }
.browser-bar i { width: 9px; height: 9px; border-radius: 50%; background: #cfd7e2; }
.browser img { width: 100%; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; max-width: 1080px; margin: 0 auto; }
@media (max-width: 900px) { .cards { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 600px) { .cards { grid-template-columns: 1fr; gap: 12px; } }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 24px; }
.card .ico { width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; background: var(--accent-tint); color: var(--accent-ink); margin-bottom: 14px; }
.card .ico svg { width: 22px; height: 22px; }
.card h3 { margin: 0 0 6px; font-size: 16px; font-weight: 600; }
.card p { margin: 0; color: var(--text-dim); font-size: 15px; }
.showcase { display: grid; grid-template-columns: repeat(2, 1fr); gap: 36px 28px; max-width: 1080px; margin: 0 auto; align-items: start; }
@media (max-width: 760px) { .showcase { grid-template-columns: 1fr; gap: 28px; } }
.showcase figure { margin: 0; }
.showcase figcaption { padding: 12px 2px 0; color: var(--text-dim); font-size: 14.5px; }
.showcase figcaption b { display: block; color: var(--text); font-weight: 600; }
.showcase .browser { box-shadow: none; }
.phone-panel { aspect-ratio: 1440 / 990; background: var(--bg-2); border: 1px solid var(--border); border-radius: 12px; display: flex; align-items: flex-start; justify-content: center; overflow: hidden; padding-top: 28px; }
.phone-panel picture, .phone-panel > img { width: 44%; }
.phone-panel img { width: 100%; border: 7px solid #0b1727; border-bottom: 0; border-radius: 22px 22px 0 0; }
#ai, #options { background: var(--bg-2); }
.price-note { text-align: center; color: var(--text-dim); margin: 24px 0 0; font-weight: 500; }
.final-cta { background: var(--primary); color: #ffffff; text-align: center; border-top: 0; }
.final-cta h2 { color: #ffffff; }
.final-cta p { color: #c9d6e4; margin: 0 0 24px; font-size: 17px; }
.final-cta .cta { margin: 0; }
.btn-inverse { background: #ffffff; color: var(--primary); }
.btn-inverse:hover { background: #e6edf5; }
.btn-outline-inverse { border-color: rgba(255,255,255,.55); color: #ffffff; }
.btn-outline-inverse:hover { border-color: #ffffff; }
.final-cta + footer { border-top: 0; }
.foot-top { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; margin-bottom: 18px; }
.foot-main { display: flex; flex-wrap: wrap; gap: 4px 22px; }
.foot-main a { color: var(--text); text-decoration: none; font-weight: 600; padding: 8px 0; }
.foot-main a:hover { color: var(--accent-ink); }
.foot-pages { border-top: 1px solid var(--border-soft); padding-top: 14px; }
.foot-pages a { font-weight: 500; color: var(--text-dim); font-size: 13.5px; }
/* R62 inner pages: feature grids are cards, single product shots get the window bar. */
.feat { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 22px; }
.features { gap: 20px; max-width: 1080px; }
.shot::before { content: ''; display: block; height: 30px; border-bottom: 1px solid var(--border); background-color: var(--bg); background-image: radial-gradient(circle, #cfd7e2 4px, transparent 4.5px), radial-gradient(circle, #cfd7e2 4px, transparent 4.5px), radial-gradient(circle, #cfd7e2 4px, transparent 4.5px); background-size: 10px 10px; background-repeat: no-repeat; background-position: 14px 50%, 29px 50%, 44px 50%; }
.gcard img { box-shadow: none; }
section[id] { scroll-margin-top: 72px; }
.setup-form input:focus-visible, .setup-form select:focus-visible, .setup-form textarea:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; border-color: var(--primary); }
/* Phones: shorter sections and cards, and on the pricing cards the paid installer plan comes first. */
@media (max-width: 640px) {
  .wrap { padding: 0 16px; }
  .phones { margin: 0 -16px; padding: 4px 16px 14px; } /* R63: the strip bleeds to the edge of the 16px wrap, never past it */
  section { padding: 44px 0; }
  .sub { margin-top: 40px; }
  .hero { padding: 40px 0 28px; }
  h2 { font-size: 24px; }
  .lead { margin-bottom: 20px; }
  .plans { gap: 12px; }
  .plan { padding: 18px; }
  .plan-main { order: -1; }
  .price { font-size: 30px; margin: 2px 0 8px; }
  .price .was { font-size: 18px; }
  .plan ul { margin-bottom: 14px; }
  .plan li { margin: 4px 0; font-size: 14.5px; line-height: 1.45; }
  .setup-form { padding: 16px; gap: 10px; margin-top: 16px; }
  .setup-form input, .setup-form select, .setup-form textarea { padding: 9px 11px; }
  .facts { padding: 14px 16px; }
  .btn-lg { min-height: 48px; padding: 0 22px; font-size: 16px; }
  footer { padding: 24px 0 32px; }
}
'''

# The favicon: the app icon, with a white plate behind the cut-out symbol (as the app's PNG icons do).
FAVICON = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 350 344">
<rect x="35" y="34" width="280" height="276" fill="#ffffff"/>
<path fill="#142E4A" fill-rule="evenodd" d="M54.3 341.9C34.7 338.6 17.1 325.4 8.6 307.5C2.2 294.2 2.5 300.6 2.5 172.0L2.5 54.5L4.8 47.0C11.0 27.1 24.9 12.8 45.0 5.6L53.5 2.5L176.0 2.5L298.5 2.5L306.5 5.2C325.2 11.6 338.8 25.1 346.3 44.6L348.5 50.5L348.8 169.0C349.0 253.1 348.8 289.2 348.0 293.5C345.0 309.8 331.2 327.9 316.0 335.4C300.6 343.0 311.1 342.4 178.5 342.6C113.0 342.7 57.2 342.4 54.3 341.9ZM211.9 294.9C229.8 284.9 246.0 275.7 247.8 274.3C250.5 272.3 251.0 271.2 251.0 267.9C251.0 265.4 250.3 263.3 249.0 262.0C246.3 259.3 237.5 255.0 234.7 255.0C233.4 255.0 219.9 261.1 204.7 268.5C189.5 275.9 176.2 282.0 175.3 282.0C174.4 282.0 161.6 275.9 146.9 268.5C132.1 261.1 119.2 255.0 118.0 255.0C115.0 255.0 104.4 260.6 102.6 263.2C100.3 266.5 100.6 270.8 103.3 273.2C104.6 274.3 120.4 283.8 138.6 294.1C165.8 309.7 172.2 313.0 175.4 313.0C178.6 313.0 185.2 309.7 211.9 294.9ZM162.1 252.1L165.0 249.1L164.8 183.8L164.5 118.5L162.3 115.4C160.7 113.2 154.6 109.4 140.3 102.0C129.4 96.3 110.0 86.1 97.2 79.3C83.2 71.8 72.8 66.8 71.0 66.8C67.0 66.7 63.5 68.6 62.1 71.7C60.7 74.7 60.7 96.5 62.0 99.1C62.7 100.3 78.3 108.7 100.9 120.0C126.6 132.8 139.5 139.8 140.9 141.6C142.8 144.0 143.0 145.4 142.8 151.9C142.5 158.9 142.3 159.5 139.7 161.0C137.0 162.5 136.4 162.2 102.7 145.2C83.9 135.8 67.5 128.0 66.3 128.0C62.2 128.0 61.0 130.5 61.0 139.1C61.0 143.5 61.5 148.0 62.0 149.1C62.7 150.3 78.3 158.7 100.9 170.0C126.2 182.6 139.5 189.8 140.9 191.6C143.9 195.4 144.0 207.0 141.0 210.0C139.9 211.1 138.3 212.0 137.4 212.0C136.5 212.0 120.9 204.4 102.6 195.0C84.3 185.6 68.3 178.0 67.0 178.0C65.7 178.0 63.8 178.7 62.8 179.7C61.3 181.1 61.0 182.9 61.0 193.1C61.0 204.7 61.1 205.0 63.8 207.9C67.3 211.7 152.3 254.9 156.3 255.0C158.1 255.0 160.2 253.9 162.1 252.1ZM242.4 232.5C281.1 213.4 288.2 209.5 289.5 207.0C290.6 204.9 291.0 201.0 291.0 193.3C291.0 181.3 289.8 178.0 285.5 178.0C284.1 178.0 268.1 185.4 249.9 194.6C214.3 212.3 211.9 213.1 209.2 208.0C207.3 204.3 208.1 193.7 210.5 190.9C212.2 189.0 241.2 174.4 276.7 157.4C282.8 154.5 288.5 151.1 289.4 149.8C290.5 148.2 291.0 145.3 291.0 139.9C291.0 130.7 290.5 129.1 287.3 127.9C285.3 127.2 279.7 129.7 250.9 144.1C214.3 162.3 211.9 163.2 209.3 158.0C208.6 156.6 208.0 153.2 208.0 150.5C208.0 141.1 207.6 141.4 250.2 120.3C281.7 104.7 288.8 100.8 289.8 98.6C290.5 97.0 291.0 91.4 291.0 84.5C291.0 73.3 290.9 73.0 288.1 69.8C283.6 64.7 280.0 65.3 265.0 73.4C258.1 77.2 243.5 84.9 232.5 90.7C196.4 109.7 190.5 113.1 188.5 115.8C186.6 118.4 186.5 120.3 186.2 184.1L186.0 249.8L189.1 252.4C190.8 253.8 193.2 255.0 194.5 255.0C195.9 255.0 217.4 244.9 242.4 232.5Z"/><path fill="#20B69B" fill-rule="evenodd" d="M165.8 309.1C145.7 298.5 104.3 273.9 102.6 271.6C101.1 269.6 100.9 268.5 101.6 265.8C102.4 263.0 103.7 261.9 110.2 258.5L118.0 254.5L145.5 268.3C160.6 275.8 174.1 282.0 175.4 282.0C176.8 282.0 190.1 275.9 205.1 268.5C220.0 261.1 233.1 255.0 234.2 255.0C237.1 255.0 247.7 260.7 249.4 263.2C251.7 266.4 251.4 270.8 248.7 273.2C246.7 275.0 197.7 302.8 183.8 310.0C180.6 311.7 176.9 313.0 175.6 313.0C174.2 313.0 169.8 311.3 165.8 309.1Z"/>
</svg>
'''
