/* Everything switched on together (docs/all-flags.md). Each feature behind a flag has its own suite, which runs it with
   the other flags off; this one runs the app with EVERY flag in core/flags.js DEFAULTS on at once (read from the file,
   so a new flag is included without changing this suite), against stand-ins for every outside service
   (tests/lib/standins.js: accounts, payments, emails, insurer, AI helper, reports, push), signed in as an admin.
   1. Without a browser: the offline file list (sw.js) holds every module main.js can load, flag-gated ones and what
      they import included; the notification id ranges (features/notify NT_RANGES) do not overlap, and every source's
      ids fall inside its own range.
   2. At 390 and 1280 px, light and dark, in English, German and Welsh: the app opened fresh (the course choice and
      the first run), the four tabs (Road, Puppy, Learn, Me), every screen their buttons and links lead to, each
      feature's entry point on them (a lesson, a Road stop, practice, Q&A, the paywall, feedback, check-ins...), then
      the certificate after passing in Lower Saxony with its examiner hand-off card and screen, the US and Swiss
      German editions (390 px light), the admin console's tabs and the partner portal's tabs for each of the person's
      organisations (a rescue, a council, an examiner). On every screen: no uncaught error and no console
      error, no failed request (the stand-ins answer every call the app makes; a call they do not know is a failure,
      so a new feature's calls get a stand-in answer here), no connection to an outside host that the stand-ins did
      not answer and no preconnect or prefetch link to one (tests/lib/outside-guard.js: the browser's proxy is a local
      guard that answers nothing and lists what reaches it), no duplicate element id, exactly one h1, no card drawn
      twice (by two features, or by one feature on a second render), nothing wider than the screen, and axe
      (WCAG 2.2 AA, the allow-list in tests/lib/a11y-rules.js) with no violations. The Me screen, which now holds a
      card from many features, in sections (meGroups): its height as it opens, with every section closed (under 4
      phone screens) and with everything open (both reported), an h2 per section and an h3 per card, every card in a
      section, "Start over" last with the footer after it, the contents list's links; then once with everything open.
   3. Load with everything on, measured as tests/perf.js does (tests/lib/perf-load.js), reported against the
      everything-on budget (PL.ALL_BUDGET; not failed on here: tests/perf.js fails on it).
   4. Every file the app fetched during part 2 is in the offline file list.
   ALLFLAGS_QUICK=1 runs part 2 at 390 px light in English only, and part 3 once (under tests/a11y.js: quick, without part 3). SHOTS=/some/folder saves screenshots.
   ALLFLAGS_SHARD=k/n (CI, docs/ci.md) walks only part k of n of the combinations of part 2, shared by their measured
   time (tests/lib/all-flags-plan.js); part 1 also runs parts 1 and 3 and the notification ids. Part 4 and axe then
   cover the files and screens of that part's combinations; the n parts together cover what one full run does.
   Run with: NODE_PATH=$(npm root -g) node tests/all-flags.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const SI = require('./lib/standins');
const PL = require('./lib/perf-load');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');
const PLAN = require('./lib/all-flags-plan');
const OG = require('./lib/outside-guard');
const [SHARD, SHARDS] = require('./lib/ci-shard').parseShard(process.env.ALLFLAGS_SHARD) || [1, 1];
const ROOT = SI.WWW, APP = path.join(ROOT, 'js', 'app');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
/* Under tests/a11y.js (tests/lib/a11y-hook.js, which checks each screen at 320 and 1280 px, light and dark, itself): the
   quick run, without the load measurement, which the checks would only slow down. */
