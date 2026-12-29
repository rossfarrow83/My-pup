/* Live trial on the real clock, driven by Playwright's fake clock (page.clock).
   Checks: setting up a 3-day live trial for two people; reminders scheduled and cancelled through a stand-in
   window.Capacitor LocalNotifications plugin; answering a moment inside its window; missing others; a reload mid-trial;
   catching up after the app was closed (with real times in the diary); a phone left for weeks; the result screen;
   web notifications and the calendar file; the Claude preview; old saves; and no sideways overflow at 320px.
   This is the hour-by-hour live trial, so the realistic simulation (sim2, on by default) is switched off here: the old
   trial stays for anyone who started one before the switch, or a deployer who sets sim2: false. The simulation's own
   live trial and reminders are in sim-ui.js and sim-default.js. */
const { chromium } = require('playwright');
const reloadWith = require('./lib/reseed');   /* a save for the next load (the app saves as the page is hidden) */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const URL = 'http://localhost:5183/';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8') + '\nwindow.TR_CONFIG.flags.sim2 = false;';
/* Stand-in for the native plugin. Pending notifications are kept in localStorage, as the phone would keep them across app launches. */
const NATIVE = () => {
  const load = () => { try { return JSON.parse(localStorage.getItem('__ln')) || { req: 0, sched: [], cancel: [], pending: [] }; } catch (e) { return { req: 0, sched: [], cancel: [], pending: [] }; } };
  const keep = (s) => localStorage.setItem('__ln', JSON.stringify(s));
  window.__ln = load;
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { LocalNotifications: {
    requestPermissions: async () => { const s = load(); s.req++; keep(s); return { display: 'granted' }; },
    checkPermissions: async () => ({ display: 'granted' }),
    schedule: async (o) => { const s = load(); const list = o.notifications.map((n) => ({ id: n.id, at: +new Date(n.schedule.at), title: n.title, body: n.body })); s.sched.push(list); s.pending = s.pending.concat(list); keep(s); return { notifications: list.map((n) => ({ id: n.id })) }; },
    getPending: async () => ({ notifications: load().pending.map((n) => ({ id: n.id })) }),
    cancel: async (o) => { const s = load(), ids = o.notifications.map((n) => n.id); s.cancel.push(ids.length); s.pending = s.pending.filter((n) => !ids.includes(n.id)); keep(s); },
    addListener: async () => ({ remove: async () => {} })
  } } };
};
(async () => {
  await new Promise((r) => server.listen(5183, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async (opts, init) => {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 400, height: 820 }, timezoneId: 'Europe/London', acceptDownloads: true }, opts || {}));
    if (init) await ctx.addInitScript(init);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const overflow = async (p, n) => {
    const o = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *')].some((e) => e.getBoundingClientRect().right > window.innerWidth + 1));
    check(!o, 'no sideways overflow at ' + (await p.evaluate(() => window.innerWidth)) + 'px: ' + n);
  };
  const narrow = async (p, n) => { await p.setViewportSize({ width: 320, height: 700 }); await overflow(p, n); await p.screenshot({ path: `${DIR}live-${n}-320.png` }); await p.setViewportSize({ width: 400, height: 820 }); };
  const L = (p) => p.evaluate(() => S.trial.live);
  const mom = (p, k, day) => p.evaluate(([k, day]) => S.trial.live.moments.find((x) => x.k === k && liveDay(S.trial.live, x.at) === day), [k, day]);

  /* 1. Native app (stand-in plugin), 3 days, two people, Alex on night duty. Monday 14 December 2026, 13:50 London time. */
  let p = await mk({}, NATIVE);
  await p.clock.install({ time: new Date('2026-12-14T13:50:00') });
  await p.goto(URL + '#trial');
  await p.click('button[data-pick="lab"]');
  await p.click('button[data-act="careradd"]');
  await p.fill('input[data-carer="0"]', 'Sam');
  await p.fill('input[data-carer="1"]', 'Alex');
  await p.click('button[data-mode="live"]');
  check(await p.locator('.sched li').count() === 12, 'the set-up screen lists the daily schedule, night trip included');
  check(await p.locator('button[data-pace]').count() === 0, 'no speed control for a live trial');
  await p.click('button[data-days="7"]'); await p.click('button[data-days="3"]');
  check(await p.locator('#cv-night option').nth(1).textContent() === 'Alex', 'cover choices use the names typed in');
  await p.selectOption('#cv-night', '1');
  await p.screenshot({ path: `${DIR}live-setup.png` });
  await narrow(p, 'setup');
  await p.click('button[data-act="tstart"]');
  let st = await p.evaluate(() => ({ mode: S.trial.mode, day: S.trial.day, hour: S.trial.hour, end: S.trial.live.end, want: new Date(2026, 11, 17, 7, 0).getTime(), n: S.trial.live.moments.length, first: S.trial.live.moments[0], pending: S.trial.pending, cover: S.trial.live.cover }));
  check(st.mode === 'live' && st.day === 1 && st.hour === 13, 'live trial starts on day 1 at the real hour', st);
  check(st.end === st.want, 'a 3-day trial ends at 07:00 on Thursday, after three nights');
  check(st.n === 30 && st.first.k === 'walk' && st.first.at === new Date('2026-12-14T15:00:00').getTime(), '30 moments, the first being the 15:00 walk', { n: st.n, first: st.first });
  check(st.pending === 'insure' && st.cover.night === 1, 'the insurance decision from the quick trial waits; Alex covers nights');
  await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]');
  check(await p.locator('#today').count() === 1 && /Short walk at 15:00/.test(await p.locator('#today').innerText()), 'Today panel shows what is next and when');
  check(await p.locator('#today [data-until]').evaluateAll((ns) => ns.length > 0 && ns.every((n) => n.closest('[aria-hidden="true"]'))), 'countdowns are hidden from screen readers');
  check(await p.locator('[aria-live] [data-until], [role="status"] [data-until]').count() === 0, 'countdowns are not inside a live region');
  check(await p.locator('button[data-handto]').count() === 0 && /only work in the quick trial/.test(await p.locator('#view').innerText()), 'hand-over links are switched off with a plain explanation');

  // Reminders: explanation first, then the permission prompt, then one notification per upcoming moment
  check(/Your phone will ask/.test(await p.locator('#view').innerText()), 'the reminders card explains before asking for permission');
  await p.click('button[data-act="remindon"]');
  await p.waitForFunction(() => window.__ln().sched.length > 0);
  let ln = await p.evaluate(() => window.__ln());
  const first = ln.sched[0];
  check(ln.req === 1 && first.length === 30 && new Set(first.map((n) => n.id)).size === 30, 'permission asked once, 30 reminders scheduled with distinct ids', { req: ln.req, n: first.length });
  check(first[0].at === new Date('2026-12-14T15:00:00').getTime() && first[0].title === 'Pawprentice: Short walk' && /Sam’s turn/.test(first[0].body), 'first reminder is the walk at 15:00, for Sam', first[0]);
  check(first.some((n) => n.title === 'Pawprentice: Night toilet trip' && /Alex’s turn/.test(n.body)), 'night reminders name Alex');
  check(/On\. Your phone will remind you/.test(await p.locator('#view').innerText()), 'reminders show as on');

  // 15:00: the walk opens. Let it pass.
  await p.clock.fastForward('01:10:30');
  await p.waitForFunction(() => /Now/.test((document.querySelector('#today .now') || {}).textContent || ''));
  check(/Short walk/.test(await p.locator('#today .now').innerText()), 'the walk opens at 15:00 with a button to respond');
  const cd1 = await p.locator('#today .now .cd').textContent(); await p.clock.fastForward('00:00:05'); const cd2 = await p.locator('#today .now .cd').textContent();
  check(cd1 !== cd2 && /min/.test(cd2), 'the countdown moves', [cd1, cd2]);
  await p.screenshot({ path: `${DIR}live-now.png` });
  // 17:05: walk missed, dinner open. Answer it.
  await p.clock.fastForward('02:04:30');
  await p.waitForFunction(() => S.trial.live.moments.find((x) => x.k === 'walk').st === 'missed');
  const dinner = await mom(p, 'dinner', 1);
  await p.click(`button[data-moment="${dinner.id}"]`);
  st = await p.evaluate((id) => ({ d: S.trial.live.moments.find((x) => x.id === id), food: S.trial.m.food, diary: S.trial.live.diary.map((e) => e.text) }), dinner.id);
  check(st.d.st === 'done' && st.d.who === 0 && st.food === 100, 'dinner answered in its window counts as done, by Sam', st.d);
  check(st.diary.includes('Short walk: missed (Sam’s turn). A bored puppy finds its own entertainment.') && st.diary.includes('Dinner: done by Sam.'), 'the diary records the missed walk and the dinner');
  check(/Missed today:.*short walk/.test(await p.locator('#today').innerText()), 'Today lists what was missed');
  await narrow(p, 'running');
  // 18:00: the toilet trip after dinner passed with nobody answering
  await p.clock.fastForward('00:55:00');
  await p.waitForFunction(() => S.trial.live.moments.find((x) => x.k === 'afterdinner').st === 'missed');
  st = await p.evaluate(() => ({ acc: S.trial.st.accidents, diary: S.trial.live.diary.slice(0, 3).map((e) => [hm(e.at), e.text]) }));
  check(st.acc === 1 && st.diary.some((e) => e[0] === '17:50' && /^Accident indoors/.test(e[1])), 'a missed toilet trip means an accident when the window closes, at 17:50', st);

  // Reload mid-trial: everything is still there, and reminders are refreshed
  const before = await p.evaluate(() => JSON.stringify(S.trial.live.moments.map((x) => x.st)));
  const schedBefore = (await p.evaluate(() => window.__ln())).sched.length;
  await p.reload();
  await p.waitForSelector('#today');
  st = await p.evaluate(() => ({ sts: JSON.stringify(S.trial.live.moments.map((x) => x.st)), mode: S.trial.mode, status: S.trial.status, view: S.view }));
  check(st.sts === before && st.mode === 'live' && st.status === 'running' && st.view === 'trial', 'progress survives a reload');
  await p.waitForFunction((n) => window.__ln().sched.length > n, schedBefore);
  ln = await p.evaluate(() => window.__ln());
  /* "Still to come" by the page's clock (set to 14 December 2026), not this machine's: compared with the real time this
     failed in every run once the real date passed the trial's last reminder. */
  const pageNow = await p.evaluate(() => Date.now());
  check(ln.pending.length === ln.sched[ln.sched.length - 1].length && ln.pending.every((n) => n.at > pageNow), 'after the reload the old reminders are replaced by the ones still to come', { pending: ln.pending.length, pageNow, first: ln.pending[0] && ln.pending[0].at });

  // Close the app overnight, open it at 09:00 on Tuesday: catch-up
  await p.goto('about:blank');
  await p.clock.fastForward('15:00:00');
  const t0 = Date.now();
  await p.goto(URL + '#trial');
  await p.waitForSelector('#today');
  const catchMs = Date.now() - t0;
  st = await p.evaluate(() => {
    const L = S.trial.live, night = L.moments.find((x) => x.kind === 'night' && liveDay(L, x.at) === 1);
    const cried = L.diary.find((e) => /^Woke and cried\. Nobody came\./.test(e.text));
    return { day: S.trial.day, hour: S.trial.hour, night, cried, nightHm: hm(night.at), sums: L.sums, missed: L.moments.filter((x) => x.st === 'missed').map((x) => x.k), pending: S.trial.pending, text: document.querySelector('#view').innerText };
  });
  check(st.day === 2 && st.hour === 9, 'catch-up brings the trial to day 2, 09:00', { day: st.day, hour: st.hour });
  check(st.cried && st.cried.at === st.night.at && st.cried.text === 'Woke and cried. Nobody came. Alex was on night duty.', 'the missed night trip is in the diary at its real time, naming who was on night duty', st.cried);
  check(['walk', 'afterdinner', 'train2', 'bed', 'night', 'wake', 'breakfast', 'afterbreakfast'].every((k) => st.missed.includes(k)), 'everything due while the app was closed is marked missed', st.missed);
  check(st.sums.length === 1 && st.sums[0].d === 1 && st.sums[0].met === 1 && st.sums[0].total === 6 && /How day 1 went/.test(st.text) && /1 of 6 moments on time/.test(st.text), 'a summary for day 1 appears in the morning', st.sums[0]);
  check(/Sam: 1 of 5 on time · Alex: 0 of 1 on time/.test(st.text), 'the summary splits moments by person');
  check(st.pending === 'choc', 'a decision that came up while the app was closed waits for the person', st.pending);
  check(catchMs < 5000, 'catch-up is quick (' + catchMs + ' ms)');
  await p.screenshot({ path: `${DIR}live-catchup.png` });
  await p.click('button[data-act="sumok"]');
  check(!/How day 1 went/.test(await p.locator('#today').innerText()), 'the summary can be dismissed');
  await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]');
  { const day1 = p.locator('#live-diary details', { hasText: 'Day 1,' }); await day1.locator('summary').click();
    const row = day1.locator('li', { hasText: 'Woke and cried' });
    check(await row.locator('time').textContent() === st.nightHm && /^Woke and cried\. Nobody came\./.test(await row.locator('span').textContent()), 'the diary shows "' + st.nightHm + ' Woke and cried. Nobody came." under day 1'); }
  await narrow(p, 'catchup');
  await p.click('.tab[data-go="road"]');
  check(/Live trial/.test(await p.locator('#view').innerText()) && /Day 2 of 3/.test(await p.locator('#view').innerText()), 'the Road shows the live trial');
  await p.click('.tab[data-go="trial"]');

  // Leave the phone for three weeks: the trial ends at its planned end, and reminders are cancelled
  await p.goto('about:blank');
  await p.clock.fastForward(504 * 3600 * 1000);
  const t1 = Date.now();
  await p.goto(URL + '#trial');
  await p.waitForFunction(() => S.trial.status === 'done');
  const finMs = Date.now() - t1;
  st = await p.evaluate(() => ({ ended: S.trial.live.ended, end: S.trial.live.end, sums: S.trial.live.sums.map((s) => s.d), h2: document.querySelector('#view h2').textContent, text: document.querySelector('#view').innerText }));
  check(st.ended === st.end && st.sums.join() === '1,2,3', 'after weeks away the trial stops at its planned end, with a summary for each day', st.sums);
  check(st.h2 === 'Trial complete' && /Three days with a Labrador/.test(st.text) && /Moments answered on time/.test(st.text) && /Day by day/.test(st.text) && /Diary/.test(st.text), 'the usual result screen, with the live results');
  check(finMs < 5000, 'a three-week catch-up is quick (' + finMs + ' ms)');
  await p.waitForFunction(() => window.__ln().pending.length === 0);
  ln = await p.evaluate(() => window.__ln());
  check(ln.pending.length === 0 && ln.cancel.length >= 2, 'reminders are cancelled when the trial ends', { cancels: ln.cancel });
  await p.screenshot({ path: `${DIR}live-done.png` });
  await narrow(p, 'done');
  await p.click('button[data-dec="yes"]');
  await p.click('.tab[data-go="road"]'); await p.click('[data-stop="10"]'); await p.click('#view .items [data-go="pass"]');
  check(/live trial over 3 real days/.test(await p.locator('.cert').innerText()), 'the certificate record mentions the live trial');
  await p.context().close();

  /* 2. Web: browser notifications while the tab is open, a calendar file, answering by the tray, and a night trip. 7 days. */
  p = await mk({}, () => {
    window.__notes = [];
    window.Notification = class { constructor(t, o) { window.__notes.push(t + ' | ' + (o && o.body)); } static get permission() { return 'granted'; } static requestPermission() { return Promise.resolve('granted'); } };
  });
  await p.clock.install({ time: new Date('2026-12-14T06:50:00') });
  await p.goto(URL + '#trial');
  await p.click('button[data-pick="lab"]');
  await p.click('button[data-mode="live"]'); await p.click('button[data-days="7"]');
  check(/Seven days with a Labrador/.test(await p.locator('#view h2').textContent()), 'the title follows the length chosen');
  await p.click('button[data-act="tstart"]');
  st = await p.evaluate(() => ({ end: S.trial.live.end, want: new Date(2026, 11, 21, 7).getTime(), n: S.trial.live.moments.length, k: S.trial.live.moments[0].k }));
  check(st.end === st.want && st.n === 84 && st.k === 'wake', 'a 7-day trial: 84 moments from the 07:00 toilet trip, ending the next Monday at 07:00', st);
  check(await p.locator('button[data-act="remindon"]').count() === 0, 'no native reminder button on the web');
  await p.click('button[data-act="remindweb"]');
  check(await p.evaluate(() => S.trial.live.rem.web) === 'on', 'browser notifications switched on by a button press');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('button[data-act="ics"]')]);
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  check(dl.suggestedFilename() === 'pawprentice-live-trial.ics' && (ics.match(/BEGIN:VEVENT/g) || []).length === 84 && ics.includes('DTSTART:20261214T070000') && ics.includes('SUMMARY:Pawprentice: Morning toilet trip') && ics.includes('BEGIN:VALARM'), 'the calendar file holds all 84 moments with alerts');
  check(ics.split('\r\n').every((l) => l.length <= 75), 'calendar lines are folded');
  await p.clock.fastForward('00:10:10');
  await p.waitForFunction(() => window.__notes.length > 0);
  check((await p.evaluate(() => window.__notes))[0] === 'Pawprentice: Morning toilet trip | You have 20 minutes.', 'a browser notification when the moment opens');
  if (await p.evaluate(() => !!S.trial.pending)) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
  await p.click('.item[data-do="toilet"]');
  check((await mom(p, 'wake', 1)).st === 'done', 'using the tray during an open window answers the moment');
  const night = await mom(p, 'night', 1);
  await p.clock.setSystemTime(night.at + 2 * 60000);
  await p.clock.runFor(1000);
  await p.waitForSelector(`button[data-moment="${night.id}"][data-night="0"]`);
  await p.screenshot({ path: `${DIR}live-night.png` });
  await p.click(`button[data-moment="${night.id}"][data-night="0"]`);
  st = await p.evaluate((id) => ({ x: S.trial.live.moments.find((m) => m.id === id), ok: S.trial.st.nightOk }), night.id);
  check(st.x.st === 'done' && st.ok === 1, 'answering the night trip calmly counts as done', st);
  await narrow(p, 'night');
  check(await p.locator('button[data-act="tend"]').count() === 0 && await p.evaluate(() => S.trial.pending && S.trial.live.queue.length >= 0), 'decisions that came up during the day wait for the person');
  for (let i = 0; i < 10 && await p.evaluate(() => !!S.trial.pending); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
  await p.click('button[data-act="tend"]');
  check(await p.evaluate(() => S.trial.status) === 'done', 'ending a live trial early goes to the result screen');
  await p.context().close();

  /* 3. Claude preview: no notifications offered, the calendar file still is */
  p = await mk({}, () => { window.claude = {}; });
  await p.clock.install({ time: new Date('2026-12-14T10:00:00') });
  await p.goto(URL + '#trial');
  await p.click('button[data-pick="lab"]'); await p.click('button[data-mode="live"]'); await p.click('button[data-act="tstart"]');
  await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]');
  check(await p.locator('[data-act="remindweb"], [data-act="remindon"]').count() === 0 && await p.locator('[data-act="ics"]').count() === 1, 'in the Claude preview notifications are skipped quietly');
  await p.context().close();

  /* 4. Old saves: from before the live trial, and a damaged live trial */
  p = await mk({}, () => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('trialrun.v1', JSON.stringify({ v: 1, view: 'trial', breed: 'lab', xp: 50, trial: { status: 'running', day: 2, hour: 10, m: { food: 70, toilet: 70, play: 60, company: 80, rest: 80 }, ledger: [], log: ['Day 2, 10:00: old line'], st: { feeds: 1, toilets: 1, plays: 0, trains: 0, accidents: 0, chews: 0, nightOk: 1, nightBad: 0, hazOk: 0, hazBad: 0, okHours: 3, wakeHours: 4 }, fired: ['insure'] }, house: { people: ['A', 'B'], duty: 1 } }));
  });
  await p.goto(URL);
  st = await p.evaluate(() => ({ mode: S.trial.mode, status: S.trial.status, day: S.trial.day, LS: S.liveSetup, view: S.view }));
  check(st.mode === 'quick' && st.status === 'running' && st.day === 2 && st.LS.mode === 'quick' && st.LS.days === 3 && st.view === 'trial', 'a save from before live trials loads as a quick trial', st);
  await reloadWith(p, { v: 1, view: 'trial', breed: 'lab', trial: { status: 'running', mode: 'live', live: null }, liveSetup: { mode: 'live', days: 9, from: 5, cover: { night: 7 } } });
  st = await p.evaluate(() => ({ mode: S.trial.mode, status: S.trial.status, LS: S.liveSetup }));
  check(st.status === 'idle' && st.mode === 'quick' && st.LS.days === 3 && st.LS.from === 23 && st.LS.cover.night === 0 && st.LS.mode === 'live', 'a damaged live trial is cleared and bad settings fall back to defaults', st);
  await p.context().close();

  console.log('errors', JSON.stringify(errs));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
