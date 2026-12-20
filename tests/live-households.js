/* Live households (liveHouseholds flag), with two phones (two browser contexts) and a stand-in for Supabase and
   Realtime: the accounts service (js/cloud.js) is replaced by a stub whose live calls go to a small fake server in
   this script. The fake applies actions with the same rules as live_act() in 0011_live_households.sql (one log per
   trial, in order; a moment counts once; a client action id is applied once) and pushes each new log row and the
   presence list to every connected phone, as Realtime would.
   Checks: flag off changes nothing; a member whose app is already open is offered a newly shared trial without
   reloading; two members see each other's actions; simultaneous answers are counted once;
   answers made offline are queued and synced later; swap requests; ending for everyone; and the fallback to the
   one-phone hand-over flow when Realtime is unavailable. Parts 1 to 3 are the hour-by-hour live trial, so they switch
   the realistic simulation off (sim2: false; it is on by default); part 4 is the simulation's live trial; part 5 is
   the kitten's live trial (cats flag). */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const HID = 'b2200000-0000-0000-0000-000000000001';
const ADA = 'a1100000-0000-0000-0000-00000000000a', BEN = 'a1100000-0000-0000-0000-00000000000b';
const HOUSE = [{ user_id: ADA, display_name: 'Ada Lovelace', role: 'owner' }, { user_id: BEN, display_name: 'Ben Smith', role: 'member' }];
const first = (s) => String(s || '').trim().split(/\s+/)[0];

