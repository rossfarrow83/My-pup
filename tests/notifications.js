/* Notifications (nativePush flag, off by default; docs/notifications.md).
   Checks: with the flag off nothing changes (no module or wording fetched, the Reminders card asks the system at once,
   the same 30 reminders); with it on, the explain-first card comes before the system prompt, never on its own at the
   first launch, and "Not now" holds for 7 days; per-category switches, quiet hours (moved or dropped), the daily cap
   and cancelling, through a stand-in for the local notifications plugin; a tapped reminder opens the right screen,
   with the app running and from a cold start; the companion's dates in their own category; remote push in the apps
   (registers only when signed in, set up and switched on; signing out removes the token); browser notifications; the
   kitten's live trial; and German. The hour-by-hour live trial (sim2 off) keeps the times fixed.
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
const DAY = 864e5;
const PUP = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const KIT = { v: 1, view: 'road', species: 'cat', speciesSet: true, onboard: { done: true, step: 'done' }, nation: 'eng', pup: { name: 'Mog', look: 0 } };
const UID = 'a1100000-0000-0000-0000-00000000000a';

/* A stand-in for @capacitor/local-notifications (and, with push, @capacitor/push-notifications). What the phone keeps
   (permission, pending reminders) survives a reload, as on a real phone. opts: { platform, cold (a tap waiting at
   launch: its route), push (the push plugin too), deny } */
