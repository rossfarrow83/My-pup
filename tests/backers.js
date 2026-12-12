/* Kickstarter backer rewards (the backers flag): the app (features/backers.js), the admin console's Backers tab
   (js/admin/backers.js) and supporters.html, with a stand-in database.
   The stand-in answers the same database functions (POST /rest/v1/rpc/<name>) and the backer_supporters view, with
   the rules of supabase/migrations/0019_backers.sql in small; the real rules are tested in
   supabase/tests/backers_check.sql.
   Covers: the flag off (nothing shows, links ignored, no calls, no console tab), the tiers agreeing with
   data/backers.json, the CSV import (column mapping guessed and changed, reward titles to tiers, pledge amount
   fallback, dropped pledges left out, household emails kept out of the database), the codes CSV (formula-safe, redeem
   links), redeeming (accounts off, signed out, a bad code, a used code, a #redeem= link, a partner licence choosing
   the organisation), the founding-backer badge (shelf, Me, share card), credit names (pending until an admin approves
   in the console), the Credits screen, supporters.html (with and without a backend), the vote (founding only, one
   vote, percentages after voting), a sponsored licence given by an admin, the paywall link, and 320 px.
   Run with: NODE_PATH=$(npm root -g) node tests/backers.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'backers');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';   // a free port, chosen when the server starts
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const accounts = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const flagOn = (c) => c.replace('backers: false', 'backers: true');
const CONFIG_OFF = accounts(CONFIG);                          // accounts on, backers flag off
const CONFIG_ON = flagOn(accounts(CONFIG));                   // both on
const CONFIG_NOACC = flagOn(CONFIG);                          // backers on, accounts off
const CONFIG_PAY = flagOn(accounts(CONFIG)).replace('payments: false', 'payments: true');
const TIERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backers.json'), 'utf8')).items;
const FOUNDING = ['founding-household', 'founding-licence', 'sponsor-rescue'];
const GROUP = { 'thank-you': 'thanks', 'founding-household': 'founding', 'founding-licence': 'founding', 'sponsor-rescue': 'sponsor' };
const PASS = { 'early-learner': 'learner', learner: 'learner', 'early-household': 'household', household: 'household', 'founding-household': 'household' };

/* ---------- The stand-in database ---------- */
const DB = { users: { 'u-admin': { email: 'admin@trialrun.example', role: 'admin' }, 'u-fay': { email: 'fay@example.com' }, 'u-lou': { email: 'lou@example.com' }, 'u-bri': { email: 'bri@example.com' } },
  backers: [], polls: [], votes: [], orgs: [
    { id: 'org-bri', name: 'Brierley Spaniels', type: 'breeder', owner: 'u-bri', area: 'Kent', verification: 'verified', plan: 'pilot', plan_until: null },
    { id: 'org-paws', name: 'Happy Paws Rescue', type: 'rescue', owner: 'u-lou', area: 'Leeds', verification: 'verified', plan: 'pilot', plan_until: null }],
  entitlements: [], audit: [], calls: [], imports: [], attempts: 0 };
