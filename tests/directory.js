/* The verified provider directory (directory flag; docs/directory.md; supabase/migrations/0026_directory.sql).
   1. Flag off (the default): Near you is unchanged and nothing new is fetched (no module, no wording, no listings);
      provider-apply.html says it is not open and sends nothing; the admin console has no Directory tab.
   2. Flag on without accounts: nothing new in Near you and no listings call.
   3. Flag on with accounts (a stand-in backend): only the postcode AREA letters are sent (never the district, the
      postcode or a town), with the public key and not the person's session; the listings that serve the district
      are picked on the phone, in name order (payment never moves one), anything that looks like a breeder is
      dropped, the type filter changes the list without a new call, a town fetches everything and matches on the
      phone; labels (paid partnership, referral link), "Verified by us on <date>: what we checked", what is not
      checked, and "Report a problem with this listing" opening the support page with the category and reference
      filled in; a failed call and Try again; axe; 320px; German.
   4. provider-apply.html: the evidence asked for follows the type; the error summary, aria-invalid and focus; breeders
      refused on the page; a valid application sent once to directory_apply with only districts, the declarations, the
      exact wording agreed to and the terms version; the server's codes shown; the Turnstile route through the email
      Worker; axe on each state; 320px.
   5. The admin console's Directory tab with a stand-in database (the real rules are in supabase/tests/directory_check.sql):
      a moderator reviews (queue, checklist with register links, ticks need a reason, notes, in review) but cannot
      approve; an admin approves only when every check is ticked, with a re-verification date 12 months ahead by default,
      after a body is added to the accepted list (empty at first); labels; removal needs the reference typed; every
      action is in the audit log; axe.
   Test data is made up: example.org addresses, ZZ postcode districts, "TEST-" numbers.
   Run with: NODE_PATH=$(npm root -g) node tests/directory.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5241, URL = `http://localhost:${PORT}/`;
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const ACCOUNTS = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const DIR_ON = (c) => c.replace('directory: false', 'directory: true');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'en', 'strings-directory.json'), 'utf8'));
const DE = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'de', 'strings-directory.json'), 'utf8'));
const SAVE = { v: 1, ver: 2, view: 'local', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true }, local: { area: 'ZZ1' } };

/* The listings the stand-in server returns (as directory_listings does: approved, public fields, name order). */
const L = (o) => Object.assign({ description: null, website: null, phone: null, email: null, nation: 'eng', body: null, checked: ['identity', 'not_breeder'], verified_on: '2026-11-03', paid: false, referral: false }, o);
const LISTINGS = [
  L({ ref: 'DTEST001', type: 'groomer', name: 'Alpha Test Grooming', town: 'Testtown', areas: ['ZZ1', 'ZZ2'], checked: ['licence', 'insurance', 'identity', 'not_breeder'], website: 'https://alpha.example.org/', phone: '01632 960001' }),
  L({ ref: 'DTEST002', type: 'vet', name: 'Bravo Test Vets', town: 'Testtown', areas: ['ZZ1'], checked: ['rcvs', 'identity', 'not_breeder'], paid: true, email: 'hello@bravo.example.org' }),
  L({ ref: 'DTEST003', type: 'trainer', name: 'Charlie Test Training', town: 'Othertown', areas: ['ZZ1'], body: 'Example Test Body', checked: ['body_accepted', 'membership', 'insurance', 'identity', 'not_breeder', 'methods'], referral: true }),
  L({ ref: 'DTEST004', type: 'walker', name: 'Delta Test Walks', town: 'Testtown', areas: ['ZZ3'] }),
  L({ ref: 'DTEST005', type: 'groomer', name: 'Echo Puppies For Sale', town: 'Testtown', areas: ['ZZ1'] }),
  L({ ref: 'DTEST006', type: 'boarding', name: 'Foxtrot Test Boarding', town: 'Testtown', areas: ['ZZ9'] })
];

/* A stand-in accounts service for the app: configured, nobody signed in. */
const APP_STUB = `(function () {
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: null }); }, user: function () { return null; }, onChange: function () { return function () {}; },
    pushProgress: function () { return ok(); }, mergeOnFirstSignIn: function () { return ok({ source: "device" }); }, listHousehold: function () { return ok({ household: null }); },
    getProfile: function () { return ok({ profile: null }); }, saveProfile: function () { return ok(); },
    accessToken: function () { return Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); } };
})();`;

/* ---------- The admin stand-in database (0026's admin functions, in small) ---------- */
const now = Date.now(), ago = (h) => new Date(now - h * 3600e3).toISOString(), today = () => new Date().toISOString().slice(0, 10);
const plusMonths = (n) => { const d = new Date(); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };
const REQUIRED = { vet: ['rcvs', 'identity', 'not_breeder'], trainer: ['body_accepted', 'membership', 'insurance', 'identity', 'not_breeder', 'methods'], behaviourist: ['body_accepted', 'membership', 'insurance', 'identity', 'not_breeder', 'methods'],
  groomer: ['licence', 'insurance', 'identity', 'not_breeder'], walker: ['licence', 'insurance', 'identity', 'not_breeder', 'methods'], boarding: ['licence', 'insurance', 'identity', 'not_breeder', 'methods'], rescue: ['charity', 'identity', 'not_breeder'] };
