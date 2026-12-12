/* Offline-first households (offlineHouseholds flag, with liveHouseholds; docs/offline-households.md), with two phones
   (two browser contexts) going offline with Playwright's context.setOffline and a stand-in for Supabase and Realtime.
   The stand-in server applies actions with the rules of live_replay() in 0032_offline_households.sql, through
   serverStep() in features/offline/merge.js (the module the node tests check); other actions as live_act() (0011).
   Realtime rows and presence reach only phones that are online.
   Checks:
   1. Flag off: nothing new is fetched or shown, the queue works as before (live_act), with liveHouseholds off too.
   2. Two phones offline in the same hour: both give lunch and change the evening on the rota. Ben reconnects first.
      The offline banner, "N actions waiting to sync", the queue kept on the phone, "Synced"; lunch counts once, for
      Ada (the earlier), on both phones and the server, both answers recorded; the evening goes to Cy (Ada's change, the
      owner's, made before Ben's); Ben is told plainly that his lunch now counts for Ada and his rota change was undone.
   3. The same at dinner and the night, Ada reconnecting first: Ben's answers come back "also done" and "superseded",
      with notes; both phones end the same way as in 2, whichever phone came back first.
   4. A trial that ends while a phone is offline: the queued action is not lost silently ("could not be shared").
   5. The notes: "Got it" by keyboard, focus moves on, 320 px wide, reduced motion. */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const HID = 'b2200000-0000-0000-0000-000000000001';
const ADA = 'a1100000-0000-0000-0000-00000000000a', BEN = 'a1100000-0000-0000-0000-00000000000b', CY = 'a1100000-0000-0000-0000-00000000000c';
const HOUSE = [{ user_id: ADA, display_name: 'Ada Lovelace', role: 'owner' }, { user_id: BEN, display_name: 'Ben Smith', role: 'member' }, { user_id: CY, display_name: 'Cy Jones', role: 'member' }];
const first = (s) => String(s || '').trim().split(/\s+/)[0];