let seq = 0;
const nid = (p) => p + '-' + (++seq);
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 16 }, () => ALPHA[Math.floor(Math.random() * 32)]).join('').replace(/(.{4})(?!$)/g, '$1-');
const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
class Fail extends Error {}
const raise = (c) => { throw new Fail(c); };
const admin = (uid, reason) => { if (!uid || (DB.users[uid] || {}).role !== 'admin') raise('not_admin'); if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required'); };
const log = (uid, action, detail) => DB.audit.push({ uid, action, detail });
const tierOf = (id) => TIERS.find((t) => t.id === id);
const rowJson = (b) => ({ id: b.id, tier: b.tier, pass: PASS[b.tier] || null, founding: FOUNDING.includes(b.tier), group: GROUP[b.tier] || null, takes_rescue: b.tier === 'sponsor-rescue',
  credit_name: b.credit_name, credit_status: b.credit_status, rescue_name: b.rescue_name, redeemed_at: b.redeemed_at,
  org: b.licence_org ? (({ id, name, plan, plan_until }) => ({ id, name, plan, plan_until }))(DB.orgs.find((o) => o.id === b.licence_org)) : null });
const mine = (uid) => DB.backers.filter((b) => b.redeemed_by === uid && !b.revoked_at);
const isFounding = (uid) => mine(uid).some((b) => FOUNDING.includes(b.tier));
const results = (poll, counts) => { const vs = DB.votes.filter((v) => v.poll === poll.id); return poll.options.map((o) => Object.assign({ id: o.id, label: o.label, pct: vs.length ? Math.round(100 * vs.filter((v) => v.option === o.id).length / vs.length) : 0 }, counts ? { votes: vs.filter((v) => v.option === o.id).length } : {})); };
const extend = (org, months) => { org.plan = org.type; const base = org.plan_until && org.plan_until > new Date().toISOString().slice(0, 10) ? new Date(org.plan_until) : new Date(); base.setMonth(base.getMonth() + months); org.plan_until = base.toISOString().slice(0, 10); return org.plan_until; };
const RPC = {
  my_admin_role: (uid) => ((DB.users[uid] || {}).role || null),
  admin_dashboard: (uid) => { admin(uid); return {}; },
  admin_partner_orgs: (uid, a) => { admin(uid); return DB.orgs.filter((o) => a.p_status === 'all' || o.verification === a.p_status).map((o) => Object.assign({ created_at: new Date().toISOString(), staff: 1, invites: 0 }, o)); },
  backer_status: (uid) => ({ founding: isFounding(uid), backers: mine(uid).map(rowJson) }),
  backer_redeem: (uid, a) => {
    if (++DB.attempts > 40) return { ok: false, error: 'too_many_attempts' };
    const b = DB.backers.find((x) => norm(x.code) === norm(a.p_code) && !x.revoked_at);
    if (!b) return { ok: false, error: 'code_invalid' };
    if (b.redeemed_by) return b.redeemed_by === uid ? { ok: true, already: true, backer: rowJson(b) } : { ok: false, error: 'code_used' };
    if (b.tier === 'founding-licence') {
      const orgs = DB.orgs.filter((o) => o.owner === uid && ['rescue', 'breeder'].includes(o.type)).map(({ id, name, type }) => ({ id, name, type }));
      if (!a.p_org) return orgs.length ? { ok: false, error: 'choose_org', orgs } : { ok: false, error: 'needs_org', types: ['rescue', 'breeder'] };
      if (!orgs.some((o) => o.id === a.p_org)) return { ok: false, error: 'org_not_allowed' };
      b.licence_org = a.p_org; extend(DB.orgs.find((o) => o.id === a.p_org), 12);
    }
    if (PASS[b.tier]) DB.entitlements.push({ user: uid, pass: PASS[b.tier], source: 'backer' });
    Object.assign(b, { redeemed_by: uid, redeemed_at: new Date().toISOString() });
    return { ok: true, backer: rowJson(b) };
  },
  backer_set_credit: (uid, a) => {
    const b = mine(uid).find((x) => x.id === a.p_backer); if (!b) raise('not_found');
    if (!GROUP[b.tier]) raise('not_allowed');
    const n = String(a.p_name || '').trim().replace(/\s+/g, ' ');
    if (!n) { Object.assign(b, { credit_name: null, credit_status: 'none' }); return 'none'; }
    if (/@|\d{6,}|https?:/.test(n)) raise('contact_details');
    Object.assign(b, { credit_name: n, credit_status: 'pending' }); if (a.p_rescue && b.tier === 'sponsor-rescue') b.rescue_name = a.p_rescue.trim();
    return 'pending';
  },
  backer_polls_for_me: (uid) => (isFounding(uid) ? DB.polls.filter((p) => p.status !== 'draft').map((p) => { const v = DB.votes.find((x) => x.poll === p.id && x.user === uid); return { id: p.id, question: p.question, status: p.status, options: p.options, voted: v ? v.option : null, results: v ? results(p) : null }; }) : []),
  backer_vote: (uid, a) => {
    if (!isFounding(uid)) raise('not_backer');
    const p = DB.polls.find((x) => x.id === a.p_poll && x.status === 'open'); if (!p) raise('poll_closed');
    if (DB.votes.some((v) => v.poll === p.id && v.user === uid)) raise('already_voted');
    DB.votes.push({ poll: p.id, option: a.p_option, user: uid }); return results(p);
  },
  admin_backers_import: (uid, a) => {
    admin(uid, a.p_reason); DB.imports.push(a.p_rows);
    const created = [], skipped = [], invalid = [];
    a.p_rows.forEach((r, i) => {
      if (!r.ref || !tierOf(r.tier)) return invalid.push({ row: i + 1, ref: r.ref, problem: r.ref ? 'no_tier' : 'no_backer_number' });
      if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) return invalid.push({ row: i + 1, ref: r.ref, problem: 'bad_email' });
      if (DB.backers.some((b) => b.ref === r.ref)) return skipped.push(r.ref);
      const code = newCode(), b = { id: nid('b'), batch: a.p_batch, ref: r.ref, tier: r.tier, email: r.email, code, credit_name: GROUP[r.tier] ? r.name : null, credit_status: GROUP[r.tier] && r.name ? 'pending' : 'none', rescue_name: r.tier === 'sponsor-rescue' ? r.rescue : null, redeemed_by: null, redeemed_at: null, revoked_at: null, licence_org: null, licence_at: null };
      DB.backers.push(b); created.push({ id: b.id, ref: b.ref, tier: b.tier, email: b.email, code });
    });
    log(uid, 'backers_imported'); return { created, skipped, invalid };
  },
  admin_backers_exported: (uid, a) => { admin(uid, a.p_reason); log(uid, 'export_backer_codes_csv', { rows: a.p_rows }); return null; },
  admin_backers: (uid, a) => {
    admin(uid); const q = String(a.p_search || '').toLowerCase();
    return { tiers: TIERS.map((t) => ({ tier: t.id, pledge_gbp: t.price, backers: DB.backers.filter((b) => b.tier === t.id && !b.revoked_at).length, redeemed: DB.backers.filter((b) => b.tier === t.id && b.redeemed_at && !b.revoked_at).length })),
      emails_held: DB.backers.filter((b) => b.email).length,
      backers: DB.backers.filter((b) => !q || b.ref.toLowerCase().includes(q) || (b.email || '') === q).map((b) => ({ id: b.id, batch: b.batch, ref: b.ref, tier: b.tier, email: b.email, code_hint: norm(b.code).slice(-4), issued_at: '', reissues: 0, redeemed_at: b.redeemed_at, org: b.licence_org, licence_at: b.licence_at, credit_name: b.credit_name, credit_status: b.credit_status, rescue_name: b.rescue_name, revoked_at: b.revoked_at, created_at: '' })) };
  },
  admin_backer_reissue: (uid, a) => { admin(uid, a.p_reason); const b = DB.backers.find((x) => x.id === a.p_backer && !x.redeemed_at && !x.revoked_at); if (!b) raise('not_found'); b.code = newCode(); log(uid, 'backer_code_reissued'); return b.code; },
  admin_backer_revoke: (uid, a) => { admin(uid, a.p_reason); if (a.p_confirm !== 'REVOKE') raise('confirm_required'); const b = DB.backers.find((x) => x.id === a.p_backer); if (!b) raise('not_found'); b.revoked_at = new Date().toISOString(); log(uid, 'backer_code_revoked'); return null; },
  admin_backer_sponsor_licence: (uid, a) => {
    admin(uid, a.p_reason);
    const b = DB.backers.find((x) => x.id === a.p_backer && x.tier === 'sponsor-rescue' && !x.licence_org && !x.revoked_at); if (!b) raise('not_found');
    const o = DB.orgs.find((x) => x.id === a.p_org && x.type === 'rescue'); if (!o) raise('org_not_allowed');
    Object.assign(b, { licence_org: o.id, licence_at: new Date().toISOString() }); log(uid, 'backer_sponsor_licence'); return extend(o, 12);
  },
  admin_backer_credits: (uid, a) => { admin(uid); return DB.backers.filter((b) => b.credit_status !== 'none' && !b.revoked_at && (a.p_status === 'all' || b.credit_status === a.p_status)).map((b) => ({ id: b.id, ref: b.ref, tier: b.tier, group: GROUP[b.tier], name: b.credit_name, rescue: b.rescue_name, status: b.credit_status, redeemed: !!b.redeemed_at, filter: { block: /shit/i.test(b.credit_name) ? ['shit'] : [], review: [] } })); },
  admin_backer_credit: (uid, a) => {
    admin(uid, a.p_reason); const b = DB.backers.find((x) => x.id === a.p_backer && x.credit_status !== 'none'); if (!b) raise('not_found');
    if (a.p_name) b.credit_name = a.p_name; if (a.p_rescue && b.tier === 'sponsor-rescue') b.rescue_name = a.p_rescue;
    b.credit_status = a.p_decision === 'approve' ? 'approved' : 'rejected'; log(uid, 'backer_credit_' + b.credit_status); return null;
  },
  admin_backer_polls: (uid) => { admin(uid); return { voters: DB.backers.filter((b) => FOUNDING.includes(b.tier) && b.redeemed_at).length, polls: DB.polls.map((p) => ({ id: p.id, question: p.question, status: p.status, votes: DB.votes.filter((v) => v.poll === p.id).length, results: results(p, true) })) }; },
  admin_backer_poll_create: (uid, a) => { admin(uid, a.p_reason); const p = { id: nid('poll'), question: a.p_question, status: 'draft', options: a.p_options.map((l) => ({ id: nid('opt'), label: l })) }; DB.polls.push(p); return p.id; },
  admin_backer_poll_status: (uid, a) => { admin(uid, a.p_reason); DB.polls.find((p) => p.id === a.p_poll).status = a.p_status; return null; },
  admin_backers_forget_emails: (uid, a) => { admin(uid, a.p_reason); if (a.p_confirm !== 'DELETE') raise('confirm_required'); let n = 0; DB.backers.forEach((b) => { if (b.email) { b.email = null; n++; } }); return n; }
};
const supporters = () => DB.backers.filter((b) => b.credit_status === 'approved' && b.credit_name && !b.revoked_at && GROUP[b.tier]).map((b) => ({ grp: GROUP[b.tier], name: b.credit_name, rescue: b.tier === 'sponsor-rescue' ? b.rescue_name : null }));

