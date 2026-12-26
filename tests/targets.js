/* Touch targets (WCAG 2.2 2.5.8 Target Size (Minimum), and the app's own 44 px rule; docs/ux-review.md, "Third pass").
   With every flag on (tests/lib/standins.js, as tests/all-flags.js runs it), at 320 and 390 px wide, light, English:
   1. The sweep itself, on a page of known cases: a 20 px button and a 13 px checkbox fail; a link inside a sentence is
      exempt; a 30 px button is reported, not failed; hidden, screen-reader-only and off-screen elements are skipped; a
      checkbox in its label is measured with the label; two buttons on top of each other are an overlap.
   2. The app: the course choice and the first run, the Road, the Puppy tab, Learn, Me (every section and "More" open),
      every screen their buttons lead to (Local among them), the features' entry points (Q&A, practice, the paywall,
      check-ins, feedback...), a Road stop, a lesson and the certificate.
   3. The admin console, every tab, and the partner portal, every tab of each of the person's organisations.
   On every screen, each visible interactive element (a, button, [role=button], input, select, summary) is measured:
   - under 24 by 24 CSS px fails (2.5.8), except a link or text button inside a sentence (2.5.8's inline exception: a
     link or button in a paragraph with words of its own round it);
   - from 24 to 44 px (the app's own standard is 44) is listed at the end, not failed;
   - two targets that overlap (in the same layer, neither inside the other) are listed in the app (the first run's
     puppy stands at the garden door, by design) and fail on the admin console and partner portal;
   - on the admin console and partner portal: nothing is wider than the screen, no text is broken inside its words
     (more lines than words: a table squeezed into the screen), and each kind of link and text button (a, .linkbtn,
     .linkish, summary) shows a focus outline of at least 2 px when focused from the keyboard.
   Checkboxes and radio buttons are measured with their label (clicking the label works them too). An element hidden
   (hidden, aria-hidden, display none, visibility hidden, opacity 0), screen-reader-only (clipped to 1 px) or off the
   page (the skip link before it is focused) is not a target.
   Light only: sizes are the same in dark mode (tests/a11y.js checks colours, and this suite under tests/lib/a11y-hook.js
   is checked in both).
   SHOTS=/some/folder saves a screenshot of each screen; TARGETS_ONLY=admin,portal runs only those parts.
   Run with: NODE_PATH=$(npm root -g) node tests/targets.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const SI = require('./lib/standins');
const ME = require('./lib/me');
const ROOT = SI.WWW;
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const HOOKED = !!process.env.A11Y_OUT;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.vtt': 'text/vtt', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webm': 'video/webm' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const FLAGS = SI.everyFlagOn();
const MIN = 24, GOAL = 44;
/* TARGETS_ONLY=admin,portal runs only those parts (app, admin, portal) while working on them; the default runs all. */
const part = (x) => !process.env.TARGETS_ONLY || process.env.TARGETS_ONLY.split(',').includes(x);
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 1200) : '')); else console.log('ok', m); };
/* what the sweep found, by element (one entry however many screens show it) */
const found = { fail: new Map(), small: new Map(), inline: new Map(), overlap: new Map(), overlapApp: new Map(), focus: new Map(), broken: new Map(), wide: [] };
let screens = 0;

