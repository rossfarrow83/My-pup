/* The micro-video hub (the videoHub flag; docs/video.md): the admin console's Videos tab (js/admin/videos.js and
   videos-lib.js) and approved clips on lesson cards in the app (features/video/index.js), with a stand-in database and
   a stand-in storage service. The stand-in answers the 0037_video.sql functions and the bucket's policies in small; the
   real rules (roles, the storage policies, the limits checked again on attach, reviews per version, withdraw, delete,
   the audit log, download my data) are tested in supabase/tests/video_check.sql.
   Covers: the checks before upload (pure: captions parse, cover the clip, line length, reading speed, gaps, overlaps;
   the file's container, codecs and fast start from its bytes; length, size and picture limits; the transcript from the
   captions), the flag off (no Videos tab, video staff get "No access", the app fetches nothing and the lesson cards are
   unchanged), an editor without any admin role (only the Videos tab), bad files refused in the browser with reasons and
   nothing uploaded, good files uploaded to the private bucket with the right types and attached, details and the
   release and welfare checks, review by a vet and a behaviourist (changes asked, a new version, approval), only
   approved clips reaching the app through signed links, the player (no autoplay, also with reduced motion; captions on
   by default and the Me setting; data saver; the transcript button; a clip that fails to load; the clip's own language
   or English; another course gets none), withdrawing (gone at once), deleting (files first), 320 px wide. With ffmpeg on
   the machine it also checks a real WebM end to end (the browser measures it and makes the poster; the app plays it with
   its captions); without ffmpeg (as in CI) that part is skipped. No real clip is used or shipped.
   All people are made up (example.test addresses). Nothing leaves the test server and the stand-ins.
   Run with: NODE_PATH=$(npm root -g) node tests/video-hub.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www'), REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'video-hub');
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
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const cfg = (flags = {}) => CONFIG + `\nObject.assign(window.TR_CONFIG, { supabaseUrl: "${SUPA}", supabaseAnonKey: "anon" }); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
const OFF = cfg({}), ON = cfg({ videoHub: true });

/* ---------- The stand-in database and storage (0037 in small) ---------- */
const USERS = { 'u-admin': { admin: 'admin' }, 'u-mod': { admin: 'moderator' }, 'u-ed': { video: 'editor', initials: 'ED' },
  'u-vet': { video: 'vet', initials: 'VR' }, 'u-beh': { video: 'behaviourist', initials: 'BN' }, 'u-ann': {} };
const DB = { clips: [], reviews: [], audit: [], objects: {}, calls: [], storage: [] };
let seq = 0;
const uuid = () => { const n = String(++seq).padStart(12, '0'); return `0e900000-0000-4000-8000-${n}`; };
class Fail extends Error {}
const raise = (c) => { throw new Fail(c); };
const canEdit = (u) => !!u && ((USERS[u] || {}).admin === 'admin' || (USERS[u] || {}).video === 'editor');
const reviewRole = (u) => (['vet', 'behaviourist'].includes((USERS[u] || {}).video) ? USERS[u].video : null);
const need = (u, what, reason) => {
  if (!u) raise('not_signed_in');
  if ((what === 'edit' && !canEdit(u)) || (what === 'review' && !reviewRole(u)) || (what === 'see' && !canEdit(u) && !reviewRole(u))) raise('video_not_staff');
  if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required');
};
const clip = (id) => DB.clips.find((c) => c.id === id) || raise('not_found');
const log = (id, u, action, reason) => DB.audit.push({ clip: id, at: new Date().toISOString(), actor: canEdit(u) ? ((USERS[u].admin === 'admin') ? 'admin' : 'editor') : USERS[u].initials + ' (' + USERS[u].video + ')', action, reason });
const approvedBy = (c) => [...new Set(DB.reviews.filter((r) => r.clip === c.id && r.version === c.version && r.decision === 'approve').map((r) => r.role))].sort();
const json = (c, u) => Object.assign({}, c, { mine: c.created_by === u, approved_by: approvedBy(c),
  reviews: DB.reviews.filter((r) => r.clip === c.id).map((r) => ({ role: r.role, initials: r.initials, decision: r.decision, note: r.note, version: r.version, current: r.version === c.version, at: r.at })) });
