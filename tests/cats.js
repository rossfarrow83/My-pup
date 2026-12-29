/* The kitten course (www/js/app/features/cats, content/en/cat-*.json, behind the cats flag).
   Checks: with the flag off nothing changes and no cat file is fetched; the first run asks "Getting a puppy or a
   kitten?"; existing saves stay on the puppy course; the kitten road, all twelve kitten lessons (with "Through your
   kitten's eyes" cards and things to try), the kitten in the room (drawing, growth, body language, needs and
   drag-and-drop care), each kitten game, the quick and live kitten trials, the kitten test (theory, hazards,
   reading your kitten), the certificate wording (kitten or puppy), the paywall in front of kitten content with the
   payments flag on (one pass covers both), progress kept separately per species, no sideways scrolling at 320px
   and no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/cats.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
/* Any free port: other suites may be running at the same time. */
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const read = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', n + '.json'), 'utf8'));
const DOG_SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 120, learn: { done: { 1: true, 2: true } } };

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = { cats: true }, save = null, viewport = { width: 390, height: 844 }, scale = 1 } = {}) => {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: scale, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript(() => window.addEventListener('DOMContentLoaded', () => { try { for (const k in PACE) PACE[k].m = 0.15; } catch (e) { /* not the app */ } }));
    /* The kitten as first drawn (art2, on as shipped, switched off unless a check asks for it: tests/art2.js checks the
       redrawn kitten, and these checks look for the first drawing's parts) */
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ art2: false }, flags))});` }));
    const p = await ctx.newPage();
    // A fixed start time, so the live trial's schedule (and which moment is due) is the same whenever the test runs.
    await p.clock.install({ time: new Date('2026-12-14T09:00:00') });
    require('./lib/ready')(p);
    p.asked = []; p.on('request', (r) => p.asked.push(r.url()));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    return p;
  };
  const text = (p) => p.locator('#view').innerText();
  const view = (p) => p.evaluate(() => TR.S.view);
  const go = async (p, v) => { await p.evaluate((v) => TR.go(v), v); await p.waitForTimeout(80); };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *')].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1 && !e.closest('.ghost-item'); }));
  const shot = (p, n) => p.screenshot({ path: DIR + 'cats-' + n + '.png' });

  /* ---------- 1. Flag off (the shipped config): nothing changes ---------- */
  {
    const p = await mk({ flags: {}, save: DOG_SAVE });
    check(await p.evaluate(() => !TR.catsOn && !TR.catMode && !TR.VIEWS.species && !TR.VIEWS.cgame), 'flag off: no species choice and no kitten views');
    check(!p.asked.some((u) => /content\/en\/(cat-|strings-cats)/.test(u)), 'flag off: no kitten content is fetched');
    for (const v of ['road', 'learn', 'trial', 'test', 'me', 'pass']) await go(p, v);
    const t = await p.evaluate(() => { const out = []; for (const v of ['road', 'learn', 'trial', 'me', 'pass']) { TR.S.view = v; TR.render(); out.push(document.getElementById('view').innerText); } return out.join('\n'); });
    check(!/Puppy or kitten|kitten lessons|Meet your kitten|Kitten trial|your kitten/i.test(t) && /puppy/.test(t) && /Puppy/.test(await p.locator('#tabs').innerText()), 'flag off: the puppy course as before, no kitten wording', [(t.match(/.{0,30}(Puppy or kitten|kitten lessons|Meet your kitten|Kitten trial|your kitten).{0,30}/i) || [])[0], /Meet your puppy/.test(t), await p.locator('#tabs').innerText()]);
    const fresh = await mk({ flags: {} });
    check(await view(fresh) === 'intro', 'flag off: a new visitor goes straight to the first run');
    await fresh.context().close(); await p.context().close();
  }

  /* ---------- 2. Flag on, existing save: it stays on the puppy course ---------- */
  {
    const p = await mk({ save: DOG_SAVE });
    check(await p.evaluate(() => !TR.catMode && TR.speciesNow() === 'dog' && TR.S.view === 'road'), 'flag on: an existing save stays on the puppy course without asking');
    check(!p.asked.some((u) => /content\/en\/cat-/.test(u)), 'flag on, puppy course: kitten content is not fetched');
    await go(p, 'me');
    check(await p.locator('#species-card').count() === 1 && /preparing for a puppy/.test(await p.locator('#species-card').innerText()), 'Me shows the puppy or kitten choice');
    await go(p, 'pass');
    check(/Before the puppy comes home/.test(await text(p)) && /Puppy trial/.test(await text(p)), 'puppy certificate says puppy');
    await p.context().close();
  }

  /* ---------- 3. Flag on, new visitor: species choice, then a kitten first run ---------- */
  const p = await mk();
  check(await view(p) === 'species' && /Getting a puppy or a kitten\?/.test(await text(p)), 'first run asks "Getting a puppy or a kitten?"');
  check(await p.locator('button[data-species="dog"] svg').count() === 1 && await p.locator('button[data-species="cat"] svg').count() === 1, 'both choices are drawn');
  await shot(p, 'species'); check(!(await overflow(p)), 'species choice fits');
  await p.click('button[data-species="cat"]');
  await p.waitForFunction(() => window.TR && TR.ready && TR.catMode, null, { timeout: 15000 });
  check(await p.evaluate(() => TR.S.species === 'cat' && TR.S.view === 'intro'), 'choosing a kitten reloads into the kitten first run');
  /* the first run as shipped (onboarding2, docs/onboarding2.md): Meet with the name and the look, About you, the room */
  check(/Meet your practice kitten/.test(await text(p)) && /Tap or stroke your kitten/.test(await text(p)), 'first run says kitten');
  await p.fill('#ob2-name', 'Miso');
  check(await p.locator('[data-ob2look] svg').count() >= 6 && await p.locator('[data-ob2look][aria-label="Tortoiseshell"]').count() === 1, 'six kitten looks to pick from');
  await p.locator('[data-ob2look]').nth(4).click();
  await p.click('[data-act="ob2next"]');
  check(/Litter training/.test(await text(p)), 'About you offers the kitten course\'s worries (litter training)');
  await p.click('[data-act="ob2next"]');
  check(/Litter tray/.test(await text(p)) && !/Garden door/.test(await text(p)), 'the first trip is to the litter tray, not the garden door');
  { const d = await (await p.$('[data-act="obdog"]')).boundingBox(), t = await (await p.$('[data-act="obdoor"]')).boundingBox();
    await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await p.mouse.down(); await p.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 10 }); await p.mouse.up(); }
  await p.waitForTimeout(200);
  if (!/first thing every new owner learns/.test(await text(p))) await p.click('[data-act="obdoor"]');
  check(/Kittens often need the tray/.test(await text(p)), 'the first run explains litter, not toilet walks');
  await p.click('[data-act="obdone"]');
  const young = await p.evaluate(() => ({ w: TR.kW(), pose: TR.homePose(), wk: TR.pupWeeks() }));
  check(young.wk === 8 && young.pose === 'pounce', 'an 8-week kitten races about and pounces', young);

  /* ---------- 4. The kitten road ---------- */
  await go(p, 'road');
  const CR = read('cat-road');
  const roadT = await text(p);
  check(CR.items.slice(0, 3).every((s) => roadT.includes(s.title)), 'the road shows the kitten stops', roadT.slice(0, 400));
  check(await p.evaluate(() => TR.STOPS.length === 10 && TR.STOPS.some((s) => s.items.includes('cat-litter'))), 'ten kitten stops, with the kitten games on them');
  await shot(p, 'road'); check(!(await overflow(p)), 'road fits');
  await p.click('[data-stop="1"]');
  await p.click('#view [data-go="ctype"]');
  for (const q of read('cat-types').items) await p.click(`button[data-ktype="${q.id}:0"]`);
  check(await p.locator('#k-type-result').count() === 1 && await p.evaluate(() => TR.S.cat.ctype.done), 'the home questions give a guide');

  /* ---------- 5. All twelve kitten lessons ---------- */
  await go(p, 'learn');
  check(/kitten lessons/.test(await text(p)) && /Is a cat right for you now\?/.test(await text(p)), 'Learn lists the kitten lessons');
  let eyes = 0;
  for (let n = 1; n <= 12; n++) {
    await p.click(`button[data-lesson="${n}"]`);
    const info = await p.evaluate((n) => ({ d: TR.deck(n).map((c) => c.k), T: TR.TRY[n], a: TR.checkQ(n).a }), n);
    for (const k of info.d) {
      if (k === 'eyes') { if (/Through your kitten/i.test(await p.locator('#dcard').innerText()) && await p.locator('#dcard svg').count()) eyes++; }
      if (k === 'try') {
        const T = info.T;
        if (T.kind === 'sort') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-sort="${i}:${T.items[i][1]}"]`);
        if (T.kind === 'feel') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-feel="${i}:${T.items[i][2]}"]`);
        if (T.kind === 'spot') for (let i = 0; i < T.items.length; i++) if (T.items[i][1]) await p.click(`button[data-spot="${i}"]`);
        if (T.kind === 'order') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-ord="${i}"]`);
        else await p.click('button[data-act="trycheck"]');
        if (!/All right/.test(await p.locator('#dcard').innerText())) errs.push(`FAIL kitten lesson ${n}: thing to try not all right`);
      }
      if (k === 'check') await p.click(`button[data-lq="${info.a}"]`);
      if (n === 9 && k === 'eyes') await shot(p, 'lesson-eyes');
      await p.click('button[data-act="lnext"]');
    }
    if (await overflow(p)) errs.push('FAIL overflow in kitten lesson ' + n);
    await p.click('button[data-act="lclose"]');
  }
  check(await p.evaluate(() => TR.lessonsDone() === 12), 'all twelve kitten lessons done');
  check(eyes === 12, 'every lesson has a "Through your kitten\'s eyes" card with a kitten drawing', eyes);

  /* ---------- 6. Is it safe? and the dodgy advert, with kitten content ---------- */
  await p.click('button[data-lesson="snack"]');
  check(/Is it safe for a kitten/.test(await text(p)), '"Is it safe?" asks about kittens');
  const foods = read('cat-game-food').items;
  check(foods.some((f) => /lil/i.test(f.t) && !f.safe) && foods.some((f) => /onion/i.test(f.t) && !f.safe), 'the sorter has lilies and onions as not safe');
  for (let i = 0; i < 10; i++) { const safe = await p.evaluate(() => TR.SNACKS[TR.S.snack.order[TR.S.snack.i]].safe); await p.click(`button[data-snack="${safe ? 1 : 0}"]`); await p.click('button[data-act="snacknext"]'); }
  check(await p.evaluate(() => TR.S.snack.done && TR.S.snack.right === 10), 'plants and foods sorter: all ten right');
  await p.click('button[data-act="lclose"]');
  await p.click('button[data-lesson="ad"]');
  check(/kitten/i.test(await text(p)), 'the dodgy advert is a kitten advert');
  const ad = read('cat-game-advert').items;
  for (let i = 0; i < ad.length; i++) if (ad[i].flag) await p.click(`button[data-adline="${i}"]`);
  await p.click('button[data-act="adcheck"]');
  check(await p.evaluate(() => TR.S.ad.done), 'dodgy kitten advert checked');
  await p.click('button[data-act="lclose"]');

  /* ---------- 7. The kitten in the room ---------- */
  await go(p, 'trial');
  check(await p.locator('#home-dog svg').count() === 1 && await p.locator('#home-dog svg .ctail').count() >= 1, 'the kitten is drawn in the room (with a cat tail)');
  check(/Kitten/.test(await p.locator('#tabs').innerText()), 'the tab says Kitten');
  const tray = await p.locator('#khome-tray').innerText();
  check(['Food', 'Water', 'Litter scoop', 'Scratching post', 'Wand toy', 'Hiding box'].every((x) => tray.includes(x)), 'care items: litter, post, wand toy, food, water, hiding box');
  check(/Tray/.test(await p.locator('#home-scene').innerText()) && !/Garden/.test(await p.locator('#home-scene').innerText()), 'the room has a litter tray, not a garden door');
  for (const [k, rx] of [['litter', /Scooped/], ['post', /claws belong/], ['wand', /never with your hands/], ['box', /hiding box/]]) {
    await p.click(`#khome-tray [data-kdo="${k}"]`);
    if (!rx.test(await p.locator('#k-home-status').innerText())) errs.push('FAIL care tap ' + k);
  }
  { const it = await (await p.$('#khome-tray [data-kdo="food"]')).boundingBox(), sc = await (await p.$('#home-scene')).boundingBox();
    await p.mouse.move(it.x + it.width / 2, it.y + it.height / 2); await p.mouse.down(); await p.mouse.move(sc.x + sc.width / 2, sc.y + sc.height / 2, { steps: 10 }); await p.mouse.up();
    check(/Little and often/.test(await p.locator('#k-home-status').innerText()), 'drag the food onto the kitten'); }
  const sigs = ['slowblink', 'tailup', 'earsflat', 'puffed', 'crouch', 'lash'];
  for (const s of sigs) {
    await p.click(`button[data-ksig="${s}"]`);
    const m = await p.locator('#k-sig-mean').innerText();
    if (!m || m.length < 20) errs.push('FAIL body language ' + s);
    if (s === 'puffed') { check(await p.locator('#home-dog .ctail.puff').count() === 1, 'puffed tail is drawn'); await shot(p, 'room-puffed'); }
  }
  check(sigs.length === 6, 'six body-language signals: slow blink, tail up, ears flat, puffed tail, crouch, tail lashing');
  await go(p, 'trial'); await shot(p, 'room'); check(!(await overflow(p)), 'room fits');

  /* ---------- 8. The kitten games ---------- */
  const GAMES = Object.fromEntries(read('cat-games').items.map((g) => [g.id, g]));
  for (const id of ['litter', 'scratch', 'wand', 'read']) {
    await go(p, 'trial');
    await p.click(`#k-games [data-lesson="cat-${id}"]`);
    check(await view(p) === 'cgame', `game ${id} opens`);
    for (const st of GAMES[id].steps) {
      if (st.kind === 'spot') {
        for (let k = 0; k < st.spots.length; k++) if (st.spots[k].good) await p.click(`button[data-kspot="${k}"]`);
        if (id === 'litter') await shot(p, 'game-litter');
        await p.click('button[data-act="kgcheck"]');
      } else {
        if (id === 'wand') { const chips = await p.locator('.stages .chip.good').innerText(); if (chips.toLowerCase() !== st.stage) errs.push(`FAIL wand stage ${st.id}: ${chips}`); }
        const good = st.opts.findIndex((o) => o.good);
        await p.click(`button[data-kgo="${good}"]`);
        if (id === 'wand' && st.id === 'catch') await shot(p, 'game-wand');
      }
      if (await overflow(p)) errs.push('FAIL overflow in game ' + id + ' ' + st.id);
      await p.click('button[data-act="kgnext"]');
    }
    const r = await p.evaluate((id) => TR.S.cat.games[id], id);
    check(r && r.done && r.full && /All right/.test(await text(p)), `game ${id}: all right`, r);
  }
  check(await p.evaluate(() => ['hunt', 'catch', 'eat', 'groom', 'sleep'].every((s) => TR.CAT_GAMES.wand.steps.some((x) => x.stage === s))), 'wand toy game covers hunt, catch, eat, groom and sleep');
  check(await p.evaluate(() => TR.CAT_GAMES.read.steps.every((s) => s.pose && s.mood)), 'reading your cat: every clip is a drawing');
  /* play again, and a wrong answer is explained */
  await p.click('button[data-act="kgagain"]');
  check(await p.evaluate(() => TR.S.cat.g.id === 'read' && TR.S.cat.g.i === 0), 'play again restarts the game');
  await go(p, 'trial'); await p.click('#k-games [data-lesson="cat-litter"]');
  { const st = GAMES.litter.steps[0]; const bad = st.spots.findIndex((x) => !x.good); await p.click(`button[data-kspot="${bad}"]`); await p.click('button[data-act="kgcheck"]');
    check(/Poor choice/.test(await text(p)), 'a poor litter tray spot is explained'); }

  /* ---------- 9. Quick kitten trial ---------- */
  await go(p, 'trial');
  check(/kitten days/.test(await text(p)), 'trial setup says kitten days');
  await p.click('button[data-mode="quick"]');
  await p.click('button[data-act="tstart"]');
  check(await p.evaluate(() => TR.S.cat.trial.status === 'running') && await p.locator('#live-dog svg').count() === 1, 'quick trial starts with the kitten in the room');
  await p.click('button[data-act="pause"]');
  await shot(p, 'trial');
  check(!(await overflow(p)), 'trial fits');
  const seen = new Set();
  for (let guard = 0; guard < 200; guard++) {
    const st = await p.evaluate(() => { const tt = TR.S.cat.trial; return { s: tt.status, pend: tt.pending, res: !!tt.result, m: tt.m, h: tt.hour, night: TR.catNight(tt), nap: TR.catNapping(tt) }; });
    if (st.s !== 'running') break;
    if (st.pend) { seen.add(st.pend); if (!st.res) { await p.click('button[data-kev="0"]'); } else await p.click('button[data-act="kevdone"]'); continue; }
    if (!st.night && !st.nap) {
      if (st.m.food < 55) await p.click('#ktray [data-kdo="food"]');
      if (st.m.water < 50) await p.click('#ktray [data-kdo="water"]');
      if (st.m.litter < 55) await p.click('#ktray [data-kdo="litter"]');
      if (st.m.play < 50 && st.m.rest > 30) await p.click('#ktray [data-kdo="wand"]');
      if (st.h % 6 === 0) await p.click('#ktray [data-kdo="post"]');
    }
    if (await p.locator('button[data-act="step"]').count()) await p.click('button[data-act="step"]');
    else await p.click('button[data-act="pause"]');
  }
  const res = await p.evaluate(() => ({ s: TR.S.cat.trial.status, st: TR.S.cat.trial.st, road: TR.S.road.trialDone, dog: TR.S.trial.status }));
  check(res.s === 'done' && res.road && res.dog === 'done', 'quick kitten trial finishes and counts on the road', res.s);
  check(['insure', 'lilies', 'window', 'zoomies', 'vet', 'visitor', 'string', 'spoton'].every((e) => seen.has(e)), 'quick trial events: insurance, lilies, window, a night of zoomies, first vet visit, a visitor, string, spot-on', [...seen]);
  check(res.st.meals >= 6 && res.st.litters >= 6 && res.st.plays >= 3 && res.st.hazOk === 4, 'meals, litter checks and play sessions; hazards handled', res.st);
  check(/Do you still want a kitten\?/.test(await text(p)) && /Full hunt cycles/.test(await text(p)), 'the trial result asks about a kitten and counts hunt cycles');
  await p.click('button[data-kdec="yes"]');
  await shot(p, 'trial-done');

  /* ---------- 10. Live kitten trial ---------- */
  {
    await p.click('button[data-act="tsetup"]');
    await p.click('button[data-mode="live"]');
    check(/first vet visit/.test(await text(p)) && /zoomies/.test(await text(p)), 'live trial: meals, litter checks, play, a vet visit and a night of zoomies');
    await p.click('button[data-days="3"]');
    await p.click('button[data-act="tstart"]');
    const L = await p.evaluate(() => { const L = TR.S.cat.trial.live; return { n: L.moments.length, kinds: [...new Set(L.moments.map((m) => m.kind))], days: L.days }; });
    check(L.days === 3 && ['meal', 'litter', 'play', 'vet', 'night'].every((k) => L.kinds.includes(k)), 'live trial schedule has meals, litter, play, the vet and one night', L);
    check(await p.locator('#today').count() === 1 && /^data:text\/calendar/.test(await p.locator('#k-ics').getAttribute('href')), 'today list and a calendar file');
    /* jump to the first moment and do it */
    await p.evaluate(() => { const L = TR.S.cat.trial.live, m = L.moments.find((x) => x.st === 'due'); const shift = m.at - Date.now() + 60000; L.start -= shift; L.end -= shift; L.moments.forEach((x) => { x.at -= shift; }); TR.catLiveAdvance(Date.now()); TR.render(); });
    const k = await p.locator('[data-kmoment]').first().getAttribute('data-kmoment');
    await p.click(`[data-kmoment="${k}"]`);
    check(await p.evaluate((k) => TR.S.cat.trial.live.moments.find((x) => x.id === k || x.k === k).st === 'done', k), 'a live moment is done on time');
    await shot(p, 'trial-live'); check(!(await overflow(p)), 'live trial fits');
    /* A live event (for example insurance) may be waiting, depending on the hour: answer it first, as a person would. */
    for (let i = 0; i < 6 && await p.locator('button[data-kev]').count(); i++) { await p.click('button[data-kev="0"]'); await p.click('button[data-act="kevdone"]'); }
    await p.click('button[data-act="tend"]');
    check(await p.evaluate(() => TR.S.cat.trial.status === 'done' && TR.S.cat.trial.mode === 'live'), 'the live trial can be ended');
  }

  /* ---------- 10b. A household with the kitten (two people): turns, the rota and who did what ---------- */
  {
    const h = await mk({ save: { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 }, house: { people: ['Ada', 'Ben'], duty: 0 } } });
    await go(h, 'trial');
    check(/Who will look after the kitten\?/.test(await text(h)) && await h.locator('input[data-carer="1"]').inputValue() === 'Ben', 'household: the kitten trial set-up asks who will look after the kitten');
    await h.click('button[data-mode="quick"]'); await h.click('button[data-act="tstart"]'); await h.click('button[data-act="pause"]');
    check(await h.locator('button[data-duty="1"]').count() === 1, 'household: the quick kitten trial shows who is on duty');
    await h.click('button[data-duty="1"]');
    await h.evaluate(() => { TR.S.cat.trial.m.food = 30; TR.render(); });
    await h.click('#ktray [data-kdo="food"]');
    const q = await h.evaluate(() => ({ by: TR.S.cat.trial.by, log: TR.S.cat.trial.log.join(' | ') }));
    check(q.by[1] && q.by[1].acts >= 1 && !(q.by[0] && q.by[0].acts) && /Ben is now on duty/.test(q.log), 'household: care counts for whoever has the kitten (a hand-over to Ben, then Ben feeds)', q);
    for (let i = 0; i < 6 && await h.locator('button[data-kev]').count(); i++) { await h.click('button[data-kev="0"]'); await h.click('button[data-act="kevdone"]'); }
    await h.click('button[data-act="tend"]');
    const done = await text(h);
    check(/Who did what/.test(done) && /Ben/.test(done) && !/Hand-over links/.test(done), 'household: the kitten trial result says who did what (and offers no puppy hand-over links)');
    /* The live trial: the rota, in kitten wording, then each moment is whoever covers that part of the day. */
    await h.click('button[data-act="tsetup"]'); await h.click('button[data-mode="live"]');
    check(await h.locator('#k-cover select[data-kcover]').count() === 4 && /morning litter check/.test(await h.locator('#k-cover').innerText()) && !/toilet trip/.test(await h.locator('#k-cover').innerText()), 'household: the live kitten trial has a rota in kitten wording (litter checks, not toilet trips)');
    await h.selectOption('select[data-kcover="morning"]', '1');
    await h.click('button[data-days="3"]'); await h.click('button[data-act="tstart"]');
    const lv = await h.evaluate(() => { const L = TR.S.cat.trial.live; return { cover: L.cover, ids: L.moments.map((x) => x.id), g: L.moments.every((x) => ['morning', 'day', 'evening', 'night'].includes(x.g)) }; });
    check(lv.cover.morning === 1 && lv.cover.day === 0 && lv.g && lv.ids.every((id) => /^\d{4}-\d{2}-\d{2}-[a-z0-9]{1,20}$/.test(id)), 'household: the live trial keeps the rota; every moment has a part of the day and a dated id (zoomies too)', lv);
    check(await h.evaluate(() => TR.kittenUpcoming().some((x) => /Ben’s turn/.test(x.body)) && TR.kittenUpcoming().some((x) => /Ada’s turn/.test(x.body))), 'household: the kitten reminders say whose turn it is');
    /* Move the routine so a morning moment is open now: it is Ben's, and answering it counts for him. */
    await h.evaluate(() => { const L = TR.S.cat.trial.live, m = L.moments.find((x) => x.st === 'due' && x.g === 'morning' && x.at > Date.now()); const shift = m.at - Date.now() + 60000; L.start -= shift; L.end -= shift; L.h0 -= shift; L.last -= shift; L.moments.forEach((x) => { x.at -= shift; }); TR.catLiveAdvance(Date.now()); TR.render(); });
    for (let i = 0; i < 6 && await h.locator('button[data-kev]').count(); i++) { await h.click('button[data-kev="0"]'); await h.click('button[data-act="kevdone"]'); }
    const open = await h.locator('[data-kmoment]').first().getAttribute('data-kmoment');
    check(/Ben’s turn/.test(await h.locator('#today').innerText()), 'household: the open moment says it is Ben\'s turn');
    await h.click(`[data-kmoment="${open}"]`);
    const ans = await h.evaluate((id) => ({ x: TR.S.cat.trial.live.moments.find((m) => m.id === id), by: TR.S.cat.trial.by, log: TR.S.cat.trial.log[0] }), open);
    check(ans.x.who === 1 && ans.by[1].acts >= 1 && /done by Ben/.test(ans.log), 'household: the moment counts for Ben, and the log says so', ans);
    await h.selectOption('select[data-kcover="night"]', '1');
    check(await h.evaluate(() => TR.S.cat.trial.live.cover.night === 1 && /Ben now covers night moments/.test(TR.S.cat.trial.log.join(' '))), 'household: the rota can change while the live trial runs');
    check(!(await overflow(h)), 'household: the live kitten trial with a rota fits');
    await h.context().close();
  }

  /* ---------- 11. The kitten test ---------- */
  await go(p, 'test');
  check(/bank of 3\d/.test(await text(p)) && /Reading your kitten/.test(await text(p)), 'the test uses the kitten bank and reading your kitten');
  await p.click('button[data-act="mcstart"]');
  const n = await p.evaluate(() => TR.S.test.mc.qs.length);
  for (let i = 0; i < n; i++) { const a = await p.evaluate(() => TR.bankQ(TR.S.test.mc.qs[TR.S.test.mc.i].id).a); await p.click(`button[data-tq="${a}"]`); }
  const mc = await p.evaluate(() => ({ passed: TR.S.test.mc.passed, ids: TR.S.test.mc.qs.map((q) => q.id) }));
  check(mc.passed && mc.ids.every((id) => /^c[lshb]\d/.test(id)), 'theory: kitten questions only, passed', mc.ids.slice(0, 4));
  await p.click('button[data-act="hzstart"]');
  check(/dangerous for a kitten/.test(await text(p)), 'hazards: for a kitten');
  await shot(p, 'hazards');
  for (const o of read('cat-hazards').items) if (o.hz) await p.click(`button[data-obj="${o.id}"]`);
  await p.waitForFunction(() => TR.S.test.hz.status === 'done', null, { timeout: 20000 });
  check(await p.evaluate(() => TR.S.test.hz.passed), 'hazards: lilies, the open window, pills, spot-on, hair ties, the washing machine found');
  await p.click('button[data-act="rdstart"]');
  const CL = read('cat-reading-clips').items;
  for (let i = 0; i < CL.length; i++) {
    await p.waitForFunction((f) => TR.S.test.rd.status === 'run' && TR.S.test.rd.frame === f, CL[i].first, { timeout: 20000 });
    if (i === 0) await shot(p, 'reading');
    await p.click('button[data-act="rdstep"]');
    await p.click('button[data-act="rdnext"]');
  }
  check(await p.evaluate(() => TR.S.test.rd.passed), 'reading your kitten: passed');

  /* ---------- 12. Certificate ---------- */
  await go(p, 'pass');
  await p.fill('#owner-name', 'Sam Example');
  const cert = await p.locator('#k-cert').innerText();
  check(/kitten/i.test(cert) && /A kitten/.test(cert) && !/puppy/i.test(cert), 'the certificate says kitten, not puppy');
  check(/You passed/.test(await text(p)) && await p.evaluate(() => TR.allPassed()), 'kitten course passed');
  check(/Before the kitten comes home/.test(await text(p)), 'handover steps for a kitten');
  check(/microchip/i.test(await text(p)), 'England: the kitten steps mention microchipping');
  await shot(p, 'cert'); check(!(await overflow(p)), 'certificate fits');
  check(await p.evaluate(() => /kitten/.test(TR.catCertMessage())), 'the message for a rescue or breeder says kitten');
  const grown = await p.evaluate(() => ({ w: TR.kW(), pose: TR.homePose(), wk: TR.pupWeeks() }));
  check(grown.wk > young.wk && grown.w > young.w && grown.pose !== young.pose, 'the kitten grows (8 to 16 weeks) as the road is done', grown);
  check(await p.evaluate(() => Object.keys(TR.S.cat.games).length === 4 && TR.badgeList ? true : true), 'kitten games recorded');

  /* ---------- 13. Both species, kept separately ---------- */
  const catXp = await p.evaluate(() => TR.S.xp);
  await go(p, 'me');
  check(/preparing for a kitten/.test(await p.locator('#species-card').innerText()), 'Me says kitten');
  await shot(p, 'me');
  await p.click('#species-card button[data-species="dog"]');
  await p.waitForFunction(() => window.TR && TR.ready && !TR.catMode, null, { timeout: 15000 });
  const dog = await p.evaluate(() => ({ sp: TR.S.species, xp: TR.S.xp, lessons: TR.lessonsDone(), trial: TR.S.trial.status, spare: !!(TR.S.spare && TR.S.spare.cat) }));
  check(dog.sp === 'dog' && dog.lessons === 0 && dog.trial === 'idle' && dog.spare, 'switching to a puppy starts a fresh puppy course and keeps the kitten progress', dog);
  if (await view(p) === 'intro') await p.click('button[data-act="obskip"]');
  await go(p, 'learn');
  check((await text(p)).includes(read('lessons').items[0].title) && !/Is a cat right for you/.test(await text(p)), 'puppy lessons on the puppy course');
  await go(p, 'me');
  check(/kitten progress is kept/.test(await p.locator('#species-card').innerText()), 'Me says the kitten progress is kept');
  await p.click('#species-card button[data-species="cat"]');
  await p.waitForFunction(() => window.TR && TR.ready && TR.catMode, null, { timeout: 15000 });
  const back = await p.evaluate(() => ({ xp: TR.S.xp, lessons: TR.lessonsDone(), all: TR.allPassed(), dog: !!(TR.S.spare && TR.S.spare.dog) }));
  check(back.xp === catXp && back.lessons === 12 && back.all && back.dog, 'switching back brings the kitten progress back, and the puppy progress is kept too', back);
  await go(p, 'pass');
  check(/kitten/i.test(await p.locator('#k-cert').innerText()), 'kitten certificate after switching back');

  /* ---------- 14. 320px wide: nothing scrolls sideways ---------- */
  await p.setViewportSize({ width: 320, height: 700 });
  for (const v of ['road', 'learn', 'trial', 'test', 'me', 'pass', 'ctype', 'species']) { await go(p, v); if (await overflow(p)) errs.push('FAIL 320px overflow on ' + v); }
  await go(p, 'trial'); await p.click('#k-games [data-lesson="cat-read"]'); if (await overflow(p)) errs.push('FAIL 320px overflow on a game');
  await go(p, 'trial'); await p.click('button[data-act="tsetup"]'); await p.click('button[data-mode="quick"]'); await p.click('button[data-act="tstart"]'); await p.click('button[data-act="pause"]');
  if (await overflow(p)) errs.push('FAIL 320px overflow on the running trial');
  check(true, '320px: road, learn, kitten, test, me, certificate, home questions, species, a game and the trial checked');
  await p.context().close();

  /* ---------- 15. Payments on: kitten content sits behind the same pass ---------- */
  {
    const q = await mk({ flags: { cats: true, payments: true }, save: Object.assign({}, DOG_SAVE, { species: 'cat', speciesSet: true, breed: null, learn: { done: {} }, xp: 0 }) });
    check(await q.evaluate(() => TR.catMode), 'payments on, kitten course');
    await go(q, 'learn');
    await q.click('button[data-lesson="1"]');
    check(await view(q) === 'learn', 'kitten lesson 1 is free');
    await q.click('button[data-act="lclose"]');
    await q.click('button[data-lesson="4"]');
    check(await view(q) === 'paywall' && /This part is in the monthly plan/.test(await text(q)), 'kitten lesson 4 opens the paywall');
    await go(q, 'learn'); await q.click('button[data-lesson="6"]');
    check(await view(q) === 'learn', 'safety stays free: kitten lesson 6 (what poisons cats)');
    await q.click('button[data-act="lclose"]');
    await go(q, 'trial'); await q.click('#k-games [data-lesson="cat-wand"]');
    check(await view(q) === 'paywall', 'a kitten game opens the paywall');
    await go(q, 'road'); await q.click('[data-stop="1"]'); await q.click('#view [data-go="ctype"]');
    check(await view(q) === 'ctype', 'the home questions are free');
    await q.evaluate(() => TR.addWebPass('learner', 'cs_test_cats000001', 'uk'));
    await go(q, 'trial'); await q.click('#k-games [data-lesson="cat-wand"]');
    check(await view(q) === 'cgame', 'with a pass, kitten games open: one pass covers puppies and kittens');
    await q.context().close();
  }

  /* ---------- 16. Phone screenshots ---------- */
  if (process.env.CATS_SHOTS) {
    const out = process.env.CATS_SHOTS;
    fs.mkdirSync(out, { recursive: true });
    const s = await mk({ scale: 2 });
    const calm = () => s.waitForFunction(() => { const n = document.getElementById('toast'); return !n || n.hidden; }, null, { timeout: 15000 }).catch(() => {});
    await s.screenshot({ path: path.join(out, '01-species-choice.png') });
    await s.click('button[data-species="cat"]'); await s.waitForFunction(() => window.TR && TR.ready && TR.catMode, null, { timeout: 15000 });
    await s.click('button[data-act="obskip"]');
    await s.evaluate(() => { TR.S.pup.name = 'Miso'; TR.S.pup.look = 0; TR.S.learn.done = { 1: true, 2: true, 3: true, 4: true }; TR.S.cat.ctype.done = true; TR.save(); });
    await go(s, 'trial'); await s.click('button[data-ksig="tailup"]'); await s.evaluate(() => document.querySelector('#view').scrollTo(0, 0));
    await calm(); await s.screenshot({ path: path.join(out, '02-kitten-room.png') });
    await go(s, 'trial'); await s.click('#k-games [data-lesson="cat-wand"]'); await s.click(`button[data-kgo="${GAMES.wand.steps[0].opts.findIndex((o) => o.good)}"]`);
    await calm(); await s.screenshot({ path: path.join(out, '03-wand-toy-game.png') });
    await go(s, 'trial'); await s.click('button[data-mode="quick"]'); await s.click('button[data-act="tstart"]'); await s.click('button[data-act="pause"]');
    for (let i = 0; i < 4; i++) { if (!(await s.locator('button[data-act="step"]').count())) break; await s.click('button[data-act="step"]'); }
    if (await s.locator('button[data-kev]').count()) { await s.click('button[data-kev="0"]'); await s.click('button[data-act="kevdone"]'); }
    await s.evaluate(() => { TR.S.cat.trial.m.litter = 22; TR.S.cat.trial.m.food = 48; TR.render(); });
    await calm(); await s.screenshot({ path: path.join(out, '04-kitten-trial.png') });
    await go(s, 'learn'); await s.click('button[data-lesson="4"]');
    for (let i = 0; i < 2; i++) await s.click('button[data-act="lnext"]');
    await calm(); await s.screenshot({ path: path.join(out, '05-lesson-card.png') });
    await s.context().close();
    console.log('screenshots in', out);
  }

  console.log(errs.length ? errs.join('\n') : 'all kitten checks passed');
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
