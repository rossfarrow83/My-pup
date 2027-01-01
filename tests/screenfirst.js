/* A page opened at one of the course's screens loads that screen first (screenFirst flag, off as shipped;
   docs/screenfirst.md). Checks:
   1. Flag off (as shipped): off in core/flags.js DEFAULTS and www/config.js, and the remote switches may only turn it
      off. A page opened at #me or #learn loads every module before its first screen, exactly as before: when the app
      is interactive the modules marked after (main.js { after: true }) are already in, nothing is pending, and the
      screen is drawn; a page that reopens on Me (the screen it last showed, no address) shows the loading state first,
      then Me, as before. The config.js line set to false draws the same screens as the flag left out.
   2. Flag on, for the puppy, kitten and rescue courses, with the shipped flags (and the course's own) and with every
      flag on (tests/lib/standins.js): a page opened at each supported address (#me, #learn, #test, #trial, #pass,
      #local; #rweek on the rescue course) draws that screen first (not a loading state), while the modules
      marked after are still to come (with Me, its sections, meGroups, are already in: it lays Me out); once they are
      in, the screen is drawn again, and it is the same as with the flag off (the #view, the top bar and the tabs, the
      same HTML). No console errors, no page errors.
   3. Addresses the first screen does not know still work with the flag on: #challenge=CODE (the weekend challenge),
      #lesson=2 (the guides' lesson link), #listen (podcasts) and #qa (the expert board), all registered by modules
      that load after the first screen, open their screen with no blank or wrong screen in between; an address no
      module knows opens the Road; a reminder tapped in the app (a cold start on a page opened at #me) opens its
      screen (the Puppy tab, Learn).
   4. A tab tapped while the rest loads: Learn from Me is drawn at once (what it needs is in), and once they are in it
      is drawn again with the same screen as with the flag off.
   Run with: NODE_PATH=$(npm root -g) node tests/screenfirst.js
   Under tests/a11y.js (tests/lib/a11y-hook.js) each screen it opens is checked with axe. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const SI = require('./lib/standins');
const ROOT = SI.WWW, APP = path.join(ROOT, 'js', 'app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.vtt': 'text/vtt' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const SEEN = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, xp: 40 };
const COURSES = [
  { name: 'puppy', flag: null, save: Object.assign({}, SEEN, { pup: { name: 'Biscuit', look: 1 } }), extra: [] },
  { name: 'kitten', flag: 'cats', save: Object.assign({}, SEEN, { species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 } }), extra: [] },
  { name: 'rescue', flag: 'rescue', save: Object.assign({}, SEEN, { track: 'rescue', trackSet: true, pup: { name: 'Rex', look: 1 } }), extra: ['rweek'] }
];
const ADDRESSES = ['me', 'learn', 'test', 'trial', 'pass', 'local'];
const ALL = SI.everyFlagOn();
const HOST = (u) => new (require('url').URL)(u).hostname;
const MAIN = fs.readFileSync(path.join(APP, 'main.js'), 'utf8');
/* The modules main.js loads after the first screen (main.js { after: true }), as the files the page fetches. */
const AFTER = [...MAIN.matchAll(/^later\(.*?import\("\.\/([^"]+)"\), \{[^}]*\bafter: true\b[^}]*\}\);$/gm)].map((m) => 'js/app/' + m[1]);
const short = (list) => list.map((f) => f.replace(/^js\/app\/features\//, '').replace(/\.js$/, ''));
/* What is drawn, as compared: ids numbered by how many drawings the page has made so far (the puppy's coat patterns,
   the kitten's drawings) and the tabindex focusView() gives a heading it moves focus to (after a loading state) left out. */
const norm = (h) => h.replace(/\bpr\d+([a-z])/g, 'pr#$1').replace(/data-k2="\d+"/g, 'data-k2="#"').replace(/(<h1\b[^>]*?) tabindex="-1"/g, '$1');

const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  /* A page with the given flags over www/config.js (every flag on: the stand-ins for every outside service), the saved
     progress, and a record of what the first screen was: at the moment the app says it is interactive, the screen's
     name, whether it is a loading state, its HTML, and which modules marked after were in. */
  const open = async ({ flags = {}, every = false, save, hash = '', native = null }) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (every) await SI.installStandIns(ctx, { flags: Object.assign({}, ALL, flags) });
    else await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SI.configJs({}, flags) }));
    await ctx.addInitScript((s) => {
      localStorage.setItem('trialrun.v1', JSON.stringify(s));
      performance.setResourceTimingBufferSize(1000);   /* every file, even with every flag on (the browser keeps 250) */
      const TR = {}; let interactive;
      Object.defineProperty(TR, 'interactive', { configurable: true, enumerable: true, get: () => interactive, set: (v) => {
        interactive = v; if (v !== true) return;
        const view = document.getElementById('view');
        window.__first = { view: TR.S && TR.S.view, html: view ? view.innerHTML : '', waiting: !!document.querySelector('#later-loading, #sim-loading'), files: performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.slice(1)) };
      } });
      window.TR = TR;
    }, save);
    if (native) await ctx.addInitScript((route) => {
      /* @capacitor/local-notifications, with the tap that launched the app waiting for a listener (tests/notifications.js) */
      const listen = (name, fn) => { if (name === 'localNotificationActionPerformed') fn({ actionId: 'tap', notification: { id: 41003, extra: { route, moment: 'x' } } }); return Promise.resolve({ remove: async () => {} }); };
      const LocalNotifications = { checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }), schedule: async () => {}, getPending: async () => ({ notifications: [] }), cancel: async () => {}, addListener: listen };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { LocalNotifications } };
    }, native);
    const p = await ctx.newPage(), log = [];
    p.on('pageerror', (e) => log.push('page error: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) log.push('console: ' + m.text()); });
    p.on('requestfailed', (r) => { if (/localhost/.test(r.url()) && !/\/(video|media|sounds)\//.test(r.url())) log.push('request failed: ' + r.url()); });
    /* nothing reaches a real outside service (every flag on: the stand-ins answer them, on example.test) */
    ctx.on('request', (r) => { const h = HOST(r.url()); if (/^(https?|wss?):/.test(r.url()) && !/^(localhost|127\.0\.0\.1)$|\.test$/.test(h) && h !== HOST(SI.SUPA)) log.push('outside request: ' + r.url()); });
    await p.goto(URL + (hash ? '#' + hash : ''));
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 60000 });
    await p.waitForLoadState('networkidle').catch(() => {});
    await p.waitForTimeout(300);
    /* under tests/a11y.js: a page action once the screen is drawn, so the axe hook checks it (the top bar's name does nothing) */
    if (process.env.A11Y_OUT) await p.click('#top .brand');
    return { p, ctx, log };
  };
  /* What is drawn: the screen, the top bar and the tabs (numbers that follow the clock left as they are: the loads
     are a few seconds apart, within the same minute of the same day). Choices a screen shows in a random order (the
     rescue week's answers) are put in one order. */
  const drawn = (p) => p.evaluate(() => ({ view: window.TR.S.view, hash: location.hash, waiting: !!document.querySelector('#later-loading, #sim-loading'), html: ['top', 'tabs', 'view'].map((id) => {
    const e = document.getElementById(id); if (!e) return '';
    const c = e.cloneNode(true);
    for (const box of [...c.querySelectorAll('*')].filter((x) => x.children.length > 1 && [...x.children].every((k) => k.matches('button.opt')))) [...box.children].sort((a, z) => a.outerHTML.localeCompare(z.outerHTML)).forEach((k) => box.appendChild(k));
    return c.innerHTML;
  }).join('\n---\n') }));
  /* the first screen, and which of the modules marked after had been fetched by then (after) and by the end (wanted) */
  const first = async (p) => { const f = await p.evaluate(() => window.__first); const all = await p.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.slice(1))); return Object.assign(f, { after: AFTER.filter((x) => f.files.includes(x)), wanted: AFTER.filter((x) => all.includes(x)) }); };
  /* The first line that differs, for the report. */
  const diff = (a, c) => { let i = 0; while (i < a.length && a[i] === c[i]) i++; return { at: i, off: a.slice(Math.max(0, i - 80), i + 160), on: c.slice(Math.max(0, i - 80), i + 160) }; };

  /* ---------- 1. Flag off ---------- */
  {
    const flagsSrc = fs.readFileSync(path.join(APP, 'core', 'flags.js'), 'utf8'), cfg = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
    check(/^\s+screenFirst: false,/m.test(flagsSrc) && /^\s+screenFirst: false\b/m.test(cfg), 'flag off: false in core/flags.js DEFAULTS and www/config.js');
    const RF = await import(path.join(APP, 'core', 'remote-flags.js'));
    check(RF.REMOTE_POLICY.screenFirst && RF.REMOTE_POLICY.screenFirst.off === true && RF.REMOTE_POLICY.screenFirst.on === false, 'flag off: the remote switches may turn it off, never on');
    const on = RF.applyRemote({ screenFirst: false, locales: ['en'] }, { screenFirst: true }, {});
    check(on.flags.screenFirst === false && on.refused.some((r) => r.flag === 'screenFirst'), 'flag off: a remote switch to turn it on is refused', on);
    const off = RF.applyRemote({ screenFirst: true, locales: ['en'] }, { screenFirst: false }, {});
    check(off.flags.screenFirst === false, 'flag off: a remote switch turns it off');
    check(/^later\(on\("meGroups"\), "meGroups", .*\{ after: true, views: \["me"\] \}\);$/m.test(MAIN), 'main.js: Me\'s sections (meGroups) are the one module marked after that a screen opened first waits for (views)');

    const pup = COURSES[0];
    for (const hash of ['me', 'learn']) {
      const { p, ctx, log } = await open({ save: pup.save, hash });
      const f = await first(p), d = await drawn(p);
      check(f.view === hash && !f.waiting && f.after.length === f.wanted.length && f.wanted.length >= 5, `flag off, #${hash}: every module marked after that is wanted (${f.wanted.length}: ${short(f.wanted).join(', ')}) is in before the first screen, which is ${hash}, as before`, { view: f.view, waiting: f.waiting, after: short(f.after), wanted: short(f.wanted) });
      check(d.view === hash && !d.waiting && !log.length, `flag off, #${hash}: ${hash} drawn, no errors`, log);
      /* config.js without the line (the DEFAULTS value) draws the same */
      await ctx.close();
      const src = SI.configJs({}, {}).replace(/^\s+screenFirst: false\n/m, '');
      const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London', serviceWorkers: 'block' });
      await ctx2.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: src }));
      await ctx2.addInitScript((s) => localStorage.setItem('trialrun.v1', JSON.stringify(s)), pup.save);
      const p2 = await ctx2.newPage();
      await p2.goto(URL + '#' + hash);
      await p2.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 60000 });
      await p2.waitForLoadState('networkidle').catch(() => {}); await p2.waitForTimeout(300);
      const d2 = await drawn(p2);
      check(await p2.evaluate(() => !('screenFirst' in (window.TR_CONFIG.flags || {})) && window.TR.flag('screenFirst') === false), `flag off, #${hash}: config.js without the line, the flag is off (DEFAULTS)`);
      check(d2.html === d.html, `flag off, #${hash}: the same screen with the flag set to false as with it left out`, diff(d.html, d2.html));
      await ctx2.close();
    }
    /* reopening on Me (the screen it last showed): the loading state first, then Me, as before */
    const { p, ctx, log } = await open({ save: Object.assign({}, pup.save, { view: 'me' }) });
    const f = await first(p), d = await drawn(p);
    check(f.view === 'me' && f.waiting && d.view === 'me' && !d.waiting && !log.length, 'flag off, reopening on Me: the loading state first, then Me, as before', { first: f && f.waiting, log });
    await ctx.close();
  }

  /* ---------- 2. Flag on: each course, each address, the shipped flags and every flag on ---------- */
  const SF = { screenFirst: true };
  for (const c of COURSES) {
    for (const every of [false, true]) {
      const flags = Object.assign(c.flag ? { [c.flag]: true } : {}, every ? {} : {});
      const label = `${c.name} course, ${every ? 'every flag on' : c.flag ? c.flag + ' on, the rest as shipped' : 'the shipped flags'}`;
      for (const hash of ADDRESSES.concat(c.extra)) {
        /* every flag on: the addresses people are sent to most (Me, Learn, the Puppy tab), to keep the suite's time down */
        if (every && !['me', 'learn', 'trial'].concat(c.extra).includes(hash)) continue;
        const off = await open({ flags: Object.assign({}, flags, { screenFirst: false }), every, save: c.save, hash });
        const dOff = await drawn(off.p); await off.ctx.close();
        const on = await open({ flags: Object.assign({}, flags, SF), every, save: c.save, hash });
        const f = await first(on.p), dOn = await drawn(on.p);
        await on.ctx.close();
        const sim = f.waiting && /sim-loading/.test(f.html);
        check(f.view === hash && (!f.waiting || sim), `flag on, ${label}, #${hash}: the first screen is ${hash}${sim ? ' (the simulation\'s own loading state, as with the flag off)' : ', drawn, not a loading state'}`, { view: f.view, waiting: f.waiting });
        const late = f.wanted.filter((n) => !f.after.includes(n)), MG = 'js/app/features/me-groups/index.js';
        const ok = f.after.every((x) => x === MG) && (hash !== 'me' || !f.wanted.includes(MG) || f.after.includes(MG));
        check(late.length > 0 && ok, `flag on, ${label}, #${hash}: drawn before the ${late.length} modules marked after that are wanted${f.after.length ? ` but ${short(f.after).join(', ')}` : ''}`, { first: short(f.after), wanted: short(f.wanted) });
        check(dOn.view === dOff.view && dOn.hash === dOff.hash && norm(dOn.html) === norm(dOff.html), `flag on, ${label}, #${hash}: once everything is in, the same screen as with the flag off`, diff(norm(dOff.html), norm(dOn.html)));
        check(!off.log.length && !on.log.length, `flag on, ${label}, #${hash}: no console or page errors`, { off: off.log, on: on.log });
        /* for the report: what the modules after the first screen add to it, by element id */
        const ids = (h) => new Set([...h.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
        const was = ids(f.html), added = [...ids(dOn.html.split('\n---\n')[2] || '')].filter((x) => !was.has(x));
        console.log(`   ${label}, #${hash}: added once the rest is in: ${added.join(', ') || 'nothing'}`);
      }
    }
  }

  /* ---------- 3. Addresses the first screen does not know ---------- */
  {
    const pup = COURSES[0];
    const cases = [
      ['challenge=K7PM3Q', { weekendChallenge: true }, false, 'challenge', '#view h1'],
      ['lesson=2', { guideLinks: true }, false, 'learn', '#view h1'],
      ['listen', {}, true, 'listen', '#view h1'],
      ['qa', {}, true, 'qa', '#view h1'],
      ['nothing-here', {}, false, 'road', '#road']
    ];
    for (const [hash, flags, every, view, sel] of cases) {
      const { p, ctx, log } = await open({ flags: Object.assign({}, flags, SF), every, save: pup.save, hash });
      const f = await first(p), d = await drawn(p);
      const has = await p.locator(sel).count();
      check(f.view === view && !f.waiting && d.view === view && has > 0 && !log.length, `flag on, #${hash}${every ? ' (every flag on)' : ''}: opens ${view} at once (every module first, as before), no blank or wrong screen, no errors`, { first: f && f.view, waiting: f && f.waiting, now: d.view, log });
      if (hash === 'lesson=2') check(await p.evaluate(() => window.TR.S.learn.open === 2), 'flag on, #lesson=2: lesson 2 is open');
      await ctx.close();
    }
    /* a reminder tapped in the app (deepLinks and nativePush, every flag on) on a page opened at #me */
    for (const route of ['trial', 'learn']) {
      const { p, ctx, log } = await open({ flags: SF, every: true, save: pup.save, hash: 'me', native: route });
      await p.waitForFunction((r) => window.TR.S.view === r, route, { timeout: 15000 }).catch(() => {});
      const d = await drawn(p);
      check(d.view === route && !d.waiting && !log.length, `flag on, every flag on: a reminder tapped at launch (route ${route}) on a page opened at #me opens ${route}`, { view: d.view, log });
      await ctx.close();
    }
  }

  /* ---------- 4. A tab tapped while the rest loads ---------- */
  {
    const pup = COURSES[0];
    const ctxFor = async (flags) => {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London', serviceWorkers: 'block' });
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SI.configJs({}, flags) }));
      /* the modules marked after held back until the tab has been tapped */
      let release; const held = new Promise((r) => { release = r; });
      const names = [...MAIN.matchAll(/^later\(.*?import\("\.\/([^"]+)"\), \{[^}]*\bafter: true\b[^}]*\}\);$/gm)].map((m) => m[1]).filter((f) => !/me-groups/.test(f));
      await ctx.route((u) => names.some((n) => u.pathname.endsWith('/js/app/' + n)), async (r) => { await held; r.continue(); });
      await ctx.addInitScript((s) => localStorage.setItem('trialrun.v1', JSON.stringify(s)), pup.save);
      return { ctx, release };
    };
    const { ctx, release } = await ctxFor(SF);
    const p = await ctx.newPage(), log = [];
    p.on('pageerror', (e) => log.push(e.message));
    await p.goto(URL + '#me');
    await p.waitForFunction(() => window.TR && window.TR.interactive === true, null, { timeout: 30000 });
    const meNow = await p.evaluate(() => ({ view: window.TR.S.view, waiting: !!document.getElementById('later-loading'), pending: !window.TR.lessonClips }));
    check(meNow.view === 'me' && !meNow.waiting && meNow.pending, 'flag on, #me: Me drawn while the rest is held back', meNow);
    await p.click('#tabs [data-go="learn"]');
    const learnNow = await p.evaluate(() => ({ view: window.TR.S.view, waiting: !!document.getElementById('later-loading'), lessons: document.querySelectorAll('#view [data-lesson]').length }));
    check(learnNow.view === 'learn' && !learnNow.waiting && learnNow.lessons > 0, 'flag on: Learn tapped while the rest loads is drawn at once, with its lessons', learnNow);
    release();
    await p.waitForFunction(() => window.TR.ready === true, null, { timeout: 60000 });
    await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(300);
    const dOn = await drawn(p);
    await ctx.close();
    /* the same steps with the flag off: Me, then Learn */
    const off = await open({ flags: { screenFirst: false }, save: pup.save, hash: 'me' });
    await off.p.click('#tabs [data-go="learn"]'); await off.p.waitForTimeout(300);
    const dOff = await drawn(off.p); await off.ctx.close();
    check(dOn.view === 'learn' && norm(dOn.html) === norm(dOff.html) && !log.length, 'flag on: once the rest is in, Learn is drawn again, the same as with the flag off', Object.assign(diff(norm(dOff.html), norm(dOn.html)), { log }));
  }

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('screenfirst: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
