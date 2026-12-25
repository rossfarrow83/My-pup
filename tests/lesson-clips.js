/* Draft lesson clips (the lessonClips flag; docs/lesson-clips.md): one narrated clip per lesson, as static files in
   www/video/lessons/, on the lesson's first card with a visible "Draft – not yet reviewed by a vet" badge, until a vet
   or behaviourist approves it.
   The shipped www/video/lessons/manifest.json is empty. This suite serves the STAND-IN clips in tests/fixtures/
   lesson-clips/ (made by its make.sh with ffmpeg: a 4-second test pattern, never real footage) in its place, through a
   route stub on /video/lessons/.
   Covers: the flag off (nothing of the feature is fetched, no request to /video/, the cards unchanged); the flag on
   (nothing under /video/ before a lesson opens, the module only after the Road); the poster button "Watch: about N
   seconds" with its badge (vet, both), only on the first card, nothing for a withdrawn entry or a lesson without a
   clip; Watch loads the clip on demand and plays it with native controls, captions on (the track and its mode), the
   Listen speed, focus on the player; the transcript button (caption text, speakers kept, timings gone); keyboard only
   (Tab, Enter, Space; arrow keys on the player do not move the card); reduced motion (loads, never plays by itself);
   the captions setting off; usage statistics (lesson_clip_play, lesson_clip_complete with the course and lesson only);
   320 px light and dark; German and Welsh show nothing without a clip in that language and their own with one; the
   kitten course; the rescue course and launch mode get none; review mode names the clip; an approved micro-video hub
   clip on the card wins and the draft is not drawn; a hub clip on another card leaves the draft; the service worker
   never pre-caches video/ and treats it as media.
   Nothing leaves the test server and the stand-ins.
   Run with: NODE_PATH=$(npm root -g) node tests/lesson-clips.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), REPO = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'lesson-clips');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'lesson-clips');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const cfg = (flags = {}, extra = {}) => CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(extra)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
const OFF = cfg({ lessonClips: false }), ON = cfg({ lessonClips: true });
const DONE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true } };
const CAT = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 }, road: { seeded: true } };
const FIX_MANIFEST = JSON.parse(fs.readFileSync(path.join(FIX, 'manifest.json'), 'utf8'));
/* The accounts client for the hub's part (no real service): signed out. */
const STUB = `(function () {
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return okP({ user: null }); }, user: function () { return null; },
    onChange: function () { return function () {}; }, signIn: function () { return okP(); }, signOut: function () { return okP(); },
    accessToken: function () { return Promise.resolve({ ok: false, error: { code: "signed_out" } }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); }, mergeOnFirstSignIn: function () { return okP({ source: "device" }); },
    listHousehold: function () { return okP({ household: null }); }, getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ passes: [] }); }, householdPass: function () { return okP({ covered: false }); } };
})();`;
const HUB_ID = '0e900000-0000-4000-8000-0000000000a1';

