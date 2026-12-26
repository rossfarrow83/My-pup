/* Research data (features/research, the research flag, off by default; docs/research-data.md). The database rules are
   checked in supabase/tests/research_check.sql; this suite covers the app and the admin console's Research data tab,
   with stand-ins for accounts and the database functions. Nothing reaches a real service, and no partner is named.
   Covers:
   1. Flag off (the shipped config): no card in Me, no screen, no offer after a check-in, no module, wording or stored
      key; Me as before; no Research data tab in the admin console.
   2. On, without an account: the Me card says it needs an account; the screen explains everything (what for, no partner
      yet, what would and would never be shared, protection, who, stopping and that past copies cannot be recalled,
      separate from check-ins, 18 or over) and offers nothing to tick; no database call.
   3. Signed in: research_mine on Me; agreeing without "I am 18 or over" is refused on the phone; agreeing sends the
      exact wording shown, the version and the optional age band with the person's own session; a failed call says so
      and records nothing; Me then says it is on; stopping says plainly what it does and does not do, sends the wording,
      and says how many past copies cannot be recalled; new wording asks them to read it again.
   4. Offered once after a check-in (checkins flag): a card at the end of the thank-you screen, not a dialog; never
      again after that, never without an account; "No thanks" removes it with a message and keeps focus.
   5. 320 px, dark, reduced motion; German and Welsh wording.
   6. Admin console: the Research data tab (flag on only); counts below k are not shown; the export button stays
      disabled until a data-sharing agreement reference is typed; the export sends the reference and the noise choice,
      downloads the four files and shows what was suppressed; settings change with a reason.
   Run with: NODE_PATH=$(npm root -g) node tests/research.js */
const { chromium } = require('playwright');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): opens the section holding a card first */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SUPA = 'https://proj.supabase.co';
const WITH_SUPA = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-research.json'), 'utf8'));
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).name;
const KEY = 'trialrun.research.v1';
const T0 = '2026-02-10T10:00:00';
const PUP = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'wal', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, name: 'Sam Example' };
/* Check-ins agreed (sent to the server) with the 1-month check-in open on 10 February. */
const CHECKINS = { v: 1, dog: { consent: { at: Date.parse('2026-01-05T12:00:00'), version: '2026-12', emails: false, server: true, wording: 'Check-ins wording', synced: true }, declined: 0,
  anchor: { kind: 'arrival', date: '2026-01-05' }, answers: {}, later: {} } };
