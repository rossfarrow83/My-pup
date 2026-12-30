/* Tests for www/js/cloud.js. Run with:  node --test tests/cloud.test.js
   cloud.js is loaded into a fake browser window with a pretend Supabase client, so no network,
   browser or Supabase project is needed. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'cloud.js'), 'utf8');
const ON = { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'public-anon-key', siteUrl: 'https://site.example/app/' };
const ALICE = { id: 'user-1', email: 'alice@example.com' };
const copy = (x) => JSON.parse(JSON.stringify(x));   // sandbox objects -> plain objects

function fakeStorage(initial, opts = {}) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { if (opts.failOn && opts.failOn(k)) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

/* A pretend Supabase client. responses maps "table:firstMethod" or "rpc:name" to a result
   ({ data, error }), a function returning one, or a function that throws. */
function mockClient({ user = null, responses = {}, initError = null, auth = {} } = {}) {
  const calls = [];
  const answer = (key, rec) => {
    const r = responses[key];
    if (typeof r === 'function') return r(rec);
    return r || { data: null, error: null };
  };
  const query = (table) => {
    const rec = { table, ops: [] };
    let sent = false;
    const proxy = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') {
          return (ok, bad) => {
            if (!sent) { sent = true; calls.push(rec); }
            return new Promise((res) => res(answer(table + ':' + rec.ops[0][0], rec))).then(ok, bad);
          };
        }
        return (...args) => { rec.ops.push([prop, ...args]); return proxy; };
      }
    });
    return proxy;
  };
  const client = {
    calls,
    from: (table) => query(table),
    rpc: (name, args) => { const rec = { rpc: name, args }; calls.push(rec); return Promise.resolve().then(() => answer('rpc:' + name, rec)); },
    auth: Object.assign({
      initialize: async () => ({ error: initError }),
      getSession: async () => ({ data: { session: user ? { user } : null }, error: null }),
      onAuthStateChange: (cb) => { client.authCallback = cb; return { data: { subscription: { unsubscribe() {} } } }; },
      signInWithOtp: async (a) => { calls.push({ auth: 'signInWithOtp', a }); return { data: {}, error: null }; },
      verifyOtp: async (a) => { calls.push({ auth: 'verifyOtp', a }); return { data: { user: ALICE }, error: null }; },
      signOut: async (a) => { calls.push({ auth: 'signOut', a }); return { error: null }; }
    }, auth)
  };
  return client;
}

/* Loads cloud.js into a fresh fake window. Timers and Date are read from the real global on each use,
   so t.mock.timers can control them. */
function load({ config = ON, client = null, online = true, storage = fakeStorage(), href = 'https://site.example/app/#home', extra = {} } = {}) {
  const logs = [];
  const events = {};
  const created = [];
  const win = Object.assign({
    TR_CONFIG: config === null ? undefined : config,
    navigator: { onLine: online },
    localStorage: storage,
    location: new URL(href),
    history: { state: null, replaceState(s, t, u) { win.location = new URL(u); } },
    addEventListener(type, fn) { (events[type] = events[type] || []).push(fn); },
    supabase: client ? { createClient: (url, key, opts) => { created.push({ url, key, opts }); return client; } } : undefined,
    fetch: () => Promise.reject(new Error('real fetch must not be used in tests'))
  }, extra);
  const quiet = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) quiet[k] = (...a) => logs.push([k, ...a]);
  const sandbox = { window: win, console: quiet, URL, URLSearchParams, AbortController, JSON, Promise };
  for (const name of ['setTimeout', 'clearTimeout', 'Date']) {
    Object.defineProperty(sandbox, name, { get: () => globalThis[name], enumerable: true });
  }
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'cloud.js' });
  // Results are made in the sandbox, whose objects have their own prototypes; copy them into plain
  // objects so assert.deepEqual compares content only.
  const plain = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const cloud = {};
  for (const [k, v] of Object.entries(win.TRCloud)) {
    if (typeof v !== 'function') cloud[k] = v;
    else if (['onChange', 'hasContactDetails', 'looksLikeAddress', 'areaKey', 'partnerLink', 'colleagueLink', 'partnerColourOk', 'contrastWithWhite'].includes(k)) cloud[k] = v;
    else if (k === 'user') cloud[k] = () => plain(v());
    else cloud[k] = (...a) => { const r = v(...a); assert.ok(r && typeof r.then === 'function', k + ' returns a promise'); return r.then(plain); };
  }
  return { cloud, win, logs, events, created, storage };
}

const upserts = (client, table = 'progress') => copy(client.calls.filter((c) => c.table === table && c.ops[0][0] === 'upsert'));
const isFriendly = (r, code) => {
  assert.equal(r.ok, false);
  assert.equal(r.error.code, code);
  assert.equal(typeof r.error.message, 'string');
  assert.ok(r.error.message.length > 10);
};

/* ---------- Disabled mode ---------- */

test('disabled: every function is a harmless no-op', async () => {
  for (const config of [{ supabaseUrl: '', supabaseAnonKey: '' }, null, { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: '' }]) {
    const client = mockClient({ user: ALICE });
    const env = load({ config, client });
    const { cloud } = env;
    assert.equal(cloud.enabled, false);
    const results = await Promise.all([
      cloud.init(), cloud.signIn('a@b.co'), cloud.verifyCode('a@b.co', '123456'), cloud.signOut(),
      cloud.saveProfile({ first_name: 'A', adult_confirmed: true }), cloud.recordConsent('terms', true, 'I agree'),
      cloud.pushProgress({ v: 1 }), cloud.pullProgress(), cloud.mergeOnFirstSignIn({ v: 1 }),
      cloud.createHousehold('Us'), cloud.createInvite(), cloud.acceptInvite('ABCDEFGHJK'), cloud.listHousehold(),
      cloud.issueCertificate({ first_name: 'A' }), cloud.verifyCertificate('ABC'), cloud.deleteAccount(),
      cloud.getProfile(), cloud.listMeetups('EH6'), cloud.createMeetup({ title: 'Walk' }), cloud.joinMeetup('m1'),
      cloud.leaveMeetup('m1'), cloud.cancelMeetup('m1'), cloud.reportMeetup('m1', 'spam'), cloud.reportUser('m1', 'a1', 'spam'),
      cloud.blockUser('m1', 'a1')
    ]);
    for (const r of results) isFriendly(r, 'disabled');
    assert.equal(cloud.user(), null);
    assert.equal(typeof cloud.onChange(() => {}), 'function');
    assert.equal(env.created.length, 0, 'no Supabase client is created');
    assert.equal(client.calls.length, 0, 'nothing is sent');
    assert.equal(env.storage.map.size, 0, 'nothing is written to localStorage');
    assert.equal(Object.keys(env.events).length, 0, 'no event listeners are added');
    assert.equal(env.logs.length, 0, 'nothing is logged');
  }
});

test('enabled but the Supabase library is missing: friendly error, no throw', async () => {
  const { cloud } = load({ client: null });
  assert.equal(cloud.enabled, true);
  isFriendly(await cloud.init(), 'library_missing');
  isFriendly(await cloud.pullProgress(), 'library_missing');
  isFriendly(await cloud.verifyCertificate('ABCDEF'), 'library_missing');
});

/* ---------- Progress push ---------- */

test('pushProgress waits for 3 quiet seconds and sends only the latest copy', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const client = mockClient({ user: ALICE, responses: { 'progress:upsert': { data: { updated_at: '2026-12-09T10:00:00Z' }, error: null } } });
  const { cloud } = load({ client });
  await cloud.init();
  const p1 = cloud.pushProgress({ v: 1, xp: 1 });
  t.mock.timers.tick(1000);
  const p2 = cloud.pushProgress({ v: 1, xp: 2 });
  t.mock.timers.tick(1000);
  const p3 = cloud.pushProgress({ v: 1, xp: 3 });
  t.mock.timers.tick(2999);
  await new Promise((r) => setImmediate(r));
  assert.equal(upserts(client).length, 0, 'nothing sent before 3 quiet seconds');
  t.mock.timers.tick(1);
  const results = await Promise.all([p1, p2, p3]);
  assert.equal(upserts(client).length, 1, 'one upload for three saves');
  const [, row, opts] = upserts(client)[0].ops[0];
  assert.deepEqual(row, { user_id: 'user-1', state: { v: 1, xp: 3 }, client_version: 1 });
  assert.deepEqual(opts, { onConflict: 'user_id' });
  for (const r of results) assert.deepEqual(r, { ok: true, updated_at: '2026-12-09T10:00:00Z' });
});

test('pushProgress never uploads the local-help area, which is promised to stay on the phone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const client = mockClient({ user: ALICE, responses: { 'progress:upsert': { data: { updated_at: '2026-12-09T10:00:00Z' }, error: null } } });
  const { cloud } = load({ client });
  await cloud.init();
  const p = cloud.pushProgress({ v: 1, local: { area: 'Leith', vet: true } });
  t.mock.timers.tick(3000);
  await p;
  const [, row] = upserts(client)[0].ops[0];
  assert.deepEqual(row.state.local, { vet: true });
});

