/* The animated puppy (features/pupanim, the animatedPuppy flag; docs/puppy-art-spec.md).
   Checks: with the flag off nothing of it is fetched and the puppy is drawn as before; with it on, every pose,
   behaviour and body-language signal the simulation can show maps to a clip or a signal movement (against the content
   in content/en/sim/); the game room drives the rig through every engine pose and the right clip and pose are applied;
   every signal visibly changes a part; the three sizes and six coat patterns render, from the breed and the Me coat
   choice; the Puppy tab's home room and the practice room use it; reduced motion (system and the Motion setting) stops
   every cycle and holds still poses; No time limit holds signals; only transform and opacity are animated and nothing
   flashes; animations pause off screen and in a hidden tab; the outline keeps its contrast against the room in light,
   dark and night rooms; a CPU-throttled frame-rate check in the room; and no console errors.
   Screenshots go to tests/shots/puppy-rig/.
   Run with: NODE_PATH=$(npm root -g) node tests/puppy-rig.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = path.join(__dirname, 'shots', 'puppy-rig');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = +process.env.PUPPY_RIG_PORT || 5293, URL = `http://localhost:${PORT}/`;
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const BODY = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/sim/bodylang.json'), 'utf8'));
const BEHAVIOURS = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/sim/behaviours.json'), 'utf8'));
const POSES = BODY.items.map((x) => x.id), SIGNALS = BODY.signals.map((x) => x.id);

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], notes = {};
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };

  /* One phone, with animatedPuppy on unless flags say otherwise, and art2 (on as shipped, and it brings this rig with its
     own art) off unless a check asks for it: this suite checks the rig with its stand-in art; tests/art2.js the new
     art. Console errors and warnings and every request are kept. */
  const mk = async ({ flags = { animatedPuppy: true }, save = SAVE, reducedMotion = 'no-preference', colorScheme = 'light', viewport = { width: 390, height: 844 } } = {}) => {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: 2, timezoneId: 'Europe/London', locale: 'en-GB', reducedMotion, colorScheme, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ art2: false }, flags))});` }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.reqs = [];
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    p.on('request', (r) => p.reqs.push(r.url()));
    await p.goto(URL);
    return { ctx, p };
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name + '.png') });
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  /* Key day 1, paused, so the puppy only changes when the test changes it. */
  const startDay = async (p) => {
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-pup svg');
    if (!(await p.evaluate(() => TR.simS().paused))) await p.click('[data-sim="pause"]');
    await p.waitForTimeout(100);
  };
  /* Shows a pose in the room the way the simulation's own screens do (P.rigOverride: no signals from the view). */
  const pose = (p, id) => p.evaluate((id) => { TR.P.rigOverride = id; TR.refresh(true); }, id);
  /* What the parts look like now: every joint's and cycle's computed transform and every variant's opacity. */
  const look = (p, sel = '#sim-pup') => p.evaluate((sel) => {
    const svg = document.querySelector(sel + ' svg.pr'); if (!svg) return null;
    const out = [...svg.querySelectorAll('.pr-j, .pr-c, .pr-v, .pr-brow')].map((g) => { const cs = getComputedStyle(g); return g.getAttribute('class') + ':' + cs.transform + ':' + cs.opacity + ':' + cs.animationName; });
    return out.join('|') + '|dull:' + document.querySelector(sel).classList.contains('dull');
  }, sel);
  /* The running animations inside an element: name, iterations, which properties they change. */
  const anims = (p, sel) => p.evaluate((sel) => {
    const root = document.querySelector(sel); if (!root) return [];
    return document.getAnimations().filter((a) => a.effect && a.effect.target && root.contains(a.effect.target) && a.playState === 'running').map((a) => {
      const t = a.effect.getTiming(), kf = a.effect.getKeyframes();
      return { name: a.animationName || 'waapi', iter: t.iterations, dur: typeof t.duration === 'number' ? t.duration : null, props: [...new Set(kf.flatMap((k) => Object.keys(k)).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)))] };
    });
  }, sel);

  /* ---------- 1. Flag off: nothing fetched, the puppy drawn as before ---------- */
  {
    const { ctx, p } = await mk({ flags: {} });
    check(await p.evaluate(() => window.TR_CONFIG.flags.animatedPuppy === false), 'animatedPuppy is off by default (config.js)');
    await startDay(p);
    check(!p.reqs.some((u) => /pupanim/.test(u)), 'flag off: no pupanim file is fetched', p.reqs.filter((u) => /pupanim/.test(u)));
    check(await p.locator('#sim-pup svg.pr').count() === 0 && await p.locator('#sim-pup svg').count() === 1 && !(await p.evaluate(() => !!document.getElementById('pr-style'))), 'flag off: the room draws the simulation\'s own puppy, and no rig stylesheet is added');
    check(await p.evaluate(() => !window.TR.pupanim), 'flag off: TR.pupanim is not there');
    noErrors(p, 'flag off');
    await ctx.close();
  }

  /* ---------- 2. Every state the engine can show has a clip, and the room shows it ---------- */
  {
    const { ctx, p } = await mk();
    await startDay(p);
    check(p.reqs.some((u) => /pupanim\/index\.js/.test(u)), 'flag on: the rig is loaded (later)');
    check(await p.evaluate(() => TR.P.rig instanceof TR.pupanim.PuppyRig) && await p.locator('#sim-pup svg.pr').count() === 1, 'flag on: the game room uses the animated puppy');
    const T = await p.evaluate(() => { const A = TR.pupanim; return { CLIPS: A.CLIPS, POSE_CLIP: A.POSE_CLIP, BEHAVIOUR_CLIP: A.BEHAVIOUR_CLIP, CLIP_LAYERS: Object.keys(A.CLIP_LAYERS), SIGNAL_FX: Object.keys(A.SIGNAL_FX), SIGNAL_SHOWS: Object.keys(A.SIGNAL_SHOWS) }; });
    const unmappedPoses = POSES.filter((id) => !T.CLIPS.includes(T.POSE_CLIP[id]));
    check(unmappedPoses.length === 0, `every engine pose (${POSES.length}, bodylang.json) maps to a clip`, unmappedPoses);
    const behPoses = BEHAVIOURS.items.map((x) => x.pose).filter(Boolean).filter((x) => !T.CLIPS.includes(T.POSE_CLIP[x]));
    check(behPoses.length === 0, 'every pose a behaviour uses (behaviours.json) maps to a clip', behPoses);
    const unmappedBeh = BEHAVIOURS.items.map((x) => x.id).filter((id) => !T.CLIPS.includes(T.BEHAVIOUR_CLIP[id]));
    check(unmappedBeh.length === 0, `every behaviour (${BEHAVIOURS.items.length}) maps to a clip`, unmappedBeh);
    const unmappedSig = SIGNALS.filter((id) => !T.SIGNAL_FX.includes(id) || !T.SIGNAL_SHOWS.includes(id));
    check(unmappedSig.length === 0, `every body-language signal (${SIGNALS.length}) has a movement`, unmappedSig);
    check(T.CLIPS.every((c) => T.CLIP_LAYERS.includes(c)), 'every clip has its default layers');
    /* The layers the engine gives (ears, eyes, mouth, tail, weight, tailWag) are all ones the rig draws. */
    const layerMiss = await p.evaluate((items) => {
      const A = TR.pupanim, bad = [];
      for (const it of items) { const L = A.layersFor({ pose: it.id, layers: it.layers }, A.clipFor({ pose: it.id }), []); for (const k of ['ears', 'eyes', 'tail', 'weight']) if (it.layers[k] && L[k] !== it.layers[k]) bad.push(it.id + '.' + k); if (it.layers.mouth && L.mouth !== ({ relaxedOpen: 'open' }[it.layers.mouth] || it.layers.mouth)) bad.push(it.id + '.mouth'); }
      for (const w of ['none', 'loose', 'fast']) if (A.layersFor({ layers: { tailWag: w } }, 'idle', []).wag !== w) bad.push('tailWag.' + w);
      for (const k of [['eyes', 'whale'], ['mouth', 'growl'], ['mouth', 'tight'], ['tail', 'tucked'], ['ears', 'flat']]) if (A.layersFor({ layers: { [k[0]]: k[1] } }, 'idle', [])[k[0]] !== k[1]) bad.push(k.join('.'));
      return bad;
    }, BODY.items);
    check(layerMiss.length === 0, 'every layer value the engine sets (and the ladder\'s whale eye, growl, tight mouth, tucked tail, flat ears) is drawn', layerMiss);

    /* Drive the room through every engine pose. */
    const idle = (await pose(p, 'stand'), await p.waitForTimeout(450), await look(p));
    const wrong = [], same = [];
    for (const id of POSES) {
      await pose(p, id); await p.waitForTimeout(420);
      const r = await p.evaluate(() => { const n = document.getElementById('sim-pup'), s = n.querySelector('svg.pr'); return { pose: n.dataset.pose, clip: n.dataset.clip, svgClip: s.getAttribute('data-clip') }; });
      if (r.pose !== id || r.clip !== T.POSE_CLIP[id] || r.svgClip !== r.clip) wrong.push({ id, r });
      if (id !== 'stand' && (await look(p)) === idle) same.push(id);
      if (['walk', 'sniff', 'bow', 'squat', 'lieAsleep', 'crouch', 'jumpUp'].includes(id)) await shot(p, 'pose-' + id);
    }
    check(wrong.length === 0, `the room applies the clip for each of the ${POSES.length} engine poses (data-pose, data-clip on #sim-pup and the svg)`, wrong);
    check(same.length === 0, 'every pose other than standing looks different from standing (a pose or a cycle changes)', same);
    /* Each clip's cycle is running where it should: legs when walking, breathing when asleep, a wagging tail when happy. */
    await pose(p, 'walk'); await p.waitForTimeout(100);
    let a = await anims(p, '#sim-pup');
    check(a.some((x) => x.name === 'pr-swing') && a.some((x) => x.name === 'pr-bob'), 'walk: the legs swing and the body bobs', a.map((x) => x.name));
    await pose(p, 'lieAsleep'); await p.waitForTimeout(100);
    a = await anims(p, '#sim-pup');
    check(a.some((x) => x.name === 'pr-breathe-deep') && a.some((x) => x.name === 'pr-zz') && !a.some((x) => x.name === 'pr-swing'), 'sleep: slow breathing and zzz, no walking', a.map((x) => x.name));
    await pose(p, 'wiggle'); await p.waitForTimeout(100);
    a = await anims(p, '#sim-pup');
    check(a.some((x) => x.name === 'pr-wag') && a.some((x) => x.name === 'pr-wiggle'), 'happy greeting: the tail wags and the body wiggles', a.map((x) => x.name));
    /* Only transforms and opacity move, nothing flashes: no opacity cycle faster than 3 a second. */
    const all = [];
    for (const id of ['stand', 'walk', 'trot', 'run', 'sniff', 'lieChew', 'playBite', 'play', 'wiggle', 'lieAsleep']) { await pose(p, id); await p.waitForTimeout(80); all.push(...await anims(p, '#sim-pup')); }
    const badProps = all.filter((x) => x.props.some((k) => !['transform', 'opacity'].includes(k)));
    check(all.length > 10 && badProps.length === 0, 'only transform and opacity are animated', badProps.slice(0, 3));
    const flashy = all.filter((x) => x.props.includes('opacity') && x.dur != null && x.dur < 333 && x.iter === Infinity);
    check(flashy.length === 0, 'nothing flashes (no repeating opacity change faster than 3 a second)', flashy);

    /* The engine's own view drives it too: a full bladder, a stressed puppy. */
    await pose(p, null);
    for (const [label, set] of [['full bladder', (s) => { s.needs.bladder = 97; s.needs.stress = 0; }], ['high stress', (s) => { s.needs.stress = 90; }]]) {
      const r = await p.evaluate((src) => { const m = TR.sim(); (0, eval)('(' + src + ')')(m.s); m.rt.ladder = null; const v = m.getView(); TR.refresh(true); return { pose: v.puppy.pose, sig: v.puppy.signals.map((x) => x.id) }; }, set.toString());
      await p.waitForTimeout(150);
      const d = await p.evaluate(() => { const n = document.getElementById('sim-pup'); return { pose: n.dataset.pose, clip: n.dataset.clip, sig: n.querySelector('svg.pr').getAttribute('data-sig').split(' ').filter(Boolean) }; });
      check(d.pose === r.pose && d.clip === T.POSE_CLIP[r.pose] && r.sig.some((id) => d.sig.includes(id)), `${label}: the engine's pose and signals are drawn`, { view: r, drawn: d });
    }
    await shot(p, 'engine-stress');
    /* The state is still there as text: the puppy's label, and the caption when "describe" is on. */
    check(((await p.getAttribute('#sim-pup', 'aria-label')) || '').length > 5 && await p.locator('#sim-pup svg.pr[aria-hidden="true"]').count() === 1, 'the puppy button keeps its text label; the drawing itself is hidden from screen readers');
    noErrors(p, 'engine states');
    await ctx.close();
  }

  /* ---------- 3. Every signal changes a part; reduced motion holds still poses ---------- */
  for (const rm of ['no-preference', 'reduce']) {
    const { ctx, p } = await mk({ reducedMotion: rm });
    await startDay(p); await pose(p, 'stand'); await p.waitForTimeout(450);
    const reduced = rm === 'reduce';
    check(await p.evaluate(() => document.querySelector('#sim-pup svg.pr').classList.contains('pr-reduced')) === reduced, `${rm}: pr-reduced is ${reduced ? 'set' : 'not set'}`);
    const base = await look(p), none = [], stillMoving = [];
    for (const id of SIGNALS) {
      await p.evaluate((id) => { const r = TR.P.rig; r.active = []; r.play(id, 1.5, performance.now()); r.frame(performance.now()); }, id);
      await p.waitForTimeout(reduced ? 60 : 200);
      /* A slow runner can take longer to draw the signal: look again for up to 1.5 s before calling it missing. */
      let drawn = [], now = base;
      for (let t = 0; t < 10; t++) {
        drawn = (await p.getAttribute('#sim-pup svg.pr', 'data-sig')).split(' ');
        now = await look(p);
        if (drawn.includes(id) && now !== base) break;
        await p.evaluate(() => { const r = TR.P.rig; r.frame(performance.now()); });
        await p.waitForTimeout(150);
      }
      if (!drawn.includes(id) || now === base) {
        /* Once more from a fresh baseline: on a slow runner the starting look can lag behind the cleared rig. */
        await p.evaluate(() => { const r = TR.P.rig; r.active = []; r.dirty = true; r.frame(performance.now()); });
        await p.waitForTimeout(500);
        const base2 = await look(p);
        await p.evaluate((id) => { const r = TR.P.rig; r.active = []; r.play(id, 1.5, performance.now()); r.frame(performance.now()); }, id);
        for (let t = 0; t < 10; t++) {
          await p.waitForTimeout(150);
          drawn = (await p.getAttribute('#sim-pup svg.pr', 'data-sig')).split(' ');
          now = await look(p);
          if (drawn.includes(id) && now !== base2) break;
        }
        if (!drawn.includes(id) || now === base2) none.push({ id, drawn, lean: await p.evaluate(() => { const n = document.querySelector('#sim-pup svg.pr .pr-lean-c'); return n ? getComputedStyle(n).transform : null; }) });
      }
      if (reduced) { const a = (await anims(p, '#sim-pup')).filter((x) => x.name !== 'waapi'); if (a.length) stillMoving.push({ id, a: a.map((x) => x.name) }); }
      if (['whaleEye', 'tailTucked', 'yawnNotTired', 'playBow'].includes(id)) await shot(p, `signal-${id}${reduced ? '-reduced' : ''}`);
      await p.evaluate(() => { const r = TR.P.rig; r.active = []; r.dirty = true; r.frame(performance.now()); });
      await p.waitForTimeout(reduced ? 30 : 380);
    }
    check(none.length === 0, `${rm}: each of the ${SIGNALS.length} signals is drawn and changes a part`, none);
    if (reduced) {
      check(stillMoving.length === 0, 'reduced motion: signals are still poses (no keyframes run)', stillMoving.slice(0, 4));
      for (const id of ['walk', 'run', 'wiggle', 'lieAsleep']) { await pose(p, id); await p.waitForTimeout(300); }
      const a = (await anims(p, '#sim-pup')).filter((x) => x.iter === Infinity);
      check(a.length === 0, 'reduced motion: no looping animation in any clip (walking, zoomies, wiggle, sleep)', a.map((x) => x.name));
      check(await p.evaluate(() => getComputedStyle(document.querySelector('#sim-pup .pr-head')).transitionDuration.split(',').every((d) => parseFloat(d) === 0)), 'reduced motion: poses do not slide into place');
      /* The pose change is a short opacity crossfade. */
      await pose(p, 'stand');
      const fade = await p.evaluate(() => document.getAnimations().filter((a) => document.getElementById('sim-pup').contains(a.effect.target)).map((a) => ({ dur: a.effect.getTiming().duration, props: a.effect.getKeyframes().flatMap((k) => Object.keys(k)) })));
      check(fade.length >= 1 && fade.every((f) => f.props.includes('opacity') && !f.props.includes('transform') && f.dur <= 400), 'reduced motion: a new pose crossfades in', fade);
      /* A signal is held at least 1.5 s with reduced motion. */
      await p.evaluate(() => { const r = TR.P.rig; r.active = []; r.play('lipLick', 0.45, performance.now()); r.frame(performance.now()); });
      await p.waitForTimeout(1000);
      check((await p.evaluate(() => { TR.P.rig.frame(performance.now()); return TR.P.rig.activeIds(performance.now()); })).includes('lipLick'), 'reduced motion: a short signal is held for longer');
      /* The simulation's Motion setting wins over the system: "off" brings movement back. */
      await p.evaluate(() => { TR.simS().settings.motion = 'off'; TR.rerender(); });
      await p.waitForSelector('#sim-pup svg.pr'); await pose(p, 'walk'); await p.waitForTimeout(250);
      check(!(await p.evaluate(() => document.querySelector('#sim-pup svg.pr').classList.contains('pr-reduced'))) && (await anims(p, '#sim-pup')).some((x) => x.name === 'pr-swing'), 'Motion setting "off" moves the puppy even with the system setting on');
    } else {
      /* And the other way round: the simulation's Motion setting "on" reduces motion with the system setting off. */
      await p.evaluate(() => { TR.simS().settings.motion = 'on'; TR.rerender(); });
      await p.waitForSelector('#sim-pup svg.pr'); await pose(p, 'walk'); await p.waitForTimeout(300);
      check(await p.evaluate(() => document.querySelector('#sim-pup svg.pr').classList.contains('pr-reduced')) && (await anims(p, '#sim-pup')).filter((x) => x.iter === Infinity).length === 0, 'Motion setting "on" (reduce): still poses in the room');
      await p.evaluate(() => { TR.simS().settings.motion = 'system'; TR.rerender(); });
      /* No time limit: a signal stays for as long as the puppy shows it, and at least 3 s. */
      await p.waitForSelector('#sim-pup svg.pr'); await pose(p, 'stand');
      await p.evaluate(() => { S.pace = 'untimed'; const r = TR.P.rig; r.active = []; r.present = new Set(['whaleEye']); r.play('whaleEye', 0.4, performance.now()); r.frame(performance.now()); });
      await p.waitForTimeout(1600);
      const held = await p.evaluate(() => { TR.P.rig.frame(performance.now() + 5000); return TR.P.rig.active.map((a) => a.id); });
      check(held.includes('whaleEye'), 'No time limit: a signal is held while the puppy still shows it', held);
      await p.evaluate(() => { S.pace = 'timed'; const r = TR.P.rig; r.present = new Set(); r.frame(performance.now() + 5000); });
      check((await p.evaluate(() => TR.P.rig.active.length)) === 0, 'and it goes once the puppy stops showing it');
    }
    noErrors(p, 'signals, ' + rm);
    await ctx.close();
  }

  /* ---------- 4. Sizes and coats: from the breed and the Me choice ---------- */
  {
    const { ctx, p } = await mk();
    const r = await p.evaluate(() => {
      const A = TR.pupanim, out = {};
      const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:0;top:0;width:900px;background:#D9CBB4'; document.body.appendChild(host);
      let h = '';
      for (const size of ['S', 'M', 'L']) for (const pat of A.PATTERN_IDS) h += `<div style="display:inline-block;width:140px" data-k="${size}-${pat}">${A.puppySvg({ coat: '#8A4B2A', ear: 'drop', size, patch: true }, 'test', { pose: 'stand', pattern: pat, still: true })}</div>`;
      host.innerHTML = h; host.id = 'rig-grid';
      for (const size of ['S', 'M', 'L']) { const s = host.querySelector(`[data-k="${size}-solid"] svg`); const bb = s.querySelector('.pr-body').getBBox(), lg = s.querySelector('.pr-legFrontNear').getBBox(); out[size] = { bodyW: bb.width, legH: lg.height, cls: s.getAttribute('class') }; }
      out.pats = A.PATTERN_IDS.map((pat) => { const s = host.querySelector(`[data-k="M-${pat}"] svg`); return { pat, cls: s.getAttribute('class'), tile: !!s.querySelector('pattern'), overlay: s.querySelectorAll('.pr-pat').length, marks: getComputedStyle(s.querySelector('.pr-mark') || s).visibility }; });
      out.breeds = ['frenchie', 'cockapoo', 'lab'].map((id) => { S.breed = id; return A.rigLook(TR.pupDog ? TR.pupDog() : { size: 'M' }).size; });
      out.distinctCoats = new Set(A.PATTERN_IDS.filter((x) => x !== 'auto').map((pat) => JSON.stringify(A.rigLook({ coat: '#8A4B2A' }, pat).coat))).size;
      return out;
    });
    check(r.S.bodyW < r.M.bodyW && r.M.bodyW < r.L.bodyW && r.S.legH < r.M.legH && r.M.legH < r.L.legH, 'three sizes: small, medium and large puppies get bigger bodies and longer legs', r);
    check(r.S.cls.includes('pr-size-S') && r.L.cls.includes('pr-size-L'), 'the size is on the drawing');
    const P = Object.fromEntries(r.pats.map((x) => [x.pat, x]));
    check(['merle', 'brindle', 'spots'].every((k) => P[k].tile && P[k].overlay > 3) && !P.solid.tile && P.twoTone.marks === 'visible' && P.solid.marks === 'hidden', 'coats: merle patches, brindle stripes and spots are drawn over the coat, two-tone shows its markings, solid has none', r.pats);
    check(r.distinctCoats === 5, 'five different coats (solid, two-tone, merle, brindle, spots)', r.distinctCoats);
    check(JSON.stringify(r.breeds) === '["S","M","L"]', 'the breed sets the size (French bulldog small, cockapoo medium, Labrador large)', r.breeds);
    await p.locator('#rig-grid').screenshot({ path: path.join(SHOTS, 'sizes-coats.png') });
    await p.evaluate(() => { document.getElementById('rig-grid').remove(); S.breed = 'lab'; });
    /* Me: the coat choice, saved, and used by the room. */
    await p.click('.tab[data-go="me"]'); await ME.openMeFor(p, '#pr-coats'); await p.waitForSelector('#pr-coats');
    check(await p.locator('#pr-coats [data-coat]').count() === 6 && await p.getAttribute('#pr-coats [data-coat="auto"]', 'aria-pressed') === 'true', 'Me: six coat choices, "As the look" chosen at first');
    await p.click('#pr-coats [data-coat="brindle"]');
    check(await p.getAttribute('#pr-coats [data-coat="brindle"]', 'aria-pressed') === 'true' && await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.v1')).pup.coatPattern === 'brindle') && await p.evaluate(() => document.activeElement && document.activeElement.dataset.coat === 'brindle'), 'Me: choosing brindle is saved, shown as pressed, and keeps focus');
    await p.locator('#pr-coats').screenshot({ path: path.join(SHOTS, 'me-coats.png') });
    await p.click('.tab[data-go="trial"]');
    await p.waitForSelector('#home-dog svg');
    check(await p.evaluate(() => { const s = document.querySelector('#home-dog svg'); return s.classList.contains('pr') && s.classList.contains('pr-coat-brindle') && s.classList.contains('pr-size-L') && /Biscuit/.test(s.getAttribute('aria-label')); }), 'Puppy tab: the home room draws the animated puppy, large (Labrador), brindle, with its name as the label');
    await shot(p, 'puppy-tab');
    /* Tricks use it too. */
    await p.evaluate(() => { S.learn.done[8] = true; S.best.sit = 2; S.best.walk = 5; save(); render(); });
    if (await p.locator('[data-trick="sit"]:not([disabled])').count()) {
      await p.click('[data-trick="sit"]'); await p.waitForTimeout(150);
      check(await p.evaluate(() => { const s = document.querySelector('#home-dog svg'); return s.classList.contains('pr') && s.getAttribute('data-clip') === 'sit'; }), 'Puppy tab: a trick shows the matching pose (sit)');
    }
    /* Pausing: off screen, and while the page is hidden. */
    const playState = () => p.evaluate(() => getComputedStyle(document.querySelector('#home-dog .pr-body-c')).animationPlayState);
    await p.evaluate(() => { const v = document.getElementById('view'); const pad = document.createElement('div'); pad.id = 'pad'; pad.style.height = '3000px'; v.appendChild(pad); });
    await p.evaluate(() => { const v = document.getElementById('view'); v.scrollTop = v.scrollHeight; }); await p.waitForTimeout(300);
    check(await p.evaluate(() => document.getElementById('home-dog').classList.contains('pr-offscreen')) && await playState() === 'paused', 'off screen: the puppy\'s animations pause');
    await p.evaluate(() => { document.getElementById('view').scrollTop = 0; }); await p.waitForTimeout(300);
    check(!(await p.evaluate(() => document.getElementById('home-dog').classList.contains('pr-offscreen'))) && await playState() === 'running', 'back on screen: they run again');
    await p.evaluate(() => { document.getElementById('pad').remove(); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    check(await p.evaluate(() => document.documentElement.classList.contains('pr-hidden')) && await playState() === 'paused', 'hidden tab: the animations pause');
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    check(await playState() === 'running', 'visible again: they run');
    noErrors(p, 'sizes, coats, Puppy tab');
    await ctx.close();
  }

  /* ---------- 5. The outline against the room: light, dark and night ---------- */
  const lum = (hex) => { const c = hex.match(/\d+(\.\d+)?/g).slice(0, 3).map((x) => +x / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b2) => { const [x, y] = [lum(a), lum(b2)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  /* The floor around the puppy's feet, from a screenshot with the puppy hidden: the median colour of a strip there. */
  const floorUnder = async (p, sel) => {
    const box = await p.locator(sel).boundingBox();
    await p.evaluate((sel) => { document.querySelector(sel).style.visibility = 'hidden'; }, sel);
    const buf = await p.screenshot({ clip: { x: box.x, y: box.y + box.height * 0.8, width: box.width, height: box.height * 0.18 } });
    await p.evaluate((sel) => { document.querySelector(sel).style.visibility = ''; }, sel);
    return p.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data, ls = [];
      for (let i = 0; i < d.length; i += 4) ls.push([d[i], d[i + 1], d[i + 2]]);
      ls.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
      const m = ls[Math.floor(ls.length / 2)]; return `rgb(${m[0]},${m[1]},${m[2]})`;
    }, buf.toString('base64'));
  };
  /* The outline's colour, and its halo's when it is shown (dark rooms): the puppy stands out by whichever contrasts more. */
  const lineOf = (p, sel) => p.evaluate((sel) => { const h = document.querySelector(sel + ' .pr-halos'); return { line: getComputedStyle(document.querySelector(sel + ' .pr-ol')).stroke, halo: h && getComputedStyle(h).display !== 'none' ? getComputedStyle(h.querySelector('.pr-halo')).stroke : null }; }, sel);
  const best = (floor, o) => Math.max(ratio(floor, o.line), o.halo ? ratio(floor, o.halo) : 0);
  for (const scheme of ['light', 'dark']) {
    const { ctx, p } = await mk({ colorScheme: scheme });
    await p.waitForSelector('#home-dog svg.pr');
    const f = await floorUnder(p, '#home-dog svg'), l = await lineOf(p, '#home-dog');
    notes['home-' + scheme] = Object.assign({ floor: f, ratio: +best(f, l).toFixed(2) }, l);
    check(best(f, l) >= 3, `Puppy tab room, ${scheme} mode: the outline has at least 3:1 contrast with the floor`, notes['home-' + scheme]);
    await shot(p, 'home-' + scheme);
    if (scheme === 'light') {
      await startDay(p);
      const rooms = [];
      for (const [room, night] of [['kitchen', false], ['living', false], ['hall', false], ['bedroom', false], ['garden', false], ['kitchen', true], ['living', true], ['garden', true], ['bedroom', true]]) {
        await p.evaluate(([room, night]) => { const m = TR.sim(); m.s.player.room = room; m.s.room = room; m.s.night = night; TR.P.rigOverride = 'stand'; TR.refresh(true); }, [room, night]);
        await p.waitForTimeout(150);
        const vis = await p.locator('#sim-pup').isVisible();
        if (!vis) { rooms.push({ room, night, skipped: true }); continue; }
        const fl = await floorUnder(p, '#sim-pup svg'), ln = await lineOf(p, '#sim-pup');
        rooms.push(Object.assign({ room, night, floor: fl, ratio: +best(fl, ln).toFixed(2) }, ln));
        if (night && ['garden', 'living'].includes(room)) await shot(p, 'room-' + room + '-night');
      }
      notes.rooms = rooms;
      const low = rooms.filter((x) => !x.skipped && x.ratio < 3);
      check(rooms.filter((x) => !x.skipped).length >= 6 && low.length === 0, 'game room, every room by day and night: the outline has at least 3:1 contrast with the floor', rooms);
    }
    noErrors(p, 'contrast, ' + scheme);
    await ctx.close();
  }

  /* ---------- 6. The practice room, and the cat trial left alone ---------- */
  {
    const { ctx, p } = await mk();
    await p.click('[data-sim="practice"]'); await p.waitForSelector('#pr-pup svg.pr');
    for (const id of ['lipLick', 'whaleEye', 'tailTucked', 'playBow']) {
      await p.click(`[data-pr-sig="${id}"]`); await p.waitForTimeout(120);
      check(((await p.getAttribute('#pr-pup', 'data-signals')) || '').split(' ').includes(id) && ((await p.getAttribute('#pr-pup svg.pr', 'data-sig')) || '').includes(id), 'practice room shows ' + id);
    }
    for (const id of ['sit', 'down', 'bow', 'crouch', 'lieAsleep']) { await p.click(`[data-pr-pose="${id}"]`); await p.waitForTimeout(80); check(await p.getAttribute('#pr-pup', 'data-pose') === id && await p.getAttribute('#pr-pup svg.pr', 'data-clip') === (await p.evaluate((id) => TR.pupanim.POSE_CLIP[id], id)), 'practice room pose ' + id); }
    await shot(p, 'practice');
    noErrors(p, 'practice room');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { animatedPuppy: true, cats: true }, save: Object.assign({}, SAVE, { species: 'cat', speciesSet: true }) });
    check(!p.reqs.some((u) => /pupanim/.test(u)) && await p.evaluate(() => !window.TR.pupanim), 'a person who chose a kitten: the puppy rig is not loaded');
    noErrors(p, 'cat mode');
    await ctx.close();
  }

  /* ---------- 7. Performance: CPU slowed 4x, a puppy walking and showing signals ---------- */
  {
    const { ctx, p } = await mk();
    await startDay(p);
    await p.click('[data-sim="pause"]');   // running again
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const measure = async () => { await p.evaluate(() => { TR.P.frames = []; TR.P.work = []; }); await p.waitForTimeout(6000); return p.evaluate(() => TR.frameStats()); };
    await p.evaluate(() => { TR.P.rigOverride = 'trot'; TR.refresh(true); });
    const f = await measure();
    await p.evaluate(() => { TR.P.rigOverride = null; TR.simS().settings.indicators = 'full'; const m = TR.sim(); m.s.needs.stress = 90; TR.rerender(); });
    const f2 = await measure();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    notes.throttled = { trotting: f, signals: f2 };
    for (const [k, x] of [['trotting', f], ['a worried puppy with signals and indicators', f2]]) {
      check(x && x.frames > 200 && x.medianFps >= 55 && x.p5Fps >= 30 && x.workP95Ms < 8, `CPU slowed 4x, ${k}: median at least 55 fps, 5th percentile at least 30, 95% of frames under 8 ms of script`, x);
    }
    noErrors(p, 'performance');
    await ctx.close();
  }

  console.log('notes', JSON.stringify(notes));
  await b.close(); server.close();
  if (errs.length) { console.error('errors', errs); process.exit(1); }
  console.log('all puppy rig checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
