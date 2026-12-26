/* Kickstarter operations (the backers flag): the admin console's Campaign tab (js/admin/kickops.js and kickops-lib.js),
   the import-only backer import in the Backers tab (js/admin/backers.js), redeeming an emailed or mail-merged code in
   the app, and the campaign updates on back.html and supporters.html, with a stand-in database and a stand-in email
   Worker /health. The stand-in answers the 0028_kickops.sql functions in small; the real rules (hashing, single use,
   the typed confirmation, rate limits, consent at send time) are tested in supabase/tests/kickops_check.sql and the
   emails themselves in worker/email/test/kickops.test.ts.
   Covers: the flag off (no Campaign tab, no updates on the pages, no calls), the pure helpers, a messy backer report
   (semicolons, decimal commas, a byte order mark, blank lines, quoted cells, a bad email, a dropped pledge, the same
   backer twice, another currency, no email), only mapped columns reaching the database, re-importing (idempotent;
   updated pledges; a different tier reported, not applied), the dashboard numbers against the goal, the funded total
   typed in or taken from the import, the checklist, codes for a mail-merge (CSV, single use), the status CSV (no codes),
   emailing codes (only with emailUrl, the emails flag and a sending Worker; typed "SEND n"), the Worker's delivery
   (stand-in), resend replacing the code, bounce flags, a late pledge added by hand, the launch list (only confirmed,
   not unsubscribed; CSV formula-safe) and the launch email, the updates editor and its file shown on the pages, 320 px.
   All people and amounts are made up (example.test addresses).
   Run with: NODE_PATH=$(npm root -g) node tests/kickops.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'kickops');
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
const SUPA = 'https://proj.supabase.co', MAIL = 'https://mail.example.test';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const accounts = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const flagOn = (c) => c.replace('backers: false', 'backers: true');
const CONFIG_OFF = accounts(CONFIG);
const CONFIG_ON = flagOn(accounts(CONFIG));
const CONFIG_MAIL = CONFIG_ON.replace('emailUrl: ""', `emailUrl: "${MAIL}"`).replace(/(\n\s*)emails: false/, '$1emails: true');
const TIERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backers.json'), 'utf8')).items;
const PASS = { 'early-learner': 'learner', learner: 'learner', 'early-household': 'household', household: 'household', 'founding-household': 'household' };
const FOUNDING = ['founding-household', 'founding-licence', 'sponsor-rescue'];
const GROUP = { 'thank-you': 'thanks', 'founding-household': 'founding', 'founding-licence': 'founding', 'sponsor-rescue': 'sponsor' };

/* ---------- The stand-in database (0019 + 0028 in small) ---------- */
const DB = { users: { 'u-admin': { role: 'admin' }, 'u-ann': {}, 'u-bob': {} }, backers: [], sends: [], suppressed: new Set(), entitlements: [], audit: [], calls: [], imports: [],
  campaign: { funded_gbp: null, funded_backers: null, funded_source: null, funded_at: null, checklist: {} },
  waitlist: [
    { id: 'w1', email: 'launch1@example.test', first_name: 'Ann', created_at: '2027-05-01T10:00:00Z', confirmed_at: '2027-05-01T10:05:00Z', marketing_consent: true },
    { id: 'w2', email: 'launch2@example.test', first_name: 'Bo', created_at: '2027-05-02T10:00:00Z', confirmed_at: null, marketing_consent: false },
    { id: 'w3', email: 'launch3@example.test', first_name: 'Cy', created_at: '2027-05-03T10:00:00Z', confirmed_at: '2027-05-03T10:05:00Z', marketing_consent: false, unsubscribed: true },
    { id: 'w4', email: 'launch4@example.test', first_name: '=1+1', created_at: '2027-05-04T10:00:00Z', confirmed_at: '2027-05-04T10:05:00Z', marketing_consent: false }],
  launchQueued: {} };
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
const byRef = (ref) => DB.backers.find((b) => b.ref === ref);
const pending = (b) => DB.sends.some((s) => s.backer === b.id && s.status === 'pending');
const stage = (b) => (b.revoked_at ? 'revoked' : b.redeemed_at ? 'redeemed' : pending(b) ? 'queued' : b.emailed_at ? 'emailed' : b.code ? 'issued' : 'imported');
const suppressed = (b) => !!b.email && DB.suppressed.has(b.email);
const rowJson = (b) => ({ id: b.id, tier: b.tier, pass: PASS[b.tier] || null, founding: FOUNDING.includes(b.tier), group: GROUP[b.tier] || null, takes_rescue: b.tier === 'sponsor-rescue',
  credit_name: null, credit_status: 'none', rescue_name: null, redeemed_at: b.redeemed_at, org: null });