test('pushProgress never holds changes back for more than 15 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const client = mockClient({ user: ALICE });
  const { cloud } = load({ client });
  await cloud.init();
  for (let i = 0; i < 8; i++) { cloud.pushProgress({ v: 1, xp: i }); t.mock.timers.tick(2000); }
  await new Promise((r) => setImmediate(r));
  assert.equal(upserts(client).length, 1, 'a steady stream of saves still uploads within 15 s');
});

test('pushProgress strips hand-over links and "away" fields, without changing the app state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const client = mockClient({ user: ALICE });
  const { cloud } = load({ client });
  await cloud.init();
  const state = {
    v: 1, name: 'Sam', xp: 40,
    trial: { status: 'running', away: { to: 1, link: 'https://site.example/app/#take=zABC123' }, log: ['Handed over to Jo’s phone.', 'Fed the puppy.'] },
    house: { people: ['Sam', 'Jo'], duty: 0 },
    notes: ['keep', 'https://site.example/app/#take=zXYZ', 'also keep'],
    lastLink: 'https://site.example/app/?take=abc',
    nested: { deep: { away: 'x', ok: true } }
  };
  const before = JSON.stringify(state);
  const pushed = cloud.pushProgress(state);
  t.mock.timers.tick(3000);
  assert.equal((await pushed).ok, true);
  const sent = upserts(client)[0].ops[0][1].state;
  const text = JSON.stringify(sent);
  assert.ok(!/take=/.test(text), 'no hand-over link is uploaded');
  assert.ok(!/"away"/.test(text), 'no "away" field is uploaded');
  assert.deepEqual(sent.trial, { status: 'running', log: ['Handed over to Jo’s phone.', 'Fed the puppy.'] });
  assert.deepEqual(sent.notes, ['keep', 'also keep']);
  assert.equal('lastLink' in sent, false);
  assert.deepEqual(sent.nested, { deep: { ok: true } });
  assert.equal(sent.name, 'Sam');
  assert.equal(JSON.stringify(state), before, 'the app’s own state object is not changed');
});

test('pushProgress when signed out or offline resolves to a friendly error', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const signedOut = mockClient({ user: null });
  const a = load({ client: signedOut });
  const p = a.cloud.pushProgress({ v: 1 });
  t.mock.timers.tick(3000);
  isFriendly(await p, 'signed_out');
  assert.equal(upserts(signedOut).length, 0);

  const offline = mockClient({ user: ALICE });
  const b = load({ client: offline, online: false });
  const q = b.cloud.pushProgress({ v: 1, xp: 9 });
  t.mock.timers.tick(3000);
  isFriendly(await q, 'offline');
  assert.equal(upserts(offline).length, 0);
  // Back online: the waiting copy is sent.
  b.win.navigator.onLine = true;
  b.events.online.forEach((fn) => fn());
  await new Promise((r) => setImmediate(r));
  assert.equal(upserts(offline).length, 1);
  assert.deepEqual(upserts(offline)[0].ops[0][1].state, { v: 1, xp: 9 });
});

test('pushProgress rejects things that are not progress objects', async () => {
  const { cloud } = load({ client: mockClient({ user: ALICE }) });
  const loop = { v: 1 }; loop.self = loop;
  isFriendly(await cloud.pushProgress(loop), 'invalid_input');
  isFriendly(await cloud.pushProgress(null), 'invalid_input');
  isFriendly(await cloud.pushProgress([1, 2]), 'invalid_input');
});

/* ---------- Merge on sign-in ---------- */

const LOCAL = { v: 1, xp: 50, trial: { away: { to: 1, link: 'https://x/#take=z1' } }, house: { people: ['Me'] } };
const SERVER = { v: 1, xp: 80, house: { people: ['Me'] } };

test('merge: nothing in the account yet, so this device’s copy is uploaded', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: null, error: null } } });
  const { cloud, storage } = load({ client });
  const r = await cloud.mergeOnFirstSignIn(LOCAL);
  assert.equal(r.ok, true);
  assert.equal(r.source, 'local');
  assert.deepEqual(r.state, LOCAL);
  assert.equal(upserts(client).length, 1, 'uploaded straight away, not after the 3 s pause');
  assert.equal(upserts(client)[0].ops[0][1].state.xp, 50);
  assert.equal(storage.getItem('trialrun.v1.backup'), null);
});

test('merge: account copy is newer, so it wins and this device’s copy is backed up', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: { state: SERVER, updated_at: '2026-12-09T12:00:00Z' }, error: null } } });
  const storage = fakeStorage({ 'trialrun.v1': JSON.stringify(LOCAL), 'trialrun.v1.changedAt': '2026-12-01T09:00:00Z' });
  const { cloud } = load({ client, storage });
  const r = await cloud.mergeOnFirstSignIn(LOCAL);
  assert.equal(r.ok, true);
  assert.equal(r.source, 'server');
  assert.deepEqual(r.state, SERVER);
  assert.equal(r.backup, true);
  const backup = JSON.parse(storage.getItem('trialrun.v1.backup'));
  assert.deepEqual(backup.state, LOCAL, 'the full device copy is kept, hand-over link included');
  assert.equal(backup.from, 'this device');
  assert.equal(storage.getItem('trialrun.v1'), JSON.stringify(LOCAL), 'cloud.js never overwrites the app’s own save');
  assert.equal(upserts(client).length, 0);
});

test('merge: no record of when this device last changed counts as older, still backed up', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: { state: SERVER, updated_at: '2020-01-01T00:00:00Z' }, error: null } } });
  const { cloud, storage } = load({ client });
  const r = await cloud.mergeOnFirstSignIn(LOCAL);
  assert.equal(r.source, 'server');
  assert.deepEqual(JSON.parse(storage.getItem('trialrun.v1.backup')).state, LOCAL);
});

test('merge: this device is newer, so it is uploaded and the account copy is backed up', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: { state: SERVER, updated_at: '2026-12-01T09:00:00Z' }, error: null } } });
  const storage = fakeStorage({ 'trialrun.v1.changedAt': '2026-12-09T12:00:00Z' });
  const { cloud } = load({ client, storage });
  const r = await cloud.mergeOnFirstSignIn(LOCAL);
  assert.equal(r.source, 'local');
  assert.deepEqual(r.state, LOCAL);
  assert.equal(r.backup, true);
  const backup = JSON.parse(storage.getItem('trialrun.v1.backup'));
  assert.deepEqual(backup.state, SERVER);
  assert.equal(backup.from, 'account');
  assert.equal(upserts(client).length, 1);
  assert.equal(upserts(client)[0].ops[0][1].state.xp, 50);
  assert.ok(!JSON.stringify(upserts(client)[0].ops[0][1].state).includes('take='));
});

test('merge: the caller can say when the device copy last changed', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: { state: SERVER, updated_at: '2026-12-01T09:00:00Z' }, error: null } } });
  const { cloud } = load({ client });
  const r = await cloud.mergeOnFirstSignIn(LOCAL, { localUpdatedAt: '2026-12-05T00:00:00Z' });
  assert.equal(r.source, 'local');
});

test('merge: identical copies (keys in a different order) need no backup', async () => {
  const same = { house: { people: ['Me'] }, xp: 80, v: 1 };
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: { state: SERVER, updated_at: '2026-12-09T12:00:00Z' }, error: null } } });
  const { cloud, storage } = load({ client });
  const r = await cloud.mergeOnFirstSignIn(same);
  assert.equal(r.source, 'same');
  assert.equal(storage.getItem('trialrun.v1.backup'), null);
  assert.equal(upserts(client).length, 0);
});

test('merge: if the backup cannot be saved, nothing is replaced', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': { data: { state: SERVER, updated_at: '2026-12-09T12:00:00Z' }, error: null } } });
  const storage = fakeStorage({}, { failOn: (k) => k === 'trialrun.v1.backup' });
  const { cloud } = load({ client, storage });
  const r = await cloud.mergeOnFirstSignIn(LOCAL);
  isFriendly(r, 'storage_full');
  assert.equal(r.state, undefined, 'no account copy is handed back to replace the device copy');
});

test('merge: a failed download leaves everything alone', async () => {
  const client = mockClient({ user: ALICE, responses: { 'progress:select': () => { throw new TypeError('Failed to fetch'); } } });
  const { cloud, storage } = load({ client });
  isFriendly(await cloud.mergeOnFirstSignIn(LOCAL), 'network');
  assert.equal(storage.getItem('trialrun.v1.backup'), null);
});

/* ---------- Friendly errors ---------- */

