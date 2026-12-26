/* The partner portal (www/partners/) and partner invites in the app (features/partners/), with a stand-in accounts
   service. The stand-in keeps its data here in Node, shared by every browser, so a partner and a person can use it at
   the same time, the way the real database would (supabase/migrations/0004_partners.sql; its rules are tested in
   supabase/tests/partners_check.sql, and the TRCloud functions in tests/cloud.test.js).
   Covers: the flag off (no change), sign-in, creating an organisation, the pending banner and admin verification,
   invite link + QR (no email stored by default; an email only with consent), branding (contrast limit, logo privacy),
   the person accepting with branding on the first run, sharing on and off changing what the dashboard shows, the CSV
   holding only shared fields, the certificate check, colleagues, plans (and that the plan file matches the
   migration), and narrow screens.
   Run with: NODE_PATH=$(npm root -g) node tests/partners.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'partners');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5197, URL = `http://localhost:${PORT}/`, PORTAL = URL + 'partners/';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CONFIG_ON = CONFIG.replace('partnerPortal: false', 'partnerPortal: true').replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const CLOUD = fs.readFileSync(path.join(ROOT, 'js', 'cloud.js'), 'utf8');
const MSG = Object.fromEntries([...CLOUD.slice(CLOUD.indexOf('var MESSAGES = {')).split('\n  };')[0].matchAll(/\n\s+(\w+): ?"([^"]*)"/g)].map((m) => [m[1], m[2]]));
const PLANS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'partner-plans.json'), 'utf8'));
const MIGRATION = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0004_partners.sql'), 'utf8');
const CERT = 'TRC7Q4K9MZP';

/* ---------- The stand-in service's data and rules (a small copy of 0004_partners.sql) ---------- */
const DB = { sessions: {}, orgs: [], members: [], staff: [], invites: [], cohorts: [], consents: [], audit: [], calls: [] };
let seq = 0;
const nextId = (p) => p + '-' + (++seq).toString(36).padStart(4, '0');
const code = () => Array.from({ length: 10 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const ok = (x) => Object.assign({ ok: true }, x || {});
const bad = (c) => ({ ok: false, error: { code: c, message: MSG[c] || c } });
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const colourOk = (c) => /^#[0-9a-f]{6}$/i.test(c) && 1.05 / (lum(c) + 0.05) >= 4.5;
const member = (uid, org) => DB.members.find((m) => m.user === uid && m.org === org);
const orgOut = (o, role) => ({ id: o.id, name: o.name, type: o.type, area: o.area, website: o.website, reg_number: o.reg_number, verification: o.verification, verification_note: o.verification_note || null, plan: o.plan, plan_until: null, logo_url: o.logo_url, colour: o.colour, welcome: o.welcome, my_role: role || null });
const brandOut = (o) => ({ name: o.name, type: o.type, logo_url: o.logo_url, colour: o.colour, welcome: o.welcome });
const log = (org, action, uid, visible = true) => DB.audit.push({ org, action, actor: uid, visible, created_at: new Date().toISOString() });
const API = {
  session: (uid) => ok({ user: DB.sessions[uid] || null }),
  signIn: () => ok(),
  verifyCode: (uid, email, c) => { if (c !== '123456') return bad('invalid_code'); DB.sessions[uid] = { id: uid, email }; return ok({ user: DB.sessions[uid] }); },
  signOut: (uid) => { delete DB.sessions[uid]; return ok(); },
  partnerOrgs: (uid) => ok({ orgs: DB.members.filter((m) => m.user === uid).map((m) => orgOut(DB.orgs.find((o) => o.id === m.org), m.role)) }),
  createPartnerOrg: (uid, o, name) => {
    if (!o.name || !o.area || !['rescue', 'breeder', 'club', 'council'].includes(o.type)) return bad('invalid_input');
    const org = { id: nextId('org'), name: o.name, type: o.type, area: o.area, website: o.website || null, reg_number: o.reg_number || null, verification: 'pending', plan: 'pilot', logo_url: null, colour: null, welcome: null };
    DB.orgs.push(org); DB.members.push({ org: org.id, user: uid, role: 'owner', display_name: name || null, joined_at: new Date().toISOString() }); log(org.id, 'org_created', uid);
    return ok({ id: org.id });
  },
  updatePartnerOrg: (uid, id, ch) => {
    const m = member(uid, id); if (!m || m.role !== 'owner') return bad('not_partner_owner');
    if (ch.colour && !colourOk(ch.colour)) return bad('colour_contrast');
    const o = DB.orgs.find((x) => x.id === id);
    if (o.verification === 'verified' && ((ch.name && ch.name !== o.name) || (ch.type && ch.type !== o.type))) o.verification = 'pending';
    Object.assign(o, ch); log(id, 'org_updated', uid); return ok();
  },
  listPartnerMembers: (uid, id) => (member(uid, id) ? ok({ members: DB.members.filter((m) => m.org === id).map((m) => ({ user_id: m.user, display_name: m.display_name, role: m.role, joined_at: m.joined_at, is_me: m.user === uid })) }) : bad('not_partner_member')),
  invitePartnerColleague: (uid, id, role) => {
    const m = member(uid, id); if (!m || m.role !== 'owner') return bad('not_partner_owner');
    const c = code(); DB.staff.push({ code: c, org: id, role: role || 'staff' }); log(id, 'colleague_link_created', uid);
    return ok({ code: c, expires_at: new Date(Date.now() + 7 * 864e5).toISOString() });
  },
  joinPartnerOrg: (uid, c, name) => {
    const s = DB.staff.find((x) => x.code === c && !x.used); if (!s) return bad('invite_invalid');
    s.used = true; DB.members.push({ org: s.org, user: uid, role: s.role, display_name: name || null, joined_at: new Date().toISOString() }); log(s.org, 'member_joined', uid);
    return ok({ org_id: s.org, name: DB.orgs.find((o) => o.id === s.org).name });
  },
  removePartnerMember: (uid, id, who) => { DB.members = DB.members.filter((m) => !(m.org === id && m.user === who)); return ok(); },
  createPartnerInvite: (uid, id, inv) => {
    if (!member(uid, id)) return bad('not_partner_member');
    if (DB.orgs.find((o) => o.id === id).verification === 'rejected') return bad('org_rejected');
    if (!inv.reference) return bad('invalid_input');
    if (inv.email && inv.emailConsent !== true) return bad('email_consent');
    const c = code(); DB.invites.push({ code: c, org: id, reference: inv.reference, email: inv.email || null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 90 * 864e5).toISOString(), revoked: false, accepted_by: null });
    log(id, 'invite_created', uid); return ok({ code: c, expires_at: DB.invites[DB.invites.length - 1].expires_at });
  },
  revokePartnerInvite: (uid, c) => { const i = DB.invites.find((x) => x.code === c); if (!i || !member(uid, i.org)) return bad('invite_invalid'); i.revoked = true; log(i.org, 'invite_revoked', uid); return ok(); },
  partnerDashboard: (uid, id) => {
    if (!member(uid, id)) return bad('not_partner_member');
    const mine = DB.invites.filter((i) => i.org === id);
    const people = mine.map((i) => {
      const c = DB.cohorts.find((x) => x.code === i.code), shared = !!(c && c.sharing);
      /* i.leak: a deliberately faulty row (progress for someone not sharing), to prove the page itself never shows it */
      const src = shared ? c : i.leak ? { stops_done: 7, test_parts: ['theory'], certificate_code: 'LEAKED1234', sharing_since: null, progress_at: null } : null;
      return { code: i.code, reference: i.reference, email: i.email, created_at: i.created_at, expires_at: i.expires_at,
        status: i.revoked ? 'revoked' : shared ? 'shared' : 'invited', shared,
        sharing_since: src ? src.sharing_since : null, stops_done: src ? src.stops_done : null, test_parts: src ? src.test_parts : null,
        certificate_code: src ? src.certificate_code : null, progress_at: src ? src.progress_at : null };
    });
    const accepted = mine.filter((i) => i.accepted_by), sharingAll = accepted.every((i) => (DB.cohorts.find((x) => x.code === i.code) || {}).sharing);
    const small = (n) => (n < 5 && !sharingAll ? null : n);
    const done = accepted.filter((i) => DB.cohorts.find((x) => x.code === i.code).certified).length;
    return ok({ people, counts: { invites: mine.length, starts: small(accepted.length), completions: small(done) } });
  },
  logPartnerExport: (uid, id, rows) => { log(id, 'csv_exported', uid); DB.exports = (DB.exports || 0) + 1; DB.exportRows = rows; return ok(); },
  partnerActivity: (uid, id) => ok({ items: DB.audit.filter((a) => a.org === id && a.visible).map((a) => ({ action: a.action, detail: null, actor_id: a.actor, created_at: a.created_at })).reverse() }),
  partnerInviteInfo: (uid, c) => {
    const i = DB.invites.find((x) => x.code === c); if (!i) return ok({ valid: false, reason: 'invite_invalid', org: null });
    const o = DB.orgs.find((x) => x.id === i.org);
    if (i.revoked) return ok({ valid: false, reason: 'invite_revoked', org: null });
    if (o.verification !== 'verified') return ok({ valid: false, reason: 'org_pending', org: null });
    if (i.accepted_by && i.accepted_by !== uid) return ok({ valid: false, reason: 'invite_used', org: null });
    return ok({ valid: true, reason: null, org: brandOut(o) });
  },
  joinPartnerCohort: (uid, c) => {
    const i = DB.invites.find((x) => x.code === c); if (!i || i.revoked) return bad('invite_invalid');
    const o = DB.orgs.find((x) => x.id === i.org); if (o.verification !== 'verified') return bad('org_pending');
    if (i.accepted_by && i.accepted_by !== uid) return bad('invite_used');
    i.accepted_by = uid;
    let co = DB.cohorts.find((x) => x.org === i.org && x.user === uid);
    if (!co) { co = { org: i.org, user: uid, code: c, sharing: false, joined_at: new Date().toISOString() }; DB.cohorts.push(co); }
    return ok({ org_id: o.id, org: brandOut(o), sharing: co.sharing });
  },
  setPartnerSharing: (uid, id, granted, wording) => {
    const co = DB.cohorts.find((x) => x.org === id && x.user === uid); if (!co) return bad('not_found');
    if (!wording) return bad('consent_required');
    DB.consents.push({ org: id, user: uid, granted, wording, version: '2026-12', at: new Date().toISOString() });
    co.sharing = granted;
    if (granted) co.sharing_since = new Date().toISOString();
    else Object.assign(co, { sharing_since: null, stops_done: null, test_parts: null, certificate_code: null, progress_at: null, certified: false });
    return ok();
  },
  sharePartnerProgress: (uid, id, p) => {
    const co = DB.cohorts.find((x) => x.org === id && x.user === uid); if (!co || !co.sharing) return bad('consent_required');
    DB.shared = (DB.shared || []).concat([p]);
    Object.assign(co, { stops_done: p.stops_done, test_parts: p.test_parts, certificate_code: p.certificate_code, progress_at: new Date().toISOString(), certified: !!p.certificate_code });
    return ok();
  },
  myPartnerCohorts: (uid) => ok({ cohorts: DB.cohorts.filter((c) => c.user === uid).map((c) => ({ org_id: c.org, org: brandOut(DB.orgs.find((o) => o.id === c.org)), joined_at: c.joined_at, sharing: c.sharing, sharing_since: c.sharing_since || null })) }),
  leavePartnerCohort: (uid, id, wording) => { const co = DB.cohorts.find((x) => x.org === id && x.user === uid); if (co && co.sharing) DB.consents.push({ org: id, user: uid, granted: false, wording, at: new Date().toISOString() }); DB.cohorts = DB.cohorts.filter((x) => x !== co); return ok(); },
  verifyCertificate: (uid, c) => ok(String(c).replace(/[^A-Z0-9]/gi, '').toUpperCase() === CERT ? { valid: true, first_initial: 'S', nation: 'eng', issued_at: '2026-12-01T10:00:00Z' } : { valid: false, first_initial: null, nation: null, issued_at: null })
};
/* What Pawprentice's admin does in the Supabase dashboard. */
const adminSetVerification = (orgId, v) => { DB.orgs.find((o) => o.id === orgId).verification = v; };

/* The browser half of the stand-in: TRCloud, with every call going to API above. */
const STUB = `(function () {
  var uid = window.__uid || "nobody", u = null, subs = [];
  var call = function (m) { return function () { var a = [].slice.call(arguments); return window.__backend(uid, m, JSON.parse(JSON.stringify(a))); }; };
  var notify = function (ev) { subs.forEach(function (f) { try { f(u, ev); } catch (e) { console.error(e); } }); };
  var appFolder = location.origin + "/";
  var partnerLink = function (c) { return appFolder + "#partner=" + c; };
  var lum = function (hex) { return [1, 3, 5].map(function (i) { var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (s, v, i) { return s + v * [0.2126, 0.7152, 0.0722][i]; }, 0); };
  var contrast = function (hex) { return typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex) ? 1.05 / (lum(hex) + 0.05) : 0; };
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var T = window.TRCloud = {
    enabled: true,
    init: function () { return call("session")().then(function (r) { var had = !!u; u = r.user; if (u && !had) notify("INITIAL_SESSION"); return { ok: true, user: u }; }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    signIn: call("signIn"),
    verifyCode: function (e, c) { return call("verifyCode")(e, c).then(function (r) { if (r.ok) { u = r.user; notify("SIGNED_IN"); } return r; }); },
    signOut: function () { return call("signOut")().then(function (r) { u = null; notify("SIGNED_OUT"); return r; }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); },
    mergeOnFirstSignIn: function () { return okP({ source: "device" }); }, listHousehold: function () { return okP({ household: null }); },
    getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); },
    issueCertificate: function () { return okP({ code: "${CERT}", link: "x" }); },
    verifyCertificate: call("verifyCertificate"),
    partnerOrgs: call("partnerOrgs"), createPartnerOrg: call("createPartnerOrg"), updatePartnerOrg: call("updatePartnerOrg"),
    listPartnerMembers: call("listPartnerMembers"), removePartnerMember: call("removePartnerMember"), joinPartnerOrg: call("joinPartnerOrg"),
    invitePartnerColleague: function (o, r) { return call("invitePartnerColleague")(o, r).then(function (x) { if (x.ok) x.link = appFolder + "partners/#join=" + x.code; return x; }); },
    createPartnerInvite: function (o, i) { return call("createPartnerInvite")(o, i).then(function (x) { if (x.ok) x.link = partnerLink(x.code); return x; }); },
    revokePartnerInvite: call("revokePartnerInvite"),
    partnerDashboard: function (o) { return call("partnerDashboard")(o).then(function (x) { if (x.ok) x.people.forEach(function (p) { p.link = partnerLink(p.code); }); return x; }); },
    logPartnerExport: call("logPartnerExport"), partnerActivity: call("partnerActivity"),
    partnerInviteInfo: call("partnerInviteInfo"), joinPartnerCohort: call("joinPartnerCohort"), setPartnerSharing: call("setPartnerSharing"),
    sharePartnerProgress: call("sharePartnerProgress"), myPartnerCohorts: call("myPartnerCohorts"), leavePartnerCohort: call("leavePartnerCohort"),
    partnerLink: partnerLink, colleagueLink: function (c) { return appFolder + "partners/#join=" + c; },
    contrastWithWhite: contrast, partnerColourOk: function (c) { return contrast(c) >= 4.5; }, PARTNER_SHARE_VERSION: "2026-12"
  };
})();`;

/* Someone who has just arrived (first run not done). */
const NEW = { v: 1, ver: 2, view: 'intro', onboard: { done: false, step: 'name' } };
/* A person who has done the first run and passed the test; another who has just arrived. */
const DONE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true },
  test: { mc: { status: 'done', passed: true, score: 12 }, hz: { status: 'done', passed: true, score: 30 }, rd: { status: 'done', passed: true, score: 9 } }, certOnline: { code: CERT, link: 'x' } };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const outside = [];   // requests to anywhere but this test server
  const mk = async ({ uid = 'nobody', flagOn = true, save = null, width = 1280, height = 900, stub = true } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true });
    await ctx.addInitScript((id) => { window.__uid = id; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    await ctx.exposeFunction('__backend', (id, m, args) => { DB.calls.push(m); if (!API[m]) return bad('unknown'); return JSON.parse(JSON.stringify(API[m](id, ...args))); });
    if (flagOn) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG_ON }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(SUPA + '/storage/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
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

  /* ---------- 1. Flag off: nothing changes ---------- */
  let p = await mk({ flagOn: false, uid: 'person1', save: DONE, width: 390, height: 844 });
  DB.calls.length = 0;
  await p.goto(URL + '#partner=ABCDEFGHJK');
  check(await p.evaluate(() => S.view) === 'road', 'flag off: a #partner= link is ignored (the app opens on the Road)');
  check(await p.locator('.pband').count() === 0, 'flag off: no "Invited by" band');
  await p.evaluate(() => go('me'));
  check(await p.locator('#me-partners').count() === 0, 'flag off: no Organisations card in Me');
  check(!DB.calls.some((c) => /Partner|partner/.test(c)), 'flag off: the app makes no partner calls', DB.calls);
  check(await p.evaluate(() => !document.querySelector('link[href="css/partners.css"]') || getComputedStyle(document.querySelector('#view')).display !== 'none'), 'flag off: the app still renders');
  await p.goto(PORTAL);
  await p.waitForSelector('#main h2');
  check(/not open yet/i.test(await text(p, '#main')), 'flag off: the portal says it is not open', await text(p, '#main'));
  check(await p.locator('form').count() === 0, 'flag off: the portal has no sign-in form');
  await p.context().close();

  /* ---------- 2. Sign in and create an organisation ---------- */
  p = await mk({ uid: 'staff1' });
  await p.goto(PORTAL);
  await p.waitForSelector('#p-email');
  check(/Partner portal/.test(await p.title()), 'portal: page title from the wording file', await p.title());
  await p.fill('#p-email', 'jo@happypaws.example');
  await p.click('form[data-form="signin"] button[type="submit"]');
  await p.waitForSelector('#p-code');
  await p.fill('#p-code', '000000');
  await p.click('form[data-form="signin"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/code/i.test(await text(p, '#pmsg')), 'portal: a wrong code says so');
  await p.fill('#p-code', '123456');
  await p.click('form[data-form="signin"] button[type="submit"]');
  await p.waitForSelector('form[data-form="create"]');
  check(true, 'portal: signing in with the emailed code leads to "Set up your organisation"');
  await p.fill('#c-name', 'Happy Paws Rescue');
  await p.selectOption('#c-type', 'rescue');
  await p.fill('#c-area', 'Bristol');
  await p.fill('#c-web', 'https://happypaws.example');
  await p.fill('#c-reg', '1234567');
  await p.fill('#c-you', 'Jo');
  await p.click('form[data-form="create"] button[type="submit"]');
  await p.waitForSelector('#pending');
  const org = DB.orgs[0];
  check(org && org.name === 'Happy Paws Rescue' && org.type === 'rescue' && org.reg_number === '1234567' && org.verification === 'pending', 'portal: the organisation is created as pending', org);
  check(/checking your organisation/i.test(await text(p, '#pending')), 'portal: a banner shows while Pawprentice checks the organisation');
  check(await p.locator('.phead h1').innerText() === 'Happy Paws Rescue', 'portal: the organisation name heads the page');
  await shot(p, 'pending.png');

  /* ---------- 3. Branding: the contrast limit and the preview ---------- */
  await p.click('[data-tab="org"]');
  await p.waitForSelector('#o-colour');
  await p.fill('#o-colour', '#FFD34D');
  check(/too light/i.test(await text(p, '#contrast')), 'branding: a light colour is flagged as too light for white text', await text(p, '#contrast'));
  await p.click('form[data-form="brand"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/too light/i.test(await text(p, '#pmsg')), 'branding: saving a light colour is refused');
  await p.fill('#o-colour', '#7A1B4B');
  check(/Readable/.test(await text(p, '#contrast')), 'branding: a dark colour shows its contrast as readable', await text(p, '#contrast'));
  await p.fill('#o-logo', 'https://happypaws.example/logo.png');
  await p.fill('#o-welcome', 'We are so glad you are thinking about a puppy. This short course helps.');
  check(/glad you are thinking/.test(await text(p, '#pprev')), 'branding: the preview updates as you type');
  await p.click('form[data-form="brand"] button[type="submit"]');
  await p.waitForSelector('#pmsg.ok');
  check(org.colour === '#7A1B4B' && /glad/.test(org.welcome) && org.logo_url === 'https://happypaws.example/logo.png', 'branding: colour, logo and welcome are saved', org);
  check(await p.locator('#pprev .pband').evaluate((e) => getComputedStyle(e).getPropertyValue('--pc').trim()) === '#7A1B4B', 'branding: the preview band uses the colour');

  /* ---------- 4. Invites: link and QR by default, email only with consent ---------- */
  await p.click('[data-tab="invite"]');
  await p.waitForSelector('#i-ref');
  check(await p.locator('input[name="i-mode"][value="link"]').isChecked(), 'invite: the link / QR option is the default');
  check(await p.locator('#i-email-box').isHidden(), 'invite: no email box unless chosen');
  await p.fill('#i-ref', 'Sam');
  await p.click('form[data-form="invite"] button[type="submit"]');
  await p.waitForSelector('#link-out');
  const link = await p.inputValue('#link-out');
  const sam = DB.invites[0];
  check(link === URL + '#partner=' + sam.code, 'invite: the link opens the app with #partner=CODE', link);
  check(sam.email === null, 'invite: a link invite stores no email', sam);
  check(await p.locator('.pqr svg').count() === 1, 'invite: a QR code is shown');
  check(/once we have checked/i.test(await text(p, '#plink')), 'invite: while pending, it says the link opens once checked');
  await shot(p, 'invite.png');
  await p.click('[data-act="newinvite"]');
  await p.fill('#i-ref', 'Alex');
  await p.check('input[name="i-mode"][value="email"]');
  await p.fill('#i-email', 'alex@example.com');
  await p.click('form[data-form="invite"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/agreed/i.test(await text(p, '#pmsg')) && DB.invites.length === 1, 'invite: an email without the consent box is refused');
  await p.check('#i-consent');
  await p.click('form[data-form="invite"] button[type="submit"]');
  await p.waitForSelector('#link-out');
  check(DB.invites[1] && DB.invites[1].email === 'alex@example.com', 'invite: with consent, the email is kept with the invite');
  /* A faulty row (progress without sharing), to prove the dashboard and CSV never use it. */
  DB.invites.push({ code: 'LEAKY12345', org: org.id, reference: 'Leaky row', email: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString(), revoked: false, accepted_by: 'ghost', leak: true });
  DB.cohorts.push({ org: org.id, user: 'ghost', code: 'LEAKY12345', sharing: false });

  /* ---------- 5. The person opens the link while the organisation is pending ---------- */
  let q = await mk({ uid: 'person1', save: NEW, width: 390, height: 844 });
  await q.goto(URL + '#partner=' + sam.code);
  await until(q, () => /checked/.test(document.querySelector('#view').innerText));
  check(/still being checked/i.test(await text(q, '#view .alert')), 'person: a pending organisation\'s link explains it does not open yet');
  check(await q.locator('#view .pband').count() === 0, 'person: no branding from an unchecked organisation');

  /* ---------- 6. Pawprentice verifies the organisation (admin, in the Supabase dashboard) ---------- */
  adminSetVerification(org.id, 'verified');
  await p.reload();
  await p.waitForSelector('.phead h1');
  check(await p.locator('#pending').count() === 0, 'portal: the pending banner goes once verified');

  /* ---------- 7. The person accepts, with the partner's branding ---------- */
  DB.sessions.person1 = { id: 'person1', email: 'sam@example.com' };   // signed in on this phone already
  outside.length = 0;
  await q.goto('about:blank');
  await q.goto(URL + '#partner=' + sam.code);
  await q.waitForSelector('#view .pband');
  check((await text(q, '#view .pband')).replace(/\s+/g, ' ').includes('Invited by Happy Paws Rescue'), 'person: "Invited by Happy Paws Rescue" on the welcome screen');
  check(await q.locator('#view .pband').evaluate((e) => getComputedStyle(e).backgroundColor) === 'rgb(122, 27, 75)', 'person: the band uses the partner\'s colour');
  check(/glad you are thinking/.test(await text(q, '#view .pmsg')), 'person: the partner\'s welcome message is shown');
  check(await q.locator('#view .pband img').count() === 0 && await q.locator('#view .pband .pinit').innerText() === 'HP', 'person: a logo on the partner\'s own site is not loaded (initials instead)');
  check(!outside.some((u) => /happypaws/.test(u)), 'person: nothing is requested from the partner\'s website', outside);
  check(/cannot see anything about you unless you choose/.test(await text(q, '#view')), 'person: the welcome says nothing is shared unless they choose');
  await shot(q, 'welcome.png');
  await q.click('[data-act="pstart"]');
  await q.waitForSelector('#pshare-what');
  const accepted = DB.invites[0].accepted_by === 'person1' && DB.cohorts.some((c) => c.user === 'person1' && !c.sharing);
  check(accepted, 'person: Start joins the partner\'s group with sharing off');
  const share = await text(q, '#pshare-what');
  check(['road stops', 'parts of the test', 'certificate code', 'answers', 'diary', 'household', 'where you live'].every((w) => share.includes(w)), 'person: the sharing screen says exactly what is and is not shared', share);
  await shot(q, 'share.png');
  await q.click('[data-act="pnotnow"]');
  await until(q, () => S.view === 'intro');
  check((await text(q, '#view .intro-wrap .pband')).includes('Happy Paws Rescue'), 'person: the first run shows who invited them');
  check(DB.consents.length === 0, 'person: "Not now" records no consent and shares nothing');

  /* ---------- 8. Dashboard before sharing: no individual progress ---------- */
  await p.click('[data-tab="people"]');
  await p.waitForSelector('#people');
  const row = (ref) => p.locator('#people tr', { hasText: ref }).first();
  check((await row('Sam').innerText()).includes('Invited') && (await row('Sam').innerText()).includes('Progress not shared'), 'dashboard: before sharing, Sam is just "Invited"');
  const leaky = await row('Leaky row').innerText();
  check(!/7 of 10|LEAKED|Theory/.test(leaky) && leaky.includes('Invited'), 'dashboard: progress is never shown for someone not sharing, even if sent', leaky);
  check(await p.locator('#n-invites').innerText() === '3', 'dashboard: invites counted');
  check(/fewer than 5/.test(await p.locator('#n-starts').innerText()), 'dashboard: a small number of starts is shown as "fewer than 5"');
  check(await p.locator('[data-act="csv"]').isDisabled(), 'dashboard: CSV is off while nobody shares');

  /* ---------- 9. The person shares; the dashboard shows exactly the shared fields ---------- */
  await q.close();
  q = await mk({ uid: 'person1', save: Object.assign({}, DONE, { partner: { code: sam.code, joined: true, asked: true, started: true, org_id: org.id, org: { name: 'Happy Paws Rescue', type: 'rescue', colour: '#7A1B4B' } } }), width: 390, height: 844 });
  await q.goto(URL + '#me');
  await ME.openMeFor(q, '#me-partners'); await q.waitForSelector('#me-partners [data-act="pchoose"]');
  check(/Not sharing/.test(await text(q, '#me-partners')), 'person: Me lists the group as not sharing');
  await q.click('#me-partners [data-act="pchoose"]');
  await q.click('[data-act="pshare"]');
  await until(q, () => S.view === 'road');
  const consent = DB.consents[DB.consents.length - 1];
  check(consent && consent.granted === true && consent.wording.includes('They will never see:') && consent.wording.includes('your diary or notes') && consent.wording.includes('Happy Paws Rescue'), 'person: the exact wording they saw is recorded with the consent', consent);
  await p.waitForTimeout(400);
  await until(q, () => true);
  const summary = await q.evaluate(() => TR.partnerSummary());
  await new Promise((r) => setTimeout(r, 300));
  const sent = (DB.shared || [])[DB.shared.length - 1];
  check(sent && JSON.stringify(Object.keys(sent).sort()) === '["certificate_code","stops_done","test_parts"]', 'person: only stops, test parts and the certificate code are sent', sent);
  check(sent && sent.certificate_code === CERT && sent.test_parts.join() === 'theory,hazards,reading' && sent.stops_done === summary.stops_done, 'person: what is sent matches their progress', { sent, summary });
  await p.click('[data-tab="people"]');
  await p.waitForSelector('#people');
  const samRow = await row('Sam').innerText();
  check(samRow.includes('Certificate issued') && samRow.includes(CERT) && samRow.includes('Theory'), 'dashboard: with sharing on, Sam\'s status, test parts and certificate show', samRow);
  check(/Sam/.test(await text(p, '#people')) && await p.locator('[data-act="csv"]').isEnabled(), 'dashboard: CSV is available once someone shares');
  await p.selectOption('#f-status', 'shared');
  check(await p.locator('#people tr[data-code]').count() === 1, 'dashboard: the "sharing with you" filter shows only Sam');
  await p.selectOption('#f-status', 'all');
  await p.fill('#f-q', 'ale');
  check(await p.locator('#people tr[data-code]').count() === 1 && (await text(p, '#people')).includes('Alex'), 'dashboard: search filters by reference');
  await p.fill('#f-q', '');
  await shot(p, 'dashboard.png');

  /* ---------- 10. CSV: only people sharing, only shared fields ---------- */
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="csv"]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '');
  const lines = csv.trim().split(/\r\n/);
  check(lines[0] === '"reference","sharing_since","stops_done","test_parts_passed","certificate_code","progress_updated"', 'csv: the columns are the consented fields only', lines[0]);
  check(lines.length === 2 && lines[1].startsWith('"Sam"') && lines[1].includes(CERT), 'csv: one row, for the person sharing', lines);
  check(!/alex@example\.com|Alex|Leaky|LEAKED|ghost/.test(csv), 'csv: no email, no one who is not sharing', csv);
  check(/^happy-paws-rescue-shared-progress-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), 'csv: a clear file name', dl.suggestedFilename());
  await until(p, () => true);
  check(DB.audit.some((a) => a.action === 'csv_exported'), 'csv: the download is recorded in the audit log');

  /* ---------- 11. Certificate check (verify_certificate) ---------- */
  await row('Sam').locator('[data-act="checkcert"]').click();
  await p.waitForSelector('#check-out');
  check(/is a real certificate/.test(await text(p, '#check-out')), 'certificate: checking Sam\'s code from the dashboard says it is real');
  await p.click('[data-tab="check"]');
  await p.fill('#k-code', 'NOTAREALCODE');
  await p.click('form[data-form="check"] button[type="submit"]');
  await p.waitForSelector('#check-out');
  check(/not a valid certificate/.test(await text(p, '#check-out')), 'certificate: a wrong code is reported as not valid');
  await p.fill('#k-code', CERT.toLowerCase());
  await p.click('form[data-form="check"] button[type="submit"]');
  await until(p, () => /real certificate/.test(document.querySelector('#check-out').innerText));
  check(true, 'certificate: codes are checked whatever their case');

  /* ---------- 12. Stopping sharing removes progress from the dashboard ---------- */
  await q.evaluate(() => go('me'));
  await ME.openMeFor(q, '#me-partners'); await q.waitForSelector('#me-partners [data-act="punshare"]');
  check(/Sharing since/.test(await text(q, '#me-partners')), 'person: Me says since when they have shared');
  await q.click('#me-partners [data-act="punshare"]');
  await q.waitForSelector('#me-partners [data-act="pchoose"]');
  check(DB.consents[DB.consents.length - 1].granted === false && /stopped sharing/.test(DB.consents[DB.consents.length - 1].wording), 'person: stopping is recorded with its wording');
  await p.click('[data-tab="people"]');
  await p.waitForSelector('#people');
  const after = await row('Sam').innerText();
  check(after.includes('Invited') && !after.includes(CERT) && !after.includes('Theory'), 'dashboard: after stopping, Sam\'s progress is gone', after);
  check(await p.locator('[data-act="csv"]').isDisabled(), 'dashboard: CSV is off again');

  /* ---------- 13. Cancel a link ---------- */
  await row('Alex').locator('[data-act="revoke"]').click();
  await until(p, () => /Cancelled/.test(document.querySelector('#people').innerText));
  check(DB.invites[1].revoked, 'invite: a link can be cancelled');

  /* ---------- 14. Colleagues ---------- */
  await p.click('[data-tab="org"]');
  await p.waitForSelector('#colleagues');
  await p.click('[data-act="staffinvite"]');
  await p.waitForSelector('#staff-link');
  const staffLink = await p.inputValue('#staff-link');
  check(staffLink.startsWith(PORTAL + '#join='), 'colleagues: an owner makes a colleague link to the portal', staffLink);
  const c2 = await mk({ uid: 'staff2' });
  await c2.goto(staffLink);
  await c2.waitForSelector('#p-email');
  check(/join your colleague/i.test(await text(c2, '#main')), 'colleagues: the link asks the colleague to sign in to join');
  await c2.fill('#p-email', 'alex@happypaws.example');
  await c2.click('form[data-form="signin"] button[type="submit"]');
  await c2.fill('#p-code', '123456');
  await c2.click('form[data-form="signin"] button[type="submit"]');
  await c2.waitForSelector('.phead h1');
  check(member('staff2', org.id) && member('staff2', org.id).role === 'staff', 'colleagues: the colleague joins as staff');
  await c2.click('[data-tab="org"]');
  await c2.waitForSelector('#o-name');
  check(await c2.locator('#o-name').isDisabled() && await c2.locator('[data-act="staffinvite"]').count() === 0, 'colleagues: staff cannot change details or invite colleagues');
  await c2.close();

  /* ---------- 15. Plans ---------- */
  await p.click('[data-tab="plan"]');
  await p.waitForSelector('#plan-name');
  check(await p.locator('#plan-name').innerText() === 'Pilot', 'plan: a new organisation is on the pilot plan');
  check(await p.locator('.plans tbody tr').count() === PLANS.plans.length, 'plan: every plan in data/partner-plans.json is listed');
  check(/£480/.test(await text(p, '.plans')) && /£2,500/.test(await text(p, '.plans')), 'plan: prices come from the data file');
  await p.click('[data-act="invoice"]');
  await p.waitForSelector('#pmsg:not([hidden])');
  check(/not set up yet/.test(await text(p, '#pmsg')), 'plan: billing is a stub until the payments branch fills it in');
  const seed = [...MIGRATION.slice(MIGRATION.indexOf('insert into public.partner_plans')).split(';')[0].matchAll(/\('(\w+)',\s*(\d+),\s*(\d+),\s*(\d+)\)/g)].map((m) => ({ id: m[1], price: +m[2], seats: +m[3], invites: +m[4] }));
  const same = seed.length === PLANS.plans.length && PLANS.plans.every((pl) => seed.some((s) => s.id === pl.id && s.price === pl.price_per_year && s.seats === pl.seats && s.invites === pl.invites_per_year));
  check(same, 'plan: data/partner-plans.json matches the plans seeded in 0004_partners.sql', { seed, plans: PLANS.plans });
  await p.click('[data-tab="org"]');
  await p.waitForSelector('#colleagues');
  check(/CSV downloaded/.test(await text(p, '#main')), 'audit: owners see recent activity');

  /* ---------- 16. Narrow screens ---------- */
  await p.setViewportSize({ width: 390, height: 844 });
  for (const tab of ['people', 'invite', 'check', 'org', 'plan']) {
    await p.click(`[data-tab="${tab}"]`);
    await p.waitForTimeout(150);
    check(!(await overflow(p)), `narrow screen: nothing sticks out on ${tab}`);
  }
  await p.click('[data-tab="people"]');
  await p.waitForSelector('#people');
  await shot(p, 'phone-people.png');

  /* ---------- 17. A trusted logo (hosted by Pawprentice) is shown ---------- */
  org.logo_url = SUPA + '/storage/v1/object/public/partner-logos/happy-paws.svg';
  const i3 = API.createPartnerInvite('staff1', org.id, { reference: 'Kim' });
  const r = await mk({ uid: 'person3', save: NEW, width: 390, height: 844 });
  await r.goto(URL + '#partner=' + i3.code);
  await r.waitForSelector('#view .pband');
  check(await r.locator('#view .pband img.plogo').count() === 1, 'person: a logo hosted by Pawprentice is shown');
  check(!(await overflow(r)), 'person: the welcome screen fits a phone');
  await r.close();

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('errors []');
})().catch((e) => { console.error(e); process.exit(1); });