const app = (o) => Object.assign({ status: 'pending', description: null, website: null, public_phone: null, public_email: null, nation: 'eng', contact_phone: null, declarations: { accurate: true, not_breeder: true, notice: true, terms: true },
  consent_wording: 'Draft data-use notice and directory terms (test wording).', terms_version: 'directory-draft-1', checks: {}, notes: [], history: [], paid: false, referral: false, verified_at: null, reverify_by: null, submitted_at: ago(30) }, o);
const DB = {
  users: [{ id: 'u-admin', email: 'admin@trialrun.example', role: 'admin' }, { id: 'u-mod', email: 'mod@trialrun.example', role: 'moderator' }],
  sessions: {}, audit: [], bodies: [],
  apps: [
    app({ id: 'a-vet', reference: 'DTESTVET', type: 'vet', business_name: 'Golf Test Vets', town: 'Testtown', areas: ['ZZ1'], contact_name: 'Test Person', contact_email: 'vet@example.org',
      evidence: { rcvs_kind: 'practice', rcvs_number: 'TEST-0001' }, submitted_at: ago(50) }),
    app({ id: 'a-trn', reference: 'DTESTTRN', type: 'trainer', business_name: 'Hotel Test Training', town: 'Testtown', areas: ['ZZ2'], contact_name: 'Test Trainer', contact_email: 'trainer@example.org',
      evidence: { body_name: 'Example Test Body', membership_number: 'TEST-0002', insurer: 'Example Test Insurer' }, declarations: { accurate: true, not_breeder: true, notice: true, terms: true, methods: true, insurance: true }, submitted_at: ago(40) })
  ]
};
const user = (uid) => DB.users.find((u) => u.id === uid);
const roleOf = (uid) => (user(uid) || {}).role || null;
class Fail extends Error {}
const raise = (c) => { throw new Fail(c); };
function need(uid, min, reason) {
  const r = roleOf(uid);
  if (!r || (min === 'admin' && r !== 'admin')) raise('not_admin');
  if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required');
  return r;
}
const log = (uid, action, target, reason, detail) => DB.audit.push({ id: DB.audit.length + 1, actor_email: user(uid).email, action, target_type: 'directory', target_id: target, reason, detail: detail || null, created_at: new Date().toISOString() });
const accepted = (a) => DB.bodies.some((b) => b.active && b.name.toLowerCase() === String(a.evidence.body_name || '').toLowerCase() && b.types.includes(a.type));
const view = (a) => Object.assign({}, a, { required: REQUIRED[a.type], body_accepted: ['trainer', 'behaviourist'].includes(a.type) ? accepted(a) : null, body_register: null, open_concerns: a.reference === 'DTESTVET' ? 1 : 0,
  public: { ref: a.reference, name: a.business_name } });