const HOOKED = !!process.env.A11Y_OUT;
const QUICK = !!process.env.ALLFLAGS_QUICK || HOOKED;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.vtt': 'text/vtt', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webm': 'video/webm' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
/* Every connection to an outside host goes through this guard, which answers none and lists them (tests/lib/outside-guard.js). */
let guard = null;
const FLAGS = SI.everyFlagOn();
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
const SHELL = JSON.parse(/^const SHELL = (\[.*\]);$/m.exec(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'))[1]);
/* What sw.js leaves out on purpose (scripts/sw-list.mjs and sw.js): media, the remote switches, the admin console and
   partner portal, the search pages' wording, and the partner insurers list (features/insurer.js fetches it fresh each
   time; offline there is no offer card, as the offer needs the insurer Worker anyway, and the neutral guide is content). */
/* video/: the draft lesson clips and their manifest, never pre-cached (docs/lesson-clips.md; scripts/sw-list.mjs NEVER_PRECACHE) */
const NOT_OFFLINE = (f) => /^video\/|^media\/(?!manifest\.json$)|^sounds\/(?!manifest\.json$)|^flags\.json$|^(js\/)?admin\/|^partners\/|^content\/[\w-]+\/seo\.json$|^guides\/|^data\/insurers\.json$/.test(f);

/* ---------- 1. Without a browser ---------- */
function staticChecks() {
  const bools = Object.keys(FLAGS).filter((k) => FLAGS[k] === true);
  console.log(`flags on: ${bools.length} (${bools.join(', ')}); lists: ${Object.keys(FLAGS).filter((k) => Array.isArray(FLAGS[k])).map((k) => k + '=' + FLAGS[k].join('/')).join(', ')}`);
  check(bools.length >= 40 && Object.keys(SI.flagDefaults()).every((k) => k in FLAGS), `every flag in flags.js DEFAULTS is in the run (${Object.keys(FLAGS).length} flags, ${bools.length} switched on)`);

  /* Every module main.js can load: its static imports, the later(...) ones and, from there, every import of either
     kind, followed through the files. */
  const seen = new Set(), queue = ['js/app/main.js'];
  const importsOf = (rel) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const out = [];
    for (const m of src.matchAll(/(?:\bimport\s*(?:[\w*{}\s,$]+\s*from\s*)?|\bimport\s*\(\s*|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*)["'](\.{1,2}\/[^"']+)["']/g)) out.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
    return out;
  };
  while (queue.length) { const f = queue.shift(); if (seen.has(f)) continue; seen.add(f); if (fs.existsSync(path.join(ROOT, f))) queue.push(...importsOf(f)); }
  const mods = [...seen];
  const lazy = [...fs.readFileSync(path.join(APP, 'main.js'), 'utf8').matchAll(/later\([^;]*?import\("\.\/([^"]+)"\)/g)].map((m) => 'js/app/' + m[1]);
  check(lazy.length >= 60 && lazy.every((m) => seen.has(m)), `main.js lazy-loads ${lazy.length} flag-gated modules; with what they import, it can load ${mods.length} modules in all`);
  check(mods.every((m) => fs.existsSync(path.join(ROOT, m))), 'every module main.js can load exists', mods.filter((m) => !fs.existsSync(path.join(ROOT, m))));
  check(mods.every((m) => SHELL.includes(m)), 'the offline file list (sw.js) holds every module main.js can load, flag-gated ones and their imports included', mods.filter((m) => !SHELL.includes(m)));
  /* and every font the app's styles name (the accented-letter subsets were missing: Welsh and German fell back offline) */
  const fonts = [...new Set(fs.readdirSync(path.join(ROOT, 'css')).flatMap((f) => [...fs.readFileSync(path.join(ROOT, 'css', f), 'utf8').matchAll(/url\(\.\.\/(fonts\/[^)]+)\)/g)].map((m) => m[1])))];
  check(fonts.length >= 6 && fonts.every((f) => SHELL.includes(f)), `the offline file list holds every font the app's styles name (${fonts.length})`, fonts.filter((f) => !SHELL.includes(f)));

  /* Notification ids: NT_RANGES in features/notify, and each source's first id. */
  const nsrc = fs.readFileSync(path.join(APP, 'features', 'notify', 'index.js'), 'utf8');
  const ranges = Function('return (' + /export const NT_RANGES = (\{[^;]*\});/.exec(nsrc)[1] + ');')();
  const list = Object.entries(ranges).map(([k, [a, n]]) => ({ k, a, b: a + n - 1 })).sort((x, y) => x.a - y.a);
  const overlaps = list.slice(1).filter((r, i) => r.a <= list[i].b).map((r, i) => `${list[i].k} ${list[i].a}-${list[i].b} and ${r.k} ${r.a}-${r.b}`);
  check(!overlaps.length, `the notification id ranges do not overlap (${list.map((r) => `${r.k} ${r.a}-${r.b}`).join(', ')})`, overlaps);
  /* Every notification id constant in the app: the ones NT_RANGES names, and any other (ID, NID, CID... = a number of
     four digits or more), which must fall inside exactly one range. */
  const SOURCES = { live: ['features/trial/live.js', 'NID'], dates: ['features/companion/dates.js', 'CID'], checkins: ['features/notify/index.js', 'CHECKIN_ID'], meetups: ['features/meetups/rules.js', 'REMINDER_ID'], lifecycle: ['features/lifecycle/index.js', 'LC_NOTIFY_ID'], onboarding2: ['features/onboarding2/home.js', 'OB2_REMIND_ID'] };
  const bad = [];
  for (const [k, [file, name]] of Object.entries(SOURCES)) {
    const m = new RegExp('\\b' + name + '\\s*=\\s*(\\d+)').exec(fs.readFileSync(path.join(APP, file), 'utf8'));
    if (!ranges[k]) bad.push(`${k}: no range in NT_RANGES`); else if (!m) bad.push(`${k}: ${name} not found in ${file}`); else if (+m[1] !== ranges[k][0]) bad.push(`${k}: ${name} is ${m[1]}, its range starts at ${ranges[k][0]}`);
  }
  for (const k of Object.keys(ranges)) if (!SOURCES[k]) bad.push(`${k}: a range with no known source (add it to SOURCES in tests/all-flags.js)`);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.js$/.test(e.name) && !/generated/.test(e.name) ? [path.join(d, e.name)] : []));
  for (const f of walk(APP)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\b(\w*(?:NOTIFY|NOTE|REMINDER|CHECKIN|_N?ID|^N?ID|CID))\s*=\s*(\d{4,})\b/gm)) {
    const id = +m[2], inside = list.filter((r) => id >= r.a && id <= r.b);
    if (inside.length !== 1) bad.push(`${path.relative(APP, f)} ${m[1]} = ${id} is inside ${inside.length} ranges`);
  }
  check(!bad.length, 'every notification source starts at its own range, and every notification id constant in the app falls inside exactly one range', bad);
  return ranges;
}