test('errors become friendly objects and never reveal raw server messages', async () => {
  const client = mockClient({
    user: ALICE,
    responses: {
      'progress:select': { data: null, error: { code: 'XX000', message: 'internal error for alice@example.com', status: 500 } },
      'rpc:accept_invite': { data: null, error: { code: 'P0001', message: 'invite_expired' } },
      'rpc:issue_certificate': () => { throw new Error('boom'); },
      'rpc:create_household': { data: null, error: { code: 'PGRST301', message: 'JWT expired' } },
      'profiles:upsert': { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } },
      'household_invites:insert': { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } },
      'household_members:select': { data: [{ household_id: 'h1' }], error: null }
    },
    auth: { signInWithOtp: async () => ({ data: null, error: { status: 429, message: 'For security purposes, you can only request this after 52 seconds.' } }) }
  });
  const { cloud, logs } = load({ client });
  const r1 = await cloud.pullProgress();
  isFriendly(r1, 'server');   /* a 5xx: the service was reached but had a problem (not "could not reach") */
  assert.ok(!JSON.stringify(r1).includes('alice'), 'raw server text is not passed on');
  isFriendly(await cloud.acceptInvite('abcd-efgh-jk'), 'invite_expired');
  isFriendly(await cloud.issueCertificate({ first_name: 'Alice', nation: 'eng', parts: { mc: 40 } }), 'unknown');
  isFriendly(await cloud.createHousehold('Us'), 'session_expired');
  isFriendly(await cloud.saveProfile({ first_name: 'A', adult_confirmed: true }), 'not_allowed');
  isFriendly(await cloud.createInvite(), 'not_household_owner');
  isFriendly(await cloud.signIn('alice@example.com'), 'too_many_requests');
  assert.equal(logs.length, 0, 'nothing is logged to the console');
});

test('input is checked before anything is sent', async () => {
  const client = mockClient({ user: ALICE });
  const { cloud } = load({ client });
  isFriendly(await cloud.signIn('not an email'), 'invalid_email');
  isFriendly(await cloud.verifyCode('alice@example.com', 'abc'), 'invalid_code');
  isFriendly(await cloud.saveProfile({ first_name: 'A' }), 'invalid_input');
  isFriendly(await cloud.recordConsent('spam', true, 'x'), 'invalid_input');
  isFriendly(await cloud.recordConsent('terms', true, '   '), 'invalid_input');
  isFriendly(await cloud.acceptInvite('ab'), 'invite_invalid');
  isFriendly(await cloud.issueCertificate({ first_name: ' ' }), 'name_required');
  assert.equal(client.calls.length, 0);
});

test('signed-out and offline calls fail politely without contacting the server', async () => {
  const out = mockClient({ user: null });
  const a = load({ client: out });
  for (const r of [await a.cloud.pullProgress(), await a.cloud.listHousehold(), await a.cloud.deleteAccount(), await a.cloud.createInvite()]) isFriendly(r, 'signed_out');
  assert.equal(out.calls.length, 0);

  const off = mockClient({ user: ALICE });
  const b = load({ client: off, online: false });
  isFriendly(await b.cloud.pullProgress(), 'offline');
  isFriendly(await b.cloud.signIn('alice@example.com'), 'offline');
  isFriendly(await b.cloud.verifyCertificate('ABCDEFGHJKLM'), 'offline');
  assert.equal(off.calls.length, 0);
});

test('a server that had a problem (5xx) is told apart from one that could not be reached', async () => {
  /* supabase-js: a 5xx from sign-in comes as AuthRetryableFetchError with that status; no connection, with status 0 */
  const retryable = (status, message) => Object.assign(new Error(message), { name: 'AuthRetryableFetchError', status });
  const a = load({ client: mockClient({ user: ALICE, auth: { signInWithOtp: async () => ({ data: null, error: retryable(500, 'internal error') }) } }) });
  isFriendly(await a.cloud.signIn('alice@example.com'), 'server');
  const b = load({ client: mockClient({ user: ALICE, auth: { signInWithOtp: async () => ({ data: null, error: retryable(0, 'Failed to fetch') }) } }) });
  isFriendly(await b.cloud.signIn('alice@example.com'), 'network');
  /* the database: the status is on the answer, not on its error */
  const c = load({ client: mockClient({ user: ALICE, responses: { 'rpc:create_household': { data: null, error: { message: 'upstream', code: '' }, status: 503 } } }) });
  isFriendly(await c.cloud.createHousehold('Us'), 'server');
  /* our own database errors keep their meaning whatever the status */
  const d = load({ client: mockClient({ user: ALICE, responses: { 'rpc:accept_invite': { data: null, error: { code: 'P0001', message: 'invite_expired' }, status: 500 } } }) });
  isFriendly(await d.cloud.acceptInvite('abcd-efgh-jk'), 'invite_expired');
});

test('a client that throws outright still gives a friendly error', async () => {
  const client = mockClient({ user: ALICE });
  client.from = () => { throw new TypeError('Failed to fetch'); };
  const { cloud } = load({ client });
  isFriendly(await cloud.pullProgress(), 'network');
  const bad = mockClient({ user: ALICE, auth: { getSession: async () => { throw new Error('storage broken'); } } });
  const b = load({ client: bad });
  isFriendly(await b.cloud.init(), 'unknown');
});

test('every Supabase request leaves without the word joiner the content loader adds for the screen', async () => {
  const sent = [];
  const plainText = (s) => String(s).replace(/⁠/g, '').replace(/ %/g, ' %');   // as core/i18n.js sets it
  const env = load({ client: mockClient({ user: ALICE }), extra: { TRPlainText: plainText, fetch: (u, init) => { sent.push(init); return Promise.resolve({ ok: true }); } } });
  await env.cloud.init();
  const f = env.created[0].opts.global.fetch;
  const body = JSON.stringify({ wording: 'Ja, schickt mir E-⁠Mails', share: '30 %' });
  await f('https://demo.supabase.co/rest/v1/consents', { method: 'POST', body, headers: { a: 'b' } });
  assert.equal(sent[0].body, '{"wording":"Ja, schickt mir E-Mails","share":"30 %"}');
  assert.equal(sent[0].method, 'POST'); assert.deepEqual(copy(sent[0].headers), { a: 'b' });
  await f('https://demo.supabase.co/rest/v1/x', { method: 'GET' });
  assert.equal(sent[1].body, undefined, 'a request without a body is left alone');
});

/* ---------- Sign-in, households, certificates ---------- */

test('init restores the session; sign-in links come back to the current page (website) or siteUrl (app)', async () => {
  const client = mockClient({ user: ALICE });
  const env = load({ client });
  const r = await env.cloud.init();
  assert.deepEqual(r, { ok: true, user: { id: 'user-1', email: 'alice@example.com' } });
  assert.equal(env.created[0].opts.auth.flowType, 'pkce');
  assert.equal(env.created[0].opts.auth.detectSessionInUrl, true);
  await env.cloud.init(); await env.cloud.init();
  assert.equal(env.created.length, 1, 'init creates the client once');
  assert.deepEqual(env.cloud.user(), { id: 'user-1', email: 'alice@example.com' });
  assert.equal((await env.cloud.signIn(' alice@example.com ')).ok, true);
  const sent = client.calls.find((c) => c.auth === 'signInWithOtp').a;
  assert.equal(sent.email, 'alice@example.com');
  assert.equal(sent.options.emailRedirectTo, 'https://site.example/app/');

  const appClient = mockClient();
  const app = load({ client: appClient, href: 'capacitor://localhost/index.html', extra: { Capacitor: {} } });
  await app.cloud.signIn('alice@example.com');
  assert.equal(appClient.calls.find((c) => c.auth === 'signInWithOtp').a.options.emailRedirectTo, ON.siteUrl);
});

/* config.js signupMode (docs/invite-signup.md). GoTrue answers "Signups not allowed for otp" (422, otp_disabled) when
   shouldCreateUser is false and the address has no account, and "Database error saving new user" (500) when the
   database (0054's signup_gate) refuses the new account. */