/* ---------- The stand-in server ---------- */
class Fake {
  constructor(MG) { this.MG = MG; this.trial = null; this.conns = new Map(); this.trialN = 0; this.calls = []; this.offline = new Set(); }
  err(code) { return { ok: false, error: { code, message: code } }; }
  name(uid) { const m = HOUSE.find((x) => x.user_id === uid); return m ? first(m.display_name) : null; }
  actions(after) { return this.trial ? this.trial.log.filter((a) => a.seq > after).map((a) => Object.assign({}, a)) : []; }
  append(uid, kind, moment, payload, cid, at) {
    const t = this.trial, a = { seq: ++t.seq, actor: uid, kind, moment_id: moment || null, payload: payload || {}, occurred_at: new Date(at).toISOString(), created_at: new Date(at).toISOString(), client_action_id: cid };
    t.log.push(a);
    setTimeout(() => this.broadcast(a), 5);
    return a.seq;
  }
  broadcast(a) { for (const [page, c] of this.conns) if (c.hid === HID && !this.offline.has(page)) page.evaluate((x) => window.__liveH && window.__liveH.action(x), a).catch(() => {}); }
  presence() {
    const live = [...this.conns.entries()].filter(([p]) => !this.offline.has(p)), list = live.map(([, c]) => ({ uid: c.uid, name: c.name }));
    for (const [page] of live) page.evaluate((x) => window.__liveH && window.__liveH.presence(x), list).catch(() => {});
  }
  owner(uid) { return uid === ADA || (this.trial && uid === this.trial.started_by); }
  /* live_act (0011): swaps and the end, and every action from a phone without the flag. */
  act(uid, a) {
    const t = this.trial, p = a.payload || {}, owner = this.owner(uid);
    if (a.kind === 'moment') {
      const m = t.moments[a.moment]; if (!m) return this.err('moment_not_found');
      if (m.status === 'done') return { ok: true, result: { status: 'already_done', done_by: m.done_by, done_at: m.done_at, seq: m.seq, name: this.name(m.done_by) } };
      if (a.at < m.at - 120000 || a.at > m.at + m.win * 60000 + 120000) return this.err('window_closed');
      const seq = this.append(uid, 'moment', m.id, { opt: p.opt || 0 }, a.cid, a.at);
      Object.assign(m, { status: 'done', done_by: uid, done_at: new Date(a.at).toISOString(), seq });
      return { ok: true, result: { status: 'applied', seq } };
    }
    if (a.kind === 'cover') {
      if (!owner && t.cover[p.grp] !== uid) return this.err('not_allowed');
      t.cover[p.grp] = p.to;
      return { ok: true, result: { status: 'applied', seq: this.append(uid, 'cover', null, { grp: p.grp, to: p.to }, a.cid, a.at) } };
    }
    if (a.kind === 'end') {
      if (!owner) return this.err('not_allowed');
      const seq = this.append(uid, 'end', null, {}, a.cid, a.at); t.status = 'ended';
      return { ok: true, result: { status: 'applied', seq } };
    }
    return this.err('invalid_input');
  }
  /* live_replay (0032): moments and the rota by merge.js's rules; the rest as live_act. */
  replay(uid, a) {
    const t = this.trial, MG = this.MG;
    const at = MG.serverTime(a.at, a.sent, a.sent);   // the phones' clocks agree here; the node and SQL tests move them
    if (a.kind !== 'moment' && a.kind !== 'cover') return this.act(uid, Object.assign({}, a, { at }));
    const defs = {}; for (const m of Object.values(t.moments)) defs[m.id] = { at: m.at, win: m.win };
    const before = t.mg.log.length;
    const r = MG.serverStep(t.mg, { cid: a.cid, actor: uid, kind: a.kind, moment: a.moment, payload: a.payload || {}, at }, { isOwner: (u) => this.owner(u), moments: defs, members: t.members });
    if (r.error) return this.err(r.error);
    if (t.mg.log.length > before) {
      const row = t.mg.log[t.mg.log.length - 1];
      r.seq = this.append(uid, row.kind, row.moment, row.payload, a.cid, at);
      if (row.kind === 'moment') Object.assign(t.moments[a.moment], { status: 'done', done_by: uid, done_at: new Date(at).toISOString(), seq: r.seq });
      if (row.kind === 'cover') t.cover[row.payload.grp] = row.payload.to;
    }
    if (r.status === 'already_done') { const m = t.moments[a.moment]; Object.assign(r, { done_by: m.done_by, done_at: m.done_at, seq: m.seq, name: this.name(m.done_by) }); }
    if (r.status === 'superseded') Object.assign(r, { at: r.at ? new Date(r.at).toISOString() : null, name: this.name(r.by) });
    if (r.status === 'duplicate') { const prev = t.log.find((x) => x.client_action_id === a.cid); r.seq = prev.seq; }
    return { ok: true, result: r };
  }
  async handle(page, uid, method, args) {
    this.calls.push(method);
    const t = this.trial;
    switch (method) {
      case 'liveLoad': {
        if (!t || t.status !== 'running') return { ok: true, data: { me: uid, trial: null } };
        return { ok: true, data: { me: uid,
          trial: { id: t.id, household_id: HID, status: t.status, config: t.config, cover: Object.assign({}, t.cover), seq: t.seq, snapshot: t.snapshot, snapshot_seq: t.snapSeq, started_by: t.started_by },
          members: t.members.map((id) => ({ id, name: this.name(id), is_me: id === uid, owner: HOUSE.find((m) => m.user_id === id).role === 'owner' })),
          moments: Object.values(t.moments).map((m) => ({ id: m.id, status: m.status, done_by: m.done_by, done_at: m.done_at, seq: m.seq })),
          swaps: [], actions: this.actions(t.snapSeq) } };
      }
      case 'liveStart': {
        const [, config, moments, cover, , cid] = args;
        if (t && t.status === 'running') return this.err('trial_running');
        const members = HOUSE.map((m) => m.user_id), cov = {};
        for (const g of ['morning', 'day', 'evening', 'night']) cov[g] = members.includes(cover[g]) ? cover[g] : uid;
        this.trial = { id: 'c3300000-0000-0000-0000-00000000000' + (++this.trialN), config, cover: cov, members, seq: 0, log: [], status: 'running', snapshot: null, snapSeq: 0, started_by: uid, moments: {}, mg: this.MG.serverState(cov) };
        for (const m of moments) this.trial.moments[m.id] = { id: m.id, at: m.at, win: m.win, status: 'due', done_by: null, done_at: null, seq: null };
        this.append(uid, 'start', null, { days: config.days }, cid, Date.now());
        return { ok: true, trial_id: this.trial.id };
      }
      case 'liveAct': case 'liveReplay': {
        const [tid, a] = args;
        if (!t || t.id !== tid) return this.err('trial_not_found');
        const prev = t.log.find((x) => x.client_action_id === a.cid);
        if (prev && method === 'liveAct') return { ok: true, result: { status: 'duplicate', seq: prev.seq } };
        if (!prev && t.status !== 'running') return this.err('trial_ended');
        return method === 'liveAct' ? this.act(uid, a) : this.replay(uid, a);
      }
      case 'liveSince': {
        const [tid, after] = args; if (!t || t.id !== tid) return this.err('trial_not_found');
        return { ok: true, data: { status: t.status, seq: t.seq, cover: Object.assign({}, t.cover), swaps: [], actions: this.actions(after) } };
      }
      case 'liveSnapshot': {
        const [tid, seq, state] = args; if (!t || t.id !== tid) return this.err('trial_not_found');
        if (seq <= t.snapSeq || seq > t.seq) return { ok: true, stored: false };
        t.snapshot = state; t.snapSeq = seq; return { ok: true, stored: true };
      }
      case 'connect': {
        this.conns.set(page, { uid, hid: args[0], name: first(args[1] && args[1].name) });
        setTimeout(() => this.presence(), 20);
        return { ok: true };
      }
      case 'disconnect': this.conns.delete(page); setTimeout(() => this.presence(), 20); return { ok: true };
    }
    return this.err('unknown');
  }
}