/* ---------- 2. Every screen, every way ---------- */
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
/* Buttons that open a feature's screen or panel without changing what is saved (others, such as "Start again from
   scratch", are left alone). Each is tried on any tab that shows it. */
const ENTRY_ACTS = ['qago', 'pracgo', 'adpractise', 'ciopen', 'pfbopen', 'paysee', 'homepet', 'lcgo'];
const report = { me: [], axe: new Map(), screens: 0, unanswered: new Set(), served: new Set(), timings: [], where: new Map() };

async function audit(p, ctxInfo, where) {
  const label = `${ctxInfo.combo} ${where}`;
  report.screens++;
  if (!report.where.has(ctxInfo.combo)) report.where.set(ctxInfo.combo, []);
  const r = await p.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length) && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden], [aria-hidden="true"]');
    const ids = {}; document.querySelectorAll('[id]').forEach((e) => { ids[e.id] = (ids[e.id] || 0) + 1; });
    const host = document.getElementById('view') || document.querySelector('main') || document.body;
    /* The cards on the screen, by their own heading: two with the same heading are the same card drawn twice. */
    const cards = [...host.querySelectorAll('.card, section')].filter((c) => !c.parentElement.closest('.card, section') || c.parentElement === host)
      .map((c) => { const h = c.querySelector('h2, h3, h4'); return (c.id ? '#' + c.id : '') + '|' + (h ? h.textContent.trim().replace(/\s+/g, ' ').replace(/\d+/g, '#') : ''); });
    const byHead = {}; for (const c of cards) { const h = c.split('|')[1]; if (h) (byHead[h] = byHead[h] || []).push(c.split('|')[0] || '(no id)'); }
    return {
      view: window.TR && TR.S ? TR.S.view : location.pathname.split('/').slice(-2).join('/'),
      h1: [...document.querySelectorAll('h1')].filter(vis).map((h) => h.textContent.trim().slice(0, 60)),
      dupIds: Object.keys(ids).filter((k) => ids[k] > 1),
      dupCards: Object.entries(byHead).filter(([, v]) => v.length > 1).map(([h, v]) => h + ' (' + v.join(', ') + ')'),
      cards,
      wide: document.documentElement.scrollWidth > innerWidth + 1 ? document.documentElement.scrollWidth : 0,
    };
  });
  report.where.get(ctxInfo.combo).push(`${where} (${r.view})`);
  if (r.h1.length !== 1) errs.push(`FAIL ${label}: ${r.h1.length} h1 on the screen ${JSON.stringify(r.h1)}`);
  if (r.dupIds.length) errs.push(`FAIL ${label}: duplicate ids ${r.dupIds.join(', ')}`);
  if (r.dupCards.length) errs.push(`FAIL ${label}: the same card twice: ${r.dupCards.join('; ')}`);
  if (r.wide) errs.push(`FAIL ${label}: wider than the screen (${r.wide} px)`);
  /* A second render draws the same cards (a feature that adds its card after each render adds it once). */
  if (await p.evaluate(() => !!(window.TR && TR.render && document.getElementById('view')))) {
    const again = await p.evaluate(() => { TR.render(); return new Promise((res) => setTimeout(() => res([...(document.getElementById('view')).querySelectorAll('.card, section')].filter((c) => !c.parentElement.closest('.card, section') || c.parentElement === document.getElementById('view')).map((c) => { const h = c.querySelector('h2, h3, h4'); return (c.id ? '#' + c.id : '') + '|' + (h ? h.textContent.trim().replace(/\s+/g, ' ').replace(/\d+/g, '#') : ''); })), 150)); });
    if (JSON.stringify(again) !== JSON.stringify(r.cards)) errs.push(`FAIL ${label}: a second render draws different cards: ${JSON.stringify({ before: r.cards.filter((c) => !again.includes(c)), after: again.filter((c) => !r.cards.includes(c)) })}`);
  }
  /* Nothing reaches an outside host by itself: no preconnect or prefetch link to one, and no connection the stand-ins
     did not answer since the screen before (tests/lib/outside-guard.js; all of them are checked again at the end). */
  const hints = await OG.outsideHints(p);
  if (hints.length) errs.push(`FAIL ${label}: links that make the browser reach an outside host by itself: ${hints.join(', ')}`);
  if (guard && guard.attempts.length > audit.attempts) { errs.push(`FAIL ${label}: connections to outside hosts the stand-ins did not answer, around this screen: ${guard.attempts.slice(audit.attempts).join(', ')}`); audit.attempts = guard.attempts.length; }
  await axe(p, label);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, label.replace(/[^\w-]+/g, '_') + '.png') }).catch(() => {});
  return r;
}
audit.attempts = 0;
async function axe(p, label) {
  const sig = await p.evaluate(() => { const s = location.pathname + '|' + document.documentElement.className + '|' + document.body.innerHTML.replace(/\d+/g, '#'); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; });
  if (axe.seen.has(sig)) return; axe.seen.add(sig);
  let timer;
  const r = await Promise.race([new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze(), new Promise((res) => { timer = setTimeout(() => res(null), 30000); })]);
  clearTimeout(timer);
  if (!r) { errs.push(`FAIL ${label}: axe did not finish`); return; }
  for (const v of r.violations) for (const n of v.nodes) {
    if (await falsePositive(p, v.id, n)) continue;
    const k = v.id + ' ' + n.target.join(' ');
    if (!report.axe.has(k)) report.axe.set(k, { id: v.id, impact: v.impact, html: n.html.slice(0, 160), msg: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 200), where: [] });
    report.axe.get(k).where.push(label);
  }
}
axe.seen = new Set();

