/* Referrals and gifting (the referrals flag; docs/referrals.md): the Me card, Invite a friend (#ref= links), gifting a
   pass through the payments Worker, redeeming gift and partner codes on the redeem screen, store builds, and the admin
   console's Codes and referrals tab, with a stand-in database and a stand-in payments Worker. The stand-in answers the
   0033_referrals.sql functions in small; the real rules (hashing, single use, self-referral, devices, households, caps,
   rate limits, the audit log, refunds) are tested in supabase/tests/referrals_check.sql, and the Worker's /gift and
   webhook in worker/payments/test/payments.test.ts.
   Covers: the flag off (nothing fetched, #ref= ignored, Me unchanged, no calls), the flag on (Me card; the invite link
   holds a random code only; counts; the placeholder rule; copying), following a #ref= link signed out and then signed
   in, linking it (the device id sent, never in the link), self-referral refused, the thank-you badge, buying a gift
   (normal prices, unticked consent required, contact details refused, the Worker asked with the gift id and consent),
   back from Checkout, the code shown once and replaced behind a confirm step, redeeming it with the backers flag off,
   own gift refused, a partner code issued in the admin tab and redeemed once, store builds (no gift buying, no code
   box), the admin tab (rule, partner codes, referrals, gifts, log), German, 320 px.
   All people are made up (example.test addresses). Nothing leaves the test server and the stand-ins.
   Run with: NODE_PATH=$(npm root -g) node tests/referrals.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'referrals');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const served = [];
const server = http.createServer((req, res) => {
  served.push(req.url);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const SUPA = 'https://proj.supabase.co', PAY = 'https://pay.example.test';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const cfg = (flags = {}, extra = {}) => CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(Object.assign({ supabaseUrl: SUPA, supabaseAnonKey: 'anon' }, extra))}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
const OFF = cfg({}), ON = cfg({ referrals: true }), PAYON = cfg({ referrals: true, payments: true }, { paymentsUrl: PAY });

/* ---------- The stand-in database (0033 in small) ---------- */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rand = (n) => Array.from({ length: n }, () => ALPHA[crypto.randomInt(32)]).join('');
const newCode = () => rand(16).replace(/(.{4})(?!$)/g, '$1-');
const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
class Fail extends Error {}
const raise = (c) => { throw new Fail(c); };
const DB = { users: { 'u-admin': { role: 'admin' }, 'u-ann': {}, 'u-bob': {}, 'u-cat': {}, 'u-dan': {} }, links: {}, devices: {}, refs: [], gifts: [], pcodes: [], ents: [], calls: [], log: [],
  rule: { id: 'default', active: true, placeholder: true, reward_kind: 'badge', qualifying_step: 'certificate_issued', monthly_cap: 3, total_cap: 20, max_account_age_days: 30, store_ok: true, note: 'Placeholder until the owner decides.' } };