/* Runs in the page: every target on the screen, measured. */
function measure() {
  const SEL = 'a[href], button, [role="button"], input:not([type="hidden"]), select, summary';
  const shown = (e) => {
    if (e.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    /* display none, visibility hidden, opacity 0, and inside a closed <details> (content-visibility) */
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    const s = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return false;   /* screen-reader-only (clipped to 1 px), or not drawn */
    if (r.right <= 0 || r.bottom + scrollY <= 0 || r.left >= document.documentElement.scrollWidth) return false;   /* off the page until focused (skip links) */
    if (s.clipPath === 'inset(50%)' || /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(s.clip)) return false;
    return true;
  };
  const words = (t) => /\p{L}{2,}\s+\p{L}{2,}/u.test(t || '');
  /* a link or text button inside a sentence: drawn inline, in a block whose own text (not the target's, nor other
     targets') has words (two at least: a code and its Copy button in a table cell is not a sentence) */
  const inSentence = (e) => {
    if (!e.matches('a, button, [role="button"]')) return false;
    if (!/^inline/.test(getComputedStyle(e).display)) return false;
    let blk = e.parentElement;
    while (blk && /^inline/.test(getComputedStyle(blk).display)) blk = blk.parentElement;
    if (!blk) return false;
    let text = '';
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) text += c.textContent; else if (c.nodeType === 1 && !c.matches(SEL) && /^inline/.test(getComputedStyle(c).display)) walk(c); } };
    walk(blk);
    return words(text);
  };
  const name = (e) => {
    const bits = [e.tagName.toLowerCase()];
    if (e.id) bits.push('#' + e.id);
    if (typeof e.className === 'string' && e.className.trim()) bits.push('.' + e.className.trim().split(/\s+/).join('.'));
    for (const a of ['type', 'data-act', 'data-go', 'data-tab', 'data-me', 'name']) if (e.getAttribute(a)) bits.push(`[${a}="${e.getAttribute(a)}"]`);
    const txt = (e.getAttribute('aria-label') || e.textContent || e.value || '').trim().replace(/\s+/g, ' ').replace(/\d+/g, '#').slice(0, 40);
    const host = e.closest('[id]:not(input):not(button):not(a)');
    return bits.join('') + (txt ? ` "${txt}"` : '') + (host && host !== e ? ` in #${host.id}` : '');
  };
  const labelOf = (e) => (e.matches('input[type="checkbox"], input[type="radio"]') ? (e.closest('label') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`))) : null);
  /* the part of a box that shows: cut by every scrolling or clipping box round it (a link scrolled under the tab bar is
     not on top of it) */
  const clipped = (e, r) => {
    let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom];
    for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX + s.overflowY)) { const c = x.getBoundingClientRect(); l = Math.max(l, c.left); t = Math.max(t, c.top); rt = Math.min(rt, c.right); b = Math.min(b, c.bottom); }
      if (s.position === 'fixed') break;
    }
    return [l, t + scrollY, rt, b + scrollY];
  };
  /* the layer a target is drawn in: the page, or a bar, sheet or dialog drawn over it (fixed or sticky). Targets are
     only compared within a layer. */
  const layer = (e) => { for (let x = e; x; x = x.parentElement) { if (x.matches('dialog[open], [aria-modal="true"]')) return x; const p = getComputedStyle(x).position; if (p === 'fixed' || p === 'sticky') return x; } return null; };
  const all = [...document.querySelectorAll(SEL)].filter(shown);
  const out = [];
  for (const e of all) {
    let r = e.getBoundingClientRect();
    const lab = labelOf(e);
    if (lab && shown(lab)) { const l = lab.getBoundingClientRect(); r = { left: Math.min(r.left, l.left), top: Math.min(r.top, l.top), right: Math.max(r.right, l.right), bottom: Math.max(r.bottom, l.bottom) }; r.width = r.right - r.left; r.height = r.bottom - r.top; }
    out.push({ name: name(e), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, inline: inSentence(e), rect: clipped(lab || e, r), layer: layer(e), el: e });
  }
  /* overlaps: two targets in the same layer whose boxes cross by more than 2 px each way, neither inside the other (a
     checkbox in its label, a button in a summary) */
  const over = [];
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j];
    if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const la = labelOf(a.el), lb = labelOf(b.el);
    if ((la && (la.contains(b.el) || la === lb)) || (lb && lb.contains(a.el))) continue;
    const x = Math.min(a.rect[2], b.rect[2]) - Math.max(a.rect[0], b.rect[0]), y = Math.min(a.rect[3], b.rect[3]) - Math.max(a.rect[1], b.rect[1]);
    if (x > 2 && y > 2) over.push(`${a.name} / ${b.name} (${Math.round(x)} by ${Math.round(y)} px)`);
  }
  return { targets: out.map(({ el, rect, layer, ...t }) => t), over, wide: document.documentElement.scrollWidth > innerWidth + 1 ? document.documentElement.scrollWidth : 0 };
}

/* Runs in the page (admin console, partner portal): text broken inside its words, a letter or two a line (a table
   squeezed into a narrow screen): a block of text, with no other block inside it, drawn on more lines than it has
   words. */
function brokenWords() {
  const out = [];
  for (const e of document.querySelectorAll('#main td, #main th, #main p, #main li, #main dd, #main dt, #main h2, #main h3, #main label, #main legend, #main summary, header .who *')) {
    if (e.closest('[hidden]') || !e.checkVisibility()) continue;
    if ([...e.children].some((c) => !/^inline/.test(getComputedStyle(c).display))) continue;
    const text = (e.innerText || '').trim(); if (!text) continue;
    const words = text.split(/\s+/).length, r = e.getBoundingClientRect();
    /* the lines the text is drawn on: the distinct tops of its text's boxes (a table cell is as tall as its row) */
    const rg = document.createRange(); rg.selectNodeContents(e);
    const tops = new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.bottom / 4)));
    const lines = tops.size;
    if (lines > words + 1 && lines >= 3) out.push(`${e.tagName.toLowerCase()} "${text.replace(/\s+/g, ' ').slice(0, 30)}" ${Math.round(r.width)} px wide, ${lines} lines for ${words} words${e.closest('[id]') ? ' in #' + e.closest('[id]').id : ''}`);
  }
  return out;
}

/* Runs in the page (admin console, partner portal): each kind of link and text button, focused as from the keyboard,
   shows an outline of at least 2 px. */
function focusRings() {
  const kinds = new Map();
  const shown = (e) => !e.closest('[hidden], [aria-hidden="true"]') && e.getBoundingClientRect().width > 1 && getComputedStyle(e).visibility !== 'hidden';
  for (const e of document.querySelectorAll('#main a[href], #main .linkbtn, #main .linkish, #main summary, header a[href], header .linkbtn')) {
    if (!shown(e)) continue;
    const k = e.tagName.toLowerCase() + (e.classList.contains('linkbtn') ? '.linkbtn' : e.classList.contains('linkish') ? '.linkish' : '');
    if (!kinds.has(k)) kinds.set(k, e);
  }
  const out = [];
  for (const [k, e] of kinds) {
    e.focus({ preventScroll: true });
    const s = getComputedStyle(e);
    const ring = e.matches(':focus-visible') && ((s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || /\d+px \d+px 0px [2-9]/.test(s.boxShadow));
    out.push({ kind: k, ring, outline: `${s.outlineStyle} ${s.outlineWidth}`, text: (e.textContent || '').trim().slice(0, 30) });
    e.blur();
  }
  return out;
}

async function sweep(p, combo, where, { portal = false } = {}) {
  screens++;
  const r = await p.evaluate(measure);
  const key = (m, k, v) => { if (!m.has(k)) m.set(k, Object.assign({ where: [] }, v)); m.get(k).where.push(`${combo} ${where}`); };
  for (const t of r.targets) {
    const lo = Math.min(t.w, t.h);
    if (t.inline) { if (lo < GOAL) key(found.inline, t.name, t); }
    else if (lo < MIN) key(found.fail, t.name, t);
    else if (lo < GOAL && !t.inline) key(found.small, t.name, t);
  }
  for (const o of r.over) key(portal ? found.overlap : found.overlapApp, o, {});
  if (portal) {
    if (r.wide) found.wide.push(`${combo} ${where}: ${r.wide} px wide`);
    for (const w of await p.evaluate(brokenWords)) key(found.broken, w.replace(/\d+ px wide, \d+ lines/, '…'), { text: w });
    await p.keyboard.press('Shift');   /* a key press: focus() then counts as keyboard focus (:focus-visible) */
    for (const f of await p.evaluate(focusRings)) if (!f.ring) key(found.focus, f.kind, f);
  }
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${combo} ${where}`.replace(/[^\w-]+/g, '_') + '.png'), fullPage: true }).catch(() => {});
  return r;
}

