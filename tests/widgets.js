/* Home-screen widgets and the night-shift Live Activity (widgets flag, off by default; docs/widgets.md).
   Checks: with the flag off nothing changes (the module and its wording are never fetched, the plugin is never called,
   Me has no widget card); with it on in the web app nothing happens (no wording fetched, no card, no errors); with it
   on in the app, through a stand-in for the app's own TrialRunWidgets plugin: the published state is right (the
   puppy's name, the mood word, the Road's next step, no night shift outside a live trial), holds only the allowed
   fields and nothing personal beyond the puppy's name (not the learner's name, household names or an email), follows
   a live trial as its clock ticks (the next moment, the night shift from the trial's quiet hours, the Live Activity
   only when turned on and from 2 hours before), is cleared when unticked in Me, on signing out and on "Start again
   from scratch", stops showing the night shift once the trial ends, never reads as health advice, and is in German
   and Welsh. The Me card works by keyboard at 320 px. The hour-by-hour live trial (sim2 off) keeps the times fixed.
   Fixed time: Monday 14 December 2026, 13:50, London. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const NOW = '2026-12-14T13:50:00';
/* The learner's own name and household are personal: they must never reach the widget. Only the puppy's name may. */
const PUP = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, name: 'Alex Example', nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, house: { people: ['Alex Example', 'Sam Sample'] } };
const UID = 'a1100000-0000-0000-0000-00000000000a';
const FIELDS = ['v', 'updated', 'expires', 'name', 'mood', 'moodText', 'next', 'night', 'labels'];
const NEXT_FIELDS = ['task', 'time', 'at', 'until', 'open', 'line'];
const NIGHT_FIELDS = ['from', 'to', 'inShift', 'line', 'fromLine', 'untilLine', 'countdownLabel', 'startsInLabel', 'endsInLabel', 'activity'];
const LABEL_FIELDS = ['title', 'next', 'night', 'note'];
const MEDICAL = /\b(sick|ill|illness|ill|vomit\w*|diagnos\w*|symptoms?|medicines?|treat(ment)?|pain|injur\w*|disease|unwell|poorly|fever|krank|sâl|tost)\b/i;

/* A stand-in for the app's own widget plugin (android/.../widgets/WidgetsPlugin.java, ios/App/TrialRunWidgets/App/
   TrialRunWidgetsPlugin.swift): it records every call. opts: { platform, live (Live Activities allowed) } */