/* ---------- The stand-in accounts service (replaces js/cloud.js) ---------- */
const STUB = `(function () {
  var subs = [], uid = window.__uid || null, ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var bus = function (m, a) { return navigator.onLine === false ? Promise.resolve({ ok: false, error: { code: "offline", message: "You seem to be offline." } }) : window.__bus(uid, m, a); };
  window.__liveH = null;
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: uid ? { id: uid } : null }); },
    user: function () { return uid ? { id: uid } : null; },
    onChange: function (f) { subs.push(f); return function () {}; },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "local", state: s }); },
    acceptInvite: function () { return ok({}); },
    listHousehold: function () { return ok({ household: { id: "${HID}", name: "Us", my_role: uid === "${ADA}" ? "owner" : "member",
      members: ${JSON.stringify(HOUSE)}.map(function (m) { return Object.assign({ is_me: m.user_id === uid }, m); }) } }); },
    liveLoad: function (h) { return bus("liveLoad", [h]); },
    liveStart: function () { return bus("liveStart", [].slice.call(arguments)); },
    liveAct: function () { return bus("liveAct", [].slice.call(arguments)); },
    liveReplay: function (t, a) { return bus("liveReplay", [t, Object.assign({ sent: Date.now() }, a)]); },
    liveSince: function () { return bus("liveSince", [].slice.call(arguments)); },
    liveSnapshot: function (t, s, st) { return bus("liveSnapshot", [t, s, JSON.parse(JSON.stringify(st))]); },
    liveConnect: function (h, meta, handlers) {
      return bus("connect", [h, meta]).then(function (r) {
        if (!r.ok) return r;
        window.__liveH = handlers; setTimeout(function () { handlers.status("live"); }, 10);
        return { ok: true, close: function () { window.__liveH = null; window.__bus(uid, "disconnect", []); }, retrack: function () {} };
      });
    },
    pushPrefs: function () { return ok({ prefs: null }); },
    pushSetPrefs: function () { return ok(); },
    pushSubscribe: function () { return ok({ id: "s1" }); },
    pushUnsubscribe: function () { return ok(); }
  };
})();`;
const config = (flags) => `window.TR_CONFIG = { supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "public", siteUrl: "", flags: Object.assign({ sim2: false }, ${JSON.stringify(flags)}) };`;

