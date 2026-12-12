/* Local help and puppy prep circles: the area stays on the phone, official links per place (and prefilled searches only
   where a parameter is known), the Claude preview with the list blocked, How to choose, partners (hidden while empty,
   labelled when paid), meet-up guidance with accounts off, and meet-ups with a stand-in accounts service: the 18+ gate,
   list, create (contact details blocked), join, names only after joining, report, block, leave and cancel. Badges,
   analytics without personal data, 320px screens and console errors too.
   Run with: NODE_PATH=$(npm root -g) node tests/local.js   (SHOTS=/some/folder also saves phone screenshots there) */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'local');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5189, URL = `http://localhost:${PORT}/`;
const LINKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'local-links.json'), 'utf8'));
/* Meet-ups have their own flag (off by default, for the store builds); these tests run with it on. tests/admin.js checks it off. */
const CONFIG_MEETUPS = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').replace('meetups: false', 'meetups: true');
const PARTNERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'partners.json'), 'utf8'));
const expected = (id) => { const p = LINKS.places[id] || { sets: [], links: [] }; return p.sets.flatMap((s) => LINKS.sets[s]).concat(p.links); };
/* A save that has finished the first run, so the app opens on the Road. */
const SAVE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'sco', road: { seeded: true } };

/* A stand-in accounts service with meet-ups kept in memory. Sam's meet-up in EH6 has two people going. */
const STUB = `(function () {
  var signedIn = !!window.__signedIn, u = signedIn ? { id: "u1" } : null, subs = [], log = window.__cloudLog = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var bad = function (code, message) { return Promise.resolve({ ok: false, error: { code: code, message: message } }); };
  var profile = { first_name: null, adult_confirmed: false, nation: "sco", plans_when: "soon" };
  var n = 0, people = { sam: "Sam", priya: "Priya" };
  var at = function (days, h, m) { var d = new Date(Date.now() + days * 864e5); d.setHours(h, m, 0, 0); return d.toISOString(); };
  var meetups = [
    { id: "m1", title: "Before your puppy: checklists and cake", format: "before", starts_at: at(3, 10, 30), duration_minutes: 60, venue: "Leith Library", area: "EH6", max_people: 6, organiser: "sam", attendees: ["sam", "priya"], status: "open" },
    { id: "m2", title: "Sunday puppy walk", format: "walk", starts_at: at(5, 9, 0), duration_minutes: 45, venue: "Leith Links, east gate", area: "EH6", max_people: 4, organiser: "priya", attendees: ["priya"], status: "open" },
    { id: "m3", title: "Glasgow prep chat", format: "before", starts_at: at(2, 18, 0), duration_minutes: 60, venue: "Mitchell Library", area: "G3", max_people: 8, organiser: "sam", attendees: ["sam"], status: "open" }
  ];
  var blocked = {};
  var view = function (m) {
    var joined = m.attendees.indexOf("me") >= 0;
    return { id: m.id, title: m.title, format: m.format, starts_at: m.starts_at, duration_minutes: m.duration_minutes, venue: m.venue, area: m.area,
      max_people: m.max_people, going: m.attendees.length, joined: joined, mine: m.organiser === "me", status: m.status,
      attendees: joined ? m.attendees.map(function (a) { return { id: "att-" + a, first_name: a === "me" ? profile.first_name : people[a], organiser: a === m.organiser, me: a === "me" }; }) : null };
  };
  var find = function (id) { return meetups.filter(function (m) { return m.id === id; })[0]; };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: u }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function () { return ok({ source: "device" }); },
    listHousehold: function () { return ok({ household: null }); },
    getProfile: function () { log.push("getProfile"); return ok({ profile: profile }); },
    saveProfile: function (p) { log.push("saveProfile:" + JSON.stringify(p)); profile = Object.assign({}, profile, p); return ok(); },
    listMeetups: function (area) {
      log.push("listMeetups:" + area);
      if (!profile.adult_confirmed) return bad("adult_required", "Puppy prep circles are for adults.");
      return ok({ area: area, meetups: meetups.filter(function (m) { return m.area === area && !blocked[m.organiser] && (m.status === "open" || m.attendees.indexOf("me") >= 0); }).map(view) });
    },
    createMeetup: function (m) { log.push("createMeetup:" + JSON.stringify(m)); n++; meetups.push({ id: "new" + n, title: m.title, format: m.format, starts_at: new Date(m.starts_at).toISOString(), duration_minutes: m.duration_minutes, venue: m.venue, area: m.area, max_people: m.max_people, organiser: "me", attendees: ["me"], status: "open" }); return ok({ id: "new" + n }); },
    joinMeetup: function (id) { log.push("joinMeetup:" + id); var m = find(id); if (m.attendees.length >= m.max_people) return bad("meetup_full", "That meet-up is full."); m.attendees.push("me"); return ok(); },
    leaveMeetup: function (id) { log.push("leaveMeetup:" + id); var m = find(id); m.attendees = m.attendees.filter(function (a) { return a !== "me"; }); return ok(); },
    cancelMeetup: function (id) { log.push("cancelMeetup:" + id); find(id).status = "cancelled"; return ok(); },
    reportMeetup: function (id, reason, note) { log.push("reportMeetup:" + id + ":" + reason + ":" + (note || "")); return ok(); },
    reportUser: function (id, att, reason, note) { log.push("reportUser:" + id + ":" + att + ":" + reason); return ok(); },
    blockUser: function (id, att) { log.push("blockUser:" + id + ":" + att); var m = find(id); var who = att ? att.replace("att-", "") : m.organiser; blocked[who] = true; return ok(); }
  };
})();`;