const admin = (uid, reason) => { if ((DB.users[uid] || {}).role !== 'admin') raise('not_admin'); if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required'); };
const ruleJson = () => ({ reward: DB.rule.reward_kind, step: DB.rule.qualifying_step, monthly_cap: DB.rule.monthly_cap, total_cap: DB.rule.total_cap, placeholder: DB.rule.placeholder, store_ok: DB.rule.store_ok });
const giftJson = (g) => ({ id: g.id, pass: g.pass, message: g.message, send_on: g.send_on, status: g.revoked ? 'revoked' : g.redeemed_by ? 'redeemed' : g.status, revealed: !!g.code, hint: g.code ? norm(g.code).slice(-4) : null,
  reissues_left: 3 - g.reissues, redeemed_at: g.redeemed_at || null, created_at: g.created_at, paid_at: g.paid_at || null });
const log = (action, type, id, detail) => DB.log.push({ id: DB.log.length + 1, at: new Date().toISOString(), action, subject_type: type, subject_id: id, detail: detail || {} });
const RPC = {
  my_admin_role: (uid) => ((DB.users[uid] || {}).role || null),
  admin_dashboard: (uid) => { admin(uid); return {}; },
  referral_my_link: (uid, a) => {
    if (!DB.links[uid]) DB.links[uid] = { code: rand(10), revoked: false };
    if (a.p_device) (DB.devices[a.p_device] = DB.devices[a.p_device] || new Set()).add(uid);
    const mine = DB.refs.filter((r) => r.referrer === uid), L = DB.links[uid];
    return { code: L.revoked ? null : L.code, revoked: L.revoked, rule: ruleJson(), joined: mine.length, waiting: mine.filter((r) => r.status === 'pending').length,
      rewarded: mine.filter((r) => r.status === 'rewarded').length, month_rewards: mine.filter((r) => r.status === 'rewarded').length, capped: false };
  },
  referral_accept: (uid, a) => {
    const owner = Object.keys(DB.links).find((k) => DB.links[k].code === a.p_code && !DB.links[k].revoked);
    if (!owner) return { ok: false, error: 'code_invalid' };
    if (owner === uid) return { ok: false, error: 'self_referral' };
    if (!/^[A-Za-z0-9-]{16,64}$/.test(a.p_device || '')) return { ok: false, error: 'device_required' };
    if ((DB.devices[a.p_device] || new Set()).has(owner)) return { ok: false, error: 'same_device' };
    if (DB.refs.some((r) => r.referred === uid)) return { ok: true, already: true, status: 'pending', rule: ruleJson() };
    DB.refs.push({ id: crypto.randomUUID(), referrer: owner, referred: uid, device: a.p_device, status: 'pending', created_at: new Date().toISOString() });
    log('referral_linked', 'referral', DB.refs.at(-1).id);
    return { ok: true, status: 'pending', rule: ruleJson() };
  },
  referral_mine: (uid) => { const r = DB.refs.find((x) => x.referred === uid); return { referred: !!r, status: r ? r.status : null, rule: ruleJson() }; },
  gift_create: (uid, a) => {
    if (!['learner', 'household'].includes(a.p_pass)) raise('invalid_input');
    if (a.p_message && /@|\d{7,}/.test(a.p_message)) raise('contact_details');
    const g = { id: crypto.randomUUID(), buyer: uid, pass: a.p_pass, message: a.p_message || null, send_on: a.p_send_on || null, status: 'pending', code: null, reissues: 0, created_at: new Date().toISOString() };
    DB.gifts.push(g); return { id: g.id };
  },
  gift_mine: (uid) => DB.gifts.filter((g) => g.buyer === uid && g.status !== 'cancelled').map(giftJson),
  gift_reveal: (uid, a) => { const g = DB.gifts.find((x) => x.id === a.p_gift && x.buyer === uid && x.status === 'paid' && !x.redeemed_by && !x.revoked); if (!g) raise('not_found'); if (g.code) raise('already_revealed'); g.code = newCode(); return { code: g.code, gift: giftJson(g) }; },
  gift_new_code: (uid, a) => { const g = DB.gifts.find((x) => x.id === a.p_gift && x.buyer === uid && x.status === 'paid' && !x.redeemed_by && !x.revoked); if (!g) raise('not_found'); if (g.code && g.reissues >= 3) raise('too_many_codes'); if (g.code) g.reissues++; g.code = newCode(); return { code: g.code, gift: giftJson(g) }; },
  gift_cancel: (uid, a) => { const g = DB.gifts.find((x) => x.id === a.p_gift && x.buyer === uid && x.status === 'pending'); if (!g) raise('not_found'); g.status = 'cancelled'; g.message = null; return null; },
  backer_redeem: (uid, a) => {
    const c = norm(a.p_code);
    const g = DB.gifts.find((x) => x.code && norm(x.code) === c);
    if (g) {
      if (g.revoked || g.status !== 'paid') return { ok: false, error: 'code_invalid' };
      if (g.buyer === uid) return { ok: false, error: 'own_gift' };
      if (g.redeemed_by) return g.redeemed_by === uid ? { ok: true, already: true, kind: 'gift', pass: g.pass } : { ok: false, error: 'code_used' };
      Object.assign(g, { redeemed_by: uid, redeemed_at: new Date().toISOString() }); DB.ents.push({ user: uid, pass: g.pass, source: 'gift' });
      return { ok: true, kind: 'gift', pass: g.pass, message: g.message };
    }
    const pc = DB.pcodes.find((x) => norm(x.code) === c);
    if (pc) {
      if (pc.revoked_at) return { ok: false, error: 'code_invalid' };
      if (Date.parse(pc.expires_at) <= Date.now()) return { ok: false, error: 'code_expired' };
      if (pc.users.includes(uid)) return { ok: true, already: true, kind: 'partner', pass: pc.pass };
      if (pc.uses >= pc.max_uses) return { ok: false, error: 'code_used_up' };
      pc.uses++; pc.users.push(uid); DB.ents.push({ user: uid, pass: pc.pass, source: 'partner' });
      return { ok: true, kind: 'partner', pass: pc.pass };
    }
    return { ok: false, error: 'code_invalid' };
  },
  admin_referrals_overview: (uid) => {
    admin(uid);
    const by = (list, f) => list.reduce((o, x) => { const k = f(x); if (k) o[k] = (o[k] || 0) + 1; return o; }, {});
    return { rule: Object.assign({}, DB.rule), referrals: by(DB.refs, (x) => x.status), blocked: {}, refused: {}, rewards_month: DB.refs.filter((x) => x.status === 'rewarded').length,
      gifts: by(DB.gifts, (g) => giftJson(g).status), refund_after_redeem: 0,
      partner_codes: DB.pcodes.map((pc) => ({ id: pc.id, label: pc.label, kind: pc.kind, org: null, org_name: null, hint: norm(pc.code).slice(-4), pass: pc.pass, max_uses: pc.max_uses, uses: pc.uses, expires_at: pc.expires_at, revoked_at: pc.revoked_at, created_at: pc.created_at })),
      audit: DB.log.slice().reverse() };
  },
  admin_referrals_list: (uid, a) => { admin(uid); return DB.refs.filter((x) => !a.p_status || x.status === a.p_status).map((x) => ({ id: x.id, status: x.status, block_reason: null, created_at: x.created_at, decided_at: null, referrer: x.referrer, referred: x.referred, reward: x.status === 'rewarded' ? { kind: 'badge', revoked: false } : null })); },
  admin_gifts_find: (uid, a) => { admin(uid, a.p_reason); log('gift_lookup', 'gift', a.p_hint); return DB.gifts.filter((g) => g.code && norm(g.code).slice(-4) === norm(a.p_hint)).map((g) => ({ id: g.id, pass: g.pass, status: giftJson(g).status, hint: norm(a.p_hint), created_at: g.created_at, redeemed_at: g.redeemed_at || null, sandbox: true })); },
  admin_gift_revoke: (uid, a) => { admin(uid, a.p_reason); if (a.p_confirm !== 'REVOKE') raise('confirm_required'); const g = DB.gifts.find((x) => x.id === a.p_gift); if (!g) raise('not_found'); g.revoked = true; DB.ents = DB.ents.filter((e) => !(e.source === 'gift' && e.user === g.redeemed_by)); log('gift_revoked', 'gift', g.id); return null; },
  admin_referral_revoke: (uid, a) => { admin(uid, a.p_reason); if (a.p_confirm !== 'REVOKE') raise('confirm_required'); const r = DB.refs.find((x) => x.id === a.p_referral); if (!r) raise('not_found'); r.status = 'revoked'; log('referral_revoked', 'referral', r.id); return null; },
  admin_referral_link_revoke: (uid, a) => { admin(uid, a.p_reason); const L = DB.links[a.p_user]; if (!L || L.revoked) raise('not_found'); L.revoked = true; log('link_revoked', 'link', a.p_user); return null; },
  admin_partner_code_issue: (uid, a) => {
    admin(uid, a.p_reason);
    if (!a.p_label || a.p_label.length < 2 || !(a.p_max_uses >= 1) || !/^\d{4}-\d{2}-\d{2}$/.test(a.p_expires || '')) raise('invalid_input');
    if (/@/.test(a.p_label)) raise('contact_details');
    const pc = { id: crypto.randomUUID(), label: a.p_label, kind: a.p_kind, pass: a.p_pass, code: newCode(), max_uses: a.p_max_uses, uses: 0, users: [], expires_at: a.p_expires + 'T23:59:59Z', revoked_at: null, created_at: new Date().toISOString() };
    DB.pcodes.push(pc); log('partner_code_issued', 'partner_code', pc.id, { max_uses: pc.max_uses, pass: pc.pass }); return { id: pc.id, code: pc.code };
  },
  admin_partner_code_revoke: (uid, a) => { admin(uid, a.p_reason); const pc = DB.pcodes.find((x) => x.id === a.p_code && !x.revoked_at); if (!pc) raise('not_found'); pc.revoked_at = new Date().toISOString(); log('partner_code_revoked', 'partner_code', pc.id); return null; },
  admin_referral_rule_set: (uid, a) => { admin(uid, a.p_reason); Object.assign(DB.rule, { reward_kind: a.p_reward, qualifying_step: a.p_step, monthly_cap: a.p_monthly_cap, total_cap: a.p_total_cap, max_account_age_days: a.p_max_age_days, store_ok: !!a.p_store_ok, note: a.p_note, placeholder: false }); log('rule_set', 'rule', 'default', { reward: a.p_reward }); return Object.assign({}, DB.rule); }
};
/* The payments Worker in small: /gift makes a stand-in Checkout page, and (as Stripe's webhook would) marks the gift paid. */
const W = { calls: [], gifts: [] };

const STUB = `(function () {
  var uid = window.__uid || "", u = uid ? { id: uid, email: uid + "@example.test" } : null, subs = [];
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = {
    enabled: true,
    init: function () { return okP({ user: u }); }, user: function () { return u; },
    onChange: function (f) { subs.push(f); if (u) setTimeout(function () { f(u, "INITIAL_SESSION"); }, 0); return function () {}; },
    signIn: function () { return okP(); }, signOut: function () { u = null; subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return okP(); },
    accessToken: function () { return u ? okP({ token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out" } }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); }, mergeOnFirstSignIn: function () { return okP({ source: "device" }); },
    listHousehold: function () { return okP({ household: null }); }, getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ passes: [] }); }, householdPass: function () { return okP({ covered: false }); }
  };
})();`;
const DONE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true } };
const NATIVE = () => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: {} }; };