test('sign-up mode: open as shipped creates accounts as before; invite needs a code for a new account only', async () => {
  const sentOf = (client) => client.calls.filter((c) => c.auth === 'signInWithOtp').map((c) => c.a);
  /* open (and no setting at all): as before, whatever is passed as a code */
  for (const config of [ON, Object.assign({}, ON, { signupMode: 'open' })]) {
    const client = mockClient();
    const { cloud } = load({ client, config });
    assert.equal((await cloud.signIn('alice@example.com')).ok, true);
    assert.equal((await cloud.signIn('alice@example.com', 'GOODCODE01')).ok, true);
    for (const a of sentOf(client)) { assert.equal(a.options.shouldCreateUser, true); assert.equal(a.options.data, undefined, 'no sign-up data in open mode'); }
  }
  /* invite: no code, an existing account gets its link; no new account is asked for */
  const INV = Object.assign({}, ON, { signupMode: 'invite' });
  const c1 = mockClient();
  const a = load({ client: c1, config: INV });
  assert.equal((await a.cloud.signIn('alice@example.com')).ok, true);
  assert.equal(sentOf(c1)[0].options.shouldCreateUser, false);
  assert.equal(sentOf(c1)[0].options.data, undefined);
  /* with a code: the account may be made, and the code goes in the sign-up data, tidied as the database tidies it */
  assert.equal((await a.cloud.signIn('alice@example.com', ' goodcode-01 ')).ok, true);
  assert.equal(sentOf(c1)[1].options.shouldCreateUser, true);
  assert.deepEqual(copy(sentOf(c1)[1].options.data), { invite_code: 'GOODCODE01' });
  assert.equal(sentOf(c1)[1].options.emailRedirectTo, 'https://site.example/app/');
  /* no account and no code: the friendly "needs an invite code" answer */
  const noAccount = mockClient({ auth: { signInWithOtp: async () => ({ data: null, error: { status: 422, code: 'otp_disabled', message: 'Signups not allowed for otp' } }) } });
  isFriendly(await load({ client: noAccount, config: INV }).cloud.signIn('new@example.com'), 'signup_invite_required');
  /* a code the database refuses */
  const refused = mockClient({ auth: { signInWithOtp: async () => ({ data: null, error: { status: 500, message: 'Database error saving new user' } }) } });
  const r = await load({ client: refused, config: INV }).cloud.signIn('new@example.com', 'ZZZZZZZZZZ');
  isFriendly(r, 'pilot_code_invalid');
  assert.ok(!/database/i.test(r.error.message), 'the server text is not passed on');
  /* the same errors in open mode keep their old meanings */
  isFriendly(await load({ client: refused }).cloud.signIn('new@example.com'), 'server');
  /* other errors are unchanged in invite mode */
  const slow = mockClient({ auth: { signInWithOtp: async () => ({ data: null, error: { status: 429, message: 'For security purposes, you can only request this after 52 seconds.' } }) } });
  isFriendly(await load({ client: slow, config: INV }).cloud.signIn('new@example.com', 'GOODCODE01'), 'too_many_requests');
});

test('init reports an expired or wrong-browser magic link and tidies the address', async () => {
  const a = load({ client: mockClient(), href: 'https://site.example/app/?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid#home' });
  const r = await a.cloud.init();
  assert.equal(r.ok, true);
  assert.equal(r.linkError.code, 'link_expired');
  assert.equal(a.win.location.href, 'https://site.example/app/#home', 'the app’s #route is kept');

  const b = load({ client: mockClient(), href: 'https://site.example/app/?code=abc123#learn' });
  const s = await b.cloud.init();
  assert.equal(s.linkError.code, 'link_other_browser');
  assert.equal(b.win.location.href, 'https://site.example/app/#learn');
});

test('onChange hears sign-in and sign-out, and a broken listener does no harm', async () => {
  const client = mockClient({ user: null });
  const { cloud } = load({ client });
  await cloud.init();
  const heard = [];
  cloud.onChange(() => { throw new Error('listener bug'); });
  const stop = cloud.onChange((u, e) => heard.push([u && u.id, e]));
  client.authCallback('SIGNED_IN', { user: ALICE });
  client.authCallback('TOKEN_REFRESHED', { user: ALICE });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(heard, [['user-1', 'SIGNED_IN']]);
  assert.equal((await cloud.signOut()).ok, true);
  assert.deepEqual(copy(client.calls.find((c) => c.auth === 'signOut').a), { scope: 'local' });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(heard[1], [null, 'SIGNED_OUT']);
  stop();
  client.authCallback('SIGNED_IN', { user: ALICE });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(heard.length, 2);
});

test('households: create, invite, accept and list', async () => {
  const client = mockClient({
    user: ALICE,
    responses: {
      'rpc:create_household': { data: 'h1', error: null },
      'household_members:select': (rec) => rec.ops.some((o) => o[0] === 'eq' && o[1] === 'role')
        ? { data: [{ household_id: 'h1' }], error: null }
        : { data: [
          { household_id: 'h1', user_id: 'user-1', role: 'owner', display_name: 'Alice', joined_at: '2026-12-01', households: { name: 'The Smiths' } },
          { household_id: 'h1', user_id: 'user-2', role: 'member', display_name: 'Bob', joined_at: '2026-12-02', households: { name: 'The Smiths' } }
        ], error: null },
      'household_invites:insert': { data: { code: 'ABCDEFGHJK', expires_at: '2026-12-16T00:00:00Z' }, error: null },
      'rpc:accept_invite': { data: [{ household_id: 'h2', household_name: 'Friends' }], error: null }
    }
  });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.createHousehold('The Smiths', 'Alice'), { ok: true, household_id: 'h1' });
  const inv = await cloud.createInvite();
  assert.deepEqual(inv, { ok: true, code: 'ABCDEFGHJK', expires_at: '2026-12-16T00:00:00Z', link: 'https://site.example/app/#invite=ABCDEFGHJK' });
  assert.deepEqual(copy(client.calls.find((c) => c.table === 'household_invites').ops[0]), ['insert', { household_id: 'h1' }]);
  assert.deepEqual(await cloud.acceptInvite(' abcd-efgh-jk ', 'Al'), { ok: true, household_id: 'h2', name: 'Friends' });
  assert.deepEqual(copy(client.calls.find((c) => c.rpc === 'accept_invite').args), { code: 'ABCDEFGHJK', p_display_name: 'Al' });
  const list = await cloud.listHousehold();
  assert.equal(list.ok, true);
  assert.equal(list.household.name, 'The Smiths');
  assert.equal(list.household.my_role, 'owner');
  assert.deepEqual(list.household.members.map((m) => [m.display_name, m.is_me]), [['Alice', true], ['Bob', false]]);
});

test('certificates: issue, and verify without signing in', async () => {
  const client = mockClient({
    user: null,
    responses: {
      'rpc:verify_certificate': (rec) => ({ data: rec.args.code === 'ABCDEFGHJKLM' ? [{ first_initial: 'A', nation: 'eng', issued_at: '2026-12-09T10:00:00Z', valid: true }] : [{ first_initial: null, nation: null, issued_at: null, valid: false }], error: null })
    }
  });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.verifyCertificate('abcd efgh jklm'), { ok: true, valid: true, first_initial: 'A', nation: 'eng', issued_at: '2026-12-09T10:00:00Z', server_marked: false });
  assert.equal((await cloud.verifyCertificate('WRONG')).valid, false);
  assert.equal((await cloud.verifyCertificate('')).valid, false);
  isFriendly(await cloud.issueCertificate({ first_name: 'Alice' }), 'signed_out');

  const signedIn = mockClient({ user: ALICE, responses: { 'rpc:issue_certificate': { data: 'ABCDEFGHJKLM', error: null } } });
  const b = load({ client: signedIn });
  const r = await b.cloud.issueCertificate({ first_name: ' Alice ', nation: 'eng', parts: { mc: 42 } });
  assert.deepEqual(r, { ok: true, code: 'ABCDEFGHJKLM', link: 'https://site.example/app/verify.html?code=ABCDEFGHJKLM' });
  assert.deepEqual(copy(signedIn.calls[0].args), { p_first_name: 'Alice', p_nation: 'eng', p_parts: { mc: 42 } });
});

test('server marking: start and submit a theory attempt (0017)', async () => {
  const ATT = '3f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
  isFriendly(await load({ client: mockClient({ user: null }) }).cloud.startTestAttempt({ bank: 'dog', nation: 'eng' }), 'signed_out');
  const client = mockClient({
    user: ALICE,
    responses: {
      'rpc:start_test_attempt': { data: { attempt_id: ATT, question_ids: ['l1', 'l2', 'bad id!', 7], expires_at: '2026-12-11T12:00:00Z', resumed: false }, error: null },
      'rpc:submit_test_attempt': (rec) => (rec.args.p_attempt === ATT
        ? { data: { attempt_id: ATT, score: 18, total: 20, blocks: [5, 5, 5, 3], passed: true }, error: null }
        : { data: null, error: { message: 'attempt_not_found', code: 'P0001' } })
    }
  });
  const { cloud } = load({ client });
  const s = await cloud.startTestAttempt({ bank: 'horse', nation: ' sco ' });
  assert.deepEqual(copy(s), { ok: true, attempt_id: ATT, question_ids: ['l1', 'l2'], expires_at: '2026-12-11T12:00:00Z', resumed: false });
  assert.deepEqual(copy(client.calls[0].args), { p_bank: 'dog', p_nation: 'sco' }, 'only the dog or cat bank is asked for');
  const r = await cloud.submitTestAttempt(ATT, { l1: 0, l2: null, l3: 'x', 'no good': 1 });
  assert.deepEqual(copy(r), { ok: true, score: 18, total: 20, blocks: [5, 5, 5, 3], passed: true });
  assert.deepEqual(copy(client.calls[1].args), { p_attempt: ATT, p_answers: { l1: 0, l2: null, l3: null } });
  isFriendly(await cloud.submitTestAttempt('not-a-uuid', {}), 'attempt_not_found');
  isFriendly(await cloud.submitTestAttempt('00000000-0000-4000-8000-000000000000', {}), 'attempt_not_found');
});

