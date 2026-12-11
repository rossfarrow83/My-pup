/* Tests for the live households part of www/js/cloud.js (TRCloud.live*, push*). Run with:
     node --test tests/live-cloud.test.js
   cloud.js is loaded into a fake window with a pretend Supabase client (rpc and Realtime channel), as in
   tests/cloud.test.js: no network, browser or Supabase project. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'cloud.js'), 'utf8');
const ON = { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'public-anon-key', siteUrl: 'https://site.example/app/' };
const ADA = { id: 'a1100000-0000-0000-0000-00000000000a', email: 'ada@example.com' };
const HID = 'b2200000-0000-0000-0000-000000000001';
const TID = 'c3300000-0000-0000-0000-000000000001';

function fakeClient({ user = ADA, rpc = {}, noChannel = false } = {}) {
  const calls = [], channels = [];
  const client = {
    calls, channels,
    rpc: (name, args) => { calls.push({ rpc: name, args }); const r = rpc[name]; return Promise.resolve(typeof r === 'function' ? r(args) : r || { data: null, error: null }); },
    from: (table) => {
      const q = { ops: [] }; calls.push({ table, q });
      const p = new Proxy({}, { get: (_, k) => (k === 'then' ? (ok, bad) => Promise.resolve(rpc['from:' + table] || { data: [], error: null }).then(ok, bad) : (...a) => { q.ops.push([k, ...a]); return p; }) });
      return p;
    },
    realtime: { setAuth: () => Promise.resolve() },
    removeChannel: (ch) => { ch.removed = true; },
    auth: {
      initialize: async () => ({ error: null }),
      getSession: async () => ({ data: { session: user ? { user } : null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    }
  };
  if (!noChannel) client.channel = (name, opts) => {
    const ch = { name, opts, on: [], tracked: [], state: {}, removed: false };
    ch.on = function (type, filter, cb) { (ch.handlers = ch.handlers || []).push({ type, filter, cb }); return ch; };
    ch.subscribe = (cb) => { ch.status = cb; return ch; };
    ch.track = (m) => { ch.tracked.push(m); };
    ch.presenceState = () => ch.state;
    channels.push(ch);
    return ch;
  };
  return client;
}

function load({ client, online = true } = {}) {
  const win = {
    TR_CONFIG: ON, navigator: { onLine: online }, location: new URL('https://site.example/app/#home'),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, history: { replaceState() {} },
    addEventListener() {}, supabase: { createClient: () => client }, fetch: () => Promise.reject(new Error('no network'))
  };
  const sandbox = { window: win, console: { log() {}, warn() {}, error() {} }, URL, URLSearchParams, AbortController, JSON, Promise, setTimeout, clearTimeout, Date };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'cloud.js' });
  return win.TRCloud;
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test('live functions are there and refuse bad ids without calling the server', async () => {
  const client = fakeClient(), C = load({ client });
  for (const k of ['liveLoad', 'liveStart', 'liveAct', 'liveSince', 'liveSnapshot', 'liveConnect', 'pushSubscribe', 'pushUnsubscribe', 'pushPrefs', 'pushSetPrefs']) assert.equal(typeof C[k], 'function', k);
  assert.equal((await C.liveLoad('nope')).error.code, 'invalid_input');
  assert.equal((await C.liveAct(TID, { kind: 'moment', client_id: 'x', cid: 'act-0001' })).error.code, 'invalid_input');
  assert.equal((await C.liveStart(HID, {}, [], {}, 'device-1', 'a')).error.code, 'invalid_input');
  assert.equal(client.calls.filter((c) => c.rpc).length, 0);
});

test('liveAct sends the action with its client ids and time, and keeps live error codes', async () => {
  const client = fakeClient({ rpc: { live_act: (a) => (a.p_moment === 'closed' ? { data: null, error: { message: 'window_closed', code: 'P0001' } } : { data: { status: 'already_done', seq: 4, done_by: ADA.id, name: 'Ada' }, error: null }) } });
  const C = load({ client });
  const r = plain(await C.liveAct(TID, { kind: 'moment', moment: '2026-12-14-breakfast', payload: { opt: 0 }, client_id: 'device-1', cid: 'act-000001', at: Date.UTC(2026, 11, 14, 8, 0) }));
  assert.deepEqual(r, { ok: true, result: { status: 'already_done', seq: 4, done_by: ADA.id, name: 'Ada' } });
  const sent = client.calls.find((c) => c.rpc === 'live_act').args;
  assert.equal(sent.p_client_action_id, 'act-000001');
  assert.equal(sent.p_occurred_at, '2026-12-14T08:00:00.000Z');
  const bad = plain(await C.liveAct(TID, { kind: 'moment', moment: 'closed', client_id: 'device-1', cid: 'act-000002' }));
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'window_closed');
});

test('offline: live actions are not sent (the app queues them)', async () => {
  const client = fakeClient(), C = load({ client, online: false });
  const r = plain(await C.liveAct(TID, { kind: 'moment', moment: 'm', client_id: 'device-1', cid: 'act-000003' }));
  assert.equal(r.error.code, 'offline');
  assert.equal(client.calls.filter((c) => c.rpc).length, 0);
});

test('liveStart sends only the moment fields the server needs', async () => {
  const client = fakeClient({ rpc: { live_start: { data: TID, error: null } } }), C = load({ client });
  const r = plain(await C.liveStart(HID, { days: 3, quiet: { from: 23, to: 7 } }, [{ id: '2026-12-14-walk', kind: 'walk', g: 'day', at: 1, win: 30, st: 'due', who: 2 }], { night: ADA.id }, 'device-1', 'act-000004'));
  assert.deepEqual(r, { ok: true, trial_id: TID });
  assert.deepEqual(plain(client.calls.find((c) => c.rpc === 'live_start').args.p_moments), [{ id: '2026-12-14-walk', kind: 'walk', g: 'day', at: 1, win: 30 }]);
});

test('liveSnapshot removes hand-over links before upload', async () => {
  const client = fakeClient({ rpc: { live_save_snapshot: { data: true, error: null } } }), C = load({ client });
  const r = plain(await C.liveSnapshot(TID, 5, { m: { food: 50 }, away: { link: 'https://x/#take=abc' }, log: ['ok', 'https://x/#take=zzz'] }));
  assert.deepEqual(r, { ok: true, stored: true });
  assert.deepEqual(plain(client.calls.find((c) => c.rpc === 'live_save_snapshot').args.p_state), { m: { food: 50 }, log: ['ok'] });
});

test('liveConnect: private household channel, log rows, presence by first name only, status', async () => {
  const client = fakeClient(), C = load({ client });
  const got = { actions: [], presence: [], status: [] };
  const r = await C.liveConnect(HID, { name: 'Ada Lovelace the First' }, { action: (a) => got.actions.push(plain(a)), presence: (p) => got.presence.push(plain(p)), status: (s) => got.status.push(s) });
  assert.equal(r.ok, true);
  const ch = client.channels[0];
  assert.equal(ch.name, 'live:' + HID);
  assert.equal(ch.opts.config.private, true);
  const pg = ch.handlers.find((h) => h.type === 'postgres_changes');
  assert.deepEqual(plain(pg.filter), { event: 'INSERT', schema: 'public', table: 'live_actions', filter: 'household_id=eq.' + HID });
  ch.status('SUBSCRIBED');
  assert.deepEqual(got.status, ['live']);
  assert.deepEqual(plain(ch.tracked[0]), { uid: ADA.id, name: 'Ada' });
  pg.cb({ new: { seq: 3, actor: ADA.id, kind: 'moment', moment_id: 'm1', payload: { opt: 0 }, occurred_at: 'x', created_at: 'y', client_action_id: 'act-1', client_id: 'device-9', household_id: HID } });
  assert.deepEqual(got.actions[0], { seq: 3, actor: ADA.id, kind: 'moment', moment_id: 'm1', payload: { opt: 0 }, occurred_at: 'x', created_at: 'y', client_action_id: 'act-1' });
  ch.state = { a: [{ uid: ADA.id, name: 'Ada' }], b: [{ uid: 'other', name: 'Ben' }] };
  ch.handlers.find((h) => h.type === 'presence').cb();
  assert.deepEqual(got.presence[0], [{ uid: ADA.id, name: 'Ada' }, { uid: 'other', name: 'Ben' }]);
  ch.status('CHANNEL_ERROR');
  assert.equal(got.status[1], 'error');
  r.close();
  assert.equal(ch.removed, true);
});

test('liveConnect without Realtime in the library: realtime_unavailable, so the app falls back', async () => {
  const client = fakeClient({ noChannel: true }), C = load({ client });
  const r = plain(await C.liveConnect(HID, { name: 'Ada' }, {}));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'realtime_unavailable');
});

test('push subscriptions and reminder choices', async () => {
  const client = fakeClient({ rpc: { push_subscribe: { data: 'sub-1', error: null }, push_set_prefs: { data: null, error: null }, 'from:push_prefs': { data: [{ live_reminders: true, quiet_from: 22, quiet_to: 7, tz: 'Europe/London' }], error: null } } });
  const C = load({ client });
  assert.deepEqual(plain(await C.pushSubscribe('web', 'https://push.example/1', 'key', 'auth')), { ok: true, id: 'sub-1' });
  assert.deepEqual(plain(await C.pushSetPrefs({ live_reminders: true, quiet_from: '22', quiet_to: 7, tz: 'Europe/London' })), { ok: true });
  assert.deepEqual(plain(client.calls.find((c) => c.rpc === 'push_set_prefs').args), { p_live_reminders: true, p_quiet_from: 22, p_quiet_to: 7, p_tz: 'Europe/London' });
  await C.pushSetPrefs({ live_reminders: false, quiet_from: '', quiet_to: null });
  assert.deepEqual(plain(client.calls.filter((c) => c.rpc === 'push_set_prefs')[1].args), { p_live_reminders: false, p_quiet_from: null, p_quiet_to: null, p_tz: 'Europe/London' });
  assert.deepEqual(plain(await C.pushPrefs()), { ok: true, prefs: { live_reminders: true, quiet_from: 22, quiet_to: 7, tz: 'Europe/London' } });
});