const NATIVE = (opts) => {
  window.__wg = [];
  const TrialRunWidgets = {
    publish: async (o) => { window.__wg.push({ m: 'publish', json: o && o.json }); return {}; },
    clear: async () => { window.__wg.push({ m: 'clear' }); return {}; },
    info: async () => { window.__wg.push({ m: 'info' }); return { widgets: true, liveActivities: !!opts.live }; }
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => opts.platform || 'ios', Plugins: { TrialRunWidgets } };
};
/* A stand-in for the accounts module (js/cloud.js), signed in as UID. */
const CLOUD = `(function () {
  var subs = [], uid = sessionStorage.getItem("__out") ? null : "${UID}", ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: uid ? { id: uid, email: "alex@example.test" } : null }); },
    user: function () { return uid ? { id: uid, email: "alex@example.test" } : null; },
    onChange: function (f) { subs.push(f); return function () {}; },
    accessToken: function () { return ok({ token: "TOKEN" }); },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "local", state: s }); },
    acceptInvite: function () { return ok({}); },
    listHousehold: function () { return ok({ household: null }); },
    signIn: function () { uid = "${UID}"; sessionStorage.removeItem("__out"); subs.forEach(function (f) { f({ id: uid }, "SIGNED_IN"); }); return ok(); },
    signOut: function () { uid = null; sessionStorage.setItem("__out", "1"); subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return ok(); },
    deleteAccount: function () { uid = null; sessionStorage.setItem("__out", "1"); subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return ok(); }
  };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ flags = { widgets: true }, save = PUP, native = null, cloud = false, time = NOW, locale = 'en-GB', width = 400, extra = '' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 860 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (native) await ctx.addInitScript(NATIVE, native);
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG.flags, { sim2: false }, ${JSON.stringify(flags)});` + (cloud ? '\nwindow.TR_CONFIG.supabaseUrl = "https://demo.supabase.co"; window.TR_CONFIG.supabaseAnonKey = "public";' : '') + extra;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (cloud) {
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CLOUD }));
      await ctx.route('https://demo.supabase.co/**', (r) => r.fulfill({ status: 204, body: '' }));
    }
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load|Service Worker registration blocked|favicon/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    if (time) await p.clock.install({ time: new Date(time) });
    return p;
  };
  const settle = (p) => p.waitForTimeout(150);
  const calls = (p) => p.evaluate(() => window.__wg || null);
  /* The last state handed to the plugin (null when the last call cleared it). */
  const last = async (p) => { const c = (await calls(p)) || []; const x = c.filter((y) => y.m !== 'info').slice(-1)[0]; return x && x.m === 'publish' ? JSON.parse(x.json) : x ? null : undefined; };
  const meCard = (p) => p.locator('#wg-me').innerText().catch(() => '');
  /* The hour-by-hour live trial, 3 days, one person; quiet hours 23:00 to 07:00 (the default). */
  const startLive = async (p) => {
    await p.evaluate(() => TR.go('trial')); await settle(p);
    await p.click('button[data-pick="lab"]').catch(() => {});
    await p.click('button[data-mode="live"]');
    await p.click('button[data-act="tstart"]');
    for (let i = 0; i < 4 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
    await settle(p);
  };
  const shape = (st) => {
    const bad = [];
    const only = (o, keys, where) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!keys.includes(k)) bad.push(where + '.' + k); };
    only(st, FIELDS, 'state'); only(st.next, NEXT_FIELDS, 'next'); only(st.night, NIGHT_FIELDS, 'night'); only(st.labels, LABEL_FIELDS, 'labels');
    return bad;
  };
  const hourOf = (ms) => new Date(ms).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London' });

  /* ---------- 1. Flag off (the shipped config): nothing changes, even inside the app ---------- */
  {
    const p = await mk({ flags: {}, native: { platform: 'ios', live: true } });
    await p.goto(URL); await settle(p);
    check(await p.evaluate(() => window.TR.ready === true && TR.flag('widgets') === false), 'flag off: the app starts, widgets is off as shipped');
    check(!p.fetched.some((u) => /features\/widgets\//.test(u)), 'flag off: the widgets module is never fetched');
    check(!p.fetched.some((u) => /\/(strings-)?widgets\.json/.test(u)), 'flag off: no widget wording is fetched');
    await p.evaluate(() => TR.go('me')); await settle(p);
    await p.clock.fastForward('01:00'); await settle(p);
    check((await calls(p)).length === 0, 'flag off: the app never calls the widget plugin', await calls(p));
    check(await p.locator('#wg-me').count() === 0 && await p.evaluate(() => !('widgetState' in window.TR)), 'flag off: no widget card in Me, no widget module');
    await p.context().close();
  }

  /* ---------- 2. Flag on, the website: nothing happens ---------- */
  {
    const p = await mk();
    await p.goto(URL); await settle(p);
    check(await p.evaluate(() => window.TR.ready === true && TR.flag('widgets') === true && typeof TR.wgPlugin === 'function' && TR.wgPlugin() === null), 'web: the module loads with the flag but finds no plugin');
    check(!p.fetched.some((u) => /\/(strings-)?widgets\.json/.test(u)), 'web: no widget wording is fetched');
    await p.evaluate(() => TR.go('me')); await settle(p);
    await p.clock.fastForward('01:00'); await settle(p);
    check(await p.locator('#wg-me').count() === 0, 'web: no widget card in Me');
    check(await p.evaluate(() => localStorage.getItem('trialrun.widgets.v1') === null && window.__wg === undefined), 'web: nothing stored, nothing called');
    await p.context().close();
  }

  /* ---------- 3. Flag on in the app: the state handed to the plugin ---------- */
  let p = await mk({ native: { platform: 'ios', live: true } });
  await p.goto(URL); await settle(p);
  check(p.fetched.some((u) => /content\/en\/widgets\.json/.test(u)) && p.fetched.some((u) => /strings-widgets\.json/.test(u)), 'app: the widget wording is fetched');
  check(((await calls(p)) || []).some((c) => c.m === 'info'), 'app: asks the plugin what it can do');
  let st = await last(p);
  check(st && st.v === 1 && st.name === 'Biscuit' && st.mood === 'ready' && st.moodText === 'Ready when you are', 'app: the puppy\'s name and "Ready when you are" before a trial', st);
  const road = await p.evaluate(() => TR.nextStep().label);
  check(st && st.next && st.next.line === road && st.next.at === null && st.next.time === '', 'app: the next task is the Road\'s next step, with no time', [st && st.next, road]);
  check(st && st.night === null, 'night shift: none outside a live trial');
  check(st && st.expires - st.updated === 12 * 3600e3, 'app: the state expires 12 hours after it was made');
  check(st && shape(st).length === 0, 'privacy: only the allowed fields', st && shape(st));
  let all = JSON.stringify((await calls(p)) || []);
  check(!/Alex|Sam Sample|@example|a1100000/.test(all), 'privacy: nothing personal beyond the puppy\'s name (not the learner\'s name or household)');
  check(st && /phone your vet/i.test(st.labels.note) && /not advice/i.test(st.labels.note), 'wording: the note says practice, not advice, and to phone the vet', st && st.labels);
  check(st && !MEDICAL.test([st.moodText, st.labels.note.replace(/advice/i, '')].join(' ')), 'wording: no health words in the widget');
  /* Rendering again with nothing changed does not publish again. */
  let n0 = ((await calls(p)) || []).filter((c) => c.m === 'publish').length;
  await p.evaluate(() => { TR.render(); TR.render(); }); await settle(p);
  check(((await calls(p)) || []).filter((c) => c.m === 'publish').length === n0, 'app: an unchanged state is not published again');
  /* The Me card. */
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
  let me = await meCard(p);
  check(/Home screen widget/.test(me) && /Biscuit · Ready when you are/.test(me) && /never sent anywhere/.test(me), 'Me: the widget card shows what the widget shows', me);
  check(await p.locator('#wg-me input[data-wg="live"]').count() === 1 && !(await p.locator('#wg-me input[data-wg="live"]').isChecked()), 'Me: the Lock Screen countdown is offered (iPhone) and off by default');
  /* Keyboard: untick "Show my puppy on the widget" with the space bar. */
  await p.focus('#wg-me input[data-wg="show"]'); await p.keyboard.press('Space'); await settle(p);
  check((await last(p)) === null, 'Me: unticking clears the widget');
  check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.wg === 'show'), 'Me: focus stays on the box after it redraws');
  me = await meCard(p);
  check(/only the app's name/.test(me) && /Saved/.test(me), 'Me: says the widget shows only the app\'s name now', me);
  await p.keyboard.press('Space'); await settle(p);
  st = await last(p);
  check(st && st.name === 'Biscuit', 'Me: ticking it again publishes again');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.widgets.v1')).show === true), 'Me: the choice is kept on this phone');

  /* ---------- 4. A live trial: updates as the clock ticks, the night shift and the Live Activity ---------- */
  await startLive(p);
  st = await last(p);
  check(st && ['happy', 'needy', 'asleep'].includes(st.mood) && st.moodText.length > 0, 'live: the mood is the trial puppy\'s own', st && st.mood);
  const due = await p.evaluate(() => TR.S.trial.live.moments.filter((x) => x.st === 'due' && x.kind !== 'night' && x.at + x.win * 60000 > Date.now()).sort((a, b) => a.at - b.at)[0]);
  check(st && st.next && st.next.at === due.at && st.next.time === hourOf(due.at) && st.next.line.startsWith(st.next.time + ' '), 'live: the next task is the next routine moment, with its time', [st && st.next, due && due.k]);
  const at23 = new Date('2026-12-14T23:00:00').getTime(), at07 = new Date('2026-12-15T07:00:00').getTime();
  check(st && st.night && st.night.from === at23 && st.night.to === at07 && st.night.inShift === false && st.night.line === 'Starts at 23:00' && st.night.untilLine === 'Until 07:00' && st.night.countdownLabel === 'Starts in', 'night shift: tonight 23:00 to 07:00, from the trial\'s quiet hours', st && st.night);
  check(st && st.night && st.night.activity === false, 'Live Activity: not without the person turning it on');
  check(st && shape(st).length === 0, 'privacy: only the allowed fields during a live trial', st && shape(st));
  /* Game ticks: two hours on, the next moment has moved on and a new state was published. */
  const before = st;
  await p.clock.fastForward('02:00:00'); await settle(p);
  await p.clock.fastForward('00:31'); await settle(p);
  st = await last(p);
  check(st && st.updated > before.updated && st.next && st.next.at > before.next.at, 'ticks: the next task moves on with the trial\'s clock', [before && before.next, st && st.next]);
  /* Turn the Lock Screen countdown on in Me: still too early (more than 2 hours before 23:00). */
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
  await p.check('#wg-me input[data-wg="live"]'); await settle(p);
  st = await last(p);
  check(st && st.night && st.night.activity === false, 'Live Activity: turned on, but not yet (more than 2 hours before the night shift)', st && st.night);
  await p.clock.setSystemTime(new Date('2026-12-14T21:30:00')); await p.clock.fastForward('00:31'); await settle(p);
  st = await last(p);
  check(st && st.night && st.night.activity === true && st.night.inShift === false, 'Live Activity: from 2 hours before the night shift', st && st.night);
  await p.clock.setSystemTime(new Date('2026-12-14T23:30:00')); await p.clock.fastForward('00:31'); await settle(p);
  await p.clock.fastForward('00:31'); await settle(p);   /* the mood follows within 30 seconds (the next widget tick after the trial's own) */
  st = await last(p);
  check(st && st.night && st.night.inShift === true && st.night.line === 'Until 07:00' && st.night.countdownLabel === 'Ends in' && st.night.activity === true, 'night shift: during it, counting down to 07:00', st && st.night);
  check(st && st.mood === 'asleep' && st.moodText === 'Asleep', 'live: the puppy is asleep in the night shift', st && st.mood);
  check(st && st.next && st.next.at >= at07 && !/night/i.test(st.next.task), 'live: night wakings are never the next task (the night shift covers them)', st && st.next);
  me = await meCard(p);
  check(/Night shift: Until 07:00/.test(me), 'Me: the card shows the night shift too', me);
  all = JSON.stringify((await calls(p)) || []);
  check(!/Alex|Sam Sample|@example/.test(all), 'privacy: still nothing personal during the live trial');
  /* Ending the trial: no night shift any more. */
  await p.evaluate(() => TR.go('trial')); await settle(p);
  for (let i = 0; i < 6 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
  await p.click('button[data-act="tend"]'); await settle(p);
  st = await last(p);
  check(st && st.night === null && st.next && st.next.at === null, 'night shift: gone once the live trial ends', st);
  await p.context().close();

  /* ---------- 5. Android: no Live Activities; the plugin is the same ---------- */
  p = await mk({ native: { platform: 'android', live: false } });
  await p.goto(URL); await settle(p);
  await startLive(p);
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
  st = await last(p);
  check(await p.locator('#wg-me input[data-wg="live"]').count() === 0, 'Android: no Lock Screen countdown choice');
  check(st && st.night && st.night.activity === false && st.night.from > Date.parse(NOW), 'Android: the night shift for the widget, never a Live Activity', st && st.night);
  await p.context().close();

  /* ---------- 6. Signing out and deleting the account clear the widget ---------- */
  p = await mk({ native: { platform: 'ios', live: true }, cloud: true });
  await p.goto(URL); await settle(p);
  check((await last(p) || {}).name === 'Biscuit', 'signed in: the widget shows the puppy');
  await p.evaluate(() => TRCloud.signOut()); await settle(p);
  check((await last(p)) === null, 'sign-out: the widget is cleared');
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
  check(/cleared when you signed out/.test(await meCard(p)) && !(await p.locator('#wg-me input[data-wg="show"]').isChecked()), 'sign-out: Me says so, and the box is unticked');
  await p.evaluate(() => TR.render()); await p.clock.fastForward('01:00'); await settle(p);
  check((await last(p)) === null, 'sign-out: stays cleared after more renders and ticks');
  await p.reload(); await settle(p);
  check((await last(p)) === null || (await last(p)) === undefined, 'sign-out: stays cleared after the app starts again');
  await p.evaluate(() => TRCloud.signIn()); await settle(p);
  check((await last(p) || {}).name === 'Biscuit', 'signing in again shows the puppy again');
  await p.evaluate(() => TRCloud.deleteAccount()); await settle(p);
  check((await last(p)) === null, 'account deleted: the widget is cleared');
  await p.context().close();

  /* ---------- 7. Start again from scratch clears the widget ---------- */
  p = await mk({ native: { platform: 'ios' } });
  await p.goto(URL); await settle(p);
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
  await p.click('button[data-act="reset"]'); await settle(p);
  check((await last(p)) === null, 'reset: the widget is cleared');
  check(!JSON.stringify((await calls(p)).slice(-1)).includes('Biscuit'), 'reset: nothing of the old puppy after it');
  await p.context().close();

  /* ---------- 8. 320 px and German, Welsh ---------- */
  p = await mk({ native: { platform: 'ios', live: true }, width: 320 });
  await p.goto(URL); await settle(p);
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
  check(await p.evaluate(() => { const c = document.getElementById('wg-me'); return !!c && c.scrollWidth <= c.clientWidth + 1 && document.documentElement.scrollWidth <= 321; }), '320 px: the card fits without sideways scrolling');
  check(await p.evaluate(() => [...document.querySelectorAll('#wg-me input')].every((i) => i.labels.length === 1 && i.getAttribute('aria-describedby') && document.getElementById(i.getAttribute('aria-describedby')))), 'Me: every box has a label and its hint');
  await p.context().close();
  for (const [loc, want] of [['de', { title: /Widget auf dem Home-Bildschirm/, mood: 'Bereit, wenn du es bist', note: /Tierarztpraxis/ }], ['cy', { title: /Teclyn ar y sgrin gartref/, mood: 'Yn barod pan fyddwch chi', note: /milfeddyg/ }]]) {
    p = await mk({ flags: { widgets: true, locales: ['en', 'de', 'cy'] }, save: Object.assign({}, PUP, { locale: loc }), native: { platform: 'ios', live: true }, locale: loc === 'de' ? 'de-DE' : 'cy-GB' });
    await p.goto(URL); await settle(p);
    await p.evaluate((l) => { if (TR.LOCALE.id !== l) localStorage.setItem('trialrun.locale', l); }, loc);
    if (await p.evaluate(() => TR.LOCALE.id) !== loc) await p.reload();
    await settle(p);
    await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#wg-me', { timeout: 2000 });
    st = await last(p);
    me = await meCard(p);
    check(await p.evaluate(() => TR.LOCALE.id) === loc && want.title.test(me) && st && st.moodText === want.mood && want.note.test(st.labels.note), `${loc}: the card and the widget's words`, [me.slice(0, 120), st && st.moodText]);
    check(!/Home screen widget|Ready when you are|Phone your vet/.test(me + JSON.stringify(st)), `${loc}: no English left`);
    await p.context().close();
  }

  await b.close(); web.close();
  console.log(errs.length ? errs.join('\n') : 'all widget checks passed');
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(errs.join('\n')); console.error(e); process.exit(1); });
