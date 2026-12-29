/* First-time user journey polish (docs/ux-ideas.md has the bigger ideas from the same sweep). Pins each small fix:
   - after the first wee, the whole "Nice." card is in view, so "Save your puppy" is not below the fold (390x844 and
     1280x800), with focus on its heading;
   - the first-run room: the puppy (or dog, or kitten) waits clear of the Bowl label and the garden door at 320 and
     390 px, in English, German and Welsh;
   - a lesson's "Try it" sorting card says why Check is off ("Answer every one... Answered: 1 of 5"), tied to the button;
   - the breed shortlist says that choosing one finishes the step on the road (the road item needs a breed);
   - the practice games opened from the Puppy tab ("Catch the sit", "A short walk") have "Not now" back to the Puppy
     tab, with focus on that game's Play button, and no "Not now" during a running trial;
   - choosing a course or species (a reload) and changing language in Me keep focus on the new screen's heading (Meet,
     the first run as shipped: onboarding2) or on the language menu, which names Welsh as "Cymraeg";
   - segmented buttons: "2 min" stays on one line at 390 px, and the speed note is not glued to its buttons.
   Run with: NODE_PATH=$(npm root -g) node tests/firstrun.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): opens the section holding a control first */
const toRoom = require('./lib/firstrun');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const LOCALES = { locales: ['en', 'de', 'cy'] };
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done', wee: true }, nation: 'eng', pup: { name: 'Biscuit', look: 1 }, xp: 10 };

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = {}, save = null, viewport = { width: 390, height: 844 }, colorScheme = 'light', locale = 'en-GB', reducedMotion = 'no-preference' } = {}) => {
    const ctx = await b.newContext({ viewport, colorScheme, locale, reducedMotion, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    return p;
  };
  const shot = (p, n) => p.screenshot({ path: DIR + 'firstrun-' + n + '.png' });
  const focused = (p) => p.evaluate(() => { const a = document.activeElement; return a ? (a.id ? '#' + a.id : a.tagName + (a.dataset.act ? '[' + a.dataset.act + ']' : '')) + ' ' + (a.textContent || '').trim().slice(0, 40) : ''; });
  /* the first run up to its room, as shipped (onboarding2: Meet, About you) or with it switched off (tests/lib/firstrun.js) */
  const firstMinute = (p, look = 2) => toRoom(p, { look });
  /* The painted parts of the puppy against the Bowl label and the door, in px. */
  const room = (p) => p.evaluate(() => {
    const fx = [...document.querySelectorAll('#ob-scene .fix')].map((f) => f.getBoundingClientRect());
    const parts = [...document.querySelectorAll('#ob-dog svg *')].filter((e) => !['g', 'defs', 'title'].includes(e.tagName)).map((e) => e.getBoundingClientRect()).filter((r) => r.width);
    return { bedR: Math.round(fx[0].right), bowlL: Math.round(fx[1].left), bowlR: Math.round(fx[1].right), dogL: Math.round(Math.min(...parts.map((r) => r.left))), dogR: Math.round(Math.max(...parts.map((r) => r.right))), door: Math.round(document.getElementById('ob-door').getBoundingClientRect().left) };
  });

  /* ---------- 1. After the first wee: the whole card, with "Save your puppy", is in view ---------- */
  for (const [vp, scheme] of [[{ width: 390, height: 844 }, 'light'], [{ width: 1280, height: 800 }, 'dark'], [{ width: 390, height: 844 }, 'dark']]) {
    const p = await mk({ viewport: vp, colorScheme: scheme });
    await firstMinute(p);
    await p.click('#ob-door');
    await p.waitForFunction(() => { const b = document.querySelector('[data-act="obdone"]'); return b && b.getBoundingClientRect().bottom <= innerHeight; }, null, { timeout: 3000 }).catch(() => {});
    const r = await p.evaluate(() => { const s = document.querySelector('[data-act="obsave"]').getBoundingClientRect(), n = document.querySelector('[data-act="obdone"]').getBoundingClientRect(), h = document.getElementById('ob-yay').getBoundingClientRect(); return { save: s.top >= 0 && s.bottom <= innerHeight, notNow: n.bottom <= innerHeight, head: h.top >= 0 }; });
    check(r.save && r.notNow && r.head, `${vp.width}x${vp.height} ${scheme}: after the first wee, the heading, "Save your puppy" and "Not now" are all on screen`, r);
    check(/^#ob-yay /.test(await focused(p)), `${vp.width}x${vp.height}: focus is on the "Nice." heading`, await focused(p));
    await shot(p, `yay-${vp.width}-${scheme}`);
    await p.context().close();
  }
  /* Reduced motion: the same, without a smooth scroll */
  {
    const p = await mk({ reducedMotion: 'reduce' });
    await firstMinute(p); await p.click('#ob-door'); await p.waitForTimeout(100);
    check(await p.evaluate(() => document.querySelector('[data-act="obsave"]').getBoundingClientRect().bottom <= innerHeight), 'reduced motion: "Save your puppy" is on screen at once');
    await p.context().close();
  }

  /* ---------- 2. The first-run room: the puppy waits clear of the labels and the door ---------- */
  for (const [w, locale, flags, course] of [[320, 'en-GB', {}, ''], [390, 'en-GB', {}, ''], [320, 'cy-GB', LOCALES, ''], [390, 'cy-GB', LOCALES, ''], [320, 'de-DE', LOCALES, ''], [320, 'en-GB', { rescue: true, cats: true }, 'rescue'], [320, 'en-GB', { rescue: true, cats: true }, 'cat']]) {
    for (const look of [0, 2]) {
      const p = await mk({ viewport: { width: w, height: 700 }, locale, flags });
      if (course) { await p.click(`[data-course="${course}"]`); await p.waitForFunction(() => window.TR && TR.ready && TR.S.view === 'intro', null, { timeout: 15000 }); }
      await firstMinute(p, look); await p.waitForTimeout(600);
      const r = await room(p);
      check(r.dogL >= r.bowlR && r.dogR <= r.door && r.bowlL >= r.bedR, `${w} px, ${locale}${course ? ', ' + course : ''}, look ${look}: the puppy covers neither the Bowl label nor the door, and the labels do not touch`, r);
      if (look === 2) await shot(p, `room-${w}-${locale}${course ? '-' + course : ''}`);
      await p.context().close();
    }
  }

  /* ---------- 3. "Try it": why Check is off ---------- */
  {
    const p = await mk({ save: SAVE });
    await p.evaluate(() => TR.go('learn')); await p.click('[data-lesson="1"]');
    for (let i = 0; i < 8 && !(await p.locator('#dcard.try').count()); i++) await p.click('[data-act="lnext"]');
    check(await p.locator('#dcard.try [data-sort]').count() > 0, 'lesson 1 reaches its sorting card');
    const rows = await p.locator('#dcard .sortrow').count();
    check(/^Answer every one, then Check\. Answered: 0 of \d+\.$/.test(await p.locator('#try-left').innerText()) && await p.locator('[data-act="trycheck"]').isDisabled(), 'before any answer: "Answer every one, then Check. Answered: 0 of 5." and Check is off');
    check(await p.getAttribute('[data-act="trycheck"]', 'aria-describedby') === 'try-left', 'the note describes the Check button');
    await p.click('[data-sort="0:0"]');
    check(await p.locator('#try-left').innerText() === `Answer every one, then Check. Answered: 1 of ${rows}.`, 'the count goes up with each answer');
    check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.sort) === '0:0', 'focus stays on the answer just given');
    await shot(p, 'try-hint');
    for (let i = 1; i < rows; i++) await p.click(`[data-sort="${i}:1"]`);
    check(await p.locator('#try-left').count() === 0 && !(await p.locator('[data-act="trycheck"]').isDisabled()) && !(await p.getAttribute('[data-act="trycheck"]', 'aria-describedby')), 'all answered: the note goes and Check is on');
    await p.click('[data-act="trycheck"]');
    check(await p.locator('#try-left').count() === 0 && await p.locator('#dcard [role=status]').count() === 1, 'after Check: the result, no note');
    await p.context().close();
  }

  /* ---------- 4. The shortlist says what finishes the step ---------- */
  {
    const p = await mk({ save: SAVE });
    await p.click('[data-next]');
    check(await p.evaluate(() => TR.S.view) === 'match', 'the first Next step is the breed matcher');
    for (let i = 0; i < 7; i++) await p.click('[data-ans="0"]');
    check(await p.locator('#match-pick-hint').innerText() === 'Choose one to try in the trial. That finishes this step on the road.', 'the shortlist says choosing one finishes the step');
    await shot(p, 'shortlist');
    await p.click('[data-pick="lab"]');
    await p.evaluate(() => TR.go('match'));
    check(await p.locator('#match-pick-hint').count() === 0 && await p.locator('[data-pick="lab"]').innerText() === 'Chosen', 'with a breed chosen the note is gone');
    await p.context().close();
  }

  /* ---------- 5. Practice games: "Not now" back to the Puppy tab ---------- */
  {
    const p = await mk({ save: SAVE });
    await p.evaluate(() => TR.go('trial'));
    await p.click('[data-act="gamesit"]');
    check(await p.locator('[data-act="gamequit"]').innerText() === 'Not now', '"Catch the sit" has "Not now" before it starts');
    await shot(p, 'sit-not-now');
    await p.click('#tabs .tab[data-go="trial"]');
    check(await p.locator('[data-act="gamequit"]').count() === 1, 'the Puppy tab still shows the game (so "Not now" is the way out)');
    await p.focus('[data-act="gamequit"]'); await p.keyboard.press('Enter');
    check(await p.evaluate(() => TR.S.view === 'trial' && !TR.S.trial.tr) && await p.locator('[data-act="gamesit"]').count() === 1, '"Not now" goes back to the Puppy tab and its games');
    check(/^BUTTON\[gamesit\] Play/.test(await focused(p)), 'focus lands on "Catch the sit"\'s Play button', await focused(p));
    /* between two sits */
    await p.click('[data-act="gamesit"]'); await p.click('[data-act="trgo"]'); await p.click('[data-act="mark"]');
    check(await p.evaluate(() => TR.S.trial.tr && TR.S.trial.tr.phase) === 'between' && await p.locator('[data-act="gamequit"]').count() === 1, 'between sits, "Not now" is there too');
    await p.click('[data-act="gamequit"]');
    check(await p.evaluate(() => !TR.S.trial.tr), 'and leaves the game');
    await p.click('[data-act="gamewalk"]');
    check(await p.locator('[data-act="gamequit"]').count() === 1, '"A short walk" has "Not now" before it starts');
    await p.click('[data-act="gamequit"]');
    check(await p.evaluate(() => TR.S.view === 'trial' && !TR.S.trial.walk) && /^BUTTON\[gamewalk\] Play/.test(await focused(p)), 'and goes back, focus on its Play button', await focused(p));
    await p.context().close();
  }
  /* During a running trial (the hour-by-hour trial, sim2 off), the games are part of the trial: no "Not now" */
  {
    const p = await mk({ flags: { sim2: false }, save: Object.assign({}, SAVE, { breed: 'lab', match: { step: 0, a: {}, done: true } }) });
    await p.evaluate(() => { TR.go('trial'); });
    await p.locator('[data-act="quickgo"], [data-act="trstart"], [data-act="startquick"]').first().click({ timeout: 2000 }).catch(() => {});
    await p.evaluate(() => { TR.S.trial.status = 'running'; TR.S.trial.tr = { rep: 0, hits: 0, phase: 'ready', fb: null, res: [] }; TR.render(); });
    check(await p.locator('[data-act="trgo"]').count() === 1 && await p.locator('[data-act="gamequit"]').count() === 0, 'running trial: the sit game has no "Not now"');
    await p.context().close();
  }

  /* ---------- 6. Focus after a reload the person asked for ---------- */
  for (const course of ['cat', 'rescue']) {
    const p = await mk({ flags: { rescue: true, cats: true } });
    await p.focus(`[data-course="${course}"]`); await p.keyboard.press('Enter');
    await p.waitForFunction(() => window.TR && TR.ready && TR.S.view === 'intro', null, { timeout: 15000 });
    await p.waitForTimeout(100);
    /* the first run as shipped (onboarding2) starts with Meet: "Meet your practice kitten" or "... dog" */
    check(/^H1 Meet your practice (kitten|dog)/.test(await focused(p)), `choosing the ${course} course: focus on "Meet your practice ..." after the reload, not the top of the page`, await focused(p));
    check(await p.evaluate(() => sessionStorage.getItem('trialrun.refocus')) === null, 'the note is used once');
    await p.context().close();
  }
  {
    const p = await mk({ flags: { cats: true } });
    await p.focus('[data-species="cat"]'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => window.TR && TR.ready && TR.catMode, null, { timeout: 15000 }); await p.waitForTimeout(100);
    check(/^H1 Meet your practice kitten/.test(await focused(p)), 'puppy or kitten (cats flag alone): focus on "Meet your practice kitten" after the reload', await focused(p));
    await p.reload(); await p.waitForTimeout(100);
    check(!/^H1 /.test(await focused(p)), 'a later reload the person did not ask for through the app leaves focus alone');
    await p.context().close();
  }
  {
    const p = await mk({ flags: LOCALES, save: Object.assign({}, SAVE, { view: 'me' }) });
    await ME.openMeFor(p, '#me-locale');
    check(await p.locator('#me-locale option[value="cy"]').innerText() === 'Cymraeg' && await p.locator('#me-locale option[value="de"]').innerText() === 'Deutsch', 'the language menu names Cymraeg and Deutsch in their own words');
    await p.selectOption('#me-locale', 'cy');
    await p.waitForFunction(() => window.TR && TR.ready && document.documentElement.lang === 'cy', null, { timeout: 15000 }); await p.waitForTimeout(150);
    check(/^#me-locale/.test(await focused(p)), 'after changing language, focus is back on the language menu', await focused(p));
    await p.context().close();
  }

  /* ---------- 7. Segmented buttons ---------- */
  {
    const p = await mk({ save: Object.assign({}, SAVE, { breed: 'lab', match: { step: 0, a: {}, done: true } }) });
    await p.evaluate(() => TR.go('trial'));
    await p.click('[data-sim="start"]');
    await p.waitForSelector('[data-sim-session="2"]', { timeout: 5000 }).catch(() => {});
    const lines = await p.evaluate(() => [...document.querySelectorAll('[data-sim-session]')].map((b) => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
    check(lines.length === 4 && lines.slice(0, 3).every((n) => n === 1), '390 px: "2 min", "5 min" and "15 min" each stay on one line', lines);
    await shot(p, 'session');
    await p.evaluate(() => { TR.S.trial.tr = null; TR.go('trial'); }); await p.waitForTimeout(100);
    await p.evaluate(() => { TR.S.trial.tr = { rep: 0, hits: 0, phase: 'ready', fb: null, res: [] }; TR.render(); });
    const gap = await p.evaluate(() => { const s = document.querySelector('.seg.pace'), n = s && s.nextElementSibling; return s && n ? Math.round(n.getBoundingClientRect().top - s.getBoundingClientRect().bottom) : -1; });
    check(gap >= 6, 'the speed note sits at least 6 px under its buttons', gap);
    await p.context().close();
  }

  /* ---------- 8. German and Welsh wording for the new notes ---------- */
  for (const [locale, words] of [['de-DE', { quit: 'Nicht jetzt', left: /^Beantworte alle, dann tippe auf „Prüfen“\. Beantwortet: 0 von \d+\.$/, pick: /^Wähl eine aus/ }], ['cy-GB', { quit: 'Nid nawr', left: /^Atebwch bob un, yna Gwirio\. Wedi ateb: 0 o \d+\.$/, pick: /^Dewiswch un i roi cynnig arno/ }]]) {
    const p = await mk({ flags: LOCALES, locale, save: SAVE });
    await p.evaluate(() => TR.go('trial')); await p.click('[data-act="gamesit"]');
    check(await p.locator('[data-act="gamequit"]').innerText() === words.quit, `${locale}: "Not now" is translated`);
    await p.click('[data-act="gamequit"]');
    await p.evaluate(() => TR.go('learn')); await p.click('[data-lesson="1"]');
    for (let i = 0; i < 8 && !(await p.locator('#dcard.try').count()); i++) await p.click('[data-act="lnext"]');
    check(words.left.test(await p.locator('#try-left').innerText()), `${locale}: the Try it note is translated`, await p.locator('#try-left').innerText());
    await p.evaluate(() => { TR.S.learn.open = null; TR.S.match = { step: 0, a: { alone: 0, ex: 0, home: 0, groom: 0, budget: 0, exp: 0, kids: 0 }, done: true }; TR.go('match'); });
    check(words.pick.test(await p.locator('#match-pick-hint').innerText()), `${locale}: the shortlist note is translated`);
    await shot(p, 'shortlist-' + locale);
    await p.context().close();
  }

  console.log(errs.length ? errs.join('\n') : 'all first-run checks passed');
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