(async () => {
  await new Promise((r) => server.listen(0, r));
  URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  /* Gifts are paused in prices.json while the plan is monthly (gifts.onSale false); the gift flow is tested with a stand-in that switches them on. */
  const GIFTPRICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/prices.json'), 'utf8')); GIFTPRICES.gifts.onSale = true;
  const mk = async ({ uid = '', config = ON, width = 390, height = 844, locale = 'en-GB', native = false, storage = null, gifts = true } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block', storageState: storage || undefined });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    await ctx.addInitScript((s) => { try { if (!localStorage.getItem('trialrun.v1')) localStorage.setItem('trialrun.v1', JSON.stringify(s)); } catch (e) { /* about:blank */ } }, DONE);
    if (native) await ctx.addInitScript(NATIVE);
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/rest)(?!pay\.example\.test)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Stand-in</title><p>Stand-in page</p>' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    if (gifts) await ctx.route('**/content/en/prices.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(GIFTPRICES) }));
    await ctx.route(SUPA + '/rest/v1/**', (r) => {
      const req = r.request(), url = req.url(), auth = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      const name = (url.split('/rpc/')[1] || url.split('/rest/v1/')[1]).split('?')[0], who = auth.startsWith('tok-') ? auth.slice(4) : '';
      const args = JSON.parse(req.postData() || '{}');
      DB.calls.push({ name, who, args });
      if (!RPC[name]) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202"}' });
      if (!who) return r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"42501","message":"permission denied"}' });
      try { r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RPC[name](who, args)) }); }
      catch (e) { if (e instanceof Fail) r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) }); else throw e; }
    });
    await ctx.route(PAY + '/**', (r) => {
      const req = r.request(), u = new globalThis.URL(req.url()), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json' };
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      W.calls.push({ path: u.pathname, body, auth: req.headers().authorization || '' });
      const send = (status, data) => r.fulfill({ status, headers, body: JSON.stringify(data) });
      if (u.pathname === '/gift') {
        if (body.consent !== true) return send(400, { error: 'consent_required' });
        const who = (req.headers().authorization || '').replace(/^Bearer tok-/, ''), g = DB.gifts.find((x) => x.id === body.gift && x.buyer === who && x.status === 'pending');
        if (!g) return send(404, { error: 'not_found' });
        W.gifts.push(body); g.status = 'paid'; g.paid_at = new Date().toISOString();   /* the webhook's gift_mark_paid */
        return send(200, { url: 'https://checkout.stripe.com/c/pay/cs_test_gift', id: 'cs_test_gift' });
      }
      return send(200, { ok: true });
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource|Service Worker/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const view = (p) => p.evaluate(() => TR.S.view);
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const calls = (name) => DB.calls.filter((c) => c.name === name);
  const open = async (p, hash) => { await p.goto(URL + (hash ? '#' + hash : '')); await until(p, () => window.TR && TR.ready === true); };
  const refFetched = () => served.some((u) => /features\/referrals\//.test(u));

  /* ---------- 0. Static ---------- */
  const FLAGS = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8'), REMOTE = fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8'), MAIN = fs.readFileSync(path.join(ROOT, 'js/app/main.js'), 'utf8');
  check(/\n\s*referrals: false,/.test(FLAGS) && /\n\s*referrals: false,?\n/.test(CONFIG), 'the referrals flag defaults to false in flags.js and config.js');
  check(/referrals:\s*\{ off: true,\s*on: false \}/.test(REMOTE), 'remote flags may only switch referrals off');
  const iRef = MAIN.indexOf('import("./features/referrals/index.js")'), iHints = MAIN.indexOf('import "./core/remote-flags.js";');
  check(iRef > 0 && iRef < iHints && /later\(on\("referrals"\), "referralsGifts"/.test(MAIN), 'the referral modules are later(...) lines before the fetch hints');
  const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-referrals.json'), 'utf8'));
  check(/placeholder/i.test(EN['referrals.placeholder_note']) && !/£|€|\d+%/.test(Object.values(EN).join(' ')), 'the reward wording is labelled a placeholder and names no money amount');

  /* ---------- 1. Flag off: nothing loads, #ref= is ignored, Me unchanged ---------- */
  let p = await mk({ uid: 'u-ann', config: OFF });
  const code0 = 'ABCDEFGHJK';
  await open(p, 'ref=' + code0);
  await p.waitForTimeout(400);
  check(!refFetched(), 'flag off: no referral module is fetched');
  check(!served.some((u) => /features\/backers\.js/.test(u)), 'flag off (and backers off): the redeem screen module is not fetched either');
  check(await view(p) !== 'invited' && (await p.evaluate(() => localStorage.getItem('trialrun.referrals.v1'))) === null, 'flag off: a #ref= link is ignored and nothing is stored');
  await p.click('#tabs button[data-go="me"]');
  await p.waitForTimeout(200);
  check(await p.locator('#rf-me').count() === 0 && !/Gift a pass|Invite a friend/.test(await text(p, '#view')), 'flag off: Me has no Gifts and friends card');
  check(DB.calls.every((c) => !/referral|gift/.test(c.name)), 'flag off: no referral or gift calls', DB.calls.map((c) => c.name));
  await p.context().close();
  p = await mk({ uid: 'u-admin', config: OFF, width: 1280 });
  await p.goto(URL + 'admin/#referrals');
  await p.waitForFunction(() => window.TRAdmin && TRAdmin.ST.phase === 'main', null, { timeout: 8000 });
  await p.waitForTimeout(300);
  check(await p.locator('[data-tab="referrals"]').count() === 0 && await p.locator('#rr-over').count() === 0, 'flag off: no Codes and referrals tab, even for an admin');
  await p.context().close();

  /* ---------- 2. Invite a friend ---------- */
  p = await mk({ uid: 'u-ann' });
  await open(p);
  await p.click('#tabs button[data-go="me"]');
  await ME.openMeFor(p, '#rf-me'); await p.waitForSelector('#rf-me');
  const meText = await text(p, '#rf-me');
  check(/Invite a friend/.test(meText) && /Redeem a code/.test(meText) && !/Gift a pass/.test(meText), 'flag on, payments off: Me offers Invite a friend and Redeem a code, no gift buying', meText);
  await shot(p, 'me.png');
  await p.click('#rf-me [data-go="invite"]');
  await p.waitForSelector('#rf-link');
  const annLink = await p.inputValue('#rf-url');
  const annCode = DB.links['u-ann'].code;
  check(annLink === URL + '#ref=' + annCode && !/ann|example|u-/.test(annLink.split('#')[1]), 'the invite link holds only a random code (no name, email or account id)', annLink);
  const annDevice = calls('referral_my_link')[0].args.p_device;
  check(/^[A-Za-z0-9-]{16,64}$/.test(annDevice) && !annLink.includes(annDevice), 'a random install id goes with the request, never in the link');
  check(/Joined with your link: 0/.test(await text(p, '#rf-counts')) && /We only show numbers/.test(await text(p, '#rf-counts')), 'counts only');
  check(/Not final/.test(await text(p, '#rf-rule')) && /earning their certificate/.test(await text(p, '#rf-rule')) && /Nothing for sign-ups alone/.test(await text(p, '#rf-rule')), 'the rule is shown, labelled a placeholder, rewarding the step and never sign-up alone');
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await p.click('[data-act="rfcopy"]');
  await until(p, () => /Copied|Could not copy/.test(document.querySelector('#rf-copy-msg').innerText));
  check(/Copied/.test(await text(p, '#rf-copy-msg')), 'copying the link says so in a live region');
  check(!(await overflow(p)), 'invite screen: no sideways scrolling');
  await shot(p, 'invite.png');
  /* her own link on her own account and device */
  await open(p, 'ref=' + annCode);
  await p.waitForSelector('#rf-invited');
  await p.click('[data-act="rfaccept"]');
  await p.waitForSelector('#rf-msg');
  check(/your own invite link/.test(await text(p, '#rf-msg')) && !DB.refs.length, 'self-referral is refused');
  await p.context().close();

  /* ---------- 3. Following a link: signed out, then signed in ---------- */
  const accepts = calls('referral_accept').length;
  p = await mk({ uid: '' });
  await open(p, 'ref=' + annCode.toLowerCase());
  await p.waitForSelector('#rf-invited');
  check(await view(p) === 'invited' && /Sign in or make an account/.test(await text(p, '#rf-invited')) && await p.locator('[data-act="rfaccept"]').count() === 0, 'signed out: the invite waits, with a sign-in prompt');
  check(JSON.parse(await p.evaluate(() => localStorage.getItem('trialrun.referrals.v1'))).ref === annCode, 'the code waits on this device, tidied');
  check(calls('referral_accept').length === accepts, 'nothing is linked without the person signing in and tapping Link');
  await shot(p, 'invited-signed-out.png');
  const storage = await p.context().storageState();
  await p.context().close();
  p = await mk({ uid: 'u-bob', storage });
  await open(p);
  await p.click('#tabs button[data-go="me"]');
  await ME.openMeFor(p, '#rf-me-invited'); await p.waitForSelector('#rf-me-invited');
  await p.click('#rf-me-invited [data-go="invited"]');
  await p.waitForSelector('[data-act="rfaccept"]');
  check(/your friend gets a thank-you once you reach this step: earning their certificate/i.test(await text(p, '#rf-invited')) && /do not see your name/.test(await text(p, '#rf-invited')), 'signed in: what linking means, and what the friend sees');
  await p.click('[data-act="rfaccept"]');
  await p.waitForSelector('#rf-ok');
  const acc = calls('referral_accept').at(-1);
  check(DB.refs.length === 1 && DB.refs[0].referrer === 'u-ann' && DB.refs[0].referred === 'u-bob' && acc.args.p_code === annCode && /^[A-Za-z0-9-]{16,64}$/.test(acc.args.p_device) && acc.args.p_device !== annDevice, 'Link: the referral is made with the code and this device id', acc.args);
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'rf-ok', 'the result gets the focus');
  check(!JSON.parse(await p.evaluate(() => localStorage.getItem('trialrun.referrals.v1'))).ref, 'the waiting code is cleared once linked');
  await p.context().close();

  /* ---------- 4. The friend reaches the step: a thank-you, counts only ---------- */
  DB.refs[0].status = 'rewarded';
  p = await mk({ uid: 'u-ann' });
  await open(p, 'invite');
  await p.waitForSelector('#rf-counts');
  check(/Joined with your link: 1\. Still to finish the course: 0\. Thank-yous earned: 1/.test(await text(p, '#rf-counts')) && !/bob/.test(await text(p, '#view')), 'counts update; who joined is never shown', await text(p, '#rf-counts'));
  await until(p, () => !!TR.S.badges.goodneighbour);
  check(true, 'the Good neighbour badge is earned');
  await p.context().close();

  /* ---------- 5. Gift a pass ---------- */
  p = await mk({ uid: 'u-ann', config: PAYON, gifts: false });
  await open(p);
  await p.evaluate(() => TR.go('giftbuy'));
  await p.waitForSelector('#gf-nosale');
  check(/paused while we move to the monthly plan/.test(await text(p, '#gf-nosale')) && await p.locator('#gf-form').count() === 0, 'gifts are paused while prices.json has them off (the monthly plan)');
  await p.context().close();
  p = await mk({ uid: 'u-ann', config: PAYON });
  await open(p);
  await p.click('#tabs button[data-go="me"]');
  await ME.openMeFor(p, '#rf-me [data-go="giftbuy"]'); await p.waitForSelector('#rf-me [data-go="giftbuy"]');
  await p.click('#rf-me [data-go="giftbuy"]');
  await p.waitForSelector('#gf-form');
  const opts = await p.$$eval('#gf-form input[name="gf-pass"]', (xs) => xs.map((x) => x.parentElement.innerText.trim()));
  check(opts[0] === `Monthly plan for ${GIFTPRICES.gifts.months} months, $${(6.99 * GIFTPRICES.gifts.months).toFixed(2)}` && opts[1] === `Monthly plan + second person for ${GIFTPRICES.gifts.months} months, $${(9.99 * GIFTPRICES.gifts.months).toFixed(2)}`, 'gift prices: months of the normal monthly price', opts);
  check(!(await p.isChecked('#gf-consent')), 'the consent box starts unticked');
  await p.check('input[name="gf-pass"][value="household"]');
  await p.fill('#gf-message', 'Call me on 07700900123');
  await p.click('[data-act="gfpay"]');
  await p.waitForSelector('#gf-msg');
  check(/Tick the box/.test(await text(p, '#gf-msg')) && !calls('gift_create').length && !W.calls.length, 'without consent nothing is created or charged');
  await p.check('#gf-consent');
  await p.click('[data-act="gfpay"]');
  await until(p, () => /phone numbers/.test((document.querySelector('#gf-msg') || {}).innerText || ''));
  check(!W.gifts.length, 'a message with contact details is refused before payment');
  await p.fill('#gf-message', 'Happy dog day!');
  const sendOn = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  await p.fill('#gf-date', sendOn);
  if (!(await p.isChecked('#gf-consent'))) await p.check('#gf-consent');
  check(!(await overflow(p)), 'gift form: no sideways scrolling');
  await shot(p, 'giftbuy.png');
  await Promise.all([p.waitForURL(/checkout\.stripe\.com/), p.click('[data-act="gfpay"]')]);
  const made = calls('gift_create').at(-1).args, wg = W.gifts.at(-1), wcall = W.calls.find((c) => c.path === '/gift' && c.body.gift === wg.gift);
  check(made.p_pass === 'household' && made.p_message === 'Happy dog day!' && made.p_send_on === sendOn, 'gift_create: the pass, the message and the date', made);
  check(wg.gift === DB.gifts.at(-1).id && wg.market === 'uk' && wg.consent === true && /^[0-9a-f-]{36}$/.test(wg.requestId) && wcall.auth === 'Bearer tok-u-ann' && !('amount' in wg) && !('price' in wg), 'the Worker gets the gift id, market and consent, never a price', wg);
  await p.goto(URL + '?gift=cs_test_' + 'a'.repeat(24) + '#gifts');
  await p.waitForSelector('#gf-list');
  check(/Thank you/.test(await text(p, '#gf-back')) && !/gift=/.test(p.url()), 'back from Checkout: thanks, and the address is tidied', p.url());
  const card = await text(p, '#gf-list li');
  check(/Paid/.test(card) && /Monthly plan \+ second person/.test(card) && /Happy dog day!/.test(card) && /plan to give it on/.test(card), 'Your gifts: paid, with the message and date', card);
  await p.click('[data-act="gfreveal"]');
  await p.waitForSelector('[id^="gf-code-"]');
  const giftCode = await p.inputValue('[id^="gf-code-"]'), giftLink = await p.inputValue('[id^="gf-link-"]');
  check(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(giftCode) && giftLink === URL + '#redeem=' + encodeURIComponent(giftCode) && /cannot show it again/.test(await text(p, '#gf-list')), 'the code is shown once, with a link that fills it in', giftLink);
  await shot(p, 'gift-code.png');
  await p.reload(); await until(p, () => window.TR && TR.ready === true);
  await p.waitForSelector('#gf-list');
  check(await p.locator('[id^="gf-code-"]').count() === 0 && new RegExp('Code ending ' + norm(giftCode).slice(-4)).test(await text(p, '#gf-list')), 'after a reload only the last four characters are shown');
  await p.click('[data-act="gfnewask"]');
  await p.waitForSelector('#gf-confirm');
  check(/stops working at once/.test(await text(p, '#gf-confirm')) && /3 more times/.test(await text(p, '#gf-confirm')), 'a new code needs a confirm step that says the old one stops working');
  await p.click('[data-act="gfnew"]');
  await p.waitForSelector('[id^="gf-code-"]');
  const giftCode2 = await p.inputValue('[id^="gf-code-"]');
  check(giftCode2 !== giftCode && DB.gifts.at(-1).reissues === 1, 'a new code replaces the old one');
  check(!(await overflow(p)), 'Your gifts: no sideways scrolling');
  await p.context().close();

  /* ---------- 6. Redeeming, with the backers flag off ---------- */
  p = await mk({ uid: 'u-ann', config: ON });
  await open(p, 'redeem=' + encodeURIComponent(giftCode2));
  await p.waitForSelector('#bk-form');
  check(/Redeem a code/.test(await text(p, '#view h1')), 'the redeem screen, for any code, with backers off');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-msg');
  check(/a gift you bought/.test(await text(p, '#bk-msg')), 'the buyer cannot redeem their own gift', await text(p, '#bk-msg'));
  await p.context().close();
  p = await mk({ uid: 'u-bob', config: ON });
  await open(p, 'redeem=' + encodeURIComponent(giftCode));
  await p.waitForSelector('#bk-form');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-msg');
  check(!DB.ents.length, 'the replaced code no longer works');
  await p.fill('#bk-code', giftCode2.toLowerCase().replace(/-/g, ' '));
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-ok');
  check(/Household pass/.test(await text(p, '#bk-ok')) && /Happy dog day!/.test(await text(p, '#bk-ok')) && DB.ents.some((e) => e.user === 'u-bob' && e.pass === 'household' && e.source === 'gift'), 'the gift code gives the pass, with the buyer\'s message', await text(p, '#bk-ok'));
  check(!calls('backer_status').length, 'with backers off, no backer rewards are asked for');
  await shot(p, 'redeemed-gift.png');
  await p.context().close();

  /* ---------- 7. The admin tab ---------- */
  p = await mk({ uid: 'u-admin', config: ON, width: 1280, height: 900 });
  await p.goto(URL + 'admin/#referrals');
  await p.waitForSelector('#rr-over');
  check(await p.locator('[data-tab="referrals"]').count() === 1, 'flag on: the Codes and referrals tab');
  check(/rewarded: 1/.test(await text(p, '#rr-over')) && /redeemed: 1/.test(await text(p, '#rr-over')), 'overview: referrals and gifts by state', await text(p, '#rr-over'));
  check(/Placeholder/.test(await text(p, '#rr-rule h3')), 'the rule is marked a placeholder');
  const dialog = async (sel, { reason = 'Referral admin test', confirm } = {}) => {
    await p.click(sel); await p.waitForSelector('#dlg[open]'); await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    await p.click('#dlg-ok'); await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
  };
  await p.fill('#rr-month', '2');
  await dialog('#rr-rule button[type="submit"]');
  await until(p, () => /Rule saved/.test((document.querySelector('#amsg') || {}).innerText || '') && /Decided/.test((document.querySelector('#rr-rule h3') || {}).innerText || ''));
  check(DB.rule.monthly_cap === 2 && DB.rule.placeholder === false && /Decided/.test(await text(p, '#rr-rule h3')), 'saving the rule records the owner\'s decision');
  await p.fill('#rr-i-label', 'Example Rescue');
  await p.selectOption('#rr-i-kind', 'rescue');
  await p.selectOption('#rr-i-pass', 'learner');
  await p.fill('#rr-i-max', '1');
  await dialog('#rr-partner form button[type="submit"]');
  await p.waitForSelector('#rr-issued-code');
  const pcode = await text(p, '#rr-issued-code');
  check(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(pcode) && /0 of 1/.test(await text(p, '#rr-codes')), 'a partner code issued, shown once, with its limit', pcode);
  await p.click('[data-act="rr-issued-done"]');
  check(await p.locator('#rr-issued-code').count() === 0, 'the code is gone from the screen once sent');
  await p.fill('#rr-g-hint', norm(giftCode2).slice(-4));
  await p.fill('#rr-g-reason', 'Support ticket 1');
  await p.click('#rr-gifts form button[type="submit"]');
  await p.waitForSelector('#rr-gift-list');
  check(/redeemed/.test(await text(p, '#rr-gift-list')) && !/Happy dog day/.test(await text(p, 'body')), 'a gift found by its last four characters; the message is never shown');
  await shot(p, 'admin.png');
  await p.click('[data-act="rr-revoke"]'); await p.waitForSelector('#dlg[open]'); await p.fill('#dlg-reason', 'Abuse check'); await p.fill('#dlg-confirm', 'revoke');
  check(await p.locator('#dlg-ok').isDisabled(), 'revoking a referral needs REVOKE typed');
  await p.fill('#dlg-confirm', 'REVOKE'); await p.click('#dlg-ok');
  await until(p, () => /Referral revoked/.test((document.querySelector('#amsg') || {}).innerText || ''));
  /* the message comes first, then the tab reloads its lists: wait for the log too (it failed now and then under load) */
  await waitUntil(p, () => /referral revoked/.test(document.getElementById('rr-audit')?.innerText || ''));
  check(DB.refs[0].status === 'revoked' && /referral revoked/.test(await text(p, '#rr-audit')), 'a referral revoked, and in the log');
  await p.context().close();

  /* ---------- 8. A partner code, once per account, up to its limit ---------- */
  p = await mk({ uid: 'u-cat', config: ON });
  await open(p, 'redeem=' + encodeURIComponent(pcode));
  await p.waitForSelector('#bk-form'); await p.click('[data-act="bkredeem"]'); await p.waitForSelector('#bk-ok');
  check(/Learner pass/.test(await text(p, '#bk-ok')) && DB.ents.some((e) => e.user === 'u-cat' && e.source === 'partner'), 'the partner code gives its pass', await text(p, '#bk-ok'));
  await p.context().close();
  p = await mk({ uid: 'u-dan', config: ON });
  await open(p, 'redeem=' + encodeURIComponent(pcode));
  await p.waitForSelector('#bk-form'); await p.click('[data-act="bkredeem"]'); await p.waitForSelector('#bk-msg');
  check(/as many times as it allows/.test(await text(p, '#bk-msg')) && !DB.ents.some((e) => e.user === 'u-dan'), 'over its limit, the partner code is refused', await text(p, '#bk-msg'));
  await p.context().close();

  /* ---------- 9. Store builds: no gift buying, no code box; invites only when the rule allows ---------- */
  p = await mk({ uid: 'u-ann', config: PAYON, native: true });
  await open(p);
  await p.click('#tabs button[data-go="me"]');
  await ME.openMeFor(p, '#rf-me'); await p.waitForSelector('#rf-me');
  check(await p.locator('#rf-me [data-go="giftbuy"]').count() === 0 && await p.locator('#rf-me [data-go="gifts"]').count() === 0, 'store build: no Gift a pass or Your gifts');
  await open(p, 'giftbuy');
  await p.waitForSelector('#gf-store');
  check(await p.locator('#gf-form').count() === 0, 'store build: the gift screen explains it is website only');
  await open(p, 'redeem');
  await p.waitForSelector('#view h1');
  check(await p.locator('#bk-code').count() === 0 && /website/.test(await text(p, '#view')), 'store build: codes are redeemed on the website, as for backer codes');
  DB.rule.store_ok = false;
  await open(p, 'invite');
  await p.waitForSelector('#rf-store');
  check(await p.locator('#rf-url').count() === 0, 'store build: Invite a friend hidden while the rule says the apps may not show it');
  DB.rule.store_ok = true;
  await p.context().close();

  /* ---------- 10. German, 320 px ---------- */
  p = await mk({ uid: 'u-ann', config: cfg({ referrals: true, locales: ['en', 'de'] }), locale: 'de-DE', width: 320, height: 700 });
  await open(p, 'invite');
  await p.waitForSelector('#rf-link');
  check(/Freund einladen/.test(await text(p, '#view h1')) && /Nicht|Noch nicht endgültig/.test(await text(p, '#rf-rule')), 'German wording', await text(p, '#view h1'));
  check(!(await overflow(p)), 'German at 320 px: no sideways scrolling');
  await shot(p, 'invite-de-320.png');
  await p.context().close();

  check(outside.every((u) => /checkout\.stripe\.com\/c\/pay\/cs_test_gift/.test(u)), 'nothing leaves the test server and the stand-ins (the Checkout page is a stand-in too)', outside.slice(0, 5));
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All referrals checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