const findApp = (id) => DB.apps.find((a) => a.id === id) || raise('not_found');
const RPC = {
  my_admin_role: (uid) => roleOf(uid),
  admin_dashboard: (uid) => { need(uid, 'moderator'); return { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: { open_reports: 0, open_concerns: 0 } }; },
  admin_directory_queue: (uid, a) => {
    need(uid, 'moderator'); log(uid, 'directory_queue_viewed', a.p_status, 'Opened the directory queue');
    return DB.apps.filter((x) => a.p_status === 'all' || (a.p_status === 'open' ? ['pending', 'in_review'].includes(x.status) : x.status === a.p_status)).sort((x, y) => x.submitted_at.localeCompare(y.submitted_at)).map(view);
  },
  admin_directory_bodies: (uid) => { need(uid, 'moderator'); return DB.bodies; },
  admin_directory_check: (uid, a) => {
    need(uid, 'moderator', a.p_reason); const x = findApp(a.p_id);
    if (!REQUIRED[x.type].includes(a.p_check)) raise('invalid_input');
    if (a.p_check === 'body_accepted' && a.p_state === 'done' && !accepted(x)) raise('body_not_accepted');
    if (a.p_state === 'open') delete x.checks[a.p_check]; else x.checks[a.p_check] = { state: a.p_state, note: a.p_reason, by_email: user(uid).email, at: new Date().toISOString() };
    log(uid, 'directory_check', x.reference, a.p_reason, { check: a.p_check, state: a.p_state }); return view(x);
  },
  admin_directory_note: (uid, a) => { need(uid, 'moderator', a.p_note); const x = findApp(a.p_id); x.notes.push({ note: a.p_note, author: user(uid).email, created_at: new Date().toISOString() }); log(uid, 'directory_note', x.reference, 'Internal note added'); return null; },
  admin_directory_decide: (uid, a) => {
    const r = need(uid, 'moderator', a.p_reason), x = findApp(a.p_id);
    if (['approved', 'rejected', 'suspended'].includes(a.p_status) && r !== 'admin') raise('not_admin');
    if (a.p_status === 'approved') {
      if (REQUIRED[x.type].some((c) => !x.checks[c])) raise('checks_incomplete');
      if (['trainer', 'behaviourist'].includes(x.type) && !accepted(x)) raise('body_not_accepted');
      x.verified_at = new Date().toISOString(); x.verified_by_email = user(uid).email; x.reverify_by = a.p_reverify || plusMonths(12);
    }
    x.history.push({ from: x.status, to: a.p_status, reason: a.p_reason, role: r, actor: user(uid).email, created_at: new Date().toISOString() });
    log(uid, 'directory_status', x.reference, a.p_reason, { from: x.status, to: a.p_status, reverify_by: a.p_status === 'approved' ? x.reverify_by : null });
    x.status = a.p_status; return view(x);
  },
  admin_directory_labels: (uid, a) => { need(uid, 'admin', a.p_reason); const x = findApp(a.p_id); x.paid = !!a.p_paid; x.referral = !!a.p_referral; log(uid, 'directory_labels', x.reference, a.p_reason, { paid: x.paid, referral: x.referral }); return null; },
  admin_directory_remove: (uid, a) => {
    need(uid, 'admin', a.p_reason); const x = findApp(a.p_id);
    if (String(a.p_confirm || '').trim().toUpperCase() !== x.reference) raise('confirm_required');
    DB.apps = DB.apps.filter((y) => y !== x); log(uid, 'directory_removed', x.reference, a.p_reason, { type: x.type, status: x.status }); return null;
  },
  admin_directory_export: (uid, a) => { need(uid, 'admin', a.p_reason); const x = findApp(a.p_id); log(uid, 'directory_exported', x.reference, a.p_reason); return { format: 'trial-run-directory-record-v1', record: x }; },
  admin_directory_body_save: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    if (!a.p_name || a.p_name.trim().length < 2) raise('invalid_input');
    const b = a.p_id ? DB.bodies.find((x) => x.id === a.p_id) : { id: 'b-' + (DB.bodies.length + 1) };
    Object.assign(b, { name: a.p_name.trim(), types: a.p_types, register_url: a.p_register_url, note: a.p_note, active: a.p_active });
    if (!a.p_id) DB.bodies.push(b);
    log(uid, a.p_id ? 'directory_body_changed' : 'directory_body_added', b.id, a.p_reason, { name: b.name }); return b.id;
  }
};
function rpc(name, auth, args) {
  const uid = (/^Bearer tok-(.+)$/.exec(auth || '') || [])[1];
  if (!uid || !DB.sessions[uid]) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name]) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
  try { return { status: 200, body: RPC[name](uid, args) }; } catch (e) { if (e instanceof Fail) return { status: 400, body: { code: 'P0001', message: e.message } }; throw e; }
}
const ADMIN_STUB = `(function () {
  var uid = window.__uid || "", u = uid ? { id: uid, email: window.__email } : null;
  window.TRCloud = { enabled: true, init: function () { return Promise.resolve({ ok: true, user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; },
    signIn: function () { return Promise.resolve({ ok: true }); }, signOut: function () { u = null; return Promise.resolve({ ok: true }); },
    accessToken: function () { return u ? Promise.resolve({ ok: true, token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); } };
})();`;