async function open(b, width, combo) {
  const ctx = await b.newContext({ viewport: { width, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London', serviceWorkers: 'block', reducedMotion: 'reduce' });
  const log = await SI.installStandIns(ctx, { flags: FLAGS });
  const info = { pending: 0, where: 'start' };
  const p = await ctx.newPage();
  require('./lib/ready')(p);
  p.on('pageerror', (e) => errs.push(`FAIL ${combo} ${info.where}: uncaught ${e.message}`));
  p.on('request', () => { info.pending++; });
  const done = () => { info.pending = Math.max(0, info.pending - 1); };
  p.on('requestfinished', done); p.on('requestfailed', done);
  return { ctx, p, info, log };
}
async function settle(p, info) {
  const until = Date.now() + 6000; let quiet = 0;
  while (Date.now() < until && quiet < 3) { await p.waitForTimeout(100); quiet = info.pending ? 0 : quiet + 1; }
}

/* ---------- 1. The sweep on known cases ---------- */
async function selfTest(b) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.setContent(`<!doctype html><html lang="en"><body style="font:16px/1.45 sans-serif;margin:0">
    <button id="tiny" style="width:20px;height:20px;padding:0">x</button>
    <button id="mid" style="height:30px">Thirty</button>
    <button id="big" style="height:44px">Forty-four</button>
    <p>Read <a id="insentence" href="#">the guide</a> before you start.</p>
    <p><a id="alone" href="#" style="font-size:12px;line-height:1">On its own</a></p>
    <input type="checkbox" id="bare">
    <label style="display:flex;align-items:center;min-height:44px"><input type="checkbox" id="labelled"> Labelled</label>
    <button id="gone" hidden>Hidden</button>
    <button id="sr" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Screen reader</button>
    <a id="skip" href="#x" style="position:absolute;left:-9999px">Skip</a>
    <div style="position:relative;height:50px"><button id="o1" style="position:absolute;left:0;width:60px;height:44px">A</button><button id="o2" style="position:absolute;left:30px;width:60px;height:44px">B</button></div>
  </body></html>`);
  const r = await p.evaluate(measure);
  const by = (id) => r.targets.find((t) => t.name.startsWith(`${id.split('#')[0]}#${id.split('#')[1]}`));
  const lo = (t) => t && Math.min(t.w, t.h);
  check(lo(by('button#tiny')) < MIN && !by('button#tiny').inline, 'the sweep: a 20 px button is under 24 px and not exempt');
  check(lo(by('input#bare')) < MIN, 'the sweep: a bare 13 px checkbox is under 24 px');
  check(lo(by('input#labelled')) >= GOAL, 'the sweep: a checkbox in a 44 px label is measured with its label');
  check(by('a#insentence') && by('a#insentence').inline, 'the sweep: a link inside a sentence is exempt (2.5.8 inline)');
  check(by('a#alone') && !by('a#alone').inline && lo(by('a#alone')) < MIN, 'the sweep: a small link on its own line is not exempt');
  check(lo(by('button#mid')) >= MIN && lo(by('button#mid')) < GOAL, 'the sweep: a 30 px button is listed (24 to 44 px), not failed');
  check(!by('button#gone') && !by('button#sr') && !by('a#skip'), 'the sweep: hidden, screen-reader-only and off-screen elements are not targets');
  check(r.over.length === 1 && /#o1.*#o2/.test(r.over[0]), 'the sweep: two buttons on top of each other are an overlap', r.over);
  await ctx.close();
}

/* ---------- 2. The app ---------- */
const ENTRY_ACTS = ['qago', 'pracgo', 'adpractise', 'ciopen', 'pfbopen', 'paysee', 'homepet', 'lcgo'];
async function walkApp(b, width) {
  const combo = `${width}px`;
  const { ctx, p, info, log } = await open(b, width, combo);
  const at = async (where) => { info.where = where; await settle(p, info); return sweep(p, combo, where); };
  const tab = async (id) => { await p.click(`#tabs .tab[data-go="${id}"]`); await settle(p, info); };
  await p.goto(URL);
  await at('course choice');
  await p.click('[data-course="puppy"]');
  /* With onboarding2 on (every flag is), the first run starts by meeting the puppy, then two optional questions
     (docs/onboarding2.md); the room and "Nice." card after them are the same. */
  if (await p.waitForSelector('#ob-name, #ob2-pup', { timeout: 10000 }).then((e) => e.evaluate((x) => x.id === 'ob2-pup')).catch(() => false)) {
    await at('first run: meet');
    await p.click('#ob2-pup'); await p.fill('#ob2-name', 'Biscuit'); await p.click('[data-act="ob2next"]');
    await at('first run: about you');
    await p.click('[data-ob2set="who:house"]'); await p.click('[data-ob2set="worry:toilet"]'); await p.click('[data-act="ob2next"]');
  } else {
    await at('first run: name');
    await p.fill('#ob-name', 'Biscuit'); await p.click('[data-act="obname"]');
    await at('first run: look');
    await p.locator('[data-look]').first().click();
  }
  if (await p.waitForSelector('#ob-door', { timeout: 4000 }).catch(() => null)) {
    await at('first run: room');
    await p.click('#ob-door'); await p.waitForSelector('[data-act="obdone"]');
    await at('first run: done');
    await p.click('[data-act="obdone"]');
  } else await p.click('[data-act="obskip"]');
  await settle(p, info);
  const visited = new Set();
  const TABS = [['road', 'Road'], ['trial', 'Puppy'], ['learn', 'Learn'], ['me', 'Me']];
  for (const [id, label] of TABS) {
    await tab(id);
    await at(label);
    if (id === 'me') { await ME.openAllMe(p); await at('Me, everything open'); }
    const gos = await p.evaluate(() => [...new Set([...document.querySelectorAll('#view [data-go]')].filter((e) => !e.closest('#tabs')).map((e) => e.dataset.go))]);
    for (const g of gos) {
      if (visited.has(g) || g === id || TABS.some(([t]) => t === g)) continue;
      visited.add(g);
      await tab(id);
      const btn = p.locator(`#view [data-go="${g}"]`).first();
      if (!(await btn.count())) continue;
      if (id === 'me') await ME.openMeFor(p, `#view [data-go="${g}"]`);
      info.where = `${label} → ${g}`;
      await btn.click();
      await at(`${label} → ${g}`);
    }
    for (const a of ENTRY_ACTS) {
      if (visited.has('act:' + a)) continue;
      await tab(id);
      const btn = p.locator(`#view [data-act="${a}"]`).first();
      if (!(await btn.count())) continue;
      if (id === 'me') await ME.openMeFor(p, `#view [data-act="${a}"]`);
      visited.add('act:' + a);
      info.where = `${label} → ${a}`;
      await btn.click();
      await at(`${label} → ${a}`);
      await p.keyboard.press('Escape'); await settle(p, info);
    }
    if (id === 'road' && await p.locator('#view [data-stop="1"]').count()) { await tab('road'); await p.click('#view [data-stop="1"]'); await at('Road → stop 1'); }
    if (id === 'learn' && await p.locator('#view [data-lesson="1"]').count()) {
      await tab('learn'); await p.click('#view [data-lesson="1"]'); await at('Learn → lesson 1');
      if (await p.locator('[data-act="lclose"]').count()) await p.click('[data-act="lclose"]');
    }
  }
  check(visited.has('local'), `${combo}: the walk reached Local`);
  /* the certificate, as tests/all-flags.js has it after passing */
  await p.evaluate(() => {
    const T = TR.S.test;
    Object.assign(T.mc, { status: 'done', passed: true, score: 23, total: 25 }); Object.assign(T.hz, { status: 'done', passed: true, found: [1, 2, 3, 4, 5, 6] }); Object.assign(T.rd, { status: 'done', passed: true, score: 2 });
    TR.addWebPass('learner', 'cs_test_targets', 'uk');
    TR.S.trial.status = 'done'; TR.S.nation = 'de-ni'; TR.S.certOnline = { code: 'TRC7Q4K9MZP', link: 'x' };
    TR.go('pass');
  });
  await p.waitForSelector('#view .cert', { timeout: 5000 }).catch(() => {});
  await at('passed: certificate');
  /* Local with an area saved (its "Clear it" button) and the official links of England */
  await p.evaluate(() => { TR.S.nation = 'eng'; TR.S.local.area = 'EH6'; TR.go('local'); });
  await p.waitForSelector('#local-find ul.links a', { timeout: 5000 }).catch(() => {});
  await at('Local, area saved');
  /* Local's official links ("Find help near you") are 44 px tall rows (they were 31 px) */
  const lh = await p.evaluate(() => [...document.querySelectorAll('#local-find ul.links a')].map((a) => Math.round(a.getBoundingClientRect().height)));
  check(lh.length >= 4 && lh.every((h) => h >= GOAL), `${combo}: Local's ${lh.length} official links are each at least ${GOAL} px tall (${[...new Set(lh)].join(', ')} px)`, lh);
  check(!log.unanswered.length, `${combo}: the stand-ins answered every call`, log.unanswered.slice(0, 5));
  console.log(`${combo}: app walked, ${screens} screens so far`);
  await ctx.close();
}

/* ---------- 3. The admin console and the partner portal ---------- */
async function walkAdmin(b, width) {
  const combo = `${width}px`;
  const { ctx, p, info } = await open(b, width, combo);
  await p.goto(URL + 'admin/');
  const ok = await p.waitForSelector('.anav .tab', { timeout: 15000 }).catch(() => null);
  check(!!ok, `${combo}: the admin console opens for an admin`);
  if (!ok) return ctx.close();
  const tabs = await p.evaluate(() => [...document.querySelectorAll('.anav .tab')].map((t) => t.dataset.tab));
  for (const t of tabs) { info.where = 'admin: ' + t; await p.click(`.anav .tab[data-tab="${t}"]`); await settle(p, info); await sweep(p, combo, 'admin: ' + t, { portal: true }); }
  console.log(`${combo}: admin console, ${tabs.length} tabs`);
  await ctx.close();
}
async function walkPortal(b, width) {
  const combo = `${width}px`;
  const { ctx, p, info } = await open(b, width, combo);
  await p.goto(URL + 'partners/');
  const ok = await p.waitForSelector('.ptabs .tab', { timeout: 15000 }).catch(() => null);
  check(!!ok, `${combo}: the partner portal opens for an organisation's owner`);
  if (!ok) return ctx.close();
  const orgs = await p.evaluate(() => [...document.querySelectorAll('#org-pick option')].map((x) => x.value));
  let n = 0;
  for (const id of orgs) {
    await p.selectOption('#org-pick', id); await settle(p, info);
    const type = await p.evaluate(() => { const o = document.querySelector('#org-pick option:checked'); return o ? o.textContent : ''; });
    const tabs = await p.evaluate(() => [...document.querySelectorAll('.ptabs .tab')].map((t) => t.dataset.tab));
    for (const t of tabs) { n++; info.where = `portal: ${type}: ${t}`; await p.click(`.ptabs .tab[data-tab="${t}"]`); await settle(p, info); await sweep(p, combo, `portal: ${type}: ${t}`, { portal: true }); }
  }
  console.log(`${combo}: partner portal, ${orgs.length} organisations, ${n} tabs`);
  await ctx.close();
}

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  await selfTest(b);
  for (const width of [320, 390]) {
    if (part('app')) await walkApp(b, width);
    if (part('admin')) await walkAdmin(b, width);
    if (part('portal')) await walkPortal(b, width);
    if (HOOKED) break;   /* under tests/a11y.js, one width: the hook checks each screen at 320 and 1280 px itself */
  }
  await b.close(); server.close();

  const list = (m) => [...m.entries()].sort((a, c) => a[0].localeCompare(c[0]));
  const where = (w) => `${w.slice(0, 3).join('; ')}${w.length > 3 ? ` +${w.length - 3}` : ''}`;
  console.log(`\n${screens} screens swept`);
  console.log(`\nFrom ${MIN} to ${GOAL} px (the app's own standard is ${GOAL}; listed, not failed): ${found.small.size}`);
  for (const [k, v] of list(found.small)) console.log(`  ${v.w} by ${v.h}  ${k}\n      ${where(v.where)}`);
  console.log(`\nUnder ${GOAL} px inside a sentence (exempt from 2.5.8, the inline exception; the a11y.css rule keeps text buttons in a paragraph at ${MIN}): ${found.inline.size}`);
  for (const [k, v] of list(found.inline)) console.log(`  ${v.w} by ${v.h}  ${k}`);
  console.log(`\nTargets that overlap in the app (listed, not failed: the scenes place the puppy by the things it uses): ${found.overlapApp.size}`);
  for (const [k, v] of list(found.overlapApp)) console.log(`  ${k}\n      ${where(v.where)}`);
  for (const [k, v] of list(found.fail)) errs.push(`FAIL under ${MIN} by ${MIN} px (2.5.8): ${v.w} by ${v.h} ${k}\n      in ${where(v.where)}`);
  for (const [k, v] of list(found.overlap)) errs.push(`FAIL targets overlap: ${k}\n      in ${where(v.where)}`);
  for (const [k, v] of list(found.focus)) errs.push(`FAIL no focus outline on ${k} ("${v.text}", outline ${v.outline})\n      in ${where(v.where)}`);
  for (const w of found.wide) errs.push(`FAIL wider than the screen: ${w}`);
  for (const [, v] of list(found.broken)) errs.push(`FAIL words broken a letter or two a line: ${v.text}\n      in ${where(v.where)}`);
  check(!found.fail.size, `no target under ${MIN} by ${MIN} px outside a sentence, on ${screens} screens at 320${HOOKED ? '' : ' and 390'} px`);
  check(!found.overlap.size, 'no two targets overlap on the admin console or partner portal');
  check(!found.focus.size, 'every kind of link and text button on the admin console and partner portal shows a focus outline');
  check(!found.broken.size, 'on the admin console and partner portal, no text is broken inside its words (a squeezed table)');
  check(!found.wide.length, 'nothing on the admin console or partner portal is wider than the screen');
  if (errs.length) { console.error([...new Set(errs)].join('\n')); process.exit(1); }
  console.log('targets: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