const mine = (uid) => DB.backers.filter((b) => b.redeemed_by === uid && !b.revoked_at);
const setCode = (b) => { b.code = newCode(); b.emailed_at = null; return b.code; };   /* the trigger: a new code clears emailed_at */
const launchPeople = () => DB.waitlist.map((w) => {
  const why = !w.confirmed_at ? 'not_confirmed' : DB.suppressed.has(w.email) ? 'suppressed' : w.unsubscribed ? 'unsubscribed' : null;
  return { email: w.email, first_name: w.first_name, created_at: w.created_at, confirmed_at: w.confirmed_at, marketing_consent: w.marketing_consent, eligible: !why, why_not: why, queued: DB.launchQueued[w.email] || null };
});
const RPC = {
  my_admin_role: (uid) => ((DB.users[uid] || {}).role || null),
  admin_dashboard: (uid) => { admin(uid); return {}; },
  backer_status: (uid) => ({ founding: mine(uid).some((b) => FOUNDING.includes(b.tier)), backers: mine(uid).map(rowJson) }),
  backer_redeem: (uid, a) => {
    const b = DB.backers.find((x) => x.code && norm(x.code) === norm(a.p_code) && !x.revoked_at);
    if (!b) return { ok: false, error: 'code_invalid' };
    if (b.redeemed_by) return b.redeemed_by === uid ? { ok: true, already: true, backer: rowJson(b) } : { ok: false, error: 'code_used' };
    if (PASS[b.tier]) DB.entitlements.push({ user: uid, pass: PASS[b.tier], source: 'backer' });
    Object.assign(b, { redeemed_by: uid, redeemed_at: new Date().toISOString() });
    return { ok: true, backer: rowJson(b) };
  },
  admin_backers: (uid) => { admin(uid); return { tiers: TIERS.map((t) => ({ tier: t.id, pledge_gbp: t.price, backers: 0, redeemed: 0 })), backers: [] }; },
  admin_backer_credits: (uid) => { admin(uid); return []; },
  admin_backer_polls: (uid) => { admin(uid); return { voters: 0, polls: [] }; },
  admin_kickops_import: (uid, a) => {
    admin(uid, a.p_reason); DB.imports.push(a.p_rows);
    const out = { created: [], updated: [], unchanged: [], conflicts: [], invalid: [] };
    a.p_rows.forEach((r, i) => {
      const t = tierOf(r.tier), em = r.email ? String(r.email).trim().toLowerCase() : null;
      if (!r.ref || !t) return out.invalid.push({ row: i + 1, ref: r.ref, problem: r.ref ? 'no_tier' : 'no_backer_number' });
      if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return out.invalid.push({ row: i + 1, ref: r.ref, problem: 'bad_email' });
      if (r.pledge != null && !/^\d{1,6}(\.\d{1,2})?$/.test(String(r.pledge))) return out.invalid.push({ row: i + 1, ref: r.ref, problem: 'bad_pledge' });
      const pl = r.pledge == null ? null : Number(r.pledge), cur = r.currency || null, src = r.source || 'import';
      const b = byRef(r.ref);
      if (b) {
        if (b.tier !== t.id) return out.conflicts.push({ ref: r.ref, problem: 'tier_differs', tier: b.tier, new_tier: t.id });
        const fields = [];
        if (pl != null && b.pledge !== pl) fields.push('pledge');
        if (cur && b.currency !== cur) fields.push('currency');
        if (em && b.email !== em && !b.redeemed_at && !b.revoked_at) fields.push('email');
        if (!fields.length) return out.unchanged.push(r.ref);
        if (fields.includes('pledge')) b.pledge = pl;
        if (fields.includes('currency')) b.currency = cur;
        if (fields.includes('email')) Object.assign(b, { email: em, emailed_at: null, flag: null });
        return out.updated.push({ ref: r.ref, fields });
      }
      const nb = { id: nid('b'), batch: a.p_batch, ref: r.ref, tier: t.id, email: em, code: a.p_codes ? newCode() : null, pledge: pl, currency: cur, source: src,
        emailed_at: null, flag: null, redeemed_by: null, redeemed_at: null, revoked_at: null };
      DB.backers.push(nb);
      out.created.push(Object.assign({ id: nb.id, ref: nb.ref, tier: nb.tier }, em ? { email: em } : {}, nb.code ? { code: nb.code } : {}));
    });
    log(uid, 'kickops_imported', { created: out.created.length, codes: !!a.p_codes });
    return Object.assign(out, { skipped: out.unchanged });
  },
  admin_kickops_backers: (uid, a) => {
    admin(uid); const q = String(a.p_search || '').trim().toLowerCase(), st = a.p_stage || 'all';
    return DB.backers.filter((b) => (st === 'all' || stage(b) === st || (st === 'flagged' && (b.flag || suppressed(b))))
      && (!q || b.ref.toLowerCase() === q || (b.email || '') === q || b.ref.toLowerCase().includes(q)))
      .sort((x, y) => (x.ref < y.ref ? -1 : 1))
      .map((b) => ({ id: b.id, ref: b.ref, tier: b.tier, email: b.email, batch: b.batch, source: b.source, pledge: b.pledge, currency: b.currency, stage: stage(b),
        code_hint: b.code ? norm(b.code).slice(-4) : null, emailed_at: b.emailed_at, redeemed_at: b.redeemed_at, revoked_at: b.revoked_at, flag: b.flag, suppressed: suppressed(b),
        sends: DB.sends.filter((s) => s.backer === b.id).length }));
  },
  admin_kickops_issue: (uid, a) => {
    admin(uid, a.p_reason);
    const out = DB.backers.filter((b) => a.p_backers.includes(b.id) && !b.redeemed_at && !b.revoked_at).sort((x, y) => (x.ref < y.ref ? -1 : 1))
      .map((b) => ({ id: b.id, ref: b.ref, tier: b.tier, email: b.email, code: setCode(b) }));
    log(uid, 'kickops_codes_issued', { codes: out.length }); return out;
  },
  admin_kickops_email_codes: (uid, a) => {
    admin(uid, a.p_reason);
    if (!Array.isArray(a.p_backers) || a.p_backers.length < 1 || a.p_backers.length > 500 || !['en', 'de', 'cy'].includes(a.p_locale)) raise('invalid_input');
    if (a.p_confirm !== 'SEND ' + a.p_backers.length) raise('confirm_required');
    if (DB.sends.filter((s) => s.kind === 'backer_code').length + a.p_backers.length > 2000) raise('rate_limited');
    let queued = 0; const skipped = [];
    DB.backers.filter((b) => a.p_backers.includes(b.id)).forEach((b) => {
      const why = b.revoked_at ? 'revoked' : b.redeemed_at ? 'redeemed' : !b.email ? 'no_email' : suppressed(b) ? 'suppressed' : pending(b) ? 'already_queued' : null;
      if (why) return skipped.push({ ref: b.ref, why });
      const code = setCode(b); b.flag = null;
      DB.sends.push({ id: nid('s'), kind: 'backer_code', backer: b.id, ref: code, to: b.email, locale: a.p_locale, status: 'pending' }); queued++;
    });
    log(uid, 'kickops_codes_emailed', { queued, locale: a.p_locale }); return { queued, skipped };
  },
  admin_kickops_flag: (uid, a) => { admin(uid, a.p_reason); const b = DB.backers.find((x) => x.id === a.p_backer); if (!b) raise('not_found'); b.flag = a.p_flag || null; log(uid, 'kickops_flag', { flag: b.flag }); return null; },
  admin_kickops_dashboard: (uid) => {
    admin(uid); const live = DB.backers.filter((b) => !b.revoked_at), cnt = (f) => DB.backers.filter(f).length;
    return {
      campaign: Object.assign({}, DB.campaign),
      imported: { backers: live.length, pledged_gbp: live.filter((b) => (b.currency || 'GBP') === 'GBP').reduce((s, b) => s + (b.pledge || 0), 0),
        other_currency: live.filter((b) => b.currency && b.currency !== 'GBP').length, no_pledge: live.filter((b) => b.pledge == null).length, late: live.filter((b) => b.source !== 'import').length },
      tiers: TIERS.map((t) => Object.assign({ tier: t.id, pledge_gbp: t.price, backers: cnt((b) => b.tier === t.id && !b.revoked_at) },
        Object.fromEntries(['imported', 'issued', 'queued', 'emailed', 'redeemed', 'revoked'].map((s) => [s, cnt((b) => b.tier === t.id && stage(b) === s)])))),
      flags: { bounced: cnt((b) => b.flag === 'bounced'), failed: cnt((b) => b.flag === 'failed'), suppressed: cnt((b) => !b.redeemed_at && suppressed(b)) },
      outstanding: { no_code: cnt((b) => stage(b) === 'imported'), not_emailed: cnt((b) => stage(b) === 'issued'), queued: cnt((b) => stage(b) === 'queued'),
        no_email: cnt((b) => ['imported', 'issued'].includes(stage(b)) && !b.email), credits_pending: 0, licences_to_give: cnt((b) => b.tier === 'sponsor-rescue'), emails_held: cnt((b) => !!b.email) },
      sends: {},
      launch: (() => { const l = launchPeople(); return { people: l.length, confirmed: l.filter((x) => x.confirmed_at).length, eligible: l.filter((x) => x.eligible && !x.queued).length, queued: l.filter((x) => x.queued === 'pending').length, sent: l.filter((x) => x.queued === 'sent').length }; })()
    };
  },
  admin_kickops_set_funded: (uid, a) => {
    admin(uid, a.p_reason); if (!(a.p_gbp >= 0) || !['manual', 'import'].includes(a.p_source)) raise('invalid_input');
    Object.assign(DB.campaign, { funded_gbp: Math.round(a.p_gbp * 100) / 100, funded_backers: a.p_backers, funded_source: a.p_source, funded_at: new Date().toISOString() });
    log(uid, 'kickops_funded_set', { gbp: a.p_gbp, source: a.p_source }); return null;
  },
  admin_kickops_checklist: (uid, a) => {
    admin(uid, a.p_reason); if (!/^[a-z0-9-]{2,40}$/.test(a.p_item)) raise('invalid_input');
    if (a.p_done) DB.campaign.checklist[a.p_item] = { by: 'admin@example.test', at: new Date().toISOString() }; else delete DB.campaign.checklist[a.p_item];
    log(uid, 'kickops_checklist', { item: a.p_item, done: a.p_done }); return DB.campaign.checklist;
  },
  admin_kickops_launch_list: (uid) => { admin(uid); log(uid, 'kickops_launch_list_viewed'); return launchPeople(); },
  admin_kickops_launch_email: (uid, a) => {
    admin(uid, a.p_reason);
    if (!/^https:\/\/[^\s"<>]{4,}$/.test(a.p_url || '') || a.p_url.length > 300 || !['en', 'de', 'cy'].includes(a.p_locale)) raise('invalid_input');
    const go = launchPeople().filter((x) => x.eligible && !x.queued);
    if (!go.length) raise('nothing_to_send');
    if (a.p_confirm !== 'SEND ' + go.length) raise('confirm_required');
    go.forEach((x) => { DB.launchQueued[x.email] = 'pending'; DB.sends.push({ id: nid('s'), kind: 'campaign_live', to: x.email, url: a.p_url, locale: a.p_locale, status: 'pending' }); });
    log(uid, 'kickops_launch_email', { queued: go.length }); return { queued: go.length };
  },
  admin_kickops_exported: (uid, a) => { admin(uid, a.p_reason); if (!['backer_codes_csv', 'fulfilment_csv', 'launch_list_csv'].includes(a.p_kind)) raise('invalid_input'); log(uid, 'export_' + a.p_kind, { rows: a.p_rows }); return null; }
};
/* The email Worker's cron, in small: sends what is due, the code only if it is still the backer's live code, then wipes it. */
function deliver() {
  const out = [];
  for (const s of DB.sends.filter((x) => x.status === 'pending')) {
    if (s.kind === 'backer_code') {
      const b = DB.backers.find((x) => x.id === s.backer);
      if (b.code && norm(b.code) === norm(s.ref) && !b.redeemed_at && !b.revoked_at) { out.push({ to: s.to, code: s.ref, locale: s.locale }); s.status = 'sent'; b.emailed_at = new Date().toISOString(); }
      else s.status = 'skipped';
      s.ref = 'handled';
    } else { out.push({ to: s.to, url: s.url, locale: s.locale }); s.status = 'sent'; DB.launchQueued[s.to] = 'sent'; }
  }
  return out;
}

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

/* The messy backer report: semicolons (a spreadsheet set to another country), decimal commas, a byte order mark, a
   blank line, quoted cells with the separator inside, an address in capitals with spaces, a bad email, a dropped
   pledge, the same backer twice, a pledge in euros and a backer with no email. Column names are the ones we expect
   from Kickstarter's export, not a promise of them. */
const q = (c) => (/[";\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c);
const csv = (rows) => '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n') + '\r\n';
const HEAD = ['Backer Number', 'Backer UID', 'Backer Name', 'Email', 'Shipping Country', 'Reward Title', 'Pledge Amount', 'Pledge Currency', 'Pledged Status', 'Notes'];
const REPORT = csv([HEAD,
  ['1', 'k-1001', 'Backer One', ' BACKER1@Example.Test ', 'GB', 'Learner pass', '15,00', 'GBP', 'collected', 'free text; please keep private'],
  ['2', 'k-1002', 'Backer Two', 'backer2@example.test', 'GB', '£45 – Founding household', '45,00', 'GBP', 'collected', ''],
  ['', '', '', '', '', '', '', '', '', ''],
  ['3', 'k-1003', 'Backer Three', 'backer3@example.test', 'DE', 'Mystery tier', '€ 30,00', 'EUR', 'collected', ''],
  ['4', 'k-1004', 'Backer Four', '', 'GB', 'Thank you', '5', 'GBP', 'collected', ''],
  ['5', 'k-1005', 'Backer Five', 'backer5(at)example.test', 'GB', 'Learner pass', '15,00', 'GBP', 'collected', ''],
  ['6', 'k-1006', 'Backer Six', 'backer6@example.test', 'GB', 'Learner pass', '15,00', 'GBP', 'dropped', ''],
  ['2', 'k-1002', 'Backer Two again', 'backer2@example.test', 'GB', 'Learner pass', '15,00', 'GBP', 'collected', ''],
  ['7', 'k-1007', 'Backer Seven', 'backer7@example.test', 'GB', 'Rescue or breeder founding licence', '1.234,50', 'GBP', 'collected', '']]);
/* A later export: backer 1's pledge changed, backer 2 now shows another reward (reported, not applied), backer 8 is new. */
const REPORT2 = csv([HEAD,
  ['1', 'k-1001', 'Backer One', 'backer1@example.test', 'GB', 'Learner pass', '20,00', 'GBP', 'collected', ''],
  ['2', 'k-1002', 'Backer Two', 'backer2@example.test', 'GB', 'Learner pass', '15,00', 'GBP', 'collected', ''],
  ['3', 'k-1003', 'Backer Three', 'backer3@example.test', 'DE', 'Mystery tier', '€ 30,00', 'EUR', 'collected', ''],
  ['8', 'k-1008', 'Backer Eight', 'backer8@example.test', 'GB', 'Household pass', '25,00', 'GBP', 'collected', '']]);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  URL = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [], health = { calls: 0, answer: { ok: true, sending: true } };
  let updatesFile = null;   /* when set, served as data/campaign-updates.json */
  const mk = async ({ uid = '', config = CONFIG_ON, save = null, width = 1280, height = 900 } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    await ctx.route(MAIL + '/health', (r) => { health.calls++; r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(health.answer) }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route('**/data/campaign-updates.json', (r) => (updatesFile ? r.fulfill({ contentType: 'application/json', body: updatesFile }) : r.continue()));
    await ctx.route(SUPA + '/rest/v1/**', (r) => {
      const req = r.request(), url = req.url(), auth = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      const name = (url.split('/rpc/')[1] || url.split('/rest/v1/')[1]).split('?')[0], who = auth.startsWith('tok-') ? auth.slice(4) : '';
      DB.calls.push(name);
      if (!RPC[name]) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202"}' });
      if (!who) return r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"42501","message":"permission denied"}' });
      try { r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RPC[name](who, JSON.parse(req.postData() || '{}'))) }); }
      catch (e) { if (e instanceof Fail) r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) }); else throw e; }
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  async function dialog(p, sel, { reason = 'Kickstarter fulfilment', confirm, fields = {} } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    for (const [k, v] of Object.entries(fields)) { const f = p.locator('#dlg-' + k); if ((await f.evaluate((e) => e.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(String(v)); }
    await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
  }
  const ok = async (p) => { await p.click('#dlg-ok'); await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open); };
  const act = async (p, sel, opts) => { await dialog(p, sel, opts); await ok(p); };
  const flashed = (p, rx) => until(p, (s) => new RegExp(s).test((document.querySelector('#amsg') || {}).innerText || ''), rx.source);
  const download = async (p, sel, opts) => { const [dl] = await Promise.all([p.waitForEvent('download'), opts ? act(p, sel, opts) : p.click(sel)]); return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '') }; };
  const campaign = async (config = CONFIG_ON) => { const p = await mk({ uid: 'u-admin', config }); await p.goto(URL + 'admin/#campaign'); await p.waitForSelector('#ko-dash'); await p.waitForSelector('#ko-list'); return p; };

  /* ---------- 0. Static and pure ---------- */
  const inline = (file) => fs.readFileSync(path.join(ROOT, 'js/admin', file), 'utf8').replace('from "./util.js"', 'from "data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/admin/util.js')).toString('base64') + '"');
  const L = await import('data:text/javascript;base64,' + Buffer.from(inline('kickops-lib.js')).toString('base64'));
  const BKS = await import('data:text/javascript;base64,' + Buffer.from(inline('backers.js')).toString('base64'));
  check(L.CHECK_IDS.length === new Set(L.CHECK_IDS).size && L.CHECK_IDS.every((id) => /^[a-z0-9-]{2,40}$/.test(id)), 'checklist ids are unique and fit the database check');
  const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/campaign-updates.json'), 'utf8'));
  check(DATA.version === 1 && Array.isArray(DATA.items) && DATA.items.length === 0 && DATA.about === L.UPDATES_ABOUT, 'data/campaign-updates.json ships empty, with the editor\'s description');
  check(BKS.sniffDelimiter('a;b;"c,d"\n1;2;3') === ';' && BKS.sniffDelimiter('a\tb\tc') === '\t' && BKS.sniffDelimiter('a,b;c,d') === ',', 'CSV: the header line decides commas, semicolons or tabs');
  check(BKS.pounds('45,00') === 45 && BKS.pounds('1.234,50') === 1234.5 && BKS.pounds('£1,234.50') === 1234.5 && BKS.pounds('€ 30,00') === 30 && isNaN(BKS.pounds('lots')), 'amounts with decimal commas, thousands and symbols');
  check(BKS.currencyOf('€ 30,00', '') === 'EUR' && BKS.currencyOf('30', 'usd') === 'USD' && BKS.currencyOf('£5', '') === 'GBP' && BKS.currencyOf('5', '') === null, 'the currency from its column or the amount');
  const fig = L.figures({ campaign: { funded_gbp: 31500, funded_backers: 900 }, imported: { backers: 3, pledged_gbp: 65, other_currency: 1 }, tiers: [{ backers: 2, redeemed: 1 }, { backers: 1, redeemed: 0 }] }, 30000);
  check(fig.funded === 31500 && fig.fundedPct === 105 && fig.fundedBackers === 900 && fig.backers === 3 && fig.redeemed === 1 && fig.redemptionPct === 33.3 && fig.importedGbp === 65, 'dashboard figures: funded against the goal, redemption rate', fig);
  check(L.figures(null, 30000).funded === null && L.figures({}, 0).fundedPct === null, 'dashboard figures: nothing entered yet');
  check(JSON.stringify(L.outstanding({ outstanding: { no_code: 2, no_email: 0 }, flags: { bounced: 1, failed: 1 } }).map((x) => x[0])) === '[2,2]', 'outstanding: only the items that are not zero');
  check(!L.emailGate({}, null).ok && /emailUrl/.test(L.emailGate({}, null).why) && /flags\.emails/.test(L.emailGate({ emailUrl: MAIL, flags: {} }, null).why)
    && !L.emailGate({ emailUrl: MAIL, flags: { emails: true } }, null).ok && /not sending/.test(L.emailGate({ emailUrl: MAIL, flags: { emails: true } }, { ok: true, sending: false }).why)
    && /health/.test(L.emailGate({ emailUrl: MAIL, flags: { emails: true } }, { ok: false }).why) && L.emailGate({ emailUrl: MAIL, flags: { emails: true } }, { ok: true, sending: true }).ok, 'email gate: emailUrl, the emails flag and a sending Worker, each needed');
  const rows = [{ id: 'a', stage: 'imported', email: 'x@example.test' }, { id: 'b', stage: 'issued', email: 'y@example.test', suppressed: true }, { id: 'c', stage: 'emailed', email: 'z@example.test' }, { id: 'd', stage: 'issued', email: null }, { id: 'e', stage: 'redeemed', email: 'r@example.test' }];
  check(L.emailable(rows).map((x) => x.id).join() === 'a' && L.issuable(rows, 'all').map((x) => x.id).join() === 'a' && L.issuable(rows, 'emailed').map((x) => x.id).join() === 'a,b,c,d', 'who a press emails or gives codes to (never someone already emailed by accident)');
  check(L.emailable(Array.from({ length: 600 }, (_, i) => ({ id: i, stage: 'imported', email: i + '@example.test' }))).length === 500, 'at most 500 emails a press');
  const lc = L.launchCsv([{ email: ' A@Example.Test ', first_name: '=1+1', created_at: '2027-05-01T00:00:00Z', confirmed_at: '2027-05-01T01:00:00Z', eligible: true }, { email: 'b@example.test', eligible: false, why_not: 'not_confirmed' }]);
  check(lc.rows === 1 && /"a@example\.test","'=1\+1"/.test(lc.text) && !/b@example/.test(lc.text), 'launch CSV: only people who may be emailed, formula-safe', lc.text);
  const sc = L.statusCsv([{ ref: '1', tier: 'learner', email: 'x@example.test', stage: 'issued', pledge: 15, currency: 'GBP', source: 'import', code_hint: 'ABCD', flag: 'bounced' }]);
  check(sc.text.replace(/^\ufeff/, '').split('\r\n')[0] === L.STATUS_COLUMNS.map((c) => `"${c}"`).join(',') && !/ABCD|code/i.test(sc.text) && /"bounced"/.test(sc.text), 'status CSV: no codes', sc.text);
  const uf = JSON.parse(L.updatesFile([{ id: 'a', date: '2027-06-01', kind: 'update', title: 'Older', text: 'x' }, { id: 'a', date: '2027-06-09', kind: 'stretch', title: 'Newer', goal: '35000.4', reached: 1 }, { date: 'soon', title: 'No date', text: 'x' }, { kind: 'stretch', date: '2027-06-02', title: 'No goal' }]));
  check(uf.items.length === 2 && uf.items[0].title === 'Newer' && uf.items[0].goal === 35000 && uf.items[0].reached === true && uf.items[1].id !== uf.items[0].id, 'updates file: newest first, bad items left out, ids unique, goals whole pounds', uf.items);
  check(L.updateProblems(L.cleanUpdate({ kind: 'stretch', date: '2027-06-01', title: 'T' })).some((x) => /amount/.test(x)) && L.cleanUpdate({ title: '  a\n  b ', id: 'X Y!' }).title === 'a b', 'updates: a stretch goal needs an amount; text tidied');
  for (const loc of ['en', 'cy', 'de']) for (const t of ['backer_code', 'campaign_live']) check(fs.existsSync(path.join(ROOT, 'content', loc, 'emails', t + '.json')), `email wording: ${loc}/${t}`);
  const mig = fs.readFileSync(path.join(REPO, 'supabase/migrations/0028_kickops.sql'), 'utf8');
  check(!/kickstarter\.com/i.test(fs.readFileSync(path.join(ROOT, 'js/admin/kickops.js'), 'utf8') + mig), 'nothing calls Kickstarter');

  /* ---------- 1. The flag off ---------- */
  updatesFile = JSON.stringify({ version: 1, items: [{ id: 'u1', date: '2027-06-10', kind: 'update', title: 'Flag-off probe', text: 'Should not show.' }] });
  let p = await mk({ uid: 'u-admin', config: CONFIG_OFF });
  await p.goto(URL + 'admin/#campaign');
  await p.waitForSelector('.anav');
  check(await p.locator('[data-tab="campaign"]').count() === 0 && await p.locator('#ko-dash').count() === 0, 'flag off: no Campaign tab, even for an admin');
  await p.context().close();
  served.length = 0;
  for (const page of ['back.html', 'supporters.html']) {
    p = await mk({ config: CONFIG_OFF });
    await p.goto(URL + page);
    await p.waitForLoadState('networkidle');
    check(await p.locator('#updates').isHidden() && !/Flag-off probe/.test(await p.content()), `flag off: ${page} shows no campaign updates`);
    await p.context().close();
  }
  check(!served.some((u) => /campaign-updates/.test(u)) && !DB.calls.some((c) => /kickops/.test(c)), 'flag off: the updates file is not even fetched, and no campaign calls');
  updatesFile = null;
  p = await mk({ config: CONFIG_ON });
  await p.goto(URL + 'back.html');
  await p.waitForLoadState('networkidle');
  check(await p.locator('#updates').isHidden(), 'flag on, no updates yet: the section stays hidden');
  await p.context().close();

  /* ---------- 2. The messy backer report, import only ---------- */
  const file1 = path.join(SHOTS, 'report-1.csv'), file2 = path.join(SHOTS, 'report-2.csv');
  fs.writeFileSync(file1, REPORT); fs.writeFileSync(file2, REPORT2);
  async function importFile(file, { mode = 'later', expectPreview } = {}) {
    const pg = await mk({ uid: 'u-admin' });
    await pg.goto(URL + 'admin/#backers');
    await pg.waitForSelector('#bk-file');
    await pg.setInputFiles('#bk-file', file);
    await pg.waitForSelector('#bk-map');
    if (mode === 'later') { await pg.check('input[name="bk-mode"][value="later"]'); await until(pg, () => /Import…/.test(document.querySelector('[data-act="bk-import"]').innerText)); }
    const preview = await text(pg, '#bk-preview');
    if (expectPreview) expectPreview(preview, pg);
    return pg;
  }
  p = await importFile(file1);
  const guessed = await p.$$eval('#bk-map select', (ss) => Object.fromEntries(ss.map((s) => [s.dataset.col, s.options[s.selectedIndex].text])));
  check(guessed.ref === 'Backer Number' && guessed.email === 'Email' && guessed.reward === 'Reward Title' && guessed.pledge === 'Pledge Amount' && guessed.currency === 'Pledge Currency' && guessed.status === 'Pledged Status' && guessed.name === 'Not in this file', 'messy report: semicolon file read, columns guessed, the Kickstarter name not used as a credit name', guessed);
  const titles = await p.$$eval('#bk-tiers select', (ss) => Object.fromEntries(ss.map((s) => [s.dataset.title, s.value])));
  check(titles['Learner pass'] === 'learner' && titles['£45 – Founding household'] === 'founding-household' && titles['Thank you'] === 'thank-you' && titles['Rescue or breeder founding licence'] === 'founding-licence' && titles['Mystery tier'] === 'household', 'reward titles mapped to the 8 tiers (an unknown one by its amount)', titles);
  const pv = await text(p, '#bk-preview');
  check(/^\s*5 backer\(s\) will be imported, 3 row\(s\) left out/.test(pv) && /email not valid/.test(pv) && /pledge dropped/.test(pv) && /the same backer twice/.test(pv), 'preview: 5 to import; a bad email, a dropped pledge and a repeat left out, each with its reason', pv);
  const warn = await p.textContent('#bk-warnings');
  check(/Imported, but check \(2\)/.test(warn) && /4: no email/.test(warn) && /3: pledge in EUR/.test(warn), 'preview: warnings for no email and another currency', warn);
  await shot(p, 'import-preview.png');
  await act(p, '[data-act="bk-import"]', { reason: 'Kickstarter backer report' });
  await flashed(p, /imported with no code yet/);
  const sent1 = DB.imports.flat();
  check(sent1.length === 5 && sent1.every((r) => Object.keys(r).sort().join() === 'currency,email,name,pledge,ref,rescue,tier'), 'only the mapped fields are sent', sent1[0]);
  check(!/Backer One|free text|k-100|GB"/.test(JSON.stringify(sent1)) && sent1.every((r) => r.name === null), 'names, UIDs, countries and notes stay in the browser');
  check(byRef('1').email === 'backer1@example.test' && byRef('1').pledge === 15 && byRef('7').pledge === 1234.5 && byRef('3').currency === 'EUR' && byRef('4').email === null && DB.backers.every((x) => !x.code), 'stored: tidy email, pledges, currency; no codes yet');
  check(/5 backer\(s\) imported with no code yet/.test(await text(p, '#amsg')) && DB.calls.filter((c) => c === 'admin_kickops_import').length === 1 && !DB.calls.includes('admin_backers_import'), 'import only: 0028\'s import, no codes', await text(p, '#amsg'));
  await p.context().close();
  // The same file again: nothing new
  p = await importFile(file1);
  await act(p, '[data-act="bk-import"]', { reason: 'Kickstarter backer report again' });
  await flashed(p, /already imported/);
  check(DB.backers.length === 5 && /0 backer\(s\) imported/.test(await text(p, '#amsg')) && /5 backer\(s\) were already imported/.test(await text(p, '#amsg')), 're-importing the same report adds nobody', await text(p, '#amsg'));
  await p.context().close();
  // A later export
  p = await importFile(file2);
  await act(p, '[data-act="bk-import"]', { reason: 'Backer report after the survey' });
  await flashed(p, /updated/);
  const m2 = await text(p, '#amsg');
  check(DB.backers.length === 6 && byRef('8') && byRef('1').pledge === 20 && byRef('2').tier === 'founding-household' && /1 backer\(s\) imported/.test(m2) && /1 already imported were updated \(pledge\)/.test(m2) && /another tier, not changed: 2/.test(m2), 'a later export: one new, a pledge updated, a changed tier reported and not applied', m2);
  await p.context().close();

  /* ---------- 3. The Campaign tab, before any email set-up ---------- */
  health.calls = 0;
  p = await campaign();
  check(await p.locator('[data-tab="campaign"][aria-current="page"]').count() === 1, 'flag on: the Campaign tab');
  check(/Not entered/.test(await text(p, '#ko-funded')) && /of £30,000 goal/.test(await text(p, '#ko-funded')), 'funded total: not entered yet, against the £30,000 goal from data/backers.json');
  check(/^6/.test(await text(p, '#ko-backers')) && /£1,329\.50/.test(await text(p, '#ko-imported-gbp')) && /1 pledge\(s\) in another currency/.test(await text(p, '#ko-imported-gbp')), 'dashboard: 6 backers imported, £1,329.50 in pounds, one pledge in euros not counted', await text(p, '#ko-imported-gbp'));
  const tierRows = await p.$$eval('#ko-tiers tbody tr', (trs) => Object.fromEntries(trs.map((tr) => [tr.querySelector('th').innerText, [...tr.querySelectorAll('td')].map((td) => +td.innerText)])));
  check(tierRows['£25 Household pass'][0] === 2 && tierRows['£25 Household pass'][1] === 2 && tierRows['£15 Learner pass'][0] === 1 && tierRows['£99 Rescue or breeder founding licence'][0] === 1 && Object.keys(tierRows).length === 8, 'dashboard: backers per tier and stage, all 8 tiers', tierRows);
  const out1 = await text(p, '#ko-outstanding');
  check(/6 backer\(s\) imported with no code yet/.test(out1) && /1 backer\(s\) with no email address/.test(out1), 'outstanding: no codes yet, one with no email', out1);
  check(/not set up \(emailUrl/.test(await text(p, '#ko-gate')) && await p.locator('[data-act="ko-email"]').isDisabled() && await p.locator('[data-act="ko-resend"]').count() === 0 && await p.locator('[data-act="ko-launch-send"]').isDisabled() && health.calls === 0, 'no email Worker: emailing is off and its health is not even asked');
  await shot(p, 'campaign.png');
  // The funded total, typed in and then from the import
  await act(p, '[data-act="ko-funded"]', { fields: { gbp: '12345', backers: '' }, reason: 'Kickstarter dashboard, last day' });
  await flashed(p, /Funded total saved/);
  /* the message comes first, then the tab reloads: wait for the figures (failed now and then under load) */
  await waitUntil(p, () => /£12,345/.test((document.getElementById('ko-funded')?.innerText || '')) && document.getElementById('ko-progress')?.getAttribute('value') === '12345');
  check(/£12,345/.test(await text(p, '#ko-funded')) && /41\.2% of the goal · typed in/.test(await text(p, '#ko-funded')) && await p.getAttribute('#ko-progress', 'value') === '12345' && DB.campaign.funded_source === 'manual', 'funded total typed in: shown against the goal with a progress bar', await text(p, '#ko-funded'));
  await act(p, '[data-act="ko-funded-import"]', { reason: 'Use the backer report' });
  await flashed(p, /from the import/);
  await waitUntil(p, () => /from the import/.test((document.getElementById('ko-funded')?.innerText || '')) && /backers on Kickstarter/.test((document.getElementById('ko-backers')?.innerText || '')));
  check(DB.campaign.funded_gbp === 1329.5 && DB.campaign.funded_backers === 6 && /from the import/.test(await text(p, '#ko-funded')) && /backers on Kickstarter/.test(await text(p, '#ko-backers')), 'funded total from the import (pounds only)');
  // The checklist
  await p.check('[data-check="tiers-final"]');
  await flashed(p, /Ticked/);
  await waitUntil(p, () => { const c = document.querySelector('[data-check="tiers-final"]'); return !!c && c.checked && /admin@example\.test/.test(c.parentElement.innerText); });
  check(DB.campaign.checklist['tiers-final'] && await p.isChecked('[data-check="tiers-final"]') && /admin@example\.test/.test(await p.locator('[data-check="tiers-final"]').locator('xpath=..').innerText()), 'checklist: ticked, with who and when');
  // A late pledge
  await p.fill('#ko-a-ref', 'late-1'); await p.fill('#ko-a-email', 'not-an-email');
  const before = DB.calls.length;
  await p.click('#ko-add button[type="submit"]');
  await flashed(p, /right format/);
  check(DB.calls.length === before, 'add by hand: a bad email is refused before asking the database');
  await p.fill('#ko-a-email', 'late1@example.test'); await p.fill('#ko-a-pledge', '15'); await p.selectOption('#ko-a-tier', 'learner'); await p.selectOption('#ko-a-source', 'late');
  await act(p, '#ko-add button[type="submit"]', { reason: 'Pledged by bank transfer after the campaign' });
  await flashed(p, /Added late-1/);
  check(byRef('late-1') && byRef('late-1').source === 'late' && byRef('late-1').pledge === 15 && !byRef('late-1').code, 'a late pledge added by hand (no code yet)');
  await until(p, () => /added by hand/.test(document.querySelector('#ko-backers').innerText));
  check(/1 added by hand/.test(await text(p, '#ko-backers')), 'dashboard counts late pledges');
  // Codes for a mail-merge
  check(/Download codes for 7 backer/.test(await text(p, '[data-act="ko-issue"]')), 'everyone without a code is offered codes');
  const codes = await download(p, '[data-act="ko-issue"]', { reason: 'Mail-merge of reward codes' });
  const lines = codes.text.trim().split('\r\n');
  check(lines.length === 8 && lines[0].startsWith('"backer_number","email","tier","reward","code","redeem_link"') && /^pawprentice-backer-codes-\d{4}-\d{2}-\d{2}\.csv$/.test(codes.name), 'codes CSV: one row per backer', lines[0]);
  const csvCode = (ref) => (lines.find((l) => l.startsWith(`"${ref}",`)) || '').split('","')[4];
  check(DB.backers.every((x) => x.code && csvCode(x.ref) === x.code) && /#redeem=/.test(lines[1]) && DB.audit.some((a) => a.action === 'export_backer_codes_csv' && a.detail.rows === 7), 'every backer has a code, with a redeem link; the download is in the audit log');
  await until(p, () => /7 backer\(s\) with a code that was not emailed/.test(document.querySelector('#ko-outstanding').innerText));
  check(await p.locator('[data-act="ko-issue"]').isDisabled(), 'nobody is left without a code (no accidental replacement)');
  const status = await download(p, '[data-act="ko-status-csv"]', { reason: 'Fulfilment records' });
  check(status.text.split('\r\n').length === 9 && !DB.backers.some((x) => status.text.includes(x.code)) && DB.audit.some((a) => a.action === 'export_fulfilment_csv'), 'status CSV: every backer, no codes');
  await p.context().close();

  /* ---------- 4. Redeeming a mail-merged code (single use) ---------- */
  const oldCode2 = byRef('2').code;
  p = await mk({ uid: 'u-ann', save: DONE, width: 390, height: 844 });
  await p.goto(URL + '#redeem=' + byRef('1').code);
  await p.waitForSelector('#bk-code');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-ok');
  check(DB.entitlements.some((e) => e.user === 'u-ann' && e.pass === 'learner') && byRef('1').redeemed_by === 'u-ann', 'the mail-merged link grants the Learner pass after sign-in');
  await p.context().close();
  p = await mk({ uid: 'u-bob', save: DONE, width: 390, height: 844 });
  await p.goto(URL + '#redeem=' + byRef('1').code);
  await p.waitForSelector('#bk-code');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-msg');
  check(/already been used/.test(await text(p, '#bk-msg')) && !DB.entitlements.some((e) => e.user === 'u-bob'), 'single use: someone else cannot use it again');
  await p.context().close();

  /* ---------- 5. Emailing codes through the Worker ---------- */
  health.answer = { ok: true, sending: false };
  p = await campaign(CONFIG_MAIL);
  await until(p, () => /not sending/.test(document.querySelector('#ko-gate').innerText));
  check(await p.locator('[data-act="ko-email"]').isDisabled() && health.calls > 0, 'Worker up but SENDING off: emailing stays off');
  check(/^1\s+rewards redeemed/.test(await text(p, '#ko-redeemed')) && /14\.3% of 7 backers/.test(await text(p, '#ko-redeemed')), 'dashboard: the redemption rate', await text(p, '#ko-redeemed'));
  await p.context().close();
  health.answer = { ok: true, sending: true };
  DB.suppressed.add('backer8@example.test');
  p = await campaign(CONFIG_MAIL);
  await until(p, () => /set up and sending/.test(document.querySelector('#ko-gate').innerText));
  check(/Email codes to 4 backer/.test(await text(p, '[data-act="ko-email"]')), 'emails go to backers with an address, not redeemed, not suppressed (4 of 7)', await text(p, '[data-act="ko-email"]'));
  await p.selectOption('#ko-stage', 'flagged');
  await until(p, () => document.querySelectorAll('#ko-list tbody tr[data-ko]').length === 1);
  check(/Suppressed/.test(await text(p, '#ko-list tbody')) && /^8/.test(await text(p, '#ko-list tbody td')), 'the suppressed backer is listed under bounced, failed or suppressed');
  await p.selectOption('#ko-stage', 'all');
  await p.waitForSelector('#ko-list tbody tr[data-ko]');
  await dialog(p, '[data-act="ko-email"]', { reason: 'Rewards for the Kickstarter campaign', confirm: 'SEND 3', fields: { lang: 'cy' } });
  check(await p.locator('#dlg-ok').isDisabled(), 'emailing: the wrong number typed keeps Send disabled');
  await p.fill('#dlg-confirm', 'SEND 4');
  await ok(p);
  await flashed(p, /4 email\(s\) queued/);
  const queued = DB.sends.filter((s) => s.kind === 'backer_code' && s.status === 'pending');
  check(queued.length === 4 && queued.every((s) => s.locale === 'cy') && DB.audit.some((a) => a.action === 'kickops_codes_emailed'), 'typed SEND 4: four codes queued in Welsh, logged');
  check(csvCode('2') === oldCode2 && byRef('2').code !== oldCode2, 'emailing makes a new code (the mail-merged one stops working)');
  await until(p, () => /4 email\(s\) waiting/.test(document.querySelector('#ko-outstanding').innerText));
  check(await p.locator('[data-act="ko-email"]').isDisabled(), 'nothing left to email while they wait');
  const mails = deliver();
  check(mails.length === 4 && mails.every((m) => /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(m.code)) && DB.sends.every((s) => s.ref !== mails[0].code), 'the Worker sends each code once and the outbox forgets it');
  await p.reload(); await p.waitForSelector('#ko-list tbody tr[data-ko]');
  check((await p.$$eval('#ko-tiers tbody td:nth-of-type(5)', (tds) => tds.reduce((s, td) => s + +td.innerText, 0))) === 4, 'dashboard: four emailed');
  // Resend one (a backer says nothing arrived)
  const row3 = byRef('3'), emailed3 = row3.code;
  await act(p, `[data-act="ko-resend"][data-id="${row3.id}"]`, { reason: 'Backer says the email did not arrive', confirm: 'SEND 1', fields: { lang: 'de' } });
  await flashed(p, /1 email\(s\) queued/);
  check(row3.code !== emailed3 && DB.sends.filter((s) => s.backer === row3.id).length === 2 && stage(row3) === 'queued', 'resend: a new code queued, the old one stops working');
  // Flag a bounce by hand
  const row7 = byRef('7');
  await act(p, `[data-act="ko-flag"][data-id="${row7.id}"]`, { reason: 'Bounced in the provider dashboard', fields: { flag: 'bounced' } });
  await flashed(p, /Flagged/);
  await waitUntil(p, () => /1 backer\(s\) whose email bounced or failed/.test((document.getElementById('ko-outstanding')?.innerText || '')));
  check(row7.flag === 'bounced' && /1 backer\(s\) whose email bounced or failed/.test(await text(p, '#ko-outstanding')), 'a bounce flagged by hand shows as outstanding');
  await act(p, `[data-act="ko-unflag"][data-id="${row7.id}"]`, { reason: 'Reached on Kickstarter' });
  await flashed(p, /Flag cleared/);
  check(row7.flag === null, 'the flag cleared');
  await shot(p, 'campaign-emailed.png');
  await p.context().close();
  // The emailed code works; the mail-merged one for the same backer no longer does
  p = await mk({ uid: 'u-bob', save: DONE, width: 390, height: 844 });
  await p.goto(URL + '#redeem=' + oldCode2);
  await p.waitForSelector('#bk-code');
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-msg');
  check(/not recognised/.test(await text(p, '#bk-msg')), 'the replaced mail-merge code is refused');
  const mailed2 = mails.find((m) => m.to === 'backer2@example.test').code;
  await p.fill('#bk-code', mailed2);
  await p.click('[data-act="bkredeem"]');
  await p.waitForSelector('#bk-ok');
  check(/Founding household/.test(await text(p, '#bk-ok')) && DB.entitlements.some((e) => e.user === 'u-bob' && e.pass === 'household'), 'the emailed code gives the Founding household reward');
  await p.context().close();

  /* ---------- 6. The launch list and the "we are live" email ---------- */
  p = await campaign(CONFIG_MAIL);
  check(/4\s*signed up, 3\s*confirmed, 2\s*may be sent/.test(await text(p, '#ko-launch-counts')), 'launch list counts: signed up, confirmed, may be emailed', await text(p, '#ko-launch-counts'));
  await p.click('[data-act="ko-launch-show"]');
  await p.waitForSelector('#ko-launch-list');
  const ll = await text(p, '#ko-launch-list');
  check(/launch2@example\.test[\s\S]*No: email not confirmed/.test(ll) && /launch3@example\.test[\s\S]*No: unsubscribed/.test(ll), 'launch list: why someone may not be emailed', ll);
  const lcsv = await download(p, '[data-act="ko-launch-csv"]', { reason: 'Launch email from our own tool' });
  check(lcsv.text.trim().split('\r\n').length === 3 && /launch1@example\.test/.test(lcsv.text) && /"'=1\+1"/.test(lcsv.text) && !/launch2|launch3/.test(lcsv.text) && DB.audit.some((a) => a.action === 'export_launch_list_csv' && a.detail.rows === 2), 'launch CSV: only the 2 who may be emailed, formula-safe, logged');
  await act(p, '[data-act="ko-launch-send"]', { fields: { url: 'http://example.test/projects/trial-run', lang: 'en' }, confirm: 'SEND 2', reason: 'Campaign launched today' });
  await flashed(p, /https address/);
  check(!DB.calls.includes('admin_kickops_launch_email'), 'launch email: an address that is not https is refused before asking the database');
  await dialog(p, '[data-act="ko-launch-send"]', { fields: { url: 'https://example.test/projects/trial-run' }, confirm: 'SEND 1', reason: 'Campaign launched today' });
  check(await p.locator('#dlg-ok').isDisabled(), 'launch email: the wrong number typed keeps Send disabled');
  await p.fill('#dlg-confirm', 'SEND 2');
  await ok(p);
  await flashed(p, /2 launch email\(s\) queued/);
  const live = DB.sends.filter((s) => s.kind === 'campaign_live');
  check(live.length === 2 && live.every((s) => s.url === 'https://example.test/projects/trial-run') && live.map((s) => s.to).sort().join() === 'launch1@example.test,launch4@example.test', 'launch email: queued only for the 2 who confirmed and did not unsubscribe');
  await until(p, () => document.querySelector('[data-act="ko-launch-send"]').disabled);
  check(true, 'launch email: once per address (nothing left to send)');
  deliver();
  await p.context().close();

  /* ---------- 7. Campaign updates: edited, downloaded, shown ---------- */
  p = await campaign();
  await p.selectOption('#ko-u-kind', 'update'); await p.fill('#ko-u-date', '2027-06-10'); await p.fill('#ko-u-title', 'We are live'); await p.fill('#ko-u-text', 'Thank you for backing us. Rewards go out after the campaign.');
  await p.click('#ko-updates form button[type="submit"]');
  await flashed(p, /Saved here/);
  await p.selectOption('#ko-u-kind', 'stretch'); await p.fill('#ko-u-date', '2027-06-20'); await p.fill('#ko-u-title', 'Welsh voice-over'); await p.fill('#ko-u-text', '');
  await p.click('#ko-updates form button[type="submit"]');
  await flashed(p, /stretch goal needs an amount/);
  await p.fill('#ko-u-goal', '£35,000');
  await p.click('#ko-updates form button[type="submit"]');
  await until(p, () => document.querySelectorAll('#ko-update-list li').length === 2);
  await p.click('[data-act="ko-u-edit"][data-i="0"]');
  await p.check('#ko-u-reached');
  await p.click('#ko-updates form button[type="submit"]');
  await until(p, () => /reached/.test(document.querySelector('#ko-update-list').innerText));
  const uf2 = await download(p, '[data-act="ko-u-download"]');
  const parsed = JSON.parse(uf2.text);
  check(uf2.name === 'campaign-updates.json' && parsed.about === DATA.about && parsed.items.length === 2 && parsed.items[0].kind === 'stretch' && parsed.items[0].goal === 35000 && parsed.items[0].reached === true && parsed.items[1].title === 'We are live', 'updates editor: the file to deploy, newest first', parsed.items);
  await p.context().close();
  updatesFile = uf2.text;
  for (const page of ['back.html', 'supporters.html']) {
    p = await mk({ config: CONFIG_ON, width: 320, height: 700 });
    await p.goto(URL + page);
    await p.waitForSelector('#updates:not([hidden])');
    const items = await p.$$eval('#updates li', (ls) => ls.map((l) => [l.className, l.innerText]));
    check(items.length === 2 && /stretch/.test(items[0][0]) && /Stretch goal at £35,000: reached/.test(items[0][1]) && /We are live/.test(items[1][1]), `flag on: ${page} shows the updates and the stretch goal`, items);
    check(!(await overflow(p)), `${page} at 320 px: no sideways scrolling`);
    await shot(p, page.replace('.html', '-updates.png'));
    await p.context().close();
  }
  updatesFile = null;

  /* ---------- 8. Narrow admin screen ---------- */
  p = await mk({ uid: 'u-admin', config: CONFIG_ON, width: 320, height: 700 });
  await p.goto(URL + 'admin/#campaign');
  await p.waitForSelector('#ko-list');
  await shot(p, 'campaign-320.png');
  check(await p.locator('#ko-dash h3').isVisible(), 'the Campaign tab opens at 320 px');
  await p.context().close();

  check(outside.length === 0, 'no requests leave the test server, the stand-in database and the stand-in Worker (nothing to Kickstarter)', outside.slice(0, 5));
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All Kickstarter operations checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
