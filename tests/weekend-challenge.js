/* The weekend challenge (weekendChallenge flag, features/challenge, docs/weekend-challenge.md).
   Checks:
   1. Flag off (as shipped): nothing in features/challenge and no strings-challenge.json is fetched, a #challenge= link
      opens the app as a plain visit (no challenge screen), the Puppy tab has no challenge card; remote switches may only
      turn it off.
   2. Flag on: an ordinary visit fetches nothing of it before the Road, and never the engine part (weekend.js) until the
      screen opens. A new visitor opening #challenge=k7p-m3q lands on the challenge (not the first run), with the code
      shown as K7P-M3Q; a code that is not one says so (role=alert) and the box opens a good one with Enter.
   3. Keyboard only: Start the weekend, answer every card (Saturday, then Sunday) with the careful choice, Phone the vet
      on one; focus on each card's heading and on the result; the result says "as good as a careful carer" in the game's
      own words, with the trial's lines and the four situations. The same code in a second tab plays the same weekend
      (same cards in the same order, same verdict); poor choices are not "as good" and say why.
   4. Share: the Web Share API gets only the code, the verdict and the link to #challenge=CODE (no name, no free text);
      without it the link is copied (clipboard stand-in); if copying fails the link is shown to copy by hand.
   5. The Puppy tab's set-up screen has a card that opens the challenge.
   6. 320 px, dark, reduced motion: no sideways scrolling; axe (WCAG 2.2 AA) light and dark on the intro, a card and the
      result; German and Welsh drafts; offline (service worker): the link works with the network off; no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/weekend-challenge.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
/* config.js is served with the flags the test sets (?f=<json> on the page's first request is not possible for a service
   worker's own fetches, so the server keeps the flags for the next requests: SERVE_FLAGS). */
let SERVE_FLAGS = {};
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(CONFIG + `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, ${JSON.stringify(SERVE_FLAGS)});`); }
  const f = path.join(ROOT, u.replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const LOC = (l, f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, f), 'utf8'));
const STR = LOC('en', 'strings-challenge.json');
const BANDS = LOC('en', 'sim/scoring.json').items.find((x) => x.id === 'gradeBands').value.map((b) => b.text);
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const ON = { sim2: true, weekendChallenge: true };
const CODE = 'K7PM3Q', SHOWN = 'K7P-M3Q';

