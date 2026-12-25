/* The adult dog (features/art2/adult*.js: the art2 flag with the rescue flag; docs/adult-dog-art.md).
   Checks: flag off (rescue off, art2 off, or a kitten page) nothing of it is fetched and the drawings are as before;
   the puppy and the kitten are drawn exactly as before, byte for byte, with the adult dog loaded (fingerprints of
   every puppy and kitten drawing against tests/fixtures/art2-fingerprint.json, written before it was added); every
   clip (pose) in every size and coat pattern draws as an adult (longer legs and body than the puppy), standing on
   the ground, with an accessible name that says who, the pose and the body language; every body-language signal
   draws, with its state in the name (lip lick, whale eye...); the front-on faces; the grey muzzle shows only for an
   older dog; pose changes go through the puppy's poses on the way (motion.js, reused); the rescue course uses it on
   the Road, the dog tab's room and face, the quick trial, Me (with the grey muzzle choice, by keyboard, kept after a
   reload) and the share card; the "Which course?" choice shows the adult for the rescue course and the puppy for the
   puppy course; dark mode outlines; reduced motion; German and Welsh names; axe in light and dark at 320 px; no
   console errors. Writes a contact sheet of every pose, size and coat (and the older dog, the signals and the faces)
   to the temp folder: adultdog-sheet.png (or ADULTDOG_SHEET=path).
   Run with: NODE_PATH=$(npm root -g) node tests/adultdog.js
   After a deliberate change to the puppy or kitten art: node tests/adultdog.js --write-fingerprint */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = path.join(__dirname, 'shots', 'adultdog');
