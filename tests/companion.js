/* "Puppy's here" companion (companion flag, off by default; docs/companion.md).
   Checks: flag off changes nothing (no module fetched, no card, nothing stored); setting up a record from Me (and the
   certificate); the week-by-week plan; the socialisation checklist with notes; each log (toilet, sleep, meal, weight),
   the plain-fact patterns and the "Contact your vet" message; the weight chart and its table; dates the person enters,
   with phone reminders (a stand-in for the local notifications plugin), browser notifications and the .ics file; the
   vet summary (print layout and text); kitten mode; and the account copy with household sharing against a stand-in for
   the 0023 functions (the same rules: owner and household members read, members add, only the owner shares or
   deletes). axe runs on every companion screen. Fixed time: Monday 14 December 2026, 10:00, London. */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const NOW = '2026-12-14T10:00:00';
const SAVE = { v: 1, view: 'me', onboard: { done: true, step: 'done' }, breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const HID = 'b2200000-0000-0000-0000-000000000001';
const ADA = 'a1100000-0000-0000-0000-00000000000a', BEN = 'a1100000-0000-0000-0000-00000000000b';
const HOUSE = [{ user_id: ADA, display_name: 'Ada Lovelace', role: 'owner' }, { user_id: BEN, display_name: 'Ben Smith', role: 'member' }];

/* ---------- A stand-in for the 0023 functions (companion_save_pet, _push, _pull, _delete_pet) ---------- */
class Fake {
  constructor() { this.pets = new Map(); this.entries = new Map(); this.calls = []; }
  err(code) { return { ok: false, error: { code, message: code } }; }
  can(uid, p) { return p && (p.owner === uid || (p.household === HID && HOUSE.some((m) => m.user_id === uid))); }
  handle(uid, m, a) {
    this.calls.push(m);
    const now = Date.now();
    switch (m) {
      case 'companionSavePet': {
        const x = a[0], cur = this.pets.get(x.id);
        if (x.household && !HOUSE.some((h) => h.user_id === uid)) return this.err('not_household_member');
        if (!cur) {
          if ([...this.pets.values()].filter((p) => p.owner === uid).length >= 5) return this.err('too_many_pets');
          this.pets.set(x.id, { id: x.id, owner: uid, household: x.household || null, species: x.species, name: x.name, born: x.born, age_weeks: x.age_weeks, arrived: x.arrived, updated: x.updated, srv: now });
          return { ok: true, data: { id: x.id, mine: true, household_id: x.household || null } };
        }
        if (!this.can(uid, cur)) return this.err('not_allowed');
        if (x.updated >= cur.updated) Object.assign(cur, { species: x.species, name: x.name, born: x.born, age_weeks: x.age_weeks, arrived: x.arrived, updated: x.updated, srv: now }, cur.owner === uid ? { household: x.household || null } : {});
        return { ok: true, data: { id: cur.id, mine: cur.owner === uid, household_id: cur.household } };
      }
      case 'companionPush': {
        const [pid, list] = a, p = this.pets.get(pid);
        if (!this.can(uid, p)) return this.err('not_allowed');
        let n = 0;
        for (const e of list) {
          const cur = this.entries.get(e.id);
          if (cur && (cur.updated > e.updated || cur.deleted)) continue;
          if (cur && cur.pet !== pid) continue;
          this.entries.set(e.id, { id: e.id, pet: pid, kind: e.kind, at: e.at, data: e.deleted ? {} : e.data, deleted: e.deleted, updated: e.updated, by: cur ? cur.by : uid, srv: now }); n++;
        }
        return { ok: true, data: n };
      }
      case 'companionPull': {
        const since = a[0] ? Date.parse(a[0]) : 0;
        const pets = [...this.pets.values()].filter((p) => this.can(uid, p));
        const ids = new Set(pets.map((p) => p.id));
        return { ok: true, data: { now: new Date(now).toISOString(), more: false,
          pets: pets.map((p) => ({ id: p.id, species: p.species, name: p.name, born: p.born, age_weeks: p.age_weeks, arrived: p.arrived, household_id: p.household, mine: p.owner === uid, updated: p.updated })),
          entries: [...this.entries.values()].filter((e) => ids.has(e.pet) && e.srv > since).map((e) => ({ id: e.id, pet: e.pet, kind: e.kind, at: e.at, data: e.data, deleted: e.deleted, updated: e.updated, mine: e.by === uid })) } };
      }
      case 'companionDeletePet': {
        const p = this.pets.get(a[0]);
        if (!p || p.owner !== uid) return this.err('not_allowed');
        this.pets.delete(p.id); for (const [id, e] of this.entries) if (e.pet === p.id) this.entries.delete(id);
        return { ok: true, data: true };
      }
    }
    return this.err('unknown');
  }
}
const STUB = `(function () {
  var subs = [], uid = window.__uid || null, ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var bus = function (m, a) { return window.__bus(uid, m, JSON.parse(JSON.stringify(a))); };
  window.TRCloud = {
    enabled: true,
    COMPANION_CODES: ["not_household_member", "too_many_pets", "too_many_entries"],
    init: function () { return ok({ user: uid ? { id: uid } : null }); },
    user: function () { return uid ? { id: uid } : null; },
    onChange: function (f) { subs.push(f); return function () {}; },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "local", state: s }); },
    acceptInvite: function () { return ok({}); },
    listHousehold: function () { return ok({ household: { id: "${HID}", name: "Us", my_role: uid === "${ADA}" ? "owner" : "member",
      members: ${JSON.stringify(HOUSE)}.map(function (m) { return Object.assign({ is_me: m.user_id === uid }, m); }) } }); },
    companionSavePet: function (p) { return bus("companionSavePet", [p]); },
    companionPush: function (id, list) { return bus("companionPush", [id, list]); },
    companionPull: function (since) { return bus("companionPull", [since]); },
    companionDeletePet: function (id) { return bus("companionDeletePet", [id]); }
  };
})();`;
/* A stand-in for the Capacitor local notifications plugin (the iOS and Android apps). */
const NATIVE = () => {
  const pending = new Map();
  window.__ln = { scheduled: [], cancelled: [], pending };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { LocalNotifications: {
    requestPermissions: async () => ({ display: 'granted' }),
    checkPermissions: async () => ({ display: 'granted' }),
    schedule: async (o) => { for (const n of o.notifications) { pending.set(n.id, n); window.__ln.scheduled.push(n); } return {}; },
    getPending: async () => ({ notifications: [...pending.values()].map((n) => ({ id: n.id })) }),
    cancel: async (o) => { for (const n of o.notifications) { pending.delete(n.id); window.__ln.cancelled.push(n.id); } },
    addListener: () => ({ remove() {} })
  } } };
};

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const fake = new Fake();
  const pages = [];
  const mk = async ({ flags = { companion: true }, save = SAVE, uid = null, cloud = false, native = false, time = NOW, width = 400, locale = 'en-GB' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 860 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block', acceptDownloads: true });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (native) await ctx.addInitScript(NATIVE);
    await ctx.addInitScript((u) => { window.__uid = u; }, uid);
    const cfg = `window.TR_CONFIG = { supabaseUrl: ${cloud ? '"https://demo.supabase.co"' : '""'}, supabaseAnonKey: ${cloud ? '"public"' : '""'}, siteUrl: "", flags: Object.assign({ sim2: false }, ${JSON.stringify(flags)}) };`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cfg }));
    if (cloud) {
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
      await ctx.exposeBinding('__bus', (src, u, m, a) => fake.handle(u, m, a));
    }
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load|Service Worker registration blocked|favicon/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    if (time) await p.clock.install({ time: new Date(time) });
    pages.push(p);
    return p;
  };
  const go = (p, v) => p.evaluate((v) => { TR.go(v); }, v);
  const text = (p, sel = '#view') => p.locator(sel).innerText();
  const until = async (p, fn, arg, label) => { if (await waitUntil(p, fn, arg)) return true; errs.push('TIMEOUT ' + label); return false; };   /* tests/lib/until.js */
  const axed = new Set();
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' ') + ' ' + n.html.slice(0, 120));
    axed.add(label);
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };
  /* No health advice anywhere in the companion's own wording: the words a diagnosis or a prescription would need. */
  const ADVICE = /\b(diagnos\w*|abnormal|symptom\w*|should (give|vaccinate|worm)|dose of|mg\b|overdue|underweight|overweight|too (light|heavy)|is normal|not normal|infection|parasite)/i;

  /* 1. Flag off (as shipped): nothing changes. */
  {
    const p = await mk({ flags: {} });
    await p.goto(URL + '#me');
    await p.waitForTimeout(300);
    check(await p.locator('#cmp-me').count() === 0, 'flag off: no companion card on Me');
    check(!p.fetched.some((u) => /features\/companion\/|strings-companion|content\/en\/companion\.json|css\/companion\.css$/.test(u)), 'flag off: no companion module, wording, content or stylesheet is fetched', p.fetched.filter((u) => /companion/.test(u)));
    check(await p.evaluate(() => !('companion' in TR.VIEWS) && !TR.hasT('companion.open') && localStorage.getItem('trialrun.companion.v1') === null), 'flag off: no companion screens, no wording, nothing stored');
    await go(p, 'companion'); await p.waitForTimeout(200);
    check(await p.evaluate(() => TR.S.view !== 'companion' || !document.querySelector('#cmp-setup')), 'flag off: #companion does not open anything');
    await p.context().close();
  }

  /* 2. Set up from Me. */
  const p = await mk();
  await p.goto(URL + '#me');
  await until(p, () => document.querySelector('#cmp-me'), null, 'Me card');
  check(/Has your puppy arrived\?/.test(await text(p, '#cmp-me')), 'Me: "Has your puppy arrived?" card');
  await p.click('#cmp-me button[data-go="companion-setup"]');
  await until(p, () => document.querySelector('#cmp-setup'), null, 'set-up form');
  check(await p.inputValue('#cmp-name') === 'Biscuit', 'set-up: the name starts as the course puppy\'s name');
  check(/never gives medical advice/.test(await text(p)), 'set-up: says the app is records only, never medical advice');
  await axe(p, 'set-up');
  await p.fill('#cmp-name', '');
  await p.click('button[data-act="cmpsetup"]');
  check(/Add a name/.test(await text(p, '#cmp-setup-msg')), 'set-up: a name is needed');
  await p.fill('#cmp-name', 'Biscuit');
  await p.fill('#cmp-arrived', '2026-12-10');
  await p.fill('#cmp-born', '2026-12-11');
  await p.click('button[data-act="cmpsetup"]');
  check(/before the date they came home/.test(await text(p, '#cmp-setup-msg')), 'set-up: a date of birth after arrival is refused');
  await p.click('button[data-act="cmpborn"][data-known="0"]');
  check(await p.locator('#cmp-age').count() === 1 && await p.inputValue('#cmp-name') === 'Biscuit' && await p.inputValue('#cmp-arrived') === '2026-12-10', 'set-up: "I don\'t know the date of birth" asks for an age instead, keeping what was typed');
  await p.click('button[data-act="cmpborn"][data-known="1"]');
  await p.fill('#cmp-born', '2026-10-12');
  await p.click('button[data-act="cmpsetup"]');
  await until(p, () => TR.S.view === 'companion' && document.querySelector('#cmp-quick'), null, 'today screen');
  const pet = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.companion.v1')).pet);
  check(pet && pet.name === 'Biscuit' && pet.species === 'dog' && pet.born === '2026-10-12' && pet.arrived === '2026-12-10', 'set-up: the record is saved on the device', pet);
  check(/Biscuit at home/.test(await text(p)) && /9 weeks old · 4 days at home/.test(await text(p, '#cmp-ageline')), 'today: name, age (9 weeks) and days at home', await text(p, '#cmp-ageline'));
  check(/This week: Getting to know the house/.test(await text(p)) && /Draft: waiting for review/.test(await text(p)), 'today: this week of the plan (week 9), labelled as a draft');
  await axe(p, 'today');
  await go(p, 'me'); await p.waitForTimeout(100);
  check(/Biscuit’s companion|Biscuit's companion/.test(await text(p, '#cmp-me')), 'Me: the card now opens Biscuit\'s companion');

  /* 3. The plan. */
  await go(p, 'companion-plan');
  const plan = await p.evaluate(() => ({ n: document.querySelectorAll('.cmp-weeks > li').length, cur: (document.querySelector('.cmp-weeks > li[aria-current="true"] h2') || {}).textContent || '', nav: !!document.querySelector('.cmp-nav [aria-current="page"][data-go="companion-plan"]') }));
  check(plan.n === 9 && /Week 9/.test(plan.cur) && plan.nav, 'plan: weeks 8 to 16, with this week marked', plan);
  check(/Draft/.test(await text(p)) && !ADVICE.test(await text(p)), 'plan: labelled as a draft, no health advice');
  await axe(p, 'plan');

  /* 4. The socialisation checklist. */
  await go(p, 'companion-social');
  const boxes = p.locator('button[data-act="cmptick"]');
  check(await boxes.count() === 24 && /0 of 24 ticked/.test(await text(p)), 'checklist: 24 items in six groups, none ticked', await boxes.count());
  { const h = await p.locator('#view h2.h3').allInnerTexts(); check(['Sights', 'Sounds', 'Surfaces', 'People', 'Handling', 'Other animals'].every((g) => h.includes(g)), 'checklist: sights, sounds, surfaces, people, handling, other animals', h); }
  await p.click('button[data-item="dog-sounds-hoover"]');
  check(await p.getAttribute('button[data-item="dog-sounds-hoover"]', 'aria-checked') === 'true' && /1 of 24 ticked/.test(await text(p)), 'checklist: ticking an item (a checkbox) counts it');
  await p.fill('#cmp-tn-dog-sounds-hoover', 'Watched from the sofa, relaxed');
  await p.click('button[data-act="cmptnote"][data-item="dog-sounds-hoover"]');
  check(await p.evaluate(() => TR.entries('social').some((e) => e.data.item === 'dog-sounds-hoover' && e.data.note === 'Watched from the sofa, relaxed')), 'checklist: a note is kept with the tick');
  await p.click('button[data-item="dog-surfaces-grass"]'); await p.click('button[data-item="dog-surfaces-grass"]');
  check(await p.getAttribute('button[data-item="dog-surfaces-grass"]', 'aria-checked') === 'false' && /1 of 24 ticked/.test(await text(p)), 'checklist: a tick can be taken back');
  check(!ADVICE.test(await text(p)), 'checklist: no health advice');
  await axe(p, 'checklist');

  /* 5. Logs: one tap each, at "now" or an earlier time. */
  await go(p, 'companion');
  const log = async (sel, time) => { if (time) await p.fill('#cmp-time', time); await p.click(sel); await p.waitForTimeout(50); };
  await log('button[data-act="cmpsleep"]', '07:00');
  await log('button[data-act="cmpwake"]', '08:30');
  await log('button[data-kind="toilet"][data-what="wee"][data-place="outside"]', '08:40');
  await log('button[data-kind="meal"][data-ate="all"]', '08:50');
  await log('button[data-kind="toilet"][data-what="poo"][data-place="outside"]', '09:05');
  await log('button[data-kind="toilet"][data-what="wee"][data-place="inside"]', '09:40');
  await log('button[data-kind="sleep"][data-type="waking"]', '03:10');
  await log('button[data-kind="meal"][data-ate="some"]');
  check(/Logged: Ate some/.test(await text(p, '#cmp-log-msg')), 'logs: one tap logs a meal now, and says so');
  await p.fill('#cmp-time', '11:30'); await p.click('button[data-kind="meal"][data-ate="none"]');
  check(/later than now/.test(await text(p, '#cmp-log-msg')), 'logs: a time still to come is refused');
  await p.fill('#cmp-kg', '200'); await p.click('button[data-act="cmpweight"]');
  check(/Enter a weight in kg/.test(await text(p, '#cmp-log-msg')), 'logs: a weight out of range is refused');
  await p.fill('#cmp-time', ''); await p.fill('#cmp-kg', '4.2'); await p.click('button[data-act="cmpweight"]');
  const counts = await p.evaluate(() => ({ toilet: TR.entries('toilet').length, sleep: TR.entries('sleep').length, meal: TR.entries('meal').length, weight: TR.entries('weight').length, nap: TR.entries('sleep').find((e) => e.data.type === 'nap') }));
  check(counts.toilet === 3 && counts.sleep === 2 && counts.meal === 2 && counts.weight === 1, 'logs: toilet, sleep, meal and weight entries saved', counts);
  check(counts.nap && counts.nap.data.end - counts.nap.at === 90 * 60000, 'logs: falling asleep then waking records a 1 h 30 min sleep', counts.nap);
  /* Earlier weights, for the chart. */
  await p.evaluate(() => { const d = 864e5, n = Date.now(); TR.addEntry('weight', { kg: 3.1 }, n - 4 * d); TR.addEntry('weight', { kg: 3.6, note: 'At the vet' }, n - 2 * d); });
  await p.click('button[data-act="cmpworry"]');
  check(await p.locator('#cmp-worry').isVisible() && /Contact your vet/.test(await text(p, '#cmp-worry')) && await p.evaluate(() => document.activeElement && document.activeElement.id === 'cmp-worry'), '"Worried?" shows "Contact your vet", and takes the focus');
  await go(p, 'companion-logs');
  await p.click('button[data-act="cmprange"][data-r="1"]');
  const facts = await p.locator('.cmp-facts li').allInnerTexts();
  check(facts.includes('Toilet trips: 3. In the right place: 2. Accidents: 1.') && facts.includes('Toilet trips within 30 minutes of waking up: 1 of 3.') && facts.some((f) => /^Toilet trips within 30 minutes of a meal: \d of 3\.$/.test(f)) && facts.some((f) => /^Accidents by time of day: morning 1/.test(f)), 'logs: patterns are plain counts (toilet trips, after waking, after a meal)', facts);
  check(facts.includes('Naps: 1. Night sleeps: 0. Night wakings: 1.') && facts.includes("Meals: 2. Ate it all: 1. Ate some: 1. Didn't eat: 0."), 'logs: sleep and meal facts', facts);
  check(!facts.some((f) => ADVICE.test(f)) && !ADVICE.test(await text(p)), 'logs: no diagnosis or advice in the patterns');
  await p.click('button[data-act="cmprange"][data-r="7"]');
  /* The weight chart and its table alternative. */
  const chart = await p.evaluate(() => { const s = document.querySelector('svg.cmp-chart'); return s && { role: s.getAttribute('role'), label: (s.querySelector('title') || {}).textContent, dots: s.querySelectorAll('.dot').length, tips: [...s.querySelectorAll('.dot title')].map((x) => x.textContent) }; });
  check(chart && chart.role === 'img' && chart.dots === 3 && /3 weights .* first 3.1 kg, latest 4.2 kg/.test(chart.label), 'weight: the chart is one labelled image with a marker for each weight', chart);
  const rows = await p.locator('#cmp-weights tbody tr').allInnerTexts();
  check(rows.length === 3 && /3.1/.test(rows[0]) && /3.6/.test(rows[1]) && /At the vet/.test(rows[1]) && /4.2/.test(rows[2]) && await p.locator('#cmp-weights caption').count() === 1, 'weight: the table has every weight (the chart\'s text alternative)', rows);
  await axe(p, 'logs');
  check(/Nap, 1 h 30 min/.test(await text(p)), 'logs: the entries list shows the sleep with its length');
  await p.click('#view button[data-act="cmpdel"][aria-label^="Remove Woke in the night"]');
  check(await p.evaluate(() => TR.D.entries.length === 10 && !TR.entries('sleep').some((e) => e.data.type === 'waking')), 'logs: an entry can be removed', await p.evaluate(() => TR.D.entries.length));

  /* 6. Dates, with reminders and a calendar file. */
  await go(p, 'companion-dates');
  check(/never suggests dates, schedules or doses/.test(await text(p)), 'dates: the app never suggests dates, schedules or doses');
  await p.selectOption('#cmp-dtype', 'vaccination');
  await p.click('button[data-act="cmpdatesave"]');
  check(/Add the date/.test(await text(p, '#cmp-date-msg')), 'dates: a date is needed');
  await p.fill('#cmp-dlabel', 'Second jab');
  await p.fill('#cmp-don', '2026-12-20'); await p.fill('#cmp-dtime', '10:30');
  await p.selectOption('#cmp-dremind', 'before');
  await p.click('button[data-act="cmpdatesave"]');
  await p.selectOption('#cmp-dtype', 'worming'); await p.fill('#cmp-don', '2026-12-28'); await p.selectOption('#cmp-dremind', 'day'); await p.click('button[data-act="cmpdatesave"]');
  await p.selectOption('#cmp-dtype', 'insurance'); await p.fill('#cmp-don', '2027-01-15'); await p.selectOption('#cmp-dremind', 'none'); await p.click('button[data-act="cmpdatesave"]');
  await p.selectOption('#cmp-dtype', 'microchip'); await p.fill('#cmp-don', '2026-12-11'); await p.click('button[data-act="cmpdatesave"]');
  const dl = await p.evaluate(() => ({ dates: TR.entries('date').map((e) => e.data.type), rem: TR.reminders().map((x) => [new Date(x.at).toISOString(), x.title, x.body]) }));
  check(dl.dates.length === 4, 'dates: four dates saved (vaccination, worming, insurance, microchip)', dl.dates);
  check(dl.rem.length === 3 && dl.rem[0][0] === '2026-12-19T08:00:00.000Z' && /Tomorrow for Biscuit/.test(dl.rem[0][1]) && /Vaccination: Second jab at 10:30/.test(dl.rem[0][2]) && dl.rem[1][0] === '2026-12-20T08:00:00.000Z' && dl.rem[2][0] === '2026-12-28T08:00:00.000Z', 'reminders: the day before and on the day at 08:00, only for dates that ask for one', dl.rem);
  const lists = await p.evaluate(() => [...document.querySelectorAll('#view h2')].map((h) => h.textContent));
  check(lists.includes('Coming up') && lists.includes('Past') && /Microchip details registered/.test(await text(p)), 'dates: coming up and past', lists);
  await p.click('#view button[data-act="cmpdateedit"] >> nth=0');
  check(await p.inputValue('#cmp-dlabel') === 'Second jab', 'dates: a date can be changed');
  await p.fill('#cmp-dnote', 'Bring the vaccination card'); await p.click('button[data-act="cmpdatesave"]');
  check(await p.evaluate(() => TR.entries('date').filter((e) => e.data.note === 'Bring the vaccination card').length === 1 && TR.entries('date').length === 4), 'dates: the change is saved, not added again');
  await axe(p, 'dates');
  /* The calendar file. */
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('button[data-act="cmpics"]')]);
  const ics = fs.readFileSync(await download.path(), 'utf8');
  const ev = ics.split('BEGIN:VEVENT').length - 1;
  check(download.suggestedFilename() === 'pawprentice-puppy-dates.ics' && ev === 3 && /SUMMARY:Biscuit: Vaccination: Second jab/.test(ics.replace(/\r\n /g, '')) && /DTSTART:20261220T103000/.test(ics) && /DTSTART;VALUE=DATE:20261228/.test(ics), 'ics: the dates still to come, timed or all day', { ev, name: download.suggestedFilename() });
  check((ics.match(/TRIGGER;VALUE=DATE-TIME:20261219T080000Z/g) || []).length === 1 && (ics.match(/BEGIN:VALARM/g) || []).length === 3 && /not medical advice/.test(ics.replace(/\r\n /g, '')), 'ics: an alarm for each reminder, and "not medical advice"');
  check(/3 dates downloaded/.test(await text(p, '#cmp-ics-status')), 'ics: says how many dates were saved');
  /* Browser notifications while the page is open. */
  await p.evaluate(() => { window.__notes = []; window.Notification = function (title, o) { window.__notes.push([title, o.body]); }; Notification.permission = 'granted'; Notification.requestPermission = async () => 'granted'; });
  await p.evaluate(() => TR.go('companion-dates'));
  await p.click('button[data-act="cmpremweb"]');
  await p.waitForTimeout(50);
  check(await p.evaluate(() => TR.D.rem.web) === 'on' && /Reminders show while this page is open/.test(await text(p)), 'browser: reminders can be shown while the page is open');
  await p.evaluate(() => TR.webBeat(Date.parse('2026-12-19T08:00:30Z')));
  check(JSON.stringify(await p.evaluate(() => window.__notes)) === JSON.stringify([['Tomorrow for Biscuit', 'Vaccination: Second jab at 10:30']]), 'browser: a reminder that comes due is shown once', await p.evaluate(() => window.__notes));
  await p.evaluate(() => TR.webBeat(Date.parse('2026-12-19T08:01:00Z')));
  check(await p.evaluate(() => window.__notes.length) === 1, 'browser: and not shown again');

  /* 7. The vet summary. */
  await go(p, 'companion-summary');
  await p.fill('#cmp-sfrom', '2026-12-08'); await p.dispatchEvent('#cmp-sfrom', 'change');
  const sum = await text(p, '#cmp-summary');
  check(/Records entered by the owner; not medical advice\./.test(sum), 'summary: "Records entered by the owner; not medical advice."');
  check(/Biscuit: records from 8 December 2026 to 14 December 2026/.test(sum) && /Date of birth\s+12 October 2026/.test(sum) && /Came home\s+10 December 2026/.test(sum), 'summary: the period chosen and the record\'s details', sum.slice(0, 400));
  check(/Vaccination: Second jab/.test(sum) && /Bring the vaccination card/.test(sum) && /Microchip details registered/.test(sum), 'summary: the dates entered, with notes');
  check(await p.locator('#cmp-summary #cmp-weights tbody tr').count() === 3 && await p.locator('#cmp-summary svg.cmp-chart').count() === 1, 'summary: weights as a chart and a table');
  check(/Watched from the sofa/.test(sum) && /1 of 24 ticked/.test(sum), 'summary: notes and the checklist');
  check(!ADVICE.test(sum), 'summary: no health advice');
  await axe(p, 'summary');
  const txt = await p.evaluate(() => TR.summaryText());
  check(/^Biscuit: records from/.test(txt) && /Records entered by the owner; not medical advice\.\s*$/.test(txt) && /Week from .*: toilet trips \d/.test(txt), 'summary: as text, to share or copy, with the note at both ends', txt.slice(0, 200));
  await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await p.click('button[data-act="cmpprint"]');
  check(await p.evaluate(() => window.__printed) === 1, 'summary: Print opens the print window (Save as PDF is there)');
  await p.emulateMedia({ media: 'print' });
  const printed = await p.evaluate(() => ({ tabs: getComputedStyle(document.querySelector('#tabs')).display, top: getComputedStyle(document.querySelector('#top')).display, nav: getComputedStyle(document.querySelector('.cmp-nav')).display, tools: getComputedStyle(document.querySelector('.cmp-noprint')).display, sum: getComputedStyle(document.querySelector('#cmp-summary')).display }));
  check(printed.tabs === 'none' && printed.top === 'none' && printed.nav === 'none' && printed.tools === 'none' && printed.sum !== 'none', 'summary: printing shows only the summary', printed);
  await p.emulateMedia({ media: 'screen' });

  /* 8. Data: the device copy is in Download my data; deleting the record removes it. */
  check(await p.evaluate(() => { const v = localStorage.getItem('trialrun.companion.v1'); return !!v && /Biscuit/.test(v); }), 'storage: the record is on this device (trialrun.companion.v1, in Download my data with the other trialrun.* keys)');
  await go(p, 'companion');
  check(/Kept on this device only/.test(await text(p, '#cmp-record')), 'storage: says it is kept on this device only (no accounts)');
  await p.click('button[data-act="cmpforget"]');
  await until(p, () => TR.S.view === 'me', null, 'back to Me after deleting');
  check(await p.evaluate(() => localStorage.getItem('trialrun.companion.v1') === null || !JSON.parse(localStorage.getItem('trialrun.companion.v1')).pet) && /Has your puppy arrived/.test(await text(p, '#cmp-me')), 'delete: the record is gone from the device');
  await p.context().close();

  /* 9. Native app: local notifications (a stand-in plugin), and an unknown date of birth. */
  {
    const q = await mk({ native: true });
    await q.goto(URL + '#companion-setup');
    await until(q, () => document.querySelector('#cmp-setup'), null, 'set-up (native)');
    await q.fill('#cmp-arrived', '2026-12-12');
    await q.click('button[data-act="cmpborn"][data-known="0"]');
    await q.fill('#cmp-age', '8');
    await q.click('button[data-act="cmpsetup"]');
    await until(q, () => TR.D.pet, null, 'record (native)');
    check(await q.evaluate(() => TR.D.pet.ageWeeks === 8 && TR.D.pet.born === '' && TR.petWeeks() === 8), 'set-up: an estimated age on arrival works without a date of birth');
    await q.evaluate(() => { TR.addEntry('date', { type: 'vet', label: 'Health check', on: '2026-12-16', time: '', remind: 'before', done: false }); TR.addEntry('date', { type: 'flea', label: '', on: '2026-12-30', time: '', remind: 'day', done: false }); });
    await go(q, 'companion-dates');
    await q.click('button[data-act="cmpremon"]');
    await until(q, () => window.__ln.pending.size === 3, null, 'native reminders scheduled');
    const sch = await q.evaluate(() => [...window.__ln.pending.values()].map((n) => ({ id: n.id, at: new Date(n.schedule.at).toISOString(), title: n.title, body: n.body })));
    check(sch.length === 3 && sch[0].id === 43000 && sch[0].at === '2026-12-15T08:00:00.000Z' && /Tomorrow for Biscuit/.test(sch[0].title) && /Vet appointment: Health check/.test(sch[0].body), 'phone: local notifications for each reminder (ids from 43000, 08:00)', sch);
    check(/Reminders for the dates you add are on for this phone/.test(await text(q)), 'phone: says reminders are on');
    await q.evaluate(() => TR.addEntry('date', { type: 'worming', label: '', on: '2027-01-05', time: '', remind: 'day', done: false }));
    await until(q, () => window.__ln.pending.size === 4, null, 'rescheduled after a new date');
    check(true, 'phone: a new date reschedules the reminders');
    await q.click('button[data-act="cmpremoff"]');
    await until(q, () => window.__ln.pending.size === 0, null, 'reminders cancelled');
    check(await q.evaluate(() => TR.D.rem.native === 'off'), 'phone: turning reminders off cancels them');
    await q.context().close();
  }

  /* 10. Kitten mode (cats flag, a kitten course): kitten wording and the kitten plan and checklist (drafts). */
  {
    const k = await mk({ flags: { companion: true, cats: true }, save: Object.assign({}, SAVE, { species: 'cat', speciesSet: true, breed: null, pup: { name: 'Miso', look: 1 } }) });
    await k.goto(URL + '#me');
    await until(k, () => document.querySelector('#cmp-me'), null, 'kitten Me card');
    check(/Has your kitten arrived\?/.test(await text(k, '#cmp-me')), 'kitten: "Has your kitten arrived?"');
    await k.click('#cmp-me button[data-go="companion-setup"]');
    check(await k.getAttribute('button[data-act="cmpspecies"][data-sp="cat"]', 'aria-pressed') === 'true' && /My kitten has arrived/.test(await text(k)), 'kitten: the set-up starts as a kitten');
    await k.fill('#cmp-arrived', '2026-12-07'); await k.fill('#cmp-born', '2026-10-05');
    await k.click('button[data-act="cmpsetup"]');
    await until(k, () => TR.D.pet && document.querySelector('#cmp-quick'), null, 'kitten today');
    const kt = await text(k);
    check(/Wee in the tray/.test(kt) && /Poo outside the tray \(accident\)/.test(kt) && !/Wee outside\n/.test(kt), 'kitten: toilet logging is the litter tray');
    check(/This week: Gentle handling/.test(kt), 'kitten: the kitten plan (week 10)', kt.slice(0, 1500));
    await go(k, 'companion-social');
    const ks = await k.locator('button[data-act="cmptick"]').allInnerTexts();
    check(ks.length === 24 && ks.includes('A scratching post') && ks.includes('The carrier, left open'), 'kitten: the kitten checklist');
    check(!/\bpupp(y|ies)\b/i.test(await text(k)), 'kitten: no "puppy" on the checklist');
    await axe(k, 'kitten checklist');
    await k.click('button[data-item="cat-handling-paws"]');
    await go(k, 'companion-summary');
    check(/Kitten \(cat\)/.test(await text(k, '#cmp-summary')), 'kitten: the summary says Kitten (cat)');
    await k.context().close();
  }
  /* A puppy course can start a kitten record too (the species choice). */
  {
    const q = await mk();
    await q.goto(URL + '#companion-setup');
    await until(q, () => document.querySelector('#cmp-setup'), null, 'set-up');
    await q.fill('#cmp-name', 'Pepper');
    await q.click('button[data-act="cmpspecies"][data-sp="cat"]');
    check(await q.inputValue('#cmp-name') === 'Pepper' && await q.getAttribute('button[data-sp="cat"]', 'aria-pressed') === 'true', 'species: choosing Kitten keeps what was typed');
    await q.click('button[data-act="cmpsetup"]');
    await until(q, () => TR.D.pet, null, 'kitten record on a puppy course');
    check(await q.evaluate(() => TR.D.pet.species) === 'cat' && /Wee in the tray/.test(await text(q)), 'species: a kitten record on the puppy course uses the kitten wording and lists');
    await q.context().close();
  }

  /* 11. Certificate: once it is earned, the certificate offers the companion. */
  {
    const q = await mk();
    await q.goto(URL + '#me');
    await q.evaluate(() => { for (const k of ['mc', 'hz', 'rd']) TR.S.test[k].passed = true; TR.S.trial.status = 'done'; TR.go('pass'); });
    await until(q, () => document.querySelector('#cmp-pass'), null, 'certificate card');
    check(/When your puppy comes home/.test(await text(q, '#cmp-pass')), 'certificate: "When your puppy comes home" card');
    await q.context().close();
  }

  /* 12. Accounts on: the account's copy, and sharing with the household. */
  {
    const ada = await mk({ cloud: true, uid: ADA, time: null });
    await ada.goto(URL + '#companion-setup');
    await until(ada, () => document.querySelector('#cmp-setup'), null, 'Ada set-up');
    await ada.fill('#cmp-name', 'Biscuit'); await ada.fill('#cmp-arrived', await ada.evaluate(() => TR.ymd ? TR.ymd(new Date()) : new Date().toISOString().slice(0, 10)));
    await ada.click('button[data-act="cmpsetup"]');
    await until(ada, () => TR.D.pet, null, 'Ada record');
    await ada.click('button[data-kind="meal"][data-ate="all"]');
    await ada.evaluate(() => TR.syncNow());
    const petId = await ada.evaluate(() => TR.D.pet.id);
    check(fake.pets.has(petId) && fake.pets.get(petId).owner === ADA && [...fake.entries.values()].length === 1, 'account: the record and its entries go to the account', { pets: fake.pets.size, entries: fake.entries.size });
    await ada.evaluate(() => TR.go('me')); await ada.waitForTimeout(300); await go(ada, 'companion');
    await until(ada, () => /Kept with your account/.test(document.querySelector('#cmp-record').innerText), null, 'Ada synced status');
    check(await ada.locator('button[data-act="cmpshare-on"]').count() === 1 && /Share with Us/.test(await text(ada, '#cmp-record')), 'household: the owner is offered to share with the household');
    await axe(ada, 'today, signed in');
    await ada.click('button[data-act="cmpshare-on"]');
    await until(ada, () => document.querySelector('button[data-act="cmpshare-off"]'), null, 'shared');
    check(fake.pets.get(petId).household === HID, 'household: the record is shared with the household');

    const ben = await mk({ cloud: true, uid: BEN, time: null });
    await ben.goto(URL + '#me');
    await ben.evaluate(() => TR.syncNow());
    check(await ben.evaluate(() => TR.D.pet && TR.D.pet.name) === 'Biscuit' && await ben.evaluate(() => TR.D.entries.length) === 1, 'household: a member\'s phone with no record takes the shared one');
    await go(ben, 'companion');
    check(/Shared with you by your household/.test(await text(ben, '#cmp-record')) && await ben.locator('button[data-act="cmpshare-off"]').count() === 0 && /Remove from this device/.test(await text(ben, '#cmp-record')), 'household: a member sees it is shared with them, and can only remove it from their phone');
    await ben.click('button[data-kind="toilet"][data-what="wee"][data-place="outside"]');
    await ben.evaluate(() => TR.syncNow());
    await ada.evaluate(() => TR.syncNow());
    const seen = await ada.evaluate(() => TR.entries('toilet').map((e) => e.mine));
    check(seen.length === 1 && seen[0] === false, 'household: what a member logs reaches the owner\'s phone, marked as theirs', seen);
    await go(ada, 'companion-logs');
    check(/added by someone in your household/.test(await text(ada)), 'household: shown as "added by someone in your household" (no names or ids)');
    /* The owner deletes the record: the member's phone is told and can keep a copy of its own. */
    await go(ada, 'companion');
    await ada.click('button[data-act="cmpforget"]');
    await until(ada, () => TR.S.view === 'me', null, 'Ada deleted');
    check(!fake.pets.has(petId) && ![...fake.entries.values()].some((e) => e.pet === petId), 'delete: the owner\'s delete removes the account\'s copy and its entries');
    await ben.evaluate(() => TR.syncNow());
    await go(ben, 'companion');
    check(await ben.evaluate(() => TR.D.sync.gone) === true && /no longer on your account/.test(await text(ben, '#cmp-record')), 'household: a member is told the record is no longer on the account');
    await ben.click('button[data-act="cmpkeep"]');
    await ben.evaluate(() => TR.syncNow());
    const kept = await ben.evaluate(() => TR.D.pet.id);
    check(kept !== petId && fake.pets.has(kept) && fake.pets.get(kept).owner === BEN && [...fake.entries.values()].filter((e) => e.pet === kept).length === 2, 'household: "Keep a copy as my own" makes a new record on their account, with the entries');
    await ada.context().close(); await ben.context().close();
  }

  /* 13. German and Welsh drafts: every screen in the language, no missing wording (a console warning). */
  for (const [loc, rx] of [['de-DE', /Mein Welpe ist da/], ['cy-GB', /Mae fy nghi bach wedi cyrraedd/]]) {
    const q = await mk({ flags: { companion: true, locales: ['en', loc.slice(0, 2)] }, locale: loc });
    await q.goto(URL + '#companion-setup');
    await until(q, () => document.querySelector('#cmp-setup'), null, loc + ' set-up');
    check(rx.test(await text(q)), loc + ': the set-up is in the language (draft)');
    await q.fill('#cmp-born', '2026-10-12'); await q.click('button[data-act="cmpsetup"]');
    await until(q, () => TR.D.pet && document.querySelector('#cmp-quick'), null, loc + ' today');
    await q.click('button[data-kind="toilet"][data-what="wee"][data-place="outside"]');
    await q.evaluate(() => TR.addEntry('date', { type: 'vaccination', label: '', on: '2026-12-20', time: '', remind: 'day', done: false }));
    for (const v of ['companion', 'companion-plan', 'companion-social', 'companion-logs', 'companion-dates', 'companion-summary']) { await go(q, v); await q.waitForTimeout(50); }
    check(!/companion\./.test(await text(q)), loc + ': no wording key shows on the companion screens');
    await q.context().close();
  }

  check(['set-up', 'today', 'plan', 'checklist', 'logs', 'dates', 'summary', 'kitten checklist', 'today, signed in'].every((x) => axed.has(x)), 'axe ran on every companion screen');
  await b.close(); web.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('All companion checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