/* A browser context with every stand-in, and the page's problems collected against the screen it was on. */
async function open(b, { width, scheme, lang }, combo) {
  /* Under tests/a11y.js, reduced motion: its checks run straight after each click, and a card still fading in
     (the lifecycle card's 0.25 s ease-in) would be measured half transparent. This suite's own axe runs once the
     screen has settled. */
  const ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme, locale: LOCALE[lang], timezoneId: 'Europe/London', serviceWorkers: 'block', reducedMotion: HOOKED ? 'reduce' : 'no-preference' });
  const log = await SI.installStandIns(ctx, { flags: FLAGS });
  const info = { combo, where: 'start', log, pending: 0 };
  const p = await ctx.newPage();
  require('./lib/ready')(p);
  p.on('pageerror', (e) => errs.push(`FAIL ${combo} ${info.where}: uncaught ${e.message} ${(e.stack || '').split('\n').slice(1, 3).join(' ').trim()}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`FAIL ${combo} ${info.where}: console error ${m.text().slice(0, 300)}`); });
  p.on('request', (r) => { info.pending++; const u = new globalThis.URL(r.url()); if (u.origin + '/' === URL && info.app) report.served.add(decodeURIComponent(u.pathname.slice(1)) || './'); });
  const done = () => { info.pending = Math.max(0, info.pending - 1); };
  p.on('requestfinished', (r) => { done(); r.response().then((res) => { if (res && res.status() >= 400 && new globalThis.URL(r.url()).origin + '/' === URL) errs.push(`FAIL ${combo} ${info.where}: ${res.status()} for ${r.url()}`); }).catch(() => {}); });
  p.on('requestfailed', (r) => { done(); const why = (r.failure() || {}).errorText || ''; if (!/ERR_ABORTED/.test(why)) errs.push(`FAIL ${combo} ${info.where}: request failed ${r.url()} ${why}`); });
  return { ctx, p, info };
}
/* Until no request is in flight (stand-in answers included) for a moment, at most 6 s. */
async function settle(p, info) {
  const until = Date.now() + 6000; let quiet = 0;
  while (Date.now() < until && quiet < 3) { await p.waitForTimeout(100); quiet = info.pending ? 0 : quiet + 1; }
}
const unanswered = (info) => { for (const u of info.log.unanswered.splice(0)) { report.unanswered.add(u); errs.push(`FAIL ${info.combo} ${info.where}: the stand-ins do not answer ${u} (add an answer to tests/lib/standins.js)`); } };
async function at(p, info, where) { info.where = where; await settle(p, info); const r = await audit(p, info, where); unanswered(info); return r; }
const tab = async (p, info, id) => { await p.click(`#tabs .tab[data-go="${id}"]`); await settle(p, info); };

async function walkApp(b, o, course = 'puppy') {
  const combo = `${o.width}px ${o.scheme} ${o.lang}${course === 'puppy' ? '' : ' ' + course}`;
  const { ctx, p, info } = await open(b, o, combo);
  info.app = true;
  await p.goto(URL);
  /* The course choice (the kitten and rescue courses are on), then the first run. */
  await at(p, info, 'course choice');
  check(await p.locator('[data-course]').count() >= 3, `${combo}: a fresh start asks which course (puppy, rescue dog, kitten)`);
  await p.click(`[data-course="${course}"]`);
  /* With onboarding2 on (every flag is), the first run starts by meeting the puppy, then two optional questions
     (docs/onboarding2.md); the room and "Nice." card after them are the same. */
  if (await p.waitForSelector('#ob-name, #ob2-pup', { timeout: 10000 }).then((e) => e.evaluate((x) => x.id === 'ob2-pup')).catch(() => false)) {
    await at(p, info, 'first run: meet');
    await p.click('#ob2-pup'); await p.fill('#ob2-name', 'Biscuit'); await p.click('[data-act="ob2next"]');
    await at(p, info, 'first run: about you');
    await p.click('[data-ob2set="who:house"]'); await p.click('[data-ob2set="worry:toilet"]'); await p.click('[data-act="ob2next"]');
  } else {
    await at(p, info, 'first run: name');
    await p.fill('#ob-name', 'Biscuit'); await p.click('[data-act="obname"]');
    await at(p, info, 'first run: look');
    await p.locator('[data-look]').first().click();
  }
  if (await p.waitForSelector('#ob-door', { timeout: 4000 }).catch(() => null)) {
    await at(p, info, 'first run: room');
    await p.click('#ob-door'); await p.waitForSelector('[data-act="obdone"]');
    await at(p, info, 'first run: done');
    await p.click('[data-act="obdone"]');
  } else await p.click('[data-act="obskip"]');
  await settle(p, info);
  check(await p.evaluate(() => TR.S.onboard.done && TR.S.view === 'road'), `${combo}: the first run ends on the Road`);
  const visited = new Set();
  const TABS = [['road', 'Road'], ['trial', 'Puppy'], ['learn', 'Learn'], ['me', 'Me']];
  for (const [id, name] of TABS) {
    await tab(p, info, id);
    const r = await at(p, info, name);
    if (id === 'me') await meScreen(p, info, combo, r);
    /* Every screen the tab's own buttons and links lead to. */
    const gos = await p.evaluate(() => [...new Set([...document.querySelectorAll('#view [data-go]')].filter((e) => !e.closest('#tabs')).map((e) => e.dataset.go))]);
    for (const g of gos) {
      if (visited.has(g) || g === id || TABS.some(([t]) => t === g)) continue;
      visited.add(g);
      await tab(p, info, id);
      const btn = p.locator(`#view [data-go="${g}"]`).first();
      if (!(await btn.count())) continue;
      if (id === 'me') await ME.openMeFor(p, `#view [data-go="${g}"]`);   /* in a closed section of Me (meGroups) */
      info.where = `${name} → ${g}`;
      await btn.click();
      await at(p, info, `${name} → ${g}`);
    }
    for (const a of ENTRY_ACTS) {
      if (visited.has('act:' + a)) continue;
      await tab(p, info, id);
      const btn = p.locator(`#view [data-act="${a}"]`).first();
      if (!(await btn.count())) continue;
      if (id === 'me') await ME.openMeFor(p, `#view [data-act="${a}"]`);
      visited.add('act:' + a);
      info.where = `${name} → ${a}`;
      await btn.click();
      await at(p, info, `${name} → ${a}`);
      await p.keyboard.press('Escape'); await settle(p, info);
    }
    if (id === 'road' && await p.locator('#view [data-stop="1"]').count()) { await tab(p, info, 'road'); info.where = 'Road → stop 1'; await p.click('#view [data-stop="1"]'); await at(p, info, 'Road → stop 1'); }
    if (id === 'learn' && await p.locator('#view [data-lesson="1"]').count()) {
      await tab(p, info, 'learn'); info.where = 'Learn → lesson 1'; await p.click('#view [data-lesson="1"]');
      await at(p, info, 'Learn → lesson 1');
      if (await p.locator('[data-act="lclose"]').count()) await p.click('[data-act="lclose"]');
    }
  }
  if (course === 'puppy') await passed(p, info, combo);
  report.timings.push(combo);
  await ctx.close();
}

/* After the course, in Lower Saxony (a place whose rules mention an official knowledge test): the certificate, the
   examiner hand-off card under it (councilPortal) and the hand-off screen. The test and trial are marked done here,
   as tests/council.js's save has them, with a learner pass bought on the web (payments is on: without a pass, the
   certificate opens the paywall). */
async function passed(p, info, combo) {
  info.where = 'passed';
  await p.evaluate(() => {
    const T = TR.S.test;
    Object.assign(T.mc, { status: 'done', passed: true, score: 23, total: 25 }); Object.assign(T.hz, { status: 'done', passed: true, found: [1, 2, 3, 4, 5, 6] }); Object.assign(T.rd, { status: 'done', passed: true, score: 2 });
    TR.addWebPass('learner', 'cs_test_allflags', 'uk');
    TR.S.trial.status = 'done'; TR.S.nation = 'de-ni'; TR.S.certOnline = { code: 'TRC7Q4K9MZP', link: 'x' };
    TR.go('pass');
  });
  await p.waitForSelector('#view .cert', { timeout: 5000 }).catch(() => {});
  await at(p, info, 'passed: certificate');
  check(await p.locator('#cx-pass [data-go="handoff"]').count() === 1, `${combo}: after passing in Lower Saxony, the certificate has the examiner hand-off card`);
  if (await p.locator('#cx-pass [data-go="handoff"]').count()) {
    await p.click('#cx-pass [data-go="handoff"]');
    await p.waitForSelector('#view [name], #view input[type="checkbox"]', { timeout: 5000 }).catch(() => {});
    await at(p, info, 'passed: examiner hand-off');
    check(await p.evaluate(() => TR.S.view) === 'handoff', `${combo}: the hand-off card opens the hand-off screen`);
  }
  await tab(p, info, 'me');
  await at(p, info, 'passed: Me');
}

/* The regional editions (usEdition, regionalGerman): the variant is picked when the content loads, from the place. */
async function walkRegional(b, o, place) {
  const combo = `${o.width}px ${o.scheme} ${o.lang} ${place}`;
  const { ctx, p, info } = await open(b, o, combo);
  info.app = true;
  await p.goto(URL);
  await p.click('[data-course="puppy"]'); await p.click('[data-act="obskip"]'); await settle(p, info);
  await p.evaluate((pl) => { TR.S.nation = pl; TR.go('road'); }, place);
  await p.reload(); await settle(p, info);
  const html = await p.evaluate(() => document.documentElement.lang);
  check(html === (place === 'us' ? 'en-US' : 'de-CH'), `${combo}: the ${place === 'us' ? 'US' : 'Swiss German'} edition is used there (lang ${html})`);
  for (const [id, name] of [['road', 'Road'], ['trial', 'Puppy'], ['learn', 'Learn'], ['me', 'Me']]) { await tab(p, info, id); await at(p, info, name); }
  await ctx.close();
}

/* Me holds a card from many features: it must stay usable. With meGroups (docs/me-groups.md) its cards sit in five
   sections that open and close, with a contents list; tests/lib/me.js reads the structure and the heights. */
async function meScreen(p, info, combo, r) {
  /* the cards of features that need the stand-ins' answers (research data; the council link and hand-off) */
  const want = ['rs-me', 'me-council', 'me-handoffs'];
  const have = await p.evaluate((ids) => ids.filter((id) => document.getElementById(id)), want);
  check(have.length === want.length, `${combo}: Me has the research, council link and hand-off cards`, want.filter((x) => !have.includes(x)));
  const s = await ME.meStructure(p), h = await ME.meHeights(p);
  report.me.push(Object.assign({ combo }, h, { cards: s.cards }));
  console.log(`${combo}: Me is ${h.now} px tall as it opens (${(h.now / h.screen).toFixed(1)} screens of ${h.screen} px), ${h.closed} px with every section closed (${(h.closed / h.screen).toFixed(1)}), ${h.open} px with everything open (${(h.open / h.screen).toFixed(1)}); ${s.cards} cards in ${s.sections.length} sections`);
  check(s.grouped, `${combo}: Me is in sections (meGroups)`);
  /* The budget: with every section closed, under 4 phone screens. Everything open (every section, every "More"
     disclosure, all badges with their words) is reported, not budgeted: it is the old long page plus the contents
     list, the section headings and the disclosures' summaries (about 950 px more), there to compare with it. */
  check(h.closed <= 4 * h.screen, `${combo}: with every section closed, Me is under 4 phone screens (${h.closed} px)`);
  check(s.h2 === s.sections.length && s.sectionHeads.every((x) => x.h2 === 1 && x.first === 'H2' && x.button && x.body), `${combo}: on Me, one h2 for each of the ${s.sections.length} sections, holding the button that opens it`, s.sectionHeads.map((x) => x.id));
  check(!s.notH3.length && !s.bigInside.length, `${combo}: every card on Me has an h3 heading to jump to, and no h1 or h2 inside a card`, { notH3: s.notH3, bigInside: s.bigInside });
  check(!s.outside.length, `${combo}: every card on Me is inside a section`, s.outside);
  check(s.startOverLast && !s.afterFooter.length, `${combo}: on Me, "Start over" is the last card, after the sections, and the footer (note, links, version) comes after it`, s.afterFooter);
  /* the contents list: each link opens its section and puts focus on its button */
  const toc = [];
  for (const sec of s.toc) {
    await p.evaluate(() => TR.meSecAll(false));
    await p.click(`#view .me-toc a[data-me-toc="${sec}"]`);
    toc.push(await p.evaluate((sec) => { const b = document.getElementById(`me-sec-${sec}-btn`); return b && b.getAttribute('aria-expanded') === 'true' && document.activeElement === b ? '' : sec; }, sec));
  }
  check(s.toc.length === s.sections.length && s.tocHrefs && !toc.filter(Boolean).length, `${combo}: each link in Me's contents list opens its section and moves focus to it`, toc.filter(Boolean));
  /* everything open once, so the cards in closed sections are checked too (axe, ids, overflow) */
  await ME.openAllMe(p);
  await at(p, info, 'Me, everything open');
  await p.evaluate(() => { TR.meSecAll(false); TR.meSecOpen('progress', true); });
}

async function walkAdmin(b, o) {
  const combo = `${o.width}px ${o.scheme} ${o.lang}`;
  const { ctx, p, info } = await open(b, o, combo);
  await p.goto(URL + 'admin/');
  info.where = 'admin: sign-in';
  if (!(await p.waitForSelector('.anav .tab', { timeout: 15000 }).catch(() => null))) { unanswered(info); check(false, `${combo}: the admin console opens for an admin`, (await p.locator('main').innerText().catch(() => '')).slice(0, 300)); return ctx.close(); }
  const tabs = await p.evaluate(() => [...document.querySelectorAll('.anav .tab')].map((t) => t.dataset.tab));
  check(tabs.length >= 20 && ['research', 'council'].every((x) => tabs.includes(x)), `${combo}: the admin console shows ${tabs.length} tabs with everything on, Research data and Councils & examiners among them (${tabs.join(', ')})`);
  for (const t of tabs) { info.where = 'admin: ' + t; await p.click(`.anav .tab[data-tab="${t}"]`); await at(p, info, 'admin: ' + t); }
  await ctx.close();
}
async function walkPortal(b, o) {
  const combo = `${o.width}px ${o.scheme} ${o.lang}`;
  const { ctx, p, info } = await open(b, o, combo);
  await p.goto(URL + 'partners/');
  info.where = 'portal: sign-in';
  if (!(await p.waitForSelector('.ptabs .tab', { timeout: 15000 }).catch(() => null))) { unanswered(info); check(false, `${combo}: the partner portal opens for an organisation's owner`, (await p.locator('main').innerText().catch(() => '')).slice(0, 300)); return ctx.close(); }
  /* Each of the person's organisations: the rescue (the partner tabs), the council (Area dashboard, Invite links) and
     the examiners (Hand-offs). */
  const orgs = await p.evaluate(() => [...document.querySelectorAll('#org-pick option')].map((x) => x.value));
  check(orgs.length === SI.ORGS.length, `${combo}: the partner portal offers each of the person's ${SI.ORGS.length} organisations`, orgs);
  const seen = new Set();
  for (const id of orgs) {
    await p.selectOption('#org-pick', id); await settle(p, info);
    const type = await p.evaluate(() => { const o = document.querySelector('#org-pick option:checked'); return o ? o.textContent : ''; });
    const tabs = await p.evaluate(() => [...document.querySelectorAll('.ptabs .tab')].map((t) => t.dataset.tab));
    tabs.forEach((t) => seen.add(t));
    for (const t of tabs) { info.where = `portal: ${type}: ${t}`; await p.click(`.ptabs .tab[data-tab="${t}"]`); await at(p, info, `portal: ${type}: ${t}`); }
  }
  check(seen.size >= 6 && ['area', 'links', 'handoffs'].every((x) => seen.has(x)), `${combo}: the partner portal shows ${seen.size} tabs with everything on, the council's and the examiners' among them (${[...seen].join(', ')})`);
  await ctx.close();
}

/* ---------- 3. Load with everything on ---------- */
async function load(b) {
  const srv = await PL.startServer({ files: { '/config.js': SI.configJs(SI.SERVICES, FLAGS), '/js/cloud.js': SI.cloudStub() } });
  const prepare = (ctx) => SI.installStandIns(ctx, { flags: FLAGS, files: false });
  let save;
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    await prepare(ctx);
    const p = await ctx.newPage(); require('./lib/ready')(p);
    await p.goto(srv.url);
    await p.click('[data-course="puppy"]');
    await p.click('button[data-act="obskip"]');
    save = await p.evaluate(() => localStorage.getItem('trialrun.v1'));
    await ctx.close();
  }
  const runs = [];
  for (let i = 0; i < (QUICK ? 1 : 3); i++) { const r = await PL.measureLoad(b, srv.url, save, { prepare }); runs.push(r); console.log(`everything on, load ${i + 1}: ${PL.describe(r)}`); }
  srv.close();
  check(runs.every((r) => r.view === 'road' && r.road && !r.pageErrs.length), 'with everything on, each load ends on the Road with no page errors', runs.map((r) => [r.view, r.pageErrs]));
  const m = PL.medians(runs);
  const over = Object.keys(PL.ALL_BUDGET).filter((k) => m[k] > PL.ALL_BUDGET[k]);
  console.log('everything on, median', JSON.stringify(m), 'budget (everything on, tests/perf.js)', JSON.stringify(PL.ALL_BUDGET), over.length ? 'over the budget: ' + over.join(', ') : 'within the budget');
  return { m, over, runs };
}

(async () => {
  if (SHARD === 1) staticChecks();
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  guard = await OG.start();
  const b = await chromium.launch(OG.launchOptions(guard));
  const run = QUICK ? PLAN.combos().slice(0, 1) : PLAN.shard(SHARD, SHARDS);
  if (SHARDS > 1) console.log(`part ${SHARD} of ${SHARDS}: ${run.map(PLAN.key).join('; ')}`);
  for (const o of run) {
    const t0 = Date.now();
    await walkApp(b, o);
    /* The rescue dog and kitten courses: in English at both widths and in both schemes, and in German and Welsh at
       390 px light (their tabs and entry points are mostly the puppy course's, already walked in every combination). */
    if (!QUICK && PLAN.otherCourses(o)) for (const c of ['rescue', 'cat']) await walkApp(b, o, c);
    if (PLAN.regional(o)) await walkRegional(b, o, o.lang === 'en' ? 'us' : 'ch-zh');
    await walkPortal(b, o);
    if (PLAN.admin(o)) await walkAdmin(b, o);   /* the admin console is in English only */
    console.log(`${o.width}px ${o.scheme} ${o.lang}: walked in ${((Date.now() - t0) / 1000).toFixed(0)} s (${report.screens} screens so far)`);
  }
  /* The notification ranges as the app has them, with every module loaded. */
  if (SHARD === 1) {
    const { ctx, p } = await open(b, { width: 390, scheme: 'light', lang: 'en' }, 'ids');
    await p.goto(URL); await p.click('[data-course="puppy"]'); await p.click('[data-act="obskip"]');
    const ids = await p.evaluate(() => ({ ranges: TR.NT_RANGES, live: TR.NID, dates: TR.CID, meetups: TR.REMINDER_ID, lifecycle: TR.LC_NOTIFY_ID }));
    check(ids.ranges && ['live', 'dates', 'meetups', 'lifecycle'].every((k) => ids[k] === ids.ranges[k][0]), 'in the running app, each loaded source\'s first notification id is the start of its NT_RANGES range', ids);
    await ctx.close();
  }
  const perf = HOOKED || SHARD !== 1 ? { m: {}, over: [] } : await load(b);
  await b.close(); server.close(); await guard.close();
  check(!guard.attempts.length, 'no connection to an outside host that the stand-ins did not answer, in any part of the run (PostHog and every other service included; tests/lib/outside-guard.js)', guard.attempts);

  /* ---------- 4. Every file fetched is in the offline list ---------- */
  const missing = [...report.served].filter((f) => !NOT_OFFLINE(f) && !SHELL.includes(f) && f !== 'index.html');
  check(report.served.size > 300 && !missing.length, `every one of the ${report.served.size} files the app fetched with everything on is in the offline file list (sw.js)`, missing);

  const axeList = [...report.axe.values()];
  for (const f of axeList) console.error(`axe ${f.id} [${f.impact}] ${f.html}\n   ${f.msg}\n   in ${f.where.slice(0, 4).join(', ')}${f.where.length > 4 ? ' +' + (f.where.length - 4) : ''}`);
  check(!axeList.length, `axe (WCAG 2.2 AA) finds no violations on ${axe.seen.size} distinct screens`, axeList.map((f) => f.id));
  const [first, screens] = [...report.where.entries()][0];
  console.log(`\nscreens checked in each combination (${first}): ${screens.join('; ')}`);
  console.log(`\nsummary: ${run.length} combinations, ${report.screens} screens checked, ${axe.seen.size} distinct screens through axe`);
  console.log('Me heights (as it opens / every section closed / everything open): ' + report.me.map((m) => `${m.combo} ${m.now} / ${m.closed} / ${m.open} px (${(m.now / m.screen).toFixed(1)} / ${(m.closed / m.screen).toFixed(1)} / ${(m.open / m.screen).toFixed(1)} screens)`).join('; '));
  console.log('load with everything on (median): ' + JSON.stringify(perf.m) + (perf.over.length ? ' - over the everything-on budget for ' + perf.over.join(', ') : ''));
  if (errs.length) { console.error([...new Set(errs)].join('\n')); process.exit(1); }
  console.log('all-flags: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