(async () => {
  await new Promise((r) => server.listen(0, r));
  URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  /* mk(): a page with the stand-in clips served at /video/lessons/ (or another manifest), recording every request. */
  const mk = async ({ config = ON, save = DONE, width = 1280, height = 900, locale = 'en-GB', manifest = FIX_MANIFEST, hub = null, colorScheme = 'light', reducedMotion = 'no-preference', init } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, colorScheme, reducedMotion, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    if (init) await ctx.addInitScript(init);
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/(rest|storage))/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (hub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    /* the stand-in clips in place of www/video/lessons/ */
    await ctx.route(/\/video\/lessons\//, (r) => {
      const u = new global.URL(r.request().url()), rel = decodeURIComponent(u.pathname.replace(/^.*\/video\/lessons\//, ''));
      if (rel === 'manifest.json') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(manifest) });
      const f = path.join(FIX, rel.replace(/^(puppy|kitten)\/(lesson-\d+)\/(de|cy)\//, '$1/$2/'));   /* a language folder reuses the English stand-in */
      if (!f.startsWith(FIX) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
      const body = fs.readFileSync(f), range = r.request().headers()['range'], type = TYPES[path.extname(f)] || 'application/octet-stream';
      if (range) { const [, a, z] = /bytes=(\d*)-(\d*)/.exec(range) || []; const s = a ? +a : 0, e = z ? Math.min(+z, body.length - 1) : body.length - 1;
        return r.fulfill({ status: 206, headers: { 'content-type': type, 'content-range': `bytes ${s}-${e}/${body.length}`, 'accept-ranges': 'bytes' }, body: body.subarray(s, e + 1) }); }
      return r.fulfill({ status: 200, headers: { 'content-type': type, 'accept-ranges': 'bytes' }, body });
    });
    if (hub) {
      /* the micro-video hub's stand-in: one approved clip (video_published) and its signed links */
      const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, authorization, content-type, range', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
      await ctx.route(SUPA + '/rest/v1/**', (r) => {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
        const name = r.request().url().split('/rpc/')[1] || '';
        if (!/^video_published/.test(name)) return r.fulfill({ status: 404, headers: CORS, contentType: 'application/json', body: '{"code":"PGRST202"}' });
        return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([{ id: HUB_ID, version: 3, title: 'The approved clip', course: 'puppy', card_id: hub.card, lang: 'en',
          alt_text: 'A trainer shows a calm puppy a crate.', transcript: 'Approved words.', duration_s: 30, bytes: 26110, width: 320, height: 180, mime: 'video/mp4',
          video_path: HUB_ID + '/clip.mp4', captions_path: HUB_ID + '/captions.vtt', poster_path: HUB_ID + '/poster.jpg' }]) });
      });
      await ctx.route(SUPA + '/storage/v1/**', (r) => {
        const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
        if (req.method() === 'POST') return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify((JSON.parse(req.postData() || '{}').paths || []).map((p) => ({ path: p, signedURL: `/object/sign/lesson-videos/${p}?token=ok`, error: null }))) });
        const f = path.join(FIX, 'puppy', 'lesson-1', path.basename(new global.URL(req.url()).pathname));
        return r.fulfill({ status: 200, headers: Object.assign({ 'content-type': TYPES[path.extname(f)] }, CORS), body: fs.readFileSync(f) });
      });
    }
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.reqs = [];
    p.on('request', (r) => p.reqs.push(r.url().replace(URL, '/')));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const until = (p, fn, arg, timeout) => waitUntil(p, fn, arg, { must: true, timeout });
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const lessonCard = async (p, n = 1) => { await p.evaluate(() => { TR.S.learn.open = null; TR.go('learn'); }); await p.click(`button[data-lesson="${n}"]`); await p.waitForSelector('#dcard'); };
  const videoReqs = (p) => p.reqs.filter((u) => /\/video\//.test(u));
  const clipReqs = (p) => p.reqs.filter((u) => /\/video\/lessons\/.*\.(mp4|vtt)$/.test(u.split('?')[0]));
  const settle = (p) => p.waitForLoadState('networkidle').catch(() => {});
  const spy = (p) => p.evaluate(() => { window.__ev = []; const T = window.TRTelemetry || (window.TRTelemetry = { track() {} }); const o = T.track; T.track = function (n, pr) { window.__ev.push([n, pr]); return o && o.apply(this, arguments); }; });

  /* ---------- 0. Static: flag, docs, shipped files, service worker ---------- */
  const flagsJs = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8'), remote = fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8');
  check(/\n {2}lessonClips: true, /.test(flagsJs) && /\n {4}lessonClips: true,?\n/.test(CONFIG) && /lessonClips:\s*\{ off: true,\s*on: false \}/.test(remote), 'lessonClips ships on (flags.js and config.js) and can only be switched off remotely');
  const main = fs.readFileSync(path.join(ROOT, 'js/app/main.js'), 'utf8');
  check(/later\(on\("lessonClips"\), "lessonClips", \(\) => import\("\.\/features\/lessonclips\/index\.js"\), \{ after: true \}\);/.test(main) && main.indexOf('"lessonClips"') < main.indexOf('import "./core/remote-flags.js";'), 'main.js loads it after the Road, before the fetch hints');
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'video/lessons/manifest.json'), 'utf8'));
  check(Array.isArray(shipped.clips) && fs.existsSync(path.join(ROOT, 'video/lessons/README.md')), 'www/video/lessons/ ships with its README and a manifest (the owner adds the clips)');
  check(fs.readdirSync(FIX).includes('make.sh') && !fs.readdirSync(path.join(ROOT, 'video/lessons')).some((f) => /\.(mp4|vtt|jpg)$/.test(f)), 'the stand-in clips live in tests/fixtures/ only, never in www/');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), shell = JSON.parse(/^const SHELL = (\[.*\]);$/m.exec(sw)[1]);
  check(!shell.some((f) => /^video\//.test(f)) && /\/\(media\|video\)\\\//.test(sw), 'the service worker never pre-caches video/ and keeps clips only in its media cache after a play');
  const doc = fs.readFileSync(path.join(REPO, 'docs/lesson-clips.md'), 'utf8'), arch = fs.readFileSync(path.join(REPO, 'docs/ARCHITECTURE.md'), 'utf8');
  check(/lessonClips/.test(doc) && /manifest\.json/.test(doc) && /Draft/.test(doc) && /lesson-clips/.test(arch), 'docs/lesson-clips.md and the ARCHITECTURE row');
  for (const l of ['en', 'de', 'cy']) {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${l}/strings-lessonclips.json`), 'utf8'));
    check(Object.keys(s).length === Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-lessonclips.json'), 'utf8'))).length, `strings-lessonclips.json in ${l} has every key`);
  }
  check(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-lessonclips.json'), 'utf8'))['lessonclips.badge_vet'] === 'Draft – not yet reviewed by a vet', 'the badge wording is in the content file');

  /* ---------- 1. The flag off: nothing loads, the cards are unchanged ---------- */
  let p = await mk({ config: OFF });
  await p.goto(URL); await lessonCard(p, 1); await settle(p);
  check(videoReqs(p).length === 0, 'flag off: no request to /video/', videoReqs(p));
  check(!p.reqs.some((u) => /lessonclips/.test(u)), 'flag off: the module and its wording are never fetched');
  check(await p.locator('#dcard .lclip, #dcard video').count() === 0 && await p.evaluate(() => !document.getElementById('lclip-style')), 'flag off: the first card has no clip, button or style');
  const offCard = await p.innerText('#dcard');
  await p.context().close();

  /* ---------- 2. The flag on: nothing under /video/ until a lesson opens ---------- */
  p = await mk();
  await p.goto(URL); await p.waitForSelector('#view'); await settle(p);
  check(videoReqs(p).length === 0, 'flag on, the Road: no request to /video/', videoReqs(p));
  const lcAt = p.reqs.findIndex((u) => /features\/lessonclips\/index\.js/.test(u));
  check(lcAt >= 0, 'flag on: the module loads (after the Road)');
  await p.evaluate(() => TR.go('learn')); await settle(p);
  check(videoReqs(p).length === 0, 'the lesson list: still nothing under /video/');
  await spy(p);
  await p.click('button[data-lesson="1"]'); await p.waitForSelector('#dcard .lclip');

  /* ---------- 3. The poster button and the badge ---------- */
  const btn = p.locator('#dcard .lclip-play');
  check(await btn.count() === 1 && /^Watch: about 5 seconds$/.test((await btn.innerText()).trim()), 'the first card has the poster button "Watch: about N seconds"', await btn.innerText().catch(() => ''));
  check((await p.innerText('#dcard .lclip-badge')).trim() === 'Draft – not yet reviewed by a vet', 'the visible draft badge next to it');
  check(await btn.evaluate((x) => x.tagName === 'BUTTON' && document.getElementById(x.getAttribute('aria-describedby')).textContent.includes('Draft')), 'the button is described by the badge');
  check(await p.$eval('#dcard .lclip-play img', (i) => i.getAttribute('alt') === '' && /video\/lessons\/puppy\/lesson-1\/poster\.jpg$/.test(i.src)), 'the poster comes from puppy/lesson-1/poster.jpg (decorative: the button says what it does)');
  check(p.reqs.some((u) => /\/video\/lessons\/manifest\.json/.test(u)) && clipReqs(p).length === 0, 'opening the lesson fetches the manifest and the poster, never the clip or captions', clipReqs(p));
  check(await p.locator('#dcard video').count() === 0, 'no player until Watch is pressed');
  check((await p.innerText('#dcard')).includes(offCard.split('\n').find((l) => l.length > 20) || ''), 'the card\'s own text is unchanged');
  await p.click('button[data-act="lnext"]'); await p.waitForSelector('#dcard');
  check(await p.locator('#dcard .lclip').count() === 0, 'only on the first card');
  await p.click('button[data-act="lprev"]'); await p.waitForSelector('#dcard .lclip');

  /* ---------- 4. Watch: on demand, captions on, native controls, plays ---------- */
  await p.click('#dcard .lclip-play');
  await p.waitForSelector('#dcard .lclip video');
  const v1 = await p.$eval('#dcard .lclip video', (v) => ({ controls: v.controls, autoplayAttr: v.hasAttribute('autoplay'), loop: v.loop, src: v.querySelector('source').getAttribute('src'),
    type: v.querySelector('source').type, track: !!v.querySelector('track[kind="captions"][default][src$="captions.vtt"]'), focused: document.activeElement === v, label: v.getAttribute('aria-label') }));
  check(v1.controls && !v1.autoplayAttr && !v1.loop && /video\/lessons\/puppy\/lesson-1\/clip\.mp4$/.test(v1.src) && v1.type === 'video/mp4', 'a native player with the MP4, no autoplay attribute, no loop', v1);
  check(v1.track, 'with its WebVTT captions track, on by default');
  check(v1.focused && /^Lesson clip: /.test(v1.label), 'focus moves to the player, which is named after the lesson', v1);
  await until(p, () => { const v = document.querySelector('#dcard .lclip video'); return v && [...v.textTracks].some((t) => t.mode === 'showing'); });
  check(await p.$eval('#dcard .lclip video', (v) => [...v.textTracks].every((t) => t.mode === 'showing')), 'the captions are showing');
  await until(p, () => { const v = document.querySelector('#dcard .lclip video'); return v && (v.currentTime > 0 || v.ended); }, undefined, 15000);
  check(clipReqs(p).some((u) => /clip\.mp4$/.test(u.split('?')[0])), 'the clip is fetched only now');
  check(await p.$eval('#dcard .lclip video', (v) => v.currentTime > 0 || v.ended), 'and it plays, because the person pressed Watch');
  check((await p.evaluate(() => window.__ev)).some(([n, pr]) => n === 'lesson_clip_play' && JSON.stringify(pr) === '{"course":"puppy","lesson":1}'), 'usage statistics: lesson_clip_play with the course and lesson only', await p.evaluate(() => window.__ev));
  await until(p, () => document.querySelector('#dcard .lclip video').ended, undefined, 15000);
  check((await p.evaluate(() => window.__ev)).some(([n, pr]) => n === 'lesson_clip_complete' && JSON.stringify(pr) === '{"course":"puppy","lesson":1}'), 'and lesson_clip_complete at the end');
  check((await p.evaluate(() => window.__ev)).filter(([n]) => n === 'lesson_clip_play').length === 1, 'one play event for one play');
  check(outside.length === 0, 'nothing went to another site (the events go only through the consent-gated sender)', outside);

  /* ---------- 5. The transcript ---------- */
  const txb = p.locator('#dcard [data-act="lctx"]');
  check(await txb.getAttribute('aria-expanded') === 'false' && await p.locator('#dcard .lclip-tx').isHidden(), 'the transcript is behind a button, closed');
  await txb.click();
  await until(p, () => /stand-in puppy clip/.test(document.querySelector('#dcard .lclip-tx').innerText));
  const tx = await p.innerText('#dcard .lclip-tx');
  check(await txb.getAttribute('aria-expanded') === 'true' && /Narrator: This is a stand-in puppy clip\./.test(tx) && /\[Quiet tone\] Only for tests & checks\./.test(tx) && !/-->|WEBVTT|NOTE|<v/.test(tx), 'it shows the caption text, speakers kept, timings and markup gone', tx);
  await txb.click();
  check(await p.locator('#dcard .lclip-tx').isHidden() && /Show the transcript/.test(await txb.innerText()), 'and hides it again');
  await p.context().close();

  /* ---------- 6. Keyboard only ---------- */
  p = await mk({ save: Object.assign({}, DONE, { media: { rate: 1.5, pos: {}, cur: '', tx: false } }) });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
  await p.focus('#dcard .lclip-play');
  check(await p.evaluate(() => document.activeElement.classList.contains('lclip-play')), 'the Watch button takes focus');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#dcard .lclip video');
  check(await p.evaluate(() => document.activeElement && document.activeElement.tagName === 'VIDEO'), 'Enter opens the player and puts focus on it');
  const cardText = await p.innerText('#dcard .kicker');
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowLeft');
  check(await p.locator('#dcard .lclip video').count() === 1 && await p.innerText('#dcard .kicker') === cardText, 'arrow keys on the player stay with the player (the card does not move)');
  check(await p.$eval('#dcard .lclip video', (v) => v.playbackRate === 1.5 && v.defaultPlaybackRate === 1.5), 'the speed chosen for Listen is used');
  await p.focus('#dcard [data-act="lctx"]'); await p.keyboard.press('Space');
  await until(p, () => !document.querySelector('#dcard .lclip-tx').hidden);
  check(await p.$eval('#dcard .lclip-tx', (n) => n.tabIndex === 0 && n.getAttribute('role') === 'region' && !!n.getAttribute('aria-label')), 'Space opens the transcript, a focusable named region');
  await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('ArrowRight');
  await p.waitForSelector('#dcard'); check(await p.locator('#dcard .lclip').count() === 0, 'away from the player, the arrow keys still move the cards');
  await p.context().close();

  /* ---------- 7. Reduced motion: loads, never plays by itself ---------- */
  p = await mk({ reducedMotion: 'reduce' });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
  await p.click('#dcard .lclip-play'); await p.waitForSelector('#dcard .lclip video');
  await p.waitForTimeout(600);
  check(await p.$eval('#dcard .lclip video', (v) => v.paused && v.currentTime === 0 && !v.autoplay), 'reduced motion: Watch shows the player, which waits for play');
  check(/Press play when you want to watch it/.test(await p.innerText('#dcard .lclip')), 'and says so');
  await p.context().close();
  /* the captions setting for lesson videos (the hub's Me setting) switched off on this device */
  p = await mk({ init: () => { try { localStorage.setItem('trialrun.video.v1', '{"captions":false}'); } catch (e) { /* about:blank */ } } });
  await p.goto(URL); await lessonCard(p, 1); await p.click('#dcard .lclip-play'); await p.waitForSelector('#dcard .lclip video');
  check(await p.$eval('#dcard .lclip video', (v) => !v.querySelector('track[default]') && [...v.textTracks].every((t) => t.mode === 'disabled')), 'with captions switched off for lesson videos, the track is there but off');
  await p.context().close();

  /* ---------- 8. 320 px, light and dark ---------- */
  for (const colorScheme of ['light', 'dark']) {
    p = await mk({ width: 320, height: 760, colorScheme });
    await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
    await p.waitForFunction(() => { const i = document.querySelector('#dcard .lclip-play img'); return i && (i.complete || i.hidden); });
    check(!(await overflow(p)), `320 px ${colorScheme}: the card with the button and badge fits`);
    const look = await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.lclip-badge span')), r = document.querySelector('.lclip-play').getBoundingClientRect(); return { fg: s.color, bg: s.backgroundColor, h: r.height, w: r.width }; });
    check(look.fg !== look.bg && look.h >= 44 && look.w <= 320, `320 px ${colorScheme}: the badge has its own colours and the button is a large target`, look);
    await shot(p, `card-320-${colorScheme}.png`);
    await p.click('#dcard .lclip-play'); await p.waitForSelector('#dcard .lclip video');
    await p.click('#dcard [data-act="lctx"]'); await until(p, () => /stand-in/.test(document.querySelector('#dcard .lclip-tx').innerText));
    check(!(await overflow(p)), `320 px ${colorScheme}: the player and transcript fit`);
    await shot(p, `player-320-${colorScheme}.png`);
    await p.context().close();
  }

  /* ---------- 9. German and Welsh: nothing without a clip in that language ---------- */
  for (const [loc, l] of [['de-DE', 'de'], ['cy-GB', 'cy']]) {
    p = await mk({ config: cfg({ lessonClips: true, locales: ['en', 'de', 'cy'] }), save: Object.assign({}, DONE, { locale: l }), locale: loc });
    await p.goto(URL); await lessonCard(p, 1); await settle(p);
    check(await p.locator('#dcard .lclip, #dcard video').count() === 0 && clipReqs(p).length === 0 && !p.reqs.some((u) => /poster\.jpg/.test(u)), `${l}: no English draft clip, nothing of it fetched`);
    await p.context().close();
  }
  const withDe = { version: 1, clips: FIX_MANIFEST.clips.concat([{ course: 'puppy', lesson: 'lesson-1', lang: 'de', duration: 31, needs: 'vet', status: 'draft' }]) };
  p = await mk({ config: cfg({ lessonClips: true, locales: ['en', 'de', 'cy'] }), save: Object.assign({}, DONE, { locale: 'de' }), locale: 'de-DE', manifest: withDe });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
  check(/^Ansehen: etwa 30 Sekunden$/.test((await p.innerText('#dcard .lclip-play')).trim()) && /^Entwurf – noch nicht/.test(await p.innerText('#dcard .lclip-badge')), 'German with a German clip: its own button and badge');
  await p.click('#dcard .lclip-play'); await p.waitForSelector('#dcard .lclip video');
  check(await p.$eval('#dcard .lclip video', (v) => /puppy\/lesson-1\/de\/clip\.mp4$/.test(v.querySelector('source').src) && v.querySelector('track').srclang === 'de' && v.querySelector('track').label === 'Deutsch'), 'from the lesson\'s de/ folder, with German captions');
  await p.context().close();

  /* ---------- 10. The kitten course; the rescue course; launch mode; review mode ---------- */
  p = await mk({ config: cfg({ lessonClips: true, cats: true }), save: CAT });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
  check(/Draft – not yet reviewed by a vet or a behaviourist/.test(await p.innerText('#dcard .lclip-badge')) && await p.$eval('#dcard .lclip-play img', (i) => /video\/lessons\/kitten\/lesson-1\/poster\.jpg$/.test(i.src)), 'the kitten course: its own clip, needing both reviewers');
  await spy(p);
  await p.click('#dcard .lclip-play'); await until(p, () => (window.__ev || []).length > 0, undefined, 15000);
  check((await p.evaluate(() => window.__ev)).some(([n, pr]) => n === 'lesson_clip_play' && pr.course === 'kitten' && pr.lesson === 1), 'and its events say kitten');
  await lessonCard(p, 2); await settle(p);
  check(await p.locator('#dcard .lclip').count() === 0, 'a lesson with no clip shows nothing');
  await p.context().close();
  p = await mk({ save: DONE });
  await p.goto(URL); await lessonCard(p, 2); await settle(p);
  check(await p.locator('#dcard .lclip').count() === 0, 'an entry that is not a draft (withdrawn) is not shown');
  await p.context().close();
  p = await mk({ config: cfg({ lessonClips: true, rescue: true }), save: Object.assign({}, DONE, { track: 'rescue' }) });
  await p.goto(URL); await lessonCard(p, 1); await settle(p);
  check(await p.locator('#dcard .lclip').count() === 0, 'the rescue course gets none of the puppy course\'s clips');
  await p.context().close();
  p = await mk({ config: cfg({ lessonClips: true }, { launchMode: true }) });
  await p.goto(URL); await lessonCard(p, 1); await settle(p);
  check(await p.locator('#dcard .lclip').count() === 0, 'launch mode: no draft clip (unreviewed content stays out)');
  await p.context().close();
  p = await mk({ config: cfg({ lessonClips: true, reviewMode: true }) });
  await p.goto(URL + '?review=1'); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
  check(/Review: clip puppy\/lesson-1 \(en\)/.test(await p.innerText('#dcard .lclip')), 'review mode: the draft clip is shown and named, for reviewers\' notes');
  await p.context().close();

  /* ---------- 11. An approved hub clip for the card wins ---------- */
  const HUBCFG = (flags) => cfg(Object.assign({ lessonClips: true, videoHub: true }, flags), { supabaseUrl: SUPA, supabaseAnonKey: 'anon' });
  p = await mk({ config: HUBCFG({}), hub: { card: 'l1-c1' } });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .vhub video');
  await settle(p); await p.waitForTimeout(300);
  check(await p.locator('#dcard .lclip').count() === 0 && await p.locator('#dcard video').count() === 1, 'an approved micro-video hub clip on the first card: the draft is not drawn');
  check(!p.reqs.some((u) => /video\/lessons\/puppy\/lesson-1\/(clip|captions)/.test(u)), 'and the draft\'s clip is never fetched');
  await p.context().close();
  p = await mk({ config: HUBCFG({}), hub: { card: 'l1-c2' } });
  await p.goto(URL); await lessonCard(p, 1); await p.waitForSelector('#dcard .lclip-play');
  check(await p.locator('#dcard .vhub').count() === 0, 'a hub clip on another card leaves the draft on the first');
  const at = await p.evaluate(() => TR.deck(1).findIndex((c) => c.id === 'l1-c2'));
  for (let i = 0; i < at; i++) await p.click('button[data-act="lnext"]');
  await p.waitForSelector('#dcard .vhub video');
  check(await p.locator('#dcard .lclip').count() === 0, 'and the hub clip shows on its own card');
  await p.context().close();

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('lesson clips: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