const PARTNER_STUB = { version: 1, partners: [
  { name: 'Calm Paws Training', type: 'trainer', area: 'Edinburgh', offer: '10% off a six-week puppy course.', url: 'https://example.org/calm-paws', paid: true, why: ['ABTC-registered trainer.'] },
  { name: 'Insurance Guide Co', type: 'insurance', area: 'National', offer: 'A plain-English guide to policies.', url: 'https://example.org/guide', referral: true },
  { name: 'Happy Puppies', type: 'other', offer: 'Puppies for sale from our family breeder.', url: 'https://example.org/sale' },
  { name: 'Top Breeders', type: 'breeder', offer: 'Pedigree litters.', url: 'https://example.org/litters' },
  { name: 'Plain web', type: 'vet', offer: 'Not https.', url: 'http://example.org/' },
  { name: 'Old offer', type: 'vet', offer: 'Expired.', url: 'https://example.org/old', until: '2020-01-01' }
] };
const LINK_STUB = { version: 1, checked: '2026-12-10', how_checked: 'Test list.', sets: {}, places: { sco: { sets: [], links: [
  { type: 'vet', name: 'Vet finder with a search', by: 'Test body', url: 'https://vets.example.org/find', query: { param: 'location' } },
  { type: 'trainer', name: 'Trainer finder, already has a query', by: 'Test body', url: 'https://trainers.example.org/search?country=uk', query: { param: 'postcode' } },
  { type: 'class', name: 'No search parameter', by: 'Test body', url: 'https://classes.example.org/' },
  { type: 'rescue', name: 'Not https', by: 'Bad', url: 'http://rescue.example.org/' },
  { type: 'rescue', name: 'Script', by: 'Bad', url: 'javascript:alert(1)' },
  { type: 'shop', name: 'Unknown type', by: 'Bad', url: 'https://shop.example.org/' },
  { type: 'vet', name: 'Bad parameter', by: 'Test body', url: 'https://bad.example.org/', query: { param: 'a&b=c' } }
] } } };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const sent = [];   // every request the page makes, to prove the area is not sent anywhere
  const mk = async ({ stub = false, signedIn = false, links = null, partners = null, preview = false, width = 390, save = SAVE } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Europe/London', locale: 'en-GB' });
    await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript(() => { window.__ev = []; let real; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => window.__ev.push([n, p || {}]); } }); });
    if (signedIn) await ctx.addInitScript(() => { window.__signedIn = true; });
    if (preview) await ctx.addInitScript(() => { window.claude = {}; });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG_MEETUPS }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    if (links) await ctx.route('**/data/local-links.json', (r) => (links === 'block' ? r.abort() : r.fulfill({ contentType: 'application/json', body: JSON.stringify(links) })));
    if (partners) await ctx.route('**/data/partners.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(partners) }));
    /* Outside pages opened from links get a blank page, so nothing leaves this machine. */
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: 'text/html', body: '<p>outside page</p>' }));
    ctx.on('request', (r) => sent.push(r.url() + ' ' + (r.postData() || '')));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *, #tabs *')].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1; }));
  const events = (p) => p.evaluate(() => window.__ev);
  const hrefs = (p) => p.locator('#local-find a[data-ltype]').evaluateAll((ns) => ns.map((n) => n.getAttribute('href')));
  const shot = async (p, name, sel) => { await p.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.hidden = true; }); if (sel) await p.locator(sel).first().evaluate((n) => n.scrollIntoView({ block: 'start' })); await p.waitForTimeout(150); await p.screenshot({ path: path.join(SHOTS, name) }); };

  /* ---------- 1. Road and Me lead to Local ---------- */
  let p = await mk();
  await p.goto(URL);
  check(await p.evaluate(() => S.view) === 'road', 'opens on the Road');
  check(await p.locator('#road ol > li').nth(2).locator('#road-local').count() === 1, 'a Local card sits on the Road straight after stop 2');
  check(await p.locator('#road .stop').count() === 10, 'still ten stops on the road');
  await p.click('#road-local button[data-go="local"]');
  check(await p.evaluate(() => S.view) === 'local' && /Local help/.test(await p.textContent('#view h1')), 'the card opens Local');
  check(await p.locator('#tabs .tab[aria-current="page"]').getAttribute('data-go') === 'road', 'opened from the Road, the Road tab stays lit');
  await p.waitForSelector('#local-find a[data-ltype]');
  await shot(p, '1-local.png');

  /* ---------- 2. The area stays on this phone ---------- */
  sent.length = 0;
  await p.fill('#local-area-in', 'eh6 4ab');
  await p.click('button[data-act="localarea"]');
  check(await p.evaluate(() => S.local.area) === 'EH6', 'a full postcode is cut to its district (EH6)');
  const stored = await p.evaluate(() => localStorage.getItem('trialrun.v1'));
  check(/"area":"EH6"/.test(stored) && !/4AB/i.test(stored), 'only the district is saved, on this device');
  check(/Saved: EH6/.test(await p.textContent('#local-area-msg')), 'the saved area is shown');
  await p.waitForTimeout(300);
  check(!sent.some((x) => /EH6|4AB/i.test(x)), 'the area is not sent anywhere', sent.filter((x) => /EH6/i.test(x)));
  let ev = await events(p);
  check(ev.some((e) => e[0] === 'local_area_set') && !JSON.stringify(ev).includes('EH6'), 'local_area_set is counted, without the area');
  await p.reload();
  check(await p.evaluate(() => S.view === 'local' && S.local.area === 'EH6') && await p.inputValue('#local-area-in') === 'EH6', 'the area is still there after a reload');
  await p.fill('#local-area-in', 'x');
  await p.click('button[data-act="localarea"]');
  check(/postcode district/.test(await p.textContent('#local-area-msg')) && await p.evaluate(() => S.local.area) === 'EH6', 'a one-letter area is refused with a hint');
  await p.fill('#local-area-in', ' leith ');
  await p.press('#local-area-in', 'Enter');
  check(await p.evaluate(() => S.local.area) === 'LEITH', 'Enter saves a town name too');
  await p.click('button[data-act="localclear"]');
  check(await p.evaluate(() => S.local.area) === '' && !/"area":"LEITH"/.test(await p.evaluate(() => localStorage.getItem('trialrun.v1'))), 'Clear removes it');
  await p.fill('#local-area-in', 'EH6'); await p.click('button[data-act="localarea"]');

  /* ---------- 3. Official links for each place ---------- */
  let allOk = true;
  for (const id of Object.keys(LINKS.places)) {
    await p.evaluate((n) => { S.nation = n; render(); }, id);
    const want = expected(id).map((l) => l.url), got = await hrefs(p);
    if (JSON.stringify(want.slice().sort()) !== JSON.stringify(got.slice().sort())) { allOk = false; errs.push('FAIL links for ' + id + ' ' + JSON.stringify({ want, got })); }
    if (!want.length && !/not checked official links/.test(await p.textContent('#local-find'))) { allOk = false; errs.push('FAIL no "not checked yet" message for ' + id); }
  }
  check(allOk, 'every place shows exactly its links from data/local-links.json (' + Object.keys(LINKS.places).length + ' places)');
  check(Object.values(LINKS.sets).flat().concat(Object.values(LINKS.places).flatMap((x) => x.links)).every((l) => /^https:\/\//.test(l.url) && !l.query), 'every shipped link is https, with no prefilled search (none could be confirmed)');
  await p.evaluate(() => { S.nation = 'sco'; render(); });
  check(await p.locator('#local-find a[href="https://findavet.rcvs.org.uk/find-a-vet-practice/"]').count() === 1 && await p.locator('#local-find a[href="https://www.mygov.scot/find-your-local-council"]').count() === 1, 'Scotland: RCVS Find a Vet and the mygov.scot council finder');
  check(await p.locator('#local-find a[href="https://www.rspca.org.uk/findapet"]').count() === 0, 'Scotland does not get the RSPCA (England and Wales)');
  check(await p.locator('#local-find a[target="_blank"][rel~="noopener"]').count() === await p.locator('#local-find a').count(), 'links open in a new tab, without access back to the app');
  check(/Search there for EH6/.test(await p.textContent('#local-find')), 'without a known search parameter, people are told what to search for');
  check(/checked 2026-12-10/.test(await p.textContent('#local-find')), 'the date the links were checked is shown');
  await shot(p, '2-find-help.png', '#local-find');

  /* ---------- 4. "Found my local vet" ---------- */
  check(await p.locator('button[data-act="localvet"]').isDisabled(), 'the "found a vet" button waits until a vet finder has been opened');
  const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('#local-find a[data-ltype="vet"] >> nth=0')]);
  await pop.close();
  check(!(await p.locator('button[data-act="localvet"]').isDisabled()), 'after opening a vet finder it can be pressed');
  ev = await events(p);
  const opened = ev.filter((e) => e[0] === 'local_link_opened');
  check(opened.length === 1 && JSON.stringify(opened[0][1]) === '{"type":"vet"}', 'local_link_opened sends the type only', opened);
  await p.click('button[data-act="localvet"]');
  check(await p.evaluate(() => S.local.vet && !!S.badges.localvet) && /New badge: Found my local vet/.test(await p.textContent('#toast')), 'marking it earns "Found my local vet"');
  check(/found a vet you'd use/.test(await p.textContent('#local-vet')), 'and the card says so');

  /* ---------- 5. How to choose, prep circle guidance, no partners ---------- */
  const choose = await p.locator('#local-choose details').evaluateAll((ns) => ns.map((n) => n.dataset.choose));
  check(JSON.stringify(choose) === '["vet","trainer","class","rescue","breeder"]', 'How to choose covers vet, trainer, class, rescue and breeder checks');
  await p.locator('#local-choose details[data-choose="trainer"] summary').click();
  await p.locator('#local-choose details[data-choose="breeder"] summary').click();
  const ct = await p.textContent('#local-choose');
  check(/reward-based/.test(ct) && /with its mother/.test(ct) && /Action Fraud/.test(ct), 'the advice comes from the lessons (reward-based training, see the mother, never pay first)');
  await shot(p, '3-how-to-choose.png', '#local-choose');
  check(await p.locator('#fmt-before').isVisible() && await p.locator('#fmt-walk').isVisible(), 'both prep circle formats are explained with accounts off');
  check(/Lead on/.test(await p.textContent('#fmt-walk')) && /Pick up/.test(await p.textContent('#fmt-walk')), 'walk etiquette is listed');
  check(/not switched on yet/.test(await p.textContent('#circles-off')) && await p.locator('[data-mt]').count() === 0, 'meet-up actions are hidden while accounts are off');
  await shot(p, '4-prep-circles.png', '#circles');
  check(await p.locator('#partners').count() === 0 && PARTNERS.partners.length === 0, 'Partners is hidden while partners.json is empty (as shipped)');
  check(!(await overflow(p)), 'no sideways overflow at 390px');

  /* ---------- 6. Me: the Local card, badges ---------- */
  await p.click('#tabs .tab[data-go="me"]');
  check(await p.locator('#me-local').count() === 1 && /EH6/.test(await p.textContent('#me-local')), 'Me has a Local card with the saved area');
  const shelf = await p.locator('#badges .shelf li').allTextContents();
  check(shelf.some((t) => /Found my local vet/.test(t)) && !shelf.some((t) => /prep circle/.test(t)), '"Joined a prep circle" is not on the shelf while accounts are off');
  await ME.openMeFor(p, '#me-local');
  await p.click('#me-local button[data-go="local"]');
  check(await p.locator('#tabs .tab[aria-current="page"]').getAttribute('data-go') === 'me', 'opened from Me, the Me tab stays lit');
  await p.click('#view > button[data-go="me"]');
  check(await p.evaluate(() => S.view) === 'me', 'Back returns to Me');
  await p.goto(URL + '#local');
  check(await p.evaluate(() => S.view) === 'local', 'the #local link opens Local');
  await p.context().close();

  /* ---------- 7. 320px ---------- */
  p = await mk({ width: 320, save: Object.assign({}, SAVE, { local: { area: 'EH6' } }) });
  await p.goto(URL + '#local');
  await p.waitForSelector('#local-find a[data-ltype]');
  check(!(await overflow(p)), 'no sideways overflow at 320px');
  await p.goto(URL);
  check(!(await overflow(p)), 'no sideways overflow on the Road at 320px with the Local card');
  await p.context().close();

  /* ---------- 8. Prefilled searches, only where a parameter is known; bad entries dropped ---------- */
  p = await mk({ links: LINK_STUB, save: Object.assign({}, SAVE, { local: { area: 'EH6' } }) });
  await p.goto(URL + '#local');
  await p.waitForSelector('#local-find a[data-ltype]');
  const h = await hrefs(p);
  check(JSON.stringify(h) === JSON.stringify(['https://vets.example.org/find?location=EH6', 'https://bad.example.org/', 'https://trainers.example.org/search?country=uk&postcode=EH6', 'https://classes.example.org/']), 'a known parameter is filled in (with ? or &), others are left alone, and bad links are dropped', h);
  check(/Opens with EH6 filled in/.test(await p.textContent('#local-find')), 'it says when the area will be filled in');
  await p.click('button[data-act="localclear"]');
  check(JSON.stringify(await hrefs(p)) === JSON.stringify(['https://vets.example.org/find', 'https://bad.example.org/', 'https://trainers.example.org/search?country=uk', 'https://classes.example.org/']), 'with no area saved, nothing is added');
  await p.context().close();

  /* ---------- 9. Partners, with a stub list ---------- */
  p = await mk({ partners: PARTNER_STUB });
  await p.goto(URL + '#local');
  await p.waitForSelector('#partners');
  const names = await p.locator('#partners ul.partners > li b').allTextContents();
  check(JSON.stringify(names) === '["Calm Paws Training","Insurance Guide Co"]', 'only vetted entries show: breeders, puppy sellers, non-https and expired offers are dropped', names);
  const pt = await p.textContent('#partners');
  check(/Paid partnership/.test(pt) && /Referral link — we may earn a fee/.test(pt), 'paid and referral labels are shown');
  check(await p.locator('#partners a[rel~="sponsored"]').count() === 2, 'paid and referral links are marked sponsored');
  await p.locator('#partners details summary').first().click();
  check(/Why they're here/.test(pt) && /Reward-based methods only/.test(await p.textContent('#partners')) && /ABTC-registered/.test(await p.textContent('#partners')), '"Why they\'re here" shows the vetting criteria');
  await p.context().close();

  /* ---------- 10. Claude preview: the list is blocked, the section still works ---------- */
  p = await mk({ preview: true, links: 'block' });
  await p.goto(URL + '#local');
  await p.waitForTimeout(300);
  check(/cannot load here/.test(await p.textContent('#local-find')), 'in the preview the links card explains, rather than breaking');
  check(await p.locator('#local-choose details').count() === 5 && await p.locator('#fmt-walk').count() === 1, 'How to choose and the prep circle guidance still show');
  await p.fill('#local-area-in', 'EH6'); await p.click('button[data-act="localarea"]');
  check(await p.evaluate(() => S.local.area) === 'EH6', 'the area can still be saved');
  await p.context().close();
  p = await mk({ links: 'block' });
  await p.goto(URL + '#local');
  await p.waitForTimeout(400);
  check(/cannot load here/.test(await p.textContent('#local-find')), 'a list that fails to load is handled the same way');
  await p.context().close();

  /* ---------- 11. An old save without the Local fields ---------- */
  p = await mk({ save: { v: 1, view: 'home', name: 'Old', breed: 'lab', nation: 'eng', learn: { done: { 1: true } } } });
  await p.goto(URL + '#local');
  check(await p.evaluate(() => S.local.area === '' && S.local.vet === false && S.view === 'local'), 'an older save loads with empty Local settings');
  await p.context().close();

  /* ---------- 12. Meet-ups with accounts on (stand-in service) ---------- */
  p = await mk({ stub: true });
  await p.goto(URL + '#local');
  check(/Sign in to see meet-ups/.test(await p.textContent('#circles')), 'signed out: asked to sign in first');
  await p.context().close();

  p = await mk({ stub: true, signedIn: true, save: Object.assign({}, SAVE, { local: { area: 'EH6' } }) });
  await p.goto(URL + '#local');
  await p.waitForSelector('#comm-gate');
  check(await p.evaluate(() => window.__cloudLog.includes('getProfile') && !window.__cloudLog.some((x) => /^listMeetups/.test(x))), '18+ gate: nothing is listed before the profile says 18 or over');
  await p.fill('#comm-first', 'Alice Smith');
  await p.click('button[data-mt="gate"]');
  check(/adults only/.test(await p.textContent('#comm-msg')) && !(await p.evaluate(() => window.__cloudLog.some((x) => /^saveProfile/.test(x)))), 'without ticking "I am 18 or over", nothing is saved');
  await p.check('#comm-adult');
  await p.click('button[data-mt="gate"]');
  await p.waitForSelector('ul.meetups');
  const saved = await p.evaluate(() => window.__cloudLog.find((x) => /^saveProfile/.test(x)));
  check(/"first_name":"Alice"/.test(saved) && /"adult_confirmed":true/.test(saved) && /"plans_when":"soon"/.test(saved), 'confirming saves the first name only and 18+, keeping the rest of the profile', saved);
  check(await p.evaluate(() => window.__cloudLog.includes('listMeetups:EH6')), 'meet-ups are listed for the area (EH6)');
  check(await p.locator('li.meetup').count() === 2, 'two meet-ups near EH6, none from elsewhere');
  const m1 = p.locator('li.meetup[data-meetup="m1"]');
  check(/2 going/.test(await m1.textContent()) && !/Sam|Priya/.test(await p.textContent('#meetups')), 'before joining: a count, no names');
  await shot(p, '5-meetups.png', '#meetups');
  await m1.locator('button[data-mt="join"]').click();
  await p.waitForSelector('li.meetup[data-meetup="m1"] ul.people');
  const ppl = await p.locator('li.meetup[data-meetup="m1"] ul.people').textContent();
  check(/Sam \(organiser\)/.test(ppl) && /Priya/.test(ppl) && /Alice \(you\)/.test(ppl), 'after joining: first names of fellow attendees');
  check(await p.evaluate(() => S.local.circle && !!S.badges.circle), 'joining earns "Joined a prep circle"');
  check(/You've joined/.test(await p.textContent('#comm-msg')), 'a plain message confirms it');

  // Create: contact details and home addresses are blocked before anything is sent
  await p.click('button[data-mt="new"]');
  const tryCreate = async (title, venue, conduct = true) => {
    await p.fill('#mu-title', title); await p.fill('#mu-venue', venue);
    if (conduct) await p.check('#mu-conduct'); else await p.uncheck('#mu-conduct');
    await p.click('button[data-mt="create"]');
    return p.textContent('#comm-msg');
  };
  const creates = () => p.evaluate(() => window.__cloudLog.filter((x) => /^createMeetup/.test(x)).length);
  check(/phone numbers/.test(await tryCreate('Text me on 07700 900123', 'Leith Library')) && await creates() === 0, 'a phone number in the title is blocked');
  check(/exact addresses/.test(await tryCreate('Puppy prep chat', '12 Ferry Road')) && await creates() === 0, 'a house-number address as the venue is blocked');
  check(/exact addresses/.test(await tryCreate('Puppy prep chat', 'My house')) && await creates() === 0, '"my house" is blocked');
  check(/exact addresses/.test(await tryCreate('Puppy prep chat', 'Cafe, EH6 4AB')) && await creates() === 0, 'a full postcode is blocked');
  check(/code of conduct/.test(await tryCreate('Puppy prep chat', 'Leith Library', false)) && await creates() === 0, 'the organiser code of conduct must be accepted');
  await p.selectOption('#mu-format', 'walk'); await p.selectOption('#mu-max', '4');
  await tryCreate('Saturday puppy walk', 'Leith Links, east gate');
  await p.waitForSelector('li.meetup button[data-mt="cancel"]');
  const made = JSON.parse((await p.evaluate(() => window.__cloudLog.find((x) => /^createMeetup/.test(x)))).slice(13));
  check(made.format === 'walk' && made.max_people === 4 && made.area === 'EH6' && made.conduct_version === '2026-12', 'a good meet-up is created with the code of conduct version', made);
  check(/is listed/.test(await p.textContent('#comm-msg')) && await p.locator('li.meetup').count() === 3, 'it appears in the list');

  // Report a meet-up and a person, block, leave, cancel
  await p.locator('li.meetup[data-meetup="m2"] button[data-mt="reportmeetup"]').click();
  await p.selectOption('#rp-reason', 'home_address'); await p.fill('#rp-note', 'The venue looks like a house');
  await p.click('button[data-mt="sendreport"]');
  await p.waitForFunction(() => /moderator will look/.test(document.querySelector('#comm-msg')?.textContent || ''));
  check(await p.evaluate(() => window.__cloudLog.includes('reportMeetup:m2:home_address:The venue looks like a house')), 'a meet-up can be reported with a reason and a note');
  await p.locator('li.meetup[data-meetup="m1"] ul.people button[data-mt="reportuser"]').first().click();
  await p.selectOption('#rp-reason', 'harassment');
  await p.click('button[data-mt="sendreport"]');
  await p.waitForFunction(() => window.__cloudLog.some((x) => /^reportUser/.test(x)));
  check(await p.evaluate(() => window.__cloudLog.includes('reportUser:m1:att-sam:harassment')), 'a person can be reported (by their attendee id, never an account id)');
  await p.locator('li.meetup[data-meetup="m2"] button[data-mt="block"]').click();
  await p.waitForFunction(() => window.__cloudLog.some((x) => /^blockUser/.test(x)));
  await p.waitForFunction(() => !document.querySelector('li.meetup[data-meetup="m2"]'));
  check(await p.evaluate(() => window.__cloudLog.includes('blockUser:m2:null')), 'blocking the organiser hides their meet-ups');
  await p.locator('li.meetup[data-meetup="m1"] button[data-mt="leave"]').click();
  await p.waitForFunction(() => window.__cloudLog.includes('leaveMeetup:m1'));
  await p.waitForSelector('li.meetup[data-meetup="m1"] button[data-mt="join"]');
  check(!/Priya/.test(await p.textContent('#meetups')), 'after leaving, names are hidden again');
  await p.locator('li.meetup button[data-mt="cancel"]').click();
  await p.waitForFunction(() => window.__cloudLog.some((x) => /^cancelMeetup/.test(x)));
  await p.waitForFunction(() => /Cancelled/.test(document.querySelector('#meetups')?.textContent || ''));
  check(true, 'the organiser can cancel, and it shows as cancelled');

  // Analytics: names, places, notes and titles never leave in events
  ev = await events(p);
  const names2 = ev.map((e) => e[0]);
  check(['meetup_joined', 'meetup_created', 'report_sent'].every((n) => names2.includes(n)), 'meetup_joined, meetup_created and report_sent are counted', names2);
  check(!/EH6|Alice|Sam|Priya|Leith|house|Saturday/i.test(JSON.stringify(ev)), 'events carry no names, places, titles or notes', ev);
  await p.click('#tabs .tab[data-go="me"]');
  check((await p.locator('#badges .shelf li.on').allTextContents()).some((t) => /Joined a prep circle/.test(t)), 'with accounts on, the prep circle badge is on the shelf');
  await p.context().close();

  /* ---------- 13. Meet-ups at 320px ---------- */
  p = await mk({ stub: true, signedIn: true, width: 320, save: Object.assign({}, SAVE, { local: { area: 'EH6' } }) });
  await p.goto(URL + '#local');
  await p.waitForSelector('#comm-gate');
  await p.check('#comm-adult'); await p.fill('#comm-first', 'Alice'); await p.click('button[data-mt="gate"]');
  await p.waitForSelector('ul.meetups');
  await p.locator('li.meetup[data-meetup="m1"] button[data-mt="join"]').click();
  await p.waitForSelector('ul.people');
  await p.click('button[data-mt="new"]');
  check(!(await overflow(p)), 'no sideways overflow at 320px with meet-ups, names and the create form');
  await p.context().close();

  console.log('errors', JSON.stringify(errs));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