const DETAILS = ['title', 'course', 'card_id', 'lang', 'alt_text', 'people_appear', 'people_note', 'consent_on_file', 'consent_ref', 'animals_appear', 'welfare_confirmed', 'welfare_note', 'reviewers_needed'];
const setDetails = (c, p) => { for (const k of DETAILS) if (k in p) c[k] = k === 'reviewers_needed' ? [...new Set(p[k])].sort() : p[k]; if (!/^l([1-9]|1[0-2])-(c[1-9]|eyes)$/.test(c.card_id) || !['en', 'de', 'cy'].includes(c.lang)) raise('invalid_input'); };
const filesOf = (c) => [c.video_path, c.captions_path, c.poster_path];
const isPublic = (name) => DB.clips.some((c) => c.status === 'approved' && filesOf(c).includes(name));
const RPC = {
  my_admin_role: (u) => (USERS[u] || {}).admin || null,
  admin_dashboard: (u) => { if (!(USERS[u] || {}).admin) raise('not_admin'); return {}; },
  video_my_role: (u) => ({ can_edit: canEdit(u), review_role: reviewRole(u), initials: (USERS[u] || {}).initials || null, admin: (USERS[u] || {}).admin === 'admin' }),
  video_list: (u, a) => { need(u, 'see'); return DB.clips.filter((c) => !a.p_status || c.status === a.p_status).map((c) => json(c, u)); },
  video_get: (u, a) => { need(u, 'see'); return Object.assign(json(clip(a.p_id), u), { audit: DB.audit.filter((x) => x.clip === a.p_id).reverse() }); },
  video_create: (u, a) => {
    need(u, 'edit', a.p_reason);
    const c = { id: uuid(), status: 'draft', version: 1, course: 'puppy', lang: 'en', people_appear: false, consent_on_file: false, animals_appear: true, welfare_confirmed: false,
      reviewers_needed: ['behaviourist'], created_by: u, updated_at: new Date().toISOString(), files_at: null, note: null };
    setDetails(c, a.p); DB.clips.push(c); log(c.id, u, 'created', a.p_reason); return c.id;
  },
  video_update: (u, a) => { need(u, 'edit', a.p_reason); const c = clip(a.p_id); if (c.status !== 'draft') raise('video_wrong_state'); setDetails(c, a.p); c.version++; log(c.id, u, 'details_changed', a.p_reason); return json(c, u); },
  video_attach: (u, a) => {
    need(u, 'edit', a.p_reason); const c = clip(a.p_id), p = a.p; if (c.status !== 'draft') raise('video_wrong_state');
    const ext = p.mime === 'video/webm' ? 'webm' : 'mp4';
    if (!['video/mp4', 'video/webm'].includes(p.mime) || p.video_path !== `${c.id}/clip.${ext}` || p.captions_path !== `${c.id}/captions.vtt` || p.poster_path !== `${c.id}/poster.jpg`
      || !(p.duration_s >= 20 && p.duration_s <= 60) || !(p.bytes >= 1 && p.bytes <= 26214400) || Math.max(p.width, p.height) > 1920 || Math.min(p.width, p.height) < 360
      || !p.transcript || !(p.captions_check && p.captions_check.ok)) raise('video_files_invalid');
    if (![p.video_path, p.captions_path, p.poster_path].every((n) => DB.objects[n])) raise('video_files_missing');
    if (DB.objects[p.video_path].bytes.length !== p.bytes || DB.objects[p.video_path].type !== p.mime) raise('video_files_invalid');
    Object.assign(c, { video_path: p.video_path, captions_path: p.captions_path, poster_path: p.poster_path, mime: p.mime, codecs: p.codecs, duration_s: p.duration_s, bytes: p.bytes,
      width: p.width, height: p.height, transcript: p.transcript, captions_check: p.captions_check, files_at: new Date().toISOString() });
    c.version++; log(c.id, u, 'files_attached', a.p_reason); return json(c, u);
  },
  video_submit: (u, a) => {
    need(u, 'edit', a.p_reason); const c = clip(a.p_id); if (c.status !== 'draft') raise('video_wrong_state');
    if (!c.files_at || !filesOf(c).every((n) => DB.objects[n])) raise('video_files_missing');
    if ((c.alt_text || '').length < 10 || (c.people_appear && (!c.consent_on_file || !c.consent_ref || !c.people_note)) || (c.animals_appear && !c.welfare_confirmed)) raise('video_details_missing');
    c.status = 'in_review'; c.note = null; log(c.id, u, 'submitted', a.p_reason); return json(c, u);
  },
  video_review: (u, a) => {
    need(u, 'review'); const c = clip(a.p_id), role = reviewRole(u);
    if (!['approve', 'change', 'reject'].includes(a.p_decision)) raise('invalid_input');
    if (a.p_decision !== 'approve' && String(a.p_note || '').trim().length < 3) raise('video_note_required');
    if (c.status !== 'in_review') raise('video_wrong_state');
    if (!c.reviewers_needed.includes(role) || c.created_by === u) raise('video_not_your_review');
    DB.reviews.push({ clip: c.id, version: c.version, role, initials: USERS[u].initials, decision: a.p_decision, note: a.p_note || null, at: new Date().toISOString() });
    if (a.p_decision === 'reject') Object.assign(c, { status: 'rejected', note: a.p_note });
    else if (a.p_decision === 'change') Object.assign(c, { status: 'draft', note: a.p_note });
    else if (c.reviewers_needed.every((r) => approvedBy(c).includes(r))) {
      DB.clips.filter((x) => x !== c && x.status === 'approved' && x.course === c.course && x.card_id === c.card_id && x.lang === c.lang).forEach((x) => { x.status = 'withdrawn'; });
      Object.assign(c, { status: 'approved', note: a.p_note || null });
    }
    log(c.id, u, 'review_' + a.p_decision, a.p_note); return json(c, u);
  },
  video_withdraw: (u, a) => { need(u, 'edit', a.p_reason); const c = clip(a.p_id); if (c.status !== 'approved') raise('video_wrong_state'); c.status = 'withdrawn'; log(c.id, u, 'withdrawn', a.p_reason); return json(c, u); },
  video_reopen: (u, a) => { need(u, 'edit', a.p_reason); const c = clip(a.p_id); if (!['rejected', 'withdrawn', 'in_review'].includes(c.status)) raise('video_wrong_state'); c.status = 'draft'; c.version++; log(c.id, u, 'reopened', a.p_reason); return json(c, u); },
  video_delete: (u, a) => {
    need(u, 'edit', a.p_reason); if (a.p_confirm !== 'DELETE') raise('confirm_required'); const c = clip(a.p_id);
    if (c.status === 'approved') raise('video_wrong_state');
    if (Object.keys(DB.objects).some((n) => n.startsWith(c.id + '/'))) raise('video_storage_not_empty');
    DB.clips = DB.clips.filter((x) => x !== c); DB.reviews = DB.reviews.filter((r) => r.clip !== c.id); log(c.id, u, 'deleted', a.p_reason); return null;
  },
  video_published: (u, a) => DB.clips.filter((c) => c.status === 'approved' && c.course === (a.p_course || 'puppy') && [a.p_lang, 'en'].includes(c.lang))
    .map((c) => ({ id: c.id, version: c.version, title: c.title, course: c.course, card_id: c.card_id, lang: c.lang, alt_text: c.alt_text, transcript: c.transcript, duration_s: c.duration_s,
      bytes: c.bytes, width: c.width, height: c.height, mime: c.mime, video_path: c.video_path, captions_path: c.captions_path, poster_path: c.poster_path }))
};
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