test('deleteAccount removes the account, signs out and drops any waiting upload', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const client = mockClient({ user: ALICE, responses: { 'rpc:delete_my_account': { data: null, error: null } } });
  const storage = fakeStorage({ 'trialrun.v1': '{"v":1}' });
  const { cloud } = load({ client, storage });
  await cloud.init();
  const waiting = cloud.pushProgress({ v: 1, xp: 5 });
  assert.deepEqual(await cloud.deleteAccount(), { ok: true });
  isFriendly(await waiting, 'signed_out');
  t.mock.timers.tick(5000);
  await new Promise((r) => setImmediate(r));
  assert.equal(upserts(client).length, 0, 'nothing is uploaded after deletion');
  assert.equal(cloud.user(), null);
  assert.equal(storage.getItem('trialrun.v1'), '{"v":1}', 'progress on the device is left for the app to decide');
});

test('a waiting upload is dropped if a different person signs in, and signOut sends it first', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const client = mockClient({ user: ALICE });
  const { cloud } = load({ client });
  await cloud.init();
  const waiting = cloud.pushProgress({ v: 1, xp: 7 });
  client.authCallback('SIGNED_IN', { user: { id: 'user-2', email: 'bob@example.com' } });
  isFriendly(await waiting, 'signed_out');
  t.mock.timers.tick(5000);
  await new Promise((r) => setImmediate(r));
  assert.equal(upserts(client).length, 0, 'Alice’s progress never reaches Bob’s account');

  const p = cloud.pushProgress({ v: 1, xp: 8 });
  assert.equal((await cloud.signOut()).ok, true);
  assert.equal((await p).ok, true);
  assert.equal(upserts(client).length, 1, 'signing out uploads the waiting copy first');
  assert.equal(upserts(client)[0].ops[0][1].user_id, 'user-2');
});

/* ---------- Puppy prep circles (meet-ups) ---------- */

const MEETUP = { title: 'Before your puppy: checklists', format: 'before', starts_at: '2026-12-20T10:00:00Z', venue: 'Leith Library', area: 'eh6 4ab', max_people: 6, conduct_version: '2026-12' };

test('meet-ups: contact details and addresses are spotted before anything is sent', () => {
  const { cloud } = load({ client: mockClient({ user: ALICE }) });
  for (const t of ['Call 07700 900123', '+44 7700 900123', '555-123-4567', 'EH6 4AB', '12 High Street', '4 Elm Rd', 'Hauptstraße 12',
    'my house', 'Flat 3', 'a@b.com', 'www.example.com', 'https://x.org', '0131 496 0000']) {
    assert.equal(cloud.hasContactDetails(t), true, t);
  }
  for (const t of ['Puppy walk 10.12.2026 10.30', 'Meet near SW1 3pm', 'Inverleith Park, main gate', 'Leith Library',
    '6 puppies walk together', 'Café Rouge, 2 floors', 'Sat 10am at the bandstand', 'Walk 5 dogs on Elm Road', '', null]) {
    assert.equal(cloud.hasContactDetails(t), false, String(t));
  }
  assert.equal(cloud.areaKey('eh6 4ab'), 'EH6');
  assert.equal(cloud.areaKey(' Leith '), 'LEITH');
  assert.equal(cloud.areaKey('St. Albans'), 'ST ALBANS');
  assert.equal(cloud.CONDUCT_VERSION, '2026-12');
  assert.ok(cloud.REPORT_REASONS.includes('home_address'));
});

test('meet-ups: list by area, attendee names only when the server sends them', async () => {
  const client = mockClient({
    user: ALICE,
    responses: {
      'rpc:list_meetups': { data: [
        { id: 'm1', title: 'Prep chat', format: 'before', starts_at: '2026-12-20T10:00:00Z', duration_minutes: 60, venue: 'Leith Library', area: 'EH6', max_people: 6, going: 2, joined: false, mine: false, status: 'open', attendees: null },
        { id: 'm2', title: 'Puppy walk', format: 'walk', starts_at: '2026-12-21T10:00:00Z', duration_minutes: 45, venue: 'Leith Links', area: 'EH6', max_people: 4, going: 2, joined: true, mine: false, status: 'open',
          attendees: [{ id: 'a1', first_name: 'Sam', organiser: true, me: false }, { id: 'a2', first_name: 'Alice', organiser: false, me: true }] }
      ], error: null }
    }
  });
  const { cloud } = load({ client });
  isFriendly(await cloud.listMeetups('  '), 'area_required');
  assert.equal(client.calls.length, 0, 'nothing sent without an area');
  const r = await cloud.listMeetups('eh6 4ab');
  assert.equal(r.ok, true);
  assert.equal(r.area, 'EH6');
  assert.deepEqual(copy(client.calls[0].args), { p_area: 'EH6' }, 'only the district is sent, never the full postcode');
  assert.equal(r.meetups[0].attendees, null);
  assert.deepEqual(r.meetups[1].attendees.map((a) => a.first_name), ['Sam', 'Alice']);
  assert.equal(r.meetups[1].joined, true);
});

test('meet-ups: create checks the form and the code of conduct first', async () => {
  const client = mockClient({ user: ALICE, responses: { 'rpc:create_meetup': { data: 'm9', error: null } } });
  const { cloud } = load({ client });
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { conduct_version: null })), 'conduct_required');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { venue: '12 Ferry Road' })), 'contact_details');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { title: 'Text me 07700 900123' })), 'contact_details');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { max_people: 13 })), 'invalid_input');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { max_people: 1 })), 'invalid_input');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { format: 'party' })), 'invalid_input');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { starts_at: 'not a date' })), 'invalid_input');
  isFriendly(await cloud.createMeetup(Object.assign({}, MEETUP, { area: '' })), 'area_required');
  assert.equal(client.calls.length, 0, 'nothing sent while the form is wrong');
  assert.deepEqual(await cloud.createMeetup(MEETUP), { ok: true, id: 'm9' });
  assert.deepEqual(copy(client.calls[0].args), {
    p_title: 'Before your puppy: checklists', p_format: 'before', p_starts_at: '2026-12-20T10:00:00.000Z', p_venue: 'Leith Library',
    p_area: 'EH6', p_max_people: 6, p_conduct_version: '2026-12', p_duration_minutes: 60
  });
});

test('meet-ups: join, leave, cancel, report and block send the right calls', async () => {
  const client = mockClient({ user: ALICE });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.joinMeetup('m1'), { ok: true });
  assert.deepEqual(await cloud.leaveMeetup('m1'), { ok: true });
  assert.deepEqual(await cloud.cancelMeetup('m2'), { ok: true });
  assert.deepEqual(await cloud.reportMeetup('m1', 'unsafe', '  Venue looked like a home address  '), { ok: true });
  assert.deepEqual(await cloud.reportUser('m1', 'a1', 'harassment'), { ok: true });
  assert.deepEqual(await cloud.reportUser('m1', null, 'other', 'x'.repeat(900)), { ok: true });
  assert.deepEqual(await cloud.blockUser('m1', 'a1'), { ok: true });
  isFriendly(await cloud.reportMeetup('m1', 'because'), 'invalid_input');
  isFriendly(await cloud.joinMeetup(''), 'invalid_input');
  const sent = copy(client.calls).map((c) => [c.rpc, c.args]);
  assert.deepEqual(sent.slice(0, 6), [
    ['join_meetup', { p_meetup: 'm1' }],
    ['leave_meetup', { p_meetup: 'm1' }],
    ['cancel_meetup', { p_meetup: 'm2' }],
    ['report_meetup', { p_meetup: 'm1', p_reason: 'unsafe', p_note: 'Venue looked like a home address' }],
    ['report_user', { p_meetup: 'm1', p_attendee: 'a1', p_reason: 'harassment', p_note: null }],
    ['report_user', { p_meetup: 'm1', p_attendee: null, p_reason: 'other', p_note: 'x'.repeat(500) }]
  ]);
  assert.deepEqual(sent[6], ['block_user', { p_meetup: 'm1', p_attendee: 'a1' }]);
  assert.equal(sent.length, 7);
});

test('meet-ups: database refusals become friendly messages', async () => {
  const codes = ['adult_required', 'name_required', 'meetup_full', 'meetup_closed', 'meetup_not_found', 'too_many_meetups', 'too_many_joins',
    'too_many_reports', 'organiser_cannot_leave', 'bad_time', 'contact_details', 'conduct_required', 'not_allowed'];
  for (const code of codes) {
    const client = mockClient({ user: ALICE, responses: { 'rpc:join_meetup': { data: null, error: { message: code, code: 'P0001' } } } });
    const { cloud } = load({ client });
    const r = await cloud.joinMeetup('m1');
    isFriendly(r, code);
    assert.ok(!r.error.message.includes('P0001'));
  }
  const signedOut = load({ client: mockClient({ user: null }) });
  isFriendly(await signedOut.cloud.listMeetups('EH6'), 'signed_out');
  isFriendly(await signedOut.cloud.getProfile(), 'signed_out');
});