(async () => {
  const MG = await import(pathToFileURL(path.join(ROOT, 'js', 'app', 'features', 'offline', 'merge.js')).href);
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  let fake = new Fake(MG);
  const fetched = new Map();
  const phone = async (uid, flags, time, size) => {
    const ctx = await b.newContext({ viewport: size || { width: 400, height: 860 }, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    await ctx.addInitScript((u) => { window.__uid = u; }, uid);
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config(flags) }));
    await ctx.exposeBinding('__bus', (src, u, m, a) => fake.handle(src.page, u, m, a));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    const seen = []; fetched.set(p, seen);
    p.on('request', (r) => seen.push(r.url()));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + uid.slice(-1) + ' ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    if (time) await p.clock.install({ time: new Date(time) });
    return p;
  };
  const until = async (p, fn, arg, label) => { if (await waitUntil(p, fn, arg)) return true; errs.push('TIMEOUT ' + label); return false; };   /* tests/lib/until.js */
  const both = async (ps, ms) => { await Promise.all(ps.map((p) => p.clock.fastForward(ms))); await Promise.all(ps.map((p) => p.clock.runFor(1500))); };
  const decide = async (p) => { for (let i = 0; i < 6 && await p.locator('button[data-ev="0"]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); } };
  const mom = (p, k) => p.evaluate((k) => { const x = S.trial.live.moments.find((y) => y.k === k); return x && { id: x.id, st: x.st, who: x.who }; }, k);
  const off = async (p) => { fake.offline.add(p); await p.context().setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline'))); fake.presence(); };
  const on = async (p) => { fake.offline.delete(p); await p.context().setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); };
  const bar = (p) => p.locator('#oh-bar').innerText().catch(() => '');
  const status = (p) => p.locator('#oh-status').innerText().catch(() => '');
  const setCover = async (p, g, i) => { await p.evaluate(() => render()); await p.selectOption(`#view select[data-lhcover="${g}"]`, String(i)); };
  const tally = (p, k) => p.evaluate((k) => { const x = S.trial.live.moments.find((y) => y.k === k); return { who: x.who, st: x.st, feeds: S.trial.st.feeds, by: JSON.parse(JSON.stringify(S.trial.by)) }; }, k);
  const offlineFetched = (p) => fetched.get(p).filter((u) => /features\/offline\/|strings-offline/.test(u));
  /* Two phones sharing the hour-by-hour live trial from 07:58 on Monday 14 December 2026 (London time). */
  const pair = async (flags) => {
    fake.trial = null; fake.conns.clear(); fake.offline.clear();
    const ada = await phone(ADA, flags, '2026-12-14T07:58:00'), ben = await phone(BEN, flags, '2026-12-14T07:58:00');
    await ada.goto(URL + '#trial');
    await ada.click('button[data-pick="lab"]');
    await ada.click('button[data-mode="live"]');
    await until(ada, () => document.querySelector('#lh-panel [data-act="lhshareon"]'), null, 'share choice');
    await ada.click('button[data-act="tstart"]');
    await decide(ada);
    await until(ada, () => TR.LH.trial && TR.LH.snapSeq >= 1, null, 'Ada shares the trial');
    await ben.goto(URL + '#trial');
    await until(ben, () => document.querySelector('#lh-panel [data-act="lhjoin"]'), null, 'join card');
    await ben.click('button[data-act="lhjoin"]');
    await until(ben, () => TR.lhLinked() && TR.RT.status === 'live', null, 'Ben joins');
    await decide(ben);
    return { ada, ben };
  };

  /* 1. Flag off. */
  {
    const { ada, ben } = await pair({ liveHouseholds: true });
    check(await ada.evaluate(() => Object.values(TR.lhExt).every((v) => v === null || v === false) && !TR.FLAGS.offlineHouseholds), 'flag off: no offline hooks are set');
    check(offlineFetched(ada).length === 0 && offlineFetched(ben).length === 0, 'flag off: the offline module and its wording are never fetched', offlineFetched(ada));
    await both([ada, ben], '04:03:00'); await decide(ada); await decide(ben);
    await off(ben);
    const lunch = await mom(ben, 'lunch');
    await ben.click(`button[data-moment="${lunch.id}"]`);
    await ben.waitForTimeout(300);
    await ben.evaluate(() => render());
    check(await ben.locator('#oh-bar').count() === 0 && await ben.evaluate(() => TR.LH.queue.length) === 1, 'flag off: offline, the answer is queued as before, with no banner');
    check(await ben.locator('#view select[data-lhcover="evening"]').count() === 0 || await ben.locator('#view select[data-lhcover="evening"]').isDisabled(), 'flag off: the rota cannot be changed offline, as before');
    await on(ben);
    await until(ben, () => TR.LH.queue.length === 0, null, 'flag off sync');
    check(fake.calls.includes('liveAct') && !fake.calls.includes('liveReplay'), 'flag off: the queue is sent with live_act, as before');
    check(await ben.evaluate(() => localStorage.getItem('trialrun.offline.v1') === null && !TR.hasT('offline.bar.offline')), 'flag off: nothing stored for it and no wording loaded');
    await ada.context().close(); await ben.context().close();
    /* The flag on, but live households off: nothing to do, so nothing is fetched. */
    const solo = await phone(ADA, { offlineHouseholds: true, liveHouseholds: false });
    await solo.goto(URL + '#trial');
    await off(solo);
    check(offlineFetched(solo).length === 0 && await solo.locator('#oh-bar').count() === 0, 'with liveHouseholds off, the offline module is not fetched even with its flag on');
    await solo.context().close();
  }

  /* 2. Two phones offline in the same hour; Ben reconnects first. */
  const FLAGS = { liveHouseholds: true, offlineHouseholds: true };
  fake = new Fake(MG); fake.calls = [];
  let final1;
  {
    const { ada, ben } = await pair(FLAGS);
    check(offlineFetched(ada).some((u) => /features\/offline\/index\.js/.test(u)) && await ada.evaluate(() => typeof TR.lhExt.send === 'function'), 'flag on: the offline module loads and hooks into the shared trial');
    check(await ada.locator('#oh-bar').count() === 1 && (await status(ada)) === '', 'online with nothing waiting, the banner says nothing');
    /* Before anyone goes offline, Ada gives the evening to Ben. */
    await decide(ada);
    await setCover(ada, 'evening', 1);
    await until(ben, (b) => TR.LH.cover.evening === b, BEN, 'evening to Ben');
    await both([ada, ben], '04:03:00'); await decide(ada); await decide(ben);   // 12:01: lunch is open
    await off(ada); await off(ben);
    await until(ada, () => /You are offline/.test(document.querySelector('#oh-status').textContent), null, 'offline banner');
    check(/You are offline\. Carry on/.test(await status(ada)) && await ada.locator('#oh-status[role="status"]').count() === 1, 'offline: a banner says so, in a status region');
    const lunch = await mom(ada, 'lunch');
    check(lunch && lunch.st === 'due', 'lunch is open on both phones', lunch);
    /* Ada, offline: gives lunch at 12:01 and the evening to Cy. */
    await ada.click(`button[data-moment="${lunch.id}"]`);
    await setCover(ada, 'evening', 2);
    check(/2 actions waiting to sync/.test(await status(ada)), 'Ada\'s banner: 2 actions waiting to sync', await status(ada));
    check(await ada.evaluate((c) => TR.LH.cover.evening === c && S.trial.live.cover.evening === 2, CY), 'her rota change shows on her phone at once (and its reminders follow)');
    /* Ben, offline, two minutes later: gives lunch too, and hands his evening to Ada. */
    await ben.clock.runFor(120000); await decide(ben);
    await ben.click(`button[data-moment="${lunch.id}"]`);
    await setCover(ben, 'evening', 0);
    check(/2 actions waiting to sync/.test(await status(ben)), 'Ben\'s banner: 2 actions waiting to sync');
    check(await ben.evaluate(() => JSON.parse(localStorage.getItem('trialrun.live.v1')).queue.map((q) => q.kind + ':' + typeof q.at + ':' + /^[a-z]+-[a-z0-9]{14}$/.test(q.cid)).join()) === 'moment:number:true,cover:number:true',
      'the queue is kept in the phone\'s storage, each action with its own id and time');
    check((await mom(ada, 'lunch')).who === 0 && (await mom(ben, 'lunch')).who === 1, 'each phone counts lunch as its own while offline');
    /* Ben comes back first. */
    await ben.clock.runFor(60000);
    await on(ben);
    await until(ben, () => TR.LH.queue.length === 0 && /Synced/.test(document.querySelector('#oh-status').textContent), null, 'Ben synced');
    check(/Synced\. The 2 things you did offline are now shared/.test(await status(ben)), 'Ben\'s banner: synced', await status(ben));
    check(fake.calls.includes('liveReplay') && !fake.calls.includes('liveAct'), 'the queue is replayed with the phone\'s clock (live_replay)');
    check(fake.trial.cover.evening === ADA, 'Ben\'s rota change is applied for now (the server knows nothing of Ada\'s yet)');
    /* Then Ada. */
    await ada.clock.runFor(180000);
    await on(ada);
    await until(ada, () => TR.LH.queue.length === 0 && /Synced/.test(document.querySelector('#oh-status').textContent), null, 'Ada synced');
    await until(ben, (c) => TR.LH.cover.evening === c, CY, 'the rota settles on Ben\'s phone');
    await until(ben, (id) => S.trial.live.moments.find((x) => x.id === id).who === 0, lunch.id, 'lunch settles on Ben\'s phone');
    const lunchRows = fake.trial.log.filter((a) => a.moment_id === lunch.id);
    check(lunchRows.length === 2 && fake.trial.moments[lunch.id].done_by === ADA, 'the server recorded both lunches and counts it once, for Ada (the earlier)', lunchRows.map((r) => r.kind + ':' + r.actor.slice(-1)));
    const t = await Promise.all([ada, ben].map((p) => tally(p, 'lunch')));
    check(t[0].who === 0 && t[1].who === 0, 'both phones credit Ada with lunch', t);
    check(t[0].feeds === t[1].feeds && ((t[1].by[1] || {}).acts || 0) === ((t[0].by[1] || {}).acts || 0) && ((t[0].by[0] || {}).acts || 0) === ((t[1].by[0] || {}).acts || 0), 'and agree on who did what', t);
    check(fake.trial.cover.evening === CY && await ada.evaluate((c) => TR.LH.cover.evening === c && S.trial.live.cover.evening === 2, CY) && await ben.evaluate(() => S.trial.live.cover.evening === 2),
      'the evening goes to Cy on the server and both phones: Ada (the owner) moved it before Ben\'s change');
    await ben.evaluate(() => render());
    const nb = await bar(ben);
    check(/Lunch: Ada did it first, at 12:0\d, while their phone was offline\. It counts once, for Ada\. What you did is in the household's record too\./.test(nb), 'Ben is told plainly his lunch now counts for Ada', nb);
    check(/Evening: your change \(to Ada\) was undone\. Ada had changed it earlier, at 12:0\d, while offline, so Cy is on duty\./.test(nb), 'and that his rota change was undone, and why', nb);
    check(!/What happened to your changes/.test(await bar(ada)), 'Ada has nothing to be told');
    final1 = { lunch: t.map((x) => x.who), cover: fake.trial.cover.evening, rows: lunchRows.length };
    await ben.screenshot({ path: path.join(__dirname, 'shots', 'offline-households-ben.png') }).catch(() => {});

    /* 3. The same at dinner and the night, Ada reconnecting first. */
    await decide(ada); await decide(ben);
    await setCover(ada, 'night', 1);
    await until(ben, (b) => TR.LH.cover.night === b, BEN, 'night to Ben');
    await ada.clock.fastForward('04:56:00'); await ben.clock.fastForward('04:56:00');   // both about 17:01: dinner is open
    await ada.clock.runFor(1500); await ben.clock.runFor(1500);
    await decide(ada); await decide(ben);
    await off(ada); await off(ben);
    const dinner = await mom(ada, 'dinner');
    check(dinner && dinner.st === 'due', 'dinner is open', dinner);
    await ada.click(`button[data-moment="${dinner.id}"]`);
    await setCover(ada, 'night', 2);
    await ben.clock.runFor(120000); await decide(ben);
    await ben.click(`button[data-moment="${dinner.id}"]`);
    await setCover(ben, 'night', 0);
    await ada.clock.runFor(60000); await ben.clock.runFor(60000);
    await on(ada);
    await until(ada, () => TR.LH.queue.length === 0, null, 'Ada synced at dinner');
    await on(ben);
    await until(ben, () => TR.LH.queue.length === 0, null, 'Ben synced at dinner');
    await until(ben, (id) => S.trial.live.moments.find((x) => x.id === id).who === 0, dinner.id, 'dinner settles on Ben\'s phone');
    const kinds = fake.trial.log.filter((a) => a.moment_id === dinner.id || (a.payload && a.payload.grp === 'night' && a.actor === BEN)).map((a) => a.kind);
    check(kinds.join() === 'moment,moment_also,cover_superseded', 'Ben\'s answers are recorded as also done and superseded', kinds);
    const d = await Promise.all([ada, ben].map((p) => tally(p, 'dinner')));
    check(d[0].who === 0 && d[1].who === 0 && fake.trial.moments[dinner.id].done_by === ADA, 'dinner counts once, for Ada, on both phones', d);
    check(fake.trial.cover.night === CY && await ben.evaluate(() => S.trial.live.cover.night === 2), 'the night goes to Cy');
    await ben.evaluate(() => render());
    const nb2 = await bar(ben);
    check(/Dinner: Ada had already done it, at 17:0\d\. It counts once, for Ada\. What you did is in the household's record too\./.test(nb2), 'Ben is told his dinner was also done (counted once, for Ada)', nb2);
    check(/Night: your change \(to Ada\) did not stand\. Ada had already changed it, at 17:0\d, so Cy is on duty\./.test(nb2), 'and that his night change did not stand', nb2);
    check(/Ada: Dinner too \(counted once\)|Ben: Dinner too \(counted once\)/.test(await ben.locator('#lh-panel').innerText()), 'the household\'s "who did what" shows the second answer, counted once');
    check(final1.lunch.join() === d.map((x) => x.who).join() && final1.cover === fake.trial.cover.night && final1.rows === 2,
      'whichever phone came back first, the household ends the same way (the earlier answer counts, the owner\'s earlier rota change stands)', { final1, d, night: fake.trial.cover.night });

    /* 5. The notes: keyboard, focus, 320 px, reduced motion. */
    const before = await ben.locator('#oh-notes .oh-list [data-ohok]').count();
    await ben.locator('#oh-notes .oh-list [data-ohok]').first().focus();
    await ben.keyboard.press('Enter');
    check(await ben.locator('#oh-notes .oh-list [data-ohok]').count() === before - 1, '"Got it" by keyboard removes one note');
    check(await ben.evaluate(() => !!document.activeElement && document.activeElement.matches('#oh-notes [data-ohok]')), 'and focus moves to the next one');
    check(await ben.evaluate(() => JSON.parse(localStorage.getItem('trialrun.offline.v1')).notes.length) === before - 1, 'the notes are kept on the phone until dismissed');
    await ben.setViewportSize({ width: 320, height: 700 });
    await ben.emulateMedia({ reducedMotion: 'reduce' });
    await off(ben);
    check(await ben.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'at 320 px wide, the banner and notes fit');
    check(await ben.evaluate(() => getComputedStyle(document.querySelector('#oh-status')).animationName === 'none'), 'the banner does not move');
    await on(ben);
    await ben.click('#oh-notes [data-ohok="all"]').catch(async () => { await ben.locator('#oh-notes [data-ohok]').first().click(); });
    check(await ben.locator('#oh-notes .oh-list').count() === 0, 'Clear all leaves nothing');

    /* 4. The trial ends while Ben is offline: his queued answer is not lost silently. */
    await both([ada, ben], '00:29:00'); await decide(ada); await decide(ben);   // about 17:32: the trip after dinner
    await off(ben);
    const ad = await mom(ben, 'afterdinner');
    await ben.click(`button[data-moment="${ad.id}"]`);
    check(/1 action waiting to sync/.test(await status(ben)), 'Ben, offline, has 1 action waiting');
    await decide(ada);
    await ada.click('button[data-act="tend"]');
    await until(ada, () => S.trial.status === 'done', null, 'Ada ends');
    await on(ben);
    await until(ben, () => /could not be shared/.test((document.querySelector('#oh-notes') || {}).textContent || ''), null, 'dropped note');
    check(/1 thing you did offline could not be shared, because the shared trial had ended\./.test(await bar(ben)), 'Ben is told his queued answer could not be shared because the trial had ended', await bar(ben));
    check(await ben.evaluate(() => TR.LH.queue.length) === 0, 'and the queue is empty');
    await ada.context().close(); await ben.context().close();
  }

  await b.close(); web.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('offline households: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
