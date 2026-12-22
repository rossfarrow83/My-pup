/* The launch kit (launchKit flag, off by default; docs/launch-kit.md). The database rules are checked in
   supabase/tests/launch_kit_check.sql and the email Worker's route in worker/email/test/launch.test.ts; this suite
   covers join.html, the app and the admin console's Launch tab, with a stand-in for the database's launch functions
   (an in-memory queue that follows 0042's rule). Nothing reaches a real service.
   Covers:
   1. Flag off (the shipped config): join.html sends exactly what it sent before, loads nothing new and keeps nothing;
      the app fetches no launch module, keeps nothing from a campaign link and its share card carries the site's
      address; no Launch tab in the admin console.
   2. join.html with the flag on: the status line (config launchStatus), the countdown before launchAt, the public
      count (nothing under 5), a friend's invite said plainly and removable, campaign tags kept only with consent.
   3. Joining through the stand-in, confirming (double opt-in), the queue card: pending before confirming, the place
      after; a friend who joins with the invite link and confirms moves the person up by the bonus.
   4. Share my place: a PNG drawn in the browser with alt text, a first name only, the invite link; the share sheet
      with the picture where there is one, otherwise a download and Copy.
   5. Campaign tags: with usage statistics consent they are kept and sent (campaign_consent "analytics"); without it,
      not kept, and sent only if the optional box is ticked ("form").
   6. launchAt: "Start now" replaces "Join the waitlist" when the countdown reaches it, and at once after it.
   7. The app: campaign_arrived once, the share card carries the invite link with a note while the waitlist is open,
      launch_invite_shared when shared; from launchAt on, the site's address again.
   8. The admin console's Launch tab: totals, sources and campaigns with "fewer than 5", the leaderboard by code only,
      the daily table, the assumption label, and changing the rule with a reason.
   9. 320 px, light and dark, keyboard.
   Run with: NODE_PATH=$(npm root -g) node tests/launch-kit.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SUPA = 'https://proj.supabase.co';
const WITH_SUPA = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-launch.json'), 'utf8'));
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).name;
const HOSTED = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).siteUrl;   /* the hosted site address (npm run rebrand may change it) */
const KEY = 'trialrun.launch.v1';
const T0 = '2026-03-01T10:00:00Z';
const LAUNCH = '2026-03-03T09:00:00Z';   // two days (less an hour) after T0
const CONSENTED = { 'trialrun.analytics.v1': { version: 'analytics-1', granted: true, id: 'a1b2c3d4e5f60718', at: 1 } };
const PUP = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'sco', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, name: 'Sam Example' };

/* ---------- The stand-in database: 0042's queue in memory ---------- */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Me is in sections (meGroups, on as shipped): open the section that holds the share card before using it.
async function openShare(p) {
  await p.evaluate(() => { for (const b of document.querySelectorAll('[aria-expanded="false"]')) { const id = b.getAttribute('aria-controls'); const body = id && document.getElementById(id); if (body && body.querySelector('#share')) b.click(); } });
  await p.waitForTimeout(300);
}