test('meet-ups v2: venue type, town and address patterns are checked before anything is sent', async () => {
  const client = mockClient({ user: ALICE, responses: { 'rpc:create_meetup': { data: 'm10', error: null } } });
  const { cloud } = load({ client });
  assert.deepEqual(copy(cloud.VENUE_TYPES), ['cafe', 'community_hall', 'park_entrance', 'library']);
  for (const t of ['4 Example Way', '12a Sample', 'Cafe at No. 7', "Sam's house", 'Our flat', 'The back garden', 'Unser Haus']) {
    assert.equal(cloud.looksLikeAddress(t), true, t);
  }
  for (const t of ['Testville Library', 'Community hall, room 2', 'Glass House Café', 'Park entrance by the bandstand', '', null]) {
    assert.equal(cloud.looksLikeAddress(t), false, String(t));
  }
  const V2 = Object.assign({}, MEETUP, { venue: 'Testville Library', venue_type: 'library', town: ' Testville ' });
  isFriendly(await cloud.createMeetup(Object.assign({}, V2, { venue_type: 'pub' })), 'invalid_input');
  isFriendly(await cloud.createMeetup(Object.assign({}, V2, { venue: '4 Example Way' })), 'venue_address');
  isFriendly(await cloud.createMeetup(Object.assign({}, V2, { town: '07700 900123' })), 'contact_details');
  assert.equal(client.calls.length, 0, 'nothing sent while the form is wrong');
  assert.deepEqual(await cloud.createMeetup(V2), { ok: true, id: 'm10' });
  assert.deepEqual(copy(client.calls[0].args), {
    p_title: 'Before your puppy: checklists', p_format: 'before', p_starts_at: '2026-12-20T10:00:00.000Z', p_venue: 'Testville Library',
    p_area: 'EH6', p_max_people: 6, p_conduct_version: '2026-12', p_duration_minutes: 60, p_venue_type: 'library', p_town: 'Testville'
  });
});

test('meet-ups v2: rules, the organiser step, waitlist, my meet-ups, check-in, notices and cancelling with a note', async () => {
  const client = mockClient({
    user: ALICE,
    responses: {
      'rpc:meetup_rules': { data: { conduct_version: '2026-12', min_road_stops: 2 }, error: null },
      'rpc:organiser_status': { data: { verified: false, needs_approval: true }, error: null },
      'rpc:organiser_verify': { data: { verified: true }, error: null },
      'rpc:join_meetup_waitlist': { data: 'waitlist', error: null },
      'rpc:my_meetups': { data: [{ id: 'm1', title: 'Prep chat', format: 'before', starts_at: '2026-12-20T10:00:00Z', duration_minutes: 60, venue: 'Testville Library',
        area: 'ZZ1', max_people: 3, going: 3, joined: true, mine: false, status: 'open', attendees: [], venue_type: 'library', town: 'Testville',
        approval: 'approved', waitlist: 2, on_waitlist: false, waitlist_position: null, checkin: null, checkin_open: true, ended: true }], error: null },
      'rpc:my_meetup_notices': { data: [{ id: 'n1', kind: 'cancelled', by: 'organiser', read: false, meetup: { id: 'm2', title: 'Walk' } }], error: null }
    }
  });
  const { cloud } = load({ client });
  assert.equal((await cloud.meetupRules()).rules.min_road_stops, 2);
  assert.equal((await cloud.organiserStatus()).status.needs_approval, true);
  assert.equal((await cloud.organiserVerify(3.7)).status.verified, true);
  assert.deepEqual(await cloud.joinMeetupWaitlist('m1'), { ok: true, state: 'waitlist' });
  const mine = await cloud.myMeetups();
  assert.equal(mine.meetups[0].checkin_open, true);
  assert.equal(mine.meetups[0].venue_type, 'library');
  assert.equal(mine.meetups[0].waitlist, 2);
  assert.deepEqual(await cloud.meetupCheckin('m1', 'ok'), { ok: true });
  assert.deepEqual(await cloud.meetupCheckin('m1', 'not_ok', 'harassment', '  Kept asking for my address  '), { ok: true });
  isFriendly(await cloud.meetupCheckin('m1', 'maybe'), 'invalid_input');
  isFriendly(await cloud.meetupCheckin('m1', 'not_ok', 'because'), 'invalid_input');
  assert.equal((await cloud.meetupNotices()).notices[0].kind, 'cancelled');
  assert.deepEqual(await cloud.meetupNoticesSeen(), { ok: true });
  isFriendly(await cloud.cancelMeetup('m2', 'Ring 07700 900123 instead'), 'contact_details');
  assert.deepEqual(await cloud.cancelMeetup('m2', '  Park closed for an event  '), { ok: true });
  const sent = copy(client.calls).map((c) => [c.rpc, c.args]);
  assert.deepEqual(sent, [
    ['meetup_rules', {}], ['organiser_status', {}], ['organiser_verify', { p_conduct_version: '2026-12', p_road_stops: 3 }],
    ['join_meetup_waitlist', { p_meetup: 'm1' }], ['my_meetups', {}],
    ['meetup_checkin', { p_meetup: 'm1', p_answer: 'ok' }],
    ['meetup_checkin', { p_meetup: 'm1', p_answer: 'not_ok', p_reason: 'harassment', p_note: 'Kept asking for my address' }],
    ['my_meetup_notices', {}], ['meetup_notices_seen', {}],
    ['cancel_meetup', { p_meetup: 'm2', p_note: 'Park closed for an event' }]
  ]);
});

test('meet-ups v2: new database refusals become friendly messages', async () => {
  const codes = ['venue_address', 'venue_type_required', 'town_required', 'too_long', 'outside_daylight', 'organiser_not_verified', 'too_many_upcoming',
    'too_many_cancellations', 'waitlist_full', 'account_too_new', 'road_stops_required', 'checkin_too_early', 'checkin_closed', 'already_checked_in'];
  for (const code of codes) {
    const client = mockClient({ user: ALICE, responses: { 'rpc:join_meetup_waitlist': { data: null, error: { message: code, code: 'P0001' } } } });
    const { cloud } = load({ client });
    isFriendly(await cloud.joinMeetupWaitlist('m1'), code);
  }
});

test('getProfile reads only your own profile', async () => {
  const client = mockClient({ user: ALICE, responses: { 'profiles:select': { data: { first_name: 'Alice', adult_confirmed: true, nation: 'sco', plans_when: null }, error: null } } });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.getProfile(), { ok: true, profile: { first_name: 'Alice', adult_confirmed: true, nation: 'sco', plans_when: null } });
  assert.deepEqual(copy(client.calls[0].ops[1]), ['eq', 'id', 'user-1']);
  const empty = load({ client: mockClient({ user: ALICE }) });
  assert.deepEqual(await empty.cloud.getProfile(), { ok: true, profile: null });
});

/* ---------- Passes (payments) ---------- */

test('passes: listEntitlements reads your own rows that were not refunded', async () => {
  const client = mockClient({ user: ALICE, responses: { 'entitlements:select': { data: [{ pass: 'learner', source: 'stripe', granted_at: '2027-04-20T10:00:00Z', extra: 'x' }], error: null } } });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.listEntitlements(), { ok: true, passes: [{ pass: 'learner', source: 'stripe', granted_at: '2027-04-20T10:00:00Z' }] });
  assert.deepEqual(copy(client.calls[0].ops), [['select', 'pass, source, granted_at'], ['is', 'revoked_at', null]]);
  isFriendly(await load({ client: mockClient({ user: null }) }).cloud.listEntitlements(), 'signed_out');
});

test('passes: householdPass asks the database, and accessToken never leaves the module except as a result', async () => {
  const client = mockClient({ user: ALICE, responses: { 'rpc:household_pass_for_me': { data: true, error: null } }, auth: { getSession: async () => ({ data: { session: { user: ALICE, access_token: 'jwt-123' } }, error: null }) } });
  const env = load({ client });
  assert.deepEqual(await env.cloud.householdPass(), { ok: true, covered: true });
  assert.deepEqual(await env.cloud.accessToken(), { ok: true, token: 'jwt-123' });
  assert.equal(env.logs.length, 0, 'nothing is logged');
  const off = load({ config: null, client: mockClient({ user: ALICE }) });
  isFriendly(await off.cloud.householdPass(), 'disabled');
  isFriendly(await off.cloud.accessToken(), 'disabled');
});

/* ---------- Partner portal ---------- */

const ORG_ROW = { id: 'org-1', name: 'Happy Paws Rescue', type: 'rescue', area: 'Edinburgh', website: 'https://happypaws.example', reg_number: 'SC012345',
  verification: 'pending', verification_note: null, plan: 'pilot', plan_until: null, logo_url: null, colour: '#1B5E8C', welcome: null };

