/* The road to your P-plate: first run, the Road and its Next step, tabs and deep links, lesson cards, the skill board
   and spaced review, the growing puppy and its tricks, badges, the share card, streak pauses, media sections,
   reduced motion and narrow screens. Run with: NODE_PATH=$(npm root -g) node tests/road.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const { until } = require('./lib/until');
const toRoom = require('./lib/firstrun');   /* the first run up to its room, as shipped (onboarding2) or switched off */
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
/* Test media: a 40-second silent WAV (with range support, as real media hosts have), a transcript, and an optional stub manifest */
let stubManifest = null;
const wav = (() => { const n = 8000 * 40, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; })();
const TEST_MEDIA = { '/media/test-ep.wav': ['audio/wav', wav], '/media/big.wav': ['audio/wav', Buffer.alloc(31 * 1024 * 1024, 128)], '/media/test-ep.txt': ['text/plain', Buffer.from('Welcome to the panel. Today: the first week at home.')], '/media/test.vtt': ['text/vtt', Buffer.from('WEBVTT\n\n00:00.000 --> 00:05.000\nThe first night.\n')] };
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/media/manifest.json' && stubManifest) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(stubManifest)); }
  if (TEST_MEDIA[u]) {
    const [type, buf] = TEST_MEDIA[u], m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) { const s = m[1] ? +m[1] : 0, e = m[2] ? Math.min(+m[2], buf.length - 1) : buf.length - 1; res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${s}-${e}/${buf.length}`, 'Content-Length': e - s + 1, 'Accept-Ranges': 'bytes' }); return res.end(buf.subarray(s, e + 1)); }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length, 'Accept-Ranges': 'bytes' }); return res.end(buf);
  }
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5185, URL = `http://localhost:${PORT}/`;
/* A save from before the road existed: breed chosen, a finished quick trial, two lessons, theory passed. */
const OLD_SAVE = { v: 1, view: 'home', name: 'Old Saver', xp: 222, match: { step: 0, a: { alone: 1, ex: 1, home: 1, groom: 0, budget: 1, exp: 0, kids: 1 }, done: true }, breed: 'lab',
  trial: { status: 'done', day: 3, hour: 22, m: { food: 70, toilet: 70, play: 60, company: 80, rest: 80 }, ledger: [], log: [], st: { feeds: 7, toilets: 9, plays: 4, trains: 2, accidents: 1, chews: 0, nightOk: 2, nightBad: 0, hazOk: 2, hazBad: 0, okHours: 30, wakeHours: 40 }, fired: [] },
  learn: { done: { 1: true, 2: true }, open: null, card: 0, qi: 0, picked: null }, nation: 'eng',
  test: { mc: { status: 'done', i: 20, ans: [], passed: true, score: 18, blocks: [5, 4, 4, 5], qs: [], total: 20 } } };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async (opts, save) => {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London' }, opts || {}));
    /* Seed a save once per context (a reload keeps whatever the app saved since) */
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* Count analytics events without sending anything */
    await ctx.addInitScript(() => { window.__ev = []; let real; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => window.__ev.push([n, p || {}]); } }); });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *, #tabs *, #top *')].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1; }));
  const events = (p) => p.evaluate(() => window.__ev);

  /* ---------- 1. First run: Meet, About you, the first action well within 20 seconds, celebration ---------- */
  /* The first run as shipped (onboarding2, docs/onboarding2.md): Meet (the name and the look on one screen), About you
     (optional), then the room. tests/onboarding2.js covers it in full, and the earlier first run switched off. */
  let p = await mk();
  const t0 = Date.now();
  await p.goto(URL);
  check(await p.evaluate(() => S.view) === 'intro' && await p.locator('#ob2-pup').count() === 1 && await p.locator('#ob2-name').count() === 1, 'a new visitor starts with the first run, at Meet (the puppy and its name)');
  check((await p.inputValue('#ob2-name')).length > 0, 'the name field has a suggested name');
  check(await p.locator('#tabs .tab').evaluateAll((ns) => ns.every((n) => n.offsetParent === null)), 'the tab bar is out of the way during the first run');
  await p.fill('#ob2-name', 'Biscuit');
  check(await p.locator('button[data-ob2look]').count() === 4, 'four looks to pick from');
  /* the looks' coats: the old drawing's fills, or the new art's coat colour (art2, on as shipped: --pr-coat on the svg) */
  const coats = await p.locator('button[data-ob2look] svg').evaluateAll((ns) => [...new Set(ns.flatMap((n) => [(/--pr-coat:\s*([^;]+)/.exec(n.getAttribute('style') || '') || [])[1], ...[...n.querySelectorAll('ellipse')].map((e) => e.getAttribute('fill'))]).filter(Boolean))]);
  await p.click('button[data-ob2look="2"]');
  await p.click('button[data-act="ob2next"]');                                  // Meet: Next
  await p.click('button[data-act="ob2next"]');                                  // About you: Next (both questions optional)
  check(await p.evaluate(() => S.pup.name === 'Biscuit' && S.pup.look === 2 && S.onboard.step === 'room'), 'name and look are kept, and the puppy appears in its room');
  check(await p.locator('#ob-dog svg').evaluate((n) => n.outerHTML.toUpperCase().includes('#3A3A3A')) && coats.length >= 4, 'the drawing uses the chosen look', coats);
  await p.waitForSelector('#ob-coach:not([hidden])', { timeout: 20000 });
  const cueAt = (Date.now() - t0) / 1000;
  check(/Drag the puppy to the garden door/.test(await p.textContent('#ob-coach')) && await p.locator('#ob-dog .bubble').count() === 1, 'the puppy needs a wee, with a coach mark (' + cueAt.toFixed(1) + ' s)');
  check(cueAt < 20, 'the first action is possible within 20 seconds');
  // drag the puppy to the garden door                                          // tap 3
  { const d = await (await p.$('#ob-dog')).boundingBox(), dr = await (await p.$('#ob-door')).boundingBox();
    await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await p.mouse.down(); await p.mouse.move(dr.x + dr.width / 2, dr.y + dr.height / 2, { steps: 12 }); await p.mouse.up(); }
  await p.waitForSelector('#ob-yay');
  check(await p.locator('.burst').count() === 1, 'a small paw burst celebrates the first wee');
  check(/That’s the first thing every new owner learns/.test(await p.textContent('#ob-yay')) && await p.locator('button[data-act="obsave"]').count() === 1, 'then "Nice. That’s the first thing every new owner learns." and "Save your puppy"');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'ob-yay', 'focus moves to the message');
  check(await p.evaluate(() => S.xp) === 10, 'the first wee earns points');
  await p.screenshot({ path: DIR + 'road-firstrun-yay.png' });
  let ev = await events(p);
  const first = ev.find((e) => e[0] === 'onboarding_first_action');
  check(ev.some((e) => e[0] === 'onboarding_start') && first && first[1].seconds < 20, 'onboarding_start and onboarding_first_action (seconds since start) are recorded', first);
  await p.click('button[data-act="obsave"]');
  check(await p.evaluate(() => S.view) === 'road' && (await events(p)).some((e) => e[0] === 'onboarding_done'), 'with accounts off, "Save your puppy" carries on to the Road');
  check(JSON.stringify(await events(p)).indexOf('Biscuit') < 0, 'no names or personal data in analytics events');
  // a reload does not show the first run again
  await p.reload();
  check(await p.evaluate(() => S.view) === 'road', 'after the first run, the Road is the main screen');
  await p.context().close();

  /* ---------- 2. An old save skips the first run and lands on the Road with its progress ---------- */
  p = await mk({}, OLD_SAVE);
  await p.goto(URL);
  let st = await p.evaluate(() => ({ view: S.view, done: S.onboard.done, look: S.pup.look, road: roadState().map((x) => x.state), next: nextStep(), xp: S.xp, ev: window.__ev.filter((e) => e[0] === 'stop_completed').length }));
  check(st.view === 'road' && st.done && st.look === -1, 'an old save skips the first run and opens on the Road', st);
  check(st.road[0] === 'done' && st.road[7] === 'done' && st.road[1] === 'next', 'its progress shows on the road: stop 1 and the trial done, stop 2 next', st.road);
  check(st.next.label === 'Lesson: Getting your pet safely and legally' && /data-lesson="3"/.test(st.next.attrs), 'Next step goes to the first unfinished thing', st.next);
  check(st.ev === 0, 'stops already done in an old save are marked quietly, without events');
  await p.context().close();

  /* ---------- 3. Road stops and Next step routing for a few states ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done', wee: true } });
  await p.goto(URL);
  check(await p.locator('#road .stop').count() === 10, 'ten stops on the road');
  check(await p.locator('#road svg path.road-bed').count() === 1, 'a winding road is drawn behind the stops');
  st = await p.evaluate(() => nextStep());
  check(st.label === 'Breed matcher', 'a fresh start: Next step is the breed matcher', st);
  await p.click('.nextbar button');
  check(await p.evaluate(() => S.view) === 'match', 'Next step opens the matcher');
  for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
  await p.click('button[data-pick="lab"]');
  await p.click('.tab[data-go="road"]');
  st = await p.evaluate(() => ({ n: nextStep(), s1: roadState()[0].state }));
  check(st.n.label === 'Lesson: Is now the right time?' && st.s1 === 'next', 'after the matcher, Next step is stop 1’s first lesson', st);
  await p.evaluate(() => { S.learn.done[1] = S.learn.done[2] = true; save(); render(); });
  st = await p.evaluate(() => ({ n: nextStep(), states: roadState().map((x) => x.state), ev: window.__ev.filter((e) => e[0] === 'stop_completed').map((e) => e[1].stop) }));
  check(st.states[0] === 'done' && st.states[1] === 'next' && st.ev.join() === '1', 'finishing stop 1 records stop_completed and moves on', st);
  // a locked stop can be previewed, with a nudge
  await p.click('[data-stop="6"]');
  check(await p.evaluate(() => S.view) === 'stop' && /Do the next step first/.test(await p.locator('#view').innerText()) && await p.locator('#view .items [data-lesson="7"]').count() === 1, 'a locked stop can be previewed, with "Do the next step first" and its items still open');
  await p.click('#view .alert button[data-next]');
  check(await p.evaluate(() => S.view === 'learn' && S.learn.open === 3), 'the nudge’s Next step button goes to the next thing (lesson 3)');
  // later states: trial running, then the test, then the record
  await p.evaluate(() => { [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach((n) => { S.learn.done[n] = true; }); S.ad.done = S.snack.done = true; S.best.sit = 2; S.best.walk = 5; S.road.place = true; S.trial.status = 'running'; save(); go('road'); });
  st = await p.evaluate(() => nextStep());
  check(st.label === 'Carry on with the trial' && /data-go="trial"/.test(st.attrs), 'with a trial running, Next step carries on with it', st);
  await p.evaluate(() => { S.trial.status = 'done'; S.road.trialDone = true; save(); render(); });
  st = await p.evaluate(() => nextStep());
  check(st.item === 'mc' && /data-go="test"/.test(st.attrs), 'then the test', st);
  await p.evaluate(() => { ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; S.test[k].status = 'done'; }); save(); render(); });
  st = await p.evaluate(() => ({ n: nextStep(), done: stopsDone() }));
  check(st.n.label.replace(/\u2060/g, '') === 'See your P-plate' && st.done === 10, 'with everything passed, Next step shows the P-plate', st);
  await until(p, () => !!document.querySelector('#road .stop.end .flip.on'));   /* it flips 450 ms after the Road draws */
  check(await p.locator('#road .stop.end .flip.on').count() === 1, 'the end stop’s L-plate has flipped to a P-plate');
  await p.evaluate(() => document.querySelector('#road .stop.end').scrollIntoView({ block: 'center' }));
  await p.screenshot({ path: DIR + 'road-plate.png' });
  await p.context().close();

  /* ---------- 4. Tabs, deep links and focus ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.goto(URL);
  check(await p.locator('#tabs .tab').allTextContents().then((t) => t.join(',')) === 'Road,Puppy,Learn,Me', 'four tabs: Road, Puppy, Learn, Me');
  for (const [tab, view] of [['trial', 'trial'], ['learn', 'learn'], ['me', 'me'], ['road', 'road']]) {
    await p.click(`.tab[data-go="${tab}"]`);
    const s = await p.evaluate(() => ({ view: S.view, cur: [...document.querySelectorAll('.tab[aria-current="page"]')].map((n) => n.dataset.go), focus: document.activeElement && document.activeElement.tagName, hash: location.hash }));
    check(s.view === view && s.cur.join() === tab && /^H[12]$/.test(s.focus) && s.hash === '#' + view, `tab ${tab}: view, aria-current, focus on the heading, address`, s);
  }
  check(await p.locator('#tabs .tab').evaluateAll((ns) => ns.every((n) => n.tagName === 'BUTTON')), 'tabs are real buttons');
  for (const [hash, view, tab] of [['match', 'match', 'road'], ['trial', 'trial', 'trial'], ['learn', 'learn', 'learn'], ['test', 'test', 'road'], ['pass', 'pass', 'road'], ['home', 'road', 'road']]) {
    const q = await mk();
    await q.goto(URL + '#' + hash);
    const s = await q.evaluate(() => ({ view: S.view, cur: document.querySelector('.tab[aria-current="page"]').dataset.go }));
    check(s.view === view && s.cur === tab, `deep link #${hash} opens ${view} under the ${tab} tab, even for a new visitor`, s);
    await q.context().close();
  }
  { const q = await mk(); await q.goto(URL + '#take=zNotARealLink'); await q.waitForFunction(() => /could not be read/.test(document.body.innerText)); check(true, 'deep link #take= still opens the hand-over screen'); await q.context().close(); }
  { const q = await mk(); await q.goto(URL + '#invite=ABCD1234'); check(await q.evaluate(() => location.hash) === '#road', 'deep link #invite= with accounts off opens the Road'); await q.context().close(); }
  await p.context().close();

  /* ---------- 5. Reduced motion: no flips or confetti ---------- */
  p = await mk({ reducedMotion: 'reduce' });
  await p.goto(URL);
  await toRoom(p, { look: 0 }); await p.click('button[data-act="obdoor"]');
  check(await p.locator('.burst').count() === 0 && await p.locator('#ob-yay').count() === 1, 'with reduced motion: the celebration message, without the paw burst');
  await p.evaluate(() => { S.trial.status = 'done'; ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; }); S.road.flipSeen = false; S.onboard.done = true; save(); go('road'); });
  const tr = await p.locator('#road .flip-in').evaluate((n) => getComputedStyle(n).transitionDuration);
  check(await p.locator('#road .flip.on').count() === 1 && /^0s/.test(tr), 'with reduced motion the plate shows the P side at once, no flip animation', tr);
  await p.context().close();

  /* ---------- 6. 320 px wide: nothing runs off the side ---------- */
  p = await mk({ viewport: { width: 320, height: 640 } });
  await p.goto(URL);
  check(!(await overflow(p)), 'no sideways overflow at 320px: first run');
  await p.click('button[data-ob2look="3"]'); await p.click('button[data-act="ob2next"]'); check(!(await overflow(p)), 'no sideways overflow at 320px: About you');
  await p.click('button[data-act="ob2next"]'); check(!(await overflow(p)), 'no sideways overflow at 320px: room');
  await p.click('button[data-act="obdoor"]'); await p.click('button[data-act="obdone"]');
  for (const v of ['road', 'trial', 'learn', 'me']) { await p.click(`.tab[data-go="${v}"]`); check(!(await overflow(p)), 'no sideways overflow at 320px: ' + v); }
  for (const n of [1, 7, 10]) { await p.evaluate((n) => { S.stop = n; go('stop'); }, n); check(!(await overflow(p)), 'no sideways overflow at 320px: stop ' + n); }
  await p.context().close();


  /* ---------- 7. Lessons as cards: buttons, keyboard, swipe, something to try, one check ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.goto(URL + '#learn');
  await p.click('button[data-lesson="6"]');
  const D6 = await p.evaluate(() => deck(6).map((c) => c.k));
  const card = () => p.evaluate(() => S.learn.card);
  check(D6.length >= 5 && D6.length <= 7 && await p.locator('.dots i').count() === D6.length && D6.includes('eyes') && D6.includes('try') && D6[D6.length - 1] === 'check', 'a lesson is 5 to 7 cards with progress dots, a puppy’s-eye card, something to try and a check at the end', D6);
  check(/vet/.test(await p.locator('#view .note').innerText()), 'lesson cards are marked as draft for vet review');
  await p.click('button[data-act="lnext"]'); check(await card() === 1, 'Next button moves on a card');
  await p.click('button[data-act="lprev"]'); check(await card() === 0, 'Back button moves back');
  await p.keyboard.press('ArrowRight'); check(await card() === 1, 'right arrow key moves on');
  await p.keyboard.press('ArrowLeft'); check(await card() === 0, 'left arrow key moves back');
  const swipe = async (dx) => { const r = await (await p.$('#dcard')).boundingBox(), y = r.y + r.height - 30, x = r.x + r.width / 2;
    await p.mouse.move(x - dx / 2, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y, { steps: 8 }); await p.mouse.up(); };
  await swipe(-180); check(await card() === 1, 'swiping left moves on');
  await swipe(180); check(await card() === 0, 'swiping right moves back');
  while ((await p.evaluate(() => deck(6)[S.learn.card].k)) !== 'eyes') await p.click('button[data-act="lnext"]');
  { const t = await p.locator('#dcard').innerText(); check(/Through your puppy’s eyes/i.test(t) && /\bI\b/.test(t) && await p.locator('#dcard svg').count() === 1, 'a "Through your puppy’s eyes" card, in the puppy’s own words, with the puppy'); }
  await p.screenshot({ path: DIR + 'road-lesson-eyes.png' });
  check(await p.locator('#dcard video, #dcard .vid').count() === 0, 'no video player shows while a card has no video');
  while ((await p.evaluate(() => deck(6)[S.learn.card].k)) !== 'try') await p.click('button[data-act="lnext"]');
  check(await p.locator('button[data-act="lnext"]').isDisabled(), 'the thing to try has to be tried before moving on');
  const T6 = await p.evaluate(() => TRY[6]);
  const bad = T6.items.map((x, i) => (x[1] ? i : -1)).filter((i) => i >= 0), fine = T6.items.findIndex((x) => !x[1]);
  await p.click(`button[data-spot="${fine}"]`); for (const i of bad.slice(1)) await p.click(`button[data-spot="${i}"]`);
  await p.screenshot({ path: DIR + 'road-lesson-try.png' });
  await p.click('button[data-act="trycheck"]');
  check(new RegExp(`${T6.items.length - 2} of ${T6.items.length} right`).test(await p.locator('#dcard').innerText()), 'tapping the hazards in a picture gives a score with each one explained');
  await p.click('button[data-act="tryagain"]');
  for (const i of bad) await p.click(`button[data-spot="${i}"]`);
  await p.click('button[data-act="trycheck"]');
  check(/All right/.test(await p.locator('#dcard').innerText()) && !(await p.locator('button[data-act="lnext"]').isDisabled()), 'trying again and getting it all right lets you move on');
  await p.click('button[data-act="lnext"]');
  const q6 = await p.evaluate(() => ({ a: checkQ(6).a, n: checkQ(6).opts.length, id: 'L6.' + checkIndex(6) }));
  await p.click(`button[data-lq="${(q6.a + 1) % q6.n}"]`);
  check(/Not quite/.test(await p.locator('#dcard').innerText()) && await p.evaluate((id) => !!S.review[id] && S.review[id].sk === 'feeding', q6.id), 'a wrong check answer is explained, tagged by skill and kept for Puppy remembers', q6);
  await p.click('button[data-act="lnext"]');
  check(/Lesson complete/.test(await p.locator('#view').innerText()) && await p.evaluate(() => !!S.learn.done[6]), 'finishing the last card completes the lesson');
  ev = await events(p);
  check(ev.filter((e) => e[0] === 'lesson_card_completed' && e[1].lesson === 6).length >= D6.length && ev.some((e) => e[0] === 'lesson_completed' && e[1].lesson === 6), 'lesson_card_completed and lesson_completed are recorded');
  // drag-to-sort works as well as tapping (lesson 8)
  await p.click('.tab[data-go="learn"]'); await p.click('button[data-lesson="8"]');
  while ((await p.evaluate(() => deck(8)[S.learn.card].k)) !== 'try') await p.click('button[data-act="lnext"]');
  { const it = await (await p.$('[data-drag="0"]')).boundingBox(), bin = await (await p.$('.bin[data-bin="1"]')).boundingBox();
    await p.mouse.move(it.x + 10, it.y + it.height / 2); await p.mouse.down(); await p.mouse.move(bin.x + bin.width / 2, bin.y + bin.height / 2, { steps: 10 }); await p.mouse.up(); }
  check(await p.evaluate(() => S.learn.tr.a[0] === 1), 'an item can be dragged into a group');
  await p.setViewportSize({ width: 320, height: 640 }); check(!(await overflow(p)), 'no sideways overflow at 320px: a lesson card to try');
  // a card with a video: lazy, captions on, no autoplay
  await p.evaluate(() => { CARD_MEDIA['l8-c1'] = { src: 'media/none.mp4', captions: 'media/none.vtt', transcript: 'media/none.txt', poster: '', duration: 42, title: 'Test clip' }; S.learn.open = 8; openLesson(); S.learn.card = 0; render(); });
  { const v = await p.evaluate(() => { const n = document.querySelector('#dcard video'); return n && { pre: n.getAttribute('preload'), auto: n.autoplay, track: !!n.querySelector('track[default][kind="captions"]'), src: n.getAttribute('src'), tx: !!n.closest('figure').querySelector('a[data-transcript][href="media/none.txt"]') }; });
    check(v && v.pre === 'none' && !v.auto && v.track && v.tx && v.src === 'media/none.mp4', 'a card with a video gets a player: not preloaded, no autoplay, captions on, a transcript link', v); }
  await p.context().close();

  /* ---------- 8. Skill board and Puppy remembers (spaced: 1, 3, 7 days) ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.clock.install({ time: new Date('2026-12-10T10:00:00') });
  await p.goto(URL);
  await p.click('.tab[data-go="me"]');
  check(await p.locator('#skills > ul > li').count() === 6 && /Not started/.test(await p.locator('#skills').innerText()), 'the skill board in Me lists six skills, none started');
  await p.evaluate(() => { S.learn.done[6] = true; S.snack.done = true; save(); render(); });
  let sk = await p.evaluate(() => ({ lv: skillLevel('feeding'), ev: skillEv('feeding').length }));
  check(sk.lv === 1 && /Bronze/.test(await p.locator('#skills').innerText()), 'a lesson and a game in an area earn bronze', sk);
  ev = await events(p);
  check(ev.some((e) => e[0] === 'skill_level' && e[1].skill === 'feeding' && e[1].level === 'bronze'), 'skill_level is recorded');
  await p.evaluate(() => { S.snack.best = 10; ['h1', 'h2', 'h4'].forEach((id) => (S.qr[id] = true)); S.best.feeds = 9; S.best.acc = 0; S.trial.status = 'done'; S.road.trialDone = true;
    S.best.simEv = { 'food-gradual': 1, 'meals-on-time': 1 }; save(); render(); }); // a trial with all its feeding evidence: the simulation's (sim2), or the old trial's (S.best)
  sk = await p.evaluate(() => ({ lv: skillLevel('feeding'), miss: skillEv('feeding').filter((x) => !x[1]).map((x) => x[0]) }));
  check(sk.lv === 3, 'everything in an area earns gold', sk);
  await p.screenshot({ path: DIR + 'road-skills.png', fullPage: false });
  await p.click('.tab[data-go="road"]');
  check(await p.locator('.skillsum > div').count() === 6, 'a skills summary on the Road');
  // a wrong practice answer comes back the next day, then after 3 and 7 days, until right twice
  await p.click('.tab[data-go="learn"]'); await p.click('button[data-act="pracgo"]');
  const pq = await p.evaluate(() => ({ id: S.prac.cur, a: bankQ(S.prac.cur).a }));
  await p.click(`button[data-pq="${(pq.a + 1) % 3}"]`);
  let it = await p.evaluate((id) => S.review[id], pq.id);
  check(it && it.due === '2026-12-11', 'a wrong practice answer is due again tomorrow', it);
  await p.click('.tab[data-go="road"]');
  check(await p.locator('.card.rev').count() === 0, 'not on the same day');
  await p.clock.setSystemTime(new Date('2026-12-11T09:00:00'));
  await p.reload();
  check(await p.locator('.card.rev').count() === 1 && /Puppy remembers/.test(await p.locator('.card.rev').innerText()), 'next day: "Puppy remembers" on the Road');
  check(await p.evaluate((id) => S.daily.q === id, pq.id) && /From Puppy remembers/.test(await p.locator('#view').innerText()), 'and it is today’s daily question');
  await p.click('button[data-act="revgo"]');
  check(await p.evaluate(() => S.view === 'learn' && S.learn.open === 'review' && S.rev.ids.length >= 1), 'the review opens in Learn');
  await p.click(`button[data-rq="${pq.a}"]`);
  await p.click('button[data-act="revnext"]');
  it = await p.evaluate((id) => S.review[id], pq.id);
  check(it && it.n === 1 && it.due === '2026-12-14', 'right once: comes back 3 days later', it);
  check((await events(p)).some((e) => e[0] === 'review_done'), 'review_done is recorded');
  await p.clock.setSystemTime(new Date('2026-12-14T09:00:00'));
  await p.reload();
  await p.click('.tab[data-go="road"]');
  check(await p.evaluate((id) => S.daily.q === id, pq.id), 'due again on day 3, as the daily question');
  await p.click(`button[data-daily="${pq.a}"]`);
  check(await p.evaluate((id) => !S.review[id] && S.revCleared === 1, pq.id), 'right twice on review days: cleared');
  await p.context().close();


  /* ---------- 9. The puppy grows from 8 to 16 weeks, with tricks and accessories ---------- */
  const ALL_DONE = () => { S.match.done = true; S.breed = 'lab'; for (let i = 1; i <= 12; i++) S.learn.done[i] = true; S.ad.done = S.ad.best = true; S.snack.done = true; S.snack.best = 10;
    Object.assign(S.best, { sit: 3, walk: 6, nightOk: 2, nightClean: true, toilets: 9, feeds: 9, acc: 0 }); S.road.place = true; S.trial.status = 'done'; S.road.trialDone = true;
    ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; S.test[k].status = 'done'; }); Object.keys(QSK).forEach((id) => (S.qr[id] = true));
    for (let i = 1; i <= 12; i++) { S.qr['L' + i + '.0'] = true; S.qr['L' + i + '.1'] = true; } ['l1', 'l2', 'l3', 's1', 's2'].forEach((id) => (S.qr[id] = true));
    /* and the simulation (sim2, the default trial) finished with every piece of its skills evidence */
    const E = window.TR.simEngine && TR.simEngine.EVIDENCE; if (E) S.best.simEv = Object.fromEntries(Object.values(E).flat().map((id) => [id, 1]));
    save(); render(); };
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 } });
  await p.goto(URL + '#trial');
  let pup = await p.evaluate(() => ({ age: document.querySelector('#pup-age').textContent, w: document.querySelector('#home-dog').getBoundingClientRect().width, cls: document.querySelector('#home-dog').className, locked: document.querySelectorAll('.tricks button[disabled]').length }));
  check(pup.age === '8 weeks old' && /zoomies/.test(pup.cls) && pup.locked === 5, 'at the start the puppy is 8 weeks old, has zoomies, and all five tricks are locked', pup);
  await p.click('#home-dog');
  check(/wiggle/.test(await p.getAttribute('#home-dog', 'class')), 'with no tricks yet, tapping the puppy just says hello');
  /* Three pieces of Play evidence: bronze both with the simulation's two extra pieces (7 in all) and without them (5) */
  await p.evaluate(() => { S.learn.done[8] = true; S.best.sit = 2; S.best.walk = 5; save(); render(); });
  check(await p.evaluate(() => skillLevel('play')) === 1 && await p.locator('[data-trick="sit"]').isEnabled() && await p.locator('.tricks button[disabled]').count() === 5 - await p.evaluate(() => TRICKS.filter(trickOn).length), 'tricks unlock with skills: sit comes with bronze in Play and training');
  await p.evaluate(ALL_DONE);
  pup = await p.evaluate(() => ({ age: document.querySelector('#pup-age').textContent, w: document.querySelector('#home-dog').getBoundingClientRect().width, cls: document.querySelector('#home-dog').className, label: document.querySelector('#home-dog svg').getAttribute('aria-label'), on: document.querySelectorAll('.tricks button:not([disabled])').length }));
  check(pup.age === '16 weeks old' && pup.w > 110 && !/zoom/.test(pup.cls) && /sitting/.test(pup.label) && pup.on === 5, 'with every stop done the puppy is 16 weeks old, bigger and calmer (sitting, no zoomies), with all five tricks', pup);
  await p.click('#home-dog');
  check(/trick/.test(await p.getAttribute('#home-dog', 'class')) && /Biscuit sits/.test(await p.textContent('#trick-status')), 'tapping the puppy shows off a trick');
  await p.click('[data-trick="paw"]');
  check(/offering a paw/.test(await p.getAttribute('#home-dog svg', 'aria-label')) && /gives a paw/.test(await p.textContent('#trick-status')), 'each trick can be picked and has its own pose');
  await p.waitForTimeout(700);
  await p.screenshot({ path: DIR + 'road-puppy16.png' });
  await p.click('.tab[data-go="road"]');
  check(/16 weeks old/.test(await p.textContent('#road-sum')), 'the puppy’s age shows on the Road too');
  await p.click('.tab[data-go="me"]'); await ME.openMeFor(p, '[data-acc="bandana"]');
  check(await p.locator('[data-acc]:not([disabled])').count() === 5, 'with every stop done, every accessory is unlocked');
  await p.click('[data-acc="bandana"]'); await p.click('[data-acc="blue"]');
  check(await p.evaluate(() => S.pup.bandana && S.pup.collar === 'blue' && pupDog().bandana === '#F2C230'), 'accessories are worn by the puppy drawing');
  check(/never for sale/.test(await p.locator('#view').innerText()), 'accessories are never for sale');
  await p.context().close();
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.goto(URL + '#me');
  check(await p.locator('[data-acc="red"]:not([disabled])').count() === 1 && await p.locator('[data-acc="bandana"][disabled]').count() === 1, 'early on, only the red collar is available; the rest unlock with stops');
  await p.context().close();

  /* ---------- 10. Badges for understanding ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.goto(URL + '#me');
  check(await p.locator('#badges .shelf li').count() >= 10 && await p.locator('#badges .shelf li.on').count() === 0, 'a badge shelf in Me, empty to start');
  await p.evaluate(() => { S.best.nightLive = true; S.test.rd.passed = true; save(); render(); });
  check(await p.evaluate(() => !!S.badges.nightshift && !!S.badges.readsigns) && /New badge: Night shift/.test(await p.textContent('#toast')), 'doing the 2am trip in a live trial earns "Night shift", with a message');
  check(/Night shift/.test(await p.locator('#badges .shelf li.on').allTextContents().then((t) => t.join('|'))) && await p.locator('#badges .shelf li.on').count() === 2, 'earned badges show on the shelf');
  { const rw = await p.textContent('#rewards'); check(/How rewards work/.test(rw) && /nothing to buy/i.test(rw) && /pay to skip/.test(rw) && /loot boxes/.test(rw) && /one free pause a week/.test(rw), 'a "How rewards work" note in Me'); }
  await p.locator('#badges').scrollIntoViewIfNeeded();
  await p.screenshot({ path: DIR + 'road-badges.png' });
  await p.context().close();
  // an old save earns its badges quietly on first load
  p = await mk({}, OLD_SAVE);
  await p.goto(URL);
  check(await p.evaluate(() => !!S.badges.firstwee) && await p.locator('#toast:not([hidden])').count() === 0, 'an old save gets the badges it has already earned, without a burst of messages');
  await p.context().close();

  /* ---------- 11. Share card ---------- */
  p = await mk({ permissions: ['clipboard-read', 'clipboard-write'] }, { v: 1, onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, name: 'Sam Jones' });
  await p.addInitScript(() => { window.__shared = []; navigator.canShare = (d) => !!(d && d.files); navigator.share = async (d) => { window.__shared.push({ files: d.files.map((f) => [f.name, f.type, f.size]), text: d.text, url: d.url }); }; });
  await p.goto(URL + '#me');
  await p.evaluate(() => { S.match.done = true; S.breed = 'lab'; S.learn.done[1] = S.learn.done[2] = true; save(); render(); });
  check(await p.isChecked('#share-only'), '"Use puppy’s name only" is on by default');
  const left = await p.evaluate(() => 10 - stopsDone());
  check(new RegExp(`Biscuit and I are ${left} stops from our P-\u2060?plate`).test(await p.textContent('#share-line')), 'the share line: "Biscuit and I are N stops from our P-plate"');
  await ME.openMeFor(p, 'button[data-act="share"]');
  await p.click('button[data-act="share"]');
  await p.waitForSelector('#share-img');
  const img = await p.evaluate(() => { const i = document.querySelector('#share-img'); return { w: i.naturalWidth, h: i.naturalHeight }; });
  check(img.w === 1080 && img.h === 1350, 'the share card is drawn as a picture', img);
  await p.click('#share-go');
  let sh = await p.evaluate(() => window.__shared);
  check(sh.length === 1 && sh[0].files[0][1] === 'image/png' && sh[0].files[0][2] > 20000 && !/Sam/.test(sh[0].text), 'with file sharing, the picture goes to the share sheet, with only the puppy’s name', sh);
  check((await events(p)).some((e) => e[0] === 'share_card' && e[1].method === 'share'), 'share_card is recorded');
  check(/P-plate/.test(sh[0].text) && !/[\u2060\u00A0]/.test(sh[0].text), 'the share sheet gets "P-plate" without the word joiner the screen uses (core/i18n.js plainText)', sh[0].text);
  { const src = await p.getAttribute('#share-img', 'src'); const data = await p.evaluate(async (u) => { const bl = await (await fetch(u)).blob(); return new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(bl); }); }, src);
    fs.writeFileSync(DIR + 'road-share-card.png', Buffer.from(data.split(',')[1], 'base64')); }
  await p.click('#share-only');
  check(await p.inputValue('#share-me') === 'Sam' && new RegExp(`Sam and Biscuit are ${left} stops from their P-\u2060?plate`).test(await p.textContent('#share-line')), 'turning it off offers a first name only (never the surname)');
  await p.click('button[data-act="share"]'); await p.waitForSelector('#share-go'); await p.click('#share-go');
  sh = await p.evaluate(() => window.__shared);
  check(/Sam and Biscuit/.test(sh[1].text) && !/Jones/.test(JSON.stringify(sh)) && !/Sam|Biscuit/.test(JSON.stringify(await events(p))), 'the first name goes on the card only when chosen, and never into analytics');
  await p.context().close();
  p = await mk({ permissions: ['clipboard-read', 'clipboard-write'] }, { v: 1, onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 } });
  await p.addInitScript(() => { navigator.canShare = undefined; navigator.share = undefined; });
  await p.goto(URL + '#me'); await ME.openMeFor(p, 'button[data-act="share"]');
  await p.click('button[data-act="share"]'); await p.waitForSelector('#share-img');
  check(await p.locator('#share-dl[download]').count() === 1 && await p.locator('#share-copy').count() === 1, 'without file sharing: download the picture, or copy the link');
  await p.click('#share-copy');
  await p.waitForFunction(() => /\S/.test(document.querySelector('#share-st')?.textContent || ''));
  check(/Link copied/.test(await p.textContent('#share-st')) && /github\.io/.test(await p.evaluate(() => navigator.clipboard.readText())), 'copying the link puts the site address on the clipboard');
  await p.context().close();

  /* ---------- 12. Streaks pause instead of breaking ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.clock.install({ time: new Date('2026-12-07T10:00:00') }); // a Monday
  await p.goto(URL);
  const answerDaily = async () => { const a = await p.evaluate(() => qOf(S.daily.q).a); await p.click(`button[data-daily="${a}"]`); };
  await answerDaily();
  await p.clock.setSystemTime(new Date('2026-12-08T10:00:00')); await p.reload(); await answerDaily();
  check(await p.evaluate(() => S.daily.streak) === 2, 'two days in a row: a 2-day streak');
  await p.clock.setSystemTime(new Date('2026-12-10T10:00:00')); await p.reload(); // Wednesday missed
  let txt = await p.locator('#view').innerText();
  check(/Your streak is paused/.test(txt) && /2-day streak, paused/.test(txt), 'a missed day shows "Your streak is paused"');
  await p.screenshot({ path: DIR + 'road-streak-paused.png' });
  await answerDaily();
  check(await p.evaluate(() => S.daily.streak) === 3, 'answering the next day carries the streak on (the week’s free pause is used)');
  await p.clock.setSystemTime(new Date('2026-12-12T10:00:00')); await p.reload(); // Friday missed, same week
  txt = await p.locator('#view').innerText();
  check(/A fresh start today/.test(txt) && !/lost|broke|broken|failed|shame/i.test(txt), 'a second miss in the same week is a fresh start, with no shaming words');
  const xp0 = await p.evaluate(() => S.xp); await answerDaily();
  check(await p.evaluate(() => S.daily.streak) === 1 && await p.evaluate(() => S.xp) - xp0 === 7, 'points for the daily question come from the answer, not the streak length');
  await p.context().close();


  /* ---------- 13. Media: hidden with an empty manifest, shown when it lists files ---------- */
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.goto(URL + '#learn');
  await p.waitForTimeout(500);
  check(await p.locator('#listen').count() === 0 && await p.evaluate(() => MEDIA.episodes.length === 0 && Object.keys(CARD_MEDIA).length === 0), 'with the shipped (empty) manifest there is no Listen section');
  await p.click('button[data-lesson="5"]');
  check(await p.locator('#dcard video').count() === 0, 'and no video on lesson cards');
  await p.context().close();
  stubManifest = { version: 1,
    videos: [{ id: 'v-night', title: 'The first night', duration: 40, skill: 'sleep', lesson: 5, card: 'l5-c1', src: 'media/test-ep.wav', poster: '', captions: 'media/test.vtt', transcript: 'media/test-ep.txt' }],
    episodes: [{ id: 'ep1', title: 'Panel: the first week', duration: 40, skill: 'toilet', lessons: [5], summary: 'A vet nurse and a trainer talk through the first week.', src: 'media/test-ep.wav', transcript: 'media/test-ep.txt' }] };
  p = await mk({}, { v: 1, onboard: { done: true, step: 'done' } });
  await p.goto(URL + '#learn');
  await p.waitForSelector('#listen');
  check(/Panel: the first week/.test(await p.textContent('#listen')), 'with episodes in the manifest, Listen appears in Learn');
  await p.click('button[data-ep="ep1"]');
  await p.waitForFunction(() => { const a = document.querySelector('#ep-audio'); return a && a.readyState >= 1; });
  await p.selectOption('#ep-rate', '1.5');
  check(await p.evaluate(() => document.querySelector('#ep-audio').playbackRate === 1.5 && S.media.rate === 1.5), 'speed can be set from 0.75× to 2×', await p.locator('#ep-rate option').allTextContents());
  check((await p.locator('#ep-rate option').allTextContents()).join() === '0.75×,1×,1.25×,1.5×,1.75×,2×', 'speed choices 0.75× to 2×');
  await p.click('button[data-act="epfwd"]'); await p.click('button[data-act="epfwd"]');
  await p.waitForFunction(() => document.querySelector('#ep-audio').currentTime >= 29);
  await p.click('button[data-act="epback"]');
  await p.waitForFunction(() => Math.abs(document.querySelector('#ep-audio').currentTime - 15) < 1.5);
  check(true, 'skip forward and back 15 seconds');
  await p.evaluate(() => { const a = document.querySelector('#ep-audio'); a.currentTime = 22; });
  await p.waitForFunction(() => S.media.pos.ep1 === 22);
  await p.click('button[data-act="eptx"]');
  await p.waitForFunction(() => /Welcome to the panel/.test(document.querySelector('#ep-tx')?.textContent || ''));
  check(await p.getAttribute('button[data-act="eptx"]', 'aria-expanded') === 'true', 'the transcript can be shown');
  await p.click('button[data-act="eptx"]');
  check(await p.locator('#ep-tx').isHidden(), 'and hidden again');
  await p.reload();
  await p.waitForSelector('#ep-audio');
  await p.waitForFunction(() => { const a = document.querySelector('#ep-audio'); return a.readyState >= 1 && Math.abs(a.currentTime - 22) < 1; });
  check(/Stopped at 0:22/.test(await p.textContent('#listen')), 'the place in an episode is remembered after a reload');
  await p.click('.tab[data-go="learn"]'); await p.click('button[data-lesson="5"]');
  { const v = await p.evaluate(() => { const n = document.querySelector('#dcard video'); return n && { src: n.getAttribute('src'), pre: n.getAttribute('preload'), auto: n.autoplay, cap: n.textTracks.length && n.textTracks[0].mode }; });
    check(v && v.src === 'media/test-ep.wav' && v.pre === 'none' && !v.auto && v.cap === 'showing', 'a video listed for a card appears on that card: lazy, no autoplay, captions showing', v); }
  await p.context().close();
  stubManifest = null;

  /* ---------- 15. Small fixes from docs/ux-review.md, at 320 and 390 px ---------- */
  for (const width of [320, 390]) {
    p = await mk({ viewport: { width, height: 640 } }, { v: 1, onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 1 }, breed: 'lab', match: { step: 0, a: {}, done: true }, nation: 'eng' });
    await p.goto(URL);
    /* 6: "P-plate" is one word: a line never ends in "P-" (a word joiner after the hyphen, in every wording file). */
    const pp = await p.evaluate(() => { const h = document.querySelector('#view h1'), n = [...h.childNodes].find((x) => x.nodeType === 3 && /P-\u2060plate/.test(x.nodeValue)); if (!n) return { found: false, text: h.textContent };
      const r = document.createRange(), i = n.nodeValue.indexOf('P-'); r.setStart(n, i); r.setEnd(n, i + 8); return { found: true, lines: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size }; });
    check(pp.found && pp.lines === 1, width + ' px: "P-plate" in the Road\'s title never breaks at its hyphen', pp);
    /* 13: the end stop's "Your P-plate · Coming up · tap to look" is at most two lines beside the plate. */
    const end = await p.evaluate(() => { const l = document.querySelector('.stop.end .stop-lab'), n = (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)); return { b: n(l.querySelector('b')), sub: n(l.querySelector('span')) }; });
    check(end.b + end.sub <= 2, width + ' px: the end stop\'s label is at most two lines', end);
    /* 2: a toast sits at the foot of the screen above the Next step bar, never over the title. */
    await p.evaluate(() => TR.toast('New badge: Test badge'));
    const tt = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), t = r('#toast'), h = r('#view h1'), n = r('.nextbar'); return { over: t.top < h.bottom && h.top < t.bottom, above: t.bottom <= n.top + 1 }; });
    check(!tt.over && tt.above, width + ' px: a toast is not over the page title, and sits above the Next step bar', tt);
    await p.evaluate(() => TR.toastNext());
    /* 8: a stop later on the road says so in a neutral notice, not an error. */
    await p.evaluate(() => { S.stop = 8; go('stop'); });
    check(await p.locator('#view .alert.info').count() === 1, width + ' px: "This stop comes later" is a neutral notice (not red)');
    /* 5: the Puppy tab's room is only as tall as the puppy needs, and the puppy is wholly inside it. */
    await p.click('.tab[data-go="trial"]'); await p.waitForSelector('#home-scene');
    const room = await p.evaluate(() => { const s = document.getElementById('home-scene').getBoundingClientRect(), d = document.getElementById('home-dog').getBoundingClientRect(); return { h: Math.round(s.height), inside: d.top >= s.top && d.bottom <= s.bottom && d.left >= s.left && d.right <= s.right }; });
    check(room.h <= 150 && room.inside, width + ' px: the Puppy tab\'s room has no tall empty wall, and the puppy is inside it', room);
    /* 11: a badge not earned yet says so with a lock, not by fading alone. */
    await p.click('.tab[data-go="me"]'); await ME.openMeFor(p, '#badges .shelf');
    const bd = await p.evaluate(() => { const li = [...document.querySelectorAll('#badges .shelf li')]; return { off: li.filter((x) => !x.classList.contains('on')).every((x) => { const s = x.querySelector('.b-state'); return s && s.offsetParent && s.querySelector('svg') && /Not earned yet/.test(s.textContent); }), n: li.length }; });
    check(bd.n > 0 && bd.off, width + ' px: every badge not earned yet shows a lock and "Not earned yet"', bd);
    await p.context().close();
  }
  /* 2: typing in a field near the foot of the screen, a toast goes under the top bar instead of over the field. */
  p = await mk({ viewport: { width: 320, height: 480 } }, { v: 1, onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 1 }, breed: 'lab', match: { step: 0, a: {}, done: true }, nation: 'eng' });
  await p.goto(URL);
  await p.evaluate(() => { ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; }); go('pass'); });
  await p.waitForSelector('#owner-name');
  await p.evaluate(() => { const f = document.getElementById('owner-name'); f.focus(); f.scrollIntoView({ block: 'end' }); });
  await p.keyboard.type('Sam');
  await p.evaluate(() => TR.toast('Stop 9 done: The test. Biscuit is now 9 weeks old.'));
  /* The toast moves off the field in the frame after focus moves (features/a11y.js, focusin), as a person sees it. The
     test types faster than that: headless Chrome can run the focus, the typing and this toast before its next frame,
     with the stop's own toast still where it was put before the field had focus (1 run in 3 here). Measure after it. */
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const tf = await p.evaluate(() => { const t = document.getElementById('toast').getBoundingClientRect(), f = document.getElementById('owner-name').getBoundingClientRect(); return { over: t.top < f.bottom && f.top < t.bottom, focus: document.activeElement.id }; });
  check(!tf.over && tf.focus === 'owner-name', 'a toast never covers the field being typed in (and does not take focus)', tf);
  await p.context().close();

  /* ---------- 14. Offline cache stays small: media is not pre-cached, only kept after play, within limits ---------- */
  p = await mk();
  await p.goto(URL);
  await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => null);
  if (!(await p.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller)))) { await p.reload(); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 }); }
  const SHELL_CACHE = /const CACHE = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'))[1];
  let cache = await p.evaluate(async (n) => ({ names: await caches.keys(), shell: (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname) }), SHELL_CACHE);
  check(cache.names.includes(SHELL_CACHE) && cache.shell.includes('/media/manifest.json') && cache.shell.includes('/data/local-links.json') && cache.shell.includes('/data/partners.json') && !cache.shell.some((u) => /\.(wav|mp3|mp4|m4a|webm)$/.test(u)), 'the offline cache (' + SHELL_CACHE + ') holds the manifest and the local lists, but no media', cache);
  await p.evaluate(() => fetch('media/test-ep.wav').then((r) => r.arrayBuffer()));
  cache = await p.evaluate(async (n) => ({ shell: (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname), media: await caches.has('trialrun-media') ? (await (await caches.open('trialrun-media')).keys()).length : 0 }), SHELL_CACHE);
  check(!cache.shell.includes('/media/test-ep.wav') && cache.media === 0, 'loading a media file does not cache it', cache);
  await p.evaluate(() => mediaCache('media/test-ep.wav', ['media/test-ep.txt']));
  await p.waitForFunction(async () => (await caches.has('trialrun-media')) && (await (await caches.open('trialrun-media')).keys()).length === 2, null, { timeout: 10000 });
  check(true, 'after play, the file (and its transcript) is kept in a separate media cache');
  await p.evaluate(() => mediaCache('media/big.wav'));
  await p.waitForTimeout(1500);
  check(await p.evaluate(async () => (await (await caches.open('trialrun-media')).keys()).every((r) => !/big\.wav/.test(r.url))), 'files over the size limit are not kept');
  await p.context().setOffline(true);
  const off = await p.evaluate(async () => { const r = await fetch('media/test-ep.wav', { headers: { Range: 'bytes=0-99' } }); return [r.status, (await r.arrayBuffer()).byteLength]; });
  check(off[0] === 206 && off[1] === 100, 'offline, a kept file still plays (range requests answered from the media cache)', off);
  await p.context().setOffline(false);
  await p.context().close();

  console.log('errors', JSON.stringify(errs));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