/* ---------- The fake server ---------- */
class Fake {
  constructor() { this.realtime = true; this.trial = null; this.conns = new Map(); this.hold = null; this.trialN = 0; this.loads = []; }
  err(code) { return { ok: false, error: { code, message: code } }; }
  name(uid) { const m = HOUSE.find((x) => x.user_id === uid); return m ? first(m.display_name) : null; }
  actions(after) { return this.trial ? this.trial.log.filter((a) => a.seq > after).map((a) => Object.assign({}, a)) : []; }
  append(uid, kind, moment, payload, cid, at) {
    const t = this.trial, a = { seq: ++t.seq, actor: uid, kind, moment_id: moment || null, payload: payload || {}, occurred_at: new Date(at).toISOString(), created_at: new Date(at).toISOString(), client_action_id: cid };
    t.log.push(a);
    if (this.miss === kind) return a.seq;   // a row Realtime did not deliver (the phone's poll must find the trial)
    setTimeout(() => this.broadcast(a), 5);
    return a.seq;
  }
  broadcast(a) { for (const [page, c] of this.conns) if (c.hid === HID) page.evaluate((x) => window.__liveH && window.__liveH.action(x), a).catch(() => {}); }
  presence() {
    const list = [...this.conns.values()].map((c) => ({ uid: c.uid, name: c.name }));
    for (const page of this.conns.keys()) page.evaluate((x) => window.__liveH && window.__liveH.presence(x), list).catch(() => {});
  }
  async handle(page, uid, method, args) {
    if (method === 'liveAct' && this.hold) await this.hold.promise;
    const t = this.trial;
    switch (method) {
      case 'liveLoad': {
        this.loads.push(uid);
        if (!t || t.status !== 'running') return { ok: true, data: { me: uid, trial: null } };
        if (!t.members.includes(uid)) t.members.push(uid);
        return { ok: true, data: { me: uid,
          trial: { id: t.id, household_id: HID, status: t.status, config: t.config, cover: Object.assign({}, t.cover), seq: t.seq, snapshot: t.snapshot, snapshot_seq: t.snapSeq, started_by: t.started_by },
          members: t.members.map((id) => ({ id, name: this.name(id), is_me: id === uid, owner: HOUSE.find((m) => m.user_id === id).role === 'owner' })),
          moments: Object.values(t.moments).map((m) => ({ id: m.id, status: m.status, done_by: m.done_by, done_at: m.done_at, seq: m.seq })),
          swaps: t.swaps.filter((s) => s.status === 'open').map((s) => ({ id: s.id, grp: s.grp, from: s.from, to: s.to })),
          actions: this.actions(t.snapSeq) } };
      }
      case 'liveStart': {
        const [hid, config, moments, cover, clientId, cid] = args;
        if (t && t.status === 'running') return this.err('trial_running');
        const members = HOUSE.map((m) => m.user_id), cov = {};
        for (const g of ['morning', 'day', 'evening', 'night']) cov[g] = members.includes(cover[g]) ? cover[g] : uid;
        this.trial = { id: 'c3300000-0000-0000-0000-00000000000' + (++this.trialN), config, cover: cov, members, seq: 0, log: [], swaps: [], status: 'running', snapshot: null, snapSeq: 0, started_by: uid, moments: {} };
        for (const m of moments) this.trial.moments[m.id] = { id: m.id, at: m.at, win: m.win, status: 'due', done_by: null, done_at: null, seq: null };
        this.append(uid, 'start', null, { days: config.days }, cid, Date.now());
        return { ok: true, trial_id: this.trial.id };
      }
      case 'liveAct': {
        const [tid, a] = args;
        if (!t || t.id !== tid) return this.err('trial_not_found');
        const prev = t.log.find((x) => x.client_action_id === a.cid);
        if (prev) return { ok: true, result: { status: 'duplicate', seq: prev.seq } };
        if (t.status !== 'running') return this.err('trial_ended');
        const p = a.payload || {}, owner = uid === ADA || uid === t.started_by;
        if (a.kind === 'moment') {
          const m = t.moments[a.moment]; if (!m) return this.err('moment_not_found');
          if (m.status === 'done') return { ok: true, result: { status: 'already_done', done_by: m.done_by, done_at: m.done_at, seq: m.seq, name: this.name(m.done_by) } };
          if (a.at < m.at - 120000 || a.at > m.at + m.win * 60000 + 120000) return this.err('window_closed');
          const seq = this.append(uid, 'moment', m.id, { opt: p.opt || 0 }, a.cid, a.at);
          Object.assign(m, { status: 'done', done_by: uid, done_at: new Date(a.at).toISOString(), seq });
          return { ok: true, result: { status: 'applied', seq } };
        }
        if (a.kind === 'swap_request') {
          if (t.cover[p.grp] !== uid) return this.err('not_allowed');
          const sw = { id: 'd4400000-0000-0000-0000-00000000000' + (t.swaps.length + 1), grp: p.grp, from: uid, to: p.to || null, status: 'open' };
          t.swaps.push(sw);
          return { ok: true, result: { status: 'applied', seq: this.append(uid, 'swap_request', null, { swap: sw.id, grp: p.grp, to: p.to || null }, a.cid, a.at), swap: sw.id } };
        }
        if (a.kind === 'swap_answer') {
          const sw = t.swaps.find((s) => s.id === p.swap && s.status === 'open'); if (!sw) return this.err('swap_not_found');
          if (sw.from === uid) return this.err('not_allowed');
          sw.status = p.accept ? 'accepted' : 'declined'; if (p.accept) t.cover[sw.grp] = uid;
          return { ok: true, result: { status: 'applied', seq: this.append(uid, 'swap_answer', null, { swap: sw.id, grp: sw.grp, accept: !!p.accept, from: sw.from }, a.cid, a.at) } };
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
      case 'liveSince': {
        const [tid, after] = args; if (!t || t.id !== tid) return this.err('trial_not_found');
        return { ok: true, data: { status: t.status, seq: t.seq, cover: Object.assign({}, t.cover), swaps: t.swaps.filter((s) => s.status === 'open').map((s) => ({ id: s.id, grp: s.grp, from: s.from, to: s.to })), actions: this.actions(after) } };
      }
      case 'liveSnapshot': {
        const [tid, seq, state] = args; if (!t || t.id !== tid) return this.err('trial_not_found');
        if (seq <= t.snapSeq || seq > t.seq) return { ok: true, stored: false };
        t.snapshot = state; t.snapSeq = seq; return { ok: true, stored: true };
      }
      case 'connect': {
        if (!this.realtime) return this.err('realtime_unavailable');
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
    liveSince: function () { return bus("liveSince", [].slice.call(arguments)); },
    liveSnapshot: function (t, s, st) { return bus("liveSnapshot", [t, s, JSON.parse(JSON.stringify(st))]); },
    liveConnect: function (h, meta, handlers) {
      return bus("connect", [h, meta]).then(function (r) {
        if (!r.ok) return r;
        window.__liveH = handlers; setTimeout(function () { handlers.status("live"); }, 10);
        /* As Supabase's removeChannel: the closed channel's own handlers hear "closed" once the server has let it go. */
        return { ok: true, close: function () { window.__liveH = null; window.__bus(uid, "disconnect", []); setTimeout(function () { handlers.status("closed"); }, 30); }, retrack: function () {} };
      });
    },
    pushPrefs: function () { return ok({ prefs: null }); },
    pushSetPrefs: function () { return ok(); },
    pushSubscribe: function () { return ok({ id: "s1" }); },
    pushUnsubscribe: function () { return ok(); }
  };
})();`;
const config = (live, more) => `window.TR_CONFIG = { supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "public", siteUrl: "", flags: Object.assign({ liveHouseholds: ${live}, sim2: false }, ${JSON.stringify(more || {})}) };`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const fake = new Fake();
  const phone = async (uid, live, time, more) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    await ctx.addInitScript((u) => { window.__uid = u; }, uid);
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config(live, more) }));
    await ctx.exposeBinding('__bus', (src, u, m, a) => fake.handle(src.page, u, m, a));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + uid.slice(-1) + ' ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    if (time) await p.clock.install({ time: new Date(time) });
    return p;
  };
  const until = async (p, fn, arg, label) => { if (await waitUntil(p, fn, arg)) return true; errs.push('TIMEOUT ' + label); return false; };   /* tests/lib/until.js */
  const both = async (ps, ms) => { await Promise.all(ps.map((p) => p.clock.fastForward(ms))); await Promise.all(ps.map((p) => p.clock.runFor(1500))); };
  /* Decisions from the quick trial wait for whoever looks next (features/trial/live.js): answer them to carry on. */
  const decide = async (p) => { for (let i = 0; i < 6 && await p.locator('button[data-ev="0"]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); } };
  const mom = (p, k) => p.evaluate((k) => { const x = S.trial.live.moments.find((y) => y.k === k); return x && { id: x.id, st: x.st, who: x.who }; }, k);

  /* 1. Flag off: accounts on and in a household, but nothing changes. */
  {
    const p = await phone(ADA, false, '2026-12-14T10:00:00'); // a fixed time: the rota shown depends on the hour
    const fetched = []; p.on('request', (r) => fetched.push(r.url()));
    await p.goto(URL + '#trial');
    await p.click('button[data-pick="lab"]');
    await p.click('button[data-act="careradd"]'); await p.fill('input[data-carer="0"]', 'Sam'); await p.fill('input[data-carer="1"]', 'Alex');
    await p.click('button[data-mode="live"]');
    await p.waitForTimeout(400);
    check(await p.locator('#lh-panel').count() === 0, 'flag off: no household panel on the trial set-up');
    await p.click('button[data-act="tstart"]');
    await p.waitForTimeout(400);
    await decide(p); // a quick-trial decision can be waiting, depending on the hour; the rota shows once it is answered
    { const n = await p.locator('#view select[data-cover]').count(); check(await p.locator('#lh-panel').count() === 0 && n === 4, 'flag off: the live trial screen is as before (own rota selectors, no panel)', { n, view: (await p.locator('#view').innerText()).slice(0, 300) }); }
    /* live/sync.js loads only with the flag (main.js later(...)), or with the simulation, which is off here (sim2 false) */
    check(await p.evaluate(() => TR.liveExt.actor === null && TR.liveExt.told.length === 0 && TR.LH_ON === undefined) && !fetched.some((u) => /\/features\/live\/sync\.js$/.test(u)), 'flag off: nothing hooks into the live trial (live/sync.js not even fetched)');
    await p.evaluate(() => go('me'));
    check(await p.locator('#lh-push').count() === 0, 'flag off: no reminders card in Me');
    check(await p.evaluate(() => localStorage.getItem('trialrun.live.v1') === null && !TR.hasT('live.panel.title')), 'flag off: nothing stored and no live wording loaded');
    check(fake.conns.size === 0 && !fake.trial, 'flag off: the server is never contacted');
    await p.context().close();
  }
  {
    /* The same with the simulation (sim2 on, the default): no panel on its live set-up either. */
    const p = await phone(ADA, false, '2026-12-14T10:00:00', { sim2: true });
    const fetched = []; p.on('request', (r) => fetched.push(r.url()));
    await p.goto(URL + '#trial');
    await p.click('button[data-pick="lab"]').catch(() => {});
    await p.waitForSelector('[data-sim="start"]');
    await p.click('[data-sim-mode="live"]'); await p.waitForTimeout(400);
    /* the simulation imports live/sync.js (simui/share.js): it comes with it, after the first screen, and does nothing */
    check(await p.locator('#lh-panel').count() === 0 && await p.evaluate(() => TR.LH_ON !== true && TR.liveExt.actor === null && TR.liveExt.told.length === 0) && fetched.some((u) => /\/features\/live\/sync\.js$/.test(u)), 'flag off, with the simulation: no household panel on its live set-up (live/sync.js loaded with the simulation, doing nothing)');
    check(fake.conns.size === 0 && !fake.trial, 'flag off, with the simulation: the server is never contacted');
    await p.context().close();
  }

  /* 2. Two phones share one live trial. Monday 14 December 2026, 07:58 London time. */
  const ada = await phone(ADA, true, '2026-12-14T07:58:00'), ben = await phone(BEN, true, '2026-12-14T07:58:00');
  /* Ben's app is already open on the Trial screen, connected to the household, before Ada shares anything. */
  await ben.goto(URL + '#trial');
  await until(ben, () => TR.RT.status === 'live', null, 'Ben connected before sharing');
  check(await ben.locator('#lh-panel [data-act="lhjoin"]').count() === 0, 'before anything is shared, Ben is not offered a trial to join');
  const benLoads = () => fake.loads.filter((u) => u === BEN).length, loadsBefore = benLoads();
  await ada.goto(URL + '#trial');
  await ada.click('button[data-pick="lab"]');
  await ada.click('button[data-mode="live"]');
  await until(ada, () => document.querySelector('#lh-panel [data-act="lhshareon"]'), null, 'share choice on the set-up screen');
  check(/Ada, Ben/.test(await ada.locator('#lh-panel').innerText()), 'the set-up screen says who the trial will be shared with (first names)');
  await ada.click('button[data-act="tstart"]');
  await decide(ada);
  await until(ada, () => TR.LH.trial && TR.LH.snapSeq >= 1, null, 'Ada shares the trial');
  check(fake.trial && fake.trial.snapshot && fake.trial.log[0].kind === 'start', 'starting a live trial shares it, with a snapshot for the next phone');
  check(await ada.evaluate(() => JSON.stringify(S.house.people)) === '["Ada","Ben"]', 'the people on the phone become the household, by first name');
  /* No reload: the trial's first log row reaches Ben's open app over Realtime, and it loads the household again. */
  await until(ben, () => document.querySelector('#lh-panel [data-act="lhjoin"]'), null, 'join card');
  check(/Ada started it/.test(await ben.locator('#lh-panel').innerText()), 'Ben, whose app was already open, is offered the household\'s running trial without reloading');
  check(benLoads() > loadsBefore && benLoads() - loadsBefore <= 2, 'the open app loads the household once more to find it (not in a loop)', { before: loadsBefore, after: benLoads() });
  /* Joining replaces Ben's connection. The replaced channel's late "closed" (and its connect timeout) must not touch the
     new one: Ben's panel never says "Live sharing is not available" on the way (features/live/sync.js lhConnect). */
  await ben.evaluate(() => { const RT = TR.RT; let v = RT.status; window.__st = []; Object.defineProperty(RT, 'status', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x; window.__st.push(x); } }); });
  await ben.click('button[data-act="lhjoin"]');
  await until(ben, () => TR.lhLinked() && TR.RT.status === 'live', null, 'Ben joins');
  await ben.waitForTimeout(400);
  { const st = await ben.evaluate(() => ({ seen: window.__st, now: TR.RT.status, fallback: /Live sharing is not available/.test(document.body.innerText) }));
    check(st.now === 'live' && !st.seen.some((x) => x === 'offline' || x === 'fallback') && !st.fallback, 'joining replaces the connection without a moment of "Live sharing is not available" (the replaced channel\'s late "closed" is ignored)', st); }
  await decide(ben);
  const same = await Promise.all([ada, ben].map((p) => p.evaluate(() => ({ id: S.trial.live.id, n: S.trial.live.moments.length, breed: S.breed, people: S.house.people }))));
  check(same[0].id === same[1].id && same[0].n === same[1].n && same[1].breed === 'lab' && same[1].people.join() === 'Ada,Ben', 'both phones have the same puppy, moments and people', same);
  await until(ada, () => /Online now: (You, Ben|Ben, You)/.test((document.querySelector('#lh-panel') || {}).innerText || ''), null, 'presence on Ada\'s phone');
  check(true, 'Ada sees that Ben is online');
  check(/On duty now: You/.test(await ada.locator('#lh-panel').innerText()), 'the panel says whose duty it is now');

  /* Ada answers the 08:00 toilet trip: Ben's phone shows it, by Ada. */
  await both([ada, ben], '00:03:00');
  await decide(ada); await decide(ben);
  const ab = await mom(ada, 'afterbreakfast');
  check(ab && ab.st === 'due', 'the 08:00 trip is open on Ada\'s phone', ab);
  await ada.click(`button[data-moment="${ab.id}"]`);
  await until(ben, (id) => S.trial.live.moments.find((x) => x.id === id).st === 'done', ab.id, 'Ben sees Ada\'s answer');
  const benAb = await mom(ben, 'afterbreakfast');
  check(benAb.st === 'done' && benAb.who === 0, 'Ada\'s answer appears on Ben\'s phone, credited to Ada', benAb);
  await ben.evaluate(() => render());
  check(/Ada: After breakfast|Ada: .*toilet/i.test(await ben.locator('#lh-panel').innerText()), 'and in Ben\'s "who did what"');

  /* Both answer lunch at the same moment: it counts once. */
  await both([ada, ben], '04:00:00');
  await decide(ada); await decide(ben);
  const lunch = await mom(ada, 'lunch');
  check(lunch && lunch.st === 'due', 'lunch is open on both phones', lunch);
  let release; fake.hold = { promise: new Promise((r) => { release = r; }) };
  await ada.click(`button[data-moment="${lunch.id}"]`);
  await ben.click(`button[data-moment="${lunch.id}"]`);
  await ada.waitForTimeout(200);
  check((await mom(ben, 'lunch')).who === 1, 'before the server answers, Ben\'s phone counts lunch as his');
  fake.hold = null; release();
  await until(ben, (id) => S.trial.live.moments.find((x) => x.id === id).who === 0 && TR.LH.queue.length === 0, lunch.id, 'Ben\'s lunch settled');
  check(fake.trial.log.filter((a) => a.moment_id === lunch.id).length === 1, 'the server logged one lunch, not two');
  const tally = await Promise.all([ada, ben].map((p) => p.evaluate(() => ({ feeds: S.trial.st.feeds, ada: (S.trial.by[0] || {}).acts || 0, ben: (S.trial.by[1] || {}).acts || 0, food: S.trial.m.food }))));
  check(tally[0].feeds === 1 && tally[1].feeds === 1, 'each phone fed the puppy once', tally);
  check(tally[0].ada === 2 && tally[1].ada === 2 && tally[0].ben === 0 && tally[1].ben === 0, 'both phones credit Ada with both, and Ben with none', tally);
  check(/got there first|had already done it/.test(await ben.evaluate(() => TR.RT.msg + ' ' + S.trial.log.join(' '))), 'Ben is told Ada got there first');

  /* Ben answers the 12:30 trip while offline: queued, then synced. */
  await ben.context().setOffline(true);
  await both([ada, ben], '00:30:00');
  await decide(ada); await decide(ben);
  const al = await mom(ben, 'afterlunch');
  await ben.click(`button[data-moment="${al.id}"]`);
  await ben.waitForTimeout(300);
  check(await ben.evaluate(() => TR.LH.queue.length) === 1, 'offline, Ben\'s answer waits in the queue');
  check(/Waiting to sync: 1/.test(await ben.locator('#lh-panel').innerText()), 'and the panel says so');
  check((await mom(ada, 'afterlunch')).st === 'due', 'Ada does not see it yet');
  await ben.clock.runFor(60000);
  await ben.context().setOffline(false);
  await ben.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(ada, (id) => S.trial.live.moments.find((x) => x.id === id).st === 'done', al.id, 'queued answer reaches Ada');
  const adaAl = await mom(ada, 'afterlunch');
  check(adaAl.st === 'done' && adaAl.who === 1, 'once back online, the queued answer syncs and counts for Ben', adaAl);
  check(await ben.evaluate(() => TR.LH.queue.length) === 0 && fake.trial.log.filter((a) => a.moment_id === al.id).length === 1, 'the queue is empty and the server has it once');

  /* Swap: Ada asks for someone to take nights, Ben says yes. */
  await decide(ada); await decide(ben);
  await ada.click('button[data-lhswap="night"]');
  await until(ben, () => document.querySelector('#lh-panel [data-lhans][data-yes="1"]'), null, 'swap request on Ben\'s phone');
  check(/Ada asked if you can take this/.test(await ben.locator('#lh-panel').innerText()), 'Ben sees Ada\'s swap request');
  /* The swap note sits on its own line under the row's label, never on top of it or of its buttons (it overlapped at
     phone width: www/css/trial.css .mlist .acts). 320, 390 and 1280 px, light and dark, with the English wording and
     the longer German and Welsh drafts put in place of it. */
  {
    const LANGS = ['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-live.json'), 'utf8'))]);
    /* Puts the row's wording in this language in place (the layout is what is checked here), then measures it. */
    const layout = (p, w, s, who) => p.evaluate(({ w, s, who }) => {
      const li = [...document.querySelectorAll('#lh-panel .mlist li')].find((x) => x.querySelector('[data-lhcancel],[data-lhans]'));
      if (!li) return { missing: true };
      const lb = li.querySelector('.lb'), bs = li.querySelectorAll('button');
      lb.lastChild.textContent = ' · ' + (who === 'Ada' ? s['live.you'] : 'Ada');
      li.querySelector('.small').textContent = who === 'Ada' ? s['live.rota.asked'] : s['live.rota.can_you'].replace('{name}', 'Ada');
      if (who === 'Ada') bs[0].textContent = s['live.rota.take_back']; else { bs[0].textContent = s['live.rota.yes']; bs[1].textContent = s['live.rota.no']; }
      const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
      const parts = [lb, ...li.querySelectorAll('.small, button')].map(box);
      const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
      const bad = [];
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b, j) => { if (hit(a, b)) bad.push([i, i + j + 1]); }));
      const row = box(li);
      return { bad, under: parts[1].t >= parts[0].b, fits: [lb, ...li.querySelectorAll('.small, button')].every((e) => e.scrollWidth <= e.clientWidth + 1), inside: parts.every((x) => x.l >= row.l && x.r <= row.r) && document.documentElement.scrollWidth <= w, parts };
    }, { w, s, who });
    const fails = [];
    for (const [p, who] of [[ada, 'Ada'], [ben, 'Ben']]) {
      for (const w of [320, 390, 1280]) for (const scheme of ['light', 'dark']) {
        await p.setViewportSize({ width: w, height: 860 }); await p.emulateMedia({ colorScheme: scheme });
        for (const [l, s] of LANGS) {
          const r = await layout(p, w, s, who);
          if ((w === 390 && scheme === 'light' && l === 'en') || (w === 320 && scheme === 'dark' && l === 'cy')) await p.locator('#lh-panel .mlist').screenshot({ path: path.join(__dirname, 'shots', `live-households-swap-${who.toLowerCase()}-${w}-${l}.png`) }).catch(() => {});
          if (r.missing || r.bad.length || !r.under || !r.fits || !r.inside) fails.push({ who, w, scheme, l, r });
        }
      }
      await p.evaluate(() => render());
      await p.setViewportSize({ width: 400, height: 860 }); await p.emulateMedia({ colorScheme: 'light' });
    }
    check(!fails.length, 'the swap note sits on its own line under the row\'s label, overlapping nothing (320, 390, 1280 px; light, dark; en, de, cy wording)', { n: fails.length, first: fails.slice(0, 2) });
  }
  await ben.click('#lh-panel [data-lhans][data-yes="1"]');
  await until(ada, () => S.trial.live.cover.night === 1, null, 'swap reaches Ada');
  check(await ben.evaluate(() => S.trial.live.cover.night) === 1 && fake.trial.cover.night === BEN, 'Ben now covers nights on both phones and on the server');
  check(await ben.locator('#view select[data-lhcover="night"]').count() === 1 && await ben.locator('#view select[data-cover]').count() === 0, 'the rota selectors go through the server while shared');

  /* Ada ends it for everyone. */
  await decide(ada);
  await ada.click('button[data-act="tend"]');
  await until(ben, () => S.trial.status === 'done', null, 'end reaches Ben');
  check(await ben.evaluate(() => S.trial.status) === 'done' && fake.trial.status === 'ended', 'ending the trial on Ada\'s phone ends it on Ben\'s');
  await ben.screenshot({ path: path.join(__dirname, 'shots', 'live-households-ben.png') }).catch(() => {});
  await ada.context().close(); await ben.context().close();
  fake.conns.clear();

  /* 3. Realtime unavailable: the one-phone hand-over flow, as before. */
  fake.realtime = false; fake.trial = null;
  const solo = await phone(ADA, true);
  await solo.goto(URL + '#trial');
  await solo.click('button[data-pick="lab"]');
  await solo.click('button[data-act="careradd"]'); await solo.fill('input[data-carer="0"]', 'Ada'); await solo.fill('input[data-carer="1"]', 'Ben');
  await until(solo, () => TR.RT.status === 'fallback', null, 'fallback status');
  await solo.evaluate(() => render());
  check(/Live sharing is not available right now/.test(await solo.locator('#lh-panel').innerText()), 'the panel says live sharing is not available');
  check(/hand-over link/.test(await solo.locator('#lh-panel').innerText()), 'with the hour-by-hour trial, it suggests a hand-over link');
  await solo.click('button[data-act="tstart"]');
  await solo.waitForSelector('button[data-handto="1"]');
  check(!(await solo.evaluate(() => TR.LH.trial)), 'nothing is shared');
  await solo.click('button[data-handto="1"]');
  await solo.waitForSelector('#hand-link');
  const link = await solo.inputValue('#hand-link');
  check(/#take=/.test(link), 'the hand-over link still works');
  const other = await phone(BEN, true);
  await other.goto(link);
  await other.waitForSelector('button[data-act="take"]');
  await other.click('button[data-act="take"]');
  check(await other.evaluate(() => S.trial.status === 'running' && S.house.duty === 1), 'and the other phone takes the puppy over');
  const wide = await solo.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!wide, 'nothing runs off the side of the screen');
  await solo.context().close(); await other.context().close();

  {
    /* The same with the simulation, which has no hand-over link: the panel does not suggest one. */
    const sp = await phone(ADA, true, null, { sim2: true });
    await sp.goto(URL + '#trial');
    await sp.click('button[data-pick="lab"]').catch(() => {});
    await sp.waitForSelector('[data-sim="start"]');
    await until(sp, () => TR.RT.status === 'fallback', null, 'sim: fallback status');
    await sp.evaluate(() => render());
    const txt = await sp.locator('#lh-panel').innerText().catch(() => '');
    check(/Live sharing is not available right now/.test(txt) && /take turns/.test(txt) && !/hand-over/i.test(txt), 'with the simulation, the fallback panel does not suggest a hand-over link', txt);
    await sp.context().close();
  }

  /* 4. The realistic simulation (sim2): two phones share its live trial. Monday 14 December 2026, 07:58 London time. */
  fake.realtime = true; fake.trial = null; fake.conns.clear();
  {
    const SIM = { sim2: true };
    const sa = await phone(ADA, true, '2026-12-14T07:58:00', SIM), sb = await phone(BEN, true, '2026-12-14T07:58:00', SIM);
    /* Ben's app is open first, and the trial's first row never reaches it: it finds the trial by looking again. */
    await sb.goto(URL + '#trial');
    await until(sb, () => TR.RT.status === 'live', null, 'sim: Ben connected before sharing');
    fake.miss = 'start';
    await sa.goto(URL + '#trial');
    await sa.click('button[data-pick="lab"]').catch(() => {});
    await sa.waitForSelector('[data-sim="start"]');
    await sa.click('[data-sim-mode="live"]'); await sa.click('[data-sim-days="3"]').catch(() => {});
    await until(sa, () => document.querySelector('#lh-panel [data-act="lhshareon"]'), null, 'sim: share choice on the set-up screen');
    check(/Ada, Ben/.test(await sa.locator('#lh-panel').innerText()), 'sim2: the simulation set-up screen offers to share the live trial');
    await sa.click('#lh-panel [data-act="lhshareon"]');
    await sa.click('[data-sim="start"]'); await sa.waitForSelector('#sim-bar');
    await until(sa, () => TR.LH.trial && TR.LH.snapSeq >= 1, null, 'sim: Ada shares the trial');
    const sent = fake.trial ? { snap: !!(fake.trial.snapshot && fake.trial.snapshot.sim && fake.trial.snapshot.sim.save), size: JSON.stringify(fake.trial.snapshot || {}).length,
      n: Object.keys(fake.trial.moments).length, night: Object.keys(fake.trial.moments).some((id) => /-night\d+$/.test(id)), ok: Object.keys(fake.trial.moments).every((id) => /^\d{4}-\d{2}-\d{2}-[a-z0-9]{1,20}$/.test(id)), breed: fake.trial.config.breed } : null;
    check(sent && sent.snap && sent.n > 10 && sent.night && sent.ok && sent.size < 300000 && sent.breed === 'lab', 'sim2: sharing sends the simulation\'s moments (with expected night wakings) and a snapshot under 300 KB', sent);
    /* Any member can store any snapshot: markup in it must not reach the next phone. */
    fake.trial.snapshot.sim.live.answered.push({ k: '<img src=x onerror=alert(1)>', t: 0, who: 0, id: 'x"><b>' });
    fake.miss = null;
    await sb.waitForTimeout(300);
    check(await sb.locator('#lh-panel [data-act="lhjoin"]').count() === 0, 'sim2: with the first row missed, Ben does not know yet');
    await both([sa, sb], '00:00:35');
    check(await until(sb, () => document.querySelector('#lh-panel [data-act="lhjoin"]'), null, 'sim: join card'), 'sim2: the open Trial screen looks again within a minute and offers the trial');
    await sb.click('button[data-act="lhjoin"]');
    await until(sb, () => TR.lhLinked() && TR.RT.status === 'live' && S.sim && S.sim.phase === 'play', null, 'sim: Ben joins');
    const pair = await Promise.all([sa, sb].map((p) => p.evaluate(() => ({ seed: S.sim.seed, start: S.sim.live.startedAt, lid: TR.LH.lid, mode: S.sim.mode }))));
    check(pair[0].seed === pair[1].seed && pair[0].start === pair[1].start && pair[1].mode === 'live', 'sim2: both phones run the same simulated puppy from the same start', pair);
    check(await sb.evaluate(() => !/[<>]/.test(JSON.stringify(S.sim.live.answered)) && !/[<>]/.test(JSON.stringify(S.sim.save))), 'sim2: the joined snapshot is cleaned of markup');
    /* 08:00 breakfast or toilet trip opens: Ada answers it, Ben's phone follows. */
    await both([sa, sb], '00:05:00');
    await sa.evaluate(() => render());
    const btn = sa.locator('[data-sim-moment]').first();
    const k = (await btn.count()) ? await btn.getAttribute('data-sim-moment') : null;
    check(!!k, 'sim2: a moment is open on Ada\'s phone with a "Do it now" button');
    if (k) {
      await btn.click();
      const id = await sa.evaluate((k) => { const a = S.sim.live.answered.find((x) => x.k === k); return a && a.id; }, k);
      await until(sb, (id) => S.sim.live.answered.some((a) => a.id === id), id, 'sim: Ben sees Ada\'s answer');
      const got = await sb.evaluate((id) => S.sim.live.answered.find((a) => a.id === id), id);
      check(got && got.who === 0 && fake.trial.log.filter((a) => a.moment_id === id).length === 1, 'sim2: Ada\'s answer reaches Ben\'s phone, credited to Ada, logged once on the server', got);
    }
    check(await sa.evaluate(() => TR.simReminderList().length > 0), 'sim2: the shared trial still has reminders from the simulation\'s moments');
    await sa.click('[data-sim="endLive"]');
    await until(sb, () => S.sim.phase === 'result', null, 'sim: end reaches Ben');
    check(await sb.evaluate(() => S.sim.phase) === 'result' && fake.trial.status === 'ended', 'sim2: ending on Ada\'s phone ends the simulation on Ben\'s');
    await sa.context().close(); await sb.context().close();
    fake.conns.clear(); fake.trial = null;
  }

  /* 5. The kitten course: two phones share the kitten's live trial (features/cats/share.js). Monday 14 December
     2026, 07:58 London time: the morning litter check opens at 08:15. */
  fake.realtime = true; fake.trial = null; fake.conns.clear();
  {
    const KIT = { cats: true };
    const kitSave = (name) => ({ v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name, look: 1 } });
    const kphone = async (uid, save) => { const p = await phone(uid, true, '2026-12-14T07:58:00', KIT); await p.addInitScript((s) => { if (!localStorage.getItem('trialrun.v1')) localStorage.setItem('trialrun.v1', JSON.stringify(s)); }, save); return p; };
    const ka = await kphone(ADA, kitSave('Mog'));
    await ka.goto(URL + '#trial');
    await ka.click('button[data-mode="live"]');
    await until(ka, () => document.querySelector('#lh-panel [data-act="lhshareon"]'), null, 'kitten: share choice on the set-up screen');
    const setup = await ka.locator('#lh-panel').innerText();
    check(/Ada, Ben/.test(setup) && /same kitten/.test(setup) && !/puppy/i.test(setup), 'kitten: the set-up screen offers to share the kitten\'s live trial, in kitten wording', setup);
    await ka.click('#lh-panel [data-act="lhshareon"]');
    await ka.click('button[data-act="tstart"]');
    await until(ka, () => TR.LH.trial && TR.LH.snapSeq >= 1, null, 'kitten: Ada shares the trial');
    const sent = fake.trial ? { species: fake.trial.config.species, kinds: [...new Set(Object.values(fake.trial.moments).map((m) => m.id.replace(/^\d{4}-\d{2}-\d{2}-/, '')))], ok: Object.keys(fake.trial.moments).every((id) => /^\d{4}-\d{2}-\d{2}-[a-z0-9]{1,20}$/.test(id)), snap: !!(fake.trial.snapshot && fake.trial.snapshot.kitten) } : null;
    check(sent && sent.species === 'cat' && sent.ok && sent.snap && ['litter1', 'play1', 'vet', 'zoomies'].every((k) => sent.kinds.includes(k)), 'kitten: sharing sends the kitten routine (litter, play, vet, zoomies, dated ids), the species and a snapshot', sent);
    check(await ka.evaluate(() => JSON.stringify(S.house.people)) === '["Ada","Ben"]', 'kitten: the household becomes the people looking after the kitten');
    /* A phone with a puppy is told how to join, and offered no join button. */
    { const pp = await phone(BEN, true, '2026-12-14T07:58:00', KIT);
      await pp.goto(URL + '#trial'); await pp.click('button[data-pick="lab"]').catch(() => {});
      await until(pp, () => document.querySelector('#lh-panel'), null, 'kitten: card on a puppy phone');
      const txt = await pp.locator('#lh-panel').innerText();
      check(/Ada started a kitten trial/.test(txt) && /choose a kitten in Me/.test(txt) && await pp.locator('#lh-panel [data-act="lhjoin"]').count() === 0, 'kitten: a phone with a puppy is told it is a kitten trial and how to join', txt);
      await pp.context().close(); fake.conns.clear(); }
    /* Any member can store any snapshot: markup in it must not reach the next phone. */
    fake.trial.snapshot.kitten.log.unshift('<img src=x onerror=alert(1)>');
    fake.trial.snapshot.kitten.live.moments.push({ id: 'x"><b>', k: '<b>', kind: 'meal', g: 'day', at: Date.now(), win: 30, st: 'due' });
    const kb = await kphone(BEN, kitSave('Mog'));
    await kb.goto(URL + '#trial');
    await until(kb, () => document.querySelector('#lh-panel [data-act="lhjoin"]'), null, 'kitten: join card');
    check(/same kitten/.test(await kb.locator('#lh-panel').innerText()), 'kitten: Ben is offered the household\'s kitten trial');
    await kb.click('button[data-act="lhjoin"]');
    await until(kb, () => TR.lhLinked() && TR.RT.status === 'live' && S.cat.trial.status === 'running', null, 'kitten: Ben joins');
    const pair = await Promise.all([ka, kb].map((p) => p.evaluate(() => ({ id: S.cat.trial.live.id, n: S.cat.trial.live.moments.length, people: S.house.people.join() }))));
    check(pair[0].id === pair[1].id && pair[1].people === 'Ada,Ben', 'kitten: both phones have the same kitten trial and people', pair);
    check(await kb.evaluate(() => !/[<>]/.test(JSON.stringify(S.cat.trial)) && S.cat.trial.live.moments.every((x) => /^\d{4}-\d{2}-\d{2}-[a-z0-9]{1,20}$/.test(x.id))), 'kitten: the joined snapshot is cleaned of markup and odd moments');
    /* 08:15 the morning litter check opens: Ada answers it, Ben's phone follows. */
    await both([ka, kb], '00:18:00');
    for (const p of [ka, kb]) for (let i = 0; i < 6 && await p.locator('button[data-kev]').count(); i++) { await p.click('button[data-kev="0"]'); await p.click('button[data-act="kevdone"]'); }
    const lit = await ka.evaluate(() => { const x = S.cat.trial.live.moments.find((y) => y.k === 'litter1'); return x && { id: x.id, st: x.st }; });
    check(lit && lit.st === 'due' && await ka.locator(`[data-kmoment="${lit && lit.id}"]`).count() === 1, 'kitten: the morning litter check is open on Ada\'s phone', lit);
    await ka.click(`[data-kmoment="${lit.id}"]`);
    await until(kb, (id) => S.cat.trial.live.moments.find((x) => x.id === id).st === 'done', lit.id, 'kitten: Ben sees Ada\'s answer');
    const got = await kb.evaluate((id) => ({ x: S.cat.trial.live.moments.find((y) => y.id === id), by: S.cat.trial.by, litter: S.cat.trial.m.litter }), lit.id);
    check(got.x.who === 0 && got.by[0] && got.by[0].acts === 1 && got.litter === 100 && fake.trial.log.filter((a) => a.moment_id === lit.id).length === 1, 'kitten: Ada\'s answer reaches Ben\'s phone, credited to Ada, the tray scooped there too, logged once on the server', got);
    await kb.evaluate(() => render());
    check(/Ada: Morning litter check/.test(await kb.locator('#lh-panel').innerText()), 'kitten: and in Ben\'s "who did what"');
    check(await kb.evaluate(() => TRI18n.t('live.fallback.text')).then((x) => /kitten/.test(x) && !/puppy/.test(x)), 'kitten: the panel\'s other wording is about the kitten too (live.fallback.text)');
    /* Ada ends it for everyone. */
    for (let i = 0; i < 6 && await ka.locator('button[data-kev]').count(); i++) { await ka.click('button[data-kev="0"]'); await ka.click('button[data-act="kevdone"]'); }
    await ka.click('button[data-act="tend"]');
    await until(kb, () => S.cat.trial.status === 'done', null, 'kitten: end reaches Ben');
    check(await kb.evaluate(() => S.cat.trial.status) === 'done' && fake.trial.status === 'ended', 'kitten: ending on Ada\'s phone ends the kitten trial on Ben\'s');
    check(/Who did what/.test(await kb.locator('#view').innerText()), 'kitten: the result says who did what');
    await ka.context().close(); await kb.context().close();
    fake.conns.clear(); fake.trial = null;
  }

  console.log('errors', JSON.stringify(errs));
  await b.close(); web.close();
  process.exit(errs.length ? 1 : 0);
})();