test('partners: every function is a harmless no-op while accounts are off', async () => {
  const client = mockClient({ user: ALICE });
  const env = load({ config: { supabaseUrl: '', supabaseAnonKey: '' }, client });
  const c = env.cloud;
  const results = await Promise.all([
    c.partnerOrgs(), c.createPartnerOrg({ name: 'X', type: 'rescue', area: 'Leith' }), c.updatePartnerOrg('o', { name: 'Y' }), c.listPartnerMembers('o'),
    c.invitePartnerColleague('o'), c.joinPartnerOrg('ABCDEFGHJK'), c.removePartnerMember('o', 'u'), c.createPartnerInvite('o', { reference: 'Pat' }),
    c.revokePartnerInvite('ABCDEFGHJK'), c.partnerDashboard('o'), c.logPartnerExport('o', 1), c.partnerActivity('o'), c.partnerInviteInfo('ABCDEFGHJK'),
    c.joinPartnerCohort('ABCDEFGHJK'), c.setPartnerSharing('o', true, 'x'), c.sharePartnerProgress('o', { stops_done: 1 }), c.myPartnerCohorts(),
    c.leavePartnerCohort('o')
  ]);
  for (const r of results) isFriendly(r, 'disabled');
  assert.equal(client.calls.length, 0);
});

test('partners: links, colour contrast and constants', () => {
  const { cloud } = load({ client: mockClient() });
  assert.equal(cloud.partnerLink(' abcd-efgh-jk '), 'https://site.example/app/#partner=ABCDEFGHJK');
  assert.equal(cloud.colleagueLink('ABCDEFGHJK'), 'https://site.example/app/partners/#join=ABCDEFGHJK');
  const fromPortal = load({ client: mockClient(), config: Object.assign({}, ON, { siteUrl: '' }), href: 'https://host.example/tr/partners/#dash' });
  assert.equal(fromPortal.cloud.partnerLink('ABCDEFGHJK'), 'https://host.example/tr/#partner=ABCDEFGHJK', 'without siteUrl, the app is the folder above the portal');
  assert.equal(cloud.partnerColourOk('#767676'), true);
  assert.equal(cloud.partnerColourOk('#777777'), false);
  assert.equal(cloud.partnerColourOk('#1B5E8C'), true);
  assert.equal(cloud.partnerColourOk('#FFEE88'), false);
  assert.equal(cloud.partnerColourOk('red'), false);
  assert.ok(Math.abs(cloud.contrastWithWhite('#000000') - 21) < 1e-9);
  assert.equal(cloud.PARTNER_SHARE_VERSION, '2026-12', 'must match partner_share_version() in 0004_partners.sql');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0004_partners.sql'), 'utf8');
  assert.ok(sql.includes("select '" + cloud.PARTNER_SHARE_VERSION + "'::text"), 'the database has the same wording version');
  assert.deepEqual(copy(cloud.PARTNER_TYPES), ['rescue', 'breeder', 'club', 'council']);
});

test('partners: create and edit an organisation, checking the form first', async () => {
  const client = mockClient({ user: ALICE, responses: {
    'rpc:create_partner_org': { data: 'org-1', error: null },
    'partner_orgs:update': (rec) => ({ data: rec.ops.some((o) => o[0] === 'eq' && o[2] === 'org-1') ? [{ id: 'org-1' }] : [], error: null }),
    'partner_members:select': { data: [{ role: 'owner', joined_at: '2026-12-10T10:00:00Z', partner_orgs: ORG_ROW }, { role: 'staff', partner_orgs: null }], error: null }
  } });
  const { cloud } = load({ client });
  isFriendly(await cloud.createPartnerOrg({ name: 'Happy Paws', type: 'shop', area: 'Leith' }), 'invalid_input');
  isFriendly(await cloud.createPartnerOrg({ name: 'Call 07700 900123', type: 'rescue', area: 'Leith' }), 'contact_details');
  isFriendly(await cloud.createPartnerOrg({ name: 'Happy Paws', type: 'rescue', area: 'Leith', website: 'javascript:alert(1)' }), 'invalid_input');
  assert.equal(client.calls.length, 0, 'nothing sent while the form is wrong');
  assert.deepEqual(await cloud.createPartnerOrg({ name: '  Happy Paws Rescue ', type: 'rescue', area: 'Edinburgh', website: 'https://happypaws.example', reg_number: 'SC012345' }, 'Olivia'), { ok: true, id: 'org-1' });
  assert.deepEqual(copy(client.calls[0].args), { p_name: 'Happy Paws Rescue', p_type: 'rescue', p_area: 'Edinburgh', p_website: 'https://happypaws.example', p_reg_number: 'SC012345', p_display_name: 'Olivia' });

  isFriendly(await cloud.updatePartnerOrg('org-1', { colour: '#FFEE88' }), 'colour_contrast');
  isFriendly(await cloud.updatePartnerOrg('org-1', { welcome: 'Email us at hi@happypaws.example' }), 'contact_details');
  isFriendly(await cloud.updatePartnerOrg('org-1', { logo_url: 'http://insecure.example/logo.png' }), 'invalid_input');
  assert.deepEqual(await cloud.updatePartnerOrg('org-1', { colour: '#1b5e8c', welcome: ' Welcome! ' }), { ok: true });
  const upd = copy(client.calls.find((c) => c.table === 'partner_orgs'));
  assert.deepEqual(upd.ops[0], ['update', { colour: '#1B5E8C', welcome: 'Welcome!' }], 'only the fields given are sent, never verification or plan');
  isFriendly(await cloud.updatePartnerOrg('org-2', { name: 'Not mine' }), 'not_partner_owner');

  const orgs = await cloud.partnerOrgs();
  assert.equal(orgs.ok, true);
  assert.equal(orgs.orgs.length, 1);
  assert.equal(orgs.orgs[0].name, 'Happy Paws Rescue');
  assert.equal(orgs.orgs[0].my_role, 'owner');
  assert.equal(orgs.orgs[0].verification, 'pending');
});

test('partners: colleagues', async () => {
  const client = mockClient({ user: ALICE, responses: {
    'rpc:create_partner_staff_invite': { data: [{ code: 'STAFFCODE1', expires_at: '2026-12-18T10:00:00Z' }], error: null },
    'rpc:accept_partner_staff_invite': { data: [{ org_id: 'org-1', org_name: 'Happy Paws Rescue' }], error: null },
    'partner_members:select': { data: [{ user_id: 'user-1', display_name: 'Alice', role: 'owner', joined_at: 'x' }, { user_id: 'user-2', display_name: null, role: 'staff', joined_at: 'y' }], error: null }
  } });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.invitePartnerColleague('org-1'), { ok: true, code: 'STAFFCODE1', expires_at: '2026-12-18T10:00:00Z', link: 'https://site.example/app/partners/#join=STAFFCODE1' });
  isFriendly(await cloud.invitePartnerColleague('org-1', 'admin'), 'invalid_input');
  assert.deepEqual(await cloud.joinPartnerOrg('staff-code-1', 'Sam'), { ok: true, org_id: 'org-1', name: 'Happy Paws Rescue' });
  isFriendly(await cloud.joinPartnerOrg('abc'), 'invite_invalid');
  const m = await cloud.listPartnerMembers('org-1');
  assert.deepEqual(m.members.map((x) => [x.display_name, x.role, x.is_me]), [['Alice', 'owner', true], [null, 'staff', false]]);
  assert.deepEqual(await cloud.removePartnerMember('org-1', 'user-2'), { ok: true });
  const sent = copy(client.calls).filter((c) => c.rpc).map((c) => [c.rpc, c.args]);
  assert.deepEqual(sent, [
    ['create_partner_staff_invite', { p_org: 'org-1', p_role: 'staff' }],
    ['accept_partner_staff_invite', { p_code: 'STAFFCODE1', p_display_name: 'Sam' }],
    ['remove_partner_member', { p_org: 'org-1', p_user: 'user-2' }]
  ]);
});

test('partners: invites store an email only with consent; share links store none', async () => {
  const client = mockClient({ user: ALICE, responses: { 'rpc:create_partner_invite': { data: [{ code: 'PATCODE234', expires_at: '2027-03-10T10:00:00Z' }], error: null } } });
  const { cloud } = load({ client });
  isFriendly(await cloud.createPartnerInvite('org-1', { reference: '' }), 'invalid_input');
  isFriendly(await cloud.createPartnerInvite('org-1', { reference: 'Pat 07700 900123' }), 'contact_details');
  isFriendly(await cloud.createPartnerInvite('org-1', { reference: 'Pat', email: 'pat@example.com' }), 'email_consent');
  isFriendly(await cloud.createPartnerInvite('org-1', { reference: 'Pat', email: 'not an email', emailConsent: true }), 'invalid_email');
  assert.equal(client.calls.length, 0);
  assert.deepEqual(await cloud.createPartnerInvite('org-1', { reference: ' Pat (Bramble) ' }),
    { ok: true, code: 'PATCODE234', expires_at: '2027-03-10T10:00:00Z', link: 'https://site.example/app/#partner=PATCODE234' });
  await cloud.createPartnerInvite('org-1', { reference: 'Quinn', email: 'quinn@example.com', emailConsent: true });
  assert.deepEqual(copy(client.calls.map((c) => c.args)), [
    { p_org: 'org-1', p_reference: 'Pat (Bramble)', p_email: null, p_email_consent: false },
    { p_org: 'org-1', p_reference: 'Quinn', p_email: 'quinn@example.com', p_email_consent: true }
  ]);
  assert.deepEqual(await cloud.revokePartnerInvite('patcode234'), { ok: true });
  assert.deepEqual(copy(client.calls[2]), { rpc: 'revoke_partner_invite', args: { p_code: 'PATCODE234' } });
});

