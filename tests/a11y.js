/* Accessibility, WCAG 2.2 AA (docs/accessibility.md).
   1. axe-core (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) on every view and state of the app, each in light and
      dark mode at 320 and 1280 px: the first run, the Road, stops, the breed matcher, the Puppy tab (quick trial,
      live trial set-up, household, events, the walk and training games, hand-over), every kind of lesson card, the
      food and advert games, review, the test parts, the certificate, Me, Local; the simulation (sim2) from set-up to
      result, and the animated puppy (animatedPuppy) in the room, practice room, Me and the Puppy tab; the kitten course
      (cats); the public pages; German and Welsh.
   2. Checks axe cannot make, scripted: the main flow by keyboard alone (first run, a stop, a lesson, the quick trial,
      the test, the certificate) with visible focus that is not hidden (2.1.1, 2.4.3, 2.4.7, 2.4.11); no keyboard
      trap (2.1.2); focus on view change and in menus; No time limit (2.2.1); reduced motion (2.3.3); reflow at
      320 px and 200% zoom (1.4.4, 1.4.10); text spacing (1.4.12); live regions that are not chatty (4.1.3);
      exactly one h1 on every screen audited in part 1, a main landmark and lang everywhere (1.3.1, 2.4.6, 3.1.1,
      3.1.2); one-time codes (3.3.8); single-pointer alternatives to every drag (2.5.7); the simulation's controls at
      least 24 px (2.5.8); toasts announced, never taking focus, never rushed (4.1.3, 2.2.1); videos only with
      captions and a transcript (1.2.1 to 1.2.3).
   3. The other suites' screens (accounts, households, the admin console with Insights, the partner portal, payments,
      AI consent, analytics consent, circles, emails, the insurer card, review mode, store builds, German, Welsh)
      checked with axe the same way, by running those suites with tests/lib/a11y-hook.js, which reuses their
      stand-ins. A11Y_QUICK=1 skips this part.
   The allow-list (tests/lib/a11y-rules.js) is short and says why each entry is not a real failure.
   Run with: NODE_PATH=$(npm root -g) node tests/a11y.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 120, learn: { done: { 1: true, 2: true } } };
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const { pauseNow } = require('./lib/until');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): open them all, so axe and the checks see every card */
const { spawnSync } = require('child_process');
const found = new Map();
/* A11Y_ONLY=2,7a runs only those sections (while working on them); the default runs everything. */
const ONLY = (process.env.A11Y_ONLY || '').split(',').filter(Boolean);
/* A11Y_SHARD=k/n (CI): part 1 runs sections 1 to 7; section 8's suites are shared out between all n parts by their
   measured time (tests/ci-timings.json, from scripts/ci-balance.mjs; tests/lib/ci-shard.js), part 1 counting sections
   1 to 7 as work it already has, so the parts finish together (docs/ci.md). A suite with no measured time counts as
   the median one; without the timings file, part 1 takes no suites and the others share them evenly. Without
   A11Y_SHARD, everything runs in one go. */
