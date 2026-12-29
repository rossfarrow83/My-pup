/* The first run and first session, second version (onboarding2 flag, on as shipped since December 2026;
   features/onboarding2, docs/onboarding2.md, docs/ux-onboarding-2.md).
   Checks:
   1. On with the shipped config: the module, stylesheet and wording load and a new visitor meets the puppy first.
      Switched off (config.js onboarding2: false, as a remote switch can): nothing of it is fetched (modules,
      stylesheet, wording); the first run, the Road and the tabs are as before (the old "Name your puppy" first step,
      no next-step card, no tab dots, no first-visit cards). The remote switches may only turn it off.
   2. Flag on, a new puppy owner at 390 px: Meet first, with "Step 1 of 3 · under a minute" and the three named steps
      (aria-current on this one); the puppy reacts to a tap, to Enter and Space on the keyboard and to a stroke (a
      happy pose, a line in a status region, hearts), and to a new look; "Another name"; Enter in the name box is
      Next. About you: who and the worry are toggles (aria-pressed) and both optional. First job: features/onboarding.js's
      room with step 3 of 3. The Road: "Your next step" with the stop, "About 3 min", things left on the stop and Start;
      "Picked for you" from the worry; the tabs tip, then the household note; focus after "Got it". Four taps from
      opening to the Road, the puppy reacting at the first. Analytics: the existing events only, codes only, never
      the name.
   3. Skip paths: "Skip the intro" on Meet and on About you; "Skip this step"; a replay of the intro from Me.
   4. The tabs: a dot on the tabs not visited yet; first-visit cards on Puppy, Learn and Me with one action each and
      "Got it" (kept after a reload), each after its screen's h1; Me's "Getting started" card: change the answers (Save, Cancel), show the tips again.
   5. A stop finished: the celebration card on the Road (the puppy happy, a burst, "Next up"), announced; "Nice" moves
      focus to the next step; with reduced motion, no burst and no hearts.
   6. A returning user (away more than 30 minutes): "Welcome back. Pick up where you left off" and Carry on; not for
      someone who was just here.
   7. The reminder: only with nativePush in the app (a stand-in plugin), only after a lesson or a stop; Remind me
      tomorrow goes through features/notify's explain-first screen and schedules one reminder (id 47000) about a day
      ahead; asked once; No thanks hides it for good; with nativePush off it never shows.
   8. The kitten and rescue courses: the course choice says what follows; their words for the puppy, their worries
      and their "Picked for you".
   9. German and Welsh: each screen in the language, no English left, no placeholder.
   10. 320, 390 and 1280 px, light and dark: nothing wider than the screen, buttons at least 44 px, axe finds nothing.
   Run with: NODE_PATH=$(npm root -g) node tests/onboarding2.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): opens the section holding a control first */
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const W = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-onboarding2.json'), 'utf8'))]));
const plain = (s) => String(s).replace(/[\u2060]/g, '').replace(/\u00a0/g, ' ');
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done', wee: true }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
const ON = { onboarding2: true };
/* A stand-in for @capacitor/local-notifications (as tests/notifications.js): permission and pending reminders survive a reload. */
const NATIVE = () => {
  const load = () => { try { return JSON.parse(localStorage.getItem('__ln')) || { perm: 'prompt', req: 0, pending: [] }; } catch (e) { return { perm: 'prompt', req: 0, pending: [] }; } };
  const keep = (s) => localStorage.setItem('__ln', JSON.stringify(s));
  window.__ln = load;
  const LocalNotifications = {
    checkPermissions: async () => ({ display: load().perm }),
    requestPermissions: async () => { const s = load(); s.req++; s.perm = 'granted'; keep(s); return { display: s.perm }; },
    schedule: async (o) => { const s = load(); const list = o.notifications.map((n) => ({ id: n.id, at: +new Date(n.schedule.at), title: n.title, body: n.body, extra: n.extra })); s.pending = s.pending.filter((p) => !list.some((n) => n.id === p.id)).concat(list); keep(s); return {}; },
    getPending: async () => ({ notifications: load().pending.map((n) => ({ id: n.id })) }),
    cancel: async (o) => { const s = load(), ids = o.notifications.map((n) => n.id); s.pending = s.pending.filter((n) => !ids.includes(n.id)); keep(s); },
    addListener: async () => ({ remove: async () => {} })
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { LocalNotifications } };
};
/* Every analytics event the app hands to js/telemetry.js, as the app hands it (consent is telemetry.js's business). */
const EVENTS = () => {
  window.__ev = [];
  let v;
  Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => v, set: (x) => { v = x; if (x && typeof x.track === 'function') { const orig = x.track.bind(x); x.track = (n, p) => { window.__ev.push([n, p || {}]); return orig(n, p); }; } } });
};

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = 'http://localhost:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ flags = ON, lang = 'en', width = 390, height = 844, scheme = 'light', reducedMotion = 'no-preference', save = null, native = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, reducedMotion, serviceWorkers: 'block' });
    await ctx.addInitScript(EVENTS);
    if (native) await ctx.addInitScript(NATIVE);
    if (save) await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: save, lang });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});` }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|Service Worker|fonts|ERR_/.test(m.text())) errs.push(`FAIL console ${m.type()} (${lang} ${width}px): ${m.text().slice(0, 300)}`); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
    await p.waitForTimeout(200);
    return p;
  };
  const close = (p) => p.context().close();
  const shot = (p, n) => p.screenshot({ path: DIR + 'onboarding2-' + n + '.png' });
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing: ${label}`, bad);
  };
  const wide = (p) => p.evaluate(() => [...document.querySelectorAll('#app *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 1 && !e.closest('.ob2-burst, .ob2-hearts, .burst, svg'); }).map((e) => e.tagName + '.' + e.className).slice(0, 5));
  const small = (p) => p.evaluate(() => [...document.querySelectorAll('#view [data-act^="ob2"], #view [class*="ob2"] button, #view .ob2-picked, #ob2-pup, [data-ob2look], [data-ob2set]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44); }).map((e) => (e.dataset.act || e.id || e.className) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)));
  const focused = (p) => p.evaluate(() => { const a = document.activeElement; return a ? (a.id ? '#' + a.id : a.tagName) : ''; });
  const events = (p) => p.evaluate(() => window.__ev.slice());
  const txt = (p, sel) => p.evaluate((s) => { const n = document.querySelector(s); return n ? n.textContent.replace(/\u2060/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : null; }, sel);
  const ours = (u) => /features\/onboarding2\/|css\/onboarding2\.css|strings-onboarding2/.test(u);

  /* ---------- 1. On as shipped; switched off (config.js onboarding2: false, or remotely): as before ---------- */
  {
    const p = await mk({ flags: {} });
    check(await p.evaluate(() => TR.flag('onboarding2') === true), 'on by default: TR.flag("onboarding2") is true with the shipped config');
    check(p.fetched.some(ours) && await p.$('#ob2-pup') !== null && await p.$('#ob-name') === null, 'shipped config: the module, stylesheet and wording load, and the first screen is Meet');
    check(await txt(p, '#view h1') === W.en['onboarding2.hello.title'], 'shipped config: the first heading is Meet\'s', await txt(p, '#view h1'));
    await close(p);
  }
  {
    const p = await mk({ flags: { onboarding2: false } });
    check(await p.evaluate(() => TR.flag('onboarding2') === false), 'switched off: TR.flag("onboarding2") is false');
    check(!p.fetched.some(ours), 'switched off: no module, stylesheet or wording of onboarding2 is fetched');
    check(await p.$('#ob-name') !== null && await p.$('#ob2-pup') === null && await p.$('.ob2-prog') === null, 'switched off: the first run starts with the old "Name your puppy" step');
    check(await txt(p, '#view h1') === 'Name your puppy', 'switched off: its heading is unchanged', await txt(p, '#view h1'));
    await p.click('[data-act="obname"]'); await p.click('[data-look="2"]'); await p.click('#ob-door'); await p.click('[data-act="obdone"]');
    check(await p.evaluate(() => TR.S.view) === 'road' && await p.$('#ob2-next') === null && await p.$('.ob2-new') === null, 'switched off: the Road has no next-step card and the tabs no dots');
    for (const tab of ['trial', 'learn', 'me']) { await p.click(`#tabs [data-go="${tab}"]`); await p.waitForTimeout(150); }
    check(await p.$('.ob2-tipcard') === null && await p.$('#ob2-me') === null && !(await p.evaluate(() => 'ob2' in TR.S)), 'switched off: no first-visit cards, no Me card, nothing kept in the progress');
    check(!p.fetched.some(ours), 'switched off: still nothing fetched after the first run and the tabs');
    const rf = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8')).toString('base64'));
    check(rf.REMOTE_POLICY.onboarding2 && rf.REMOTE_POLICY.onboarding2.off === true && rf.REMOTE_POLICY.onboarding2.on === false, 'remote switches: onboarding2 may only be switched off');
    const r1 = rf.applyRemote({ onboarding2: false }, { onboarding2: true }, {}), r2 = rf.applyRemote({ onboarding2: true }, { onboarding2: false }, {});
    check(r1.flags.onboarding2 === false && r2.flags.onboarding2 === false, 'remote switches: refused on, applied off');
    await close(p);
  }

  /* ---------- 2. Flag on: a new puppy owner, 390 px ---------- */
  {
    const p = await mk();
    const t0 = Date.now();
    check(p.fetched.some(ours), 'flag on: the module, stylesheet and wording load');
    check(await txt(p, '#view h1') === W.en['onboarding2.hello.title'], 'Meet: the first screen is the puppy, not a form', await txt(p, '#view h1'));
    check(await txt(p, '#ob2-count') === 'Step 1 of 3 · under a minute', 'Meet: "Step 1 of 3 · under a minute"', await txt(p, '#ob2-count'));
    check(await p.evaluate(() => { const l = [...document.querySelectorAll('.ob2-steps li')]; return l.length === 3 && l[0].getAttribute('aria-current') === 'step' && document.querySelector('.ob2-steps').getAttribute('aria-label').length > 5; }), 'Meet: three named steps in a labelled list, aria-current on this one');
    check(await p.evaluate(() => { const r = document.getElementById('ob2-pup').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'Meet: the puppy is on screen without scrolling');
    const nm = await p.inputValue('#ob2-name');
    check(nm.length > 0 && (await p.getAttribute('#ob2-pup', 'aria-label')) === 'Say hello to ' + nm, 'Meet: a suggested name, and the puppy button is named after it', [nm, await p.getAttribute('#ob2-pup', 'aria-label')]);
    await shot(p, 'hello');
    /* What the tap did, recorded as it happens (the wag and hearts last about a second and a half; the accessibility
       hook's scans after each click can take longer than that). */
    await p.evaluate(() => { window.__react = { wag: false, hearts: 0 }; new MutationObserver(() => { const d = document.getElementById('ob2-pup'), h = document.getElementById('ob2-hearts'); if (d && d.classList.contains('wag')) window.__react.wag = true; if (h) window.__react.hearts = Math.max(window.__react.hearts, h.querySelectorAll('i').length); }).observe(document.getElementById('view'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); });
    await p.click('#ob2-pup'); await p.waitForTimeout(150);
    const said = await txt(p, '#ob2-say'), firstReactMs = Date.now() - t0;
    check(said === W.en['onboarding2.react.dog1'].replace('{name}', nm) && await p.getAttribute('#ob2-say', 'role') === 'status', 'tap: the puppy reacts, said in a status region', said);
    check(await p.evaluate(() => window.__react.wag && window.__react.hearts === 5), 'tap: a wag and hearts', await p.evaluate(() => window.__react));
    await shot(p, 'hello-pet');
    await p.focus('#ob2-pup'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    check(await txt(p, '#ob2-say') === W.en['onboarding2.react.dog2'].replace('{name}', nm), 'keyboard: Enter on the puppy is a hello too');
    await p.keyboard.press('Space'); await p.waitForTimeout(100);
    check(await txt(p, '#ob2-say') === W.en['onboarding2.react.dog3'].replace('{name}', nm), 'keyboard: and Space');
    const box = await p.$eval('#ob2-pup', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.mouse.move(box.x - 30, box.y); await p.mouse.down(); await p.mouse.move(box.x + 10, box.y, { steps: 4 }); await p.mouse.move(box.x + 30, box.y, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(100);
    check(await txt(p, '#ob2-say') === W.en['onboarding2.react.dog1'].replace('{name}', nm), 'stroke: drawing across the puppy is a hello, counted once');
    await p.click('[data-ob2look="2"]');
    check(await p.evaluate(() => TR.S.pup.look === 2 && document.querySelector('[data-ob2look="2"]').getAttribute('aria-pressed') === 'true' && document.querySelectorAll('[data-ob2look][aria-pressed="true"]').length === 1), 'a look: pressed, saved, the puppy redrawn and reacting');
    check((await txt(p, '#ob2-look-h')).includes(await p.evaluate(() => TR.LOOKS[2].name)), 'the chosen look is named in words');
    await p.click('[data-act="ob2another"]');
    const nm2 = await p.inputValue('#ob2-name');
    check(nm2 !== nm && (await p.getAttribute('#ob2-pup', 'aria-label')).endsWith(nm2), '"Another name" suggests a different one', [nm, nm2]);
    await p.fill('#ob2-name', 'Pickle'); await p.press('#ob2-name', 'Enter');
    check(await p.evaluate(() => TR.S.onboard.step === 'you' && TR.S.pup.name === 'Pickle'), 'Enter in the name box is Next; the name is kept');
    check(await focused(p) !== 'BODY' && await txt(p, '#ob2-count') === 'Step 2 of 3 · under a minute', 'About you: step 2 of 3, focus on the screen');
    check(await p.evaluate(() => document.querySelectorAll('.ob2-steps .done').length === 1 && document.querySelector('.ob2-steps li:nth-child(2)').getAttribute('aria-current') === 'step'), 'About you: Meet shown as done');
    await p.click('[data-ob2set="who:house"]'); await p.click('[data-ob2set="worry:toilet"]'); await p.click('[data-ob2set="worry:nights"]');
    check(await p.evaluate(() => TR.S.ob2.who === 'house' && TR.S.ob2.worry === 'nights' && document.querySelectorAll('[data-ob2set^="worry:"][aria-pressed="true"]').length === 1), 'About you: one answer per question, as toggles');
    await p.click('[data-ob2set="worry:nights"]');
    check(await p.evaluate(() => TR.S.ob2.worry === ''), 'About you: pressing it again clears it (optional)');
    await p.click('[data-ob2set="worry:toilet"]');
    check(await focused(p) === 'BUTTON', 'About you: focus stays on the answer pressed');
    await shot(p, 'you');
    await p.click('[data-act="ob2next"]');
    check(await txt(p, '#ob2-count') === 'Step 3 of 3 · under a minute' && await p.$('#ob-door') !== null && await p.$$eval('#view .intro-wrap > p.small', (l) => l.filter((x) => /Step 3 of 3$/.test(x.textContent)).length) === 0, 'First job: features/onboarding.js\'s room, with the progress line instead of its own "Step 3 of 3"');
    await p.waitForTimeout(3200); await shot(p, 'room');
    await p.click('#ob-door'); await p.waitForTimeout(300); await shot(p, 'yay');
    await p.click('[data-act="obdone"]'); await p.waitForTimeout(250);
    check(Date.now() - t0 < 60000 && firstReactMs < 30000, `the first run takes ${Math.round((Date.now() - t0) / 1000)} s here (scripted), the puppy reacting after the first tap`);
    check(await p.evaluate(() => TR.S.view) === 'road' && await p.$('#ob2-next') !== null, 'the Road: the next-step card');
    check(await txt(p, '#ob2-next-h') === 'Breed matcher' && (await txt(p, '#ob2-next .ob2-meta')) === 'Stop 1 of 10: Choose your dog · About 3 min', 'next step: the step, its stop and "About 3 min"', await txt(p, '#ob2-next .ob2-meta'));
    check(await txt(p, '#ob2-next .ob2-left') === '3 things left on this stop' && await p.getAttribute('#ob2-next .ob2-go', 'data-go') === 'match', 'next step: things left, and Start opens the breed matcher');
    check(await p.getAttribute('#ob2-next .ob2-picked', 'data-lesson') === '5' && (await txt(p, '#ob2-next .ob2-picked')).includes('Because you said: Toilet training'), '"Picked for you": the toilet-training worry points to lesson 5');
    check(await p.$('#ob2-tour') !== null && !(await txt(p, '#ob2-next')).includes(W.en['onboarding2.next.house'].slice(0, 20)), 'once: the tabs tip, and only one note at a time');
    check(await p.evaluate(() => document.querySelectorAll('#tabs .tab.ob2-new').length === 3 && !document.querySelector('#tabs [data-go="road"]').classList.contains('ob2-new')), 'a dot on the three tabs not visited yet');
    await shot(p, 'road');
    await p.click('#ob2-tour [data-act="ob2tip"]');
    check(await p.$('#ob2-tour') === null && await focused(p) === '#ob2-next-h' && (await txt(p, '#ob2-next')).includes('Getting ready together?'), '"Got it": the tip goes, focus on the card\'s heading, the household note next');
    check(await p.getAttribute('#ob2-next [data-me="house-card"]', 'data-go') === 'me', 'the household note opens the household card in Me');
    const ev = await events(p), names = ev.map((e) => e[0] + (e[1].step ? ':' + e[1].step + ':' + e[1].action : ''));
    for (const want of ['onboarding_start', 'lifecycle_message:ob2_hello:shown', 'lifecycle_message:ob2_hello:pet', 'lifecycle_message:ob2_hello:next', 'lifecycle_message:ob2_you:shown', 'lifecycle_message:ob2_you:next', 'lifecycle_message:ob2_room:shown', 'onboarding_first_action', 'onboarding_done', 'lifecycle_message:ob2_tip_tour:dismiss']) check(names.includes(want), 'analytics: ' + want);
    check(names.filter((n) => n === 'lifecycle_message:ob2_hello:pet').length === 1, 'analytics: the first hello counted once');
    check(ev.every(([n, pr]) => ['onboarding_start', 'onboarding_first_action', 'onboarding_done', 'lifecycle_message', 'stop_completed', 'skill_level'].includes(n) && Object.values(pr).every((v) => typeof v !== 'string' || /^[a-z0-9_]{1,40}$/.test(v))) && !JSON.stringify(ev).includes('Pickle'), 'analytics: only existing events, codes only, never the name', ev);
    /* the tabs */
    await p.click('#tabs [data-go="learn"]'); await p.waitForTimeout(200);
    check(await p.$('#ob2-tip-learn') !== null && await p.getAttribute('#ob2-tip-learn .btn:not(.ghost)', 'data-lesson') === '1' && !(await p.evaluate(() => document.querySelector('#tabs [data-go="learn"]').classList.contains('ob2-new'))), 'Learn: a first-visit card with one action (lesson 1); its dot gone');
    await shot(p, 'learn');
    await p.click('#ob2-tip-learn [data-act="ob2tip"]');
    check(await p.$('#ob2-tip-learn') === null && await focused(p) !== 'BODY', 'Learn: "Got it" removes it, focus on the screen');
    await p.click('#tabs [data-go="trial"]'); await p.waitForTimeout(300);
    check(await p.$('#ob2-tip-trial') !== null && await p.getAttribute('#ob2-tip-trial .btn:not(.ghost)', 'data-go') === 'match', 'Puppy: a first-visit card, "Choose a breed"');
    /* the card comes after the screen's h1, which sits in a row on the Puppy tab (it was put above it: WCAG 1.3.1, part 4) */
    const firstH = () => p.evaluate(() => { const h = [...document.querySelectorAll('#view h1, #view h2')].filter((x) => x.getClientRects().length)[0]; return h ? h.tagName : ''; });
    check(await firstH() === 'H1', 'Puppy: the screen still starts with its h1, the card after it', await firstH());
    await shot(p, 'puppy');
    await p.click('#tabs [data-go="me"]'); await p.waitForTimeout(300);
    check(await p.$('#ob2-tip-me') !== null && await p.$('#ob2-me') !== null, 'Me: a first-visit card and the "Getting started" card');
    check(await firstH() === 'H1', 'Me: the screen still starts with its h1', await firstH());
    await ME.openMeFor(p, '#ob2-me');
    check((await txt(p, '#ob2-me')).includes('Who is getting ready: Me and my household') && (await txt(p, '#ob2-me')).includes('Most unsure about: Toilet training'), 'Me: the answers, in words');
    await shot(p, 'me');
    await p.click('[data-act="ob2youchange"]');
    check(await p.evaluate(() => TR.S.view) === 'ob2you' && await p.$('[data-act="ob2yousave"]') !== null, 'Me: "Change your answers" opens the same choices');
    await p.click('[data-ob2set="worry:health"]'); await p.click('[data-go="me"]');
    check(await p.evaluate(() => TR.S.ob2.worry) === 'toilet', 'Cancel puts the answers back');
    await ME.openMeFor(p, '[data-act="ob2youchange"]'); await p.click('[data-act="ob2youchange"]'); await p.click('[data-ob2set="worry:health"]'); await p.click('[data-act="ob2yousave"]');
    check(await p.evaluate(() => TR.S.view === 'me' && TR.S.ob2.worry === 'health'), 'Save keeps them');
    await p.reload(); await p.waitForTimeout(200);
    await p.click('#tabs [data-go="learn"]'); await p.waitForTimeout(200);
    check(await p.$('#ob2-tip-learn') === null, 'after a reload: a dismissed card stays dismissed');
    await p.click('#tabs [data-go="me"]'); await p.waitForTimeout(200);
    await ME.openMeFor(p, '[data-act="ob2tipsagain"]'); await p.click('[data-act="ob2tipsagain"]'); await p.click('#tabs [data-go="learn"]'); await p.waitForTimeout(200);
    check(await p.$('#ob2-tip-learn') !== null, 'Me: "Show the welcome tips again" brings them back');
    await p.click('#tabs [data-go="road"]'); await p.waitForTimeout(200);
    check(await p.getAttribute('#ob2-next .ob2-picked', 'data-lesson') === '11', 'the Road: "Picked for you" follows the changed answer (lesson 11)');
    await close(p);
  }

  /* ---------- 3. Skip paths ---------- */
  {
    let p = await mk();
    await p.click('[data-act="obskip"]');
    check(await p.evaluate(() => TR.S.view === 'road' && TR.S.onboard.done && !!TR.S.pup.name), 'skip on Meet: straight to the Road, the suggested name kept');
    const ev = (await events(p)).map((e) => e[0] + ':' + (e[1].step || '') + ':' + (e[1].action || e[1].skipped || ''));
    check(ev.includes('lifecycle_message:ob2_hello:skip') && ev.includes('onboarding_done::true'), 'skip on Meet: counted (step and the existing onboarding_done skipped)');
    check(await p.$('#ob2-next') !== null, 'skip: the Road still has its next-step card');
    await p.click('#tabs [data-go="me"]'); await p.waitForTimeout(200);
    await ME.openMeFor(p, '[data-act="intro"]'); await p.click('[data-act="intro"]');
    check(await p.evaluate(() => TR.S.onboard.step) === 'hello' && await p.$('#ob2-pup') !== null, 'Me, "Replay the intro": starts at Meet');
    await close(p);
    p = await mk();
    await p.click('[data-act="ob2next"]'); await p.click('[data-act="ob2youskip"]');
    check(await p.evaluate(() => TR.S.onboard.step) === 'room' && await p.evaluate(() => TR.S.ob2.who === '' && TR.S.ob2.worry === ''), '"Skip this step": on to the first job, nothing answered');
    await close(p);
    p = await mk();
    await p.click('[data-act="ob2next"]'); await p.click('[data-act="obskip"]');
    check(await p.evaluate(() => TR.S.view === 'road') && (await events(p)).some((e) => e[1].step === 'ob2_you' && e[1].action === 'skip'), 'skip on About you: to the Road, counted');
    check(await p.$('#ob2-next .ob2-picked') === null, 'no answer: no "Picked for you"');
    await close(p);
  }

  /* ---------- 5. A stop finished: the celebration ---------- */
  for (const rm of ['no-preference', 'reduce']) {
    const p = await mk({ save: Object.assign({}, SAVE, { learn: { done: { 1: true } }, ob2: { celInit: 1, cel: {}, tips: { tour: 1 }, tabs: { road: 1, trial: 1, learn: 1, me: 1 }, seen: Date.now() } }), reducedMotion: rm });
    check(await p.$('#ob2-cel') === null, `celebration (${rm}): none before the stop is finished`);
    await p.evaluate(() => { TR.S.learn.done[2] = true; TR.go('learn'); });
    await p.evaluate(() => TR.go('road')); await p.waitForTimeout(150);
    check(await p.$('#ob2-cel') !== null && (await txt(p, '#ob2-cel-h')) === 'Stop 1 done!' && (await txt(p, '#ob2-cel')).includes('Next up: '), `celebration (${rm}): "Stop 1 done!" on the Road`, await txt(p, '#ob2-cel'));
    await p.waitForTimeout(120);
    check((await p.evaluate(() => (document.getElementById('a11y-live') || {}).textContent || '')).startsWith('Stop 1 done!'), 'celebration: announced to screen readers');
    const burst = await p.evaluate(() => !!document.querySelector('.ob2-burst'));
    check(rm === 'reduce' ? !burst : burst, rm === 'reduce' ? 'reduced motion: no burst' : 'a burst of paws around the happy puppy');
    if (rm !== 'reduce') { await p.waitForTimeout(250); await shot(p, 'celebration'); }
    await p.click('[data-act="ob2celok"]');
    check(await p.$('#ob2-cel') === null && await focused(p) === '#ob2-next-h', `celebration (${rm}): "Nice" closes it, focus on the next step`);
    await p.reload(); await p.waitForTimeout(150);
    check(await p.$('#ob2-cel') === null, 'celebration: once per stop');
    await close(p);
  }
  {
    const p = await mk({ reducedMotion: 'reduce' });
    await p.click('#ob2-pup'); await p.waitForTimeout(100);
    check(await p.$$eval('#ob2-hearts i', (l) => l.length) === 0 && (await txt(p, '#ob2-say')).length > 0, 'reduced motion: the puppy still answers in words, without hearts');
    await close(p);
  }

  /* ---------- 6. A returning user ---------- */
  for (const [away, back] of [[2 * 3600e3, true], [5 * 60e3, false]]) {
    const p = await mk({ save: Object.assign({}, SAVE, { ob2: { celInit: 1, cel: {}, tips: { tour: 1 }, tabs: { road: 1, trial: 1, learn: 1, me: 1 }, seen: Date.now() - away } }) });
    const k = await txt(p, '#ob2-next .ob2-kick');
    check(back ? k === 'Welcome back. Pick up where you left off' && (await txt(p, '#ob2-next .ob2-go')) === 'Carry on' && await p.$('#ob2-next.back') !== null : k === 'Your next step', back ? 'back after 2 hours: "Welcome back. Pick up where you left off", Carry on' : 'back after 5 minutes: the usual "Your next step"', k);
    if (back) { await shot(p, 'resume'); check((await events(p)).some((e) => e[1].step === 'ob2_resume'), 'analytics: the welcome back counted'); }
    await close(p);
  }

  /* Going to the background keeps "last in" on this phone only: an older phone must never upload its copy then, or it
     would overwrite newer progress made on another phone (the sync journey in tests/integration/journeys.mjs). */
  {
    const p = await mk({ save: Object.assign({}, SAVE, { ob2: { celInit: 1, cel: {}, tips: { tour: 1 }, tabs: { road: 1, trial: 1, learn: 1, me: 1 }, seen: 1 } }) });
    const r = await p.evaluate(() => {
      let pushed = 0;
      const was = window.TRCloud;
      window.TRCloud = Object.assign({}, was || {}, { enabled: true, user: () => ({ id: 'u' }), pushProgress: () => { pushed++; } });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      window.TRCloud = was;
      const kept = JSON.parse(localStorage.getItem('trialrun.v1') || '{}');
      return { pushed, seen: kept.ob2 && kept.ob2.seen };
    });
    check(r.pushed === 0 && r.seen > 1, 'going to the background: "last in" is saved on this phone and nothing is uploaded', r);
    await close(p);
  }

  /* ---------- 7. The reminder ---------- */
  {
    const base = Object.assign({}, SAVE, { learn: { done: { 1: true } }, ob2: { celInit: 1, cel: {}, tips: { tour: 1 }, tabs: { road: 1, trial: 1, learn: 1, me: 1 }, seen: Date.now() } });
    let p = await mk({ save: base });
    check(await p.$('#ob2-remind') === null, 'reminder: never offered with nativePush off');
    await close(p);
    p = await mk({ save: Object.assign({}, base, { learn: { done: {} } }), flags: Object.assign({ nativePush: true }, ON), native: true });
    check(await p.$('#ob2-remind') === null, 'reminder: not before something of value (no lesson, no stop)');
    await close(p);
    p = await mk({ save: base, flags: Object.assign({ nativePush: true }, ON), native: true });
    check(await p.$('#ob2-remind') !== null, 'reminder: offered in the app after a lesson');
    await shot(p, 'remind');
    await p.click('[data-act="ob2remind"]'); await p.waitForTimeout(200);
    check(await p.evaluate(() => TR.S.view) === 'notify' && await p.$('[data-act="ntallow"]') !== null, 'reminder: features/notify\'s explain-first screen comes before the system prompt');
    await p.click('[data-act="ntallow"]'); await p.waitForTimeout(400);
    const ln = await p.evaluate(() => window.__ln());
    const it = ln.pending.find((n) => n.id === 47000);
    // About a day ahead, or, when that hour is in the default quiet hours (22:00 to 07:00), when they end: the run must pass at any time of day.
    const want = await p.evaluate(() => { const d = new Date(Date.now() + 864e5); d.setMinutes(0, 0, 0); const h = d.getHours(); if (h >= 22 || h < 7) { const e = new Date(d); e.setHours(7, 0, 0, 0); if (e <= d) e.setDate(e.getDate() + 1); return e.getTime(); } return d.getTime(); });
    check(await p.evaluate(() => TR.S.view) === 'road' && !!it && Math.abs(it.at - want) < 3700e3 && it.extra.route === 'road' && it.extra.cat === 'lifecycle', 'reminder: one reminder (47000) about a day ahead (or when quiet hours end), opening the Road', ln);
    check(await p.$('#ob2-remind') === null, 'reminder: the offer is gone once answered');
    await p.reload(); await p.waitForTimeout(400);
    check(await p.$('#ob2-remind') === null && (await p.evaluate(() => window.__ln())).pending.some((n) => n.id === 47000), 'reminder: after a restart, not offered again and still scheduled');
    await close(p);
    p = await mk({ save: base, flags: Object.assign({ nativePush: true }, ON), native: true });
    await p.click('[data-act="ob2noremind"]');
    check(await p.$('#ob2-remind') === null && await focused(p) === '#ob2-next-h', 'reminder: "No thanks" hides it, focus on the next step');
    await p.reload(); await p.waitForTimeout(200);
    check(await p.$('#ob2-remind') === null && (await p.evaluate(() => window.__ln())).req === 0, 'reminder: "No thanks" is for good, and the system was never asked');
    await close(p);
  }

  /* ---------- 8. Kitten and rescue ---------- */
  for (const [c, title, worry, picked] of [['cat', 'Meet your practice kitten', 'Litter training', '7'], ['rescue', 'Meet your practice dog', 'Settling in', '6']]) {
    const p = await mk({ flags: Object.assign({ cats: true, rescue: true }, ON) });
    check((await txt(p, '#ob2-then')) === W.en['onboarding2.course_then'], `${c}: the course choice says 3 quick steps follow`);
    await p.click(`[data-course="${c}"]`); await p.waitForFunction(() => window.TR && TR.ready === true && TR.S.view === 'intro', null, { timeout: 20000 }); await p.waitForTimeout(200);
    check(await txt(p, '#view h1') === title, `${c}: "${title}"`, await txt(p, '#view h1'));
    await p.click('#ob2-pup'); await p.waitForTimeout(100);
    const nm = await p.inputValue('#ob2-name');
    check(await txt(p, '#ob2-say') === W.en['onboarding2.react.' + (c === 'cat' ? 'cat' : 'dog') + '1'].replace('{name}', nm), `${c}: its own reaction`);
    await shot(p, c + '-hello');
    await p.click('[data-act="ob2next"]');
    check((await txt(p, '#view')).includes(worry), `${c}: its own worries ("${worry}")`);
    await p.click(`[data-ob2set="worry:${c === 'cat' ? 'toilet' : 'nights'}"]`); await p.click('[data-act="ob2next"]');
    await p.click('#ob-door'); await p.click('[data-act="obdone"]'); await p.waitForTimeout(200);
    check(await p.getAttribute('#ob2-next .ob2-picked', 'data-lesson') === picked, `${c}: "Picked for you" is its lesson ${picked}`);
    await shot(p, c + '-road');
    await close(p);
  }

  /* ---------- 9. German and Welsh ---------- */
  /* The kitten course rewords "puppy" by itself in English only (features/cats/course.js kittenWords), so every German
     or Welsh text that names the puppy needs its kitten version (cats.over.*). */
  for (const [lang, pup] of [['de', /Welpe/], ['cy', /\b(c|g|ngh|ch)(i|ŵn) bach/i]]) {
    const L = W[lang], missing = Object.keys(L).filter((k) => !k.startsWith('cats.') && pup.test(L[k]) && !L['cats.over.' + k]);
    check(!missing.length, `${lang}: every text that names the puppy has a kitten version (cats.over.*)`, missing);
  }
  for (const lang of ['de', 'cy']) {
    const p = await mk({ lang });
    const L = W[lang];
    check(plain(await txt(p, '#view h1')) === plain(L['onboarding2.hello.title']) && plain(await txt(p, '#ob2-count')) === plain(L['onboarding2.prog.step'].replace('{n}', '1')), `${lang}: Meet in the language`);
    await p.click('#ob2-pup'); await p.waitForTimeout(100);
    check(plain(await txt(p, '#ob2-say')) === plain(L['onboarding2.react.dog1'].replace('{name}', await p.inputValue('#ob2-name'))), `${lang}: the reaction`);
    await shot(p, lang + '-hello');
    await p.click('[data-act="ob2next"]');
    check(plain(await txt(p, '#view h1')) === plain(L['onboarding2.you.title']) && plain(await txt(p, '#view')).includes(plain(L['onboarding2.worry.puppy_toilet'])), `${lang}: About you`);
    await p.click('[data-ob2set="worry:time"]'); await p.click('[data-act="ob2next"]'); await p.click('#ob-door'); await p.click('[data-act="obdone"]'); await p.waitForTimeout(200);
    check(plain(await txt(p, '#ob2-next .ob2-kick')) === plain(L['onboarding2.next.kicker']) && plain(await txt(p, '#ob2-next .ob2-picked')).includes(plain(L['onboarding2.next.picked'])), `${lang}: the Road's card`);
    const all = plain(await txt(p, '#view'));
    check(!/MISSING|onboarding2\.|Your next step|Picked for you|About \d min/.test(all), `${lang}: no English and no placeholder left`, all.slice(0, 300));
    check(!(await wide(p)).length, `${lang}: nothing wider than the screen`);
    await shot(p, lang + '-road');
    await close(p);
  }

  /* ---------- 10. 320, 390, 1280 px, light and dark: reflow, targets, axe ---------- */
  for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    const label = `${width}px ${scheme}`;
    const p = await mk({ width, height: width === 1280 ? 800 : 700, scheme });
    for (const st of ['hello', 'you']) {
      check(!(await wide(p)).length, `${label} ${st}: nothing wider than the screen`, await wide(p));
      check(!(await small(p)).length, `${label} ${st}: its buttons are at least 44 by 44 px`, await small(p));
      await axe(p, `${label} ${st}`);
      if (st === 'hello') { await p.click('#ob2-pup'); await shot(p, `hello-${width}-${scheme}`); await p.click('[data-act="ob2next"]'); await p.click('[data-ob2set="who:house"]'); await p.click('[data-ob2set="worry:choosing"]'); }
    }
    await p.click('[data-act="ob2next"]'); await p.click('#ob-door'); await p.click('[data-act="obdone"]'); await p.waitForTimeout(200);
    check(!(await wide(p)).length && !(await small(p)).length, `${label} road: no reflow problem, targets at least 44 px`, [await wide(p), await small(p)]);
    await axe(p, `${label} road`);
    await shot(p, `road-${width}-${scheme}`);
    await p.click('#tabs [data-go="learn"]'); await p.waitForTimeout(200); await axe(p, `${label} learn card`);
    await p.click('#tabs [data-go="me"]'); await p.waitForTimeout(200); await axe(p, `${label} me cards`);
    await close(p);
  }
  {
    const p = await mk({ save: Object.assign({}, SAVE, { learn: { done: { 1: true } }, ob2: { celInit: 1, cel: {}, tips: {}, tabs: {}, seen: Date.now() - 4 * 3600e3, who: 'house', worry: 'training' } }), flags: Object.assign({ nativePush: true }, ON), native: true, width: 320, scheme: 'dark' });
    await p.evaluate(() => { TR.S.learn.done[2] = true; TR.go('road'); }); await p.waitForTimeout(200);
    check(await p.$('#ob2-cel') !== null && await p.$('#ob2-next.back') !== null, '320 px dark: a celebration and the welcome back together');
    check(!(await wide(p)).length && !(await small(p)).length, '320 px dark: no reflow problem with every card', [await wide(p), await small(p)]);
    await axe(p, '320px dark, celebration and welcome back');
    await p.click('[data-act="ob2celok"]'); await p.waitForTimeout(100);
    check(await p.$('#ob2-remind') !== null, 'after the celebration: the reminder offer');
    await axe(p, '320px dark, reminder offer');
    await close(p);
  }

  await b.close(); server.close();
  console.log(errs.length ? errs.join('\n') : 'all onboarding2 checks passed');
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