/* ---------- Files made here (never real footage) ---------- */
const box = (type, payload = Buffer.alloc(0)) => { const b = Buffer.alloc(8 + payload.length); b.writeUInt32BE(8 + payload.length, 0); b.write(type, 4, 'ascii'); payload.copy(b, 8); return b; };
/* An MP4 container with the named sample entries, in the given box order (no real pictures: the stand-in probe measures it). */
const mp4 = ({ video = 'avc1', audio = 'mp4a', faststart = true, size = 600000 } = {}) => {
  const moov = box('moov', Buffer.concat([box('trak', box('stsd', Buffer.concat([box(video), audio ? box(audio) : Buffer.alloc(0)])))]));
  const mdat = box('mdat', Buffer.alloc(size, 7)), ftyp = box('ftyp', Buffer.from('isom\0\0\x02\0isomavc1mp41'));
  return Buffer.concat(faststart ? [ftyp, moov, mdat] : [ftyp, mdat, moov]);
};
const cue = (a, b, text) => `${a} --> ${b}\n${text}\n`;
const VTT_OK = 'WEBVTT\n\n' + [cue('00:00.500', '00:04.000', '[Puppy whines in a crate]'), cue('00:04.500', '00:09.000', '<v Trainer>Wait for a quiet moment,'),
  cue('00:09.000', '00:14.000', '<v Trainer>then calmly let her out.'), cue('00:14.000', '00:20.000', '[Quiet]'), cue('00:20.000', '00:31.500', 'She settles and sleeps.')].join('\n');
const VTT_BAD = 'WEBVTT\n\n' + [cue('00:05.000', '00:06.000', 'This caption line is far too long to read on a phone screen at once'), cue('00:06.000', '00:20.000', 'Short.')].join('\n');