const CI_SHARD = require('./lib/ci-shard');
const [SHARD, SHARDS] = CI_SHARD.parseShard(process.env.A11Y_SHARD) || [0, 1];
const want = (n) => (n === '8' || SHARD === 1 || SHARD === 0) && (!ONLY.length || ONLY.some((o) => n === o || n.startsWith(o)));
/* The suites of section 8 that this part runs (all of them without A11Y_SHARD). */
const mySuites = (suites) => {
  if (SHARDS === 1) return suites;
  const t = (CI_SHARD.timings().a11y) || {};
  const pre = typeof t['sections-1-7'] === 'number' ? t['sections-1-7'] : Infinity;
  return CI_SHARD.lpt(suites, SHARDS, { weight: t.suites || {}, preload: [pre] }).bins[SHARD - 1];
};

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [];
  /* The hour-by-hour trial unless a section asks for the simulation (sim2 is on by default in www/config.js; section 3
     and the simulation checks turn it on). */
  const mk = async ({ flags = {}, config = {}, save = SAVE, hash = '', clock = true, locale = 'en-GB', reducedMotion = 'no-preference', width = 320, height = 720 } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, reducedMotion, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (clock) await ctx.addInitScript(() => window.addEventListener('DOMContentLoaded', () => { try { for (const k in PACE) PACE[k].m = 0.15; } catch (e) { /* not the app */ } }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ sim2: false }, flags))});` }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: 'text/plain', body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    if (clock) await p.clock.install();
    await p.goto(URL + hash);
    return p;
  };
  /* Pause the page's fake clock just ahead of its own time (tests/lib/until.js: retried further ahead when a slow
     runner passes that point first, "Cannot fast-forward to the past"). */
  const freeze = (p) => pauseNow(p, 50);
  /* The allow-list is in tests/lib/a11y-rules.js. A target-size or label-content-name-mismatch result that it does
     not explain is also checked again with the element scrolled into view, on its own: axe can report an element
     that sits half outside #view as obscured even when it is not clipped by #view itself (a list inside it). */
  const RECHECK = ['target-size', 'label-content-name-mismatch'];
  const clippedOnly = async (p, rule, target) => {
    const ok = await p.evaluate((sel) => { const n = document.querySelector(sel); if (!n) return false; n.scrollIntoView({ block: 'center' }); return true; }, target.join(' ')).catch(() => false);
    if (!ok) return false;
    let done = false; const run = new AxeBuilder({ page: p }).withRules([rule]).include(target.join(' ')).setLegacyMode(true).analyze().finally(() => { done = true; });
    while (!done) await p.clock.runFor(1).catch(() => {});
    return (await run).violations.length === 0;
  };
  /* Problems found by the scripted checks, by WCAG criterion (section 7, and the one-h1 check in every audit). */
  const issues = new Map();
  const issue = (crit, what, where) => { const k = crit + ' ' + what; if (!issues.has(k)) issues.set(k, new Set()); issues.get(k).add(where); };
  /* Every screen has exactly one h1, its main heading (1.3.1, 2.4.6): headings that are shown, not hidden ones. */
  const oneH1 = async (p, label) => {
    const n = await p.evaluate(() => [...document.querySelectorAll('h1')].filter((h) => h.getClientRects().length && !h.closest('[hidden], [aria-hidden="true"], [inert]')).map((h) => h.textContent.trim().slice(0, 40))).catch(() => null);
    if (n && n.length !== 1) issue('1.3.1', `${n.length} h1 headings (a screen has exactly one)${n.length ? ': ' + n.join(' | ') : ''}`, label);
  };
  const audit = async (p, label) => {
    await oneH1(p, label);
    await freeze(p);
    for (const scheme of ['light', 'dark']) for (const width of [320, 1280]) {
      await p.emulateMedia({ colorScheme: scheme });
      await p.setViewportSize({ width, height: 720 });
      /* Page time is held still, so a timed screen stays as it is; axe's own zero-delay timers are run by hand. */
      let done = false; const run = new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze().finally(() => { done = true; });
      while (!done) await p.clock.runFor(1).catch(() => {});
      const r = await run;
      for (const v of r.violations) for (const n of v.nodes) {
        if (await falsePositive(p, v.id, n)) continue;
        if (RECHECK.includes(v.id) && await clippedOnly(p, v.id, n.target)) continue;
        const k = v.id + ' ' + n.target.join(' ');
        if (!found.has(k)) found.set(k, { id: v.id, impact: v.impact, target: n.target.join(' '), html: n.html.slice(0, 160), msg: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 200) + (process.env.A11Y_DEBUG ? ' ' + JSON.stringify(n.any.concat(n.all, n.none).map((c) => c.data)) : ''), where: new Set() });
        found.get(k).where.add(label + ' ' + scheme + ' ' + width);
      }
    }
    await p.setViewportSize({ width: 320, height: 720 });
    await p.clock.resume();
  };
  const ev = (p, fn, arg) => p.evaluate(fn, arg);
  /* Me is in sections (meGroups, on as shipped), only the first open: every section, "More" disclosure and the badges
     are opened on Me, since axe skips hidden content (and the steps below use controls inside them). */
  const go = async (p, v) => { await ev(p, (v) => TR.go(v), v); if (v === 'me') await ME.openAllMe(p); };

  /* Tries to reach a state; a step that cannot be reached is a failure (the audit would otherwise miss it). */
  const step = async (p, label, fn) => { try { await fn(); } catch (e) { errs.push('COULD NOT REACH ' + label + ': ' + e.message.split('\n')[0]); return; } await audit(p, label); };
  const run = (p, ms) => p.clock.runFor(ms);
  const until = async (p, fn, arg, max = 400) => { for (let i = 0; i < max; i++) { if (await p.evaluate(fn, arg)) return; await run(p, 100); } throw new Error('timed out waiting'); };

  /* ---------- 1. First run (no save) ---------- */
  if (want('1')) {
    /* as shipped (onboarding2, docs/onboarding2.md): Meet, About you, the room, then the Road's next-step card */
    const p = await mk({ save: null });
    await step(p, 'intro-meet', async () => {});
    await step(p, 'intro-meet-petted', () => p.click('#ob2-pup'));
    await step(p, 'intro-you', () => p.click('[data-act="ob2next"]'));
    await step(p, 'intro-you-picked', async () => { await p.click('[data-ob2set="who:house"]'); await p.click('[data-ob2set="worry:nights"]'); });
    await step(p, 'intro-room-cue', async () => { await p.click('[data-act="ob2next"]'); await run(p, 3500); });
    await step(p, 'intro-yay', () => p.click('#ob-door'));
    await step(p, 'road-first', () => p.click('[data-act="obdone"]'));
    await p.context().close();
    /* switched off (config.js onboarding2: false): the earlier first run */
    const q = await mk({ save: null, flags: { onboarding2: false } });
    await step(q, 'intro-name (onboarding2 off)', async () => {});
    await step(q, 'intro-look (onboarding2 off)', () => q.click('[data-act="obname"]'));
    await step(q, 'intro-look-picked (onboarding2 off)', () => q.click('[data-look="0"]'));
    await q.context().close();
  }
  /* ---------- 2. The course, flags off: road, match, trial, games, lessons, test, certificate, Me ---------- */
  if (want('2')) {
    const p = await mk();
    await step(p, 'road', async () => {});
    await step(p, 'road-daily-answered', async () => { const a = await ev(p, () => TR.bankQ(TR.S.daily.q).a); await p.click(`button[data-daily="${a}"]`); });
    for (const n of [1, 8, 10]) await step(p, 'stop-' + n, async () => { await go(p, 'road'); await p.click(`[data-stop="${n}"]`); });
    await step(p, 'match-question', async () => { await ev(p, () => { TR.S.match = { step: 0, a: {}, done: false }; }); await go(p, 'match'); });
    await step(p, 'match-results', async () => { for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`); });
    await step(p, 'puppy-tab', async () => { await p.click('button[data-pick="lab"]').catch(() => go(p, 'trial')); await go(p, 'trial'); });
    await step(p, 'trial-live-setup', () => p.click('[data-mode="live"]'));
    await step(p, 'trial-quick-setup-household', async () => { await p.click('[data-mode="quick"]'); await p.click('button[data-act="careradd"]'); await p.fill('input[data-carer="0"]', 'Sam'); await p.fill('input[data-carer="1"]', 'Alex'); });
    await step(p, 'trial-running', async () => { await p.click('button[data-act="tstart"]'); await run(p, 500); });
    await step(p, 'trial-paused', () => p.click('button[data-act="pause"]'));
    await step(p, 'trial-event', async () => { for (let i = 0; i < 60 && !(await ev(p, () => !!TR.S.trial.pending)); i++) await p.click('button[data-act="step"]'); if (!(await ev(p, () => !!TR.S.trial.pending))) throw new Error('no event'); });
    await step(p, 'trial-event-answered', () => p.click('button[data-ev="0"]'));
    await p.click('button[data-act="evdone"]');
    await step(p, 'walk-ready', () => p.click('button[data-do="walk"]'));
    await step(p, 'walk-moment', async () => { await p.click('button[data-act="walkgo"]'); await run(p, 50); });
    await step(p, 'walk-feedback', async () => { await p.click('button[data-call="stop"]'); });
    await step(p, 'walk-done', async () => { await until(p, () => TR.S.trial.walk && TR.S.trial.walk.phase === 'done'); });
    await p.click('button[data-act="walkdone"]');
    await step(p, 'train-ready', () => p.click('button[data-do="train"]'));
    await step(p, 'train-sit', async () => { await p.click('button[data-act="trgo"]'); await until(p, () => TR.S.trial.tr && TR.S.trial.tr.phase === 'sit'); });
    await step(p, 'train-between', () => p.click('button[data-act="mark"]'));
    await ev(p, () => { TR.S.trial.tr = null; TR.render(); });
    await step(p, 'trial-handover-link', () => p.click('button[data-handto="1"]'));
    const link = await p.inputValue('#hand-link').catch(() => '');
    if (link) {
      const p2 = await mk({ save: null });
      await step(p2, 'take', async () => { await p2.goto(link); await p2.waitForSelector('button[data-act="take"]'); });
      await p2.context().close();
    }
    await p.click('button[data-act="handback"]').catch(() => {});
    await step(p, 'trial-done', async () => { await ev(p, () => { TR.S.trial.pending = null; TR.S.trial.paused = false; TR.finishTrial(); TR.render(); }); });
    await step(p, 'trial-decided', () => p.click('button[data-dec="yes"]'));
    /* Learn: the list, every card of lessons 1 to 12 (one audit per kind of card), the games */
    await step(p, 'learn', () => go(p, 'learn'));
    const seen = new Set();
    for (let n = 1; n <= 12; n++) {
      await go(p, 'learn'); await p.click(`button[data-lesson="${n}"]`);
      const info = await ev(p, (n) => ({ d: TR.deck(n).map((c) => c.k), T: TR.TRY[n], a: TR.checkQ(n).a }), n);
      for (const k of info.d) {
        const kind = k === 'try' ? 'try-' + info.T.kind : k;
        if (!seen.has(kind)) { seen.add(kind); await audit(p, `lesson${n}-${kind}`); }
        if (k === 'try') {
          const T = info.T;
          if (T.kind === 'sort') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-sort="${i}:${T.items[i][1]}"]`);
          if (T.kind === 'feel') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-feel="${i}:${T.items[i][2]}"]`);
          if (T.kind === 'spot') for (let i = 0; i < T.items.length; i++) if (T.items[i][1]) await p.click(`button[data-spot="${i}"]`);
          if (T.kind === 'order') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-ord="${i}"]`);
          else await p.click('button[data-act="trycheck"]');
          if (!seen.has(kind + '-checked')) { seen.add(kind + '-checked'); await audit(p, `lesson${n}-${kind}-checked`); }
        }
        if (k === 'check') { await p.click(`button[data-lq="${info.a}"]`); if (!seen.has('check-answered')) { seen.add('check-answered'); await audit(p, `lesson${n}-check-answered`); } }
        await p.click('button[data-act="lnext"]');
      }
      if (n === 12) await audit(p, 'lesson-finished');
      await p.click('button[data-act="lclose"]');
    }
    await step(p, 'snack', async () => { await go(p, 'learn'); await p.click('button[data-lesson="snack"]'); });
    await step(p, 'snack-answered', async () => { const safe = await ev(p, () => TR.SNACKS[TR.S.snack.order[0]].safe); await p.click(`button[data-snack="${safe ? 0 : 1}"]`); });
    await step(p, 'snack-done', async () => { await p.click('button[data-act="snacknext"]'); for (let i = 1; i < 10; i++) { const safe = await ev(p, () => TR.SNACKS[TR.S.snack.order[TR.S.snack.i]].safe); await p.click(`button[data-snack="${safe ? 1 : 0}"]`); await p.click('button[data-act="snacknext"]'); } });
    await p.click('button[data-act="lclose"]').catch(() => {});
    await step(p, 'advert', async () => { await go(p, 'learn'); await p.click('button[data-lesson="ad"]'); });
    await step(p, 'advert-checked', async () => { for (const i of [0, 1, 2]) await p.click(`button[data-adline="${i}"]`); await p.click('button[data-act="adcheck"]'); });
    await p.click('button[data-act="lclose"]').catch(() => {});
    await step(p, 'review-due', async () => { await ev(p, () => { for (const id of Object.keys(TR.S.review)) TR.S.review[id].due = '2000-01-01'; TR.S.review['L1.0'] = { sk: 'feeding', due: '2000-01-01', step: 0, n: 0, last: '2000-01-01' }; }); await go(p, 'learn'); });
    await step(p, 'review-card', () => p.click('[data-act="revgo"]'));
    await p.click('button[data-act="lclose"]').catch(() => go(p, 'learn'));
    /* Test */
    await step(p, 'test', () => go(p, 'test'));
    await step(p, 'practice', () => p.click('button[data-act="pracstart"]'));
    await step(p, 'practice-answered', async () => { const a = await ev(p, () => TR.bankQ(TR.S.prac.cur).a); await p.click(`button[data-pq="${a}"]`); });
    await p.click('button[data-act="pracend"]');
    await step(p, 'theory-question', () => p.click('button[data-act="mcstart"]'));
    const n = await ev(p, () => TR.S.test.mc.qs.length);
    await step(p, 'theory-done', async () => { for (let i = 0; i < n; i++) { const a = await ev(p, () => TR.bankQ(TR.S.test.mc.qs[TR.S.test.mc.i].id).a); await p.click(`button[data-tq="${a}"]`); } });
    await step(p, 'hazards', () => p.click('button[data-act="hzstart"]'));
    await step(p, 'hazards-found', async () => { for (const id of ['choc', 'carrot']) await p.click(`button[data-obj="${id}"]`); });
    await step(p, 'hazards-done', async () => { for (const id of ['grapes', 'pills', 'cable', 'door', 'gum']) await p.click(`button[data-obj="${id}"]`); await p.click('button[data-act="hzend"]').catch(() => {}); });
    await step(p, 'reading-clip', async () => { await p.click('button[data-act="rdstart"]'); await until(p, () => TR.S.test.rd.frame === 1); });
    await step(p, 'reading-early', () => p.click('button[data-act="rdstep"]'));
    await step(p, 'reading-review', async () => { await until(p, () => TR.S.test.rd.frame >= 2 || TR.S.test.rd.status === 'review'); if (await ev(p, () => TR.S.test.rd.status === 'run')) await p.click('button[data-act="rdstep"]'); });
    await step(p, 'test-all-done', async () => { for (let c = 0; c < 2; c++) { await p.click('button[data-act="rdnext"]'); await until(p, () => TR.S.test.rd.frame >= 2 || TR.S.test.rd.status === 'review'); if (await ev(p, () => TR.S.test.rd.status === 'run')) await p.click('button[data-act="rdstep"]'); } await p.click('button[data-act="rdnext"]'); });
    await step(p, 'pass', async () => { await ev(p, () => { Object.assign(TR.S.test.mc, { passed: true }); Object.assign(TR.S.test.hz, { passed: true }); Object.assign(TR.S.test.rd, { passed: true }); }); await go(p, 'pass'); await p.fill('#owner-name', 'Sam Example').catch(() => {}); });
    await step(p, 'road-passed', () => go(p, 'road'));
    await step(p, 'me', () => go(p, 'me'));
    await step(p, 'local', () => go(p, 'local'));
    await step(p, 'local-area', async () => { await p.fill('#local-area', 'EH3').catch(() => {}); await p.click('[data-act="localarea"]').catch(() => {}); });
    await step(p, 'puppy-tab-after', () => go(p, 'trial'));
    await p.context().close();
  }

  /* ---------- 3. The puppy simulation (sim2) ---------- */
  if (want('3')) {
    const p = await mk({ flags: { sim2: true }, save: Object.assign({}, SAVE, { view: 'trial' }) });
    const card = async () => { for (let i = 0; i < 3 && await p.locator('#sim-card').count(); i++) { if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]'); await run(p, 50); } };
    await step(p, 'sim-setup', () => p.waitForSelector('[data-sim="start"]'));
    await step(p, 'sim-session-question', async () => { await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); });
    await step(p, 'sim-play', async () => { await p.click('[data-sim-session="0"]'); await run(p, 2300); });
    await step(p, 'sim-acted', async () => { await card(); await p.click('[data-sim-act="takeOut"]').catch(() => p.click('#sim-bar [data-sim-act]')); await run(p, 200); });
    await step(p, 'sim-decision-card', async () => { for (let i = 0; i < 720 && !(await p.locator('#sim-card').count()); i++) await run(p, 500); await p.waitForSelector('#sim-card', { timeout: 2000 }); });
    await step(p, 'sim-decision-picked', () => p.locator('#sim-card [data-sim-opt]').first().click());
    await card();
    await step(p, 'sim-paused', async () => { await p.click('[data-sim="pause"]'); await run(p, 50); });
    await step(p, 'sim-what', async () => { await p.click('[data-sim="what"]'); await run(p, 150); });
    await step(p, 'sim-log', async () => { await p.click('[data-sim="log"]'); await run(p, 150); });
    await step(p, 'sim-more', async () => { await card(); await p.click('[data-sim-act="more"]'); await run(p, 150); });
    await p.keyboard.press('Escape');
    await step(p, 'sim-debrief', async () => { await card(); await p.evaluate(() => document.querySelector('[data-sim="endDay"]').click()); await p.waitForSelector('.sim-tl-list'); });
    await step(p, 'sim-why', async () => { const w = p.locator('.sim-tl-list .linkish:has(.chip)').first(); if (await w.count()) { await w.click(); await p.waitForSelector('#sim-why'); } });
    await step(p, 'sim-what-if', async () => { await p.locator('[data-sim-whatif]').first().click(); await p.waitForSelector('#sim-wires', { timeout: 20000 }); });
    await step(p, 'sim-planner', async () => { await p.click('[data-sim="toPlanner"]'); await p.waitForSelector('[data-sim-plan]'); });
    await step(p, 'sim-skip', async () => { await p.click('[data-sim="runSkip"]'); for (let i = 0; i < 200 && !(await p.locator('[data-sim="startDay"]').count()); i++) await run(p, 200); await p.waitForSelector('[data-sim="startDay"]', { timeout: 100 }); });
    await step(p, 'sim-day-2', async () => { await p.click('[data-sim="startDay"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="5"]'); await run(p, 300); });
    await step(p, 'sim-result', async () => {
      await card(); await p.evaluate(() => document.querySelector('[data-sim="endDay"]').click()); await p.waitForSelector('[data-sim="toPlanner"]');
      await p.click('[data-sim="toPlanner"]'); await p.click('[data-sim="runSkip"]');
      for (let i = 0; i < 200 && !(await p.locator('[data-sim="startDay"]').count()); i++) await run(p, 200);
      await p.click('[data-sim="startDay"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="0"]');
      await card(); await p.evaluate(() => document.querySelector('[data-sim="endDay"]').click());
      await p.waitForSelector('[data-sim="toResult"]'); await p.click('[data-sim="toResult"]');
      for (let i = 0; i < 200 && !(await p.locator('.sim-result').count()); i++) await run(p, 200);
      await p.waitForSelector('.sim-result', { timeout: 100 });
    });
    await step(p, 'sim-practice-room', async () => { await go(p, 'trial'); const b = p.locator('[data-sim="practice"]'); if (await b.count()) await b.first().click(); });
    await step(p, 'sim-me', () => go(p, 'me'));
    await p.context().close();
  }

  /* ---------- 3p. The animated puppy (animatedPuppy flag): the room, the practice room, the coat choice in Me, the Puppy tab ---------- */
  if (want('3p')) {
    const p = await mk({ flags: { sim2: true, animatedPuppy: true }, save: Object.assign({}, SAVE, { view: 'trial' }) });
    await step(p, 'pupanim-puppy-tab', () => p.waitForSelector('#home-dog svg.pr'));
    await step(p, 'pupanim-sim-play', async () => { await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-pup svg.pr'); await run(p, 1500); });
    await step(p, 'pupanim-sim-stressed', async () => { await p.click('[data-sim="pause"]'); await ev(p, () => { const m = TR.sim(); m.s.needs.stress = 90; m.rt.ladder = null; TR.refresh(true); }); await run(p, 200); });
    await step(p, 'pupanim-practice-room', async () => { await go(p, 'trial'); const b = p.locator('[data-sim="practice"]'); if (await b.count()) { await b.first().click(); await p.waitForSelector('#pr-pup svg.pr'); await p.click('[data-pr-sig="whaleEye"]'); } });
    await step(p, 'pupanim-me-coats', async () => { await go(p, 'me'); await p.waitForSelector('#pr-coats'); await p.click('#pr-coats [data-coat="merle"]'); });
    await p.context().close();
  }

  /* ---------- 4. The kitten course (cats) ---------- */
  if (want('4')) {
    const read = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', n + '.json'), 'utf8'));
    const p = await mk({ flags: { cats: true }, save: null });
    await step(p, 'species', () => p.waitForSelector('button[data-species="cat"]'));
    await step(p, 'kitten-intro', async () => { await p.click('button[data-species="cat"]'); await p.waitForFunction(() => window.TR && TR.ready && TR.catMode, null, { timeout: 15000 }); });
    await step(p, 'kitten-intro-you', async () => { await p.locator('[data-ob2look]').nth(4).click(); await p.click('[data-act="ob2next"]'); });
    await p.click('[data-act="ob2next"]');
    await step(p, 'kitten-intro-room', async () => { await ev(p, () => { TR.S.onboard.step = 'room'; TR.render(); }); await run(p, 3500); });
    await p.click('[data-act="obdoor"]'); await p.click('[data-act="obdone"]');
    await step(p, 'kitten-road', () => go(p, 'road'));
    await step(p, 'kitten-types', async () => { await p.click('[data-stop="1"]'); await p.click('#view [data-go="ctype"]'); });
    await step(p, 'kitten-types-done', async () => { for (const q of read('cat-types').items) await p.click(`button[data-ktype="${q.id}:0"]`); });
    await step(p, 'kitten-learn', () => go(p, 'learn'));
    await step(p, 'kitten-lesson-eyes', async () => { await p.click('button[data-lesson="1"]'); const d = await ev(p, () => TR.deck(1).map((c) => c.k)); for (let i = 0; i < d.indexOf('eyes'); i++) await p.click('button[data-act="lnext"]'); });
    await p.click('button[data-act="lclose"]');
    await step(p, 'kitten-room', () => go(p, 'trial'));
    await step(p, 'kitten-room-care', async () => { await p.click('#khome-tray [data-kdo="litter"]'); await p.click('button[data-ksig="puffed"]'); });
    const GAMES = Object.fromEntries(read('cat-games').items.map((g) => [g.id, g]));
    for (const id of ['litter', 'scratch', 'wand', 'read']) {
      await step(p, 'kitten-game-' + id, async () => { await go(p, 'trial'); await p.click(`#k-games [data-lesson="cat-${id}"]`); });
      let k0 = 0;
      for (const st of GAMES[id].steps) {
        if (st.kind === 'spot') { for (let k = 0; k < st.spots.length; k++) if (st.spots[k].good) await p.click(`button[data-kspot="${k}"]`); await p.click('button[data-act="kgcheck"]'); }
        else await p.click(`button[data-kgo="${st.opts.findIndex((o) => o.good)}"]`);
        if (!k0++) await audit(p, `kitten-game-${id}-answered`);
        await p.click('button[data-act="kgnext"]');
      }
      await audit(p, `kitten-game-${id}-done`);
    }
    await step(p, 'kitten-trial-setup', () => go(p, 'trial'));
    await step(p, 'kitten-trial-running', async () => { await p.click('button[data-mode="quick"]'); await p.click('button[data-act="tstart"]'); await run(p, 300); });
    await step(p, 'kitten-trial-event', async () => {
      await p.click('button[data-act="pause"]');
      for (let i = 0; i < 80 && !(await ev(p, () => !!TR.S.cat.trial.pending)); i++) { if (await p.locator('button[data-act="step"]').count()) await p.click('button[data-act="step"]'); else break; }
      if (!(await ev(p, () => !!TR.S.cat.trial.pending))) throw new Error('no kitten event');
    });
    await step(p, 'kitten-trial-event-answered', () => p.click('button[data-kev="0"]'));
    await p.click('button[data-act="kevdone"]');
    await step(p, 'kitten-live-setup', async () => { await p.click('button[data-act="tsetup"]').catch(() => {}); await ev(p, () => { TR.S.cat.trial = null; TR.render(); }).catch(() => {}); await go(p, 'trial'); await p.click('button[data-mode="live"]'); });
    await step(p, 'kitten-live-running', async () => { await p.click('button[data-days="3"]'); await p.click('button[data-act="tstart"]'); });
    await step(p, 'kitten-test', () => go(p, 'test'));
    await step(p, 'kitten-hazards', async () => { await p.click('button[data-act="hzstart"]'); });
    await ev(p, () => { TR.S.test.hz.status = 'idle'; TR.render(); });
    await step(p, 'kitten-reading', async () => { await p.click('button[data-act="rdstart"]'); await run(p, 50); });
    await step(p, 'kitten-pass', async () => { await ev(p, () => { TR.S.test.rd.status = 'idle'; for (const k of ['mc', 'hz', 'rd']) TR.S.test[k].passed = true; }); await go(p, 'pass'); });
    await step(p, 'kitten-me', () => go(p, 'me'));
    await p.context().close();
  }

  /* ---------- 5. Public pages ---------- */
  if (want('5')) for (const page of ['join', 'privacy', 'terms', 'verify', 'support', 'delete-account', 'email-preferences', 'back', 'supporters', 'security', 'security-policy']) {
    const p = await mk({ save: null, hash: page + '.html' });
    await step(p, page + '.html', async () => {});
    if (page === 'verify') await step(p, 'verify.html?code', () => p.goto(URL + 'verify.html?code=ABCD1234'));
    await p.context().close();
  }

  /* ---------- 6. German and Welsh (long words, other plate letters) ---------- */
  if (want('6')) for (const lang of ['de', 'cy']) {
    const p = await mk({ flags: { locales: ['en', 'de', 'cy'] }, locale: lang === 'de' ? 'de-DE' : 'cy-GB', save: Object.assign({}, SAVE, { nation: lang === 'de' ? 'de-be' : 'wal' }) });
    await step(p, lang + '-road', async () => {});
    await step(p, lang + '-lesson', async () => { await go(p, 'learn'); await p.click('button[data-lesson="1"]'); });
    await step(p, lang + '-trial', () => go(p, 'trial'));
    await step(p, lang + '-test', () => go(p, 'test'));
    await step(p, lang + '-me', () => go(p, 'me'));
    await p.context().close();
  }

  /* ---------- 7. Checks axe cannot make ---------- */

  /* ---------- 5b. The pilot kit's Feedback button and dialog (pilot flag, no accounts: kept to send later) ---------- */
  if (want('5b')) {
    const p = await mk({ flags: { pilot: true } });
    const inDialog = () => p.evaluate(() => { const a = document.activeElement, d = document.getElementById('pilot-fb'); return !!(a && d && d.contains(a)); });
    await step(p, 'pilot-top-bar', async () => { await p.waitForSelector('.pfb-top'); });
    await step(p, 'pilot-feedback-form', async () => { await p.click('.pfb-top'); await p.waitForSelector('#pilot-fb #pfb-what'); });
    if (!(await inDialog())) issue('2.4.3', 'opening the feedback dialog does not put focus in it', 'pilot');
    await p.keyboard.press('Tab');   /* to the rating, then the review button by keyboard */
    await p.click('#pfb-what'); await p.keyboard.type('The timer was too fast for me.');
    await step(p, 'pilot-feedback-review', async () => { await p.focus('[data-act="pfbreview"]'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-act="pfbsend"]'); });
    if (!(await inDialog())) issue('2.4.3', 'focus leaves the feedback dialog on Check', 'pilot');
    await step(p, 'pilot-feedback-done', async () => { await p.focus('[data-act="pfbsend"]'); await p.keyboard.press('Enter'); await p.waitForSelector('#pilot-fb [data-act="pfbclose"]'); });
    if (!(await inDialog())) issue('2.4.3', 'focus leaves the feedback dialog on Send', 'pilot');
    await p.keyboard.press('Escape');
    if (!(await p.evaluate(() => document.activeElement && document.activeElement.matches('.pfb-top')))) issue('2.4.3', 'closing the feedback dialog does not return focus to the Feedback button', 'pilot');
    await p.context().close();
  }
  /* Where focus is, whether it can be seen (an outline or ring) and whether something else covers it. */
  const focusInfo = (p) => p.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   /* after the page has scrolled it into view */
    const el = document.activeElement; if (!el || el === document.body || el === document.documentElement) return null;
    if (!el.__a11yId) el.__a11yId = (window.__a11yN = (window.__a11yN || 0) + 1);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || (cs.boxShadow && cs.boxShadow !== 'none');
    const pts = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.9], [0.1, 0.9], [0.9, 0.1]].map(([a, c]) => [r.left + r.width * a, r.top + r.height * c]);
    const shown = pts.some(([x, y]) => { if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false; const h = document.elementFromPoint(x, y); return !!h && (h === el || el.contains(h) || h.contains(el)); });
    const name = (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
    return { id: el.__a11yId, name: el.tagName.toLowerCase() + ' "' + name + '"', ring, shown, inView: !!el.closest('#view'), w: r.width, h: r.height };
  });
  /* Presses Tab until the control is focused (checking every stop on the way), then Enter. */
  const kbd = async (p, sel, where, key = 'Enter') => {
    let last = '', same = 0;
    for (let i = 0; i < 300; i++) {
      await p.keyboard.press('Tab');
      const f = await focusInfo(p);
      if (f) {
        if (!f.ring) issue('2.4.7', 'no visible focus on ' + f.name, where);
        if (!f.shown) issue('2.4.11', 'focused control hidden by other content: ' + f.name, where);
        if (f.id === last) { if (++same > 3) { issue('2.1.2', 'focus stuck on ' + f.name, where); break; } } else same = 0;
        last = f.id;
      }
      if (await p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel)) { await p.keyboard.press(key); return; }
    }
    throw new Error('could not reach ' + sel + ' with Tab');
  };
  const has = (p, sel) => p.locator(sel).count().then((n) => n > 0);
  let kpage = null;
  const kstep = async (label, fn) => { try { await fn(); } catch (e) {
    issue('2.1.1', 'keyboard: ' + e.message.split('\n')[0], label);
    if (process.env.A11Y_DEBUG && kpage) console.log('DEBUG', label, await kpage.evaluate(() => JSON.stringify({ view: TR.S.view, active: document.activeElement && document.activeElement.outerHTML.slice(0, 120), tabs: document.getElementById('tabs').outerHTML.slice(0, 600), inert: [...document.querySelectorAll('[inert]')].map((n) => n.id || n.className), trial: TR.S.trial.status })));
  } };

  /* 7a. The main flow by keyboard alone: first run, a stop, a lesson, the quick trial (No time limit), the test,
     the certificate. Real time: nothing here waits on the clock. */
  if (want('7a')) {
    const p = await mk({ save: null, clock: false }); kpage = p;
    const V = () => ev(p, () => TR.S.view);
    await kstep('first run', async () => {
      /* as shipped (onboarding2): the puppy (Enter says hello), the name, a look and Next on Meet; About you's choices and Next */
      await kbd(p, '#ob2-pup', 'first run');
      await kbd(p, '#ob2-name', 'first run', 'Tab'); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Control+A'); await p.keyboard.type('Biscuit');
      await kbd(p, '[data-ob2look="0"]', 'first run'); await kbd(p, '[data-act="ob2next"]', 'first run');
      await p.waitForSelector('[data-act="ob2youskip"]', { timeout: 8000 });
      await kbd(p, '[data-ob2set="worry:toilet"]', 'first run'); await kbd(p, '[data-act="ob2next"]', 'first run');
      await p.waitForSelector('[data-act="obdoor"]', { timeout: 8000 }); await kbd(p, '[data-act="obdoor"]', 'first run');
      await p.waitForSelector('[data-act="obdone"]', { timeout: 8000 }); await kbd(p, '[data-act="obdone"]', 'first run');
      if (await V() !== 'road') throw new Error('first run did not end on the Road');
    });
    await kstep('a stop', async () => {
      await kbd(p, '[data-stop="1"]', 'road');
      if (await V() !== 'stop') throw new Error('stop 1 did not open');
      /* 2.4.3: opening a screen moves focus to its heading, not back to the top of the page */
      if (!(await ev(p, () => !!document.activeElement.closest('#view')))) issue('2.4.3', 'focus not moved into the new screen when a stop opens', 'stop');
    });
    await kstep('a lesson', async () => {
      await kbd(p, '#tabs [data-go="learn"]', 'tabs'); await kbd(p, 'button[data-lesson="1"]', 'learn');
      if (!(await ev(p, () => !!document.activeElement.closest('#view')))) issue('2.4.3', 'focus not moved into the lesson when it opens', 'lesson');
      const info = await ev(p, () => ({ d: TR.deck(1).map((c) => c.k), T: TR.TRY[1], a: TR.checkQ(1).a }));
      for (const k of info.d) {
        const T = info.T;
        if (k === 'try') {
          if (T.kind === 'sort') for (let i = 0; i < T.items.length; i++) await kbd(p, `button[data-sort="${i}:${T.items[i][1]}"]`, 'lesson try');
          if (T.kind === 'feel') for (let i = 0; i < T.items.length; i++) await kbd(p, `button[data-feel="${i}:${T.items[i][2]}"]`, 'lesson try');
          if (T.kind === 'spot') for (let i = 0; i < T.items.length; i++) if (T.items[i][1]) await kbd(p, `button[data-spot="${i}"]`, 'lesson try');
          if (T.kind === 'order') for (let i = 0; i < T.items.length; i++) await kbd(p, `button[data-ord="${i}"]`, 'lesson try');
          else await kbd(p, 'button[data-act="trycheck"]', 'lesson try');
        }
        if (k === 'check') await kbd(p, `button[data-lq="${info.a}"]`, 'lesson check');
        await kbd(p, 'button[data-act="lnext"]', 'lesson ' + k);
      }
      if (!(await ev(p, () => !!TR.S.learn.done[1]))) throw new Error('lesson 1 not finished');
      await kbd(p, 'button[data-act="lclose"]', 'lesson');
    });
    await kstep('quick trial', async () => {
      await kbd(p, '#tabs [data-go="trial"]', 'tabs');
      if (await has(p, 'button[data-pick="lab"]')) await kbd(p, 'button[data-pick="lab"]', 'trial');
      await kbd(p, 'button[data-mode="quick"]', 'trial set-up'); await kbd(p, 'button[data-act="tstart"]', 'trial set-up');
      await kbd(p, 'button[data-pace="untimed"]', 'trial');
      for (let i = 0; i < 400 && await ev(p, () => TR.S.trial.status === 'running'); i++) {
        if (await has(p, 'button[data-ev="0"]')) await kbd(p, 'button[data-ev="0"]', 'trial event');
        else if (await has(p, 'button[data-act="evdone"]')) await kbd(p, 'button[data-act="evdone"]', 'trial event');
        else if (await has(p, 'button[data-act="step"]')) await kbd(p, 'button[data-act="step"]', 'trial');
        else throw new Error('the quick trial is waiting for something that has no button');
      }
      if (await ev(p, () => TR.S.trial.status) !== 'done') throw new Error('the quick trial did not finish');
      if (await has(p, 'button[data-dec="yes"]')) await kbd(p, 'button[data-dec="yes"]', 'trial done');
    });
    await kstep('test', async () => {
      await kbd(p, '#tabs [data-go="road"]', 'tabs'); await kbd(p, '[data-stop="9"]', 'road'); await kbd(p, '#view [data-go="test"]', 'stop 9');
      await kbd(p, 'button[data-pace="untimed"]', 'test');
      await kbd(p, 'button[data-act="mcstart"]', 'test');
      const n = await ev(p, () => TR.S.test.mc.qs.length);
      for (let i = 0; i < n; i++) { const a = await ev(p, () => TR.bankQ(TR.S.test.mc.qs[TR.S.test.mc.i].id).a); await kbd(p, `button[data-tq="${a}"]`, 'theory'); }
      await kbd(p, 'button[data-act="hzstart"]', 'test');
      if (await ev(p, () => !TR.S.test.hz.untimed)) issue('2.2.1', 'the hazard room is timed although No time limit was chosen', 'hazards');
      for (const id of ['choc', 'grapes', 'pills', 'cable', 'door', 'gum']) if (await has(p, `button[data-obj="${id}"]`)) await kbd(p, `button[data-obj="${id}"]`, 'hazards');
      if (await has(p, 'button[data-act="hzend"]')) await kbd(p, 'button[data-act="hzend"]', 'hazards');
      await kbd(p, 'button[data-act="rdstart"]', 'test');
      for (let i = 0; i < 200 && await ev(p, () => TR.S.test.rd.status !== 'done'); i++) {
        const rd = await ev(p, () => ({ s: TR.S.test.rd.status, f: TR.S.test.rd.frame, first: TR.CLIPS[TR.S.test.rd.clip].first }));
        if (rd.s === 'review') await kbd(p, 'button[data-act="rdnext"]', 'reading');
        else if (rd.f < rd.first) await kbd(p, 'button[data-act="rdframe"]', 'reading');
        else await kbd(p, 'button[data-act="rdstep"]', 'reading');
      }
      const passed = await ev(p, () => ['mc', 'hz', 'rd'].map((k) => k + ':' + !!TR.S.test[k].passed).join(' '));
      if (/false/.test(passed)) throw new Error('the test was not passed: ' + passed);
    });
    await kstep('certificate', async () => {
      await kbd(p, '#tabs [data-go="road"]', 'tabs'); await kbd(p, '[data-stop="10"]', 'road');
      await kbd(p, '#view [data-go="pass"]', 'stop 10');
      if (await V() !== 'pass') throw new Error('the certificate did not open');
      await kbd(p, '#owner-name', 'certificate', 'Tab'); await p.keyboard.press('Shift+Tab'); await p.keyboard.type('Sam Example');
      if (await ev(p, () => TR.S.name) !== 'Sam Example') throw new Error('the name was not taken');
    });
    /* 3.3.7: the name typed for the certificate is kept, not asked for again */
    await go(p, 'road'); await go(p, 'pass');
    if (await p.inputValue('#owner-name') !== 'Sam Example') issue('3.3.7', 'the certificate name is not kept', 'certificate');
    /* 2.1.2: Tab moves through the whole page and comes back round (no trap), on the Road and in Me */
    for (const v of ['road', 'me']) {
      await go(p, v);
      const seen = new Set(); let loops = 0;
      for (let i = 0; i < 400; i++) { await p.keyboard.press('Tab'); const f = await focusInfo(p); const k = f ? f.id : 'body'; if (seen.has(k) && i > 5) { loops++; if (loops > 3) break; } seen.add(k); }
      if (seen.size < 5) issue('2.1.2', 'Tab does not move through the ' + v + ' screen', v);
    }
    await p.context().close();
  }

  /* 7b. No time limit (2.2.1): the trial clock, the walk game's moments and the reading clips wait; the hazard room
     has no clock. Page time is moved on ten minutes and nothing may change by itself. */
  if (want('7b')) {
    const p = await mk({ save: Object.assign({}, SAVE, { pace: 'untimed', breed: 'lab' }) });
    await go(p, 'trial'); await p.click('button[data-mode="quick"]'); await p.click('button[data-act="tstart"]');
    const before = await ev(p, () => JSON.stringify([TR.S.trial.day, TR.S.trial.hour]));
    await run(p, 600000);
    if (await ev(p, () => JSON.stringify([TR.S.trial.day, TR.S.trial.hour])) !== before) issue('2.2.1', 'the quick trial clock moved by itself with No time limit', 'trial');
    if (!(await has(p, 'button[data-act="step"]'))) issue('2.2.1', 'no Next hour button with No time limit', 'trial');
    await p.click('button[data-do="walk"]').catch(() => {});
    if (await has(p, 'button[data-act="walkgo"]')) {
      await p.click('button[data-act="walkgo"]'); await run(p, 50);
      const w0 = await ev(p, () => JSON.stringify(TR.S.trial.walk)); await run(p, 600000);
      if (await ev(p, () => JSON.stringify(TR.S.trial.walk)) !== w0) issue('2.2.1', 'the walk game moved on by itself with No time limit', 'walk');
    } else issue('2.2.1', 'could not open the walk game to check it', 'walk');
    await ev(p, () => { TR.S.trial.walk = null; TR.render(); });
    await go(p, 'test'); await p.click('button[data-act="rdstart"]');
    await run(p, 600000);
    if (await ev(p, () => TR.S.test.rd.frame) !== 0) issue('2.2.1', 'a reading clip moved on by itself with No time limit', 'reading');
    await ev(p, () => { TR.S.test.rd.status = 'idle'; TR.render(); });
    await p.click('button[data-act="hzstart"]'); await run(p, 600000);
    if (await ev(p, () => TR.S.test.hz.status) !== 'run') issue('2.2.1', 'the hazard room ended by itself with No time limit', 'hazards');
    await p.context().close();
  }

  /* 7c. Live regions (4.1.3) are not chatty: while the quick trial runs at normal speed for a minute, the clock is
     not read out, and at most one message every few seconds is. */
  if (want('7c')) {
    const p = await mk({ save: Object.assign({}, SAVE, { pace: 'normal', breed: 'lab' }) });
    await ev(p, () => { for (const k in PACE) PACE[k].m = k === 'normal' ? 1.5 : PACE[k].m; });
    await go(p, 'trial'); await p.click('button[data-mode="quick"]'); await p.click('button[data-act="tstart"]');
    await ev(p, () => { window.__said = []; new MutationObserver((ms) => { for (const m of ms) { const n = m.target.nodeType === 1 ? m.target : m.target.parentElement; const live = n && n.closest('[aria-live]:not([aria-live="off"]), [role=status], [role=alert], [role=log]'); if (live && !live.closest('[hidden]')) window.__said.push(live.textContent.trim().slice(0, 80)); } }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
    for (let i = 0; i < 60; i++) { await run(p, 1000); if (await has(p, 'button[data-ev="0"]')) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); } }
    const said = [...new Set(await ev(p, () => window.__said))];
    if (process.env.A11Y_DEBUG) console.log('DEBUG live regions said', said.length, JSON.stringify(said.slice(0, 8)));
    if (said.length > 20) issue('4.1.3', `live regions changed ${said.length} times in a minute of the trial`, 'trial');
    if (said.some((x) => /^\D{0,20}\d{1,2}:\d{2}\D{0,20}$/.test(x))) issue('4.1.3', 'the trial clock is read out as it ticks', 'trial');
    await p.context().close();
  }

  /* 7d. Reduced motion (2.3.3): with the setting on, nothing keeps moving on the main screens. */
  if (want('7d')) {
    const p = await mk({ reducedMotion: process.env.A11Y_MOTION || 'reduce', save: Object.assign({}, SAVE, { breed: 'lab' }) });
    for (const v of ['road', 'trial', 'learn', 'me', 'test']) {
      await go(p, v); await run(p, 3000);
      const moving = await ev(p, () => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect.getComputedTiming().iterations === Infinity || a.effect.getComputedTiming().activeDuration > 1000)).map((a) => (a.effect.target && a.effect.target.getAttribute('class')) + ' ' + (a.animationName || '')));
      if (process.env.A11Y_DEBUG) console.log('DEBUG moving', v, moving.length);
      for (const m of moving) issue('2.3.3', 'keeps moving with reduced motion: ' + m, v);
    }
    await p.click('[data-mode="quick"]').catch(() => go(p, 'trial'));
    await p.context().close();
  }

  /* 7e. Reflow (1.4.10) at 320 px, zoom to 200% (1280 px at 200% is 640 px), and text spacing (1.4.12): no sideways
     scrolling and no text cut off, on every main screen. */
  if (want('7e')) {
    const SPACING = '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';
    const p = await mk({ save: Object.assign({}, SAVE, { breed: 'lab' }) });
    const views = ['road', 'learn', 'trial', 'test', 'me', 'local', 'match'];
    const check = async (label) => {
      for (const v of views) {
        await go(p, v); await run(p, 400);
        const r = await ev(p, () => {
          const wide = document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('#view, #view *')].some((n) => { const cs = getComputedStyle(n); return n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(cs.overflowX) && n.tagName !== 'PRE'; });
          const cut = [...document.querySelectorAll('#view *')].filter((n) => { if (!n.offsetParent || !n.textContent.trim() || n.children.length || n.clientWidth <= 1 || n.clientHeight <= 1) return false; const cs = getComputedStyle(n); return (cs.overflow === 'hidden' || cs.overflowY === 'hidden') && n.scrollHeight > n.clientHeight + 2 && cs.textOverflow !== 'ellipsis'; }).map((n) => n.tagName.toLowerCase() + '.' + n.className + ' "' + n.textContent.trim().slice(0, 30) + '"');
          return { wide, cut };
        });
        if (r.wide) issue(label.startsWith('spacing') ? '1.4.12' : '1.4.10', 'sideways scrolling on ' + v, label);
        for (const c of r.cut) issue(label.startsWith('spacing') ? '1.4.12' : '1.4.4', 'text cut off: ' + c, label + ' ' + v);
      }
    };
    await p.setViewportSize({ width: 320, height: 720 }); await check('320px');
    await p.setViewportSize({ width: 640, height: 360 }); await check('200% zoom');
    await p.setViewportSize({ width: 320, height: 720 }); await p.addStyleTag({ content: SPACING }); await check('spacing 320px');
    await p.context().close();
  }

  /* 7f. Every screen has one h1, a main landmark and the page's language; the language menu names each language in
     itself (1.3.1, 2.4.6, 3.1.1, 3.1.2). The one-time code boxes allow paste and autofill (3.3.8). */
  if (want('7f')) {
    const p = await mk({ flags: { locales: ['en', 'de', 'cy'] }, save: Object.assign({}, SAVE, { breed: 'lab' }) });
    for (const v of ['road', 'learn', 'trial', 'test', 'me', 'local', 'match', 'pass']) {
      await go(p, v);
      /* Each screen has exactly one h1, its main heading, which focus goes to when the screen opens (it comes before
         any h2). Every screen audited in sections 1 to 6 is checked for one h1 too (oneH1). */
      const r = await ev(p, () => { const hs = [...document.querySelectorAll('#view h1, #view h2')].filter((h) => h.getClientRects().length); return { first: hs.length ? hs[0].tagName : '', h1: hs.filter((h) => h.tagName === 'H1').length, main: document.querySelectorAll('main, [role=main]').length, lang: document.documentElement.lang }; });
      if (r.h1 !== 1 || r.first !== 'H1') issue('1.3.1', `the screen does not start with one h1 (${r.h1} h1)`, v);
      if (r.main !== 1) issue('1.3.1', `${r.main} main landmarks`, v);
      if (!/^en/.test(r.lang)) issue('3.1.1', 'html lang is ' + r.lang, v);
    }
    await go(p, 'me');
    const opts = await p.locator('#me-locale option').evaluateAll((os) => os.map((o) => o.lang + ':' + o.value));
    if (!opts.length || opts.some((x) => x.split(':')[0] !== x.split(':')[1])) issue('3.1.2', 'language names in the menu are not marked with their language: ' + opts.join(' '), 'me');
    await p.context().close();
    for (const page of ['join', 'privacy', 'terms', 'verify', 'support', 'delete-account', 'email-preferences', 'back', 'supporters', 'security', 'security-policy', 'admin/', 'partners/']) {
      const q = await mk({ save: null, clock: false, hash: page.endsWith('/') ? page : page + '.html' });
      const r = await q.evaluate(() => ({ h1: document.querySelectorAll('h1').length, main: document.querySelectorAll('main, [role=main]').length, lang: document.documentElement.lang, help: [...document.querySelectorAll('footer a')].map((a) => a.getAttribute('href')) }));
      if (r.h1 !== 1) issue('1.3.1', `${r.h1} h1 headings`, page);
      if (r.main !== 1) issue('1.3.1', `${r.main} main landmarks`, page);
      if (!/^en/.test(r.lang)) issue('3.1.1', 'html lang is ' + r.lang, page);
      if (!page.endsWith('/') && r.help[1] !== 'support.html') issue('3.2.6', 'Support and reporting is not the second footer link', page);
      await q.context().close();
    }
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const codes = [['js/app/features/account.js', 'acct-code'], ['partners/portal.js', 'p-code'], ['js/admin/console.js', 'a-code'], ['delete-account.html', 'code']];
    for (const [f, id] of codes) if (!new RegExp(`id="${id}"[^>]*autocomplete="one-time-code"`).test(read(f))) issue('3.3.8', `the code box #${id} does not offer autofill (autocomplete="one-time-code")`, f);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : /\.(js|html)$/.test(e.name) ? [path.join(d, e.name)] : []));
    for (const f of walk(ROOT)) if (/addEventListener\(\s*["']paste["']|onpaste\s*=/.test(fs.readFileSync(f, 'utf8'))) issue('3.3.8', 'something listens for paste (it must never be blocked)', path.relative(ROOT, f));
  }

  /* 7g. Dragging (2.5.7) and target size (2.5.8) in the simulation: everything done by dragging the puppy or a thing
     has a button, and the buttons that stand in for the room's things are at least 24 by 24 px. */
  if (want('7g')) {
    const p = await mk({ flags: { sim2: true }, save: Object.assign({}, SAVE, { view: 'trial' }) });
    await p.waitForSelector('[data-sim="start"]'); await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="0"]'); await run(p, 2300);
    for (let i = 0; i < 3 && await p.locator('#sim-card').count(); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]').catch(() => {}); await run(p, 50); }
    const small = await ev(p, () => [...document.querySelectorAll('#sim-bar button, #sim-bar [role=button], .sim-more button, [data-sim]')].filter((n) => n.offsetParent).map((n) => { const r = n.getBoundingClientRect(); return [n.getAttribute('aria-label') || n.textContent.trim().slice(0, 30), r.width, r.height]; }).filter(([, w, h]) => w < 24 || h < 24));
    for (const [n, w, h] of small) issue('2.5.8', `simulation control "${n}" is ${Math.round(w)}x${Math.round(h)}`, 'sim');
    const acts = await ev(p, () => [...document.querySelectorAll('#sim-bar [data-sim-act]')].map((n) => n.dataset.simAct));
    for (const need of ['takeOut', 'more']) if (!acts.includes(need)) issue('2.5.7', `no ${need} button on the simulation's action bar`, 'sim');
    /* More opens a menu under the bar (a disclosure button): focus stays on it, and on each control the sim redraws */
    await p.focus('[data-sim-act="more"]'); await p.keyboard.press('Enter'); await run(p, 150);
    if (!(await ev(p, () => document.activeElement && document.activeElement.dataset.simAct === 'more' && document.activeElement.getAttribute('aria-expanded') === 'true'))) issue('2.4.3', 'focus is lost when More opens', 'sim');
    await p.keyboard.press('Escape'); await run(p, 150);
    if (!(await ev(p, () => document.activeElement && document.activeElement.dataset.simAct === 'more'))) issue('2.4.3', 'focus is lost when Escape closes More', 'sim');
    await p.focus('[data-sim-act="stroke"]'); await p.keyboard.press('Enter'); await run(p, 600);
    if (!(await ev(p, () => !!document.activeElement.closest('#sim-bar')))) issue('2.4.3', 'focus is lost after an action on the bar', 'sim');
    await p.context().close();
    /* Every drag in the app has a tap alternative, used by sections 2 to 4 with clicks only: the puppy room's and
       the kitten room's trays (drag to the room, or tap), the first run (drag the puppy to the door, or tap the door),
       sorting in lessons (drag to a group, or tap a group button), Safe to eat (swipe, or tap Safe / Not safe),
       swiping between lesson cards (or Next / Back), the simulation (drag the ball, food, treat or lure, or tap its
       button on the bar). The source keeps those alternatives: */
    const src = (f) => fs.readFileSync(path.join(ROOT, 'js/app/features', f), 'utf8');
    for (const [f, alt] of [['puppy/room.js', 'class="item" data-do'], ['cats/trial.js', 'class="item" data-kdo'], ['learn/try.js', 'data-sort'], ['games/food.js', 'data-snack'], ['onboarding.js', 'obdoor'], ['simui/play.js', 'data-drag="ball"']]) if (!src(f).includes(alt)) issue('2.5.7', `${f}: the tap alternative (${alt}) is gone`, f);
  }

  /* 7h. Contrast of the simulation's labels over the room, in dark and light mode (1.4.3). axe leaves out text that is
     hidden from screen readers (the captions repeat the meters), so each label is given text here and measured: the
     body-language caption, the noise line, "away", what a tap did, the bubble over the puppy, and Phone the vet. */
  if (want('7h')) {
    const p = await mk({ flags: { sim2: true }, save: Object.assign({}, SAVE, { view: 'trial' }) });
    await p.waitForSelector('[data-sim="start"]'); await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="0"]'); await run(p, 2300);
    for (let i = 0; i < 3 && await p.locator('#sim-card').count(); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]').catch(() => {}); await run(p, 50); }
    await freeze(p);
    for (const scheme of ['dark', 'light']) {
      await p.emulateMedia({ colorScheme: scheme });
      const r = await ev(p, () => {
        const fill = (id, text) => { const n = document.getElementById(id); if (n) { n.hidden = false; n.textContent = text; } return n; };
        fill('sim-caption', 'Mouthing, tail low'); fill('sim-noise', 'A loud bang outside'); fill('sim-tapwhat', 'The bin: close it from More');
        const pupEl = document.getElementById('sim-pup'); if (pupEl) pupEl.hidden = false;   /* the puppy may be in another room on a slow run; show it so its bubble can be measured */
        const bub = document.getElementById('sim-bubble'); if (bub) { bub.hidden = false; bub.dataset.say = 'Needs a wee'; }
        const rgba = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number), k = /^color\(srgb/.test(c) ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] == null ? 1 : m[3]]; };
        const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1);
        const bgOf = (n) => { const layers = []; for (let x = n; x; x = x.parentElement) { const c = rgba(getComputedStyle(x).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; } let base = layers.length && layers[layers.length - 1][3] >= 1 ? layers.pop() : rgba(getComputedStyle(document.body).backgroundColor); while (layers.length) base = over(layers.pop(), base); return base; };
        const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const out = [];
        for (const [sel, pseudo] of [['#sim-caption', null], ['#sim-noise', null], ['#sim-tapwhat', null], ['#sim-bubble', '::after'], ['[data-sim-act="phoneVet"]', null]]) {
          const n = document.querySelector(sel); if (!n || !n.getClientRects().length) { out.push([sel, 0, 'not shown']); continue; }
          const bg = bgOf(n), fg = over(rgba(getComputedStyle(n, pseudo).color), bg);
          out.push([sel, Math.round(ratio(fg, bg) * 100) / 100]);
        }
        return out;
      });
      if (process.env.A11Y_DEBUG) console.log('DEBUG', scheme, JSON.stringify(r));
      for (const [sel, k, why] of r) if (why) issue('1.4.3', `${sel} could not be measured (${why})`, 'sim ' + scheme); else if (k < 4.5) issue('1.4.3', `${sel} text contrast ${k}:1`, 'sim ' + scheme);
    }
    await p.context().close();
  }

  /* 7i. Toasts (4.1.3, 2.2.1, 2.4.3): every toast goes through core/ui.js toast() into #toast, a polite status region
     that stays in the accessibility tree between messages (so the next one is read out), never takes focus, stays at
     least 5 seconds (longer when long), waits while the app is in the background, and with No time limit stays until
     the next key press or tap. */
  if (want('7i')) {
    const p = await mk();
    const T = () => p.evaluate(() => { const n = document.getElementById('toast'); return { on: !n.hidden, text: n.textContent, role: n.getAttribute('role'), live: n.getAttribute('aria-live'), shown: n.getBoundingClientRect().width > 1, active: document.activeElement && (document.activeElement.dataset.go || document.activeElement.id || document.activeElement.tagName) }; });
    const cdp = await p.context().newCDPSession(p);
    const inTree = async () => { const { root } = await cdp.send('DOM.getDocument'); const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#toast' }); const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }); return nodes.length > 0 && !nodes[0].ignored && nodes[0].role && nodes[0].role.value === 'status'; };
    let t0 = await T();
    if (t0.role !== 'status' || t0.live !== 'polite') issue('4.1.3', `the toast is not a polite status region (role=${t0.role}, aria-live=${t0.live})`, 'toast');
    if (t0.on || !(await inTree())) issue('4.1.3', 'between messages the toast is not in the accessibility tree, so the next one may not be read out', 'toast');
    await p.focus('#tabs [data-go="learn"]');
    await ev(p, () => TR.toast('New badge: Test badge'));
    t0 = await T();
    if (!t0.on || !t0.shown || t0.text !== 'New badge: Test badge' || !(await inTree())) issue('4.1.3', 'a toast is not shown in the status region', 'toast');
    if (t0.active !== 'learn') issue('2.4.3', 'a toast moves focus (now on ' + t0.active + ')', 'toast');
    await run(p, 4800);
    if (!(await T()).on) issue('2.2.1', 'a toast goes in under 5 seconds', 'toast');
    await run(p, 600);
    if ((await T()).on) issue('2.2.2', 'a short toast is still there after 6 seconds at normal speed', 'toast');
    const long = 'Stop 3 done: Feeding and toilet. The puppy is ten weeks old now, and the next stop is open on the Road.';
    await ev(p, (m) => TR.toast(m), long); await run(p, 6000);
    if (!(await T()).on) issue('2.2.1', 'a long toast goes as fast as a short one', 'toast');
    await run(p, 15000);
    /* In the background, the countdown waits. */
    await ev(p, () => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); TR.toast('While you were away'); });
    await run(p, 30000);
    if (!(await T()).on) issue('2.2.1', 'a toast runs out while the app is in the background', 'toast');
    await ev(p, () => { delete document.hidden; }); await run(p, 6000);
    if ((await T()).on) issue('2.2.2', 'a toast stays after the app comes back', 'toast');
    /* No time limit: it stays until you do something. */
    await ev(p, () => { TR.S.pace = 'untimed'; TR.toast('Skill level: Feeding, silver'); });
    await run(p, 60000);
    if (!(await T()).on) issue('2.2.1', 'with No time limit, a toast goes by itself', 'toast');
    await p.keyboard.press('Shift'); await run(p, 300);
    if ((await T()).on) issue('2.2.1', 'with No time limit, a toast does not go when you press a key', 'toast');
    if ((await T()).active !== 'learn') issue('2.4.3', 'focus moved while toasts came and went', 'toast');
    await p.context().close();
    /* Nothing else writes to #toast, so every message gets the treatment above. */
    const walkJs = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walkJs(path.join(d, e.name))) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
    for (const f of walkJs(path.join(ROOT, 'js'))) {
      const rel = path.relative(ROOT, f), src = fs.readFileSync(f, 'utf8');
      if (rel !== 'js/app/core/ui.js' && /getElementById\(["']toast["']\)[^;]*\.(textContent|innerHTML|hidden)\s*=|["']#toast["']\)?\.(textContent|innerHTML)\s*=/.test(src)) issue('4.1.3', 'writes to #toast itself instead of calling toast()', rel);
    }
  }

  /* 7j. Video captions and transcripts (1.2.1, 1.2.2, 1.2.3): a video is shown only with a WebVTT captions track and a
     transcript link, an audio episode only with a transcript (features/learn/media.js); the player passes axe. */
  if (want('7j')) {
    const p = await mk();
    const r = await ev(p, () => {
      const base = { id: 'v', title: 'The first night', card: 'l1-c1', lesson: 1, src: 'media/v.mp4' };
      const kept = (x) => TR.mediaClean({ videos: [Object.assign({}, base, x)] }).videos.length === 1;
      const ep = (x) => TR.mediaClean({ episodes: [Object.assign({ id: 'e', title: 'Panel', src: 'media/e.mp3' }, x)] }).episodes.length === 1;
      const html = TR.videoHtml(Object.assign({}, base, { captions: 'media/v.vtt', transcript: 'media/v.txt' }));
      return {
        none: kept({}), noCaptions: kept({ transcript: 'media/v.txt' }), srt: kept({ captions: 'media/v.srt', transcript: 'media/v.txt' }), noTranscript: kept({ captions: 'media/v.vtt' }), both: kept({ captions: 'media/v.vtt', transcript: 'media/v.txt' }),
        drawnWithout: TR.videoHtml(Object.assign({}, base, { captions: 'media/v.vtt' })) + TR.videoHtml(Object.assign({}, base, { transcript: 'media/v.txt' })),
        track: /<track kind="captions"[^>]* src="media\/v\.vtt" default>/.test(html), link: /<a href="media\/v\.txt"[^>]*>[^<]+<\/a>/.test(html),
        epNone: ep({}), epFile: ep({ transcript: 'media/e.txt' }), epText: ep({ transcriptText: 'Welcome to the panel.' })
      };
    });
    if (r.none || r.noCaptions || r.srt || r.noTranscript || r.drawnWithout) issue('1.2.2', 'a video without a WebVTT captions track and a transcript can be shown: ' + JSON.stringify(r), 'media');
    if (!r.both || !r.track || !r.link) issue('1.2.2', 'a video with captions and a transcript is not shown with its track and transcript link: ' + JSON.stringify(r), 'media');
    if (r.epNone || !r.epFile || !r.epText) issue('1.2.1', 'an audio episode without a transcript can be shown, or one with a transcript is not: ' + JSON.stringify(r), 'media');
    await step(p, 'lesson-card-video', async () => {
      await p.waitForLoadState('networkidle');   /* media/manifest.json (empty) has loaded, so it does not clear the card's video */
      await ev(p, () => { TR.CARD_MEDIA[TR.deck(1)[0].id] = { id: 'v', title: 'The first night', duration: 40, src: 'media/v.mp4', poster: '', captions: 'media/v.vtt', transcript: 'media/v.txt' }; });
      await go(p, 'learn'); await p.click('button[data-lesson="1"]'); if (!(await p.locator('#dcard video track[kind="captions"][default]').count()) || !(await p.locator('#dcard figcaption a[data-transcript]').count())) throw new Error('no player with captions and a transcript link on the card');
    });
    await p.context().close();
  }

  await b.close(); server.close();

  /* ---------- 8. The other suites' screens, through tests/lib/a11y-hook.js ---------- */
  const SUITES = ['account', 'admin', 'analytics', 'partners', 'live-households', 'local', 'payments', 'store', 'engage', 'pages', 'review', 'live', 'de', 'cy', 'backers', 'adaptive', 'checkins', 'seasons', 'replay', 'games2', 'ops', 'directory', 'rescue', 'kitsim', 'experiments', 'kickops', 'notifications', 'meetups', 'offline-households', 'referrals', 'lifecycle', 'sound', 'seo', 'partners2', 'podcasts', 'expert-qa', 'store-polish', 'video-hub', 'research', 'langs', 'widgets', 'council', 'all-flags', 'me-groups', 'demo', 'targets', 'art2', 'firstrun', 'lesson-clips', 'status', 'launch-kit', 'ux2', 'artpolish', 'pilot-surveys', 'pilot-dryrun', 'retention', 'pilot-trends', 'robust', 'adultdog', 'site', 'onboarding2', 'life-events', 'devices', 'signup', 'withdrawal', 'life-events2', 'weekend-challenge', 'paylinks', 'bigroom', 'sitelangs', 'life-events3', 'device-sync', 'screenfirst'];   /* not marking or pilot: their timed and request-counting steps cannot wait for the scans; the pilot dialog is section 5b */
  const fromSuites = [];
  if (!process.env.A11Y_QUICK && want('8')) {
    const out = path.join(require('os').tmpdir(), `a11y-${process.pid}.jsonl`);
    const mine = mySuites(SUITES);
    if (SHARDS > 1) console.log(`part ${SHARD} of ${SHARDS}: section 8 suites ${mine.join(', ') || '(none)'}`);
    for (const suite of mine) {
      for (let attempt = 0; attempt < 3; attempt++) {
        fs.writeFileSync(out, '');
        const r = spawnSync(process.execPath, ['-r', path.join(__dirname, 'lib', 'a11y-hook.js'), path.join(__dirname, suite + '.js')], { env: Object.assign({}, process.env, { A11Y_OUT: out, A11Y_SUITE: suite }), encoding: 'utf8', timeout: 20 * 60e3, maxBuffer: 64e6 });
        const log = (r.stdout || '') + (r.stderr || '');
        if (/EADDRINUSE/.test(log) && attempt < 2) { console.log(`${suite}: port in use, waiting`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000); continue; }
        /* The scans slow the suite down; a timed step (the walk game's decision window) can then run out. Try again. */
        if (r.status !== 0 && attempt < 2) { console.log(`${suite}: failed while being checked, trying again`); continue; }
        if (r.status !== 0) errs.push(`SUITE ${suite} failed while being checked (exit ${r.status}):\n` + log.split('\n').filter((l) => !/^ok /.test(l)).slice(-12).join('\n'));
        const rows = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        fromSuites.push(...rows);
        console.log(`${suite}: checked, ${rows.length} violation results`);
        break;
      }
    }
    fs.rmSync(out, { force: true });
  }
  for (const r of fromSuites) {
    const k = r.rule + ' ' + r.target;
    if (!found.has(k)) found.set(k, { id: r.rule, impact: r.impact, target: r.target, html: r.html, msg: r.msg, where: new Set() });
    found.get(k).where.add(r.where);
  }

  const list = [...found.values()].sort((a, c) => a.id.localeCompare(c.id));
  /* "FAIL axe" so scripts/ci-test.sh posts each one as an annotation (a CI part once failed with only "0 other problems" to read). */
  for (const f of list) console.log(`FAIL axe ${f.id} [${f.impact}] ${f.target} in ${[...f.where].slice(0, 6).join(', ')}${f.where.size > 6 ? ' +' + (f.where.size - 6) : ''}\n   ${f.html}\n   ${f.msg}`);
  console.log(list.length + ' distinct axe violations');
  for (const [k, where] of issues) console.log(`WCAG ${k}\n   in ${[...where].slice(0, 6).join(', ')}`);
  console.log(issues.size + ' other problems (keyboard, focus, timing, motion, reflow, spacing, structure)');
  if (errs.length) console.log(errs.join('\n'));
  process.exit(list.length || issues.size || errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
