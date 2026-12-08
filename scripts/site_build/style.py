"""The product site's CSS, inlined in every page, and the logo and favicon."""

LOGO = '''<svg viewBox="0 0 32 32" aria-hidden="true">
        <rect x="1" y="1" width="30" height="30" rx="8" fill="#141d2e" stroke="#26344b" stroke-width="1.5"/>
        <rect x="8" y="6" width="16" height="20" rx="2.5" fill="none" stroke="#4f93ff" stroke-width="2"/>
        <path d="M12 12h8M12 16h8" stroke="#35c46a" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 20h5" stroke="#9b6dff" stroke-width="2" stroke-linecap="round"/>
      </svg>'''

CSS = '''
:root { --bg: #f6f8fb; --bg-2: #eef2f7; --surface: #ffffff; --surface-2: #f1f4f9; --border: #dbe2ec; --border-soft: #e6ebf2;
  --text: #0f172a; --text-dim: #475569; --text-mute: #566477; --blue: #2563eb; --blue-soft: #2563eb; --green: #16a34a; --green-2: #15803d;
  --orange: #d97706; --purple: #7c3aed; --radius: 16px; --maxw: 1120px; --shadow: 0 24px 60px -28px rgba(15,23,42,.35); color-scheme: light; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: Heebo, "Segoe UI", Assistant, system-ui, sans-serif; font-weight: 400; line-height: 1.6; -webkit-font-smoothing: antialiased; }
a { color: inherit; }
img { max-width: 100%; height: auto; display: block; }
code { direction: ltr; unicode-bidi: isolate; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .9em; background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px; padding: 1px 6px; }
.wrap { max-width: var(--maxw); margin: 0 auto; padding: 0 22px; }
header { position: sticky; top: 0; z-index: 40; background: rgba(246,248,251,.86); backdrop-filter: blur(12px); border-bottom: 1px solid var(--border-soft); }
.nav { display: flex; align-items: center; justify-content: space-between; gap: 18px; height: 64px; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: -.01em; text-decoration: none; white-space: nowrap; }
.brand svg { width: 26px; height: 26px; flex: 0 0 auto; }
.nav-links { display: flex; gap: 22px; font-size: 14px; color: var(--text-dim); }
.nav-links a { text-decoration: none; }
.nav-links a:hover { color: var(--text); }
.nav-end { display: flex; align-items: center; gap: 10px; }
.lang { font-size: 14px; color: var(--text-dim); text-decoration: none; padding: 8px 10px; }
.lang:hover { color: var(--text); }
@media (max-width: 760px) { .nav-links { display: none; } }
/* Phones: a menu button opens the same links in a panel under the sticky header. */
.menu-btn { display: none; width: 44px; height: 44px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); cursor: pointer; align-items: center; justify-content: center; padding: 0; }
.menu-btn span, .menu-btn span::before, .menu-btn span::after { display: block; width: 18px; height: 2px; background: var(--text); border-radius: 2px; position: relative; content: ''; transition: transform .2s, opacity .2s; }
.menu-btn span::before { position: absolute; top: -6px; }
.menu-btn span::after { position: absolute; top: 6px; }
.menu-btn[aria-expanded=true] span { background: transparent; }
.menu-btn[aria-expanded=true] span::before { transform: translateY(6px) rotate(45deg); }
.menu-btn[aria-expanded=true] span::after { transform: translateY(-6px) rotate(-45deg); }
.mobile-nav { display: none; }
@media (max-width: 760px) {
  .menu-btn { display: inline-flex; }
  .nav-end .lang { display: none; }
  .mobile-nav.open { display: block; border-top: 1px solid var(--border-soft); background: var(--surface); box-shadow: 0 12px 24px -16px rgba(15,23,42,.35); }
  .mobile-nav a { display: flex; align-items: center; min-height: 48px; padding: 0 22px; text-decoration: none; color: var(--text); font-size: 16px; border-bottom: 1px solid var(--border-soft); }
  .mobile-nav a[aria-current=page] { font-weight: 650; color: var(--blue); }
}
@media (max-width: 480px) { .nav-end .btn-sm { display: none; } }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 13px 22px; border-radius: 12px; font-weight: 600; font-size: 15px; text-decoration: none; border: 1px solid transparent; cursor: pointer; transition: transform .15s, border-color .15s, box-shadow .15s, background .15s; }
.btn-primary { background: linear-gradient(180deg, var(--green), var(--green-2)); color: #ffffff; }
.btn-primary:hover { transform: translateY(-2px); box-shadow: 0 14px 30px -14px rgba(22,163,74,.7); }
.btn-ghost { background: var(--surface); border-color: var(--border); color: var(--text); }
.btn-ghost:hover { border-color: var(--text-mute); }
.btn-sm { padding: 9px 16px; font-size: 14px; border-radius: 10px; }
.hero { padding: 76px 0 44px; text-align: center; }
.badge { display: inline-flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--text-dim); background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 6px 14px; margin-bottom: 22px; }
.badge b { color: var(--green-2); font-weight: 600; }
h1 { font-size: clamp(32px, 5.2vw, 54px); line-height: 1.1; letter-spacing: -.03em; margin: 0 0 16px; font-weight: 800; }
.lead { font-size: clamp(16px, 2vw, 19px); color: var(--text-dim); max-width: 680px; margin: 0 auto 28px; }
.cta { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; margin-bottom: 26px; }
.shot { margin: 48px auto 0; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; box-shadow: var(--shadow); background: var(--surface); }
.shot img { width: 100%; }
.shot-cap { font-size: 13px; color: var(--text-mute); text-align: center; margin-top: 12px; }
section { padding: 88px 0; }
section + section { border-top: 1px solid var(--border-soft); }
section.plain { padding-top: 24px; border-top: 0; }
.sec-head { text-align: center; max-width: 620px; margin: 0 auto 40px; }
.sec-head.sub { margin-top: 80px; }
.eyebrow { font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--blue); font-weight: 600; margin-bottom: 10px; }
[dir=rtl] .eyebrow, [dir=rtl] th { letter-spacing: 0; }
h2 { font-size: clamp(26px, 3.6vw, 36px); line-height: 1.2; letter-spacing: -.02em; margin: 0 0 10px; font-weight: 700; }
.sec-head p { color: var(--text-dim); margin: 0; font-size: 17px; }
.sec-head p:empty { display: none; }
#financy a:not(.btn) { color: var(--blue); text-underline-offset: 3px; }
/* Hero links: three equal secondary buttons under the demo button. */
.cta-links .btn { min-width: 0; }
.btn-setup { border-color: rgba(22,163,74,.45); color: var(--green-2); }
.btn-setup:hover { border-color: var(--green); }
/* Highlights: six items, no boxes. */
.features { display: grid; grid-template-columns: repeat(3, 1fr); gap: 36px 40px; max-width: 980px; margin: 0 auto; }
@media (max-width: 860px) { .features { grid-template-columns: repeat(2, 1fr); gap: 28px 24px; } }
@media (max-width: 520px) { .features { grid-template-columns: 1fr; } }
.feat .ico { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; margin-bottom: 12px; background: #e8efff; font-size: 18px; color: var(--blue); }
.feat h3 { margin: 0 0 6px; font-size: 17px; font-weight: 650; letter-spacing: -.01em; }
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
.phones { display: grid; grid-template-columns: repeat(4, 1fr); gap: 28px; align-items: start; max-width: 1000px; margin: 0 auto; }
@media (max-width: 900px) { .phones { grid-template-columns: repeat(2, 1fr); gap: 20px 14px; } }
.phone { margin: 0; }
.phone .frame { background: #0a0f18; border-radius: 30px; padding: 8px; box-shadow: var(--shadow); }
.phone img { width: 100%; height: auto; border-radius: 23px; }
.phone figcaption { padding: 14px 4px 0; text-align: center; font-size: 13.5px; color: var(--text-mute); line-height: 1.45; }
.phone figcaption b { display: block; color: var(--text); font-size: 15px; font-weight: 650; margin-bottom: 2px; }
@media (max-width: 620px) { .phone .frame { border-radius: 22px; padding: 5px; } .phone img { border-radius: 18px; } .phone figcaption { font-size: 12px; } .phone figcaption b { font-size: 13.5px; } }
/* Screenshots: image first, one caption line. */
.gallery { display: grid; grid-template-columns: 1fr 1fr; gap: 40px 28px; align-items: start; }
@media (max-width: 820px) { .gallery { grid-template-columns: 1fr; } }
.gcard { margin: 0; }
.gcard img { width: 100%; border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 10px 30px -18px rgba(15,23,42,.35); }
.gcard figcaption { padding: 12px 2px 0; color: var(--text-dim); font-size: 14.5px; }
.gcard figcaption b { color: var(--text); font-weight: 650; }
/* Rules: a checked list in two columns. */
.rules { list-style: none; padding: 0; margin: 0 auto; max-width: 980px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px 40px; }
@media (max-width: 760px) { .rules { grid-template-columns: 1fr; } }
.rules li { position: relative; padding-inline-start: 34px; }
.rules li::before { content: '\\2713'; position: absolute; inset-inline-start: 0; top: 1px; width: 22px; height: 22px; border-radius: 50%; background: #dcfce7; color: var(--green-2); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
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
.step::before { content: counter(step); width: 32px; height: 32px; border-radius: 10px; background: var(--blue); color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 14px; margin-bottom: 12px; }
.step h3 { margin: 0 0 6px; font-size: 17px; font-weight: 650; }
.step p { margin: 0; color: var(--text-dim); font-size: 15px; }
.cmd { display: flex; align-items: center; gap: 12px; max-width: 640px; margin: 0 auto; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px 12px 12px 16px; direction: ltr; }
.cmd code { font-size: 13px; color: var(--text-dim); overflow-x: auto; white-space: nowrap; flex: 1; text-align: left; background: none; border: 0; padding: 0; }
.cmd button { background: var(--surface-2); border: 1px solid var(--border); color: var(--text-dim); border-radius: 8px; padding: 7px 12px; font: inherit; font-size: 13px; cursor: pointer; flex: 0 0 auto; }
.cmd button:hover { color: var(--text); border-color: var(--text-mute); }
.cmd-note { font-size: 13px; color: var(--text-mute); margin-top: 10px; text-align: center; }
table { width: 100%; max-width: 980px; margin: 0 auto; border-collapse: collapse; font-size: 14.5px; }
th, td { text-align: start; padding: 13px 4px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { color: var(--text-mute); font-weight: 600; font-size: 12.5px; letter-spacing: .06em; text-transform: uppercase; }
td:first-child { width: 36%; padding-inline-end: 18px; }
td b { font-weight: 600; }
td span { color: var(--text-dim); }
.tag { display: inline-block; font-size: 11.5px; font-weight: 600; border-radius: 999px; padding: 1px 8px; margin-inline-start: 8px; border: 1px solid var(--border); color: var(--text-mute); vertical-align: 1px; }
.tag.req { color: var(--green-2); border-color: rgba(22,163,74,.4); }
@media (max-width: 620px) { td { display: block; border-bottom: 0; padding: 4px 0; width: auto !important; } tr { display: block; border-bottom: 1px solid var(--border); padding: 10px 0; } thead { display: none; } }
/* Workers Paid, registration and limits, closed by default. */
.more { max-width: 980px; margin: 28px auto 0; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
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
.plan-main { border: 2px solid var(--green); box-shadow: 0 20px 50px -30px rgba(22,163,74,.6); }
.plan h3 { margin: 0; font-size: 17px; font-weight: 650; }
.price { font-size: 38px; font-weight: 800; letter-spacing: -.02em; margin: 6px 0 14px; }
.price span { font-size: 15px; font-weight: 500; color: var(--text-mute); }
.price .was { font-size: 22px; font-weight: 600; color: var(--text-mute); text-decoration: line-through; margin-inline-end: 6px; }
.promo { display: inline-block; font-size: 13px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: #fef3c7; color: #92400e; margin-bottom: 8px; }
.plan ul { list-style: none; margin: 0 0 22px; padding: 0; flex: 1; }
.plan li { position: relative; padding-inline-start: 22px; margin: 8px 0; color: var(--text-dim); font-size: 15px; }
.plan li::before { content: '\\2713'; position: absolute; inset-inline-start: 0; color: var(--green); font-weight: 700; }
.final { text-align: center; }
.final .cta { margin-top: 26px; margin-bottom: 0; }
footer { border-top: 1px solid var(--border-soft); padding: 34px 0 46px; color: var(--text-mute); font-size: 14px; }
.foot-pages { display: flex; flex-wrap: wrap; gap: 4px 22px; margin-bottom: 18px; }
.foot-pages a { color: var(--text); text-decoration: none; font-weight: 600; padding: 8px 0; }
.foot-pages a:hover { color: var(--blue); }
.foot { display: flex; justify-content: space-between; align-items: center; gap: 18px; flex-wrap: wrap; }
.foot a { color: var(--text-dim); text-decoration: none; margin-inline-end: 18px; display: inline-block; padding: 6px 0; }
.foot a:hover { color: var(--text); }
.toast { position: fixed; left: 50%; bottom: 26px; transform: translate(-50%, 20px); opacity: 0; pointer-events: none; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 10px 18px; font-size: 14px; transition: opacity .2s, transform .2s; }
.toast.on { opacity: 1; transform: translate(-50%, 0); }
.btn-lg { padding: 18px 36px; font-size: 18px; border-radius: 14px; }
.cta-demo { margin-bottom: 10px; }
.demo-note { font-size: 14px; color: var(--text-mute); margin: 0 0 22px; }
@media (max-width: 640px) { .btn-demo { width: 100%; } .cta-links { flex-direction: column; } .cta-links .btn { width: 100%; } }
.setup-form { max-width: 860px; margin: 24px auto 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 24px; display: grid; gap: 14px; grid-template-columns: 1fr 1fr; scroll-margin-top: 84px; }
.setup-form h3 { grid-column: 1 / -1; margin: 0; }
.setup-form label { display: grid; gap: 6px; font-size: 14px; color: var(--text-dim); }
.setup-form .full { grid-column: 1 / -1; }
.setup-form input, .setup-form select, .setup-form textarea { font: inherit; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: #fff; color: var(--text); }
.setup-form .hp { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
.setup-form .status { grid-column: 1 / -1; margin: 0; font-size: 14px; color: var(--text-dim); }
@media (max-width: 640px) { .setup-form { grid-template-columns: 1fr; } }
section[id] { scroll-margin-top: 64px; }
/* Phones: shorter sections and cards, and on the pricing cards the paid installer plan comes first. */
@media (max-width: 640px) {
  .wrap { padding: 0 16px; }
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
  .btn-lg { padding: 15px 24px; font-size: 16px; }
  footer { padding: 24px 0 32px; }
}
'''

FAVICON = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect x="1" y="1" width="30" height="30" rx="8" fill="#141d2e" stroke="#26344b" stroke-width="1.5"/>
  <rect x="8" y="6" width="16" height="20" rx="2.5" fill="none" stroke="#4f93ff" stroke-width="2"/>
  <path d="M12 12h8M12 16h8" stroke="#35c46a" stroke-width="2" stroke-linecap="round"/>
  <path d="M12 20h5" stroke="#9b6dff" stroke-width="2" stroke-linecap="round"/>
</svg>
'''