(async () => {
  for (let i = 0; ; i++) {
    try { await new Promise((ok, bad) => { server.once('error', bad); server.listen(PORT, ok); }); break; }
    catch (e) { if (e.code !== 'EADDRINUSE' || i > 5) throw e; await new Promise((r) => setTimeout(r, 3000)); }
  }
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  let sent = [];
  const mk = async ({ config = CONFIG, stub = null, save = SAVE, width = 390, locale = 'en-GB', listings = () => ({ status: 200, body: LISTINGS }), apply = null, init = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (init) await ctx.addInitScript(init.fn, init.arg);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: stub }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      const req = r.request(), u = req.url();
      if (u === SUPA + '/rest/v1/rpc/directory_listings') { const a = listings(req); return r.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }); }
      if (u === SUPA + '/rest/v1/rpc/directory_apply' && apply) { const a = apply(req); return r.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }); }
      if (u.startsWith(SUPA + '/rest/v1/rpc/')) { const out = rpc(u.split('/rpc/')[1], req.headers()['authorization'], JSON.parse(req.postData() || '{}')); return r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) }); }
      if (u.startsWith('https://challenges.cloudflare.com/')) {
        const onload = new globalThis.URL(u).searchParams.get('onload');
        return r.fulfill({ contentType: 'text/javascript', body: `window.turnstile = { render: function (sel, o) { document.querySelector(sel).textContent = 'stub'; setTimeout(function () { o.callback('tok-dir'); }, 0); window.__tsAction = o.action; return 'w1'; }, reset: function () {} }; window[${JSON.stringify(onload)}]();` });
      }
      if (u.startsWith('https://email.example.workers.dev/') && apply) { const a = apply(req); return r.fulfill({ status: a.status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(a.body) }); }
      r.fulfill({ contentType: 'text/plain', body: '' });
    });
    ctx.on('request', (r) => sent.push({ url: r.url(), method: r.method(), body: r.postData() || '', headers: r.headers() }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const onLocal = async (p) => { await p.goto(URL); await p.waitForFunction(() => window.S && S.view === 'local' && document.querySelector('#local-choose')); await p.waitForTimeout(400); };
  const dirFetches = () => sent.filter((s) => s.url.includes('directory'));

  /* ---------- 1. Flag off: Near you unchanged, nothing new fetched ---------- */
  sent = [];
  let p = await mk({ config: ACCOUNTS(CONFIG), stub: APP_STUB });
  await onLocal(p);
  const offCards = await p.locator('#view .card[id]').evaluateAll((n) => n.map((x) => x.id));
  check(await p.locator('#directory').count() === 0, 'flag off: no verified services card in Near you');
  check(!dirFetches().length, 'flag off: nothing about the directory is fetched (module, wording or listings)', dirFetches().map((s) => s.url));
  await p.context().close();

  /* ---------- 2. Flag on without accounts: nothing new, no listings call ---------- */
  sent = [];
  p = await mk({ config: DIR_ON(CONFIG) });
  await onLocal(p);
  check(await p.locator('#directory').count() === 0, 'flag on, no accounts: no card');
  check(!sent.some((s) => s.url.includes('rpc/directory_listings')), 'flag on, no accounts: no listings call');
  await p.context().close();

  /* ---------- 3. Flag on with accounts ---------- */
  sent = [];
  p = await mk({ config: DIR_ON(ACCOUNTS(CONFIG)), stub: APP_STUB });
  await onLocal(p);
  await p.waitForSelector('#dir-items');
  const onCards = await p.locator('#view .card[id]').evaluateAll((n) => n.map((x) => x.id));
  check(JSON.stringify(onCards.filter((x) => x !== 'directory')) === JSON.stringify(offCards) && onCards.indexOf('directory') === onCards.indexOf('local-choose') + 1,
    'flag on: the same Near you cards, with Verified local services straight after How to choose', [offCards, onCards]);
  let calls = sent.filter((s) => s.url.endsWith('rpc/directory_listings'));
  check(calls.length === 1 && JSON.parse(calls[0].body).p_area === 'ZZ', 'only the postcode area letters (ZZ) are sent', calls.map((c) => c.body));
  check(!sent.some((s) => /ZZ1/.test(s.url + s.body)), 'the district typed (ZZ1) is never sent anywhere');
  check(calls[0].headers.authorization === 'Bearer anon' && calls[0].headers.apikey === 'anon', 'listings are fetched with the public key, not a session');
  let refs = await p.locator('#dir-items > li').evaluateAll((n) => n.map((x) => x.dataset.ref));
  check(refs.join() === 'DTEST001,DTEST002,DTEST003', 'only the listings that serve ZZ1, in name order (the paid one is not moved up), the breeder-like one dropped', refs);
  check((await p.textContent('#dir-count')).trim() === '3 verified services cover ZZ1.', 'the count says how many cover the area', await p.textContent('#dir-count'));
  const bravo = p.locator('li[data-ref="DTEST002"]'), charlie = p.locator('li[data-ref="DTEST003"]'), alpha = p.locator('li[data-ref="DTEST001"]');
  check(/Paid partnership/.test(await bravo.innerText()) && !/Paid partnership/.test(await alpha.innerText()), 'a paid listing carries the Paid partnership label, like partners');
  check(/Referral link/.test(await charlie.innerText()), 'a referral listing carries the referral label');
  check((await alpha.locator('summary').innerText()).trim() === 'Verified by us on 3 November 2026: what we checked', '"Verified by us on <date>: what we checked"', await alpha.locator('summary').innerText());
  await alpha.locator('summary').click();
  const alphaChecks = await alpha.locator('details li').allInnerTexts();
  check(alphaChecks.length === 4 && alphaChecks[0] === EN['directory.check.licence'] && /do not check the quality/.test(await alpha.locator('details').innerText()), 'what we checked, one line each, and what we do not check', alphaChecks);
  await charlie.locator('summary').click();
  check((await charlie.locator('details').innerText()).includes('Their membership of Example Test Body is confirmed'), 'a trainer listing names the membership body checked');
  check(await alpha.locator('a[href="https://alpha.example.org/"]').getAttribute('rel') === 'noopener noreferrer' && await bravo.locator('a[target="_blank"]').count() === 0, 'websites open safely; no website, no link');
  const report = await alpha.locator('a.dir-report').getAttribute('href');
  check(/^support\.html\?category=other&about=/.test(report) && decodeURIComponent(report).includes('DTEST001'), 'Report a problem links to the support page with the reference', report);
  check(await p.locator('#directory a[href="provider-apply.html"]').count() === 1, 'a link for businesses to apply');
  await axe(p, 'Near you with verified services');
  /* The type filter: no new call, focus stays on the filter. */
  await p.focus('#dir-type');
  await p.selectOption('#dir-type', 'groomer');
  refs = await p.locator('#dir-items > li').evaluateAll((n) => n.map((x) => x.dataset.ref));
  check(refs.join() === 'DTEST001' && (await p.textContent('#dir-count')).trim() === '1 verified service covers ZZ1.', 'filtering by type', refs);
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'dir-type', 'focus stays on the filter');
  await p.selectOption('#dir-type', 'rescue');
  check(/not verified any services of this type/.test(await p.textContent('#dir-none')), 'no listing of a type says so');
  await p.selectOption('#dir-type', '');
  check(sent.filter((s) => s.url.endsWith('rpc/directory_listings')).length === 1, 'filtering never fetches again');
  /* The report link: the support page opens with the category and the listing filled in. */
  await p.goto(URL + report);
  await p.waitForSelector('#about');
  check(await p.inputValue('#category') === 'other' && (await p.inputValue('#about')).includes('DTEST001'), 'the support page opens with "Something else" and the listing reference', await p.inputValue('#about'));
  await p.context().close();

  /* A full postcode is cut to its district by Near you; a town fetches everything and matches on the phone. */
  sent = [];
  p = await mk({ config: DIR_ON(ACCOUNTS(CONFIG)), stub: APP_STUB, save: Object.assign({}, SAVE, { local: { area: '' } }) });
  await onLocal(p);
  check(await p.locator('#dir-noarea').count() === 1 && !sent.some((s) => s.url.includes('rpc/directory_listings')), 'no area yet: asks for one and fetches nothing');
  await p.fill('#local-area-in', 'zz2 9zz');
  await p.click('button[data-act="localarea"]');
  await p.waitForSelector('#dir-items');
  refs = await p.locator('#dir-items > li').evaluateAll((n) => n.map((x) => x.dataset.ref));
  calls = sent.filter((s) => s.url.endsWith('rpc/directory_listings'));
  check(refs.join() === 'DTEST001' && calls.length === 1 && JSON.parse(calls[0].body).p_area === 'ZZ' && !sent.some((s) => /ZZ2|9ZZ/i.test(s.url + s.body)), 'a full postcode: only ZZ is sent; ZZ2 is matched on the phone', [refs, calls.map((c) => c.body)]);
  await p.fill('#local-area-in', 'Testtown');
  await p.click('button[data-act="localarea"]');
  await p.waitForFunction(() => document.querySelectorAll('#dir-items > li').length === 4);
  refs = await p.locator('#dir-items > li').evaluateAll((n) => n.map((x) => x.dataset.ref));
  calls = sent.filter((s) => s.url.endsWith('rpc/directory_listings'));
  check(refs.join() === 'DTEST001,DTEST002,DTEST004,DTEST006' && JSON.parse(calls[calls.length - 1].body).p_area === null && !sent.some((s) => /testtown/i.test(s.body)), 'a town: nothing about it is sent (p_area null), the town is matched on the phone', [refs, calls.map((c) => c.body)]);
  await p.context().close();

  /* A failed call, then Try again. 320px. */
  sent = [];
  let fails = 1;
  p = await mk({ config: DIR_ON(ACCOUNTS(CONFIG)), stub: APP_STUB, width: 320, listings: () => (fails-- > 0 ? { status: 500, body: { message: 'down' } } : { status: 200, body: LISTINGS }) });
  await onLocal(p);
  await p.waitForSelector('#dir-error');
  check(/could not load/.test(await p.textContent('#dir-error')), 'a failed call says so, with Try again');
  await p.click('[data-act="dirretry"]');
  await p.waitForSelector('#dir-items');
  check(await p.locator('#dir-items > li').count() === 3, 'Try again loads the list');
  check(!(await overflow(p)), '320px: nothing wider than the screen');
  await p.locator('li[data-ref="DTEST003"] summary').click();
  await axe(p, 'Near you at 320px, a listing open');
  await p.context().close();

  /* German */
  p = await mk({ config: DIR_ON(ACCOUNTS(CONFIG)).replace(/locales:\s*\[[^\]]*\]/, 'locales: ["en", "de"]'), stub: APP_STUB, locale: 'de-DE' });
  await onLocal(p);
  await p.waitForSelector('#dir-items');
  const deText = await p.textContent('#directory');
  check(deText.includes(DE['directory.title']) && deText.includes(DE['directory.report']) && !/directory\.[a-z_]+/.test(deText), 'German: the card in German, no missing wording', deText.slice(0, 200));
  check((await p.locator('li[data-ref="DTEST001"] summary').innerText()).startsWith('Von uns geprüft am 3. November 2026'), 'German: the verified date', await p.locator('li[data-ref="DTEST001"] summary').innerText());
  await p.context().close();

  /* ---------- 4. The application page ---------- */
  sent = [];
  p = await mk({ save: null });
  await p.goto(URL + 'provider-apply.html');
  check(await p.isVisible('#closed') && !(await p.isVisible('#apply')), 'flag off: the page says applications are not open, with no form');
  await axe(p, 'provider-apply.html (closed)');
  await p.context().close();
  check(!sent.some((s) => s.method === 'POST'), 'flag off: the page sends nothing');

  let applied = [];
  const okApply = (req) => { applied.push(JSON.parse(req.postData())); return { status: 200, body: 'DTESTNEW' }; };
  p = await mk({ save: null, config: DIR_ON(ACCOUNTS(CONFIG)), apply: okApply });
  await p.goto(URL + 'provider-apply.html');
  await p.waitForSelector('#apply:not([hidden])');
  await axe(p, 'provider-apply.html (form)');
  const visibleEv = async () => p.locator('.ev').evaluateAll((n) => n.filter((x) => !x.hidden && x.offsetParent !== null).map((x) => x.dataset.types));
  await p.selectOption('#type', 'vet');
  check((await p.isVisible('#rcvs_number')) && !(await p.isVisible('#body_name')) && !(await p.isVisible('#insurer')), 'a vet is asked for the RCVS registration only');
  await p.selectOption('#type', 'trainer');
  check((await p.isVisible('#body_name')) && (await p.isVisible('#membership_number')) && (await p.isVisible('#insurer')) && (await p.isVisible('#d_methods')) && !(await p.isVisible('#rcvs_number')), 'a trainer: membership body and number, insurance, the methods promise');
  check(await p.locator('#body_name').evaluate((e) => e.tagName) === 'INPUT', 'the membership body is typed, not chosen from a list');
  await p.selectOption('#type', 'groomer');
  check((await p.isVisible('#licence_needed')) && !(await p.isVisible('#licence_number')), 'a groomer is asked whether they need a licence');
  await p.check('input[name="licence_needed"][value="yes"]');
  check(await p.isVisible('#licence_number'), 'answering yes asks for the licence');
  await p.selectOption('#type', 'boarding');
  check((await p.isVisible('#licence_number')) && (await p.isVisible('#licence_expiry')), 'boarding always gives its licence and expiry', await visibleEv());
  /* Empty: the summary, aria-invalid, focus. */
  await p.selectOption('#type', '');
  await p.click('#submit');
  await p.waitForSelector('#summary:not([hidden])');
  check(await p.evaluate(() => document.activeElement.id) === 'summary' && await p.locator('#summary-list li').count() >= 6 && await p.getAttribute('#business_name', 'aria-invalid') === 'true', 'an empty form: the error summary takes focus and fields are marked invalid', await p.locator('#summary-list li').count());
  await axe(p, 'provider-apply.html (errors)');
  /* A valid groomer that needs no licence, but first a breeder name. */
  await p.selectOption('#type', 'groomer');
  await p.fill('#business_name', 'India Test Puppies For Sale');
  await p.fill('#description', 'Grooming for dogs of every size (test listing).');
  await p.fill('#website', 'https://india.example.org/');
  await p.fill('#public_phone', '01632 960002');
  await p.fill('#town', 'Testtown');
  await p.selectOption('#nation', 'eng');
  await p.fill('#areas', 'zz1, ZZ2 zz1 ZZ 1AB');
  await p.check('input[name="licence_needed"][value="no"]');
  await p.fill('#insurer', 'Example Test Insurer');
  await p.fill('#contact_name', 'Test Applicant');
  await p.fill('#contact_email', 'applicant@example.org');
  for (const id of ['d_accurate', 'd_not_breeder', 'd_insurance', 'd_notice', 'd_terms']) await p.check('#' + id);
  await p.click('#submit');
  await p.waitForSelector('#summary:not([hidden])');
  const errsShown = await p.locator('#summary-list').innerText();
  check(/breeders/i.test(errsShown) && /district/i.test(errsShown) && !applied.length, 'a breeder name and a full postcode in the areas are refused on the page; nothing sent', errsShown);
  await p.fill('#business_name', 'India Test Grooming');
  await p.fill('#areas', 'zz1, ZZ2 zz1');
  await p.click('#submit');
  await p.waitForSelector('#done:not([hidden])');
  check(applied.length === 1 && (await p.textContent('#done-ref')).trim() === 'DTESTNEW', 'a valid application is sent once and the reference shown');
  const P = applied[0].p;
  check(P.type === 'groomer' && JSON.stringify(P.areas) === '["ZZ1","ZZ2"]' && P.evidence.licence_needed === false && P.evidence.insurer === 'Example Test Insurer' && !('rcvs_number' in P.evidence),
    'the payload: districts only (deduplicated), the evidence for the type only', P);
  check(P.declarations.accurate && P.declarations.not_breeder && P.declarations.insurance && P.declarations.notice && P.declarations.terms && P.declarations.methods === undefined, 'the declarations for the type', P.declarations);
  check(P.terms_version === 'directory-draft-1' && /\[x\]/.test(P.consent_wording) && P.consent_wording.length > 200, 'the exact wording agreed to and the terms version are sent', P.consent_wording.slice(0, 120));
  check(sent.filter((s) => s.url.includes('directory_apply'))[0].headers.authorization === 'Bearer anon', 'the application goes with the public key');
  await axe(p, 'provider-apply.html (sent)');
  await p.context().close();

  /* The server's answers; 320px. */
  p = await mk({ save: null, width: 320, config: DIR_ON(ACCOUNTS(CONFIG)), apply: () => ({ status: 400, body: { code: 'P0001', message: 'already_applied' } }) });
  await p.goto(URL + 'provider-apply.html');
  await p.selectOption('#type', 'vet');
  await p.fill('#business_name', 'Juliet Test Vets'); await p.fill('#town', 'Testtown'); await p.selectOption('#nation', 'wal'); await p.fill('#areas', 'ZZ4');
  await p.check('input[name="rcvs_kind"][value="practice"]'); await p.fill('#rcvs_number', 'TEST-0003');
  await p.fill('#contact_name', 'Test Applicant'); await p.fill('#contact_email', 'vets@example.org');
  for (const id of ['d_accurate', 'd_not_breeder', 'd_notice', 'd_terms']) await p.check('#' + id);
  await p.click('#submit');
  await p.waitForSelector('#fail:not([hidden])');
  check(/already have an application/.test(await p.textContent('#fail')), 'already applied: said plainly');
  check(!(await overflow(p)), 'provider-apply.html at 320px: nothing wider than the screen');
  await p.context().close();

  /* Through the email Worker with Turnstile. */
  applied = []; sent = [];
  const viaWorker = DIR_ON(ACCOUNTS(CONFIG)).replace('directoryApplyUrl: ""', 'directoryApplyUrl: "https://email.example.workers.dev/forms/directory"').replace('turnstileSiteKey: ""', 'turnstileSiteKey: "1x00000000000000000000AA"');
  p = await mk({ save: null, config: viaWorker, apply: okApply });
  await p.goto(URL + 'provider-apply.html');
  await p.waitForFunction(() => window.__tsAction);
  check(await p.evaluate(() => window.__tsAction) === 'directory', 'with a site key and directoryApplyUrl: a Turnstile check with action "directory"');
  await p.selectOption('#type', 'rescue');
  await p.fill('#business_name', 'Kilo Test Rescue'); await p.fill('#town', 'Testtown'); await p.selectOption('#nation', 'sco'); await p.fill('#areas', 'ZZ5');
  await p.fill('#charity_number', 'TEST-0004'); await p.selectOption('#regulator', 'oscr');
  await p.fill('#contact_name', 'Test Applicant'); await p.fill('#contact_email', 'rescue@example.org');
  for (const id of ['d_accurate', 'd_not_breeder', 'd_notice', 'd_terms']) await p.check('#' + id);
  await p.click('#submit');
  await p.waitForSelector('#done:not([hidden])');
  check(applied.length === 1 && applied[0].turnstile_token === 'tok-dir' && applied[0].p.evidence.regulator === 'oscr' && !sent.some((s) => s.url.includes('rpc/directory_apply')), 'sent to the email Worker with the token, not straight to the database', applied[0]);
  await p.context().close();

  /* ---------- 5. The admin console ---------- */
  const asUser = (uid) => { DB.sessions[uid] = true; return { fn: (x) => { window.__uid = x.uid; window.__email = x.email; }, arg: { uid, email: user(uid).email } }; };
  const ADMIN_CFG = DIR_ON(ACCOUNTS(CONFIG));
  async function act(p, sel, { reason, confirm, fields = {} } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    for (const [k, v] of Object.entries(fields)) { const f = p.locator('#dlg-' + k); if ((await f.evaluate((e) => e.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(String(v)); }
    if (reason) await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    const enabled = !(await p.locator('#dlg-ok').isDisabled());
    const values = {}; for (const k of await p.locator('#dlg [id^="dlg-"]').evaluateAll((n) => n.map((x) => x.id))) values[k] = await p.locator('#' + k).inputValue().catch(() => null);
    if (enabled) await p.click('#dlg-ok'); else await p.click('#dlg-cancel');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
    await p.waitForTimeout(150);
    return { enabled, values };
  }
  const audits = (a) => DB.audit.filter((x) => x.action === a);
  const card = (p, id) => p.locator(`article[data-app="${id}"]`);
  const tabs = async (p) => p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));

  /* Flag off: no tab. */
  p = await mk({ save: null, config: ACCOUNTS(CONFIG), stub: ADMIN_STUB, init: asUser('u-admin'), width: 1280 });
  await p.goto(URL + 'admin/');
  await p.waitForSelector('.anav');
  check(!(await tabs(p)).includes('directory'), 'flag off: no Directory tab in the console');
  await p.context().close();

  /* A moderator. */
  p = await mk({ save: null, config: ADMIN_CFG, stub: ADMIN_STUB, init: asUser('u-mod'), width: 1280 });
  await p.goto(URL + 'admin/');
  await p.waitForSelector('.anav');
  check((await tabs(p)).includes('directory'), 'moderator: the Directory tab');
  await p.click('[data-tab="directory"]');
  await p.waitForSelector('#dir-queue');
  let ids = await p.locator('#dir-queue article').evaluateAll((n) => n.map((x) => x.dataset.app));
  check(ids.join() === 'a-vet,a-trn' && audits('directory_queue_viewed').length === 1, 'the queue, oldest first; opening it is audited', ids);
  let vet = await card(p, 'a-vet').innerText();
  check(/Golf Test Vets/.test(vet) && /TEST-0001/.test(vet) && /vet@example\.org/.test(vet) && /1 open report/.test(vet) && /DTESTVET/.test(vet), 'an application: business, evidence, contact (staff only), reference and open reports', vet.slice(0, 300));
  check(await card(p, 'a-vet').locator('a[href="https://findavet.rcvs.org.uk/find-a-vet-practice/"]').count() === 1, 'the RCVS check links to the RCVS register');
  check(await card(p, 'a-trn').locator('li[data-check="body_accepted"] button[data-state="done"]').isDisabled() && /not on the accepted list/.test(await card(p, 'a-trn').locator('li[data-check="body_accepted"]').innerText()), 'a trainer whose body is not on the (empty) accepted list cannot be ticked');
  check(/No bodies accepted yet/.test(await p.textContent('#dbodies')) && /owner and a lawyer/.test(await p.textContent('#dbodies')) && await p.locator('#dbodies [data-act="d-body"]').count() === 0, 'the accepted bodies start empty, with the note; moderators cannot change them');
  check(await card(p, 'a-vet').locator('[data-act="d-approve"], [data-act="d-remove"], [data-act="d-labels"]').count() === 0, 'moderator: no approve, remove or labels buttons');
  let d = await act(p, 'article[data-app="a-vet"] li[data-check="rcvs"] button[data-state="done"]', {});
  check(!d.enabled && !audits('directory_check').length, 'ticking a check needs what you checked');
  await act(p, 'article[data-app="a-vet"] li[data-check="rcvs"] button[data-state="done"]', { reason: 'Found on the RCVS register on test day' });
  await p.waitForSelector('article[data-app="a-vet"] li[data-check="rcvs"] button[data-state="open"]');
  check(DB.apps[0].checks.rcvs.note === 'Found on the RCVS register on test day' && audits('directory_check').length === 1 && /mod@trialrun\.example/.test(await card(p, 'a-vet').locator('li[data-check="rcvs"]').innerText()), 'ticked: who, when and what, in the audit log too');
  await p.fill('#dnote-a-vet', 'Asked the practice to confirm the contact (test note).');
  await p.click('form[data-form="d-note"][data-id="a-vet"] button');
  await p.waitForFunction(() => /test note/.test(document.querySelector('article[data-app="a-vet"] .notes')?.innerText || ''));
  check(audits('directory_note').length === 1, 'an internal note, audited');
  await act(p, 'article[data-app="a-vet"] [data-act="d-status"][data-status="in_review"]', { reason: 'Checking it now' });
  await p.waitForFunction(() => /In review/.test(document.querySelector('article[data-app="a-vet"] [data-status]')?.innerText || ''));
  check(DB.apps[0].status === 'in_review', 'moderator: start review');
  const modDirect = await p.evaluate(async () => (await window.TRAdmin.API.rpc('admin_directory_decide', { p_id: 'a-vet', p_status: 'approved', p_reason: 'Trying', p_reverify: null })).error.code);
  check(modDirect === 'not_admin', 'moderator: the server refuses an approval', modDirect);
  await axe(p, 'admin Directory tab (moderator)');
  await p.context().close();

  /* An admin. */
  p = await mk({ save: null, config: ADMIN_CFG, stub: ADMIN_STUB, init: asUser('u-admin'), width: 1280 });
  await p.goto(URL + 'admin/#directory');
  await p.waitForSelector('#dir-queue');
  await p.click('article[data-app="a-vet"] [data-act="d-approve"]');
  await p.waitForSelector('#amsg.alert:not([hidden])');
  check(await p.locator('#dlg[open]').count() === 0 && /must be ticked/.test(await p.textContent('#amsg')) && DB.apps[0].status === 'in_review', 'admin: approve is refused while checks are missing');
  for (const c of ['identity', 'not_breeder']) {
    await act(p, `article[data-app="a-vet"] li[data-check="${c}"] button[data-state="done"]`, { reason: 'Checked the website and replied by email (test)' });
    await p.waitForSelector(`article[data-app="a-vet"] li[data-check="${c}"] button[data-state="open"]`);
  }
  d = await act(p, 'article[data-app="a-vet"] [data-act="d-approve"]', { reason: 'All three checks done (test)' });
  check(d.values['dlg-reverify'] === plusMonths(12), 'approving offers a re-verification date 12 months ahead', d.values);
  await p.waitForFunction(() => !document.querySelector('article[data-app="a-vet"]'));
  const v0 = DB.apps.find((x) => x.id === 'a-vet');
  check(v0.status === 'approved' && v0.reverify_by === plusMonths(12) && audits('directory_status').some((a) => a.detail.to === 'approved'), 'approved, with the re-verification date, audited');
  await p.selectOption('#d-status', 'approved');
  await p.waitForSelector('article[data-app="a-vet"]');
  check(/re-verify by/.test(await card(p, 'a-vet').innerText()) && await card(p, 'a-vet').locator('[data-act="d-status"][data-status="suspended"]').count() === 1, 'the approved list: re-verify date and Suspend');
  await act(p, 'article[data-app="a-vet"] [data-act="d-labels"]', { reason: 'Signed a partnership (test)', fields: { paid: 'true' } });
  check(DB.apps[0].paid === true && audits('directory_labels').length === 1, 'labels: paid partnership, audited');
  /* The accepted bodies: an admin adds one, then the trainer's check can be ticked. */
  await p.selectOption('#d-status', 'open');
  await p.waitForSelector('article[data-app="a-trn"]');
  await act(p, '#dbodies [data-act="d-body"]', { reason: 'Agreed by the owner and lawyer (test)', fields: { name: 'Example Test Body' } });
  await p.waitForSelector('#dbody-list');
  check(DB.bodies.length === 1 && audits('directory_body_added').length === 1, 'admin: a body added to the accepted list, audited');
  check(!(await card(p, 'a-trn').locator('li[data-check="body_accepted"] button[data-state="done"]').isDisabled()), 'the trainer\'s body check can now be ticked');
  /* Remove for good needs the reference typed. */
  d = await act(p, 'article[data-app="a-trn"] [data-act="d-remove"]', { reason: 'The business asked (test)', confirm: 'WRONG' });
  check(!d.enabled && DB.apps.some((x) => x.id === 'a-trn'), 'removal: the wrong reference keeps the button off');
  await act(p, 'article[data-app="a-trn"] [data-act="d-remove"]', { reason: 'The business asked (test)', confirm: 'dtesttrn' });
  await p.waitForFunction(() => !document.querySelector('article[data-app="a-trn"]'));
  check(!DB.apps.some((x) => x.id === 'a-trn') && audits('directory_removed').length === 1 && audits('directory_removed')[0].detail.type === 'trainer', 'removed for good with the reference typed, audited');
  await axe(p, 'admin Directory tab (admin)');
  await p.context().close();

  check(!errs.some((e) => /PAGEERR|CONSOLE/.test(e)), 'no page errors');
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('directory: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
