/* Art polish (docs/art2.md, "Polish"): pins the fixes to the shipped art (the art2 flag is on by default).
   1. The kitten room (the Kitten tab): the kitten, and its zoomies run, stay clear of the room's labels (Bed, Bowls,
      Post, Tray) at 320, 390 and 1280 px, in English, German and Welsh, with the new art and the old one; every
      body-language pose at rest too; the kitten stays inside the room; with reduced motion there is no run.
   2. The puppy's turn (circling, and bodyTurn's turn away): the drawing never narrows below 55% of its width (it used
      to pass through a sliver, scale 0), in all three sizes and five coat patterns; with reduced motion it does not
      turn at all (no animation) and stays its full width, facing the other way.
   3. The stand-in puppy drawing (pupanim/art/standin.js) is fetched only when it is needed: never with art2 on (the
      shipped default), also with the animatedPuppy flag on; with art2 off and the animated puppy on it is fetched
      and drawn; and if art2's files cannot be loaded, the animated puppy falls back to it.
   4. The lesson clip posters: 24, each a JPEG of at most 1280 x 720 and under 60 KB, all different.
   5. Other glitches seen at 320 px: a dark coat (the black and the black-and-white puppy, the black, tuxedo and
      tortoiseshell kitten) has outlines a lighter shade of the coat in light rooms, so its legs, ears and tail no longer
      run into the body (and the light outlines in dark rooms as before); the kitten hiding in its box no longer shows
      its paws under the box.
   6. The game room (art2): the puppy is drawn whenever it is in the room you are in, through many room moves at 390
      and 1280 px, light and dark (when it is not drawn it is in another room, which the rooms bar marks), and it is
      drawn above the hazard markers where they overlap.
   Plus axe (light and dark) on the kitten room. Never waits on animations' finished promises (art2's run forever).
   Screenshots go to tests/shots/artpolish/.
   Run with: NODE_PATH=$(npm root -g) node tests/artpolish.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = path.join(__dirname, 'shots', 'artpolish');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const DOG = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const CAT = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 }, house: { people: ['Ada', 'Ben'], duty: 0 } };
const STANDIN = /features\/pupanim\/art\/standin\.js/;

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [];
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = {}, save = DOG, reducedMotion = 'no-preference', colorScheme = 'light', viewport = { width: 390, height: 844 }, route } = {}) => {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: 1, timezoneId: 'Europe/London', locale: 'en-GB', reducedMotion, colorScheme, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});` }));
    if (route) await ctx.route(route[0], route[1]);
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.reqs = [];
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    p.on('request', (r) => p.reqs.push(r.url()));
    await p.goto(URL);
    return { ctx, p };
  };
  const noErrors = (p, where, allow) => { const log = p.log.filter((l) => !(allow && allow.test(l))); check(log.length === 0, 'no console errors or warnings: ' + where, log.slice(0, 5)); };
  const axe = async (p, label, include) => {
    let a = new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true); if (include) a = a.include(include);
    const r = await a.analyze(), bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };

  /* ---------- 1. The kitten room: the kitten and its zoomies run clear of the labels ---------- */
  /* In the page: the drawn kitten (every visible shape, not the button's box) against each label, at n points through
     the zoomies run (the run paused and stepped through), or once when it is not running. */
  const clearOfLabels = (p, n) => p.evaluate((n) => {
    const scene = document.getElementById('home-scene'), dog = document.getElementById('home-dog'), svg = dog.querySelector('svg');
    const sc = scene.getBoundingClientRect();
    const fx = [...scene.querySelectorAll('.fix')].map((f) => { const r = f.getBoundingClientRect(); return { t: f.textContent.trim(), l: r.left, r: r.right, top: r.top, b: r.bottom }; });
    const drawn = () => {
      let l = 1e9, r = -1e9, t = 1e9, bt = -1e9;
      for (const e of svg.querySelectorAll('path,ellipse,circle,rect,line,polygon')) {
        if (getComputedStyle(e).visibility === 'hidden') continue;
        let op = 1; for (let x = e; x && x !== svg.parentNode; x = x.parentNode) op *= +getComputedStyle(x).opacity;
        if (op < 0.3) continue;
        const q = e.getBoundingClientRect(); if (!q.width && !q.height) continue;
        l = Math.min(l, q.left); r = Math.max(r, q.right); t = Math.min(t, q.top); bt = Math.max(bt, q.bottom);
      }
      return { l, r, t, b: bt };
    };
    const run = dog.getAnimations().find((a) => a.animationName === 'zoomies');
    const D = run ? run.effect.getTiming().duration : 0, out = { run: !!run, hits: [], outside: [] };
    if (run) run.pause();
    for (let i = 0; i <= (run ? n : 0); i++) {
      if (run) run.currentTime = (D * i) / n;
      const k = drawn();
      for (const f of fx) if (k.r > f.l && k.l < f.r && k.b > f.top && k.t < f.b) out.hits.push([i, f.t, Math.round(k.l), Math.round(k.r), Math.round(k.b), Math.round(f.top)]);
      if (k.t < sc.top - 0.5 || k.l < sc.left - 0.5 || k.r > sc.right + 0.5) out.outside.push([i, Math.round(k.t - sc.top), Math.round(k.l - sc.left), Math.round(sc.right - k.r)]);
    }
    if (run) run.play();
    return out;
  }, n);
  for (const art2 of [true, false]) for (const width of [320, 390, 1280]) for (const locale of ['en', 'de', 'cy']) {
    const { ctx, p } = await mk({ flags: { cats: true, art2 }, save: Object.assign({}, CAT, { locale, nation: locale === 'cy' ? 'wal' : 'eng' }), viewport: { width, height: 900 } });
    await p.waitForFunction((art2) => window.TR && TR.ready && TR.catMode && (!art2 || TR.art2Kitten), art2, { timeout: 15000 });
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector(art2 ? '#home-dog svg.k2' : '#home-dog svg');
    await p.waitForTimeout(200);
    const tag = `${art2 ? 'new art' : 'old art'}, ${width} px, ${locale}`;
    const r = await clearOfLabels(p, 40);
    check(r.run && !r.hits.length, `kitten room (${tag}): the zoomies run never crosses a label`, r.hits.slice(0, 4));
    check(!r.outside.length, `kitten room (${tag}): the kitten stays inside the room`, r.outside.slice(0, 3));
    if (locale === 'cy' || (locale === 'en' && width === 320)) await p.locator('#home-scene').screenshot({ path: path.join(SHOTS, `kitten-room-${art2 ? 'art2' : 'old'}-${width}-${locale}.png`) });
    if (locale === 'en') {
      /* Every body-language pose at rest (the buttons below the room). */
      const bad = [];
      for (const s of await p.$$eval('button[data-ksig]', (bs) => bs.map((x) => x.dataset.ksig))) {
        await p.click(`button[data-ksig="${s}"]`); await p.waitForTimeout(450);
        const q = await clearOfLabels(p, 1);
        if (q.hits.length || q.outside.length) bad.push([s, q.hits[0], q.outside[0]]);
      }
      check(!bad.length, `kitten room (${tag}): every body-language pose at rest is clear of the labels and inside the room`, bad);
    }
    if (art2 && locale === 'en' && width === 320) {
      await p.reload(); await p.waitForFunction(() => window.TR && TR.art2Kitten); await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#home-dog svg.k2');
      await axe(p, 'the kitten room, 320 px, light', '#home-scene');
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(150);
      await axe(p, 'the kitten room, 320 px, dark', '#home-scene');
      await p.locator('#home-scene').screenshot({ path: path.join(SHOTS, 'kitten-room-art2-320-dark.png') });
      await p.emulateMedia({ colorScheme: 'light' });
    }
    noErrors(p, 'kitten room ' + tag);
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { cats: true }, save: CAT, reducedMotion: 'reduce', viewport: { width: 320, height: 800 } });
    await p.waitForFunction(() => window.TR && TR.ready && TR.catMode && TR.art2Kitten, null, { timeout: 15000 });
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#home-dog svg.k2');
    const r = await p.evaluate(() => document.getElementById('home-dog').getAnimations().filter((a) => a.playState === 'running').length);
    const q = await clearOfLabels(p, 1);
    check(r === 0 && !q.hits.length, 'kitten room, reduced motion: no zoomies run, and the kitten is clear of the labels', { r, q });
    noErrors(p, 'kitten room, reduced motion');
    await ctx.close();
  }

  /* ---------- 2. The puppy's turn never collapses into a sliver ---------- */
  const SIZES = ['S', 'M', 'L'], COATS = ['solid', 'twoTone', 'merle', 'brindle', 'spots'];
  const turns = (p, reduced) => p.evaluate(async ({ SIZES, COATS, reduced }) => {
    const rig = await import('/js/app/features/pupanim/rig.js');
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:0;top:0;width:240px;background:#fff;z-index:99'; host.id = 'ap-turn'; document.body.appendChild(host);
    const out = [];
    for (const size of SIZES) for (const pattern of COATS) {
      host.innerHTML = rig.puppySvg({ size, coat: '#8A4B2A', ear: 'drop' }, 'test', { pattern, pose: 'stand', reduced });
      const s = host.querySelector('svg'), turn = s.querySelector('.pr-turn');
      const full = turn.getBoundingClientRect().width;
      const row = { size, pattern, art2: s.classList.contains('pr-art2'), full: Math.round(full) };
      for (const sig of ['circling', 'bodyTurn']) {
        s.setAttribute('data-sig', sig);
        const anims = turn.getAnimations({ subtree: true }).filter((a) => /pr-circle|pr-turnaway/.test(a.animationName || ''));
        let min = 1e9, flipped = false;
        if (anims.length) {
          const a = anims[0], D = a.effect.getTiming().duration; a.pause();
          for (let i = 0; i <= 200; i++) { a.currentTime = (D * i) / 200; min = Math.min(min, turn.getBoundingClientRect().width); }
        } else min = turn.getBoundingClientRect().width;
        const m = new DOMMatrix(getComputedStyle(sig === 'circling' ? s.querySelector('.pr-turn-c') : turn).transform);
        flipped = m.a < 0;
        row[sig] = { anims: anims.length, min: Math.round(min), ratio: Math.round((min / full) * 100) / 100, flipped, transition: getComputedStyle(turn).transitionDuration };
        s.setAttribute('data-sig', '');
      }
      out.push(row);
    }
    host.remove();
    return out;
  }, { SIZES, COATS, reduced });
  {
    const { ctx, p } = await mk();
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    const r = await turns(p, false);
    check(r.length === 15 && r.every((x) => x.art2), 'the turn: all 3 sizes x 5 coat patterns drawn with the new art');
    check(r.every((x) => x.circling.anims === 1 && x.circling.ratio >= 0.55), 'circling: the puppy never narrows below 55% of its width through the whole turn (no sliver), every size and coat', r.filter((x) => !(x.circling.ratio >= 0.55)).map((x) => [x.size, x.pattern, x.circling]).slice(0, 4));
    check(r.every((x) => x.bodyTurn.ratio >= 0.55 && /^0s/.test(x.bodyTurn.transition)), "bodyTurn: the flip is instant (no transition through a sliver) and its turn-away never narrows below 55%", r.filter((x) => !(x.bodyTurn.ratio >= 0.55)).map((x) => [x.size, x.pattern, x.bodyTurn]).slice(0, 4));
    /* A picture of the turn at its narrowest, for the eye: in the game room. */
    await p.evaluate(() => TR.go('trial'));
    noErrors(p, 'the turn');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ reducedMotion: 'reduce' });
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    const r = await turns(p, true);
    check(r.every((x) => x.circling.anims === 0 && x.circling.ratio >= 0.99 && x.circling.flipped), 'reduced motion: circling does not turn (no animation); the puppy stays full width, facing the other way', r.filter((x) => !(x.circling.anims === 0 && x.circling.ratio >= 0.99)).slice(0, 3));
    check(r.every((x) => x.bodyTurn.anims === 0 && x.bodyTurn.ratio >= 0.99 && x.bodyTurn.flipped), 'reduced motion: bodyTurn is a still pose, full width, turned away', r.filter((x) => !(x.bodyTurn.anims === 0)).slice(0, 3));
    noErrors(p, 'the turn, reduced motion');
    await ctx.close();
  }

  /* ---------- 3. The stand-in drawing is fetched only when it is needed ---------- */
  const startDay = async (p) => {
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-pup svg', { state: 'attached' });
    await p.waitForTimeout(300);
  };
  {
    const { ctx, p } = await mk({ flags: {} });
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    await startDay(p);
    check(await p.locator('#sim-pup svg.pr-art2').count() === 1 && !p.reqs.some((u) => STANDIN.test(u)), 'art2 on (as shipped): the game room draws the new puppy and the stand-in drawing is never fetched', p.reqs.filter((u) => STANDIN.test(u)));
    check(await p.evaluate(async () => (await import('/js/app/features/pupanim/art.js')).ART.id === 'art2'), 'art2 on: the rig draws the art2 art');
    await p.evaluate(() => TR.go('me')); await p.waitForTimeout(300);
    check(await p.locator('#pr-coats svg.pr-art2').count() >= 1 && !p.reqs.some((u) => STANDIN.test(u)), 'art2 on: Me\'s coat choice draws the new puppy, still no stand-in');
    noErrors(p, 'art2 on');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { animatedPuppy: true } });
    await p.waitForFunction(() => window.TR && TR.art2 && TR.pupanim, null, { timeout: 15000 });
    await startDay(p);
    check(await p.locator('#sim-pup svg.pr-art2').count() === 1 && !p.reqs.some((u) => STANDIN.test(u)), 'art2 and animatedPuppy both on: the new puppy, and the stand-in is never fetched', p.reqs.filter((u) => STANDIN.test(u)));
    noErrors(p, 'art2 and animatedPuppy on');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { art2: false, animatedPuppy: true } });
    await p.waitForFunction(() => window.TR && TR.pupanim && TR.pupanim.ART, null, { timeout: 15000 });
    await startDay(p);
    const a = await p.getAttribute('#sim-pup svg', 'class');
    check(p.reqs.some((u) => STANDIN.test(u)) && /\bpr\b/.test(a) && !/pr-art2/.test(a) && await p.evaluate(() => TR.pupanim.ART.id === 'standin'), 'art2 off, animatedPuppy on: the stand-in is fetched and the rig draws it', a);
    noErrors(p, 'art2 off, animatedPuppy on');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { art2: false } });
    await p.waitForTimeout(1500);
    check(!p.reqs.some((u) => /features\/pupanim\//.test(u)), 'art2 and animatedPuppy off: nothing of the rig, the stand-in included, is fetched');
    noErrors(p, 'both off');
    await ctx.close();
  }
  {
    /* art2's files cannot be loaded: with the animated puppy on, the rig falls back to the stand-in. */
    const { ctx, p } = await mk({ flags: { animatedPuppy: true }, route: ['**/features/art2/puppy.js', (r) => r.fulfill({ status: 404, body: '' })] });
    await p.waitForFunction(() => window.TR && TR.pupanim && TR.pupanim.ART, null, { timeout: 15000 });
    await p.evaluate(() => TR.go('trial')); await p.waitForTimeout(500);
    check(p.reqs.some((u) => STANDIN.test(u)) && await p.evaluate(() => TR.pupanim.ART.id === 'standin' && !TR.art2), 'art2 could not be loaded: the animated puppy falls back to the stand-in drawing');
    noErrors(p, 'art2 failed', /art2Puppy could not be loaded|Failed to load resource|Failed to fetch dynamically imported module|error loading dynamically imported module/);
    await ctx.close();
  }

  /* ---------- 5. Dark coats keep their outlines; the hiding kitten's paws stay in the box ---------- */
  {
    const { ctx, p } = await mk({ viewport: { width: 320, height: 700 } });
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    const r = await p.evaluate(async () => {
      const rig = await import('/js/app/features/pupanim/rig.js');
      const host = document.createElement('div'); host.className = 'sim-scene'; host.style.cssText = 'position:fixed;left:0;top:0;width:200px;z-index:99'; document.body.appendChild(host);
      const line = (coat, pattern) => { host.innerHTML = rig.puppySvg({ size: 'M', coat, ear: 'drop' }, 't', { pattern, pose: 'stand', still: true }); const s = host.querySelector('svg'); return { cls: s.classList.contains('pr-coat-dark'), stroke: getComputedStyle(s.querySelector('.pr-ol')).stroke }; };
      const out = { bw: line('#3A3A3A', 'solid'), bw2: line('#3A3A3A', 'twoTone'), choc: line('#8A4B2A', 'solid') };
      host.remove(); return out;
    });
    const grey = (c) => { const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(c) || []; return +m[1] > 80 && +m[1] < 140; };
    check(r.bw.cls && r.bw2.cls && grey(r.bw.stroke) && grey(r.bw2.stroke), 'a black puppy: outlines a lighter shade of its coat in the light game room', r);
    check(!r.choc.cls && r.choc.stroke === 'rgb(23, 32, 27)', 'a brown puppy: ink outlines as before', r.choc);
    noErrors(p, 'dark puppy coat');
    await ctx.close();
  }
  for (const scheme of ['light', 'dark']) {
    const { ctx, p } = await mk({ flags: { cats: true }, save: CAT, colorScheme: scheme, viewport: { width: 320, height: 800 } });
    await p.waitForFunction(() => window.TR && TR.ready && TR.catMode && TR.art2Kitten, null, { timeout: 15000 });
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#home-dog svg.k2');
    const r = await p.evaluate(() => {
      const d = document.getElementById('home-dog'), out = {};
      for (const [id, coat, pattern] of [['black', '#2E2B2B', 'solid'], ['tux', '#2E2B2B', 'tux'], ['tortie', '#3B2E28', 'tortie'], ['ginger', '#D9873A', 'tabby']]) {
        d.innerHTML = TR.art2Kitten.body({ coat, pattern, name: 'Mog' }, 'sit');
        const s = d.querySelector('svg'); out[id] = { cls: s.classList.contains('k2-dark'), stroke: getComputedStyle(s.querySelector('.k2-coat')).stroke };
      }
      d.innerHTML = TR.art2Kitten.body({ coat: '#D9873A', pattern: 'tabby', name: 'Mog' }, 'hide');
      out.hideLegs = [...d.querySelectorAll('.k2-j:is(.k2-legFrontNear,.k2-legFrontFar,.k2-legBackNear,.k2-legBackFar)')].map((e) => +getComputedStyle(e).opacity);
      return out;
    });
    if (scheme === 'light') {
      const grey = (c) => { const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(c) || []; return +m[1] > 80 && +m[1] < 140; };
      check(['black', 'tux', 'tortie'].every((k) => r[k].cls && grey(r[k].stroke)), 'a black, tuxedo or tortoiseshell kitten: outlines a lighter shade of its coat in the light room', r);
      check(!r.ginger.cls && r.ginger.stroke === 'rgb(23, 32, 27)', 'a ginger kitten: ink outlines as before', r.ginger);
    } else check(['black', 'tux', 'tortie', 'ginger'].every((k) => r[k].stroke === 'rgb(241, 232, 218)'), 'dark mode: every kitten keeps its light outlines in the room', r);
    await p.waitForTimeout(450);
    const legs = await p.evaluate(() => [...document.querySelectorAll('#home-dog .k2-j:is(.k2-legFrontNear,.k2-legFrontFar,.k2-legBackNear,.k2-legBackFar)')].map((e) => +getComputedStyle(e).opacity));
    check(legs.length === 4 && legs.every((o) => o === 0), `hiding in the box (${scheme}): no paws show under the box`, legs);
    noErrors(p, 'dark kitten coats ' + scheme);
    await ctx.close();
  }

  /* ---------- 6. The game room: the puppy is drawn whenever it shares your room, above the hazard markers ---------- */
  for (const [w, h] of [[390, 844], [1280, 800]]) for (const scheme of ['light', 'dark']) {
    const { ctx, p } = await mk({ colorScheme: scheme, viewport: { width: w, height: h } });
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-pup svg', { state: 'attached' });
    const seen = [], bad = [];
    for (const r of ['living', 'kitchen', 'living', 'hall', 'living', 'garden', 'living', 'kitchen', 'living', 'living']) {
      for (let i = 0; i < 3 && await p.locator('#sim-card').count(); i++) { if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]'); await p.waitForTimeout(150); }
      const btn = p.locator(`[data-sim-room="${r}"]`); if (!(await btn.count())) continue;
      await btn.click(); await p.waitForTimeout(450);
      const s = await p.evaluate(() => {
        const m = TR.sim(), sc = document.getElementById('sim-scene'), pup = document.getElementById('sim-pup'), svg = pup.querySelector('svg');
        const sr = sc.getBoundingClientRect(), pr = pup.getBoundingClientRect();
        let l = 1e9, rt = -1e9; for (const e of svg.querySelectorAll('.pr-turn path,.pr-turn ellipse')) { const q = e.getBoundingClientRect(); if (q.width) { l = Math.min(l, q.left); rt = Math.max(rt, q.right); } }
        const paw = document.querySelector('.sim-room .paw'), pawRoom = paw && paw.closest('[data-sim-room]').dataset.simRoom;
        return { here: sc.dataset.room, pupRoom: m.s.room, hidden: pup.hidden, inScene: pr.left >= sr.left - 2 && pr.right <= sr.right + 2 && pr.bottom <= sr.bottom + 1, drawnW: Math.round(rt - l), opacity: +getComputedStyle(svg).opacity, pawRoom };
      });
      seen.push(s.here + (s.pupRoom === s.here ? '+pup' : ''));
      if (s.pupRoom === s.here ? s.hidden || !s.inScene || s.drawnW < 40 || s.opacity < 0.5 : !s.hidden || s.pawRoom !== s.pupRoom) bad.push(s);
    }
    check(!bad.length && seen.some((x) => x.endsWith('+pup')), `game room ${w} px ${scheme}: through ${seen.length} room moves the puppy is drawn whenever it is in your room, and marked on the rooms bar when it is not (${seen.join(' ')})`, bad);
    /* Then in its room, paused, with a hazard marker over it: the puppy is on top */
    if (!(await p.evaluate(() => TR.simS().paused))) await p.click('[data-sim="pause"]');
    await p.evaluate(() => { const m = TR.sim(); m.s.player.room = m.s.room; TR.refresh(true); });
    await p.waitForTimeout(500);
    const top = await p.evaluate(() => {
      const sc = document.getElementById('sim-scene'), pup = document.getElementById('sim-pup');
      sc.scrollIntoView({ block: 'center' });
      let hz = sc.querySelector('.sim-obj.hazard');
      if (!hz) { hz = document.createElement('button'); hz.className = 'sim-obj hazard'; hz.style.bottom = '40px'; hz.setAttribute('aria-label', 'x'); sc.querySelector('.sim-objs').appendChild(hz); }
      const sr = sc.getBoundingClientRect(), pr = pup.getBoundingClientRect();
      hz.style.left = Math.round(pr.left - sr.left + pr.width / 2) + 'px';
      const hr = hz.getBoundingClientRect();
      const y = Math.max(hr.top, pr.top) + 4, x = hr.left + hr.width / 2;
      const e = document.elementFromPoint(x, y);
      return { overlap: hr.bottom > pr.top && hr.top < pr.bottom, onTop: !!(e && e.closest('#sim-pup')) };
    });
    check(top.overlap && top.onTop, `game room ${w} px ${scheme}: where a hazard marker overlaps the puppy, the puppy is drawn above it`, top);
    if (w === 390) await p.locator('#sim-scene').screenshot({ path: path.join(SHOTS, `game-room-${w}-${scheme}.png`) });
    noErrors(p, `game room ${w} ${scheme}`);
    await ctx.close();
  }

  /* ---------- 4. The lesson clip posters ---------- */
  {
    const LESSONS = path.join(ROOT, 'video', 'lessons');
    const m = JSON.parse(fs.readFileSync(path.join(LESSONS, 'manifest.json'), 'utf8'));
    const list = m.clips.filter((c) => (c.lang || 'en') === 'en').map((c) => path.join(LESSONS, c.course, c.lesson, 'poster.jpg'));
    /* JPEG size from its SOF marker. */
    const dims = (buf) => { for (let i = 2; i + 9 < buf.length;) { if (buf[i] !== 0xff) return null; const mk = buf[i + 1], len = buf.readUInt16BE(i + 2); if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; i += 2 + len; } return null; };
    const info = list.map((f) => { const buf = fs.readFileSync(f), d = dims(buf) || {}; return { f: path.relative(ROOT, f), bytes: buf.length, w: d.w, h: d.h, hash: crypto.createHash('sha1').update(buf).digest('hex') }; });
    check(info.length === 24, 'posters: one for each of the 24 English clips', info.length);
    check(info.every((x) => x.bytes < 61440 && x.w <= 1280 && x.h <= 720 && x.w > 0 && Math.abs(x.w / x.h - 16 / 9) < 0.01), 'posters: each a 16:9 JPEG of at most 1280 x 720, under 60 KB', info.filter((x) => !(x.bytes < 61440 && x.w <= 1280)).slice(0, 3));
    check(new Set(info.map((x) => x.hash)).size === info.length, 'posters: no two are the same file');
  }

  await b.close(); server.close();
  if (errs.length) { console.error('errors', errs); process.exit(1); }
  console.log('all art polish checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
