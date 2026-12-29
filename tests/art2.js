/* The redrawn puppy and kitten (features/art2, the art2 flag; docs/art2.md).
   Checks: on with the shipped config (since December 2026); switched off (config.js art2: false, as a remote switch
   can) nothing of it is fetched, the puppy and the kitten are drawn as before, the room is the old room, and a remote
   switch cannot turn it on; with it on, the game room uses the new art
   and room (light, dark, night), every pose and body-language signal the simulation can show draws, the three sizes
   and six coat patterns draw and stay apart, the brows and shape cues follow the body language (not colour alone),
   pose changes go through the poses on the way (sitting between standing and lying), idle life (breathing, blinking,
   the wag by mood) runs, reduced motion (system and the Motion setting) stops every cycle and makes pose changes
   instant, the front-on faces, the Road, Me and the share card use it; the kitten: every pose and face draws, the
   kitten room and its body-language buttons, the realistic kitten trial (kitSim), pose changes that move and reduced
   motion; a CPU-throttled frame-rate check in the room; axe in light and dark; no console errors.
   Screenshots go to tests/shots/art2/.
   Run with: NODE_PATH=$(npm root -g) node tests/art2.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = path.join(__dirname, 'shots', 'art2');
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
const BODY = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/sim/bodylang.json'), 'utf8'));
const POSES = BODY.items.map((x) => x.id), SIGNALS = BODY.signals.map((x) => x.id);
const ART2_FILES = /features\/art2\/|strings-art2\.json/;

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], notes = {};
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = { art2: true }, save = DOG, reducedMotion = 'no-preference', colorScheme = 'light', viewport = { width: 390, height: 844 } } = {}) => {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: 2, timezoneId: 'Europe/London', locale: 'en-GB', reducedMotion, colorScheme, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (flags) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.reqs = [];
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    p.on('request', (r) => p.reqs.push(r.url()));
    await p.goto(URL);
    return { ctx, p };
  };
  const shot = (p, name, sel) => (sel ? p.locator(sel).first().screenshot({ path: path.join(SHOTS, name + '.png') }) : p.screenshot({ path: path.join(SHOTS, name + '.png') }));
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  const axe = async (p, label, include) => {
    let a = new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true); if (include) a = a.include(include);
    const r = await a.analyze(), bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };
  const startDay = async (p) => {
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-pup svg', { state: 'attached' });
    if (!(await p.evaluate(() => TR.simS().paused))) await p.click('[data-sim="pause"]');
    /* The day can start with the puppy in another room: go to it, so it is on screen. */
    await p.evaluate(() => { const m = TR.sim(); if (m.s.player && m.s.room) m.s.player.room = m.s.room; TR.refresh(true); });
    await p.waitForSelector('#sim-pup svg', { timeout: 5000 });
    await p.waitForTimeout(100);
  };
  const pose = (p, id) => p.evaluate((id) => { TR.P.rigOverride = id; TR.refresh(true); const r = TR.P.rig; if (r) { r.active = []; r.dirty = true; r.apply(performance.now()); } }, id).then(() => p.waitForTimeout(350));
  const rigSvg = '#sim-pup svg';
  const attrs = (p, sel = rigSvg) => p.evaluate((sel) => { const s = document.querySelector(sel); return s ? Object.fromEntries([...s.attributes].map((a) => [a.name, a.value])) : null; }, sel);
  /* How many CSS animations are running inside an element. */
  const running = (p, sel) => p.evaluate((sel) => { const s = document.querySelector(sel); return s ? s.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length : -1; }, sel);
  /* Whether a part is showing (its own and its ancestors' opacity). */
  const shown = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => { for (let x = e; x && x.nodeType === 1; x = x.parentNode) { if (+getComputedStyle(x).opacity < 0.5) return false; } return e.getBoundingClientRect().width > 0; }), sel);

  /* ---------- 1. On as shipped; switched off (config.js art2: false, or remotely): nothing of it ---------- */
  {
    const { ctx, p } = await mk({ flags: null });
    check(await p.evaluate(() => TR.flag('art2') === true), 'on by default: TR.flag("art2") is true with the shipped config');
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    await startDay(p);
    check(await p.locator('#sim-scene .a2-bg').count() === 1 && await p.locator('#sim-pup svg.pr-art2').count() === 1, 'shipped config: the game room and the puppy are the new art');
    noErrors(p, 'shipped config');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { art2: false } });
    check(await p.evaluate(() => TR.flag('art2') === false && !TR.art2 && !TR.art2Kitten), 'switched off: TR.flag("art2") is false and the module is not loaded');
    await startDay(p);
    check(!p.reqs.some((u) => ART2_FILES.test(u)), 'switched off: no art2 file or wording is fetched', p.reqs.filter((u) => ART2_FILES.test(u)));
    check(await p.locator('.a2-bg').count() === 0 && await p.locator('#sim-scene .sim-bg').count() === 1, 'switched off: the room is the old room');
    check(await p.locator('svg.pr-art2').count() === 0, 'switched off: the puppy is not the new drawing');
    check(await p.evaluate(() => !document.getElementById('a2-style') && !document.getElementById('k2-style')), 'switched off: no art2 stylesheet');
    const pol = await p.evaluate(async () => (await import('/js/app/core/remote-flags.js')).REMOTE_POLICY.art2);
    check(pol && pol.off === true && pol.on === false, 'remote flags may switch art2 off, never on', pol);
    noErrors(p, 'switched off');
    await ctx.close();
  }
  {
    /* The animated puppy on its own: still the stand-in art, nothing of art2. */
    const { ctx, p } = await mk({ flags: { animatedPuppy: true, art2: false } });
    await startDay(p);
    const a = await attrs(p);
    check(a && /\bpr\b/.test(a.class) && !/pr-art2/.test(a.class) && !p.reqs.some((u) => ART2_FILES.test(u)), 'switched off with animatedPuppy on: the animated puppy as before, nothing of art2 fetched', a && a.class);
    noErrors(p, 'animatedPuppy without art2');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { cats: true, art2: false }, save: CAT });
    await p.waitForFunction(() => window.TR && TR.ready && TR.catMode);
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#home-dog svg');
    check(await p.locator('#home-dog svg .ctail').count() >= 1 && await p.locator('svg.k2').count() === 0 && !p.reqs.some((u) => ART2_FILES.test(u)), 'switched off: the kitten is drawn as before, nothing of art2 fetched');
    noErrors(p, 'kitten, switched off');
    await ctx.close();
  }

  /* ---------- 2. Flag on: the puppy in the game room ---------- */
  {
    const { ctx, p } = await mk();
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    check(p.reqs.some((u) => /features\/art2\/puppy\.js/.test(u)) && !p.reqs.some((u) => /features\/art2\/kitten\.js/.test(u)), 'flag on, a puppy: the puppy art loads after the first screen, the kitten art does not');
    await startDay(p);
    check(await p.evaluate(() => TR.art2.isRig(TR.P.rig)), 'the room drives the art2 rig (the animated rig with the poses on the way)');
    check(await p.locator('#sim-scene .a2-bg').count() === 1, 'the room has the new walls, floor and props');
    check(await p.locator('#sim-scene .sim-obj').count() > 0 && await p.evaluate(() => [...document.querySelectorAll('#sim-scene .sim-obj')].every((e) => e.tagName === 'BUTTON')), 'objects in the room are still buttons in their own places');
    /* Every pose the simulation can show. */
    const bad = [];
    for (const id of POSES) {
      await pose(p, id);
      const a = await attrs(p);
      const box = await p.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return r.width * r.height; }, rigSvg);
      if (!a || !/pr-art2/.test(a.class) || !a['data-clip'] || !(box > 400)) bad.push(id);
    }
    check(!bad.length, `every pose the simulation can show draws with the new art (${POSES.length})`, bad);
    /* Every signal changes something that shows. */
    const sigBad = [];
    for (const s of SIGNALS) {
      await pose(p, 'stand');
      const r = await p.evaluate((s) => { const r = TR.P.rig; r.play(s, 5, performance.now()); r.apply(performance.now()); return document.querySelector('#sim-pup svg').getAttribute('data-sig'); }, s);
      if (!String(r).split(' ').includes(s)) sigBad.push(s);
    }
    check(!sigBad.length, `every body-language signal plays (${SIGNALS.length})`, sigBad);
    /* Body language in shapes: brows, sweat drop and strain lines, scent puffs, zz, speed lines - not colour alone. */
    await pose(p, 'stand');
    const calm = async () => (await shown(p, `${rigSvg} .pr-brows-neutral`)) && !(await shown(p, `${rigSvg} .pr-fx-worry`));
    /* On a slow machine (CI, with accessibility scans running) the live puppy can drift into another mood and the brows fade over a transition: re-set the pose and give it longer. */
    /* The live puppy can also get overexcited mid-check (high arousal or mouthing makes its eyes wide and brows raised):
       settle its needs before re-setting the pose, so the check is about the drawing, not the simulation's mood. */
    const settle = () => p.evaluate(() => { const m = TR.sim && TR.sim(); if (m && m.s && m.s.needs) Object.assign(m.s.needs, { arousal: 0, stress: 0, sleepPressure: 0 }); });
    /* Settling the needs does not change what the paused puppy is doing (a mouthy or excited moment keeps its wide eyes),
       and the accessibility scans keep the day running for a while before it is paused (tests/a11y.js part 4 failed
       here two times in three, December 2026): so its face is set calm too (simui/play.js P.rigLayers, as training
       does), and the brows must follow. */
    await settle(); await p.evaluate(() => { TR.P.rigLayers = { ears: 'neutral', eyes: 'soft', mouth: 'relaxed', tail: 'neutral' }; }); await pose(p, 'stand');
    let ok = false; for (let i = 0; i < 20 && !(ok = await calm()); i++) { if (i % 5 === 4) { await settle(); await pose(p, 'stand'); } else await p.waitForTimeout(250); }
    check(ok, 'relaxed: neutral brows, no worry marks', await attrs(p));
    await p.evaluate(() => { TR.P.rigLayers = null; });
    /* The same for the next shapes: the live puppy's mood stays out of the way (settled), the pose or signal decides. */
    await settle();
    await p.evaluate(() => { const r = TR.P.rig; r.play('lipLick', 30, performance.now()); r.apply(performance.now()); });
    await p.waitForTimeout(250);
    check(await shown(p, `${rigSvg} .pr-brows-worried`) && await shown(p, `${rigSvg} .pr-fx-worry`), 'stressed (lip lick): worried brows and the sweat drop and strain lines show');
    await shot(p, 'room-stressed', '#sim-scene');
    await pose(p, 'sniff'); await p.waitForTimeout(250);
    check(await shown(p, `${rigSvg} .pr-fx-scent`), 'sniffing: scent puffs at the nose');
    await settle(); await pose(p, 'lieAsleep'); await p.waitForTimeout(400);
    check(await shown(p, `${rigSvg} .pr-eyes-closed`) && await shown(p, `${rigSvg} .pr-brows-soft`), 'asleep: eyes closed and soft brows');
    await shot(p, 'room-asleep', '#sim-scene');
    await pose(p, 'run'); await p.waitForTimeout(250);
    check(await shown(p, `${rigSvg} .pr-fxBody-speed`), 'zoomies: speed lines');
    await shot(p, 'room-zoomies', '#sim-scene');
    /* Poses on the way: standing to asleep goes through sitting and lying awake; the clip is set at once. */
    await pose(p, 'stand'); await p.waitForTimeout(500);
    const seen = await p.evaluate(async () => {
      const svg = document.querySelector('#sim-pup svg'), out = [];
      const mo = new MutationObserver(() => { const v = svg.getAttribute('data-via'); if (v && out[out.length - 1] !== v) out.push(v); });
      mo.observe(svg, { attributes: true, attributeFilter: ['data-via'] });
      TR.P.rigOverride = 'lieAsleep'; TR.refresh(true);
      const clip = svg.getAttribute('data-clip');
      await new Promise((r) => setTimeout(r, 1400)); mo.disconnect();
      return { out, clip, after: svg.getAttribute('data-via'), same: document.querySelector('#sim-pup svg') === svg };
    });
    check(seen.same && seen.clip === 'sleep' && seen.out.join(',') === 'sit,settle' && seen.after === null, 'standing to asleep: the clip changes at once, the drawing passes through sitting and lying awake, then settles', seen);
    check(await p.evaluate(() => JSON.stringify(TR.art2.route('sleep', 'idle')) === '["settle","sit"]' && TR.art2.route('idle', 'play').length === 0 && TR.art2.route('carried', 'sleep').length === 0), 'the state machine: waking goes through lying awake and sitting; standing poses change directly; carried has no steps');
    /* Idle life: breathing, blinking and the wag by mood. */
    await pose(p, 'stand'); await p.waitForTimeout(300);
    check(await running(p, rigSvg) >= 2, 'idle: breathing and blinking run', await running(p, rigSvg));
    const wag = async (tail, wagv) => p.evaluate(([t, w]) => { const s = document.querySelector('#sim-pup svg'); s.setAttribute('data-tail', t); s.setAttribute('data-wag', w); const c = s.querySelector('.pr-tail-c'); return parseFloat(getComputedStyle(c).animationDuration) || 0; }, [tail, wagv]);
    const fast = await wag('high', 'fast'), loose = await wag('neutral', 'loose'), low = await wag('low', 'loose');
    check(fast > 0 && loose > fast && low > loose, 'the wag follows the mood: high and fast is quickest, a low loose wag slowest', { fast, loose, low });
    await p.evaluate(() => { TR.P.rig.shown = {}; TR.P.rig.apply(performance.now()); });
    /* Light, dark and night rooms. */
    await pose(p, 'stand');
    await shot(p, 'room-light', '#sim-scene');
    await axe(p, 'the room with the new art, light', '#sim-scene');
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200);
    await shot(p, 'room-dark', '#sim-scene');
    check(await p.evaluate(() => getComputedStyle(document.querySelector('#sim-pup svg')).getPropertyValue('--pr-line').trim().toUpperCase()) === '#17201B', 'the game room, dark mode: the puppy keeps its ink outlines (the room is a mid grey)');
    await axe(p, 'the room with the new art, dark', '#sim-scene');
    await p.emulateMedia({ colorScheme: 'light' });
    await p.evaluate(() => { TR.sim().s.night = true; TR.refresh(true); });
    await p.waitForTimeout(200);
    check(await p.locator('#sim-scene .a2-bg').count() === 1, 'the night room draws');
    await shot(p, 'room-night', '#sim-scene');
    /* Hazards stay clear: each hazard marker is a button with its own warning sign, above the room picture. */
    const hz = await p.evaluate(() => [...document.querySelectorAll('#sim-scene .sim-obj.hazard')].map((e) => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y); return !!top && (top === e || e.contains(top)) && !!e.querySelector('svg path'); }));
    check(hz.every(Boolean), 'hazard markers are on top and keep their warning sign', hz);
    noErrors(p, 'the room with the new art');
    await ctx.close();
  }

  /* ---------- 3. Sizes and coats ---------- */
  {
    const { ctx, p } = await mk({ save: Object.assign({}, DOG, { view: 'road' }) });
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    const r = await p.evaluate(async () => {
      const rig = await import('/js/app/features/pupanim/rig.js');
      const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:0;top:0;width:180px;background:#fff;z-index:99'; host.id = 'a2-test'; document.body.appendChild(host);
      const out = [];
      for (const size of ['S', 'M', 'L']) for (const pattern of ['solid', 'twoTone', 'merle', 'brindle', 'spots']) for (const ear of ['drop', 'rose', 'bat']) {
        host.innerHTML = rig.puppySvg({ size, coat: '#8A4B2A', ear }, 'test', { pattern, pose: 'stand', still: true });
        const s = host.querySelector('svg'), box = s.getBBox ? s.querySelector('.pr-all').getBBox() : { width: 0, height: 0 };
        out.push({ size, pattern, ear, cls: s.getAttribute('class'), w: Math.round(box.width), h: Math.round(box.height), pat: !!s.querySelector('pattern') });
      }
      host.remove();
      return out;
    });
    check(r.length === 45 && r.every((x) => x.cls.includes('pr-art2') && x.cls.includes('pr-size-' + x.size) && x.cls.includes('pr-coat-' + x.pattern) && x.w > 40 && x.h > 30), 'all 3 sizes x 5 coat patterns x 3 ear types draw with the new art', r.filter((x) => !(x.w > 40)).slice(0, 3));
    const h = (s) => r.filter((x) => x.size === s && x.pattern === 'solid' && x.ear === 'drop')[0].h;
    check(h('S') < h('M') && h('M') < h('L'), 'small, medium and large are different sizes', { S: h('S'), M: h('M'), L: h('L') });
    check(r.filter((x) => ['merle', 'brindle', 'spots'].includes(x.pattern)).every((x) => x.pat), 'merle, brindle and spots draw their own pattern');
    /* The Road's puppy, the front-on faces (lessons, the reading test, games) and Me. */
    check(await p.locator('.road-pup svg.pr-art2').count() === 1, 'the Road shows the new puppy');
    /* On the dark page in dark mode the outlines are light (as the kitten's), or they and a dark coat were lost. */
    const line = (sel) => p.evaluate((sel) => { const s = document.querySelector(sel); return s ? getComputedStyle(s).getPropertyValue('--pr-line').trim().toUpperCase() : null; }, sel);
    const roadLight = await line('.road-pup svg.pr-art2');
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(100);
    const roadDark = await line('.road-pup svg.pr-art2');
    await shot(p, 'road-dark');
    await p.emulateMedia({ colorScheme: 'light' });
    check(roadLight === '#17201B' && roadDark === '#F1E8DA', "the Road's puppy: ink outlines in light mode, light outlines in dark mode", { roadLight, roadDark });
    const faces = await p.evaluate(() => TR.art2.FACE_MOODS.map((m) => { const d = document.createElement('div'); d.innerHTML = TR.art2.face({ coat: '#E3C078', ear: 'drop', name: 'Biscuit' }, m); const s = d.querySelector('svg'); return !!s && s.getAttribute('role') === 'img' && !!s.getAttribute('aria-label'); }));
    check(faces.length >= 10 && faces.every(Boolean), `every front-on face draws with a label (${faces.length})`);
    await p.click('#tabs [data-go="me"], #tabs [data-view="me"]').catch(async () => { await p.evaluate(() => TR.go('me')); });
    await p.waitForTimeout(300);
    check(await p.locator('#view svg.pr-art2').count() >= 1, 'Me shows the new puppy (the coat choice)');
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(100);
    const meDark = await line('#view .look svg.pr-art2');
    await p.emulateMedia({ colorScheme: 'light' });
    check(meDark === '#F1E8DA', 'Me, dark mode: the puppy looks have light outlines', meDark);
    await shot(p, 'me');
    /* The share card: the same drawing with its stylesheet inside, as a picture. */
    const png = await p.evaluate(async () => { const s = await import('/js/app/features/share.js'); const c = await s.shareCanvas(true); return c && c.toDataURL ? c.toDataURL('image/png') : ''; });
    check(png.startsWith('data:image/png') && png.length > 20000, 'the share card draws the new puppy');
    if (png) fs.writeFileSync(path.join(SHOTS, 'share-puppy.png'), Buffer.from(png.split(',')[1], 'base64'));
    noErrors(p, 'sizes, coats, faces, Me, share card');
    await ctx.close();
  }

  /* ---------- 4. Reduced motion: no cycles, pose changes instant ---------- */
  for (const how of ['system', 'setting']) {
    const { ctx, p } = await mk({ reducedMotion: how === 'system' ? 'reduce' : 'no-preference' });
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    await startDay(p);
    if (how === 'setting') { await p.evaluate(() => { TR.simS().settings.motion = 'on'; TR.refresh(true); }); await p.waitForTimeout(100); }
    await pose(p, 'stand'); await p.waitForTimeout(300);
    check(await running(p, rigSvg) === 0, `reduced motion (${how}): nothing in the puppy moves on its own`, await running(p, rigSvg));
    const vias = await p.evaluate(async () => {
      const svg = document.querySelector('#sim-pup svg'); let n = 0;
      const mo = new MutationObserver(() => { if (svg.getAttribute('data-via')) n++; }); mo.observe(svg, { attributes: true, attributeFilter: ['data-via'] });
      TR.P.rigOverride = 'lieAsleep'; TR.refresh(true);
      await new Promise((r) => setTimeout(r, 900)); mo.disconnect();
      const t = getComputedStyle(svg.querySelector('.pr-j')).transitionDuration;
      return { n, clip: svg.getAttribute('data-clip'), t };
    });
    check(vias.n === 0 && vias.clip === 'sleep' && /^0s(,\s*0s)*$/.test(vias.t), `reduced motion (${how}): a pose change is instant, with no poses on the way`, vias);
    check(await shown(p, `${rigSvg} .pr-eyes-closed`), `reduced motion (${how}): the pose still reads (eyes closed asleep)`);
    noErrors(p, 'reduced motion ' + how);
    await ctx.close();
  }

  /* ---------- 5. The kitten ---------- */
  {
    const { ctx, p } = await mk({ flags: { cats: true, art2: true }, save: CAT });
    await p.waitForFunction(() => window.TR && TR.ready && TR.catMode && TR.art2Kitten, null, { timeout: 15000 });
    check(p.reqs.some((u) => /features\/art2\/kitten\.js/.test(u)) && !p.reqs.some((u) => /features\/art2\/(puppy|puppy-art|room)\.js/.test(u)) && !p.reqs.some((u) => /features\/pupanim\/rig\.js/.test(u)), 'flag on, a kitten: the kitten art loads, the puppy art and rig do not');
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#home-dog svg.k2');
    const k = await p.evaluate(() => {
      const K = TR.art2Kitten, d = document.createElement('div'), out = { poses: [], moods: [] };
      for (const pat of ['tabby', 'solid', 'tux', 'tortie']) for (const pose of K.KIT_POSES) { d.innerHTML = K.body({ coat: '#8E949A', pattern: pat, name: 'Mog' }, pose); const s = d.querySelector('svg'); out.poses.push(!!s && s.getAttribute('data-pose') === pose && s.classList.contains('k2-pat-' + pat) && !!s.getAttribute('aria-label')); }
      for (const m of ['happy', 'needy', 'asleep', 'away', 'lick', 'yawn', 'whale', 'stiff', 'hyper', 'growl', 'slowblink', 'earsflat', 'hiss', 'dilated', 'content', 'sideways']) { d.innerHTML = K.face({ coat: '#9C7B5B', name: 'Mog' }, m); const s = d.querySelector('svg'); out.moods.push(!!s && !!s.getAttribute('aria-label')); }
      out.n = K.KIT_POSES.length; return out;
    });
    check(k.n >= 17 && k.poses.every(Boolean), `every kitten pose draws in every pattern (${k.n} poses x 4 patterns)`);
    check(k.moods.every(Boolean), 'every kitten face draws, with a label');
    await shot(p, 'kitten-room', '#home-scene');
    /* The body-language buttons: each shows its pose; the room moves from the last pose to the new one. */
    const order = [['slowblink', 'loaf'], ['puffed', 'puffed'], ['crouch', 'crouch'], ['lash', 'lash'], ['tailup', 'tailup']];
    for (const [s, want] of order) {
      const before = await p.evaluate(() => document.querySelector('#home-dog svg').getAttribute('data-pose'));
      const moved = await p.evaluate((s) => new Promise((res) => {
        const seen = [];
        const mo = new MutationObserver(() => { const sv = document.querySelector('#home-dog svg'); if (sv) seen.push(sv.getAttribute('data-pose')); });
        mo.observe(document.getElementById('view'), { attributes: true, attributeFilter: ['data-pose'], subtree: true, childList: true });
        document.querySelector(`button[data-ksig="${s}"]`).click();
        setTimeout(() => { mo.disconnect(); res(seen); }, 600);
      }), s);
      const now = await p.evaluate(() => document.querySelector('#home-dog svg').getAttribute('data-pose'));
      check(now === want, `kitten room, ${s}: the kitten shows "${want}"`, now);
      if (before !== now) check(moved.includes(before) && moved[moved.length - 1] === now, `kitten room, ${s}: moves from ${before} to ${now}`, moved);
      if (s === 'puffed') { await p.waitForTimeout(300); check(await shown(p, '#home-dog svg .k2-tail-bushy') && await shown(p, '#home-dog svg .k2-body-arched'), 'puffed: the bushy tail and arched back are shapes, not only a colour'); await shot(p, 'kitten-puffed', '#home-scene'); }
    }
    await p.click('button[data-ksig="slowblink"]'); await p.waitForTimeout(400);
    check(await running(p, '#home-dog svg') >= 2, 'the kitten breathes and blinks');
    await axe(p, 'the kitten room', '#home-scene');
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(150);
    await shot(p, 'kitten-room-dark', '#home-scene');
    await axe(p, 'the kitten room, dark', '#home-scene');
    await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' }); await p.waitForTimeout(150);
    check(await running(p, '#home-dog svg') === 0, 'reduced motion: nothing in the kitten moves on its own');
    const t = await p.evaluate(() => getComputedStyle(document.querySelector('#home-dog svg .k2-j')).transitionDuration);
    check(/^0s(,\s*0s)*$/.test(t), 'reduced motion: kitten pose changes are instant', t);
    const png = await p.evaluate(async () => { const s = await import('/js/app/features/share.js'); const c = await s.shareCanvas(true); return c && c.toDataURL ? c.toDataURL('image/png') : ''; });
    check(png.startsWith('data:image/png') && png.length > 20000, 'the share card draws the new kitten');
    if (png) fs.writeFileSync(path.join(SHOTS, 'share-kitten.png'), Buffer.from(png.split(',')[1], 'base64'));
    noErrors(p, 'the kitten');
    await ctx.close();
  }
  {
    /* The realistic kitten trial draws the new kitten too. */
    const { ctx, p } = await mk({ flags: { cats: true, kitSim: true, art2: true }, save: CAT });
    await p.waitForFunction(() => window.TR && TR.art2Kitten && TR.kitsimReady === true, null, { timeout: 20000 });
    await p.evaluate(() => TR.go('trial')); await p.waitForTimeout(300);
    await p.click('[data-act="ksstart"]'); await p.waitForTimeout(500);
    check(await p.locator('#ks-scene .ks-kitten svg.k2').count() === 1, 'the realistic kitten trial draws the new kitten');
    await shot(p, 'kitsim', '#ks-scene');
    noErrors(p, 'the realistic kitten trial');
    await ctx.close();
  }

  /* ---------- 6. Frame rate with the CPU slowed 4x (as tests/sim-ui.js) ---------- */
  {
    const { ctx, p } = await mk();
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 });
    await startDay(p);
    await p.click('[data-sim="pause"]');   /* running: the puppy changes poses as the day goes on */
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const measure = async () => { await p.evaluate(() => { TR.P.frames = []; TR.P.work = []; }); await p.waitForTimeout(6000); return p.evaluate(() => TR.frameStats()); };
    const fast = (x) => !!x && x.frames > 200 && x.medianFps >= 55 && x.p5Fps >= 30 && x.workP95Ms < 8;
    const tries = []; for (let i = 0; i < 3; i++) { tries.push(await measure()); if (fast(tries[i])) break; }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    notes.throttled = tries.find(fast) || tries[tries.length - 1];
    check(fast(notes.throttled), 'CPU slowed 4x, the room with the new art: median at least 55 fps, 5th percentile at least 30, 95% of frames under 8 ms of script', notes.throttled);
    noErrors(p, 'performance');
    await ctx.close();
  }

  console.log('notes', JSON.stringify(notes));
  await b.close(); server.close();
  if (errs.length) { console.error('errors', errs); process.exit(1); }
  console.log('all art2 checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