/* The browser half: TRCloud with a fixed signed-in person (window.__uid). */
const STUB = `(function () {
  var uid = window.__uid || "", u = uid ? { id: uid, email: uid + "@example.com" } : null, subs = [];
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

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  URL = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  const mk = async ({ uid = '', config = CONFIG_ON, save = DONE, width = 1280, height = 900, stub = config !== CONFIG_NOACC } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(SUPA + '/rest/v1/**', (r) => {
      const req = r.request(), url = req.url(), auth = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      if (url.includes('/rest/v1/backer_supporters')) { DB.calls.push('backer_supporters'); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(supporters()) }); }
      const name = url.split('/rpc/')[1], uid = auth.startsWith('tok-') ? auth.slice(4) : '';
      DB.calls.push(name);
      if (!RPC[name]) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202"}' });
      if (!uid) return r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"42501","message":"permission denied"}' });
      try { r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RPC[name](uid, JSON.parse(req.postData() || '{}'))) }); }
      catch (e) { if (e instanceof Fail) r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) }); else throw e; }
    });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  async function act(p, sel, { reason = 'Kickstarter rewards', confirm, fields = {} } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    for (const [k, v] of Object.entries(fields)) { const f = p.locator('#dlg-' + k); if ((await f.evaluate((e) => e.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(String(v)); }
    await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    await p.click('#dlg-ok');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
  }
  const code = (ref) => DB.backers.find((x) => x.ref === ref).code;

  /* ---------- 0. Static ---------- */
  check(/backers: false/.test(CONFIG) && /backers: false,/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8')), 'the backers flag is off by default (config.js and flags.js)');
  const seed = fs.readFileSync(path.join(REPO, 'supabase/migrations/0019_backers.sql'), 'utf8');
  const sqlTiers = [...seed.slice(seed.indexOf('insert into public.backer_tiers')).split(';')[0].matchAll(/\('([a-z-]+)',\s*(\d+),/g)].map((m) => [m[1], +m[2]]);
  check(JSON.stringify(sqlTiers) === JSON.stringify(TIERS.map((t) => [t.id, t.price])), 'the tiers in 0019 have the ids and prices of data/backers.json', sqlTiers);
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), shell = JSON.parse(/^const SHELL = (\[.*\]);$/m.exec(sw)[1]);
  check(['supporters.html', 'js/supporters.js', 'js/app/features/backers.js', 'css/backers.css', 'content/en/strings-backers.json'].every((f) => shell.includes(f)) && !shell.some((f) => /admin/.test(f)), 'supporters.html and the app module are in the offline list (the admin tab is not)');
  const sup = fs.readFileSync(path.join(ROOT, 'supporters.html'), 'utf8');
  check(/<meta name="robots" content="noindex">/.test(sup) && /Content-Security-Policy/.test(sup) && !/<script(?![^>]*\bsrc=)[^>]*>/.test(sup), 'supporters.html: noindex, a Content-Security-Policy, no inline script');
  check(/href="supporters\.html"/.test(fs.readFileSync(path.join(ROOT, 'back.html'), 'utf8')), 'back.html links to the supporters page');
  const { parseCsv, guessColumns, tierForTitle, tierForAmount, codesCsv } = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(ROOT, 'js/admin/backers.js'), 'utf8').replace('from "./util.js"', 'from "data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/admin/util.js')).toString('base64') + '"')).toString('base64'));
  const parsed = parseCsv('﻿Backer Number,"Name, with comma",Email\r\n1,"Says ""hi""\nthere",a@b.co\r\n\r\n');
  check(parsed.headers.length === 3 && parsed.rows.length === 1 && parsed.rows[0][1] === 'Says "hi"\nthere', 'CSV: quotes, commas and new lines inside quotes, a byte order mark, blank lines', parsed);
  check(tierForTitle('£45 – Founding household', TIERS) === 'founding-household' && tierForTitle('EARLY BIRD Learner Pass', TIERS) === 'early-learner' && tierForTitle('Mystery box', TIERS) === '', 'reward titles match tier names (ignoring case and a price)');
  check(tierForAmount(12, TIERS) === 'early-learner' && tierForAmount(30, TIERS) === 'household' && tierForAmount(300, TIERS) === 'sponsor-rescue' && tierForAmount(3, TIERS) === '', 'pledge amounts: an exact price, else the highest regular tier at or below it');
  const csvOut = codesCsv([{ ref: '=1+1', tier: 'learner', email: 'x@example.com', code: 'AAAA-BBBB-CCCC-DDDD' }], {}, TIERS, 'https://trialrun.example/app/');
  check(/"'=1\+1"/.test(csvOut.text) && /https:\/\/trialrun\.example\/app\/#redeem=AAAA-BBBB-CCCC-DDDD/.test(csvOut.text), 'codes CSV: formula-safe cells and a redeem link', csvOut.text);

  /* ---------- 1. Flag off: nothing shows ---------- */
  DB.calls.length = 0;
  let p = await mk({ uid: 'u-admin', config: CONFIG_OFF, save: null });
  await p.goto(URL + 'admin/#backers');
  await p.waitForSelector('.anav');
  check(await p.locator('[data-tab="backers"]').count() === 0 && await p.locator('[data-tab="insights"]').count() === 1, 'flag off: the admin console has no Backers tab (even for an admin)');
  await p.context().close();
  p = await mk({ uid: 'u-fay', config: CONFIG_OFF, width: 390, height: 844 });
  await p.goto(URL + '#redeem=ABCD-EFGH-JKLM-NPQR');
  check(await p.evaluate(() => S.view) !== 'redeem', 'flag off: a #redeem= link is ignored');
  await p.evaluate(() => go('me'));
  check(await p.locator('#backer-me').count() === 0 && !/Founding backer/.test(await text(p, '#badges')), 'flag off: no backer card in Me and no founding badge on the shelf');
  check(await p.evaluate(() => !('redeem' in TR.VIEWS) && !('credits' in TR.VIEWS)), 'flag off: the backer screens do not exist');
  await p.goto(URL + 'supporters.html');
  await p.waitForSelector('#later:not([hidden])');
  check(!DB.calls.some((c) => /backer/.test(c)), 'flag off: nothing backer-related is fetched', DB.calls);
  await p.context().close();

  /* ---------- 2. Accounts off, and signed out ---------- */
  p = await mk({ config: CONFIG_NOACC, width: 390, height: 844 });
  await p.goto(URL + '#redeem=abcd efgh jkmn pqrs');
  await p.waitForSelector('#bk-off');
  check(/accounts are not switched on/i.test(await text(p, '#bk-off')) && /ABCD-EFGH-JKMN-PQRS/.test(await text(p, '#bk-off')), 'accounts off: the code is explained and kept, tidied', await text(p, '#bk-off'));
  check(await p.evaluate(() => location.hash) === '#redeem', 'the code leaves the address bar');
  await p.evaluate(() => go('credits'));
  check(/Names appear here after the campaign/.test(await text(p, '#view')), 'accounts off: credits say names appear after the campaign');
  await p.evaluate(() => go('me'));
  check(await p.locator('#backer-me').count() === 1, 'Me has the backer card');
  check(!(await overflow(p)), 'Me at 390 px: no sideways scrolling');
  await p.context().close();
  p = await mk({ config: CONFIG_ON, width: 390, height: 844 });
  await p.goto(URL + '#redeem=ABCDEFGHJKMNPQRS');
  await p.waitForSelector('#bk-signin');
  check(/sign in first/i.test(await text(p, '#bk-signin')) && /ABCD-EFGH-JKMN-PQRS/.test(await text(p, '#bk-signin')), 'signed out: asks to sign in, keeps the code');
  check(await p.evaluate(() => sessionStorage.getItem('trialrun.backer.code')) === 'ABCD-EFGH-JKMN-PQRS', 'the code waits in this tab while they sign in');
  await p.context().close();

  /* ---------- 3. The admin imports the backer report ---------- */
  const REPORT = [
    ['Backer Number', 'Backer UID', 'Backer Name', 'Email', 'Shipping Country', 'Reward Title', 'Pledge Amount', 'Pledged Status', 'What name should we show in the credits?', 'Which UK rescue should we sponsor?', 'Household member emails', 'Notes'],
    ['1', '9001', 'Fay Real-Name', 'fay@example.com', 'GB', '£45 – Founding household', '£45.00', 'collected', 'The Fay Family', '', 'dad@example.com, kid@example.com', 'private note'],
    ['2', '9002', 'Lou', 'lou@example.com', 'GB', 'Learner pass', '£15.00', 'collected', '', '', '', ''],
    ['3', '9003', 'Bri', 'bri@example.com', 'GB', 'Rescue or breeder founding licence', '£99.00', 'collected', '', '', '', ''],
    ['4', '9004', 'Ros', 'ros@example.com', 'GB', 'Sponsor a rescue', '£250.00', 'collected', 'Ros', 'Happy Paws Rescue', '', ''],
    ['5', '9005', 'Tom', 'tom@example.com', 'GB', '', '£5.00', 'collected', 'Tom Thumb', '', '', '=cmd|calc'],
    ['6', '9006', 'Drop', 'drop@example.com', 'GB', 'Learner pass', '£15.00', 'dropped', '', '', '', ''],
    ['7', '9007', 'Myst', 'myst@example.com', 'GB', 'Mystery tier', '£30.00', 'collected', '', '', '', ''],
    ['8', '9008', 'Skip', 'skip@example.com', 'GB', 'Merch only', '£20.00', 'collected', '', '', '', ''],
    ['9', '9009', 'Typo', 'not an email', 'GB', 'Learner pass', '£15.00', 'collected', '', '', '', '']
  ].map((r) => r.map((c) => (/[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(',')).join('\r\n');
  const csvFile = path.join(SHOTS, 'backer-report.csv'); fs.writeFileSync(csvFile, REPORT);
  p = await mk({ uid: 'u-admin', save: null });
  await p.goto(URL + 'admin/#backers');
  await p.waitForSelector('#bk-import');
  check(await p.locator('[data-tab="backers"][aria-current="page"]').count() === 1, 'admin: the Backers tab with the flag on');
  await p.setInputFiles('#bk-file', csvFile);
  await p.waitForSelector('#bk-map');
  const guessed = await p.$$eval('#bk-map select', (ss) => Object.fromEntries(ss.map((s) => [s.dataset.col, s.options[s.selectedIndex].text])));
  check(guessed.ref === 'Backer Number' && guessed.email === 'Email' && guessed.reward === 'Reward Title' && guessed.pledge === 'Pledge Amount' && guessed.status === 'Pledged Status'
    && guessed.name === 'What name should we show in the credits?' && guessed.rescue === 'Which UK rescue should we sponsor?' && guessed.household === 'Household member emails', 'admin: the columns are guessed (not the Kickstarter account name for the credits)', guessed);
  await p.selectOption('#bk-col-ref', { label: 'Backer UID' });
  await p.waitForFunction(() => /9001/.test(document.querySelector('#bk-map')?.innerText || ''));
  await p.selectOption('#bk-col-ref', { label: 'Backer Number' });
  const titles = await p.$$eval('#bk-tiers select', (ss) => Object.fromEntries(ss.map((s) => [s.dataset.title, s.value])));
  check(titles['£45 – Founding household'] === 'founding-household' && titles['Learner pass'] === 'learner' && titles['Sponsor a rescue'] === 'sponsor-rescue' && titles['Mystery tier'] === 'household' && titles['Merch only'] === 'early-household', 'admin: reward titles matched to tiers, unknown ones by pledge amount', titles);
  await p.selectOption('#bk-tiers select[data-title="Merch only"]', '');
  await p.waitForFunction(() => /3 row/.test(document.querySelector('#bk-preview')?.innerText || ''));
  const preview = await p.textContent('#bk-preview');
  check(/^\s*6 backer/.test(preview) && /3 row/.test(preview) && /pledge dropped/.test(preview) && /reward set to skip/.test(preview) && /Line 10 9: email not valid/.test(preview), 'admin: preview counts (a dropped pledge, a skipped reward and a bad email left out, each with its line)', preview);
  await shot(p, 'admin-import.png');
  await act(p, '[data-act="bk-import"]', { reason: 'Kickstarter campaign ended' });
  await p.waitForSelector('#bk-created');
  const sent = DB.imports.flat();
  check(sent.length === 6 && sent.every((r) => Object.keys(r).sort().join() === 'email,name,ref,rescue,tier'), 'admin: only backer number, tier, email, credit name and rescue are sent', sent[0]);
  check(!JSON.stringify(sent).includes('dad@example.com') && !JSON.stringify(sent).includes('Real-Name') && !JSON.stringify(sent).includes('private note'), 'admin: household emails, Kickstarter names and other columns never reach the database');
  check(sent.find((r) => r.ref === '5').tier === 'thank-you' && sent.find((r) => r.ref === '7').tier === 'household', 'admin: a row with no reward title uses its pledge amount');
  check(/6 code\(s\) made/.test(await text(p, '#amsg')) && !sent.some((r) => r.ref === '9'), 'admin: a bad email is reported in the preview, not sent', await text(p, '#amsg'));
  check(DB.calls.includes('admin_kickops_import') && DB.calls.includes('admin_backers_import'), 'admin: without 0028 on the database, Make codes now falls back to 0019\'s import');
  check(await p.locator('[data-act="bk-newimport"]').isDisabled(), 'admin: cannot start another import before downloading the codes');
  const [dl] = await Promise.all([p.waitForEvent('download'), act(p, '[data-act="bk-codes"]', { reason: 'Mailing the codes' })]);
  const codes = fs.readFileSync(await dl.path(), 'utf8');
  const lines = codes.replace(/^﻿/, '').trim().split('\r\n');
  check(lines[0] === '"backer_number","email","tier","reward","code","redeem_link","household_emails","early_access"' && lines.length === 7, 'codes CSV: header and one row per code', lines[0]);
  const fayLine = lines.find((l) => l.startsWith('"1"'));
  check(fayLine && fayLine.includes(code('1')) && fayLine.includes('#redeem=' + code('1')) && fayLine.includes('dad@example.com kid@example.com') && fayLine.endsWith('"yes"'), 'codes CSV: the code, the redeem link, household emails and early access', fayLine);
  check(DB.audit.some((a) => a.action === 'export_backer_codes_csv' && a.detail.rows === 6), 'admin: the download is recorded');
  check(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code('1')) && !/[01IO]/.test(norm(code('1'))), 'codes: 16 characters, grouped, no 0/O or 1/I');
  await p.context().close();

  /* ---------- 4. Redeeming ---------- */
  p = await mk({ uid: 'u-lou', width: 390, height: 844 });
  await p.goto(URL + '#redeem');
  await p.waitForSelector('#bk-code');
  await p.fill('#bk-code', 'NOPE');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-msg');
  check(/not recognised/.test(await text(p, '#bk-msg')), 'a short code is refused without asking the server');
  await p.fill('#bk-code', 'ZZZZ-ZZZZ-ZZZZ-ZZZZ');
  await p.click('[data-act="bkredeem"]');
  await until(p, () => !TR.BK.busy && !!document.querySelector('#bk-msg'));
  check(/not recognised/.test(await text(p, '#bk-msg')), 'a wrong code: not recognised');
  await p.fill('#bk-code', code('2').toLowerCase().replace(/-/g, ' '));
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-ok');
  check(/Learner pass/.test(await text(p, '#bk-ok')) && DB.entitlements.some((e) => e.user === 'u-lou' && e.pass === 'learner'), 'a Learner pass code (typed in lower case with spaces) gives a Learner pass', await text(p, '#bk-ok'));
  check(await p.locator('#bk-mine').count() === 1 && await p.locator('#bk-mine input').count() === 0, 'Lou sees the reward, with no name to give (Learner pass)');
  await p.context().close();
  // Fay opens the link from her email
  p = await mk({ uid: 'u-fay', width: 390, height: 844 });
  await p.goto(URL + '#redeem=' + code('1'));
  await p.waitForSelector('#bk-code');
  check(await p.inputValue('#bk-code') === code('1'), 'a #redeem= link fills in the code');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-ok');
  check(/Founding household/.test(await text(p, '#bk-ok')) && DB.entitlements.some((e) => e.user === 'u-fay' && e.pass === 'household'), 'Founding household: a Household pass');
  await until(p, () => TR.S.badges.founder > 0);
  check(true, 'the founding-backer badge is earned');
  check(await p.locator('#bk-mine input[id^="bk-name-"]').inputValue() === 'The Fay Family' && /Waiting for us to check/.test(await text(p, '#bk-mine')), 'the credit name from the survey waits for approval');
  await p.fill('#bk-mine input[id^="bk-name-"]', 'Fay, call 07700 900123');
  await p.click('[data-act="bkcredit"]');
  await until(p, () => /email addresses, phone numbers/.test(document.querySelector('#bk-credit-msg').innerText));
  check(true, 'contact details in a credit name are refused');
  await p.fill('#bk-mine input[id^="bk-name-"]', 'The Fay Family');
  await p.click('[data-act="bkcredit"]');
  await until(p, () => /check the name/.test(document.querySelector('#bk-credit-msg').innerText));
  await shot(p, 'redeemed.png');
  check(!(await overflow(p)), 'the redeem screen at 390 px: no sideways scrolling');
  await p.evaluate(() => go('me'));
  check(/Founding backer/.test(await text(p, '#badges')) && await p.locator('#backer-me .bk-rosette').count() === 1 && await p.locator('#backer-me [data-go="backervote"]').count() === 1, 'Me: the badge on the shelf, the rosette and the vote link');
  const px = await p.evaluate(async () => { const c = await TR.shareCanvas(false); const d = c.getContext('2d').getImageData(1080 - 150 + 30, 120 - 40, 1, 1).data; return [...d.slice(0, 3)]; });
  check(px[0] > 200 && px[1] > 180 && px[2] < 160, 'the share card has the founding-backer rosette', px);
  await p.context().close();
  // Somebody else tries Fay's code; Bri redeems a licence code
  p = await mk({ uid: 'u-bri' });
  await p.goto(URL + '#redeem=' + code('1'));
  await p.waitForSelector('#bk-code');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-msg');
  check(/already been used/.test(await text(p, '#bk-msg')), 'a used code: already used');
  await p.fill('#bk-code', code('3'));
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-orgs');
  check(/Brierley Spaniels/.test(await text(p, '#bk-orgs')), 'a licence code asks which organisation, listing hers');
  await p.click('#bk-orgs [data-org="org-bri"]');
  await p.waitForSelector('#bk-ok');
  check(/Brierley Spaniels/.test(await text(p, '#bk-ok')) && DB.orgs[0].plan === 'breeder', 'the licence goes on the breeder', await text(p, '#bk-ok'));
  await p.context().close();

  /* ---------- 5. Names, the vote, and a sponsored licence in the console ---------- */
  p = await mk({ uid: 'u-admin', save: null });
  await p.goto(URL + 'admin/#backers');
  await p.waitForSelector('#bk-credit-list');
  const pending = await p.$$eval('#bk-credit-list tbody tr', (rs) => rs.map((r) => r.querySelector('b').textContent));
  check(pending.includes('The Fay Family') && pending.includes('Ros') && pending.includes('Tom Thumb'), 'admin: names wait for a decision', pending);
  await act(p, `tr[data-credit="${DB.backers.find((x) => x.ref === '1').id}"] [data-act="bk-approve"]`, { reason: 'Checked: fine' });
  await p.waitForFunction(() => document.querySelectorAll('#bk-credit-list tbody tr').length === 2);
  await act(p, `tr[data-credit="${DB.backers.find((x) => x.ref === '4').id}"] [data-act="bk-edit"]`, { reason: 'Checked', fields: { name: 'Ros B.', rescue: 'Happy Paws Rescue, Leeds' } });
  await p.waitForFunction(() => document.querySelectorAll('#bk-credit-list tbody tr').length === 1);
  await act(p, `tr[data-credit="${DB.backers.find((x) => x.ref === '5').id}"] [data-act="bk-reject"]`, { reason: 'Not checked yet' });
  await p.waitForSelector('#bk-no-credits');
  check(supporters().length === 2 && supporters().some((s) => s.name === 'Ros B.' && s.rescue === 'Happy Paws Rescue, Leeds'), 'admin: approve, edit and approve, reject', supporters());
  await p.fill('#bk-pq', 'What should we build next?');
  await p.fill('#bk-po', 'A kitten course\nMore breeds\nA trainer finder');
  await act(p, 'form[data-form="bk-newpoll"] button[type="submit"]', { reason: 'First backer vote' });
  await p.waitForSelector('#bk-polls [data-act="bk-poll"][data-status="open"]');
  await act(p, '#bk-polls [data-act="bk-poll"][data-status="open"]', { reason: 'Opening the vote' });
  await p.waitForSelector('#bk-polls [data-status="closed"]');
  check(DB.polls[0].status === 'open', 'admin: a poll is created as a draft and opened');
  const ros = DB.backers.find((x) => x.ref === '4');
  await act(p, `tr[data-backer="${ros.id}"] [data-act="bk-licence"]`, { reason: 'Sponsored licence for Happy Paws', fields: { org: 'org-paws' } });
  await until(p, () => /Licence given/.test(document.querySelector('#amsg').innerText));
  check(ros.licence_org === 'org-paws' && DB.orgs[1].plan === 'rescue', 'admin: a sponsored licence goes on the rescue the admin picks');
  await act(p, `tr[data-backer="${DB.backers.find((x) => x.ref === '7').id}"] [data-act="bk-revoke"]`, { reason: 'Pledge refunded', confirm: 'REVOKE' });
  await until(p, () => /Revoked/.test(document.querySelector('#amsg').innerText));
  await act(p, '[data-act="bk-forget"]', { reason: 'Codes mailed', confirm: 'DELETE' });
  await until(p, () => /Deleted 6 email/.test(document.querySelector('#amsg').innerText));
  check(DB.backers.every((x) => !x.email), 'admin: every backer email can be deleted once the codes are mailed');
  await shot(p, 'admin-backers.png');
  await p.context().close();

  /* ---------- 6. Credits, supporters.html, the vote ---------- */
  p = await mk({ uid: 'u-fay', width: 320, height: 700 });
  await p.goto(URL + '#credits');
  await p.waitForSelector('#bk-credits');
  const credits = await p.$$eval('#bk-credits li', (ls) => ls.map((l) => l.innerText));
  check(credits.length === 2 && credits.some((c) => /Ros B\./.test(c) && /sponsored Happy Paws Rescue, Leeds/.test(c)) && !credits.some((c) => /Tom/.test(c)), 'Credits: founding names, approved only, with the rescue sponsored', credits);
  check(!(await overflow(p)), 'Credits at 320 px: no sideways scrolling');
  await p.evaluate(() => go('backervote'));
  await p.waitForSelector('.bk-poll');
  await p.click('[data-act="bkvote"]');
  await until(p, () => /Choose one option/.test(document.querySelector('#view').innerText));
  await p.check('.bk-poll input[type="radio"] >> nth=1');
  await p.click('[data-act="bkvote"]');
  await p.waitForSelector('.bk-results');
  const res = await p.$$eval('.bk-results li', (ls) => ls.map((l) => l.innerText.replace(/\s+/g, ' ')));
  check(res.length === 3 && /More breeds \(your vote\) 100%/.test(res[1]) && /0%/.test(res[0]), 'the vote: percentages after voting, with your vote marked', res);
  check(DB.votes.length === 1, 'one vote recorded');
  await shot(p, 'vote-320.png');
  check(!(await overflow(p)), 'the vote at 320 px: no sideways scrolling');
  await p.context().close();
  p = await mk({ uid: 'u-lou' });
  await p.goto(URL + '#backervote');
  await p.waitForSelector('#bk-novote');
  check(/founding backers/.test(await text(p, '#bk-novote')), 'a Learner pass backer cannot vote');
  check((() => { try { RPC.backer_vote('u-lou', { p_poll: DB.polls[0].id, p_option: DB.polls[0].options[0].id }); return false; } catch (e) { return e.message === 'not_backer'; } })(), 'and the server refuses too');
  await p.context().close();
  // supporters.html with a backend, and without
  p = await mk({ save: null, width: 320, height: 700 });
  await p.goto(URL + 'supporters.html');
  await p.waitForSelector('#g-founding:not([hidden])');
  check(await p.locator('#g-founding li').count() === 1 && /Ros B\./.test(await text(p, '#g-sponsor')) && /sponsored Happy Paws Rescue, Leeds/.test(await text(p, '#g-sponsor')) && await p.locator('#g-thanks').isHidden(), 'supporters.html: approved names in their groups, the rescue with each sponsor');
  check(!(await overflow(p)), 'supporters.html at 320 px: no sideways scrolling');
  await shot(p, 'supporters.png');
  await p.context().close();
  p = await mk({ config: CONFIG_NOACC, save: null });
  await p.goto(URL + 'supporters.html');
  await p.waitForSelector('#later:not([hidden])');
  check(/Names appear here after the campaign/.test(await text(p, '#later')) && await p.locator('#g-founding').isHidden(), 'supporters.html with no backend: names appear after the campaign');
  await p.context().close();

  /* ---------- 7. The paywall link (web only) ---------- */
  p = await mk({ uid: 'u-lou', config: CONFIG_PAY });
  await p.goto(URL + '#road');
  await p.evaluate(() => TR.openPaywall(null, 'road'));
  await p.waitForSelector('#bk-pay');
  await p.click('#bk-pay [data-go="redeem"]');
  await until(p, () => S.view === 'redeem');
  check(true, 'the paywall links to Redeem a backer code');
  await p.context().close();

  check(outside.length === 0, 'no requests leave the test server and the stand-in database', outside.slice(0, 5));
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All backer reward checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