fs.mkdirSync(SHOTS, { recursive: true });
const SHEET = process.env.ADULTDOG_SHEET || path.join(os.tmpdir(), 'adultdog-sheet.png');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const FP = require('./lib/art-fingerprint');
const FP_FILE = path.join(__dirname, 'fixtures', 'art2-fingerprint.json');
const DOG = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const RESCUE = Object.assign({}, DOG, { track: 'rescue', trackSet: true, pup: { name: 'Rex', look: 1 } });
const CAT = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 } };
const FRESH = { v: 1, view: 'intro', onboard: { done: false, step: 'name' }, nation: 'eng', pup: { name: '', look: -1 } };
const ADULT_FILES = /features\/art2\/adult(-art|-style)?\.js/;
const BODY = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/sim/bodylang.json'), 'utf8'));
const SIGNALS = BODY.signals.map((x) => x.id);

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [];
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = { art2: true, rescue: true }, save = RESCUE, reducedMotion = 'no-preference', colorScheme = 'light', viewport = { width: 390, height: 844 }, wait = 'art2Adult' } = {}) => {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: 1, timezoneId: 'Europe/London', locale: 'en-GB', reducedMotion, colorScheme, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.reqs = [];
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    p.on('request', (r) => p.reqs.push(r.url()));
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    /* the after-first-screen modules (art2 among them) have run */
    await p.waitForFunction((w) => window.TR && TR.ready && (!w || TR[w]) && !(TR.laterPending && TR.laterPending()), wait, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(250);
    return { ctx, p };
  };
  const go = async (p, v) => { await p.evaluate((v) => TR.go(v), v); await p.waitForTimeout(150); };
  const shot = (p, name, sel) => (sel ? p.locator(sel).first().screenshot({ path: path.join(SHOTS, name + '.png') }) : p.screenshot({ path: path.join(SHOTS, name + '.png') }));
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze(), bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };
  const svgInfo = (p, sel) => p.evaluate((sel) => { const s = document.querySelector(sel); return s ? { cls: s.getAttribute('class') || '', label: s.getAttribute('aria-label') || '', clip: s.getAttribute('data-clip') } : null; }, sel);

  /* ---------- 0. Writing the fingerprints again (only after a deliberate change to the puppy or kitten art) ---------- */
  if (process.argv.includes('--write-fingerprint')) {
    const out = {};
    { const { ctx, p } = await mk({ flags: { art2: true }, save: DOG, wait: 'art2' }); out.puppy = await FP.puppy(p); await ctx.close(); }
    { const { ctx, p } = await mk({ flags: { art2: true, cats: true }, save: CAT, wait: 'art2Kitten' }); out.kitten = await FP.kitten(p); await ctx.close(); }
    fs.writeFileSync(FP_FILE, JSON.stringify(out, null, 2) + '\n');
    console.log('wrote', FP_FILE); await b.close(); server.close(); return;
  }
  const WANT = JSON.parse(fs.readFileSync(FP_FILE, 'utf8'));
  const same = (got, want) => Object.keys(want).filter((k) => got[k] !== want[k]);

  /* ---------- 1. Flag off: nothing of it ---------- */
  {
    /* art2 on, rescue off (as shipped): the puppy course, no adult dog fetched, the puppy exactly as before */
    const { ctx, p } = await mk({ flags: { art2: true }, save: DOG, wait: 'art2' });
    check(!p.reqs.some((u) => ADULT_FILES.test(u)) && await p.evaluate(() => !TR.art2Adult), 'rescue off: the adult dog is not fetched');
    const d = same(await FP.puppy(p), WANT.puppy);
    check(!d.length, 'rescue off: every puppy drawing, face, card and stylesheet is byte for byte as before', d);
    noErrors(p, 'rescue off'); await ctx.close();
  }
  {
    /* rescue on, art2 off: the rescue course draws with the old drawings, nothing of art2 */
    const { ctx, p } = await mk({ flags: { art2: false, rescue: true }, wait: '' });
    check(await p.evaluate(() => TR.rescueMode === true), 'art2 off: the rescue course runs');
    check(!p.reqs.some((u) => /features\/art2\//.test(u)), 'art2 off: nothing of art2 (puppy or adult) is fetched');
    const s = await svgInfo(p, '.road-pup svg');
    check(s && !/\bpr\b/.test(s.cls) && !/pr-adult/.test(s.cls), 'art2 off: the Road shows the old drawing', s);
    noErrors(p, 'art2 off'); await ctx.close();
  }
  {
    /* a kitten page with every flag the adult dog needs: not fetched, the kitten exactly as before */
    const { ctx, p } = await mk({ flags: { art2: true, rescue: true, cats: true }, save: CAT, wait: 'art2Kitten' });
    check(!p.reqs.some((u) => ADULT_FILES.test(u)), 'a kitten page: the adult dog is not fetched');
    const d = same(await FP.kitten(p), WANT.kitten);
    check(!d.length, 'a kitten page: every kitten drawing, face, card and stylesheet is byte for byte as before', d);
    noErrors(p, 'kitten page'); await ctx.close();
  }

  /* ---------- 2. A puppy page with the adult dog loaded: the puppy unchanged; the course choice ---------- */
  {
    const { ctx, p } = await mk({ flags: { art2: true, rescue: true }, save: DOG });
    check(await p.evaluate(() => TR.rescueMode === false && !!TR.art2Adult), 'a puppy page, rescue on: the adult dog loads (for the course choice)');
    const d = same(await FP.puppy(p), WANT.puppy);
    check(!d.length, 'with the adult dog loaded, every puppy drawing, face, card and stylesheet is byte for byte as before', d);
    const road = await svgInfo(p, '.road-pup svg');
    check(road && /pr-art2/.test(road.cls) && !/pr-adult/.test(road.cls), 'the puppy course Road still shows the puppy', road);
    await go(p, 'track');
    const pics = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.track-pick [data-course]')].map((x) => { const s = x.querySelector('svg'); return [x.dataset.course, { cls: s.getAttribute('class'), label: s.getAttribute('aria-label') }]; })));
    check(/pr-adult/.test(pics.rescue.cls) && /An adult rescue dog, standing, relaxed/.test(pics.rescue.label), '"Which course?": the rescue course shows the adult dog, named', pics.rescue);
    check(/pr-art2/.test(pics.puppy.cls) && !/pr-adult/.test(pics.puppy.cls), '"Which course?": the puppy course shows the puppy', pics.puppy);
    await shot(p, 'course-choice', '.track-pick');
    noErrors(p, 'puppy page'); await ctx.close();
  }
  {
    /* the first run: the course choice is on screen before the art loads; its pictures are swapped in place */
    const { ctx, p } = await mk({ flags: { art2: true, rescue: true }, save: FRESH });
    await p.waitForSelector('.track-pick');
    await p.waitForFunction(() => { const s = document.querySelector('.track-pick [data-course="rescue"] svg'); return s && /pr-adult/.test(s.getAttribute('class')); }, null, { timeout: 8000 }).catch(() => {});
    const s = await svgInfo(p, '.track-pick [data-course="rescue"] svg');
    check(s && /pr-adult/.test(s.cls) && !/…|Missing/.test(s.label), 'first run: the course choice gets the adult dog once it loads', s);
    await axe(p, 'the course choice (first run)');
    noErrors(p, 'first run'); await ctx.close();
  }

  /* ---------- 3. Every pose, size and coat; signals; faces; the grey muzzle ---------- */
  const { ctx, p } = await mk();
  {
    const r = await p.evaluate(async (SIGNALS) => {
      const A = TR.art2Adult, st = await import('/js/app/features/pupanim/states.js');
      const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:180px;height:140px;z-index:9999'; document.body.appendChild(box);
      const LOOKS = { S: { coat: '#C9A26B', ear: 'rose', size: 'S' }, M: { coat: '#8B5A2B', ear: 'drop', size: 'M', patch: true }, L: { coat: '#2B2B2B', ear: 'bat', size: 'L' } };
      const out = { bad: [], n: 0, labels: new Set(), ground: [] };
      /* where the drawing's coat shapes reach, in viewBox units */
      const reach = (s) => { const r = s.getBoundingClientRect(), k = 180 / r.width; let top = 1e9, bottom = -1e9, left = 1e9, right = -1e9; for (const e of s.querySelectorAll('.pr-coat')) { const q = e.getBoundingClientRect(); if (!q.width) continue; top = Math.min(top, (q.top - r.top) * k); bottom = Math.max(bottom, (q.bottom - r.top) * k); left = Math.min(left, (q.left - r.left) * k); right = Math.max(right, (q.right - r.left) * k); } return { top, bottom, left, right }; };
      for (const size of ['S', 'M', 'L']) for (const pat of ['solid', 'twoTone', 'merle', 'brindle', 'spots']) for (const clip of st.CLIPS) {
        box.innerHTML = A.adultSvg(Object.assign({ name: 'Rex' }, LOOKS[size]), clip, { pattern: pat, still: true, reduced: true });
        const s = box.querySelector('svg'); out.n++;
        const ok = s && s.classList.contains('pr-adult') && s.classList.contains('pr-size-' + size) && s.classList.contains('pr-coat-' + pat) && s.getAttribute('data-clip') === clip && s.getAttribute('role') === 'img';
        const lab = s && s.getAttribute('aria-label'); out.labels.add(lab);
        const g = reach(s);
        /* on four feet (or sitting, lying): the lowest coat shape is at the ground line (130), never floating or sunk */
        const onGround = clip === 'jump' || clip === 'carried' || (g.bottom > 124 && g.bottom < 137);
        if (!ok || !/^Rex, an adult dog, .+, .+$/.test(lab) || !(g.right - g.left > 60) || !onGround || g.top < -30) out.bad.push({ size, pat, clip, lab, g });
        if (pat === 'solid') out.ground.push([size, clip, Math.round(g.bottom)]);
      }
      /* every still pose the puppy has (the Road, the trial, Me...) */
      const still = {};
      for (const pose of ['stand', 'walk', 'sit', 'lie', 'bow', 'sniff', 'happy', 'down', 'paw']) { box.innerHTML = A.body({ label: 'Rex' }, pose); const s = box.querySelector('svg'); still[pose] = [s.getAttribute('data-clip'), s.getAttribute('aria-label'), s.classList.contains('pr-still')]; }
      /* every signal, with the state it shows in the name */
      const sigs = {};
      for (const id of SIGNALS) { box.innerHTML = A.adultSvg({ name: 'Rex' }, 'stand', { sig: [id], still: true }); const s = box.querySelector('svg'); sigs[id] = [(s.getAttribute('data-sig') || '').split(' ').includes(id), s.getAttribute('aria-label')]; }
      /* the front-on faces */
      const faces = {};
      for (const m of A.FACE_MOODS) { box.innerHTML = A.face({ name: 'Rex', coat: '#8B5A2B', ear: 'drop' }, m); const s = box.querySelector('svg'); faces[m] = [s.getAttribute('data-mood') === m && s.classList.contains('a2-adult-face'), s.getAttribute('aria-label')]; }
      /* adult proportions: longer legs and a longer reach (hip to shoulder) than the puppy in every size */
      const prop = ['S', 'M', 'L'].map((z) => [A.ART.sizes[z].metrics.leg > A.PUPPY.sizes[z].metrics.leg * 1.3, A.ART.sizes[z].metrics.reach > A.PUPPY.sizes[z].metrics.reach]);
      /* the grey muzzle: an older dog only */
      const grey = (senior) => { box.innerHTML = A.adultSvg({ name: 'Rex', coat: '#8B5A2B' }, 'stand', { senior, still: true }); const s = box.querySelector('svg'); const g = s.querySelector('.pr-grey'); return [s.classList.contains('pr-senior'), getComputedStyle(g).visibility, s.getAttribute('aria-label')]; };
      const greyFace = (senior) => { box.innerHTML = A.face({ name: 'Rex', coat: '#8B5A2B' }, 'happy', { senior }); return box.innerHTML.includes('#D4D0C8'); };
      const res = Object.assign(out, { labels: [...out.labels].length, still, sigs, faces, prop, grey: [grey(false), grey(true)], greyFace: [greyFace(false), greyFace(true)] });
      box.remove(); return res;
    }, SIGNALS);
    check(r.n === 315 && !r.bad.length, `every clip in every size and coat pattern draws as the adult dog, on the ground, with a name (${r.n} drawings)`, r.bad.slice(0, 4));
    check(r.labels > 20, 'the names say the pose and the body language (' + r.labels + ' different names)');
    const st = r.still;
    check(st.lie[0] === 'sleep' && st.lie[1] === 'Rex, lying down, asleep' && st.down[1] === 'Rex, lying down, relaxed' && st.stand[1] === 'Rex, standing, relaxed' && st.bow[1] === 'Rex, in a play bow, playful' && Object.values(st).every((x) => x[2]), 'the still poses: "Rex, lying down, relaxed" style names, held still', st);
    check(Object.values(r.sigs).every((x) => x[0]), 'every body-language signal draws on the adult dog (' + SIGNALS.length + ')', Object.entries(r.sigs).filter(([, x]) => !x[0]).map(([k]) => k));
    check(/licking its lips/.test(r.sigs.lipLick[1]) && /whites of the eyes showing/.test(r.sigs.whaleEye[1]) && /growling, teeth showing/.test(r.sigs.growl[1]) && /stressed/.test(r.sigs.tailTucked[1]) && /yawning/.test(r.sigs.yawnNotTired[1]), 'the names say the stress signals: lip lick, whale eye, growl, tail tucked, yawn', r.sigs);
    check(Object.values(r.faces).every((x) => x[0] && /^Rex, an adult dog, /.test(x[1])), 'every front-on face draws as the adult dog, named', r.faces);
    check(r.prop.every((x) => x[0] && x[1]), 'adult proportions: longer legs and body than the puppy in every size', r.prop);
    check(!r.grey[0][0] && r.grey[0][1] === 'hidden' && r.grey[1][0] && r.grey[1][1] === 'visible' && /an older dog/.test(r.grey[1][2]) && !r.greyFace[0] && r.greyFace[1], 'the grey muzzle shows for an older dog only (body and face), and its name says so', r.grey);
  }

  /* ---------- 4. Pose changes reuse the puppy's state machine (motion.js) ---------- */
  {
    const via = await p.evaluate(() => new Promise((res) => {
      const host = document.createElement('div'); host.id = 'a2-test-host'; host.style.cssText = 'position:fixed;left:0;top:0;width:200px'; document.body.appendChild(host);
      host.innerHTML = TR.art2Adult.adultSvg({ name: 'Rex' }, 'stand', { label: '', reduced: false });
      const rig = new TR.art2.Art2Rig(host, { reduced: false }), s = host.querySelector('svg'), seen = [];
      const mo = new MutationObserver(() => { const v = s.getAttribute('data-via'); if (v && seen[seen.length - 1] !== v) seen.push(v); });
      mo.observe(s, { attributes: true, attributeFilter: ['data-via'] });
      rig.update({ pose: 'stand' }, performance.now()); rig.update({ pose: 'lieAsleep' }, performance.now());
      setTimeout(() => { mo.disconnect(); const out = { seen, clip: s.getAttribute('data-clip'), adult: s.classList.contains('pr-adult'), isRig: TR.art2.isRig(rig) }; host.remove(); res(out); }, 1200);
    }));
    check(via.adult && via.isRig && via.clip === 'sleep' && via.seen.join(',') === 'sit,settle', 'standing to asleep goes through sitting and lying awake, as the puppy does (the same Art2Rig)', via);
  }

  /* ---------- 5. The rescue course uses it ---------- */
  {
    check(await p.evaluate(() => TR.rescueMode === true && TR.flag('art2') === true), 'the rescue course, art2 on');
    const road = await svgInfo(p, '.road-pup svg');
    check(road && /pr-adult/.test(road.cls) && road.label === 'Rex, standing, relaxed', 'the Road shows the adult dog, "Rex, standing, relaxed"', road);
    await shot(p, 'rescue-road');
    await go(p, 'trial');
    await p.waitForSelector('#home-dog svg', { timeout: 5000 }).catch(() => {});
    const home = await svgInfo(p, '#home-dog svg');
    check(home && /pr-adult/.test(home.cls) && !/pr-still/.test(home.cls), 'the dog tab\'s room: the adult dog, alive (not held still)', home);
    check(await p.locator('#view svg.a2-adult-face').count() > 0, 'the dog tab: the front-on face is the adult\'s');
    await shot(p, 'rescue-dog-tab');
    await axe(p, 'the rescue dog tab');
    /* the quick trial (the rescue course's trial room) */
    await p.evaluate(() => { TR.startTrial(); TR.render(); });
    await p.waitForTimeout(300);
    const room = await p.evaluate(() => { const all = [...document.querySelectorAll('#view svg.pr')]; return { n: all.length, adult: all.filter((s) => s.classList.contains('pr-adult')).length }; });
    check(room.n > 0 && room.adult === room.n, 'the quick trial room draws the adult dog', room);
    await shot(p, 'rescue-trial');
    await axe(p, 'the rescue quick trial');
    check(await p.evaluate(() => { const c = TR.cardBody(TR.pupDog(), 'sit'); return /pr-adult/.test(c) && /<style>/.test(c) && /pr-grey/.test(c); }), 'the share card draws the adult dog, with its stylesheet inside');
    /* Me: the grey muzzle, by keyboard, kept after a reload */
    await go(p, 'me');
    const grey = p.locator('[data-act="a2grey"]');
    check(await grey.count() === 1 && await grey.getAttribute('aria-pressed') === 'false', 'Me: a grey muzzle choice (an older dog), off at first');
    check(await p.evaluate(() => { const g = document.getElementById('a2-grey'), c = document.getElementById('pr-coats'); return !c || !!(c.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'Me: it comes after the coat patterns');
    await p.evaluate(() => { const d = document.querySelector('#a2-grey'); const det = d && d.closest('details'); if (det) det.open = true; d.scrollIntoView({ block: 'center' }); });
    await grey.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    check(await p.locator('[data-act="a2grey"]').getAttribute('aria-pressed') === 'true' && await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === 'a2grey' && TR.S.pup.greyMuzzle === true), 'Me: Enter turns the grey muzzle on; focus stays on the button');
    check(await p.evaluate(() => [...document.querySelectorAll('#view .looks svg.pr-adult')].every((s) => s.classList.contains('pr-senior'))), 'Me: the looks show the older dog');
    await p.evaluate(() => { const d = document.querySelector('#a2-grey'); const det = d && d.closest('details'); if (det) det.open = true; d.scrollIntoView({ block: 'center' }); });
    await shot(p, 'rescue-me-grey');
    await axe(p, 'Me with the grey muzzle choice');
    await p.reload(); await p.waitForFunction(() => window.TR && TR.ready && TR.art2Adult, null, { timeout: 20000 }); await p.waitForTimeout(400);
    await go(p, 'road');
    const after = await svgInfo(p, '.road-pup svg');
    check(after && /pr-senior/.test(after.cls), 'after a reload the Road shows the older dog', after);
    await go(p, 'me');
    await p.evaluate(() => { const d = document.querySelector('#a2-grey'); const det = d && d.closest('details'); if (det) det.open = true; });
    await p.locator('[data-act="a2grey"]').focus(); await p.keyboard.press('Space'); await p.waitForTimeout(200);
    check(await p.evaluate(() => TR.S.pup.greyMuzzle === false), 'Me: Space turns it off again');
    noErrors(p, 'the rescue course');
  }

  /* ---------- 6. The contact sheet: every pose, size and coat, the older dog, the signals and the faces ---------- */
  {
    await p.setViewportSize({ width: 1900, height: 1000 });
    await p.evaluate((SIGNALS) => {
      const A = TR.art2Adult, CLIPS = A.CLIPS, W = 84;
      const LOOKS = { S: { coat: '#C9A26B', ear: 'rose', size: 'S' }, M: { coat: '#8B5A2B', ear: 'drop', size: 'M', patch: true, collar: '#C8202F' }, L: { coat: '#2B2B2B', ear: 'bat', size: 'L' } };
      const cell = (svg, cap) => `<figure style="margin:0;width:${W}px;text-align:center;font:9px/1.1 sans-serif;color:#333"><div style="width:${W}px;height:${W * 0.78}px">${svg}</div><figcaption>${cap}</figcaption></figure>`;
      const row = (title, cells) => `<div style="display:flex;align-items:flex-end;gap:2px;margin:2px 0"><b style="width:110px;font:11px sans-serif">${title}</b>${cells.join('')}</div>`;
      let html = `<h1 style="font:bold 16px sans-serif;margin:4px 0">The adult dog (art2, rescue course): every pose x size x coat</h1>`;
      for (const size of ['S', 'M', 'L']) for (const pat of ['solid', 'twoTone', 'merle', 'brindle', 'spots']) html += row(size + ' ' + pat, CLIPS.map((c) => cell(A.adultSvg(LOOKS[size], c, { pattern: pat, still: true, reduced: true, label: '' }), c)));
      html += row('M older (grey)', CLIPS.map((c) => cell(A.adultSvg(LOOKS.M, c, { pattern: 'solid', senior: true, still: true, reduced: true, label: '' }), c)));
      html += row('L signals', SIGNALS.slice(0, 22).map((id) => cell(A.adultSvg(LOOKS.L, 'stand', { pattern: 'solid', sig: [id], still: true, reduced: true, label: '' }), id)));
      html += row('faces', A.FACE_MOODS.map((m) => cell(A.face(LOOKS.M, m), m)).concat(A.FACE_MOODS.map((m) => cell(A.face(LOOKS.S, m, { senior: true }), m + ' (older)'))));
      html += row('puppy (for scale)', ['idle', 'sit', 'sleep', 'bow'].map((c) => cell(A.puppy(LOOKS.M, c === 'idle' ? 'stand' : c === 'sleep' ? 'lie' : c), c)));
      const sh = document.createElement('div'); sh.id = 'a2-sheet'; sh.style.cssText = 'position:absolute;left:0;top:0;z-index:99999;background:#FBF8F3;padding:8px;width:max-content'; sh.innerHTML = html;
      sh.querySelectorAll('svg').forEach((s) => { s.style.width = '100%'; s.style.height = '100%'; });
      document.body.appendChild(sh);
    }, SIGNALS);
    await p.waitForTimeout(300);
    await p.locator('#a2-sheet').screenshot({ path: SHEET });
    check(fs.statSync(SHEET).size > 50000, 'contact sheet written: ' + SHEET);
    await p.evaluate(() => document.getElementById('a2-sheet').remove());
  }
  await ctx.close();

  /* ---------- 7. Dark mode, reduced motion, 320 px ---------- */
  {
    const { ctx, p } = await mk({ colorScheme: 'dark', viewport: { width: 320, height: 720 } });
    const line = await p.evaluate(() => getComputedStyle(document.querySelector('.road-pup svg')).getPropertyValue('--pr-line').trim().toUpperCase());
    check(line === '#F1E8DA', 'dark mode: the Road\'s adult dog has light outlines on the dark page', line);
    await shot(p, 'rescue-road-dark');
    await axe(p, 'the rescue Road, dark, 320 px');
    await go(p, 'trial');
    await axe(p, 'the rescue dog tab, dark, 320 px');
    noErrors(p, 'dark'); await ctx.close();
  }
  {
    const { ctx, p } = await mk({ reducedMotion: 'reduce' });
    await go(p, 'trial'); await p.waitForSelector('#home-dog svg', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const s = document.querySelector('#home-dog svg'); return { reduced: s.classList.contains('pr-reduced'), adult: s.classList.contains('pr-adult'), running: s.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length }; });
    check(r.reduced && r.adult && r.running === 0, 'reduced motion: the adult dog is still (no breathing, blinking or wagging)', r);
    noErrors(p, 'reduced motion'); await ctx.close();
  }

  /* ---------- 8. German and Welsh ---------- */
  for (const [loc, stand, face] of [['de', 'Rex, steht, entspannt', 'ein erwachsener Hund'], ['cy', 'Rex, yn sefyll, yn ymlacio', 'ci llawn dwf']]) {
    const { ctx, p } = await mk({ flags: { art2: true, rescue: true, locales: ['en', 'de', 'cy'] }, save: Object.assign({}, RESCUE, { locale: loc }) });
    const road = await svgInfo(p, '.road-pup svg');
    check(road && road.label === stand, `${loc}: the Road's adult dog is named in ${loc}`, road);
    const names = await p.evaluate(() => [TR.art2Adult.face({ name: 'Rex' }, 'lick'), TR.art2Adult.adultSvg({ name: 'Rex' }, 'lie', { sig: ['whaleEye'] })].map((s) => /aria-label="([^"]*)"/.exec(s)[1]));
    check(names.every((n) => n.includes(face) && !/art2\.|…/.test(n)), `${loc}: faces and body-language names are translated`, names);
    noErrors(p, loc); await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('adultdog: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
