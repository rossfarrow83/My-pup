/* Seasons and weekly challenges (seasons flag, off by default; docs/seasons.md).
   Checks, with fixed dates (Playwright's clock) and the TR.setSeasonDate test hook:
   0. the calendar in Node: each seasonal window opens on its first day and closes after its last, by place and language
      (UK, Northern Ireland, German-speaking and other places, New Zealand's summer); the weekly rotation is the same for
      every day of a week and moves on each Monday; the challenge streak pauses and never breaks; the remote switches
      can narrow seasonEvents and switch seasons off, never on;
   1. the flag off (as shipped): nothing fetched, no card, no data-season, nothing saved, every screen as before;
   2. the flag on: the This week card on the Road and in Me, each season in its window and not outside it, the
      seasonal look, the date hook, the same challenge for everyone in a week;
   3. completion rules: the daily question on three days, Safe to eat? all right (a wrong answer does not count),
      Spot the dodgy advert, three Try its, the fireworks quick check (in and out of season) and the practice room's
      fireworks scenario; progress from before the flag was on does not count;
   4. the challenge streak pauses (a missed week loses nothing) and carries on;
   5. rewards are cosmetic: stickers and one badge, no points, skills, road, test or certificate changes;
   6. the kitten course's wording and questions; German (universal events only) and Welsh (UK calendar);
   7. a remote switch narrowing seasonEvents; reduced motion and dark mode; axe on the screens.
   Run with: NODE_PATH=$(npm root -g) node tests/seasons.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const asked = [];
const server = http.createServer((req, res) => {
  asked.push(req.url.split('?')[0]);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'road', nation: 'eng', onboard: { done: true, step: 'done' }, breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 400) : '')); else console.log('ok', m); };

(async () => {
  /* ---------- 0. The calendar, the rotation and the streak (pure, in Node) ---------- */
  const C = await import(pathToFileURL(path.join(ROOT, 'js/app/features/seasons/calendar.js')).href);
  const RF = await import(pathToFileURL(path.join(ROOT, 'js/app/core/remote-flags.js')).href);
  const UK = { nation: 'eng', locale: 'en' };
  const on = (d, pl = UK, ev) => C.activeEvents(d, pl, ev).map((w) => w.season + (w.id === 'bonfire' ? '/uk' : '')).join(',');
  const windows = [
    ['2026-10-23', ''], ['2026-10-24', 'fireworks/uk'], ['2026-11-05', 'fireworks/uk'], ['2026-11-15', 'fireworks/uk'], ['2026-11-16', ''],
    ['2026-11-30', ''], ['2026-12-01', 'christmas'], ['2026-12-27', 'christmas'], ['2026-12-28', 'christmas,fireworks'], ['2026-12-31', 'christmas,fireworks'],
    ['2027-01-01', 'fireworks'], ['2027-01-02', 'fireworks'], ['2027-01-03', ''], ['2026-05-31', ''], ['2026-06-01', 'summer'], ['2026-08-31', 'summer'], ['2026-09-01', '']
  ];
  const got = windows.map(([d]) => on(d));
  check(got.every((g, i) => g === windows[i][1]), 'England: each season opens on its first day and is gone after its last (fireworks 24 Oct-15 Nov and 28 Dec-2 Jan, Christmas in December, summer June-August)', windows.map(([d], i) => d + '=' + got[i]));
  check(on('2026-10-15', { nation: 'ni', locale: 'en' }) === 'fireworks/uk' && on('2026-10-14', { nation: 'ni', locale: 'en' }) === '' && on('2026-10-15') === '', 'Northern Ireland: fireworks season from 15 October (Halloween)');
  check(['wal', 'sco'].every((n) => on('2026-11-05', { nation: n, locale: n === 'wal' ? 'cy' : 'en' }) === 'fireworks/uk'), 'Wales (in Welsh too) and Scotland: Bonfire Night');
  check(on('2026-11-05', { nation: 'eng', locale: 'de' }) === '' && on('2026-11-05', { nation: 'de-be', locale: 'de' }) === '' && on('2026-11-05', { nation: 'at', locale: 'de' }) === '' && on('2026-11-05', { nation: 'us', locale: 'en' }) === '', 'German-speaking markets and other places: no Bonfire Night');
  check(on('2026-12-31', { nation: 'ch-zh', locale: 'de' }) === 'christmas,fireworks' && on('2026-07-15', { nation: 'de-be', locale: 'de' }) === 'summer', 'German-speaking markets: the universal events (Christmas, New Year fireworks, summer heat)');
  check(on('2026-07-15', { nation: 'nz', locale: 'en' }) === '' && on('2027-01-15', { nation: 'nz', locale: 'en' }) === 'summer' && on('2027-02-28', { nation: 'nz', locale: 'en' }) === 'summer', 'New Zealand: summer heat in its own summer');
  check(on('2026-11-05', UK, ['christmas', 'summer']) === '' && on('2026-12-31', UK, ['fireworks']) === 'fireworks', 'events switched off (seasonEvents) never show');
  check(C.activeWindows('2027-01-01', UK)[0].key === 'newyear-2026' && C.activeWindows('2026-11-05', UK)[0].key === 'bonfire-2026', 'a window keeps one key (its sticker) from start to end, across the new year');
  const wk = C.weekNo('2026-11-09');
  check(['2026-11-09', '2026-11-11', '2026-11-15'].every((d) => C.weekNo(d) === wk) && C.weekNo('2026-11-16') === wk + 1 && C.weekNo('2026-11-08') === wk - 1, 'weeks run Monday to Sunday');
  check(C.challengeFor(wk) === C.challengeFor(C.weekNo('2026-11-15')) && C.challengeFor(wk) !== C.challengeFor(wk + 1) && C.challengeFor(wk) === C.challengeFor(wk + C.WEEKLY_CHALLENGES.length), 'the rotation: one challenge a week, a new one each Monday, round the set');
  check(C.WEEKLY_CHALLENGES.every((id, i) => C.challengeFor(C.WEEKLY_CHALLENGES.length * 600 + i) === id), 'every challenge has its turn');
  check(C.isoWeek('2026-12-12') === '2026-W50' && C.isoWeek('2027-01-01') === '2026-W53' && C.isoWeek('2021-01-03') === '2020-W53' && C.weekStart(C.weekNo('2026-12-12')) === '2026-12-07', 'ISO week labels and the Monday a week starts');
  check(JSON.stringify(C.challengeStreak([], 100)) === '{"n":0,"state":"none"}' && C.challengeStreak([99], 100).state === 'going' && C.challengeStreak([100], 100).state === 'week', 'streak: none, going, this week');
  const paused = C.challengeStreak([90, 91, 95], 100);
  check(paused.n === 3 && paused.state === 'paused' && C.challengeStreak([90, 91, 95, 100], 100).n === 4, 'streak: missed weeks pause it (nothing lost) and the next challenge carries it on', paused);
  check(!C.validYmd('2026-02-30') && C.activeEvents('nonsense', UK).length === 0, 'a bad date shows nothing');
  {
    const base = { seasons: true, seasonEvents: ['fireworks', 'christmas', 'summer'] };
    const n = RF.applyRemote(base, { seasonEvents: ['christmas', 'summer'] }, {});
    check(JSON.stringify(n.flags.seasonEvents) === '["christmas","summer"]', 'remote switches: seasonEvents can be narrowed (one event switched off)');
    const add = RF.applyRemote({ seasons: true, seasonEvents: ['christmas'] }, { seasonEvents: ['christmas', 'fireworks'] }, {});
    check(JSON.stringify(add.flags.seasonEvents) === '["christmas"]' && add.refused.some((r) => r.flag === 'seasonEvents'), 'remote switches: an event is never added');
    const off = RF.applyRemote(base, { seasons: false }, {}), up = RF.applyRemote({ seasons: false, seasonEvents: base.seasonEvents }, { seasons: true }, {});
    check(off.flags.seasons === false && up.flags.seasons === false && up.refused.some((r) => r.flag === 'seasons' && r.why === 'on_not_allowed'), 'remote switches: seasons can be switched off, never on (draft health tips: vet review first)');
  }

  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const pageErrs = [];
  async function open({ flags = {}, save = SAVE, date = '2026-11-05', ctxOpts = {}, before } = {}) {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block' }, ctxOpts));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (before) await ctx.addInitScript(before.fn, before.arg);
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => pageErrs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|ERR_|fonts|Service Worker registration blocked/.test(m.text())) pageErrs.push(m.type() + ': ' + m.text()); });
    await p.clock.setFixedTime(new Date(date + 'T10:00:00Z'));
    await p.goto(URL);
    return { ctx, p };
  }
  const setDate = async (p, d) => { await p.clock.setFixedTime(new Date(d + 'T10:00:00Z')); await p.evaluate(() => TR.render()); };
  const text = (p, sel) => p.locator(sel).innerText().catch(() => '');
  const ON = { seasons: true };
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' ') + ' ' + n.html.slice(0, 120));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };

  /* ---------- 1. Flag off (as shipped): nothing changes ---------- */
  {
    asked.length = 0;
    const { ctx, p } = await open({ date: '2026-11-05' });
    check(await p.evaluate(() => TR.ready === true && TR.flag('seasons') === false), 'flag off: the app starts, seasons off as shipped');
    check(!asked.some((u) => /features\/seasons\/|seasons\.json/.test(u)), 'flag off: no seasons module, content or wording is fetched', asked.filter((u) => /seasons/.test(u)));
    check(await p.locator('#tw-card').count() === 0 && !(await p.evaluate(() => document.documentElement.hasAttribute('data-season'))), 'flag off: no This week card and no seasonal look on the Road, in fireworks season');
    await p.click('#tabs button[data-go="me"]');
    check(await p.locator('#tw-me').count() === 0 && await p.evaluate(() => !('thisweek' in TR.VIEWS) && TR.setSeasonDate === undefined), 'flag off: nothing in Me, no This week screen, no date hook');
    await p.click('#tabs button[data-go="road"]');
    await p.locator('[data-daily]').first().click();
    check(await p.evaluate(() => !('seasons' in TR.S) && !('seasons' in JSON.parse(localStorage.getItem('trialrun.v1')))), 'flag off: nothing saved (no S.seasons), even after answering the daily question');
    check(await p.evaluate(() => { TR.badgeCheck(true); return !TR.S.badges.seasons && !document.querySelector('[data-badge="seasons"]'); }), 'flag off: no seasons badge');
    await ctx.close();
  }

  /* ---------- 2. Flag on: the card, the seasons in and out of their windows, the look, the date hook ---------- */
  {
    asked.length = 0;
    const { ctx, p } = await open({ flags: ON, date: '2026-11-05' });
    check(await p.evaluate(() => TR.ready === true && 'thisweek' in TR.VIEWS), 'flag on: the app starts with the seasons modules loaded');
    check(asked.some((u) => /strings-seasons\.json/.test(u)) && asked.some((u) => /content\/en\/seasons\.json/.test(u)), 'flag on: the seasons content and wording are loaded');
    const card = await text(p, '#tw-card');
    check(/This week/.test(card) && /Three daily questions/.test(card) && /Fireworks season/.test(card), 'the Road shows the This week card: this week\'s challenge and the season on now', card);
    check(await p.evaluate(() => document.documentElement.getAttribute('data-season')) === 'fireworks', 'the seasonal look is on (data-season="fireworks")');
    check(await p.evaluate(() => { const c = document.getElementById('tw-card'), r = document.getElementById('road'); return !!c && !!r && (c.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING) > 0; }), 'the card sits above the road');
    await p.click('#tw-card [data-go="thisweek"]');
    check(await p.evaluate(() => TR.S.view) === 'thisweek' && await p.locator('h1').count() === 1, 'Open this week goes to the This week screen, with one h1');
    const v = await text(p, '#view');
    check(/Fireworks season/.test(v) && /Bonfire Night/.test(v) && !/Christmas hazards|Summer heat/.test(v), 'on 5 November in England: fireworks (with Bonfire Night), not Christmas or summer');
    check(/Draft tips, waiting for a vet/.test(v), 'the seasonal tips say they are a draft for vet review');
    check(await p.locator('#tw-fireworks .tw-tips li').count() === 4 && await p.locator('#tw-quick-fireworks .tw-q').count() === 3, 'fireworks: four tip cards and a three-question quick check');
    await axe(p, 'This week (fireworks season, light)');
    await p.emulateMedia({ colorScheme: 'dark' });
    await axe(p, 'This week (fireworks season, dark)');
    const contrast = await p.evaluate(() => {
      const lum = (c) => { const m = c.match(/\d+(\.\d+)?/g).slice(0, 3).map((x) => { x = +x / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((i, j) => j - i); return (x + 0.05) / (y + 0.05); };
      const card = document.querySelector('#tw-fireworks'), icon = card.querySelector('.tw-badge');
      return { accent: ratio(getComputedStyle(icon).color, getComputedStyle(card).backgroundColor), text: ratio(getComputedStyle(card).color, getComputedStyle(card).backgroundColor) };
    });
    check(contrast.accent >= 3 && contrast.text >= 4.5, 'dark mode: the seasonal accent keeps 3:1 against the card and the text 4.5:1', contrast);
    await p.emulateMedia({ colorScheme: 'light' });
    const lightC = await p.evaluate(() => { const icon = document.querySelector('#tw-fireworks .tw-badge'); return getComputedStyle(icon).color; });
    check(lightC !== 'rgb(185, 164, 240)', 'light mode uses the darker accent');
    /* The date hook (TR namespace), and windows on the real (fixed) clock */
    const at = async (d) => { await p.evaluate((d) => TR.setSeasonDate(d), d); return text(p, '#view'); };
    let s = await at('2026-12-10');
    check(/Christmas hazards/.test(s) && !/Fireworks season/.test(s) && await p.evaluate(() => document.documentElement.getAttribute('data-season')) === 'christmas', 'TR.setSeasonDate: 10 December shows Christmas, not fireworks');
    s = await at('2026-12-30');
    check(/Christmas hazards/.test(s) && /Fireworks season/.test(s) && !/Bonfire Night/.test(s), '30 December: Christmas and New Year fireworks (without the Bonfire Night intro)');
    s = await at('2026-07-15');
    check(/Summer heat/.test(s) && /Heatstroke is an emergency/.test(s) && /Hot pavements/.test(s) && !/Windows and balconies/.test(s), '15 July: summer heat, with the puppy\'s tips');
    s = await at('2026-09-15');
    check(!/Fireworks season|Christmas hazards|Summer heat/.test(s) && !(await p.evaluate(() => document.documentElement.hasAttribute('data-season'))), '15 September: no season and no seasonal look');
    check(await p.evaluate(() => TR.seasonsInfo().debug === true && sessionStorage.getItem('trialrun.seasons.date') === '2026-09-15'), 'the date hook says it is set, for this tab only');
    await p.evaluate(() => TR.setSeasonDate(null));
    check(await p.evaluate(() => TR.seasonsInfo().date === '2026-11-05' && !TR.seasonsInfo().debug), 'TR.setSeasonDate(null) goes back to the real date');
    await setDate(p, '2026-06-01'); s = await text(p, '#view');
    check(/Summer heat/.test(s), 'the real clock: 1 June opens summer heat');
    await setDate(p, '2026-05-31'); s = await text(p, '#view');
    check(!/Summer heat/.test(s), 'the real clock: 31 May has no summer heat');
    /* Me */
    await setDate(p, '2026-11-05');
    await p.click('#tabs button[data-go="me"]');
    check(await p.locator('#tw-me').count() === 1 && /Weekly challenges/.test(await text(p, '#tw-me')) && await p.evaluate(() => { const a = document.getElementById('tw-me'), b = document.getElementById('badges'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'Me shows the weekly challenges card above the badges');
    await axe(p, 'Me with the weekly challenges card');
    await p.click('#tabs button[data-go="road"]');
    await axe(p, 'the Road with the This week card');
    await ctx.close();
  }
  /* Everyone gets the same challenge: two separate phones, Monday and Sunday of the same week; the next Monday differs. */
  {
    const titles = [];
    for (const d of ['2026-11-16', '2026-11-22', '2026-11-23']) {
      const { ctx, p } = await open({ flags: ON, date: d, save: Object.assign({}, SAVE, { name: 'Phone ' + d }) });
      titles.push(await p.evaluate(() => TR.seasonsInfo().challenge));
      await ctx.close();
    }
    check(titles[0] === titles[1] && titles[0] === 'advert-perfect' && titles[2] === 'try-three', 'the same challenge on every phone all week (Monday and Sunday); a new one the next Monday', titles);
  }

  /* ---------- 3, 4 and 5. Completion rules, the streak, cosmetic rewards ---------- */
  {
    /* Progress from before: a perfect Safe to eat? run already in the save does not count. */
    const old = Object.assign({}, SAVE, { snack: { order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], i: 10, picked: null, right: 10, done: true, best: 10 } });
    const { ctx, p } = await open({ flags: ON, date: '2026-12-03', save: old });
    check(await p.evaluate(() => TR.seasonsInfo().challenge === 'food-perfect' && TR.S.seasons.wk.food === false), 'food week: a perfect run saved before the feature was on does not count');
    /* Safe to eat?: one wrong answer, then all right. */
    await p.click('#tw-card [data-go="thisweek"]');
    check(/Read lesson 6: Food and dangers/.test(await text(p, '#tw-ch')), 'the challenge links to the lesson it practises');
    const playFood = async (wrongAt) => {
      await p.click('#tw-ch [data-lesson="snack"]');
      for (let i = 0; i < 10; i++) {
        const safe = await p.evaluate(() => TR.SNACKS[TR.S.snack.order[TR.S.snack.i]].safe);
        await p.click(`[data-snack="${(i === wrongAt ? !safe : safe) ? 1 : 0}"]`);
        await p.click('[data-act="snacknext"]');
      }
    };
    await playFood(3);
    check(await p.evaluate(() => TR.S.snack.right === 9 && TR.S.seasons.wk.food === false && !TR.S.seasons.done[TR.S.seasons.wk.no]), 'Safe to eat? with one wrong: not done');
    await p.click('[data-act="snackagain"]');
    const xp0 = await p.evaluate(() => TR.S.xp);
    await p.click('[data-act="lclose"]').catch(() => {});
    await p.evaluate(() => TR.go('thisweek'));
    await playFood(-1);
    const after = await p.evaluate(() => ({ done: TR.S.seasons.done[TR.S.seasons.wk.no], stickers: TR.S.seasons.stickers.length, xp: TR.S.xp }));
    check(after.done === 'food-perfect' && after.stickers === 1, 'Safe to eat? all right: this week\'s challenge is done, with a sticker', after);
    check(after.xp - xp0 === 20, 'the challenge adds no points: only the game\'s own 2 a food', { before: xp0, after: after.xp });
    await p.evaluate(() => TR.go('thisweek'));
    check(/Done this week/.test(await text(p, '#tw-ch-status')) && await p.locator('#tw-mine .tw-sticker').count() === 1 && /Every food right, week starting/.test(await text(p, '#tw-mine')), 'the screen says done, and the sticker is on the shelf');
    check(await p.evaluate(() => { TR.badgeCheck(true); return !!TR.S.badges.seasons; }), 'the badge for a first weekly challenge is earned');
    await ctx.close();
  }
  {
    /* The daily question on three days (week of 2 November): progress across days, and the challenge streak. */
    const { ctx, p } = await open({ flags: ON, date: '2026-11-02' });
    for (const d of ['2026-11-02', '2026-11-03', '2026-11-03', '2026-11-04']) {
      await setDate(p, d); await p.evaluate(() => TR.go('road'));
      const btn = p.locator('[data-daily]:not([disabled])').first();
      if (await btn.count()) await btn.click();
    }
    const st = await p.evaluate(() => ({ days: TR.S.seasons.wk.daily, done: TR.S.seasons.done[TR.S.seasons.wk.no] }));
    check(st.days.length === 3 && st.done === 'daily-three', 'three daily questions on three different days (two on one day count once): done', st);
    await ctx.close();
  }
  {
    /* Spot the dodgy advert (week of 16 November). */
    const { ctx, p } = await open({ flags: ON, date: '2026-11-18' });
    await p.evaluate(() => TR.go('thisweek'));
    await p.click('#tw-ch [data-lesson="ad"]');
    const flags = await p.evaluate(() => TR.AD.map((l, i) => (l.flag ? i : -1)).filter((i) => i >= 0));
    await p.click(`[data-adline="${flags[0]}"]`); await p.click('[data-act="adcheck"]');
    check(await p.evaluate(() => !TR.S.seasons.wk.advert), 'Spot the dodgy advert with signs missed: not done');
    await p.click('[data-act="adretry"]');
    for (const i of flags) await p.click(`[data-adline="${i}"]`);
    await p.click('[data-act="adcheck"]');
    check(await p.evaluate(() => TR.S.seasons.done[TR.S.seasons.wk.no] === 'advert-perfect'), 'Spot the dodgy advert, every sign and nothing else: done');
    await ctx.close();
  }
  {
    /* Three Try its all right (week of 23 November), set as the lesson screen would leave them. */
    const { ctx, p } = await open({ flags: ON, date: '2026-11-25' });
    const tryIt = (n, right) => p.evaluate(([n, right]) => {
      const T = TR.TRY[n], tr = { n, a: {}, sel: [], seq: [], checked: true, ord: null };
      T.items.forEach((x, i) => { if (T.kind === 'sort') tr.a[i] = right ? x[1] : 1 - x[1]; if (T.kind === 'feel') tr.a[i] = right ? x[2] : (x[2] + 1) % T.opts.length; if (T.kind === 'spot' && !!x[1] === right) tr.sel.push(i); if (T.kind === 'order') tr.seq.push(right ? i : T.items.length - 1 - i); });
      Object.assign(TR.S.learn, { open: n, tr }); TR.S.view = 'learn'; TR.render();
    }, [n, right]);
    await tryIt(1, false); await tryIt(2, true); await tryIt(3, true);
    check(await p.evaluate(() => TR.S.seasons.wk.tries.join() === '2,3' && !TR.S.seasons.done[TR.S.seasons.wk.no]), 'Try its: only all-right ones count (two so far)');
    await p.evaluate(() => TR.go('thisweek'));
    check(/2 of 3 so far/.test(await text(p, '#tw-ch-status')), 'the screen counts them: 2 of 3');
    await tryIt(4, true);
    check(await p.evaluate(() => TR.S.seasons.done[TR.S.seasons.wk.no] === 'try-three'), 'three Try its all right: done');
    await ctx.close();
  }
  {
    /* Fireworks week (9-15 November), in season: the quick check, a wrong answer with its lesson link, retry; cosmetic
       rewards; then the streak across a missed week; then the out-of-season fireworks challenge (14-20 December). */
    const { ctx, p } = await open({ flags: ON, date: '2026-11-12' });
    await p.evaluate(() => TR.go('thisweek'));
    check(/Calm on fireworks night/.test(await text(p, '#tw-ch')) && /quick check is below/.test(await text(p, '#tw-ch')), 'fireworks week in season: the challenge points to the quick check with the tips');
    const before = await p.evaluate(() => JSON.stringify({ xp: TR.S.xp, skill: TR.S.skillLv, road: TR.S.road, test: TR.S.test, learn: TR.S.learn.done, cert: TR.certReady() }));
    const answer = async (qid, right) => {
      const ids = await p.locator(`[data-tw-q^="fireworks:${qid}:"]`).evaluateAll((ns) => ns.map((n) => n.dataset.twQ));
      const pick = ids.find((x) => x.endsWith(':0') === right);
      await p.click(`[data-tw-q="${pick}"]`);
    };
    await answer('fw-q1', false);
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'tw-fb-fw-q1', 'after an answer, focus moves to its feedback');
    check(/Not quite/.test(await text(p, '#tw-fb-fw-q1')) && await p.locator('#tw-fb-fw-q1 [data-lesson="8"]').count() === 1, 'a wrong answer explains why and links to its lesson (8)');
    await answer('fw-q2', true); await answer('fw-q3', true);
    check(await p.locator('[data-tw-retry="fireworks"]').count() === 1 && await p.evaluate(() => !TR.S.seasons.done[TR.S.seasons.wk.no]), 'not all right: not done, and the quick check can be tried again');
    await p.click('[data-tw-retry="fireworks"]');
    for (const q of ['fw-q1', 'fw-q2', 'fw-q3']) await answer(q, true);
    const r = await p.evaluate(() => ({ done: TR.S.seasons.done[TR.S.seasons.wk.no], stickers: TR.S.seasons.stickers.map((s) => s.kind + ':' + s.ref + ':' + s.key) }));
    check(r.done === 'fireworks-calm' && r.stickers.includes('season:fireworks:bonfire-2026') && r.stickers.some((s) => s.startsWith('challenge:fireworks-calm')), 'all three right: the fireworks challenge is done, and the season\'s sticker earned', r);
    const afterR = await p.evaluate(() => JSON.stringify({ xp: TR.S.xp, skill: TR.S.skillLv, road: TR.S.road, test: TR.S.test, learn: TR.S.learn.done, cert: TR.certReady() }));
    check(before === afterR, 'rewards are cosmetic: points, skills, road, lessons, test and certificate unchanged');
    check(await p.evaluate(() => TR.S.seasons.stickers.every((s) => Object.keys(s).sort().join() === 'at,key,kind,ref')), 'a sticker is a label and a date, nothing more');
    /* The streak: skip the next week, then two weeks later it is paused (nothing lost); then the out-of-season fireworks
       challenge (14-20 December) carries it on. */
    await p.evaluate(() => TR.setSeasonDate('2026-11-26'));
    let s = await text(p, '#tw-mine');
    check(/1 week with a challenge done/.test(s) && /paused, not lost/.test(s) && await p.locator('#tw-mine .tw-sticker').count() === 2, 'a missed week: the streak is paused, not lost, and the stickers stay', s);
    await p.evaluate(() => TR.setSeasonDate('2026-12-16'));
    check(/Christmas hazards/.test(await text(p, '#view')) && await p.locator('#tw-ch #tw-quick-fireworks').count() === 1, 'out of season, the fireworks challenge carries its own quick check');
    for (const q of ['fw-q1', 'fw-q2', 'fw-q3']) await answer(q, true);
    s = await text(p, '#tw-mine');
    check(/2 weeks with a challenge done/.test(s) && /This week’s is done|This week's is done/.test(s) && await p.evaluate(() => TR.S.seasons.stickers.filter((x) => x.kind === 'season').length === 1), 'the streak carries on (2), and no season sticker out of season', s);
    await axe(p, 'This week with stickers and a quick check answered');
    await ctx.close();
  }
  {
    /* The practice room's fireworks scenario (a puppy with the simulation), handled carefully. */
    const save = Object.assign({}, SAVE, { sim: { v: 1, phase: 'idle', scenSeen: ['fireworks'] } });
    const { ctx, p } = await open({ flags: ON, date: '2026-11-12', save });
    await p.evaluate(() => TR.go('thisweek'));
    await p.click('#tw-ch [data-tw-scenario="fireworks"]');
    await p.waitForSelector('#sc-h');
    check(await p.evaluate(() => TR.S.view === 'trial' && document.activeElement.id === 'sc-h'), 'Try the fireworks scenario opens it in the practice room, focus on its heading');
    for (let i = 0; i < 12 && !(await p.locator('#sc-report').count()); i++) {
      if (await p.locator('#sc-card').count()) {
        const card = await p.locator('#sc-card-h').innerText();
        await p.click(`[data-sc-opt="${card === 'Fireworks tonight' ? 'den' : 'calm'}"]`); await p.click('[data-sc="choose"]');
      } else await p.click('#sc-go');
    }
    check(await p.evaluate(() => TR.S.seasons.wk.scenario === true && TR.S.seasons.done[TR.S.seasons.wk.no] === 'fireworks-calm'), 'the fireworks scenario handled carefully: the challenge is done');
    await ctx.close();
  }

  /* ---------- 6. The kitten course, German and Welsh ---------- */
  {
    const save = Object.assign({}, SAVE, { species: 'cat', speciesSet: true });
    const { ctx, p } = await open({ flags: { seasons: true, cats: true }, date: '2026-12-03', save });
    check(await p.evaluate(() => TR.catMode === true), 'kitten course on');
    await p.evaluate(() => TR.go('thisweek'));
    let v = await text(p, '#view');
    check(/Lilies are highly toxic to cats/.test(v) && /Which of these must never be in a home with a kitten/.test(v) && !/Mince pies, Christmas pudding and Christmas cake/.test(v), 'kitten, Christmas: lilies and the kitten\'s questions, not the puppy\'s');
    check(!/\bpupp(y|ies)\b/i.test(v.replace(/Puppy remembers/g, '')), 'kitten: no puppy wording on the This week screen');
    check(await p.locator('[data-tw-scenario]').count() === 0 && /Read lesson 6: Food, water and what poisons cats/.test(v), 'kitten: no practice-room links; the challenge links to the kitten lesson');
    await p.evaluate(() => TR.setSeasonDate('2026-12-16'));
    v = await text(p, '#tw-ch');
    check(/Get all three fireworks quick-check questions right/.test(v) && !/practice room/.test(v) && /Read lesson 9/.test(v), 'kitten, fireworks week: the quick-check rule and the kitten\'s lesson 9');
    await p.evaluate(() => TR.setSeasonDate('2026-07-15'));
    v = await text(p, '#view');
    check(/Windows and balconies/.test(v) && !/Hot pavements/.test(v), 'kitten, summer: windows and balconies, not hot pavements');
    await axe(p, 'This week, kitten, summer');
    await ctx.close();
  }
  {
    const save = Object.assign({}, SAVE, { locale: 'de' });
    const { ctx, p } = await open({ flags: { seasons: true, locales: ['en', 'de'] }, date: '2026-11-05', save });
    await p.evaluate(() => TR.go('thisweek'));
    let v = await text(p, '#view');
    check(/Diese Woche/.test(v) && !/Feuerwerkszeit/.test(v), 'German: no Bonfire Night season on 5 November');
    await p.evaluate(() => TR.setSeasonDate('2026-12-31'));
    v = await text(p, '#view');
    check(/Feuerwerkszeit/.test(v) && /Silvester/.test(v) && !/Bonfire/.test(v) && /Gefahren an Weihnachten/.test(v) && /Stollen/.test(v), 'German: Silvester fireworks and Christmas, in German');
    check(!/\b(This week|Quick check|Not quite|Tips for the season)\b/.test(v), 'German: no English interface wording left on the screen');
    await ctx.close();
  }
  {
    const save = Object.assign({}, SAVE, { locale: 'cy', nation: 'wal' });
    const { ctx, p } = await open({ flags: { seasons: true, locales: ['en', 'cy'] }, date: '2026-11-05', save });
    await p.evaluate(() => TR.go('thisweek'));
    const v = await text(p, '#view');
    check(/Yr wythnos hon/.test(v) && /Tymor tân gwyllt/.test(v) && /Noson Tân Gwyllt/.test(v), 'Welsh in Wales: Bonfire Night, in Welsh');
    await ctx.close();
  }

  /* ---------- 7. A remote switch, reduced motion ---------- */
  {
    const at = Date.parse('2026-11-05T09:00:00Z');
    const before = { fn: (a) => { localStorage.setItem('trialrun.flags.remote.v1', JSON.stringify({ at: a, data: { flags: { seasonEvents: ['christmas', 'summer'] } } })); }, arg: at };
    const { ctx, p } = await open({ flags: ON, date: '2026-11-05', before });
    await p.route('**/flags.json*', (r) => r.fulfill({ contentType: 'application/json', body: '{"flags":{}}' }));
    check(await p.evaluate(() => JSON.stringify(TR.FLAGS.seasonEvents)) === '["christmas","summer"]', 'a remote switch narrows seasonEvents (fireworks off)');
    check(!/Fireworks season/.test(await text(p, '#tw-card')) && !(await p.evaluate(() => document.documentElement.hasAttribute('data-season'))), 'with fireworks switched off remotely, no fireworks season on 5 November');
    await p.evaluate(() => TR.setSeasonDate('2026-12-10'));
    check(/Christmas hazards/.test(await text(p, '#tw-card')), 'the other events still show');
    await ctx.close();
  }
  {
    const { ctx, p } = await open({ flags: ON, date: '2026-11-05', ctxOpts: { reducedMotion: 'reduce' } });
    await p.evaluate(() => TR.go('thisweek'));
    const anim = () => p.evaluate(() => [...document.querySelectorAll('#tw-fireworks .tw-spark')].map((n) => getComputedStyle(n).animationName));
    const still = await anim();
    check(still.length === 3 && still.every((a) => a === 'none'), 'reduced motion: the fireworks sparkle does not move', still);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    const moving = await anim();
    check(moving.every((a) => a === 'tw-twinkle'), 'without a reduced-motion request it twinkles slowly', moving);
    await ctx.close();
  }

  check(pageErrs.length === 0, 'no page errors, console errors or warnings', pageErrs.slice(0, 8));
  await b.close(); server.close();
  console.log('errors', errs);
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