const NATIVE = (opts) => {
  const load = () => { try { return JSON.parse(localStorage.getItem('__ln')) || { perm: 'prompt', req: 0, sched: [], cancel: 0, pending: [] }; } catch (e) { return { perm: 'prompt', req: 0, sched: [], cancel: 0, pending: [] }; } };
  const keep = (s) => localStorage.setItem('__ln', JSON.stringify(s));
  window.__ln = load;
  window.__listeners = {};
  window.__fire = (name, data) => (window.__listeners[name] || []).forEach((f) => f(data));
  const listen = (name, fn) => {
    (window.__listeners[name] = window.__listeners[name] || []).push(fn);
    /* A tap that launched the app: the plugin keeps it until something listens. */
    if (opts.cold && name === 'localNotificationActionPerformed') fn({ actionId: 'tap', notification: { id: 41003, extra: { route: opts.cold, moment: 'x' } } });
    return Promise.resolve({ remove: async () => {} });
  };
  const LocalNotifications = {
    checkPermissions: async () => ({ display: load().perm }),
    requestPermissions: async () => { const s = load(); s.req++; s.perm = opts.deny ? 'denied' : 'granted'; keep(s); return { display: s.perm }; },
    schedule: async (o) => { const s = load(); const list = o.notifications.map((n) => ({ id: n.id, at: +new Date(n.schedule.at), title: n.title, body: n.body, extra: n.extra })); s.sched.push(list.length); s.pending = s.pending.filter((p) => !list.some((n) => n.id === p.id)).concat(list); keep(s); return {}; },
    getPending: async () => ({ notifications: load().pending.map((n) => ({ id: n.id })) }),
    cancel: async (o) => { const s = load(), ids = o.notifications.map((n) => n.id); s.cancel++; s.pending = s.pending.filter((n) => !ids.includes(n.id)); keep(s); },
    addListener: listen
  };
  const Plugins = { LocalNotifications };
  if (opts.push) {
    window.__push = { register: 0, unregister: 0 };
    Plugins.PushNotifications = {
      checkPermissions: async () => ({ receive: load().perm }),
      requestPermissions: async () => ({ receive: load().perm }),
      register: async () => { window.__push.register++; setTimeout(() => window.__fire('registration', { value: 'ab'.repeat(32) }), 10); },
      unregister: async () => { window.__push.unregister++; },
      addListener: listen
    };
  }
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => opts.platform || 'ios', Plugins };
};
/* A stand-in for the accounts module (js/cloud.js), signed in as UID, recording the push calls. */
const CLOUD = `(function () {
  var subs = [], uid = "${UID}", ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.__cloud = [];
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: uid ? { id: uid } : null }); },
    user: function () { return uid ? { id: uid } : null; },
    onChange: function (f) { subs.push(f); return function () {}; },
    accessToken: function () { return ok({ token: "TOKEN" }); },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "local", state: s }); },
    acceptInvite: function () { return ok({}); },
    listHousehold: function () { return ok({ household: null }); },
    pushSubscribe: function (p, e) { window.__cloud.push(["sub", p, e, !!uid]); return ok({ id: "s1" }); },
    pushUnsubscribe: function (e) { window.__cloud.push(["unsub", e, !!uid]); return ok(); },
    pushSetPrefs: function (p) { window.__cloud.push(["prefs", p]); return ok(); },
    pushPrefs: function () { return ok({ prefs: null }); },
    signOut: function () { uid = null; window.__cloud.push(["signout"]); subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return ok(); },
    deleteAccount: function () { uid = null; window.__cloud.push(["deleted"]); subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return ok(); }
  };
})();`;
/* A stand-in for the browser's Notification API. */
const WEBNOTE = () => {
  window.__notes = []; window.__wreq = 0;
  let perm = 'default';
  function N(title, o) { window.__notes.push({ title, body: o && o.body, tag: o && o.tag }); }
  Object.defineProperty(N, 'permission', { get: () => perm });
  N.requestPermission = async () => { window.__wreq++; perm = 'granted'; return perm; };
  window.Notification = N;
};

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const rpcs = [];
  const mk = async ({ flags = { nativePush: true }, save = PUP, native = null, cloud = false, webNote = false, notify = null, time = NOW, locale = 'en-GB', extra = '' } = {}) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (notify) await ctx.addInitScript((n) => { if (!sessionStorage.getItem('nseeded')) { sessionStorage.setItem('nseeded', '1'); localStorage.setItem('trialrun.notify.v1', JSON.stringify(n)); } }, notify);
    if (native) await ctx.addInitScript(NATIVE, native);
    if (webNote) await ctx.addInitScript(WEBNOTE);
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG.flags, { sim2: false }, ${JSON.stringify(flags)});` + (cloud ? '\nwindow.TR_CONFIG.supabaseUrl = "https://demo.supabase.co"; window.TR_CONFIG.supabaseAnonKey = "public";' : '') + extra;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (cloud) {
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CLOUD }));
      await ctx.route('https://demo.supabase.co/**', (r) => { rpcs.push({ url: r.request().url(), body: r.request().postData(), auth: r.request().headers().authorization }); r.fulfill({ status: 204, body: '' }); });
      await ctx.route('https://push.example/**', (r) => { rpcs.push({ url: r.request().url(), auth: r.request().headers().authorization }); r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"not_configured"}' }); });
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
  const text = (p) => p.locator('#view').innerText();
  const settle = (p) => p.waitForTimeout(150);
  /* The hour-by-hour live trial, 3 days, one person. */
  const startLive = async (p) => {
    await p.goto(p.url().startsWith('http') ? p.url().replace(/#.*$/, '') + '#trial' : URL + '#trial');
    await p.click('button[data-pick="lab"]').catch(() => {});
    await p.click('button[data-mode="live"]');
    await p.click('button[data-act="tstart"]');
    for (let i = 0; i < 4 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
    await settle(p);
  };
  const ln = (p) => p.evaluate(() => window.__ln());
  const nt = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.notify.v1') || 'null'));
  const hourOf = (ms) => new Date(ms).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/London' }) | 0;
  const quiet = (ms) => { const h = hourOf(ms); return h >= 22 || h < 7; };

  /* ---------- 1. Flag off (the shipped config): nothing changes ---------- */
  {
    const p = await mk({ flags: {}, native: { platform: 'ios' } });
    await p.goto(URL);
    await startLive(p);
    check(!p.fetched.some((u) => /features\/notify\/|strings-notify/.test(u)), 'flag off: no notifications module or wording is fetched');
    check(await p.evaluate(() => TR.notifyExt.submit === null && TR.notifyExt.ask === null && !TR.VIEWS.notify), 'flag off: nothing hooks into the reminders');
    check(await p.locator('#nt-offer').count() === 0 && /Your phone will ask/.test(await text(p)), 'flag off: the trial\'s own Reminders card, and no offer card');
    await p.click('button[data-act="remindon"]');
    await p.waitForFunction(() => window.__ln().sched.length > 0);
    const s = await ln(p);
    check(s.req === 1 && s.pending.length === 30 && await p.evaluate(() => TR.S.view) === 'trial', 'flag off: the system is asked straight away and the same 30 reminders are scheduled', { req: s.req, n: s.pending.length });
    check(s.pending.every((n) => !('route' in (n.extra || {}))) && s.pending.some((n) => quiet(n.at)), 'flag off: no categories or quiet hours are applied (night trips stay)');
    await p.evaluate(() => TR.go('me'));
    check(await p.locator('#nt-me').count() === 0 && !(await nt(p)), 'flag off: no Notifications card in Me and nothing stored');
    await p.context().close();
  }

  /* ---------- 2. Explain first, never on the first launch, "Not now" for 7 days ---------- */
  let p = await mk({ native: { platform: 'ios' } });
  await p.goto(URL);
  check(p.fetched.some((u) => /features\/notify\/index\.js/.test(u)) && p.fetched.some((u) => /en\/strings-notify\.json/.test(u)), 'flag on: the module and its wording load');
  await startLive(p);
  check(await p.locator('#rem-card').count() === 1 && await p.locator('#nt-offer').count() === 0, 'first launch: no offer on its own, only the trial\'s Reminders button');
  await p.click('button[data-act="remindon"]');
  await settle(p);
  let s = await ln(p);
  check(await p.evaluate(() => TR.S.view) === 'notify' && s.req === 0, 'tapping "Turn on reminders" shows the explain-first screen; the system is not asked yet');
  const ask = await text(p);
  check(/Reminders on this phone/.test(await p.locator('#view h1').innerText()) && await p.locator('#view h1').count() === 1, 'the explain screen has one heading');
  check(/when each moment opens/.test(ask) && /Nothing between 22:00 and 07:00/.test(ask) && /At most 16 reminders a day/.test(ask) && /Next, your phone will ask/.test(ask), 'it says what will come, the quiet hours and the daily limit before the system prompt', ask);
  check(await p.locator('#nt-nights').count() === 1 && !(await p.locator('#nt-nights').isChecked()), 'night wakings are offered as a choice, not on by default');
  await p.click('button[data-act="ntlater"]');
  await settle(p);
  s = await ln(p);
  let n = await nt(p);
  check(await p.evaluate(() => TR.S.view) === 'trial' && s.req === 0 && s.pending.length === 0, '"Not now": back to the trial, nothing asked, nothing scheduled');
  check(n && n.notNowAt >= new Date(NOW).getTime() && n.notNowAt < new Date(NOW).getTime() + 3600e3 && /We will not ask again for 7 days/.test(await p.locator('#toast').innerText().catch(() => '')), '"Not now" is remembered with a message', n);
  check(await p.evaluate(() => TR.remOf().native) === 'off', 'the trial\'s reminders stay off');
  await p.reload(); await settle(p);
  check(await p.locator('#nt-offer').count() === 0, 'second launch inside the 7 days: still no offer');
  await p.clock.fastForward(2 * 3600e3);
  await p.reload(); await settle(p);
  check(await p.locator('#nt-offer').count() === 0, 'two hours later: still no offer');
  await p.context().close();

  /* After 7 days the offer comes back on its own (a later launch, a live trial running, reminders off). */
  p = await mk({ native: { platform: 'ios' }, notify: { v: 1, launches: 3, notNowAt: new Date(NOW).getTime() - 8 * DAY } });
  await p.goto(URL);
  await startLive(p);
  check(await p.locator('#nt-offer').count() === 1 && /Want reminders for this trial\?/.test(await p.locator('#nt-offer').innerText()), 'after 7 days, on a later launch: the explain card is offered on the trial screen');
  check(await p.evaluate(() => { const o = document.getElementById('nt-offer'), r = document.getElementById('rem-card'); return !!(o && r && o.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'it sits above the Reminders card');
  await p.check('#nt-nights');
  await p.click('#nt-offer button[data-act="ntallow"]');
  await p.waitForFunction(() => window.__ln().pending.length > 0);
  await settle(p);
  s = await ln(p);
  n = await nt(p);
  check(s.req === 1 && n.cats.moments && n.cats.nights && n.notNowAt === 0, '"Allow notifications": the system is asked once; training moments and night wakings are on', { req: s.req, cats: n.cats });
  check(await p.evaluate(() => TR.remOf().native) === 'on' && await p.locator('#nt-offer').count() === 0 && /On\. Your phone will remind you/.test(await text(p)), 'the trial\'s reminders are on, and the offer has gone');
  const all = s.pending;
  check(all.length > 20 && all.every((x) => x.extra && x.extra.route === 'trial' && x.extra.moment), 'every reminder carries the screen to open', all.slice(0, 2));
  check(all.filter((x) => quiet(x.at)).every((x) => x.extra.cat === 'nights') && all.some((x) => x.extra.cat === 'nights' && quiet(x.at)), 'in quiet hours only the night wakings they opted into', all.filter((x) => quiet(x.at)).map((x) => x.extra.cat));
  check(new Set(all.map((x) => x.id)).size === all.length && all.every((x) => x.id >= 41000 && x.id < 42000), 'the live trial keeps its own notification ids');

  /* ---------- 3. Me: categories, quiet hours, the cap ---------- */
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  const me = await p.locator('#nt-me').innerText();
  check(/Notifications/.test(me) && /allowed on this phone/.test(me) && /Training moments/.test(me) && /Night wakings/.test(me) && /Quiet hours/.test(me) && /Most reminders in one day/.test(me), 'Me has a Notifications card: status, categories, quiet hours and the cap', me);
  check(!/Check-ins|Seasonal tips|Care dates|Meet-ups/.test(me), 'categories only for features that are switched on');
  await p.uncheck('input[data-ntcat="nights"]'); await settle(p);
  s = await ln(p);
  check(s.pending.length && !s.pending.some((x) => x.extra.cat === 'nights') && !s.pending.some((x) => quiet(x.at)), 'night wakings off: they are cancelled, and nothing is left in quiet hours');
  check(/Saved\./.test(await p.locator('#nt-msg').innerText()), 'a change is confirmed in a status line');
  await p.uncheck('input[data-ntcat="moments"]'); await settle(p);
  s = await ln(p);
  check(s.pending.length === 0, 'training moments off as well: every reminder is cancelled');
  await p.check('input[data-ntcat="moments"]'); await p.check('input[data-ntcat="nights"]'); await settle(p);
  const before = (await ln(p)).pending.length;
  /* Quiet hours 15:00 to 16:00: the 15:00 walk (a 30-minute window) cannot wait for 16:00, so it is dropped. */
  await p.selectOption('#nt-qf', '15'); await p.selectOption('#nt-qt', '16'); await settle(p);
  s = await ln(p);
  check(!s.pending.some((x) => hourOf(x.at) === 15) && s.pending.some((x) => hourOf(x.at) === 22 || hourOf(x.at) === 23 || hourOf(x.at) < 7), 'quiet hours 15:00 to 16:00: the walks at 15:00 are cancelled; the old night hours are open again', s.pending.map((x) => hourOf(x.at)));
  await p.selectOption('#nt-qf', ''); await settle(p);
  check(await p.locator('#nt-qt').isDisabled() && (await nt(p)).quiet.from === null, 'no quiet hours: the end time is switched off');
  check((await ln(p)).pending.length >= before, 'no quiet hours: everything is back', [before, (await ln(p)).pending.length]);
  await p.selectOption('#nt-qf', '22'); await p.selectOption('#nt-qt', '7'); await settle(p);
  /* The cap: 6 a day, night wakings first, then the earliest. */
  await p.selectOption('#nt-cap', '6'); await settle(p);
  s = await ln(p);
  const perDay = {}; for (const x of s.pending) { const d = new Date(x.at).toDateString(); perDay[d] = (perDay[d] || 0) + 1; }
  check(Object.values(perDay).every((c) => c <= 6) && Object.values(perDay).some((c) => c === 6), 'a cap of 6: never more than 6 on one day', perDay);
  check(s.pending.filter((x) => x.extra.cat === 'nights').length === all.filter((x) => x.extra.cat === 'nights').length, 'night wakings are kept first under the cap');
  /* The policy on its own: moved to the end of quiet hours while the window is still open, dropped otherwise. */
  const pol = await p.evaluate(() => {
    const at = (h, m) => new Date(2026, 11, 15, h, m).getTime(), now = new Date(2026, 11, 14, 12).getTime(), prefs = { quiet: { from: 22, to: 7 }, cap: 16, cats: { nights: true } };
    const r = TR.notifyPlan([{ id: 1, at: at(6, 30), win: 60, cat: 'moments' }, { id: 2, at: at(6, 30), win: 20, cat: 'moments' }, { id: 3, at: at(3, 0), win: 20, cat: 'nights' }, { id: 4, at: at(8, 0), win: 720, cat: 'dates' }], prefs, now);
    const off = TR.notifyPlan([{ id: 3, at: at(3, 0), win: 20, cat: 'nights' }], { quiet: { from: 22, to: 7 }, cats: { nights: false } }, now);
    return { r: r.map((x) => [x.id, new Date(x.at).getHours(), new Date(x.at).getMinutes(), !!x.shifted]), off: off.length };
  });
  check(JSON.stringify(pol.r) === JSON.stringify([[3, 3, 0, false], [1, 7, 0, true], [4, 8, 0, false]]) && pol.off === 0, 'policy: 06:30 with an hour to go moves to 07:00; with 20 minutes it is dropped; opted-in night wakings stay', pol);
  await p.selectOption('#nt-cap', '16'); await settle(p);

  /* ---------- 4. Tapping a reminder opens its screen (the app running) ---------- */
  await p.evaluate(() => TR.go('learn')); await settle(p);
  await p.evaluate(() => window.__fire('localNotificationActionPerformed', { actionId: 'tap', notification: { id: 41002, extra: { route: 'trial', moment: 'x', cat: 'moments' } } }));
  await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'trial', 'warm start: tapping a reminder opens the trial');
  await p.evaluate(() => window.__fire('localNotificationActionPerformed', { actionId: 'tap', notification: { id: 41002, extra: { route: 'me' } } }));
  await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'me', 'and a reminder naming another screen opens that one');
  /* Ending the trial cancels its reminders. */
  await p.evaluate(() => TR.go('trial')); await settle(p);
  for (let i = 0; i < 4 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
  await p.click('button[data-act="tend"]').catch(() => {});
  await settle(p);
  check(await p.evaluate(() => TR.S.trial.status !== 'running') && (await ln(p)).pending.length === 0, 'ending the live trial cancels every one of its reminders');
  await p.context().close();

  /* Cold start: the tap launched the app (saved on Me); the trial opens once the app is up. */
  p = await mk({ native: { platform: 'android', cold: 'trial' }, save: Object.assign({}, PUP, { view: 'me' }), notify: { v: 1, launches: 2 } });
  await p.goto(URL + '#me'); await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'trial', 'cold start: the reminder that launched the app opens the trial');
  await p.context().close();

  /* A denied system prompt: no reminders, and Me says where to allow them. */
  p = await mk({ native: { platform: 'android', deny: true }, notify: { v: 1, launches: 2 } });
  await p.goto(URL); await startLive(p);
  await p.click('#nt-offer button[data-act="ntallow"]'); await settle(p);
  check(await p.evaluate(() => TR.remOf().native) === 'denied' && (await ln(p)).pending.length === 0, 'denied by the system: the trial\'s reminders show as blocked, nothing scheduled');
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  check(/blocked for Pawprentice/.test(await p.locator('#nt-me').innerText()) && await p.locator('#nt-me [data-act="ntturnon"]').count() === 0, 'Me says they are blocked in the phone\'s settings');
  await p.context().close();

  /* ---------- 5. The companion's dates and check-ins, each in their own category ---------- */
  p = await mk({ flags: { nativePush: true, companion: true, checkins: true }, native: { platform: 'ios' }, notify: { v: 1, launches: 2 } });
  await p.goto(URL);
  await p.evaluate(() => {
    localStorage.setItem('trialrun.checkins.v1', JSON.stringify({ v: 1, dog: { consent: { at: Date.now(), version: '2026-12', emails: false, server: false, wording: 'x', synced: false }, declined: 0, anchor: { kind: 'arrival', date: '2026-11-20' }, answers: {}, later: {} } }));
  });
  await p.reload();
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  check(/Check-ins/.test(await p.locator('#nt-me').innerText()) && /Care dates/.test(await p.locator('#nt-me').innerText()), 'Me lists the check-ins and care dates categories when those features are on');
  await p.click('#nt-me button[data-act="ntturnon"]'); await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'notify' && /only sends the kinds of reminder you choose/.test(await text(p)), 'Turn on notifications in Me: the explain-first screen too');
  await p.click('button[data-act="ntallow"]'); await p.waitForFunction(() => window.__ln().pending.length > 0); await settle(p);
  s = await ln(p);
  const ci = s.pending.find((x) => x.extra.cat === 'checkins');
  check(ci && ci.id === 44000 && ci.extra.route === 'checkin' && new Date(ci.at).getHours() === 10 && new Date(ci.at).getDate() === 20 && new Date(ci.at).getMonth() === 11, 'a check-in agreed to: one nudge at 10:00 on the day it is due (20 December), opening the check-in', ci);
  await p.uncheck('input[data-ntcat="checkins"]'); await settle(p);
  check(!(await ln(p)).pending.some((x) => x.extra.cat === 'checkins'), 'check-ins off: the nudge is cancelled');
  /* A care date from the companion goes in with its own ids and category; cancelling one source leaves the others. */
  await p.uncheck('input[data-ntcat="checkins"]').catch(() => {});
  await p.check('input[data-ntcat="checkins"]'); await settle(p);
  await p.evaluate(() => TR.ntSubmit('dates', [{ id: 43000, at: new Date(2026, 11, 18, 8).getTime(), win: 720, cat: 'dates', route: 'companion-dates', title: 'Vaccination', body: 'Today' }])); await settle(p);
  s = await ln(p);
  check(s.pending.some((x) => x.id === 43000 && x.extra.cat === 'dates' && x.extra.route === 'companion-dates') && s.pending.some((x) => x.id === 44000), 'a care date is scheduled in its own ids beside the check-in nudge');
  await p.evaluate(() => TR.ntSubmit('dates', [])); await settle(p);
  s = await ln(p);
  check(!s.pending.some((x) => x.id === 43000) && s.pending.some((x) => x.id === 44000), 'cancelling the dates leaves the check-in nudge alone');
  await p.context().close();

  /* ---------- 6. Remote push in the apps ---------- */
  /* Not set up yet (nativePushReady false): never registers. */
  p = await mk({ flags: { nativePush: true, liveHouseholds: true }, native: { platform: 'ios', push: true }, cloud: true, notify: { v: 1, launches: 2 } });
  await p.goto(URL + '#me'); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  check(/Reminders from your household/.test(await p.locator('#nt-me').innerText()) && /Not available in this version/.test(await p.locator('#nt-me').innerText()) && await p.evaluate(() => window.__push.register) === 0, 'push not set up in this build: said so, and the phone never registers');
  await p.context().close();
  /* Set up, signed in: registers only when they turn it on; then the token, the categories and quiet hours reach the server. */
  rpcs.length = 0;
  p = await mk({ flags: { nativePush: true, liveHouseholds: true }, native: { platform: 'ios', push: true }, cloud: true, notify: { v: 1, launches: 2 }, extra: '\nwindow.TR_CONFIG.nativePushReady = true; window.TR_CONFIG.pushUrl = "https://push.example";' });
  await p.goto(URL + '#me'); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  check(await p.evaluate(() => window.__push.register) === 0 && await p.locator('#nt-me button[data-act="ntpushon"]').count() === 1, 'set up and signed in: nothing registers until they choose to');
  await p.click('#nt-me button[data-act="ntpushon"]'); await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'notify', 'not allowed yet: the explain-first screen comes first');
  await p.click('button[data-act="ntallow"]');
  await p.waitForFunction(() => window.__cloud.some((c) => c[0] === 'sub')); await settle(p);
  let calls = await p.evaluate(() => window.__cloud);
  check(calls.some((c) => c[0] === 'sub' && c[1] === 'apns' && c[2] === 'ab'.repeat(32)), 'the APNs token is saved with the account (push_subscribe)', calls);
  const cat = rpcs.find((r) => /rpc\/push_set_categories$/.test(r.url));
  if (!cat) console.log('rpcs', JSON.stringify(rpcs));
  check(cat && JSON.parse(cat.body).p_categories.join() === 'moments,handovers' && cat.auth === 'Bearer TOKEN', 'the categories the server may send are saved (push_set_categories)', cat);
  check(calls.some((c) => c[0] === 'prefs' && c[1].quiet_from === 22 && c[1].quiet_to === 7 && c[1].live_reminders === true), 'and the quiet hours (push_set_prefs)', calls);
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  check(/On for this phone/.test(await p.locator('#nt-me').innerText()), 'Me shows it is on for this phone');
  await p.click('#nt-me button[data-act="ntpushtest"]'); await p.waitForTimeout(300);
  check(/not set up on our server yet/.test(await p.locator('#nt-me').innerText()) && rpcs.some((r) => r.url === 'https://push.example/native/test' && r.auth === 'Bearer TOKEN'), 'a test notification asks the push Worker; "not configured" is said plainly');
  /* Tapping a remote notification opens its screen. */
  await p.evaluate(() => window.__fire('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { url: './#trial', route: 'trial' } } })); await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'trial', 'tapping a remote notification opens the trial');
  /* Household hand-overs off: the server copy goes. */
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  await p.uncheck('input[data-ntcat="handovers"]').catch(() => p.evaluate(() => { const el = document.querySelector('input[data-ntcat="handovers"]'); if (el) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); } }));
  await settle(p);
  calls = await p.evaluate(() => window.__cloud);
  check(calls.some((c) => c[0] === 'unsub' && c[1] === 'ab'.repeat(32)) && await p.evaluate(() => window.__push.unregister) === 1 && !(await p.evaluate(() => localStorage.getItem('trialrun.push.v1'))), 'household hand-overs off: the token is removed from the server and the phone unregisters', calls);
  await p.check('input[data-ntcat="handovers"]').catch(() => {});
  await p.click('#nt-me button[data-act="ntpushon"]'); await p.waitForFunction(() => window.__cloud.filter((c) => c[0] === 'sub').length === 2); await settle(p);
  /* Signing out removes the token first, while the session still works. */
  await p.evaluate(() => TRCloud.signOut()); await settle(p);
  calls = await p.evaluate(() => window.__cloud);
  const so = calls.findIndex((c) => c[0] === 'signout'), un = calls.map((c, i) => (c[0] === 'unsub' && c[2] ? i : -1)).filter((i) => i >= 0).pop();
  check(un >= 0 && un < so && !(await p.evaluate(() => localStorage.getItem('trialrun.push.v1'))), 'signing out: the token is removed from the server before the session ends', calls);
  await p.context().close();

  /* ---------- 7. Browser notifications ---------- */
  p = await mk({ webNote: true, notify: { v: 1, launches: 2 } });
  await p.goto(URL); await startLive(p);
  check(await p.locator('#nt-offer').count() === 1 && /your browser will ask/.test(await p.locator('#nt-offer').innerText()), 'in a browser: the same explain card, naming the browser');
  await p.click('button[data-act="remindweb"]'); await settle(p);
  check(await p.evaluate(() => TR.S.view) === 'notify' && await p.evaluate(() => window.__wreq) === 0, 'the browser\'s own button also explains first');
  await p.click('button[data-act="ntallow"]'); await settle(p);
  check(await p.evaluate(() => window.__wreq) === 1 && await p.evaluate(() => TR.remOf().web) === 'on', 'then the browser is asked once and notifications are on for the trial');
  const shown = await p.evaluate(() => { const R = TR.remOf(); TR.webShowNote(R, { title: 'a', body: 'b' }, 'trialrun-x-night'); TR.webShowNote(R, { title: 'c', body: 'd' }, 'trialrun-x-walk'); return window.__notes.map((x) => x.tag); });
  check(shown.length === 1 && shown[0] === 'trialrun-x-walk', 'a night waking they did not opt into is held back; a moment is shown', shown);
  await p.context().close();

  /* ---------- 8. The kitten's live trial ---------- */
  p = await mk({ flags: { nativePush: true, cats: true }, save: KIT, native: { platform: 'ios' }, notify: { v: 1, launches: 2 } });
  await p.goto(URL + '#trial'); await settle(p);
  await p.click('button[data-act="tsetup"]').catch(() => {});
  await p.click('button[data-mode="live"]'); await p.click('button[data-days="3"]'); await p.click('button[data-act="tstart"]'); await settle(p);
  for (let i = 0; i < 6 && await p.locator('button[data-kev]').count(); i++) { await p.click('button[data-kev="0"]'); await p.click('button[data-act="kevdone"]'); }
  await settle(p);
  check(await p.locator('#nt-offer').count() === 1, 'kitten: the explain card is offered for the kitten\'s live trial');
  await p.check('#nt-nights');
  await p.click('#nt-offer button[data-act="ntallow"]'); await p.waitForFunction(() => window.__ln().pending.length > 0); await settle(p);
  s = await ln(p);
  check(s.pending.length > 10 && s.pending.every((x) => x.extra.route === 'trial') && s.pending.some((x) => x.extra.cat === 'nights') && s.pending.filter((x) => quiet(x.at)).every((x) => x.extra.cat === 'nights'), 'kitten: its moments and its night of zoomies go through the same categories and quiet hours', s.pending.map((x) => [x.extra.cat, hourOf(x.at)]));
  check(await p.evaluate(() => TR.S.cat.trial.live.rem.native) === 'on', 'kitten: the trial\'s reminders are on');
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  const kme = await p.locator('#nt-me').innerText();
  check(/kitten wakes/.test(kme) && /Notifications/.test(kme), 'kitten: the Notifications card, with the night wakings hint naming the kitten', kme);
  await p.context().close();

  /* ---------- 9. German ---------- */
  p = await mk({ flags: { nativePush: true, locales: ['en', 'de'] }, save: Object.assign({}, PUP, { locale: 'de' }), native: { platform: 'android' }, notify: { v: 1, launches: 2 }, locale: 'de-DE' });
  await p.goto(URL); await settle(p);
  await p.evaluate(() => { if (TR.LOCALE.id !== 'de') { localStorage.setItem('trialrun.locale', 'de'); } });
  if (await p.evaluate(() => TR.LOCALE.id) !== 'de') await p.reload();
  await p.evaluate(() => TR.go('me')); await settle(p); await ME.openMeFor(p, '#nt-me', { inner: true });
  const de = await p.locator('#nt-me').innerText().catch(() => '');
  check(await p.evaluate(() => TR.LOCALE.id) === 'de' && /Mitteilungen/.test(de) && /Ruhezeiten/.test(de) && /Trainingsmomente/.test(de) && /16 am Tag/.test(de), 'German: the Notifications card in German', de);
  check(!/Training moments|Quiet hours|Most reminders/.test(de), 'German: no English left in the card');
  await p.click('#nt-me button[data-act="ntturnon"]'); await settle(p);
  const deAsk = await text(p);
  check(/Erinnerungen auf diesem Handy/.test(deAsk) && /Nichts zwischen 22:00 und 07:00/.test(deAsk) && /Höchstens 16 Erinnerungen am Tag/.test(deAsk) && /Mitteilungen erlauben/.test(deAsk), 'German: the explain-first screen', deAsk);
  await p.click('button[data-act="ntlater"]'); await settle(p);
  check(/7 Tage/.test(await p.locator('#toast').innerText().catch(() => '')), 'German: "Nicht jetzt" says when we ask again');
  await p.context().close();

  await b.close(); web.close();
  console.log(errs.length ? errs.join('\n') : 'all notification checks passed');
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