(async () => {
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  const mk = async ({ flags = ON, save = SAVE, viewport = { width: 390, height: 844 }, locale = 'en-GB', reducedMotion = 'no-preference', colorScheme = 'light', sw = 'block', share = 'stub', clipboard = 'ok' } = {}) => {
    SERVE_FLAGS = flags;
    const ctx = await b.newContext({ viewport, locale, timezoneId: 'Europe/London', serviceWorkers: sw, reducedMotion, colorScheme });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* Web Share and the clipboard: stand-ins that record what they are given */
    await ctx.addInitScript(({ share, clipboard }) => {
      window.__shared = []; window.__copied = [];
      if (share === 'stub') Object.defineProperty(navigator, 'share', { configurable: true, value: (d) => { window.__shared.push(d); return Promise.resolve(); } });
      else Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => (clipboard === 'ok' ? (window.__copied.push(t), Promise.resolve()) : Promise.reject(new Error('denied'))) } });
    }, { share, clipboard });
    await ctx.addInitScript(() => { let real; window.__ev = []; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, pr) => { window.__ev.push([n, pr || {}]); }; } }); });
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.asked = asked;
    return p;
  };
  const settle = (p, ms = 80) => p.waitForTimeout(ms);
  const focused = (p, sel) => p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel);
  const overflow = (p) => p.evaluate(() => { const e = [...document.querySelectorAll('#view *')].find((x) => { const r = x.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1 && !x.closest('details:not([open])'); }); return e ? e.tagName + '.' + e.className + ' ' + (e.textContent || '').slice(0, 40) : document.documentElement.scrollWidth > window.innerWidth + 1 ? 'page' : ''; });
  const axe = async (p, label) => {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
      const bad = [];
      for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' ') + ' ' + n.html.slice(0, 120));
      check(!bad.length, `axe: no WCAG 2.2 AA violations on ${label} (${scheme})`, bad.slice(0, 6));
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const tabTo = async (p, sel, key = 'Enter') => {
    for (let i = 0; i < 200; i++) {
      if (await focused(p, sel)) { if (key) await p.keyboard.press(key); await settle(p, 60); return true; }
      await p.keyboard.press('Tab');
    }
    throw new Error('could not reach ' + sel + ' with Tab');
  };
  const screenReady = (p) => p.waitForFunction(() => !!document.querySelector('#ch-h') && !document.querySelector('#view [aria-busy="true"]'), null, { timeout: 20000 });
  /* The option to pick on the open card: the careful one (best, from the page's own data) or the worst. */
  const pickFor = (p, how) => p.evaluate((how) => {
    const R = TR.challengeState.run, card = R.sim.s.events.pending.card, os = R.sim.D.cards[card].card.options.filter((o) => !(o.isPhoneVet && how === 'worst'));
    const rank = { best: 0, good: 1, poor: 2, harmful: 3 };
    return os.slice().sort((a, c) => (how === 'best' ? rank[a.grade] - rank[c.grade] : rank[c.grade] - rank[a.grade]))[0].id;
  }, how);
  /* Plays the weekend through the screen; keyboard: Tab and Enter only. Returns the cards seen, in order. */
  const playWeekend = async (p, how, { keyboard = false, onCard = async () => {} } = {}) => {
    const seen = [];
    for (let i = 0; i < 60 && !(await p.locator('#ch-result').count()); i++) {
      if (await p.locator('#ch-card').count()) {
        const title = await p.locator('#ch-card-h').innerText();
        if (await onCard(title, seen)) continue;
        const id = await pickFor(p, how);
        if (keyboard) { await tabTo(p, `[data-ch-opt="${id}"]`); await tabTo(p, '[data-ch="choose"]'); }
        else { await p.click(`[data-ch-opt="${id}"]`); await p.click('[data-ch="choose"]'); }
        seen.push(title + ':' + id);
        if (!(await p.locator('#ch-result').count())) {
          const line = await p.locator('#ch-line').innerText().catch(() => '');
          check(line.length > 20, 'a choice explains why: ' + title, line.slice(0, 60));
          if (keyboard) check(await focused(p, '#ch-line'), 'keyboard: focus moves to what happened after a choice');
        }
      } else if (keyboard) await tabTo(p, '#ch-go'); else await p.click('#ch-go');
    }
    return seen;
  };

  /* ---------- 1. Flag off (as shipped) ---------- */
  {
    const p = await mk({ flags: { sim2: true } });
    await p.goto(URL + '#challenge=' + CODE);
    await p.waitForFunction(() => window.TR && TR.ready === true, null, { timeout: 20000 });
    check(await p.evaluate(() => TR.FLAGS.weekendChallenge) === false, 'as shipped: weekendChallenge is off');
    check(!p.asked.some((u) => /features\/challenge\/|strings-challenge/.test(u)), 'flag off: nothing of the challenge is fetched', p.asked.filter((u) => /challenge/.test(u)));
    check(await p.evaluate(() => !TR.VIEWS.challenge && TR.S.view !== 'challenge' && !document.querySelector('#ch-h')), 'flag off: a #challenge= link opens the app as a plain visit');
    await p.evaluate(() => { location.hash = 'trial'; }); await p.waitForSelector('[data-sim="practice"]');
    check(await p.locator('#ch-entry').count() === 0, 'flag off: the Puppy tab has no challenge card, as before');
    await p.context().close();
  }
  {
    /* switched off after a visit: the saved screen was the challenge; the app opens on the Road */
    const p = await mk({ flags: { sim2: true }, save: Object.assign({}, SAVE, { view: 'challenge' }) });
    await p.goto(URL);
    check(await p.evaluate(() => TR.S.view) === 'road' && await p.locator('#ch-h').count() === 0, 'switched off after a visit: the app opens on the Road');
    const pol = await p.evaluate(async () => (await import('/js/app/core/remote-flags.js')).REMOTE_POLICY.weekendChallenge);
    check(pol && pol.off === true && pol.on === false, 'remote switches may turn weekendChallenge off, never on', pol);
    await p.context().close();
  }

  /* ---------- 2. Flag on: nothing before the Road; a new visitor from a link ---------- */
  {
    const p = await mk({ save: { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } } });
    /* as tests/lib/perf-load.js measures it: what was asked for before the app said the Road was on screen */
    await p.addInitScript(() => { const TR = {}; let v; Object.defineProperty(TR, 'interactive', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x; if (x === true && !window.__readyAt) window.__readyAt = performance.now(); } }); window.TR = TR; });
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && TR.ready === true, null, { timeout: 20000 });
    const firstScreen = await p.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.startTime < window.__readyAt).map((e) => e.name));
    check(firstScreen.length > 5 && !firstScreen.some((u) => /features\/challenge\/|strings-challenge/.test(u)), 'flag on: nothing of the challenge is fetched before the Road', firstScreen.filter((u) => /challenge/.test(u)));
    check(p.asked.some((u) => /features\/challenge\/index\.js/.test(u)) && !p.asked.some((u) => /features\/challenge\/weekend\.js/.test(u)), 'flag on: the screen part loads after the Road; the engine part only when the screen opens');
    await p.context().close();
  }
  {
    const p = await mk({ save: null });
    await p.goto(URL + '#challenge=k7p-m3q');
    await screenReady(p);
    check(await p.evaluate(() => TR.S.view) === 'challenge' && !(await p.locator('#ob, [data-ob]').count()), 'a new visitor from a link lands on the challenge, not the first run');
    check((await p.locator('#ch-code').innerText()).includes(SHOWN), 'the code is tidied and shown in two groups', await p.locator('#ch-code').innerText());
    check(await p.locator('#view h1').count() === 1 && (await p.locator('#ch-h').innerText()) === STR['challenge.title'], 'one h1: the challenge title');
    check((await p.locator('#view').innerText()).includes(STR['challenge.draft_note']), 'it says the situations are drafts waiting for review');
    check(p.url().endsWith('#challenge=' + CODE), 'the address keeps the code, so a reload starts that weekend again', p.url());
    await axe(p, 'the challenge intro');
    await p.goto(URL + '#challenge=NOPE');
    await screenReady(p);
    check(await p.locator('#ch-code-bad[role="alert"]').count() === 1 && await p.getAttribute('#ch-code-in', 'aria-invalid') === 'true', 'a code that is not one says so');
    await p.fill('#ch-code-in', 'k7p m3q'); await p.press('#ch-code-in', 'Enter'); await settle(p, 100);
    check((await p.locator('#ch-code').innerText()).includes(SHOWN) && await p.locator('#ch-code-bad').count() === 0, 'Enter in the box opens a good code');
    await p.context().close();
  }

  /* ---------- 3. Keyboard: the whole weekend, carefully ---------- */
  let cardsA = null, verdictA = '';
  {
    const p = await mk();
    await p.goto(URL + '#challenge=' + CODE);
    await screenReady(p);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await tabTo(p, '#ch-start');
    await p.waitForSelector('#ch-card');
    check(await focused(p, '#ch-card-h'), 'keyboard: Start the weekend, focus on the first card\'s heading');
    const status = await p.locator('#ch-status').innerText();
    check(status.startsWith(STR['challenge.day_sat']) && /Situation 1 of 4/.test(status), 'the first situation is on Saturday, one of four', status);
    await axe(p, 'a challenge card');
    let phoned = false;
    cardsA = await playWeekend(p, 'best', { keyboard: true, onCard: async (title, seen) => {
      if (phoned) return false;
      phoned = true;
      await tabTo(p, '[data-ch="vet"]');
      check(await focused(p, '#ch-line') && (await p.locator('#ch-line').innerText()).length > 20, 'Phone the vet answers, focus on the answer');
      seen.push('phoned');
      return false;
    } });
    check(cardsA.some((x) => /^.*:/.test(x)) && cardsA.length >= 8, 'every situation\'s cards come up (at least two each)', cardsA);
    const days = await p.evaluate(() => TR.challengeState.result.situations.map((s) => s.day));
    check(JSON.stringify(days) === '[0,0,1,1]', 'two situations on Saturday, two on Sunday', days);
    await p.waitForSelector('#ch-result');
    check(await focused(p, '#ch-result-h'), 'keyboard: focus on the result\'s heading');
    verdictA = await p.locator('#ch-verdict').innerText();
    check(verdictA.includes(BANDS[0]), 'handled carefully: "as good as a careful carer", in the game\'s own words', verdictA);
    check(!/\d/.test(verdictA), 'the verdict holds no number');
    const res = await p.locator('#view').innerText();
    check(/Decisions: \d+ of \d+ good or best\./.test(res) && /Welfare: as good as a careful carer\./.test(res), 'with the trial\'s own lines');
    check(await p.locator('.ch-sits > li').count() === 4 && res.includes(STR['challenge.none_later']), 'the four situations listed; nothing left for later');
    check(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1') || '{}'); delete s.view; return !/challenge|K7PM3Q|weekend/i.test(JSON.stringify(s)); }), 'nothing about the challenge is saved (only which screen was open, as for every screen)', await p.evaluate(() => localStorage.getItem('trialrun.v1')));
    check(!(await p.evaluate(() => window.__ev.map(([n]) => n))).some((n) => /challenge|weekend/i.test(n)), 'no usage event of its own');
    await axe(p, 'the challenge result');

    /* 4. Share: the code, the verdict and the link; nothing else */
    await tabTo(p, '#ch-share');
    await p.waitForFunction(() => window.__shared.length === 1);
    const shared = await p.evaluate(() => window.__shared[0]);
    check(Object.keys(shared).sort().join() === 'text,title,url' && shared.url.endsWith('#challenge=' + CODE) && shared.text.includes(SHOWN) && shared.text.includes(BANDS[0]), 'Share: the Web Share API gets the code, the verdict and the link', shared);
    check(!/Biscuit/.test(JSON.stringify(shared)) && shared.text === STR['challenge.share_text'].replace('{brand}', 'Pawprentice').replace('{code}', SHOWN).replace('{verdict}', BANDS[0]), 'and nothing else: no name, no free text', shared.text);
    check((await p.locator('#ch-share-out').innerText()).includes(STR['challenge.shared']), 'it says it was shared');
    await p.context().close();
  }
  /* The same code in another tab: the same weekend; worst choices are not as good. */
  {
    const p = await mk();
    await p.goto(URL + '#challenge=' + CODE.toLowerCase());
    await screenReady(p);
    await p.click('#ch-start'); await p.waitForSelector('#ch-card');
    const cardsB = await playWeekend(p, 'best');
    check(JSON.stringify(cardsB) === JSON.stringify(cardsA.filter((x) => x !== 'phoned')), 'the same code in another tab: the same cards in the same order', { a: cardsA, b: cardsB });
    check(await p.locator('#ch-verdict').innerText() === verdictA, 'and the same verdict');
    await p.click('[data-ch="again"]'); await p.waitForSelector('#ch-card');
    await playWeekend(p, 'worst');
    const v = await p.locator('#ch-verdict').innerText();
    check(!v.includes(BANDS[0]) && BANDS.some((x) => v.includes(x)), 'poor choices: not as good, in the game\'s own words', v);
    check(await p.locator('.ch-sits em').evaluateAll((ns) => ns.some((n) => /worth rethinking/.test(n.textContent))) && !(await p.locator('#view').innerText()).includes(STR['challenge.none_later']), 'choices worth rethinking, and something left for later');
    /* Share without the Web Share API: copied; copying refused: the link to copy by hand */
    await p.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
    await p.click('#ch-share'); await p.waitForFunction(() => window.__copied.length === 1);
    const copied = await p.evaluate(() => window.__copied[0]);
    check(copied.endsWith(' ' + URL + '#challenge=' + CODE) && copied.includes(SHOWN) && !/Biscuit/.test(copied), 'no Web Share: the text and link are copied', copied);
    check((await p.locator('#ch-share-out').innerText()).includes(STR['challenge.copied']), 'it says the link was copied');
    await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('no')) } }));
    await p.click('#ch-share'); await p.waitForSelector('#ch-link');
    check(await p.inputValue('#ch-link') === URL + '#challenge=' + CODE && await focused(p, '#ch-link'), 'copying refused: the link is shown to copy by hand, with focus on it');
    await axe(p, 'the result with the link to copy');
    /* A new weekend: a new code */
    await p.click('[data-ch="new"]'); await settle(p, 100);
    const c2 = await p.evaluate(() => TR.challengeState.code);
    check(/^[A-HJ-NP-Z2-9]{6}$/.test(c2) && p.url().endsWith('#challenge=' + c2), 'Start a new weekend: a new code, in the address', c2);
    await p.context().close();
  }

  /* ---------- 5. The Puppy tab's card ---------- */
  {
    const p = await mk();
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && TR.simLoadedOk === true, null, { timeout: 20000 });
    await p.waitForSelector('#ch-entry');
    check(await p.evaluate(() => { const a = document.getElementById('ch-entry'), b = document.querySelector('[data-sim="practice"]'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'the Puppy tab\'s set-up screen has a challenge card');
    await axe(p, 'the set-up screen with the challenge card');
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await tabTo(p, '[data-ch-entry]');
    await screenReady(p);
    check(await p.evaluate(() => TR.S.view) === 'challenge', 'keyboard: the card opens the challenge');
    await p.context().close();
  }

  /* ---------- 6. 320 px, dark, reduced motion; German and Welsh; offline ---------- */
  {
    const q = await mk({ viewport: { width: 320, height: 640 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await q.goto(URL + '#challenge=' + CODE); await screenReady(q);
    check(await overflow(q) === '', '320 px, dark: the intro does not scroll sideways', await overflow(q));
    await q.click('#ch-start'); await q.waitForSelector('#ch-card');
    check(await overflow(q) === '', '320 px, dark: a card does not scroll sideways', await overflow(q));
    check(await q.evaluate(() => [...document.querySelectorAll('#view *')].every((n) => { const s = getComputedStyle(n); return s.animationName === 'none' || parseFloat(s.animationDuration) === 0; })), 'reduced motion: nothing on the screen moves');
    const small = await q.evaluate(() => [...document.querySelectorAll('#view button, #view input')].filter((n) => { const r = n.getBoundingClientRect(); return r.width && (r.width < 24 || r.height < 24); }).map((n) => n.outerHTML.slice(0, 60)));
    check(!small.length, 'controls at least 24 px', small);
    await playWeekend(q, 'best');
    check(await overflow(q) === '', '320 px, dark: the result does not scroll sideways', await overflow(q));
    await q.context().close();
  }
  for (const lang of ['de', 'cy']) {
    const q = await mk({ flags: Object.assign({ locales: ['en', lang] }, ON), locale: lang === 'de' ? 'de-DE' : 'cy-GB', viewport: { width: 320, height: 720 } });
    await q.goto(URL + '#challenge=' + CODE); await screenReady(q);
    const s = LOC(lang, 'strings-challenge.json');
    check((await q.locator('#ch-h').innerText()) === s['challenge.title'] && (await q.locator('#view').innerText()).includes(s['challenge.start']), `${lang}: the challenge in the draft translation`);
    await q.click('#ch-start'); await q.waitForSelector('#ch-card');
    check((await q.locator('#ch-status').innerText()).startsWith(s['challenge.day_sat']), `${lang}: the day in the draft translation`);
    check(await overflow(q) === '', `${lang}, 320 px: no sideways scrolling`, await overflow(q));
    await q.context().close();
  }
  {
    /* Offline: the service worker has the app; the link works with the network off. */
    const q = await mk({ sw: 'allow' });
    await q.goto(URL);
    const sw = await q.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30000 }).then(() => true, () => false);
    check(sw, 'the offline cache takes control');
    await q.waitForTimeout(500);
    await q.context().setOffline(true);
    await q.goto(URL + '#challenge=' + CODE).catch(() => {});
    await q.reload().catch(() => {});
    const ok = await screenReady(q).then(() => true, () => false);
    check(ok && await q.locator('#ch-start').count() === 1, 'offline: the challenge link opens with the network off');
    if (ok) { await q.click('#ch-start'); await q.waitForSelector('#ch-card', { timeout: 20000 }).catch(() => {}); check(await q.locator('#ch-card').count() === 1, 'offline: the weekend plays (no server is asked anything)'); }
    await q.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('weekend-challenge: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