test('partners: the dashboard keeps progress only for people who share it', async () => {
  const client = mockClient({ user: ALICE, responses: {
    'rpc:partner_dashboard': { data: [
      { code: 'AAAAAAAAAA', reference: 'Pat', email: null, created_at: 'c1', expires_at: 'e1', status: 'shared', shared: true, sharing_since: 's1', stops_done: 7, test_parts: ['theory', 'hazards', 'diary'], certificate_code: 'CERT12345678', progress_at: 'p1' },
      // A server that wrongly sent progress for someone not sharing: the client drops it anyway.
      { code: 'BBBBBBBBBB', reference: 'Rae', email: 'rae@example.com', created_at: 'c2', expires_at: 'e2', status: 'invited', shared: false, stops_done: 3, test_parts: ['theory'], certificate_code: 'X', progress_at: 'p2' }
    ], error: null },
    'rpc:partner_counts': { data: [{ invites: 2, starts: null, completions: 1 }], error: null }
  } });
  const { cloud } = load({ client });
  const d = await cloud.partnerDashboard('org-1');
  assert.equal(d.ok, true);
  assert.deepEqual(d.counts, { invites: 2, starts: null, completions: 1 });
  assert.deepEqual([d.people[0].stops_done, d.people[0].test_parts, d.people[0].certificate_code], [7, ['theory', 'hazards'], 'CERT12345678']);
  assert.deepEqual([d.people[1].stops_done, d.people[1].test_parts, d.people[1].certificate_code, d.people[1].progress_at, d.people[1].status], [null, null, null, null, 'invited']);
  assert.equal(d.people[1].link, 'https://site.example/app/#partner=BBBBBBBBBB');
  const refused = load({ client: mockClient({ user: ALICE, responses: { 'rpc:partner_dashboard': { data: null, error: { message: 'not_partner_member', code: 'P0001' } } } }) });
  isFriendly(await refused.cloud.partnerDashboard('org-2'), 'not_partner_member');
  assert.deepEqual(await cloud.logPartnerExport('org-1', 2.7), { ok: true });
  assert.deepEqual(copy(client.calls.at(-1)), { rpc: 'log_partner_export', args: { p_org: 'org-1', p_rows: 2 } });
});

test('partners: a person opens an invite, joins, shares, stops sharing and leaves', async () => {
  const client = mockClient({ user: ALICE, responses: {
    'rpc:partner_invite_info': (rec) => ({ data: rec.args.p_code === 'PATCODE234'
      ? [{ valid: true, reason: null, org_name: 'Happy Paws Rescue', org_type: 'rescue', logo_url: 'https://happypaws.example/logo.png', colour: '#1B5E8C', welcome: 'Hello!' }]
      : [{ valid: false, reason: 'org_pending', org_name: null }], error: null }),
    'rpc:accept_partner_invite': { data: [{ org_id: 'org-1', org_name: 'Happy Paws Rescue', org_type: 'rescue', logo_url: null, colour: '#1B5E8C', welcome: 'Hello!', sharing: false }], error: null },
    'rpc:my_partner_cohorts': { data: [{ org_id: 'org-1', org_name: 'Happy Paws Rescue', org_type: 'rescue', joined_at: 'j', sharing: true, sharing_since: 's' }], error: null }
  } });
  const { cloud } = load({ client });
  const info = await cloud.partnerInviteInfo('patcode234');
  assert.deepEqual([info.valid, info.reason, info.org.name, info.org.colour, info.org.welcome], [true, null, 'Happy Paws Rescue', '#1B5E8C', 'Hello!']);
  assert.deepEqual(await cloud.partnerInviteInfo('OTHERCODE2'), { ok: true, valid: false, reason: 'org_pending', org: null });
  assert.deepEqual(await cloud.partnerInviteInfo('x'), { ok: true, valid: false, reason: 'invite_invalid', org: null });
  const j = await cloud.joinPartnerCohort('PATCODE234');
  assert.deepEqual([j.ok, j.org_id, j.org.name, j.sharing], [true, 'org-1', 'Happy Paws Rescue', false]);
  isFriendly(await cloud.setPartnerSharing('org-1', true, '   '), 'consent_required');
  assert.deepEqual(await cloud.setPartnerSharing('org-1', true, 'Happy Paws Rescue will see: road stops done.'), { ok: true });
  assert.deepEqual(await cloud.sharePartnerProgress('org-1', { stops_done: 4, test_parts: ['theory', 'answers'], certificate_code: null, diary: ['secret'], household: ['Jo'] }), { ok: true });
  isFriendly(await cloud.sharePartnerProgress('org-1', { stops_done: 11 }), 'invalid_input');
  const mine = await cloud.myPartnerCohorts();
  assert.deepEqual(mine.cohorts.map((c) => [c.org.name, c.sharing]), [['Happy Paws Rescue', true]]);
  assert.deepEqual(await cloud.setPartnerSharing('org-1', false, 'Stop sharing'), { ok: true });
  assert.deepEqual(await cloud.leavePartnerCohort('org-1', 'Left'), { ok: true });
  const sent = copy(client.calls).filter((c) => c.rpc && !/info|cohorts/.test(c.rpc)).map((c) => [c.rpc, c.args]);
  assert.deepEqual(sent, [
    ['accept_partner_invite', { p_code: 'PATCODE234' }],
    ['set_partner_sharing', { p_org: 'org-1', p_granted: true, p_wording: 'Happy Paws Rescue will see: road stops done.', p_version: '2026-12' }],
    ['share_partner_progress', { p_org: 'org-1', p_stops: 4, p_parts: ['theory'], p_certificate: null }],
    ['set_partner_sharing', { p_org: 'org-1', p_granted: false, p_wording: 'Stop sharing', p_version: '2026-12' }],
    ['leave_partner_cohort', { p_org: 'org-1', p_wording: 'Left' }]
  ], 'only stops, test parts and a certificate code are ever sent: no answers, diary or household');
});

test('partners: invite info works signed out; database refusals become friendly messages', async () => {
  const client = mockClient({ user: null, responses: { 'rpc:partner_invite_info': { data: [{ valid: false, reason: 'invite_expired' }], error: null } } });
  const { cloud } = load({ client });
  assert.deepEqual(await cloud.partnerInviteInfo('PATCODE234'), { ok: true, valid: false, reason: 'invite_expired', org: null });
  isFriendly(await cloud.joinPartnerCohort('PATCODE234'), 'signed_out');
  for (const code of ['org_pending', 'org_rejected', 'invite_revoked', 'invite_used', 'invite_expired', 'too_many_invites', 'plan_limit', 'plan_lapsed', 'seat_limit',
    'not_partner_member', 'not_partner_owner', 'last_owner', 'too_many_orgs', 'too_many_cohorts', 'consent_required', 'email_consent']) {
    const c2 = mockClient({ user: ALICE, responses: { 'rpc:create_partner_invite': { data: null, error: { message: code, code: 'P0001' } } } });
    const r = await load({ client: c2 }).cloud.createPartnerInvite('org-1', { reference: 'Pat' });
    isFriendly(r, code);
  }
});

test('store readiness: the demo sign-in token hash, and the AI helper consent kind', async () => {
  const client = mockClient({ user: null });
  const { cloud } = load({ client });
  isFriendly(await cloud.signInWithTokenHash('', 'magiclink'), 'invalid_code');
  isFriendly(await cloud.signInWithTokenHash('abc def<script>', 'magiclink'), 'invalid_code');
  isFriendly(await cloud.signInWithTokenHash('hashed-token-123', 'email_change'), 'invalid_code');
  assert.equal(client.calls.length, 0, 'nothing is sent for a bad token or type');
  const r = await cloud.signInWithTokenHash('hashed-token-123', 'magiclink');
  assert.equal(r.ok, true);
  assert.equal(r.user.email, ALICE.email);
  assert.deepEqual(copy(client.calls[0]), { auth: 'verifyOtp', a: { token_hash: 'hashed-token-123', type: 'magiclink' } });

  const signedIn = mockClient({ user: ALICE });
  const b = load({ client: signedIn });
  assert.equal((await b.cloud.recordConsent('ai_helper', true, 'I agree that my questions go to Anthropic.')).ok, true);
  const ins = signedIn.calls.find((c) => c.table === 'consents');
  assert.deepEqual(copy(ins.ops[0][1]), { user_id: ALICE.id, kind: 'ai_helper', granted: true, wording: 'I agree that my questions go to Anthropic.' });
});
