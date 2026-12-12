/* Outcome check-ins (features/checkins, the checkins flag, off by default; docs/outcomes.md). The database rules are
   checked in supabase/tests/checkins_check.sql; this suite covers the app and the admin console's Outcomes section,
   with a fake clock and stand-ins for accounts and the database functions.
   Covers:
   1. Flag off (the shipped config): no card, screen, request or stored key; the companion's "puppy is home" event
      does nothing.
   2. Without an account: the offer under the certificate; the consent screen says answers stay on the phone; agreeing
      counts from the certificate date, then from the day the puppy came home; the due card at 1, 6 and 12 months
      ("Not now" brings it back a week later; skipping records a skip); answering (every question optional, "None of
      these" stands alone, "Find help near you" once a problem is ticked, the compassionate note and support links when
      they no longer have the dog, only the reason and score kept then); a missed window is not asked later; stopping
      deletes everything; nothing ever leaves the device.
   3. The companion's "puppy is home" event offers check-ins on the Road and fills in the date; "No thanks" is kept.
   4. Kitten wording throughout.
   5. Signed in: the wording says answers are sent and counted in groups of 10 or more, with the partner line and the
      emails box; the exact wording shown goes with the consent; answers go to checkin_submit cleaned and nothing else;
      emails off and stopping call their functions.
   6. Admin console: the Outcomes section under Insights (flag on only), groups under 10 shown without numbers, a CSV
      of counts only, recorded in the audit log.
   Run with: NODE_PATH=$(npm root -g) node tests/checkins.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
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
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-checkins.json'), 'utf8'));
const KEY = 'trialrun.checkins.v1';
const PASSED = { mc: { passed: true, status: 'done', score: 20, total: 24 }, hz: { passed: true, status: 'done' }, rd: { passed: true, status: 'done' } };
const CERT = {
  v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, name: 'Sam Example',
  test: PASSED, trial: { status: 'done' }, code: 'TR-ABCD-EFGH', passDate: new Date('2026-01-02T12:00:00').getTime()
};
const NO_CERT = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const STUB = (who) => `(function () {
  var u = ${JSON.stringify(who ? { id: 'u-' + who, email: who + '@example.org' } : null)};
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return okP({ user: u }); }, user: function () { return u; },
    onChange: function () { return function () {}; }, signIn: function () { return okP(); }, signOut: function () { u = null; return okP(); },
    accessToken: function () { return u ? okP({ token: "tok-${who}" }) : Promise.resolve({ ok: false }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); }, mergeOnFirstSignIn: function () { return okP({ source: "device" }); },
    listHousehold: function () { return okP({ household: null }); }, getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ passes: [] }); }, householdPass: function () { return okP({ covered: false }); },
    queueEmail: function () { return Promise.resolve(false); } };
})();`;

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

  /* A page with flags over config.js, a seeded save, a fake clock, and every request outside this server recorded. */
  const mk = async ({ flags = { checkins: true }, save = CERT, config = CONFIG, cloud = null, rpc = null, time = '2026-01-10T10:00:00' } = {}) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block', acceptDownloads: true });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    const extra = `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, ${JSON.stringify(flags)});`;
    const outside = [], calls = [];
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{}' }); });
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
  const at = async (p, when, view = 'road') => { await p.clock.setSystemTime(new Date(when)); await p.reload(); await show(p, view); };
  const text = (p, sel) => p.locator(sel).innerText().catch(() => '');
  const fillForm = async (p, a) => {
    for (const [name, v] of Object.entries(a)) {
      for (const x of [].concat(v)) await p.check(`#ci-form input[name="${name}"][value="${x}"]`, { force: true });
    }
    await settle(p, 100);
  };

  /* ---------- 1. Flag off: nothing changes ---------- */
  {
    const p = await mk({ flags: {} });
    await p.goto(URL + '#pass');
    await settle(p, 400);
    check(await p.evaluate(() => TR.flag('checkins') === false), 'the flag is off by default');
    check(await p.locator('[id^="ci-"]').count() === 0, 'no check-in card under the certificate');
    await show(p, 'road'); check(await p.locator('[id^="ci-"]').count() === 0, 'nor on the Road');
    await show(p, 'me'); check(await p.locator('[id^="ci-"]').count() === 0, 'nor in Me');
    await p.evaluate(() => document.dispatchEvent(new CustomEvent('tr:puppy-arrived', { detail: { date: '2026-01-08' } })));
    await show(p, 'road'); check(await p.locator('[id^="ci-"]').count() === 0, 'the companion\'s "puppy is home" event does nothing');
    check(!p.asked.some((u) => /checkins.*\.(js|json)$/.test(u)), 'no check-in module or wording is fetched', p.asked.filter((u) => /checkins/.test(u)));
    check(await store(p) === null, 'nothing is stored');
    await p.context().close();
  }

  /* ---------- 2. Without an account: on this phone only ---------- */
  {
    const p = await mk();
    await p.goto(URL + '#pass');
    await settle(p, 400);
    check(await p.evaluate(() => TR.certReady()), '(the certificate is ready)');
    check(await p.locator('#ci-offer').count() === 1, 'the offer shows under the certificate');
    check((await text(p, '#ci-offer')).includes(EN['checkins.privacy_device']), 'it says the answers stay on this phone');
    await p.click('#ci-offer [data-act="ciopen"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view) === 'checkins', '"Tell me more" opens the consent screen');
    const words = await text(p, '#ci-consent-text');
    for (const k of ['checkins.why_h', 'checkins.what_h', 'checkins.who_h', 'checkins.stop_h', 'checkins.who_device', 'checkins.stop_how_device', 'checkins.separate', 'checkins.how_reminded'])
      check(words.includes(EN[k]), `the consent screen has "${EN[k].slice(0, 50)}"`);
    check(!words.includes(EN['checkins.who_server']) && !words.includes(EN['checkins.who_partner']), 'and nothing about sending or partners');
    check(await p.locator('#ci-emails').count() === 0, 'no emails box without an account');
    check((await text(p, '#ci-date-hint')).includes('2 January 2026'), 'without a date it counts from the certificate date');
    await p.click('[data-act="ciagree"]'); await settle(p);
    let s = await store(p);
    check(s && s.dog.consent && s.dog.consent.server === false && s.dog.anchor.kind === 'certificate' && s.dog.anchor.date === '2026-01-02', 'agreeing counts from the certificate', s && s.dog);
    check(s.dog.consent.wording.includes(EN['checkins.who_device']) && s.dog.consent.version === '2026-12', 'the wording shown is kept with the yes', s.dog.consent);
    check(await p.evaluate(() => TR.S.view) === 'me' && (await text(p, '#ci-me')).includes('2 February 2026'), 'Me says when the first check-in is');
    check(!(await p.evaluate(() => localStorage.getItem('trialrun.v1'))).includes('ci-') && !JSON.stringify(await p.evaluate(() => TR.S)).includes('2026-01-02'), 'check-ins are not in the synced progress');
    // the real day the puppy came home
    await p.click('#ci-me [data-act="ciopen"]'); await settle(p);
    await p.fill('#ci-date', '2027-01-01'); await p.click('[data-act="ciagree"]'); await settle(p);
    check((await text(p, '#ci-form-msg')) === EN['checkins.date_error'], 'a date in the future is refused');
    await p.fill('#ci-date', '2026-01-05'); await p.click('[data-act="ciagree"]'); await settle(p);
    s = await store(p);
    check(s.dog.anchor.kind === 'arrival' && s.dog.anchor.date === '2026-01-05', 'then it counts from the day the puppy came home');
    await show(p, 'road');
    check(await p.locator('#ci-due').count() === 0, 'nothing is due yet');

    // 1 month
    await at(p, '2026-02-05T09:00:00');
    check((await text(p, '#ci-due')).includes(EN['checkins.wave.1']), 'a month later the 1-month check-in card is on the Road');
    await show(p, 'me'); await ME.openMeFor(p, '#ci-me'); check((await text(p, '#ci-me')).includes(EN['checkins.wave.1']), 'and in Me');
    await show(p, 'road');
    await p.click('#ci-due [data-act="cilater"]'); await settle(p);
    check(await p.locator('#ci-due').count() === 0 && (await store(p)).dog.later[1] > 0, '"Not now" puts it away');
    await at(p, '2026-02-10T09:00:00'); check(await p.locator('#ci-due').count() === 0, 'for a week');
    await at(p, '2026-02-13T09:00:00'); check(await p.locator('#ci-due').count() === 1, 'then it comes back');
    await p.click('#ci-due [data-act="cianswer"]'); await settle(p);
    check(await p.locator('#ci-form').count() === 1 && (await text(p, 'h1')).includes(EN['checkins.wave.1']), 'the questions open');
    check(await p.locator('#ci-form > fieldset, #ci-animal > fieldset').count() === 6, 'six questions (under 2 minutes), and why only if they no longer have the dog');
    check(await p.locator('#ci-form input[name="ci-beh"]').count() === 13, 'twelve behaviour problems and "None of these"');
    check((await text(p, '#ci-form')).includes(EN['checkins.q_still.dog']) && (await text(p, '#view')).includes(EN['checkins.form_intro'] + ' ' + EN['checkins.privacy_device']), 'dog wording; every question optional; the answers stay on the phone');
    check(await p.locator('#ci-help').isHidden() && await p.locator('#ci-gone').isHidden(), 'no help link or support note yet');
    await fillForm(p, { 'ci-still': 'yes', 'ci-vet': 'not_yet', 'ci-ins': 'yes', 'ci-chip': 'unsure', 'ci-beh': ['chewing', 'alone'] });
    check(await p.locator('#ci-help').isVisible() && await p.locator('#ci-help [data-go="local"]').count() === 1, 'ticking a problem offers "Find help near you"');
    await fillForm(p, { 'ci-beh': 'none' });
    check(await p.locator('#ci-form input[name="ci-beh"]:checked').count() === 1 && await p.locator('#ci-help').isHidden(), '"None of these" clears the others (and the help link)');
    await fillForm(p, { 'ci-beh': 'barking', 'ci-conf': '7' });
    check(!(await p.isChecked('#ci-form input[name="ci-beh"][value="none"]')), 'and a problem clears "None of these"');
    await p.click('[data-act="cisend"]'); await settle(p);
    s = await store(p);
    const a1 = s.dog.answers[1];
    check(a1 && a1.still_have === 'yes' && a1.vet_registered === 'not_yet' && a1.insured === 'yes' && a1.microchip_ok === 'unsure' && JSON.stringify(a1.behaviour) === '["barking"]' && a1.confidence === 7 && a1.skipped === false,
      'the answers are saved on this phone', a1);
    check(await p.locator('#ci-thanks').count() === 1 && (await text(p, '#view')).includes(EN['checkins.saved_device']) && (await text(p, '#view')).includes('5 July 2026'), 'thank you, with the next date');
    check(await p.locator('#view [data-go="local"]').count() === 1, 'and the help link again, since a problem was ticked');
    await show(p, 'road'); check(await p.locator('#ci-due').count() === 0, 'answered: no card');

    // 6 months: skipped from the card
    await at(p, '2026-07-06T09:00:00');
    check((await text(p, '#ci-due')).includes(EN['checkins.wave.6']), 'at 6 months the next card');
    await p.click('#ci-due [data-act="ciskip"]'); await settle(p);
    s = await store(p);
    check(s.dog.answers[6] && s.dog.answers[6].skipped === true && Object.keys(s.dog.answers[6]).sort().join() === 'at,skipped,synced', 'skipping records only the skip', s.dog.answers[6]);
    check(await p.locator('#ci-due').count() === 0, 'and the card goes');

    // 12 months: no longer has the dog
    await at(p, '2027-01-05T09:00:00');
    await p.click('#ci-due [data-act="cianswer"]'); await settle(p);
    await fillForm(p, { 'ci-vet': 'yes', 'ci-beh': 'fear', 'ci-still': 'no' });
    check(await p.locator('#ci-animal').isHidden() && await p.locator('#ci-gone').isVisible(), '"No" hides the questions about the dog and shows a kind note');
    check((await text(p, '#ci-gone')).includes(EN['checkins.gone_note']) && await p.locator('#ci-gone .ci-support a').count() === 2, 'with two places to find support');
    check(await p.locator('#ci-gone a[target="_blank"][rel~="noopener"]').count() === 2, '(opening in a new tab)');
    await fillForm(p, { 'ci-why': 'died', 'ci-conf': '3' });
    await p.click('[data-act="cisend"]'); await settle(p);
    s = await store(p);
    const a12 = s.dog.answers[12];
    check(a12 && a12.still_have === 'no' && a12.not_kept_reason === 'died' && a12.confidence === 3 && !('vet_registered' in a12) && !('behaviour' in a12), 'only the reason and the score are kept', a12);
    check((await text(p, '#view')).includes(EN['checkins.thanks_last']) && await p.locator('#view .ci-support a').count() === 2, 'the last check-in: thanks, and the support links again');
    await at(p, '2027-04-06T09:00:00');
    check(await p.locator('#ci-due').count() === 0, 'after 15 months nothing more');
    await show(p, 'me'); await ME.openMeFor(p, '#ci-me'); check((await text(p, '#ci-me')).includes(EN['checkins.me_all_done']), 'Me: all three done');

    // stopping
    await p.click('#ci-me [data-act="cistop"]'); await settle(p);
    check((await text(p, '#ci-me')).includes(EN['checkins.stop_device']), 'stopping asks first, saying what happens');
    await p.click('#ci-me [data-act="cistopyes"]'); await settle(p);
    s = await store(p);
    check(s.dog.consent === null && Object.keys(s.dog.answers).length === 0 && s.dog.declined > 0, 'stopping deletes the answers and the yes');
    check((await text(p, '#ci-me')).includes(EN['checkins.stopped']), 'and says so');
    await show(p, 'pass'); check(await p.locator('#ci-offer').count() === 0, 'the certificate does not ask again');
    check(p.outside.length === 0, 'nothing ever left the device', p.outside);
    await p.context().close();
  }

  /* ---------- 2b. A missed window is not asked later ---------- */
  {
    const p = await mk({ time: '2026-01-10T10:00:00' });
    await p.goto(URL);
    await p.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, dog: { consent: { at: Date.now(), version: '2026-12', emails: false, server: false, wording: 'x', synced: false }, anchor: { kind: 'arrival', date: '2026-01-05' }, answers: {}, later: {} } })), KEY);
    await at(p, '2026-06-20T09:00:00');
    check((await text(p, '#ci-due')).includes(EN['checkins.wave.1']), 'the 1-month card waits until the 6-month day');
    await at(p, '2026-07-05T09:00:00');
    check((await text(p, '#ci-due')).includes(EN['checkins.wave.6']), 'then the 6-month one replaces it (the missed one is not asked)');
    await p.context().close();
  }

  /* ---------- 3. The companion says the puppy is home ---------- */
  {
    const p = await mk({ save: NO_CERT });
    await p.goto(URL);
    await settle(p, 400);
    check(await p.locator('#ci-offer').count() === 0, 'no offer before the certificate or the puppy');
    await show(p, 'me'); await ME.openMeFor(p, '#ci-me');
    check((await text(p, '#ci-me')).includes(EN['checkins.me_off.dog']), 'Me always has the Check-ins card (off)');
    await show(p, 'checkins');
    await p.click('[data-act="ciagree"]'); await settle(p);
    check((await text(p, '#ci-form-msg')) === EN['checkins.date_needed.dog'], 'without a certificate a date is needed');
    await show(p, 'road');
    await p.evaluate(() => document.dispatchEvent(new CustomEvent('tr:puppy-arrived', { detail: { date: '2026-01-08' } })));
    await settle(p);
    check(await p.locator('#ci-offer').count() === 1, 'the companion\'s "puppy is home" puts the offer on the Road');
    await p.click('#ci-offer [data-act="ciopen"]'); await settle(p);
    check(await p.inputValue('#ci-date') === '2026-01-08', 'with the day filled in');
    await p.click('[data-act="cino"]'); await settle(p);
    check((await store(p)).dog.declined > 0 && await p.evaluate(() => TR.S.view) === 'me', '"No thanks" is kept');
    await show(p, 'road'); check(await p.locator('#ci-offer').count() === 0, 'and the offer does not come back');
    await p.context().close();
  }

  {
    /* The companion ("Puppy's here") keeps its record under its own key: its arrival day is used, for the same species. */
    const p = await mk({ save: NO_CERT });
    await p.goto(URL);
    await settle(p, 400);
    const pet = (species, arrived) => p.evaluate((x) => localStorage.setItem('trialrun.companion.v1', JSON.stringify({ v: 1, pet: { id: 'p1', species: x.species, name: 'Rex', born: '', ageWeeks: 9, arrived: x.arrived }, entries: [], dates: [] })), { species, arrived });
    await pet('cat', '2026-02-10');
    await show(p, 'road');
    check(await p.locator('#ci-offer').count() === 0, 'a companion record for a kitten does not count for the puppy');
    await pet('dog', '2026-02-10');
    await show(p, 'me'); await show(p, 'road');
    check(await p.locator('#ci-offer').count() === 1, 'the companion\'s record of the puppy coming home puts the offer on the Road');
    await p.click('#ci-offer [data-act="ciopen"]'); await settle(p);
    check(await p.inputValue('#ci-date') === '2026-02-10', 'with the companion\'s arrival day filled in');
    await p.context().close();
  }

  /* ---------- 4. Kitten wording ---------- */
  {
    const p = await mk({ flags: { checkins: true, cats: true }, save: Object.assign({}, CERT, { species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 } }) });
    await p.goto(URL + '#pass');
    await settle(p, 400);
    check(await p.evaluate(() => TR.catMode), '(kitten course on)');
    check((await text(p, '#ci-offer')).includes('kitten') && !/\bpupp/i.test(await text(p, '#ci-offer')), 'the offer talks about a kitten');
    await p.click('#ci-offer [data-act="ciopen"]'); await settle(p);
    const words = await text(p, '#view');
    check(words.includes('your cat') && words.includes('kitten') && !/\b(dog|pupp)/i.test(words), 'the consent screen talks about a cat and a kitten', words.match(/.{20}\b(dog|pupp).{20}/i));
    await p.fill('#ci-date', '2026-01-05'); await p.click('[data-act="ciagree"]'); await settle(p);
    check((await store(p)).cat.consent && !(await store(p)).dog.consent, 'kept for the cat');
    await at(p, '2026-02-06T09:00:00');
    await p.click('#ci-due [data-act="cianswer"]'); await settle(p);
    const form = await text(p, '#ci-form');
    check(form.includes('Do you still have your cat?') && form.includes('litter tray') && await p.locator('#ci-form input[name="ci-beh"]').count() === 10 && !/\b(dog|pupp)/i.test(form), 'kitten questions and behaviours, no dog words', form.match(/.{20}\b(dog|pupp).{20}/i));
    await p.context().close();
  }

  /* ---------- 5. Signed in: answers go to the database functions ---------- */
  {
    const reply = (name) => ({ body: name === 'checkin_enrol' ? { species: 'dog', anchor_date: '2026-01-02', waves: [] } : name === 'checkin_submit' ? 1 : null });
    const p = await mk({ flags: { checkins: true, emails: true }, config: WITH_SUPA, cloud: 'sam', rpc: reply });
    await p.goto(URL + '#pass');
    await settle(p, 400);
    check((await text(p, '#ci-offer')).includes(EN['checkins.privacy_server']), 'signed in, the offer says answers are counted with everyone else\'s');
    await p.click('#ci-offer [data-act="ciopen"]'); await settle(p);
    const shown = (await p.locator('#ci-consent-text').textContent()).replace(/\s+/g, ' ').trim();
    check(shown.includes(EN['checkins.who_server']) && shown.includes(EN['checkins.who_partner']) && shown.includes(EN['checkins.stop_how_server']) && !shown.includes(EN['checkins.who_device']),
      'the consent screen says who sees what: totals for groups of 10 or more, never sold, partners only their own group\'s totals');
    check(await p.locator('#ci-emails').count() === 1 && !(await p.isChecked('#ci-emails')), 'the emails box is there, unticked');
    await p.check('#ci-emails');
    await p.click('[data-act="ciagree"]'); await settle(p, 400);
    const enrol = p.calls.find((c) => c.name === 'checkin_enrol');
    check(enrol && enrol.args.p_species === 'dog' && enrol.args.p_anchor_kind === 'certificate' && enrol.args.p_anchor_date === '2026-01-02' && enrol.args.p_emails === true && enrol.args.p_version === '2026-12' && enrol.args.p_locale === 'en',
      'agreeing calls checkin_enrol', enrol && enrol.args);
    check(enrol && enrol.args.p_wording === shown, 'with the exact wording shown');
    check(enrol && enrol.auth === 'Bearer tok-sam', 'with the person\'s own session');
    check((await store(p)).dog.consent.synced === true, 'and it is marked as sent');
    await at(p, '2026-02-03T09:00:00');
    await p.click('#ci-due [data-act="cianswer"]'); await settle(p);
    check((await text(p, '[data-act="cisend"]')) === EN['checkins.send'], 'the button says Send');
    await fillForm(p, { 'ci-still': 'yes', 'ci-ins': 'unsure', 'ci-beh': ['recall', 'lead'], 'ci-conf': '9' });
    await p.click('[data-act="cisend"]'); await settle(p, 400);
    const sub = p.calls.filter((c) => c.name === 'checkin_submit').pop();
    check(sub && sub.args.p_species === 'dog' && sub.args.p_wave === 1 && JSON.stringify(sub.args.p_answers) === JSON.stringify({ still_have: 'yes', insured: 'unsure', behaviour: ['lead', 'recall'], confidence: 9 }),
      'answering sends only the answers given, as codes', sub && sub.args);
    check(sub && !/Sam|Biscuit|@|TR-ABCD/.test(JSON.stringify(sub.args)), 'and nothing about the person');
    check((await store(p)).dog.answers[1].synced === true && (await text(p, '#view')).includes(EN['checkins.saved_server']), 'it says the answers are sent');
    await show(p, 'me'); await ME.openMeFor(p, '#ci-me-emails');
    await p.uncheck('#ci-me-emails'); await settle(p, 400);
    const em = p.calls.filter((c) => c.name === 'checkin_set_emails').pop();
    check(em && em.args.p_species === 'dog' && em.args.p_emails === false && (await text(p, '#ci-me-msg')) === EN['checkins.emails_off'], 'turning check-in emails off in Me calls checkin_set_emails', em && em.args);
    await p.click('#ci-me [data-act="cistop"]'); await settle(p);
    check((await text(p, '#ci-me')).includes(EN['checkins.stop_server']), 'stopping says the answers are deleted from our records too');
    await p.click('#ci-me [data-act="cistopyes"]'); await settle(p, 400);
    const wd = p.calls.filter((c) => c.name === 'checkin_withdraw').pop();
    check(wd && wd.args.p_species === 'dog' && wd.args.p_wording.includes(EN['checkins.stop_question']), 'and calls checkin_withdraw with the wording shown', wd && wd.args);
    check((await store(p)).dog.consent === null, 'then forgets it here too');
    check(p.outside.every((u) => u.startsWith(SUPA)), 'nothing goes anywhere but the database', p.outside.filter((u) => !u.startsWith(SUPA)));
    await p.context().close();
  }

  /* ---------- 6. Admin console: Outcomes under Insights ---------- */
  const OUTCOMES = {
    min_group: 10, generated_at: '2027-02-01T09:00:00Z', enrolled: 31,
    waves: [
      { wave: 1, species: 'all', suppressed: false, due: 31, answered: 14, skipped: 2, still_have: { yes: 13, no: 1, no_answer: 0 }, not_kept: { rehomed: 1, returned: 0, died: 0, other: 0 },
        vet_registered: { yes: 10, not_yet: 3, no: 0 }, insured: { yes: 9, no: 3, unsure: 1 }, microchip_ok: { yes: 11, no: 1, unsure: 1 }, behaviour_answered: 12,
        behaviour: { barking: 6, none: 4, '=HYPERLINK("x")': 1 }, confidence: { n: 14, median: 7, mean: 6.8 } },
      { wave: 1, species: 'dog', suppressed: true }, { wave: 1, species: 'cat', suppressed: true },
      { wave: 6, species: 'all', suppressed: true }, { wave: 12, species: 'all', suppressed: true }
    ]
  };
  const ADMIN = { calls: [] };
  const adminRpc = (name, args, auth) => {
    ADMIN.calls.push([name, args]);
    const role = /tok-admin/.test(auth || '') ? 'admin' : /tok-mod/.test(auth || '') ? 'moderator' : null;
    if (!role) return { status: 401, body: { message: 'permission denied' } };
    if (name === 'my_admin_role') return { body: role };
    if (name === 'admin_dashboard') return { body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
    if (name === 'admin_insights') return { body: { from: args.p_from, to: args.p_to, installs: 0, events: 0, funnel: [], tests: [], segments: {}, daily: [], records: {} } };
    if (name === 'admin_checkin_outcomes') return role === 'admin' ? { body: OUTCOMES } : { status: 400, body: { message: 'not_admin' } };
    if (name === 'admin_checkin_export') return { body: null };
    return { body: [] };
  };
  {
    const p = await mk({ flags: { checkins: true }, config: WITH_SUPA, cloud: 'admin', rpc: adminRpc, save: null });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('#outcomes #out-w1-all', { timeout: 10000 }).catch(() => {});
    check(await p.locator('#outcomes').count() === 1 && ADMIN.calls.some(([n]) => n === 'admin_checkin_outcomes'), 'the Insights tab has an Outcomes section for admins');
    const all = await text(p, '#out-w1-all');
    check(all.includes('14 answered') && all.includes('Registered with a vet') && all.includes('median 7'), 'a group of 10 or more shows its counts');
    for (const id of ['#out-w1-dog', '#out-w1-cat', '#out-w6-all', '#out-w12-all']) {
      const t = await text(p, id);
      check(/Fewer than 10 answers/.test(t) && !/\d+ answered/.test(t), `${id.slice(5)}: fewer than 10 answers, no numbers`);
    }
    check((await text(p, '#out-enrolled')).includes('31 people'), 'how many take part');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#out-csv')]);
    const csv = fs.readFileSync(await dl.path(), 'utf8');
    const rows = csv.trim().split(/\r\n/);
    const exp = ADMIN.calls.filter(([n]) => n === 'admin_checkin_export').pop();
    check(rows[0].replace(/^﻿/, '') === '"section","measure","group","value"' && rows.includes('"wave_1_all","answered","","14"') && rows.includes('"wave_6_all","suppressed","","fewer than 10 answers"'), 'the CSV has the counts, and says which groups are held back');
    check(!/@|u-|tok-/.test(csv) && csv.includes(`"'=HYPERLINK`), 'counts only, and formula-safe');
    check(exp && exp[1].p_rows === rows.length - 1, 'the download is recorded in the audit log with its row count', exp);
    await p.context().close();
  }
  {
    ADMIN.calls.length = 0;
    const p = await mk({ flags: {}, config: WITH_SUPA, cloud: 'admin', rpc: adminRpc, save: null });
    await p.goto(URL + 'admin/#insights');
    await settle(p, 1500);
    check(await p.locator('#outcomes').count() === 0 && !ADMIN.calls.some(([n]) => n === 'admin_checkin_outcomes'), 'with the flag off, no Outcomes section and nothing asked');
    await p.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('errors []');
})().catch((e) => { console.error(e); process.exit(1); });