const STUB = (who) => `(function () {
  var u = ${JSON.stringify(who ? { id: 'u-' + who, email: who + '@example.test' } : null)};
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return okP({ user: u }); }, user: function () { return u; },
    onChange: function () { return function () {}; }, signIn: function () { return okP(); }, signOut: function () { u = null; return okP(); },
    accessToken: function () { return u ? okP({ token: "tok-${who}" }) : Promise.resolve({ ok: false }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); }, mergeOnFirstSignIn: function () { return okP({ source: "device" }); },
    listHousehold: function () { return okP({ household: null }); }, getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ passes: [] }); }, householdPass: function () { return okP({ covered: false }); },
    queueEmail: function () { return Promise.resolve(false); } };
})();`;
const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k === 'brand' ? BRAND : k in v ? v[k] : m));

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

  const mk = async ({ flags = { research: true }, save = PUP, config = CONFIG, cloud = null, rpc = null, time = T0, width = 390, dark = false, reduce = false, locale = 'en-GB', seed = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', reducedMotion: reduce ? 'reduce' : 'no-preference', acceptDownloads: true });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (seed) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded2')) { sessionStorage.setItem('seeded2', '1'); for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); } }, seed);
    const extra = `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, { sim2: false }, ${JSON.stringify(flags)});`;
    const outside = [], calls = [];
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost[:/])/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config + extra }));
    if (cloud !== null) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB(cloud) }));
    if (rpc) await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const name = r.request().url().split('/rpc/')[1], args = JSON.parse(r.request().postData() || '{}');
      calls.push({ name, args, auth: r.request().headers().authorization });
      const out = rpc(name, args, r.request().headers().authorization);
      r.fulfill({ status: out.status || 200, contentType: 'application/json', body: JSON.stringify(out.body === undefined ? null : out.body) });
    });
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    await p.clock.install({ time: new Date(time) });
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    Object.assign(p, { asked, outside, calls });
    return p;
  };
  const settle = (p, ms = 200) => p.waitForTimeout(ms);
  const store = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);
  const show = async (p, view) => { await p.evaluate((v) => { TR.S.view = v; TR.render(); }, view); await settle(p); };
  const text = (p, sel) => p.locator(sel).innerText().catch(() => '');
  /* Me's cards (those not inside another card), in order, wherever they sit: in Me's sections (meGroups) or straight in the page. */
  const meIds = (p, skip = '') => p.evaluate((skip) => [...document.querySelectorAll('#view .card')].filter((c) => !c.parentElement.closest('.card') && c.id !== skip).map((c) => c.id || c.querySelector('h3, h2') && c.querySelector('h3, h2').textContent).join('|'), skip);
  /* Opens Me and, Me being in sections (meGroups), the section holding the Research card. */
  const toMe = async (p, ms) => { await p.goto(URL + '#me'); await settle(p, ms); await ME.openMeFor(p, '#rs-me'); await settle(p, 100); };
  /* The database's answers, per test: research_mine's enrolment and what each call returns. */
  const db = (o = {}) => (name) => {
    if (name === 'research_mine') return { body: { enrolment: o.enrolment || null, past_exports: o.past || 0 } };
    if (name === 'research_consent') return o.consentFails ? { status: 500, body: { message: 'boom' } } : { body: { version: 'research-1', age_band: null, consented_at: '2026-02-10T10:00:00Z' } };
    if (name === 'research_withdraw') return { body: { withdrawn: true, past_exports: o.past || 0 } };
    if (name === 'checkin_submit') return { body: 1 };
    return { body: null };
  };

  /* ---------- 1. Flag off: nothing changes ---------- */
  let meBefore;
  {
    const p = await mk({ flags: {}, cloud: 'sam', config: WITH_SUPA, rpc: db(), seed: { 'trialrun.checkins.v1': CHECKINS } });
    await p.goto(URL + '#me');
    await settle(p, 400);
    check(await p.evaluate(() => TR.flag('research') === false), 'the flag is off by default');
    check(await p.locator('[id^="rs-"]').count() === 0, 'no research card in Me');
    await p.evaluate(() => { location.hash = 'research'; }); await settle(p, 300);
    check(await p.evaluate(() => TR.S.view !== 'research' && !('research' in TR.VIEWS)), 'there is no research screen');
    check(!p.asked.some((u) => /research/.test(u)), 'no research module or wording is fetched', p.asked.filter((u) => /research/.test(u)));
    check(!p.calls.some((c) => /^research_/.test(c.name)), 'no research database call');
    check(await store(p) === null, 'nothing is stored');
    await p.context().close();
  }
  {
    /* With check-ins on and research off, the thank-you screen after a check-in has no research offer. */
    const p = await mk({ flags: { checkins: true }, cloud: 'sam', config: WITH_SUPA, rpc: db(), seed: { 'trialrun.checkins.v1': CHECKINS } });
    await p.goto(URL + '#checkin'); await settle(p, 400);
    await p.click('#ci-form [data-act="ciskip"]'); await settle(p, 300);
    check(await p.locator('#ci-thanks').count() === 1 && await p.locator('#rs-offer').count() === 0, 'with research off, no offer after a check-in');
    await p.context().close();
  }

  {
    const p = await mk({ flags: {} });
    await p.goto(URL + '#me'); await settle(p, 400);
    meBefore = await meIds(p);
    await p.context().close();
  }

  /* ---------- 2. On, without an account ---------- */
  {
    const p = await mk();
    await toMe(p, 400);
    check(await p.locator('#rs-me').count() === 1, 'the Research card is in Me');
    check((await text(p, '#rs-me')).includes(EN['research.needs_account']), 'it says research use needs an account');
    check(meBefore.split('|').length > 3 && await meIds(p, 'rs-me') === meBefore, 'the rest of Me is as before', meBefore);
    await p.click('#rs-me [data-act="rsopen"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view) === 'research' && (await text(p, 'h1')) === EN['research.title'], '"Read more and decide" opens the research screen, with one heading');
    const words = await text(p, '#rs-consent-text');
    for (const k of ['research.intro', 'research.why', 'research.no_partner', 'research.what', 'research.never', 'research.how', 'research.who', 'research.stop_how', 'research.separate'])
      check(words.includes(fill(EN[k])), `the screen says "${fill(EN[k]).slice(0, 60)}"`);
    check(words.includes('cannot be called back') && words.includes('We do not have a research partner yet'), 'plainly: no partner yet, and past copies cannot be recalled');
    check(!/University of|ethics committee approved|approved by/i.test(words), 'no university, approval or study is named');
    check(await p.locator('#rs-adult').count() === 0 && await p.locator('[data-act="rsagree"]').count() === 0 && (await text(p, '#rs-form')).includes(EN['research.needs_account']),
      'without an account there is nothing to tick, only the explanation');
    check(p.outside.length === 0, 'nothing leaves the phone', p.outside);
    await p.context().close();
  }

  /* ---------- 3. Signed in ---------- */
  {
    const p = await mk({ cloud: 'sam', config: WITH_SUPA, rpc: db({ past: 2 }) });
    await toMe(p, 500);
    check(p.calls.some((c) => c.name === 'research_mine' && c.auth === 'Bearer tok-sam'), 'Me asks the database with the person\'s own session');
    check((await text(p, '#rs-me')).includes(EN['research.me_off']) && await p.locator('#rs-me [data-act="rsopen"]').count() === 1, 'off, with "Read more and decide"');
    await p.click('#rs-me [data-act="rsopen"]'); await settle(p);
    check(await p.locator('#rs-adult').isChecked() === false, '"I am 18 or over" is not ticked to begin with');
    check(await p.locator('#rs-age').inputValue() === '', 'the age band starts as "Prefer not to say"');
    await p.click('[data-act="rsagree"]'); await settle(p, 300);
    check((await text(p, '#rs-form-msg')) === EN['research.adult_needed'] && !p.calls.some((c) => c.name === 'research_consent'), 'agreeing without "I am 18 or over" is refused here, and nothing is sent');
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'rs-adult', 'focus goes to the box to tick');
    await p.check('#rs-adult'); await p.selectOption('#rs-age', '35-44');
    await p.click('[data-act="rsagree"]'); await settle(p, 400);
    const c = p.calls.filter((x) => x.name === 'research_consent').pop();
    check(c && c.args.p_version === 'research-1' && c.args.p_adult === true && c.args.p_age_band === '35-44' && c.auth === 'Bearer tok-sam', 'research_consent gets the version, 18 or over and the age band', c && c.args);
    check(c && c.args.p_wording.includes(EN['research.no_partner']) && c.args.p_wording.includes(EN['research.stop_how']) && c.args.p_wording.includes('Wording version research-1'),
      'and the exact wording shown');
    check(c && !/Sam|Biscuit|wal|@/.test(JSON.stringify(c.args).replace(EN['research.what'], '')), 'and nothing about the person');
    check(await p.evaluate(() => TR.S.view) === 'me' && (await text(p, '#rs-me-msg')) === EN['research.agreed'], 'back in Me, it says research use is on');
    check((await text(p, '#rs-me')).includes(fill(EN['research.me_on'], { date: '10 February 2026' })), 'Me says since when');
    const s = await store(p);
    check(s && s.consent && s.consent.version === 'research-1' && s.consent.ageBand === '35-44', 'a copy is kept on the phone for the card', s);
    check(!JSON.stringify(await p.evaluate(() => TR.S)).includes('research-1'), 'and not in the synced progress');
    /* stopping */
    await p.click('#rs-me [data-act="rsstop"]'); await settle(p);
    check((await text(p, '#rs-me')).includes(EN['research.withdraw_effect']), 'stopping says plainly what it does and that past copies cannot be called back');
    await p.click('#rs-me [data-act="rsstopno"]'); await settle(p);
    check(await p.locator('#rs-stop-q').count() === 0 && !p.calls.some((x) => x.name === 'research_withdraw'), '"Keep it on" changes nothing');
    await p.click('#rs-me [data-act="rsstop"]'); await settle(p);
    await p.click('#rs-me [data-act="rsstopyes"]'); await settle(p, 400);
    const w = p.calls.filter((x) => x.name === 'research_withdraw').pop();
    check(w && w.args.p_wording.includes(EN['research.withdraw_q']) && w.args.p_wording.includes(EN['research.withdraw_effect']), 'research_withdraw gets the wording shown', w && w.args);
    check((await text(p, '#rs-me-msg')) === fill(EN['research.stopped_past'].other, { count: 2 }), 'it says how many past copies included them and cannot be called back');
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'rs-me-h', 'focus stays on the card');
    check((await store(p)).consent === null, 'the copy here is cleared');
    check(p.outside.every((u) => u.startsWith(SUPA)), 'nothing goes anywhere but the database', p.outside.filter((u) => !u.startsWith(SUPA)));
    await p.context().close();
  }
  {
    const p = await mk({ cloud: 'sam', config: WITH_SUPA, rpc: db({ consentFails: true }) });
    await p.goto(URL + '#research'); await settle(p, 400);
    await p.check('#rs-adult'); await p.click('[data-act="rsagree"]'); await settle(p, 400);
    check((await text(p, '#rs-form-msg')) === EN['research.failed'] && (await store(p) || {}).consent == null, 'a failed call says so and records nothing');
    await p.context().close();
  }
  {
    const p = await mk({ cloud: 'sam', config: WITH_SUPA, rpc: db({ enrolment: { version: 'research-0', age_band: null, consented_at: '2026-01-01T10:00:00Z' } }) });
    await toMe(p, 500);
    check((await text(p, '#rs-me')).includes(EN['research.me_old_version']) && await p.locator('#rs-me [data-act="rsopen"]').count() === 1, 'agreed to older wording: asked to read the new version');
    check((await text(p, '#rs-me')).includes(fill(EN['research.me_on'], { date: '1 January 2026' })), 'the server\'s date is shown');
    await p.context().close();
  }

  /* ---------- 4. Offered once after a check-in ---------- */
  {
    const p = await mk({ flags: { research: true, checkins: true }, cloud: 'sam', config: WITH_SUPA, rpc: db(), seed: { 'trialrun.checkins.v1': CHECKINS } });
    await p.goto(URL + '#checkin'); await settle(p, 400);
    check(await p.locator('#rs-offer').count() === 0, 'no offer on the questions themselves');
    await p.click('#ci-form [data-act="ciskip"]'); await settle(p, 300);
    check(await p.locator('#ci-thanks').count() === 1 && await p.locator('#rs-offer').count() === 1, 'after the check-in, the offer is on the thank-you screen');
    check(await p.evaluate(() => { const o = document.getElementById('rs-offer'); return o === document.querySelector('#view').lastElementChild && getComputedStyle(o).position === 'static' && !o.closest('dialog, [role="dialog"]'); }),
      'at the end of the screen, in the page: not a pop-up');
    check(await p.evaluate(() => document.activeElement && document.activeElement.closest && !document.activeElement.closest('#rs-offer')), 'it does not take focus');
    check((await store(p)).offered > 0, 'it is marked as offered');
    await p.evaluate(() => TR.render()); await settle(p);
    check(await p.locator('#rs-offer').count() === 1, 'it stays while the person is on that screen');
    await p.click('#rs-offer [data-act="rsno"]'); await settle(p, 300);
    check(await p.locator('#rs-offer').count() === 0 && (await store(p)).declined > 0, '"No thanks" removes it and is kept');
    check((await text(p, '#toast')).includes(EN['research.declined']) || (await p.evaluate(() => document.body.innerText)).includes(EN['research.declined']), 'with a message');
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'ci-thanks', 'focus goes back to the heading');
    await p.context().close();
  }
  {
    /* offered already (but never answered): not offered again */
    const p = await mk({ flags: { research: true, checkins: true }, cloud: 'sam', config: WITH_SUPA, rpc: db(), seed: { 'trialrun.checkins.v1': CHECKINS, [KEY]: { v: 1, consent: null, declined: 0, offered: Date.parse('2026-02-01T10:00:00') } } });
    await p.goto(URL + '#checkin'); await settle(p, 400);
    await p.click('#ci-form [data-act="ciskip"]'); await settle(p, 300);
    check(await p.locator('#ci-thanks').count() === 1 && await p.locator('#rs-offer').count() === 0, 'offered once only');
    await p.context().close();
  }
  {
    /* without an account (check-ins on the phone only): never offered */
    const seedLocal = JSON.parse(JSON.stringify(CHECKINS)); seedLocal.dog.consent.server = false;
    const p = await mk({ flags: { research: true, checkins: true }, seed: { 'trialrun.checkins.v1': seedLocal } });
    await p.goto(URL + '#checkin'); await settle(p, 400);
    await p.click('#ci-form [data-act="ciskip"]'); await settle(p, 300);
    check(await p.locator('#ci-thanks').count() === 1 && await p.locator('#rs-offer').count() === 0 && (await store(p) || {}).offered == null, 'never offered without an account');
    await p.context().close();
  }

  /* ---------- 5. 320 px, dark, reduced motion; German and Welsh ---------- */
  {
    const p = await mk({ cloud: 'sam', config: WITH_SUPA, rpc: db(), width: 320, dark: true, reduce: true });
    await p.goto(URL + '#research'); await settle(p, 400);
    check(await p.evaluate(() => document.documentElement.scrollWidth <= 321 && [...document.querySelectorAll('#rs-consent-text, #rs-form')].every((c) => c.scrollWidth <= c.clientWidth + 1)), '320 px wide, dark: the screen fits, no sideways scrolling');
    check(await p.evaluate(() => [...document.querySelectorAll('#view *')].every((n) => { const s = getComputedStyle(n); return s.animationName === 'none' || s.animationDuration === '0s'; })), 'reduced motion: nothing animates');
    await p.keyboard.press('Tab');
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) { reached = await p.evaluate(() => document.activeElement && document.activeElement.id === 'rs-adult'); if (!reached) await p.keyboard.press('Tab'); }
    check(reached, 'the 18-or-over box can be reached with the keyboard');
    await p.keyboard.press('Space');
    check(await p.locator('#rs-adult').isChecked(), 'and ticked with it');
    await toMe(p, 400);
    check(await p.evaluate(() => { const c = document.getElementById('rs-me'); return !!c && c.scrollWidth <= c.clientWidth + 1; }), 'the Me card fits too');
    await p.context().close();
    for (const [loc, intl] of [['de', 'de-DE'], ['cy', 'cy-GB']]) {
      const TR = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${loc}/strings-research.json`), 'utf8'));
      const q = await mk({ flags: { research: true, locales: ['en', loc] }, save: Object.assign({}, PUP, { locale: loc }), locale: intl, cloud: 'sam', config: WITH_SUPA, rpc: db() });
      await q.goto(URL + '#research'); await settle(q, 400);
      check((await text(q, 'h1')) === TR['research.title'] && (await text(q, '#rs-consent-text')).includes(TR['research.no_partner']), `${loc}: the screen in ${loc === 'de' ? 'German' : 'Welsh'}`);
      check(!(await q.evaluate(() => /research\./.test(document.getElementById('view').textContent))), `${loc}: no missing wording`);
      await q.context().close();
    }
  }

  /* ---------- 6. Admin console: the Research data tab ---------- */
  const SUMMARY = { k: 10, max_suppress_pct: 5, updated_at: '2026-02-01T10:00:00Z', consenting: 42,
    versions: [{ version: 'research-1', people: 38 }, { version: 'research-2', people: null }],
    exports: [{ id: 'aaaaaaaa-0000-0000-0000-000000000001', created_at: '2026-02-05T10:00:00Z', actor_email: 'ada@example.test', agreement_ref: 'DSA placeholder v0 (test)', k: 10, rows_out: 37, suppressed: 1, aggregate_noise: false, csv_sha256: 'c'.repeat(64), manifest_sha256: 'd'.repeat(64) }] };
  const EXPORT = { export_id: 'bbbbbbbb-0000-0000-0000-000000000002',
    report: { people: 42, rows: 40, suppressed: 2, k: 10, generalisation: { course: 'course (puppy, kitten, rescue)', place: 'region (uk, europe, elsewhere)', age_band: '10-year band', start_month: 'quarter' }, equivalence_classes: 3, smallest_class: 11, consent_versions: { 'research-1': 36, 'research-2': 4 }, aggregate_noise: true },
    files: { 'research-data.csv': '"study_id","course"\r\n"0123456789abcdef","puppy"\r\n', 'aggregates.csv': '"course_group","measure","value","count","note"\r\n', 'data-dictionary.md': '# Pawprentice research dataset: data dictionary\n', 'manifest.json': '{\n    "k": 10\n}\n' } };
  const ADMIN = { calls: [] };
  const adminRpc = (name, args, auth) => {
    ADMIN.calls.push([name, args]);
    const role = /tok-admin/.test(auth || '') ? 'admin' : null;
    if (!role) return { status: 401, body: { message: 'permission denied' } };
    if (name === 'my_admin_role') return { body: role };
    if (name === 'admin_dashboard') return { body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
    if (name === 'admin_research_summary') return { body: SUMMARY };
    if (name === 'admin_research_export') return { body: EXPORT };
    if (name === 'admin_research_settings_set') return { body: { k: args.p_k, max_suppress_pct: args.p_max_suppress_pct } };
    return { body: [] };
  };
  {
    const p = await mk({ flags: { research: true }, config: WITH_SUPA, cloud: 'admin', rpc: adminRpc, save: null });
    await p.goto(URL + 'admin/#research');
    await p.waitForSelector('#rs-export', { timeout: 10000 }).catch(() => {});
    check(await p.locator('[data-tab="research"]').count() === 1 && ADMIN.calls.some(([n]) => n === 'admin_research_summary'), 'admins get a Research data tab');
    check((await text(p, '#rs-intro')).includes('There is no partner yet'), 'it says there is no partner yet');
    check((await text(p, '#rs-consenting')).includes('42') && /research-2\s+fewer than 10/.test(await text(p, '#rs-versions')), 'consenting people, and a version below k without a number');
    check(await p.locator('#rs-go').isDisabled(), 'the export button is disabled before an agreement reference is entered');
    await p.fill('#rs-ref', 'ab');
    check(await p.locator('#rs-go').isDisabled(), 'and with fewer than 3 characters');
    await p.fill('#rs-ref', 'Data-sharing agreement DSA-TEST-1, version 1 (test fixture)');
    check(!(await p.locator('#rs-go').isDisabled()), 'it is enabled once a reference is typed');
    await p.check('#rs-noise');
    const downloads = [];
    p.on('download', (d) => downloads.push(d));
    await p.click('#rs-go');
    await p.waitForSelector('#rs-report', { timeout: 10000 }).catch(() => {});
    await settle(p, 800);
    const ex = ADMIN.calls.filter(([n]) => n === 'admin_research_export').pop();
    check(ex && ex[1].p_agreement_ref === 'Data-sharing agreement DSA-TEST-1, version 1 (test fixture)' && ex[1].p_aggregate_noise === true, 'the export sends the agreement reference and the noise choice', ex && ex[1]);
    check(downloads.map((d) => d.suggestedFilename()).sort().join(',') === 'aggregates.csv,data-dictionary.md,manifest.json,research-data.csv', 'four files are downloaded', downloads.map((d) => d.suggestedFilename()));
    const csvDl = downloads.find((d) => d.suggestedFilename() === 'research-data.csv');
    check(csvDl && fs.readFileSync(await csvDl.path(), 'utf8') === EXPORT.files['research-data.csv'], 'exactly as the database made them (so the hashes in the manifest match)');
    const rep = await text(p, '#rs-report');
    check(rep.includes('40') && rep.includes('Left out') && rep.includes('region (uk, europe, elsewhere)') && rep.includes('the smallest with 11') && rep.includes('research-2: 4'),
      'the report says what was generalised and how many were left out', rep);
    check((await text(p, '#rs-past')).includes('DSA placeholder v0 (test)'), 'past exports are listed with their agreement');
    /* settings */
    await p.fill('#rs-k', '9'); await p.fill('#rs-why', 'test');
    await p.click('#rs-settings button[type="submit"]'); await settle(p, 300);
    check(!ADMIN.calls.some(([n]) => n === 'admin_research_settings_set') && (await text(p, '#amsg')).includes('10 to 100'), 'k below 10 is refused');
    await p.fill('#rs-k', '15'); await p.click('#rs-settings button[type="submit"]'); await settle(p, 400);
    const st = ADMIN.calls.filter(([n]) => n === 'admin_research_settings_set').pop();
    check(st && st[1].p_k === 15 && st[1].p_reason === 'test', 'a stricter k is saved with the reason', st && st[1]);
    await p.context().close();
  }
  {
    ADMIN.calls.length = 0;
    const p = await mk({ flags: {}, config: WITH_SUPA, cloud: 'admin', rpc: adminRpc, save: null });
    await p.goto(URL + 'admin/#research');
    await settle(p, 1500);
    check(await p.locator('[data-tab="research"]').count() === 0 && !ADMIN.calls.some(([n]) => /research/.test(n)), 'with the flag off, no Research data tab and nothing asked');
    await p.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('research: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