function makeDb() {
  const D = { rows: [], bonus: 5, cap: 10, placeholder: true, calls: [], n: 0 };
  const code = () => { let s = ''; D.n++; for (let i = 0; i < 10; i++) s += ALPHA[(D.n * 7 + i * 13 + i * D.n) % ALPHA.length]; return s; };
  const key = () => 'k'.repeat(30) + String(++D.n).padStart(12, '0');
  D.add = (o) => { const r = Object.assign({ code: code(), keys: [key()], confirmed: false, by: null, token: 'tok' + (D.n + 1) }, o); D.rows.push(r); return r; };
  D.queue = () => {
    const c = D.rows.filter((r) => r.confirmed);
    const score = c.map((r, i) => {
      const refs = c.filter((f) => f.by === r.code && f.email !== r.email).length;
      return { r, refs, score: i + 1 - D.bonus * Math.min(refs, D.cap), i };
    }).sort((a, b) => a.score - b.score || a.i - b.i);
    score.forEach((x, i) => { x.place = i + 1; });
    return score;
  };
  D.rpc = (name, a) => {
    D.calls.push({ name, a });
    if (name === 'launch_join') {
      const p = a.p || {};
      if (!/@/.test(p.email || '')) return { status: 400, body: { message: 'invalid_email' } };
      const inv = D.rows.find((r) => r.code === p.invite);
      const r = D.add({ email: String(p.email).trim().toLowerCase(), by: inv && inv.email !== String(p.email).trim().toLowerCase() ? inv.code : null, campaign: p.campaign_consent ? p.campaign : null });
      return { body: { code: r.code, key: r.keys[0] } };
    }
    if (name === 'launch_confirm') {
      const r = D.rows.find((x) => x.token === a.p_token);
      if (!r) return { body: { ok: false } };
      r.confirmed = true; const k = key(); r.keys.push(k);
      return { body: { ok: true, code: r.code, key: k } };
    }
    if (name === 'launch_status') {
      const r = D.rows.find((x) => x.keys.includes(a.p_key));
      if (!r) return { body: null };
      const q = D.queue(), me = q.find((x) => x.r === r), total = q.length;
      return { body: { state: r.confirmed ? 'confirmed' : 'pending', position: me && total >= 5 ? me.place : null, total: total >= 5 ? total : null, referrals: me ? me.refs : 0, bonus: D.bonus, cap: D.cap, placeholder: D.placeholder } };
    }
    if (name === 'launch_public_count') { const n = D.rows.filter((r) => r.confirmed).length; return { body: n >= 5 ? n - (n % 5) : null }; }
    if (name === 'confirm_waitlist') return { body: true };
    return { status: 404, body: { message: 'not here' } };
  };
  return D;
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

  /* A page: config.js with these flags and settings; the database stand-in on /rest/v1/rpc and /rest/v1/waitlist. */
  const mk = async ({ flags = { launchKit: true }, set = {}, db = makeDb(), seed = null, save = null, time = T0, width = 390, dark = false, reduce = false, share = null, perms = [] } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', reducedMotion: reduce ? 'reduce' : 'no-preference', acceptDownloads: true, permissions: perms });
    if (seed) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); } }, seed);
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('saved')) { sessionStorage.setItem('saved', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* What the app sends as usage events (before js/telemetry.js filters them by consent). */
    await ctx.addInitScript(() => {
      window.__ev = []; let tel;
      Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => tel, set: (v) => { const t0 = v.track; v.track = function (n, pr) { window.__ev.push([n, pr]); return t0.apply(this, arguments); }; tel = v; } });
    });
    /* A phone with a share sheet that takes pictures. */
    if (share) await ctx.addInitScript(() => { window.__shared = []; navigator.canShare = () => true; navigator.share = (d) => { window.__shared.push({ files: (d.files || []).map((f) => [f.name, f.type, f.size]), url: d.url, text: d.text }); return Promise.resolve(); }; });
    const extra = `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, { sim2: false }, ${JSON.stringify(flags)});\nObject.assign(window.TR_CONFIG, ${JSON.stringify(set)});`;
    const outside = [], asked = [];
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost[:/])/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: WITH_SUPA + extra }));
    await ctx.route(SUPA + '/rest/v1/**', (r) => {
      const u = r.request().url(), body = JSON.parse(r.request().postData() || '{}');
      if (/\/rest\/v1\/waitlist/.test(u)) { db.calls.push({ name: 'waitlist', a: body }); return r.fulfill({ status: 201, body: '' }); }
      const out = db.rpc(u.split('/rpc/')[1], body);
      r.fulfill({ status: out.status || 200, contentType: 'application/json', body: JSON.stringify(out.body === undefined ? null : out.body) });
    });
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    await p.clock.install({ time: new Date(time) });
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    Object.assign(p, { asked, outside, db });
    return p;
  };
  const settle = (p, ms = 250) => p.waitForTimeout(ms);
  const text = (p, sel) => p.locator(sel).first().innerText().catch(() => '');
  const store = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);
  const ready = (p) => p.waitForFunction(() => document.documentElement.getAttribute('data-launch') === 'ready', null, { timeout: 10000 });
  const fillJoin = async (p, email = 'rosie@example.test') => {
    await p.fill('#email', email); await p.fill('#first_name', 'Rosie');
    await p.selectOption('#nation', 'sco'); await p.check('input[name="plans_when"][value="1_3_months"]'); await p.check('#adult');
  };
  const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k === 'brand' ? BRAND : k in v ? v[k] : m));
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  const evs = (p, n) => p.evaluate((n) => window.__ev.filter(([x]) => x === n).map(([, pr]) => pr), n);
  /* Five confirmed people ahead, so places are shown (counts under 5 never are). */
  const crowd = (db, n = 5) => { for (let i = 0; i < n; i++) db.add({ email: `p${i}@example.test`, confirmed: true }); };

  /* ---------- 1. Flag off ---------- */
  {
    const p = await mk({ flags: {}, set: { launchAt: LAUNCH, launchStatus: 'Sign-ups are slow just now.' } });
    await p.goto(URL + 'join.html?invite=ABCDEFGHJK&utm_source=insta&utm_campaign=wk1');
    await settle(p, 500);
    check(await p.evaluate(() => window.TR_CONFIG.flags.launchKit === false && !window.TRLaunchJoin), 'join.html: the flag is off by default and the launch module is not there');
    check(!p.asked.some((u) => /launch/.test(u)), 'join.html: nothing for the launch kit is fetched', p.asked.filter((u) => /launch/.test(u)));
    check(await p.locator('[id^="lk-"]').count() === 0 && (await text(p, 'h1')) === 'Join the waitlist', 'no status line, countdown, count or invite note; the heading as before');
    await fillJoin(p); await p.click('#submit'); await p.waitForSelector('#done', { state: 'visible' });
    const sent = p.db.calls.filter((c) => c.name === 'waitlist');
    check(sent.length === 1 && Object.keys(sent[0].a).sort().join(',') === 'consent_wording,email,first_name,marketing_consent,nation,plans_when', 'the sign-up goes to the waitlist table exactly as before', p.db.calls);
    check(await store(p) === null, 'nothing is kept on the device');
    await p.context().close();
  }
  {
    const p = await mk({ flags: {}, save: PUP, seed: CONSENTED });
    await p.goto(URL + '?utm_source=insta&invite=ABCDEFGHJK#me'); await settle(p, 800);
    check(!p.asked.some((u) => /features\/launch|strings-launch/.test(u)), 'the app: no launch module or wording is fetched');
    check(await store(p) === null && (await evs(p, 'campaign_arrived')).length === 0, 'the app: nothing kept from a campaign link and no campaign event');
    check(await p.locator('#lk-share-note').count() === 0, 'the app: the share card is as before');
    await p.context().close();
  }

  /* ---------- 2. join.html with the flag on: status, countdown, count, invite note ---------- */
  {
    const db = makeDb(); crowd(db, 12);
    const inviter = db.add({ email: 'ina@example.test', confirmed: true });
    const p = await mk({ db, set: { launchAt: LAUNCH, launchStatus: 'Confirmation emails are running late (test).' } });
    await p.goto(URL + `join.html?invite=${inviter.code}&utm_source=insta&utm_campaign=wk1`);
    await ready(p); await settle(p, 300);
    check(await p.evaluate(() => location.search === ''), 'the invite code and campaign tags are taken out of the address bar');
    check(await p.locator('#lk-status[role="status"]').count() === 1 && (await text(p, '#lk-status')).includes('Confirmation emails are running late (test).'), 'the status line shows config launchStatus');
    check(await p.locator('#lk-left[role="timer"]').count() === 1 && (await text(p, '#lk-left')) === fill(EN['launch.opens_in'], { time: '1 day and 23 hours' }), 'a countdown to launchAt', await text(p, '#lk-left'));
    check((await text(p, '#lk-when')).includes('3 Mar 2026, 09:00'), 'with the date in words', await text(p, '#lk-when'));
    check((await text(p, '#lk-count')) === fill(EN['launch.public_count'], { count: '10' }), 'the public count, rounded down to 5', await text(p, '#lk-count'));
    check((await text(p, '#lk-invited')).includes(EN['launch.invited']), 'the friend\'s invite is said plainly');
    const st = await store(p);
    check(st && st.invite === inviter.code && !st.tags, 'the invite is kept; the campaign tags are not (no usage statistics consent)', st);
    check(await p.locator('#lk-campaign').count() === 1 && !(await p.locator('#lk-campaign').isChecked()), 'the optional campaign box is there and not ticked');
    check((await text(p, 'label[for="lk-campaign"]')).includes('insta / wk1'), 'it names the tag it would record');
    /* keyboard: Join without the invite */
    await p.focus('#lk-invite-remove'); await p.keyboard.press('Enter'); await settle(p);
    check((await store(p) || {}).invite === undefined && await p.evaluate(() => document.activeElement && document.activeElement.id === 'lk-invite-gone'), 'the invite can be removed from the keyboard, and focus moves to the message');
    await p.context().close();
  }
  {
    const db = makeDb(); crowd(db, 3);
    const p = await mk({ db });
    await p.goto(URL + 'join.html'); await ready(p); await settle(p, 300);
    check(await p.locator('#lk-count, #lk-countdown, #lk-status, #lk-invited, #lk-campaign').count() === 0, 'no count under 5, and no countdown, status or invite without settings');
    check((await text(p, 'h1')) === 'Join the waitlist', 'without launchAt the page says Join the waitlist');
    await p.context().close();
  }

  /* ---------- 3. Join, confirm, the queue, and a referral moving it ---------- */
  const db = makeDb(); crowd(db, 6);
  let amy, amyCode;
  {
    const p = await mk({ db, flags: { launchKit: true, emails: true }, set: { launchAt: LAUNCH } });
    await p.goto(URL + 'join.html?utm_source=insta'); await ready(p);
    await fillJoin(p, 'amy@example.test'); await p.click('#submit');
    await p.waitForSelector('#lk-queue'); await settle(p, 300);
    const j = db.calls.find((c) => c.name === 'launch_join');
    check(j && j.a.p.launch === true && j.a.p.email === 'amy@example.test' && !('campaign' in j.a.p) && !('invite' in j.a.p), 'joining goes to launch_join, without campaign tags (no consent, box not ticked)', j && j.a);
    amy = db.rows.find((r) => r.email === 'amy@example.test'); amyCode = amy.code;
    const st = await store(p);
    check(st && st.own && st.own.code === amyCode && /^[A-Za-z0-9_-]{40,64}$/.test(st.own.key) && !st.tags, 'the device keeps the person\'s own code and status key, and no tags', st);
    check((await text(p, '#lk-place')) === EN['launch.queue_pending'], 'before confirming: the place counts once confirmed', await text(p, '#lk-place'));
    check(await p.inputValue('#lk-link') === `${HOSTED}join.html?invite=${amyCode}`, 'the invite link carries the opaque code only', await p.inputValue('#lk-link'));
    check(!/amy|example/i.test((await p.inputValue('#lk-link')).replace(HOSTED, '')), 'no personal data in the link');   /* the site address may itself say "example" (tests/rebrand.test.mjs) */
    check((await text(p, '#lk-rule')).includes(fill(EN['launch.queue_rule'], { bonus: 5, cap: 10 })) && (await text(p, '#lk-draft')) === EN['launch.queue_rule_draft'], 'the rule is shown, marked not final while the settings are placeholders');
    await p.context().close();
  }
  {
    /* The confirmation link, on the same phone (the stand-in's token for Amy) */
    const p = await mk({ db, flags: { launchKit: true, emails: true }, set: { launchAt: LAUNCH } });
    await p.goto(URL + 'join.html'); await ready(p);
    const own = { own: { code: amyCode, key: amy.keys[0], at: Date.parse(T0) } };
    await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, own]);
    await p.goto(URL + `join.html?confirm=${amy.token}`); await ready(p);
    await p.click('#confirm-btn'); await p.waitForSelector('#lk-queue'); await settle(p, 400);
    check(db.calls.some((c) => c.name === 'launch_confirm' && c.a.p_token === amy.token) && (await text(p, '#confirm-h')) === 'Thank you, you are confirmed', 'confirming goes through launch_confirm and says so');
    check((await text(p, '#lk-place')) === fill(EN['launch.queue_place'], { position: 7, total: 7 }), 'after confirming: number 7 of 7', await text(p, '#lk-place'));
    check((await store(p)).own.key === amy.keys[1], 'the new status key from confirming is kept');
    /* A friend joins with Amy's link and confirms; Amy refreshes */
    const f = await mk({ db, flags: { launchKit: true, emails: true }, set: { launchAt: LAUNCH } });
    await f.goto(URL + `join.html?invite=${amyCode}`); await ready(f);
    await fillJoin(f, 'fred@example.test'); await f.click('#submit'); await f.waitForSelector('#lk-queue');
    const fj = db.calls.filter((c) => c.name === 'launch_join').pop();
    check(fj.a.p.invite === amyCode, 'the friend\'s sign-up carries the invite code');
    check(!(await store(f)).invite, 'the friend\'s device drops the used invite');
    await p.click('#lk-refresh'); await settle(p, 300);
    check((await text(p, '#lk-place')) === fill(EN['launch.queue_place'], { position: 7, total: 7 }), 'an unconfirmed friend does not count');
    db.rows.find((r) => r.email === 'fred@example.test').confirmed = true;
    await p.click('#lk-refresh'); await settle(p, 300);
    /* 7 - 5 = 2, level with the person who joined second, who stays ahead (0042: ties go to the earlier join) */
    check((await text(p, '#lk-place')) === fill(EN['launch.queue_place'], { position: 3, total: 8 }), 'a confirmed friend moves Amy up by the bonus: from 7 to 3 (score 2, behind the earlier joiner on 2)', await text(p, '#lk-place'));
    check((await text(p, '#lk-friends')).includes('1'), 'and says one friend has joined', await text(p, '#lk-friends'));
    await f.context().close();

    /* ---------- 4. Share my place (no share sheet: download and copy) ---------- */
    await p.fill('#lk-name', 'Amy Example-Smith 07700');
    await p.click('#lk-make'); await p.waitForSelector('#lk-card-img'); await settle(p, 300);
    const img = await p.evaluate(() => { const i = document.getElementById('lk-card-img'); return { alt: i.alt, w: i.naturalWidth, h: i.naturalHeight, png: /^data:image\/png/.test(i.src) }; });
    const line = fill(EN['launch.card_place_named'], { name: 'Amy', position: 3 });
    check(img.w === 1080 && img.h === 1080 && img.png, 'the picture is a 1080 px PNG made in the browser', img);
    check(img.alt === fill(EN['launch.card_alt'], { text: line, cta: EN['launch.card_cta'], link: `${HOSTED}join.html?invite=${amyCode}` }), 'its alt text says what it shows, with the first name only', img.alt);
    check(!/Example|Smith|07700|amy@/.test(img.alt.split(BRAND).join('').split(HOSTED).join('')), 'nothing but the first name the person typed');
    check(await p.locator('a#lk-card-dl[download]').count() === 1, 'without a share sheet: a download');
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.click('#lk-copy'); await settle(p);
    check(await p.evaluate(() => navigator.clipboard.readText()) === `${HOSTED}join.html?invite=${amyCode}` && (await text(p, '#lk-copy-st')) === EN['launch.copied'], 'Copy puts the invite link on the clipboard');
    /* returning: the place first, the form behind "Join with a different email" */
    await p.goto(URL + 'join.html'); await ready(p); await settle(p, 300);
    check(await p.locator('#lk-queue').count() === 1 && await p.locator('#join').isHidden() && await p.locator('#lk-other').count() === 1, 'coming back on the same phone: the place first, the form put away');
    await p.click('#lk-other');
    check(await p.locator('#join').isVisible() && await p.evaluate(() => document.activeElement.id === 'email'), '"Join with a different email" brings the form back with focus');
    await p.context().close();
  }
  {
    /* A phone with a share sheet that takes pictures */
    const p = await mk({ db, share: true, set: { launchAt: LAUNCH }, seed: { [KEY]: { own: { code: amyCode, key: amy.keys[1], at: 1 } } } });
    await p.goto(URL + 'join.html'); await ready(p); await settle(p, 300);
    await p.click('#lk-make'); await p.waitForSelector('#lk-card-share');
    await p.click('#lk-card-share'); await settle(p);
    const sh = await p.evaluate(() => window.__shared);
    check(sh.length === 1 && sh[0].files[0][1] === 'image/png' && sh[0].files[0][2] > 1000 && sh[0].url === `${HOSTED}join.html?invite=${amyCode}`, 'with a share sheet: the picture and the invite link go to it', sh);
    check((await text(p, '#lk-card-st')) === EN['launch.shared'] && (await p.getAttribute('#lk-card-img', 'alt')).startsWith('A picture to share: ' + fill(EN['launch.card_place'], { position: 3 })), 'it says it was shared; without a name the card has none', await p.getAttribute('#lk-card-img', 'alt'));
    await p.context().close();
  }

  /* ---------- 5. Campaign tags only with consent ---------- */
  {
    const d = makeDb();
    const p = await mk({ db: d, seed: CONSENTED });
    await p.goto(URL + 'join.html?utm_source=Insta&utm_medium=reel&utm_campaign=week-1&utm_content=a%20b'); await ready(p);
    check(await p.locator('#lk-campaign').count() === 0, 'with usage statistics consent, no box is needed');
    const st = await store(p);
    check(st && st.tags && st.tags.source === 'insta' && st.tags.content === 'a_b', 'with consent, the cleaned tags are kept on the device', st);
    await fillJoin(p, 'cat@example.test'); await p.click('#submit'); await p.waitForSelector('#lk-queue');
    const j = d.calls.find((c) => c.name === 'launch_join');
    check(j.a.p.campaign_consent === 'analytics' && j.a.p.campaign.campaign === 'week-1' && j.a.p.campaign.medium === 'reel', 'and sent with the sign-up as consented by usage statistics', j.a.p);
    await p.context().close();
  }
  {
    const d = makeDb();
    const p = await mk({ db: d });
    await p.goto(URL + 'join.html?utm_source=insta'); await ready(p);
    await fillJoin(p, 'dan@example.test'); await p.check('#lk-campaign'); await p.click('#submit'); await p.waitForSelector('#lk-queue');
    const j = d.calls.find((c) => c.name === 'launch_join');
    check(j.a.p.campaign_consent === 'form' && j.a.p.campaign.source === 'insta', 'without it, the tags go only when the box is ticked', j.a.p);
    check(!(await store(p)).tags, 'and are still not kept on the device');
    await p.context().close();
  }
  {
    /* through the email Worker (waitlistUrl, with Turnstile) */
    const d = makeDb(), WL = 'https://email.example.test/forms/waitlist';
    const p = await mk({ db: d, set: { waitlistUrl: WL, turnstileSiteKey: '1x00000000000000000000AA' } });
    const sent = [];
    await p.route('https://challenges.cloudflare.com/**', (r) => { const onload = new (require('url').URL)(r.request().url()).searchParams.get('onload'); r.fulfill({ contentType: 'text/javascript', body: `window.turnstile = { render: function (s, o) { window.__ts = o; return 'w1'; }, reset: function () {} }; window[${JSON.stringify(onload)}]();` }); });
    await p.route(WL, (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' } }); sent.push(JSON.parse(r.request().postData())); r.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, code: 'QWERTYUP23', key: 'w'.repeat(43) }) }); });
    await p.goto(URL + 'join.html'); await ready(p); await p.waitForFunction(() => !!window.__ts);
    await p.evaluate(() => window.__ts.callback('tok-1'));
    await fillJoin(p, 'eve@example.test'); await p.click('#submit'); await p.waitForSelector('#lk-queue');
    check(sent.length === 1 && sent[0].launch === true && sent[0].turnstile_token === 'tok-1' && !d.calls.some((c) => c.name === 'launch_join'), 'with waitlistUrl, the sign-up goes through the email Worker with its Turnstile token', sent);
    check((await store(p)).own.code === 'QWERTYUP23', 'and the Worker\'s code is kept');
    await p.context().close();
  }

  /* ---------- 6. launchAt: the switch to Start now ---------- */
  {
    const p = await mk({ set: { launchAt: '2026-03-01T10:01:30Z' } });
    await p.goto(URL + 'join.html'); await ready(p);
    check((await text(p, '#lk-left')) === fill(EN['launch.opens_in'], { time: '2 minutes' }), 'a countdown in minutes', await text(p, '#lk-left'));
    await p.clock.runFor(100000); await settle(p);
    check((await text(p, 'h1')) === EN['launch.start_title'] && await p.locator('#join').isHidden() && await p.locator('#lk-countdown').count() === 0, 'at launchAt the page switches to Start now by itself');
    check(await p.getAttribute('#lk-start', 'href') === './' && await p.title() === fill(EN['launch.start_doc_title']), 'with a Start now link to the app and the page title changed');
    await p.context().close();
  }
  {
    const p = await mk({ set: { launchAt: '2026-02-28T09:00:00Z' }, seed: { [KEY]: { own: { code: 'QWERTYUP23', key: 'w'.repeat(43), at: 1 } } } });
    await p.goto(URL + 'join.html'); await ready(p); await settle(p, 300);
    check((await text(p, 'h1')) === EN['launch.start_title'] && await p.locator('#lk-queue').count() === 0 && await p.locator('#lk-countdown').count() === 0 && await p.locator('#join').isHidden(), 'after launchAt: Start now at once, no queue, no countdown');
    await p.context().close();
  }

  /* ---------- 7. The app ---------- */
  {
    const p = await mk({ save: PUP, seed: CONSENTED, set: { launchAt: LAUNCH } });
    await p.goto(URL + '?utm_source=tiktok&utm_campaign=w2&invite=ABCDEFGHJK#me'); await settle(p, 1200);
    const ev = await evs(p, 'campaign_arrived');
    check(ev.length === 1 && ev[0].source === 'tiktok' && ev[0].campaign === 'w2' && ev[0].invite === true && !JSON.stringify(ev[0]).includes('ABCDEFGHJK'), 'campaign_arrived once, with the tags and whether an invite came (never its code)', ev);
    check(await p.evaluate(() => !/utm_|invite/.test(location.href)), 'the tags are taken out of the address bar');
    const st = await store(p);
    check(st && st.tags && st.tags.source === 'tiktok' && st.invite === 'ABCDEFGHJK', 'with consent, the tags and the invite are kept', st);
    check(await p.locator('#lk-share-note').count() === 0, 'no invite note on the share card before joining');
    await p.context().close();
  }
  {
    const p = await mk({ save: PUP });
    await p.goto(URL + '?utm_source=tiktok#me'); await settle(p, 1200);
    check(!((await store(p)) || {}).tags, 'without consent, the tags are not kept');
    check(await p.evaluate(() => TRTelemetry.consent() === 'unset'), 'and the event waits for an answer (js/telemetry.js holds it in memory only)');
    await p.context().close();
  }
  {
    const p = await mk({ save: PUP, seed: Object.assign({ [KEY]: { own: { code: 'QWERTYUP23', key: 'w'.repeat(43), at: 1 } } }, CONSENTED), set: { launchAt: LAUNCH }, perms: ['clipboard-read', 'clipboard-write'] });
    await p.goto(URL + '#me'); await settle(p, 1200);
    await openShare(p);
    check((await text(p, '#lk-share-note')) === EN['launch.share_note'], 'having joined: the share card says it carries the invite link');
    await p.click('#share [data-act="share"]'); await p.waitForSelector('#share-copy');
    await p.click('#share-copy'); await settle(p);
    check(await p.evaluate(() => navigator.clipboard.readText()) === `${HOSTED}join.html?invite=QWERTYUP23`, 'the share card\'s link is the invite link');
    const sh = await evs(p, 'launch_invite_shared');
    check(sh.length === 1 && sh[0].method === 'link', 'launch_invite_shared with how, never the link', sh);
    await p.context().close();
  }
  {
    const p = await mk({ save: PUP, seed: { [KEY]: { own: { code: 'QWERTYUP23', key: 'w'.repeat(43), at: 1 } } }, set: { launchAt: '2026-02-01T09:00:00Z' }, perms: ['clipboard-read', 'clipboard-write'] });
    await p.goto(URL + '#me'); await settle(p, 1200);
    await openShare(p);
    await p.click('#share [data-act="share"]'); await p.waitForSelector('#share-copy');
    await p.click('#share-copy'); await settle(p);
    check(await p.locator('#lk-share-note').count() === 0 && await p.evaluate(() => navigator.clipboard.readText()) === HOSTED, 'from launchAt on, the share card carries the site\'s address again');
    await p.context().close();
  }

  /* ---------- 8. The admin console's Launch tab ---------- */
  const ADMIN = [];
  const STUB = `(function () { var u = { id: 'u-admin', email: 'admin@example.test' }; var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
    window.TRCloud = { enabled: true, init: function () { return okP({ user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; }, signIn: function () { return okP(); }, signOut: function () { u = null; return okP(); },
      accessToken: function () { return u ? okP({ token: 'tok-admin' }) : Promise.resolve({ ok: false }); } }; })();`;
  const OVERVIEW = { settings: { referral_bonus: 5, referral_cap: 10, anon_hourly_limit: 300, placeholder: true, updated_at: '2026-02-20T10:00:00Z' },
    rows: 1240, people: 1200, confirmed: 950, referred: 310, tagged: 400,
    sources: [{ source: 'instagram', people: 220 }, { source: 'tiktok', people: 176 }, { source: 'other', people: null }],
    campaigns: [{ campaign: 'instagram / week-1', people: 120 }, { campaign: 'tiktok / week-2', people: null }],
    leaderboard: [{ code: 'QWERTYUP23', referrals: 9, place: 1 }, { code: 'ABCDEFGHJK', referrals: 6, place: 2 }],
    daily: [{ day: '2026-02-28', joined: 120, confirmed: 96 }, { day: '2026-03-01', joined: 3, confirmed: null }] };
  const adminPage = async (flags, width = 1280, dark = false) => {
    const p = await mk({ flags, width, dark });
    await p.context().route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await p.context().unroute(SUPA + '/rest/v1/**');
    await p.context().route(SUPA + '/rest/v1/rpc/*', (r) => {
      const name = r.request().url().split('/rpc/')[1], a = JSON.parse(r.request().postData() || '{}'); ADMIN.push([name, a]);
      const body = name === 'my_admin_role' ? 'admin' : name === 'admin_dashboard' ? { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} }
        : name === 'admin_launch_overview' ? OVERVIEW : name === 'admin_launch_settings' ? { ok: true } : [];
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    return p;
  };
  {
    const p = await adminPage({ launchKit: true });
    await p.goto(URL + 'admin/#launch');
    await p.waitForSelector('#lk-totals', { timeout: 10000 }).catch(() => {});
    check(await p.locator('[data-tab="launch"]').count() === 1 && ADMIN.some(([n]) => n === 'admin_launch_overview'), 'admins get a Launch tab');
    check((await text(p, '#lk-confirmed')) === '950' && (await text(p, '#lk-rows')) === '1,240', 'totals: sign-ups and confirmed');
    check(/other\s+fewer than 5/.test(await text(p, '#lk-source-table')) && /instagram\s+220/.test(await text(p, '#lk-source-table')), 'sources from consented tags, small counts as "fewer than 5"', await text(p, '#lk-source-table'));
    check(/tiktok \/ week-2\s+fewer than 5/.test(await text(p, '#lk-campaign-table')), 'campaigns likewise');
    const board = await text(p, '#lk-board-table');
    check(/QWERTYUP23\s+9\s+1/.test(board) && !/@/.test(board), 'the leaderboard by code only', board);
    check(/2026-03-01\s+3\s+fewer than 5/.test(await text(p, '#lk-daily-table')), 'the daily table', await text(p, '#lk-daily-table'));
    check(await p.locator('#lk-daily canvas, #lk-daily svg').count() === 0 && await p.locator('#lk-daily-table').count() === 1, 'a table, no chart');
    check((await text(p, '#lk-assumption')).startsWith('Assumption'), 'the rule is labelled an assumption until saved');
    check(!(await overflow(p)), 'no sideways scrolling at 1280 px');
    await p.click('[data-act="lk-settings"]'); await p.waitForSelector('#dlg-bonus');
    await p.fill('#dlg-bonus', '3'); await p.fill('#dlg-cap', '20'); await p.fill('#dlg-hourly', '600');
    check(await p.locator('#dlg-ok').isDisabled(), 'saving needs a reason');
    await p.fill('#dlg-reason', 'Owner decision (test)'); await p.click('#dlg-ok'); await settle(p, 400);
    const s = ADMIN.filter(([n]) => n === 'admin_launch_settings').pop();
    check(s && s[1].p_bonus === 3 && s[1].p_cap === 20 && s[1].p_hourly === 600 && s[1].p_reason === 'Owner decision (test)', 'the rule and limit are saved with the reason', s && s[1]);
    await p.context().close();
  }
  for (const dark of [false, true]) {
    const p = await adminPage({ launchKit: true }, 320, dark);
    await p.goto(URL + 'admin/#launch'); await p.waitForSelector('#lk-totals', { timeout: 10000 }).catch(() => {});
    check(!(await overflow(p)), `the Launch tab at 320 px, ${dark ? 'dark' : 'light'}: no sideways scrolling`);
    await p.context().close();
  }
  {
    ADMIN.length = 0;
    const p = await adminPage({});
    await p.goto(URL + 'admin/#launch'); await settle(p, 1500);
    check(await p.locator('[data-tab="launch"]').count() === 0 && !ADMIN.some(([n]) => /launch/.test(n)) && !p.asked.some((u) => /admin\/launch\.js|js\/admin\/launch/.test(u)), 'with the flag off, no Launch tab, no call and no module');
    await p.context().close();
  }

  /* ---------- 9. 320 px, light and dark, reduced motion, keyboard ---------- */
  for (const dark of [false, true]) {
    const d = makeDb(); crowd(d, 6);
    const r = d.add({ email: 'kay@example.test', confirmed: true });
    const p = await mk({ db: d, width: 320, dark, reduce: true, set: { launchAt: LAUNCH, launchStatus: 'A long status line for the test, about the confirmation emails running late this morning.' }, seed: { [KEY]: { own: { code: r.code, key: r.keys[0], at: 1 } } } });
    await p.goto(URL + 'join.html'); await ready(p); await settle(p, 400);
    /* keyboard: Tab to "Make the picture" and press Enter */
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) { await p.keyboard.press('Tab'); reached = await p.evaluate(() => document.activeElement && document.activeElement.id === 'lk-make'); }
    check(reached, `${dark ? 'dark' : 'light'}: "Make the picture" can be reached with Tab`);
    await p.keyboard.press('Enter'); await p.waitForSelector('#lk-card-img');
    const ring = await p.evaluate(() => { const e = document.getElementById('lk-make'); e.focus(); const s = getComputedStyle(e); return s.outlineStyle !== 'none' || s.boxShadow !== 'none'; });
    check(ring, `${dark ? 'dark' : 'light'}: focus is visible`);
    check(!(await overflow(p)), `${dark ? 'dark' : 'light'}: join.html at 320 px with the status line, countdown, queue and picture, no sideways scrolling`);
    const img = await p.evaluate(() => { const r = document.getElementById('lk-card-img').getBoundingClientRect(); return r.width; });
    check(img <= 320 && img > 200, 'the picture fits the screen', img);
    await p.context().close();
  }

  /* ---------- Wording in German and Welsh ---------- */
  for (const l of ['de', 'cy']) {
    const o = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${l}/strings-launch.json`), 'utf8'));
    check(Object.keys(o).sort().join() === Object.keys(EN).sort().join(), `${l}: the launch wording has every key`);
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('launch-kit: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