(async () => {
  await new Promise((r) => server.listen(0, r));
  URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  let breakMedia = false;   /* when true, the storage stand-in refuses to serve clip files (a clip that cannot load) */
  const mk = async ({ uid = '', config = ON, save = DONE, width = 1280, height = 900, locale = 'en-GB', init } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block' });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    if (init) await ctx.addInitScript(init);
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/(rest|storage))/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, authorization, content-type, x-upsert, cache-control, range', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-expose-headers': 'content-range, content-length, accept-ranges' };
    const who = (req) => { const a = (req.headers()['authorization'] || '').replace(/^Bearer /, ''); return a.startsWith('tok-') ? a.slice(4) : ''; };
    await ctx.route(SUPA + '/rest/v1/**', (r) => {
      const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, headers: CORS, contentType: 'application/json', body: '{"message":"No API key"}' });
      const name = req.url().split('/rpc/')[1].split('?')[0], u = who(req);
      DB.calls.push(name);
      if (!RPC[name]) return r.fulfill({ status: 404, headers: CORS, contentType: 'application/json', body: '{"code":"PGRST202"}' });
      if (!u && name !== 'video_published') return r.fulfill({ status: 401, headers: CORS, contentType: 'application/json', body: '{"code":"42501","message":"permission denied"}' });
      try { r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(RPC[name](u, JSON.parse(req.postData() || '{}'))) }); }
      catch (e) { if (e instanceof Fail) r.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) }); else throw e; }
    });
    await ctx.route(SUPA + '/storage/v1/**', (r) => {
      const req = r.request(), url = new global.URL(req.url()), m = req.method(), u = who(req);
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      const rest = url.pathname.replace('/storage/v1/object/', ''), say = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
      DB.storage.push(m + ' ' + rest);
      if (m === 'GET' && rest.startsWith('sign/lesson-videos/')) {
        const name = decodeURIComponent(rest.slice('sign/lesson-videos/'.length)), o = DB.objects[name];
        if (!o || url.searchParams.get('token') !== 'ok' || (breakMedia && /clip\./.test(name))) return say(400, { error: 'InvalidJWT' });
        const range = req.headers()['range'], size = o.bytes.length;
        if (range) { const [, a, z] = /bytes=(\d*)-(\d*)/.exec(range) || []; const s = a ? +a : 0, e = z ? Math.min(+z, size - 1) : size - 1;
          return r.fulfill({ status: 206, headers: Object.assign({ 'content-type': o.type, 'content-range': `bytes ${s}-${e}/${size}`, 'accept-ranges': 'bytes' }, CORS), body: o.bytes.subarray(s, e + 1) }); }
        return r.fulfill({ status: 200, headers: Object.assign({ 'content-type': o.type, 'accept-ranges': 'bytes' }, CORS), body: o.bytes });
      }
      if (req.headers()['apikey'] !== 'anon') return say(401, { error: 'no api key' });
      if (m === 'POST' && rest === 'sign/lesson-videos') {
        const body = JSON.parse(req.postData() || '{}');
        return say(200, (body.paths || []).map((p) => (DB.objects[p] && (isPublic(p) || (u && (canEdit(u) || reviewRole(u)))) ? { path: p, signedURL: `/object/sign/lesson-videos/${p}?token=ok`, error: null } : { path: p, signedURL: null, error: 'Either the object does not exist or you do not have access to it' })));
      }
      if (m === 'POST' && rest.startsWith('lesson-videos/')) {
        const name = rest.slice('lesson-videos/'.length), id = name.split('/')[0], c = DB.clips.find((x) => x.id === id);
        if (!u || !canEdit(u) || !c || c.status !== 'draft' || !/^[0-9a-f-]{36}\/(clip\.(mp4|webm)|captions\.vtt|poster\.jpg)$/.test(name)) return say(403, { error: 'new row violates row-level security policy' });
        const type = (req.headers()['content-type'] || '').split(';')[0];
        if (!['video/mp4', 'video/webm', 'text/vtt', 'image/jpeg'].includes(type)) return say(415, { error: 'mime type not supported' });
        DB.objects[name] = { bytes: req.postDataBuffer() || Buffer.alloc(0), type };
        return say(200, { Key: 'lesson-videos/' + name });
      }
      if (m === 'DELETE' && rest === 'lesson-videos') {
        const body = JSON.parse(req.postData() || '{}'), gone = [];
        for (const p of body.prefixes || []) if (DB.objects[p] && u && canEdit(u) && !isPublic(p)) { delete DB.objects[p]; gone.push({ name: p }); }
        return say(200, gone);
      }
      return say(400, { error: 'not in the stand-in' });
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const until = (p, fn, arg, timeout) => waitUntil(p, fn, arg, { must: true, timeout });   /* tests/lib/until.js */
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const flashed = (p, rx) => until(p, (s) => new RegExp(s).test((document.querySelector('#amsg') || {}).innerText || ''), rx.source);
  async function act(p, sel, { reason = 'Lesson clip work', confirm } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    await p.click('#dlg-ok');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
  }
  /* The probe stand-in: Playwright's Chromium has no H.264 decoder, so for the made-up MP4s the browser's own
     measurements are replaced with what a browser that has one would report. */
  const fakeProbe = (p, m) => p.evaluate((x) => { window.TRAdmin.VID.probe = async () => {
    const c = document.createElement('canvas'); c.width = 72; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 72, 128);
    const poster = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8)); return Object.assign({ playable: true, duration: 31.5, width: 720, height: 1280, poster }, x);
  }; }, m);
  const videos = async (uid, width = 1280) => { const p = await mk({ uid, width, save: null }); await p.goto(URL + 'admin/#videos'); await p.waitForSelector('#tab-videos #vh-list, #tab-videos #vh-open, #denied'); return p; };
  const lessonCard = async (p, n = 1) => { await p.evaluate(() => TR.go('learn')); await p.click(`button[data-lesson="${n}"]`); await p.waitForSelector('#dcard'); };

  /* ---------- 0. Static and pure ---------- */
  const L = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/admin/videos-lib.js')).toString('base64'));
  const mig = fs.readFileSync(path.join(REPO, 'supabase/migrations/0037_video.sql'), 'utf8');
  check(L.RULES.maxBytes === 26214400 && /file_size_limit[^\n]*\n[^\n]*26214400/.test(mig) && /duration_s between 20 and 60/.test(mig) && /least\(w, h\) < 360/.test(mig) && /greatest\(w, h\) > 1920/.test(mig)
    && L.RULES.minS === 20 && L.RULES.maxS === 60 && L.RULES.minShort === 360 && L.RULES.maxLong === 1920, 'the browser checks and the database use the same limits');
  const doc = fs.readFileSync(path.join(REPO, 'docs/video.md'), 'utf8');
  check(/42 characters/.test(doc) && /17 characters a second/.test(doc) && /25 MB/.test(doc) && /ffmpeg/.test(doc) && /convention/i.test(doc) && /signed/i.test(doc), 'docs/video.md states the thresholds as conventions, the encoding commands and the signed-link choice');
  check(fs.statSync(path.join(REPO, 'scripts/video-encode.sh')).mode & 0o111 && /ffmpeg/.test(fs.readFileSync(path.join(REPO, 'scripts/video-encode.sh'), 'utf8')), 'scripts/video-encode.sh wraps ffmpeg for local use');
  const shipped = spawnSync('git', ['ls-files', 'www'], { cwd: REPO, encoding: 'utf8' }).stdout.split('\n').filter((f) => /\.(mp4|webm|mov|m4v|vtt)$/i.test(f) && !f.startsWith('www/video/lessons/'));   /* the draft lesson clips (docs/lesson-clips.md) are separate */
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'media/manifest.json'), 'utf8'));
  check(shipped.length === 0 && manifest.videos.length === 0, 'no hub clip ships: no video or captions files in www outside the draft lesson clips, the media list is still empty', shipped);
  const keys = (loc) => Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'content', loc, 'strings-video.json'), 'utf8'))).sort().join();
  check(keys('en') === keys('de') && keys('en') === keys('cy'), 'wording in English, German and Welsh with the same keys');
  const appSrc = fs.readFileSync(path.join(ROOT, 'js/app/features/video/index.js'), 'utf8');
  check(!/mediaCache|autoplay\s*=\s*true|\.play\(\)|\bloop\s*=\s*true|track\(/.test(appSrc), 'the app module never starts playback, loops, asks the service worker to keep a clip, or sends events');

  const ok = L.checkCaptions(VTT_OK, 31.5);
  check(ok.ok && ok.summary.cues === 5 && ok.summary.longest_line <= 42 && ok.summary.max_cps < 17, 'good captions pass', ok.errors);
  check(L.transcriptOf(ok.cues) === '[Puppy whines in a crate]\n\nTrainer: Wait for a quiet moment, then calmly let her out.\n\n[Quiet]\n\nShe settles and sleeps.', 'the transcript comes from the captions, by speaker and sound', L.transcriptOf(ok.cues));
  const bad = L.checkCaptions(VTT_BAD, 31.5);
  check(bad.errors.some((e) => /^line_too_long:1:/.test(e)) && bad.errors.some((e) => /^too_fast:1:/.test(e)) && bad.errors.includes('starts_late:5') && bad.errors.some((e) => /^ends_early:20:/.test(e)), 'bad captions: a long line, too fast to read, late start, early end', bad.errors);
  check(!L.parseVtt('1\n00:00.000 --> 00:01.000\nHi').ok && L.parseVtt('1\n00:00.000 --> 00:01.000\nHi').errors[0] === 'not_webvtt', 'a file without the WEBVTT header is refused');
  const gaps = L.checkCaptions('WEBVTT\n\n' + cue('00:00.000', '00:05.000', 'One') + '\n' + cue('00:04.000', '00:06.000', 'Two') + '\n' + cue('00:16.000', '00:22.000', 'Three'), 22);
  check(gaps.errors.includes('overlap:2') && gaps.errors.includes('gap:3:10'), 'overlapping captions and a 10 s gap are refused', gaps.errors);
  const noted = L.checkCaptions('WEBVTT\n\nNOTE made here\n\n' + cue('00:00:00.000', '00:00:10.500', 'One half of the clip') + '\n' + cue('00:00:10.500', '00:00:21.000', 'The other half') + '\n', 21);
  check(noted.ok && noted.cues.length === 2 && noted.cues[1].end === 21, 'notes and hh:mm:ss times are read', noted);
  check(L.checkCaptions('WEBVTT\n\n' + cue('00:00.000', '00:21.000', 'One\nTwo\nThree') + '\n', 21).errors.includes('too_many_lines:1:3'), 'at most two lines a caption');
  const sn = (o) => L.sniffVideo(new Uint8Array(mp4(o)));
  check(JSON.stringify(sn({})) === '{"container":"mp4","video":"h264","audio":"aac","faststart":true}', 'MP4: H.264 and AAC, fast start, from the bytes', sn({}));
  check(sn({ faststart: false }).faststart === false && sn({ video: 'hvc1' }).video === 'hevc' && sn({ audio: null }).audio === null, 'MP4: not fast start, HEVC, no sound');
  const webmHead = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84, ...Buffer.from('webm'), 0, 0, ...Buffer.from('V_VP9'), 0, ...Buffer.from('A_OPUS')]);
  check(JSON.stringify(L.sniffVideo(webmHead)) === '{"container":"webm","video":"vp9","audio":"opus","faststart":true}' && L.sniffVideo(new Uint8Array([1, 2, 3, 4])).container === null, 'WebM: VP9 and Opus; anything else unknown');
  const cv = (o) => L.checkVideo(Object.assign({ type: 'video/mp4', name: 'a.mp4', size: 6e6, sniff: sn({}), duration: 30, width: 720, height: 1280, playable: true }, o));
  check(cv({}).ok && cv({}).mime === 'video/mp4' && cv({}).codecs === 'h264, aac', 'a good clip passes');
  check(cv({ duration: 19 }).errors.includes('too_short:19') && cv({ duration: 61 }).errors.includes('too_long:61') && cv({ duration: 50 }).ok && cv({ duration: 50 }).warnings.includes('long:50'), '20 to 40 s; up to 60 with a warning; outside refused');
  check(cv({ size: 26214401 }).errors.some((e) => /^too_big/.test(e)) && cv({ width: 2160, height: 3840 }).errors.includes('too_large:2160x3840') && cv({ width: 240, height: 320 }).errors.includes('too_small:240x320'), 'size and picture limits');
  check(cv({ type: 'video/quicktime', name: 'a.mov' }).errors.includes('type') && cv({ sniff: sn({ video: 'hvc1' }) }).errors.includes('video_codec:hevc') && cv({ sniff: sn({ faststart: false }) }).errors.includes('not_faststart')
    && cv({ sniff: L.sniffVideo(webmHead) }).errors.includes('container:webm') && cv({ playable: false }).errors.includes('unplayable'), 'other types, HEVC, no fast start, a mismatched container and an unplayable file are refused');
  check(cv({ size: 24e6, duration: 30 }).warnings.some((w) => /^bitrate/.test(w)) && /\[quiet\]/.test(L.explain('gap:3:10')) && ['type', 'not_faststart', 'unplayable', 'empty', 'no_audio', 'no_size', 'not_webvtt'].every((c) => L.explain(c) !== c), 'a high bitrate warns; every code has wording');

  /* ---------- 1. The flag off ---------- */
  let p = await mk({ config: OFF });
  served.length = 0;
  await p.goto(URL);
  await lessonCard(p, 1);
  await p.waitForLoadState('networkidle');
  check(!served.some((u) => /features\/video\//.test(u)) && !served.some((u) => /strings-video/.test(u)), 'flag off: the video module and its wording are not fetched');
  check(await p.evaluate(() => TR.videoExt.card === null && TR.videoExt.html === null && TR.videoExt.wire === null) && await p.locator('.vhub, #dcard video').count() === 0, 'flag off: the lesson card hooks stay empty and the card has no player');
  await p.evaluate(() => TR.go('me')); await p.waitForSelector('#badges');
  check(await p.locator('#vh-me').count() === 0, 'flag off: Me is unchanged');
  await p.context().close();
  p = await mk({ uid: 'u-admin', config: OFF, save: null }); await p.goto(URL + 'admin/#videos'); await p.waitForSelector('.anav');
  check(await p.locator('[data-tab="videos"]').count() === 0 && await p.locator('#vh-list').count() === 0, 'flag off: no Videos tab, even for an admin');
  await p.context().close();
  p = await mk({ uid: 'u-ed', config: OFF, save: null }); await p.goto(URL + 'admin/'); await p.waitForSelector('#denied');
  check(true, 'flag off: a video editor with no admin role gets "No access"');
  await p.context().close();
  check(!DB.calls.some((c) => /^video_/.test(c)) && !DB.storage.length, 'flag off: no video calls at all, no storage calls');

  /* ---------- 2. An editor adds a clip; bad files are refused in the browser ---------- */
  p = await videos('u-ed');
  check(await p.locator('.anav [data-tab]').count() === 1 && /Video staff/.test(await p.innerText('#role')) && /content editor/.test(await p.innerText('#vh-role')), 'an editor with no admin role sees only the Videos tab');
  check(/No clips yet/.test(await p.innerText('#vh-none')), 'it starts empty');
  await p.click('#vh-new summary');
  await p.fill('#vh-n-title', 'The first night');
  check(await p.$eval('#vh-n-card', (s) => s.options.length > 40 && s.options[0].value === 'l1-c1' && [...s.options].some((o) => o.value === 'l5-eyes')), 'the lesson cards come from the lessons file');
  await p.selectOption('#vh-n-card', 'l1-c1');
  await p.check('#vh-n-vet');
  await act(p, '#vh-new button[type="submit"]', { reason: 'New clip for lesson 1' });
  await p.waitForSelector('#vh-open');
  const id1 = DB.clips[0].id;
  check(DB.clips.length === 1 && DB.clips[0].status === 'draft' && DB.clips[0].reviewers_needed.join() === 'behaviourist,vet', 'created as a draft needing a vet and a behaviourist');
  await fakeProbe(p, { duration: 15 });
  await p.setInputFiles('#vh-f-video', { name: 'first-night.mp4', mimeType: 'video/mp4', buffer: mp4({ faststart: false }) });
  await p.setInputFiles('#vh-f-vtt', { name: 'first-night.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT_BAD) });
  await p.click('form[data-form="vh-check"] button[type="submit"]');
  await p.waitForSelector('#vh-errors').catch(async (e) => { console.log((await p.innerText('#vh-open').catch(() => '')).slice(0, 1500), errs); throw e; });
  const errsShown = await p.innerText('#vh-errors');
  check(/at least 20 s/.test(errsShown) && /faststart/.test(errsShown) && /characters \(at most 42\)/.test(errsShown) && /characters a second/.test(errsShown) && await p.locator('[data-act="vh-upload"][disabled]').count() === 1,
    'too short, no fast start, a long line and fast captions: each explained, and Upload stays off', errsShown);
  check(!DB.storage.some((s) => /^POST lesson-videos\//.test(s)), 'nothing was uploaded');
  await shot(p, 'check-refused.png');
  await fakeProbe(p, { duration: 31.5 });
  const clipBytes = mp4();
  await p.setInputFiles('#vh-f-video', { name: 'first-night.mp4', mimeType: 'video/mp4', buffer: clipBytes });
  await p.setInputFiles('#vh-f-vtt', { name: 'first-night.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT_OK) });
  await p.click('form[data-form="vh-check"] button[type="submit"]');
  await until(p, () => /Ready to upload/.test((document.querySelector('#vh-check h5') || {}).innerText || ''));
  check(await p.locator('#vh-errors').count() === 0 && await p.locator('#vh-poster-preview').count() === 1 && /Trainer: Wait for a quiet moment/.test(await p.textContent('#vh-check')), 'good files: ready, with the poster and the transcript shown');
  await act(p, '[data-act="vh-upload"]', { reason: 'First cut' });
  await flashed(p, /uploaded and attached/);
  const objs = Object.entries(DB.objects).map(([k, v]) => k.replace(id1, 'ID') + ' ' + v.type).sort();
  check(objs.join() === 'ID/captions.vtt text/vtt,ID/clip.mp4 video/mp4,ID/poster.jpg image/jpeg' && DB.objects[id1 + '/clip.mp4'].bytes.length === clipBytes.length && /^WEBVTT/.test(DB.objects[id1 + '/captions.vtt'].bytes.toString()), 'three files in the private bucket, with their types', objs);
  check(DB.clips[0].files_at && DB.clips[0].duration_s === 31.5 && DB.clips[0].codecs === 'h264, aac' && /^\[Puppy whines/.test(DB.clips[0].transcript), 'attached with what the browser measured and the transcript');
  await p.waitForSelector('#vh-watch', { timeout: 5000 }).catch(() => {});
  check(await p.locator('#vh-watch video[crossorigin="anonymous"] track[kind="captions"][default]').count() === 1, 'the editor can watch it with captions (signed link)');
  // Details: people appear, so the release; animals, so the welfare check
  await act(p, '[data-act="vh-submit"]', { reason: 'Ready for review' });
  await flashed(p, /Fill in every detail/);
  check(DB.clips[0].status === 'draft', 'not sent without the details');
  await p.fill('#vh-d-alt', 'A puppy whines in a crate at night, then settles; a hand rests on the crate.');
  await p.check('#vh-d-people'); await p.fill('#vh-d-who', 'Trainer (hands and voice), initials CD');
  await p.fill('#vh-d-ref', 'REL-2027-001');
  await act(p, 'form[data-form="vh-details"] button[type="submit"]', { reason: 'Details' });
  await flashed(p, /Details saved/);
  await act(p, '[data-act="vh-submit"]', { reason: 'Ready for review' });
  await flashed(p, /Fill in every detail/);
  check(DB.clips[0].status === 'draft', 'people appear: not sent until the release is on file and the welfare check is confirmed');
  await p.check('#vh-d-consent'); await p.check('#vh-d-welfare'); await p.fill('#vh-d-wnote', 'Filmed by her owner at home; settled, no distress.');
  await act(p, 'form[data-form="vh-details"] button[type="submit"]', { reason: 'Release and welfare' });
  await flashed(p, /Details saved/);
  await act(p, '[data-act="vh-submit"]', { reason: 'Ready for review' });
  await flashed(p, /Sent for review/);
  check(DB.clips[0].status === 'in_review' && await p.locator('#vh-moves [data-act="vh-approve"]').count() === 0, 'in review; an editor has no review buttons');
  await p.setViewportSize({ width: 320, height: 800 });
  check(!(await overflow(p)), 'the Videos tab fits 320 px');
  await shot(p, 'editor-in-review.png');
  await p.context().close();

  /* ---------- 3. Reviews ---------- */
  p = await videos('u-beh');
  check(/behaviourist reviewer \(BN\)/.test(await p.innerText('#vh-role')) && await p.locator('#vh-new').count() === 0, 'a behaviourist reviews and cannot add clips');
  await p.click(`[data-act="vh-open"][data-id="${id1}"]`); await p.waitForSelector('#vh-moves');
  await act(p, '[data-act="vh-change"]', { reason: 'Cut the last two seconds; the puppy yawns repeatedly.' });
  await flashed(p, /Sent back/);
  check(DB.clips[0].status === 'draft' && /yawns/.test(DB.clips[0].note), 'changes asked: back to draft with the note');
  await p.context().close();
  p = await videos('u-ed');
  await p.click(`[data-act="vh-open"][data-id="${id1}"]`); await p.waitForSelector('#vh-note');
  check(/yawns/.test(await p.innerText('#vh-note')), 'the editor sees the note');
  const v0 = DB.clips[0].version;
  await act(p, 'form[data-form="vh-details"] button[type="submit"]', { reason: 'Trimmed as asked' });
  await flashed(p, /Details saved/);
  await act(p, '[data-act="vh-submit"]', { reason: 'Ready again' });
  await flashed(p, /Sent for review/);
  check(DB.clips[0].version > v0, 'a new version');
  await p.context().close();
  for (const [uid, label] of [['u-vet', 'vet'], ['u-beh', 'behaviourist']]) {
    p = await videos(uid);
    await p.click(`[data-act="vh-open"][data-id="${id1}"]`); await p.waitForSelector('#vh-moves');
    check(await p.locator('#vh-watch video track[default]').count() === 1 && /Trainer: Wait/.test(await p.textContent('#vh-transcript')), `the ${label} watches it with captions and the transcript`);
    await act(p, '[data-act="vh-approve"]', { reason: 'Checked: fine for lesson 1.' });
    await flashed(p, /Approved/);
    await p.context().close();
  }
  check(DB.clips[0].status === 'approved', 'approved once both reviewers approved this version');
  check(DB.reviews.filter((r) => r.clip === id1).map((r) => r.initials + ':' + r.decision).join() === 'BN:change,VR:approve,BN:approve', 'reviews recorded with initials and roles');

  /* ---------- 4. The app shows the approved clip ---------- */
  p = await mk();
  served.length = 0;
  await p.goto(URL);
  await lessonCard(p, 1);
  await p.waitForSelector('#dcard .vhub video');
  const pl = await p.$eval('#dcard .vhub video', (v) => ({ auto: v.autoplay || v.hasAttribute('autoplay'), loop: v.loop, pre: v.preload, cors: v.getAttribute('crossorigin'), src: v.currentSrc || v.src, paused: v.paused,
    track: !!v.querySelector('track[kind="captions"][default][srclang="en"]'), label: (v.querySelector('track') || {}).label, desc: document.getElementById(v.getAttribute('aria-describedby')).textContent }));
  check(!pl.auto && !pl.loop && pl.paused && pl.pre === 'metadata' && pl.cors === 'anonymous' && /\/storage\/v1\/object\/sign\/lesson-videos\/.*clip\.mp4\?token=/.test(pl.src) && pl.track && pl.label === 'English' && /hand rests/.test(pl.desc),
    'the card has the clip: signed link, no autoplay or loop, captions on by default, the alt description linked', pl);
  check(DB.calls.includes('video_published') && DB.storage.includes('POST sign/lesson-videos'), 'one listing call and one signing call with the public key');
  await p.click('[data-act="vhtx"]');
  check(await p.$eval('[data-act="vhtx"]', (x) => x.getAttribute('aria-expanded')) === 'true' && /What the video shows/.test(await p.innerText('.vh-tx')) && /Trainer: Wait for a quiet moment/.test(await p.innerText('.vh-tx')), 'the transcript button shows what it shows and the transcript');
  await p.click('[data-act="vhtx"]');
  check(await p.locator('.vh-tx').isHidden(), 'and hides it again');
  await p.setViewportSize({ width: 320, height: 800 });
  check(!(await overflow(p)), 'the card with its clip fits 320 px');
  await shot(p, 'app-card.png');
  await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#vh-me'); await p.waitForSelector('#vh-me');
  await p.uncheck('#vh-me-captions'); await p.check('#vh-me-save');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.video.v1'))).then ? true : JSON.stringify(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.video.v1')))) === '{"captions":false,"saveData":true}', 'Me: the settings are kept on this device');
  check(!/video/.test(await p.evaluate(() => localStorage.getItem('trialrun.v1'))), 'and never in the synced progress');
  await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
  const pl2 = await p.$eval('#dcard .vhub video', (v) => ({ pre: v.preload, def: !!v.querySelector('track[default]'), modes: [...v.textTracks].map((t) => t.mode).join() }));
  check(pl2.pre === 'none' && !pl2.def && pl2.modes === 'disabled' && /Saving data/.test(await p.innerText('#dcard .vhub figcaption')) && /Captions off/.test(await p.innerText('#dcard .vhub figcaption')), 'Save data: nothing loads until play; captions off as chosen', pl2);
  await p.context().close();
  p = await mk({ init: () => { Object.defineProperty(navigator, 'connection', { value: { saveData: true, type: 'wifi', effectiveType: '4g' }, configurable: true }); } });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
  await p.waitForTimeout(400);
  check(await p.$eval('#dcard .vhub video', (v) => v.preload === 'none' && v.paused && !v.autoplay), 'the browser\'s data saver: nothing loads; reduced motion: still never plays by itself');
  await p.context().close();
  // German: the clip's own language when there is one
  DB.clips.push(Object.assign({}, DB.clips[0], { id: uuid(), lang: 'de', title: 'Die erste Nacht', status: 'approved' }));
  const deId = DB.clips[1].id;
  for (const f of ['clip.mp4', 'captions.vtt', 'poster.jpg']) DB.objects[deId + '/' + f] = DB.objects[id1 + '/' + f];
  Object.assign(DB.clips[1], { video_path: deId + '/clip.mp4', captions_path: deId + '/captions.vtt', poster_path: deId + '/poster.jpg' });
  p = await mk({ config: cfg({ videoHub: true, locales: ['en', 'de', 'cy'] }), save: Object.assign({}, DONE, { locale: 'de' }), locale: 'de-DE' });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
  check(await p.$eval('#dcard .vhub video', (v) => v.getAttribute('aria-label') === 'Die erste Nacht' && v.querySelector('track').srclang === 'de' && v.querySelector('track').label === 'Deutsch') && /Abschrift zeigen/.test(await p.innerText('#dcard .vhub')), 'German: the German clip, German captions, German wording');
  await p.context().close();
  DB.clips[1].status = 'withdrawn';
  p = await mk({ config: cfg({ videoHub: true, locales: ['en', 'de', 'cy'] }), save: Object.assign({}, DONE, { locale: 'cy' }), locale: 'cy-GB' });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
  check(await p.$eval('#dcard .vhub video', (v) => v.querySelector('track').srclang === 'en' && v.querySelector('track').label === 'English') && /Dangos y trawsgrifiad/.test(await p.innerText('#dcard .vhub')), 'Welsh with no Welsh clip: the English clip, labelled English captions, Welsh wording');
  await p.context().close();
  // A clip that cannot load
  breakMedia = true;
  p = await mk(); await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
  await p.evaluate(() => { const v = document.querySelector('#dcard .vhub video'); v.preload = 'auto'; v.load(); });
  await until(p, () => !document.querySelector('.vh-err').hidden);
  check(/could not load/.test(await p.innerText('.vh-err')), 'a clip that fails to load says so');
  breakMedia = false;
  await p.context().close();
  // Another course gets none
  p = await mk({ config: cfg({ videoHub: true, rescue: true }), save: Object.assign({}, DONE, { track: 'rescue' }) });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForLoadState('networkidle');
  check(await p.locator('#dcard .vhub').count() === 0, 'the rescue course does not get the puppy course\'s clip');
  await p.context().close();

  /* ---------- 5. Withdraw, then delete ---------- */
  p = await videos('u-ed');
  await p.click(`[data-act="vh-open"][data-id="${id1}"]`); await p.waitForSelector('#vh-moves');
  check(await p.locator('[data-act="vh-delete"]').count() === 0, 'an approved clip cannot be deleted: withdraw it first');
  await act(p, '[data-act="vh-withdraw"]', { reason: 'Advice changed' });
  await flashed(p, /no longer in lessons/);
  await p.context().close();
  p = await mk(); await p.goto(URL); await lessonCard(p, 1); await p.waitForLoadState('networkidle');
  check(await p.locator('#dcard .vhub, #dcard video').count() === 0, 'withdrawn: gone from the lesson card at once');
  await p.context().close();
  p = await videos('u-ed');
  await p.click(`[data-act="vh-open"][data-id="${id1}"]`); await p.waitForSelector('#vh-moves');
  const before = DB.storage.length;
  await act(p, '[data-act="vh-delete"]', { reason: 'Not needed any more', confirm: 'DELETE' });
  await flashed(p, /Deleted, with its files/);
  check(!Object.keys(DB.objects).some((k) => k.startsWith(id1)) && !DB.clips.some((c) => c.id === id1) && DB.audit.some((a) => a.clip === id1 && a.action === 'deleted'), 'deleted: the storage files first, then the clip; its history stays');
  check(DB.storage.slice(before).filter((s) => s === 'DELETE lesson-videos').length === 1, 'one delete call to the storage service');
  await p.context().close();

  /* ---------- 6. A real WebM, end to end (only where ffmpeg is installed) ---------- */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'video-hub-'));
  const ff = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '21',
    '-c:v', 'libvpx-vp9', '-b:v', '150k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', path.join(tmp, 'test-pattern.webm')], { encoding: 'utf8' });
  if (ff.error || ff.status !== 0) console.log('skipped: a real WebM end to end (no ffmpeg here; CI does not need it)');
  else {
    const vtt21 = 'WEBVTT\n\n' + [cue('00:00.000', '00:07.000', '[A test pattern, a steady tone]'), cue('00:07.000', '00:14.000', '[The tone carries on]'), cue('00:14.000', '00:21.000', '[It stops]')].join('\n');
    p = await videos('u-ed');
    await p.click('#vh-new summary'); await p.fill('#vh-n-title', 'Test pattern'); await p.selectOption('#vh-n-card', 'l1-c1');
    await act(p, '#vh-new button[type="submit"]', { reason: 'End-to-end check' }); await p.waitForSelector('#vh-open');
    await p.setInputFiles('#vh-f-video', path.join(tmp, 'test-pattern.webm'));
    await p.setInputFiles('#vh-f-vtt', { name: 'test-pattern.vtt', mimeType: 'text/vtt', buffer: Buffer.from(vtt21) });
    await p.fill('#vh-f-at', '3');
    await p.click('form[data-form="vh-check"] button[type="submit"]');
    await until(p, () => /Ready to upload|Not accepted/.test((document.querySelector('#vh-check h5') || {}).innerText || ''), null, 30000);
    const sum = await p.innerText('#vh-check');
    check(/Ready to upload/.test(sum) && /360×640/.test(sum) && /21\.0 s/.test(sum) && /vp9, opus/.test(sum), 'a real WebM: the browser measures 21 s at 360×640, VP9 and Opus', sum.slice(0, 300));
    await act(p, '[data-act="vh-upload"]', { reason: 'Real file' }); await flashed(p, /uploaded and attached/);
    const c = DB.clips.find((x) => x.title === 'Test pattern');
    check(DB.objects[c.id + '/poster.jpg'].bytes.slice(0, 2).toString('hex') === 'ffd8' && DB.objects[c.id + '/clip.webm'].type === 'video/webm', 'the poster is a JPEG made from a frame; the clip went up as WebM');
    await p.context().close();
    Object.assign(c, { status: 'approved', alt_text: 'A coloured test pattern with a steady tone.' });
    p = await mk(); await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
    await p.evaluate(() => { const v = document.querySelector('#dcard .vhub video'); v.preload = 'auto'; v.load(); });
    await until(p, () => { const v = document.querySelector('#dcard .vhub video'); return v.readyState >= 1 && v.textTracks[0] && v.textTracks[0].cues && v.textTracks[0].cues.length === 3; }, null, 20000).catch(() => {});
    const real = await p.$eval('#dcard .vhub video', (v) => ({ d: Math.round(v.duration), cues: v.textTracks[0].cues ? v.textTracks[0].cues.length : 0, mode: v.textTracks[0].mode, paused: v.paused }));
    check(real.d === 21 && real.cues === 3 && real.mode === 'showing' && real.paused, 'the app loads the real clip and its captions across origins, captions showing, not playing', real);
    await p.context().close();
    DB.clips = DB.clips.filter((x) => x !== c);
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  /* ---------- 7. Others ---------- */
  p = await mk({ uid: 'u-mod', save: null }); await p.goto(URL + 'admin/#videos'); await p.waitForSelector('.anav [data-tab]');
  check(await p.locator('[data-tab="videos"]').count() === 0, 'a moderator without a video role has no Videos tab');
  await p.context().close();
  p = await videos('u-ann');
  check(await p.locator('#denied').count() === 1, 'someone with no role at all: No access');
  await p.context().close();
  check(outside.length === 0, 'nothing left the test server and the stand-ins', outside);

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All video hub checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
