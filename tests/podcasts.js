/* Podcasts and panels (features/podcasts, behind the podcasts flag, which ships OFF; docs/podcasts.md).
   The episodes are the test fixture (tests/fixtures/podcasts: made up, not real recordings), served in place of the
   shipped podcasts.json, which is empty; the audio is five minutes of silence made here.
   1. Flag off: nothing new is fetched (no module, content or wording), no view, nothing kept on the phone, Learn is as
      before, #listen and #episode= lead where they did; the same with the fixture's episodes on the server.
   2. Flag on with the shipped content: no Listen card in Learn, #listen says there are no episodes yet, no feed link.
   3. Flag on with the fixture: only approved, ready episodes (not the draft, not the approved one without a
      transcript, which the console names); the Learn card; opening an episode moves focus to it; who is speaking,
      their role and declared interests; the lessons it goes with open the lesson and pause the audio.
   4. The player: play and pause, back 15 s and forward 30 s, the position slider and its spoken value, chapters (and
      the current one marked), speed 0.75 to 2x, the sleep timer (minutes and end of chapter), the position kept on the
      phone only (never in the synced save) and picked up after a reload.
   5. Keyboard shortcuts in the player only, never while typing; the Media Session API's metadata and buttons.
   6. The transcript: WebVTT with times (a time plays from there), follow-along marks the line playing, search ignores
      case and accents and says how many matched; a plain text transcript by paragraph, without times.
   7. Review mode shows the draft, marked; the feed link only with podcastFeed; the fixture's feed parses as XML in the
      browser with the right namespaces.
   8. 320 px light and dark, reduced motion: no sideways scroll, one h1; German and Welsh wording; no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/podcasts.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), FX = path.join(__dirname, 'fixtures', 'podcasts');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
/* Five minutes of silence, 8 kHz, 8-bit mono: made here, never a file in the repository. */
function wav(sec, rate = 8000) {
  const n = sec * rate, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
const AUDIO = wav(300);
const server = http.createServer((req, res) => {
  /* the made-up audio, with byte ranges as a real server sends them (seeking needs them) */
  if (req.url.split('?')[0] === '/media/podcasts/example-test-only.wav') {
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (!m) { res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': AUDIO.length, 'Accept-Ranges': 'bytes' }); return res.end(AUDIO); }
    const a = m[1] ? +m[1] : AUDIO.length - +m[2], z = m[1] && m[2] ? Math.min(+m[2], AUDIO.length - 1) : AUDIO.length - 1;
    res.writeHead(206, { 'Content-Type': 'audio/wav', 'Content-Length': z - a + 1, 'Content-Range': `bytes ${a}-${z}/${AUDIO.length}`, 'Accept-Ranges': 'bytes' }); return res.end(AUDIO.subarray(a, z + 1));
  }
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'learn', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const FIXTURE = fs.readFileSync(path.join(FX, 'podcasts-example.json'));
const EXPECTED_WARN = /episode "example-no-transcript" is approved but not shown/;

(async () => {
  await new Promise((r) => server.listen(+process.env.PODCASTS_PORT || 0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const settle = (p, ms = 150) => p.waitForTimeout(ms);

  const mk = async ({ flags = { podcasts: true }, config = {}, fixture = true, viewport = { width: 390, height: 844 }, reducedMotion = 'no-preference', colorScheme = 'light', save = SAVE, hash = '#learn', query = '', locale = 'en-GB' } = {}) => {
    const ctx = await b.newContext({ viewport, timezoneId: 'Europe/London', locale, reducedMotion, colorScheme, serviceWorkers: 'block' });
    await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* Record the Media Session buttons the app sets (the browser does not list them). */
    await ctx.addInitScript(() => { window.__ms = {}; try { const o = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession); navigator.mediaSession.setActionHandler = (k, fn) => { window.__ms[k] = fn; return o(k, fn); }; } catch (e) { /* no Media Session */ } });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    if (fixture) await ctx.route('**/content/en/podcasts.json', (r) => r.fulfill({ contentType: 'application/json', body: FIXTURE }));
    await ctx.route('**/media/podcasts/example-test-only.vtt', (r) => r.fulfill({ contentType: 'text/vtt', body: fs.readFileSync(path.join(FX, 'example-test-only.vtt')) }));
    await ctx.route('**/media/podcasts/example-plain-test-only.txt', (r) => r.fulfill({ contentType: 'text/plain', body: fs.readFileSync(path.join(FX, 'example-plain-test-only.txt')) }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.asked = []; p.warned = [];
    p.on('request', (r) => p.asked.push(r.url()));
    p.on('console', (m) => {
      if (m.type() !== 'error' && m.type() !== 'warning') return;
      if (/Service Worker registration blocked|fonts|net::/.test(m.text())) return;
      if (EXPECTED_WARN.test(m.text())) { p.warned.push(m.text()); return; }
      p.log.push(m.type() + ': ' + m.text());
    });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    await p.goto(URL + query + hash);
    return { ctx, p };
  };
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  const A = (p) => p.evaluate(() => { const a = document.getElementById('pc-audio'); return a ? { paused: a.paused, t: a.currentTime, rate: a.playbackRate, src: a.getAttribute('src') } : null; });
  const waitT = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true, () => false);
  const playing = (p) => waitT(p, () => { const a = document.getElementById('pc-audio'); return a && !a.paused && a.currentTime > 0.2; });
  const openEpisode = async (p, id) => { await p.click(`[data-pc-ep="${id}"]`); await p.waitForSelector('#pc-player'); await settle(p, 100); };
  const sideways = (p) => p.evaluate(() => { const v = document.getElementById('view'); return [document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, v.scrollWidth > v.clientWidth + 1]; });

  /* ---------- 1. Flag off ---------- */
  for (const fixture of [false, true]) {
    const { ctx, p } = await mk({ flags: {}, fixture });
    const tag = fixture ? ' (the fixture on the server)' : '';
    await p.waitForSelector('#view h1');
    check(!p.asked.some((u) => /features\/podcasts\/|podcasts\.json|strings-podcasts\.json/.test(u)), 'flag off: no podcasts module, content or wording is fetched' + tag, p.asked.filter((u) => /podcast/.test(u)));
    const r = await p.evaluate(() => ({ view: !!TR.VIEWS.listen, card: !!document.getElementById('pc-listen'), old: !!document.getElementById('listen'), style: !!document.getElementById('pc-style'), audio: !!document.getElementById('pc-audio'), kept: localStorage.getItem('trialrun.podcasts.v1'), ext: TR.listenExt && TR.listenExt.html }));
    check(!r.view && !r.card && !r.old && !r.style && !r.audio && r.kept === null && !r.ext, 'flag off: no Listen view, card, styles, audio element, hook or stored data' + tag, r);
    await p.evaluate(() => { location.hash = '#listen'; }); await settle(p, 300);
    check(await p.evaluate(() => TR.S.view !== 'listen' && !document.getElementById('pc-h')), 'flag off: #listen is an unknown screen, as before' + tag);
    await p.goto(URL + '#episode=example-panel'); await settle(p);
    check(await p.evaluate(() => TR.S.view !== 'listen' && !document.getElementById('pc-audio')), 'flag off: #episode= links do nothing new' + tag);
    check(!JSON.stringify(await p.evaluate(() => localStorage.getItem('trialrun.v1'))).includes('podcast'), 'flag off: nothing about podcasts in the save' + tag);
    noErrors(p, 'flag off' + tag);
    await ctx.close();
  }

  /* ---------- 2. Flag on, the shipped (empty) content ---------- */
  {
    const { ctx, p } = await mk({ fixture: false });
    await p.waitForSelector('#view h1');
    check(p.asked.some((u) => /content\/en\/podcasts\.json/.test(u)) && p.asked.some((u) => /strings-podcasts\.json/.test(u)), 'flag on: the episodes and wording are loaded');
    check(await p.evaluate(() => !document.getElementById('pc-listen') && !document.getElementById('listen')), 'flag on, no approved episode: no Listen card in Learn');
    await p.goto(URL + '#listen'); await p.waitForSelector('#pc-h');
    const r = await p.evaluate(() => ({ h1: document.querySelectorAll('#view h1').length, title: document.querySelector('#view h1').textContent, text: document.getElementById('view').textContent, feed: !!document.querySelector('a[href="podcast/feed.xml"]') }));
    check(r.h1 === 1 && r.title === 'Listen' && /No episodes yet/.test(r.text) && !r.feed, '#listen with no episodes: one h1, "No episodes yet", no feed link', r);
    noErrors(p, 'flag on, shipped content');
    await ctx.close();
  }

  /* ---------- 3 to 6. Flag on, the fixture ---------- */
  {
    const { ctx, p } = await mk();
    await p.waitForSelector('#pc-listen');
    check(p.warned.length === 1, 'the approved episode without a transcript is named in the console and left out', p.warned);
    const card = await p.evaluate(() => ({ eps: [...document.querySelectorAll('#pc-listen [data-pc-ep]')].map((b) => b.dataset.pcEp), text: document.querySelector('#pc-listen').textContent, h: document.querySelector('#pc-listen h3').textContent }));
    check(JSON.stringify(card.eps) === '["example-panel","example-plain"]' && card.h === 'Listen' && /2 episodes, each with a full transcript/.test(card.text), 'Learn: the Listen card lists the approved, ready episodes, newest first (not the draft or the one without a transcript)', card);
    check(await p.evaluate(() => !document.getElementById('listen')), 'the old Listen card is replaced, not doubled');
    await openEpisode(p, 'example-panel');
    await settle(p, 100);
    const o = await p.evaluate(() => ({ view: TR.S.view, hash: location.hash, focus: document.activeElement && document.activeElement.id, h1: document.querySelectorAll('#view h1').length, title: document.querySelector('#pc-now-h').textContent }));
    check(o.view === 'listen' && o.hash === '#listen' && o.focus === 'pc-now-h' && o.h1 === 1 && /Example panel/.test(o.title), 'opening an episode goes to Listen, focus on the episode heading', o);
    const g = await p.evaluate(() => [...document.querySelectorAll('.pc-guests li')].map((l) => l.textContent));
    check(g.length === 3 && /Example Vet, Vet \(example\)\. Declared interests: none declared\./.test(g[1]) && /Declared interests: Example declared interest: paid talks/.test(g[2]), 'who is speaking: name, role and declared interests (none declared, or what they declared)', g);
    const list = await p.evaluate(() => [...document.querySelectorAll('.pc-eps [data-pc-ep]')].map((b) => b.dataset.pcEp + ':' + b.getAttribute('aria-current')));
    check(JSON.stringify(list) === '["example-panel:true","example-plain:null"]', 'the episode list marks the one open (aria-current)', list);

    /* 4. the player */
    check(await p.evaluate(() => document.getElementById('pc-audio').paused && document.getElementById('pc-play').textContent === 'Play'), 'nothing plays until Play is pressed');
    await p.click('#pc-play');
    check(await playing(p), 'Play starts the episode');
    check(await p.evaluate(() => document.getElementById('pc-play').textContent === 'Pause'), 'the button then says Pause');
    let t0 = (await A(p)).t;
    await p.click('[data-pc="fwd"]'); await settle(p, 200);
    let t1 = (await A(p)).t;
    check(t1 - t0 >= 29 && t1 - t0 < 33, 'Forward 30 s', [t0, t1]);
    await p.click('[data-pc="back"]'); await settle(p, 200);
    const t2 = (await A(p)).t;
    check(t1 - t2 >= 13 && t1 - t2 < 16, 'Back 15 s', [t1, t2]);
    await p.click('[data-pc-ch="2"]'); await settle(p, 300);
    const ch = await p.evaluate(() => ({ t: document.getElementById('pc-audio').currentTime, cur: [...document.querySelectorAll('#pc-chaps .pc-ch')].map((b) => b.getAttribute('aria-current')) }));
    check(ch.t >= 150 && ch.t < 153 && JSON.stringify(ch.cur) === '[null,null,"true",null]', 'a chapter plays from its start and is marked as the current one', ch);
    const sl = await p.evaluate(() => { const s = document.getElementById('pc-seek'); return { max: s.max, text: s.getAttribute('aria-valuetext'), label: s.labels[0].textContent }; });
    check(sl.max === '300' && /^2:3\d of 5:00$/.test(sl.text) && sl.label === 'Position', 'the position slider: labelled, spoken as "2:30 of 5:00"', sl);
    await p.focus('#pc-seek'); await p.keyboard.press('End'); await settle(p, 300);
    check((await A(p)).t > 295, 'the slider moves the position (End: the end)');
    await p.fill('#pc-q', ''); /* a no-op, so the a11y hook looks at the screen with the player open */
    await p.click('[data-pc-ch="0"]'); await settle(p, 200);
    const rates = await p.evaluate(() => [...document.querySelectorAll('#pc-rate option')].map((o) => o.value + '=' + o.textContent));
    check(JSON.stringify(rates) === '["0.75=0.75×","1=1×","1.25=1.25×","1.5=1.5×","1.75=1.75×","2=2×"]', 'speeds 0.75× to 2×', rates);
    await p.selectOption('#pc-rate', '1.5');
    check((await A(p)).rate === 1.5, 'choosing 1.5× plays at 1.5×');
    await p.selectOption('#pc-rate', '2');
    /* the sleep timer */
    await p.selectOption('#pc-sleep', '15');
    const left = await p.evaluate(() => document.getElementById('pc-sleep-left').textContent);
    check(/^Pauses in 1[45]:\d\d$/.test(left), 'sleep timer: "Pauses in 15:00"', left);
    check(await p.evaluate(() => TR.podcastSleepCheck(Date.now() + 60e3) === false && !document.getElementById('pc-audio').paused), 'sleep timer: still playing a minute in');
    check(await p.evaluate(() => TR.podcastSleepCheck(Date.now() + 15 * 60e3 + 1000) === true && document.getElementById('pc-audio').paused && document.getElementById('pc-sleep').value === 'off'), 'sleep timer: paused after 15 minutes, and then off');
    await p.click('[data-pc-ch="1"]'); await settle(p, 100);
    await p.evaluate(() => { TR.seekTo(146); });
    await p.selectOption('#pc-sleep', 'chapter');
    if ((await A(p)).paused) await p.click('#pc-play');
    check(await waitT(p, () => document.getElementById('pc-audio').paused), 'sleep timer "End of this chapter": pauses when the chapter ends');
    const tEnd = (await A(p)).t;
    check(tEnd >= 149.5 && tEnd < 153, 'it paused where the chapter ends (2:30)', tEnd);
    /* resume, on the phone only */
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.podcasts.v1')));
    check(kept && kept.cur === 'example-panel' && kept.pos['example-panel'] >= 148 && kept.rate === 2, 'the position, the episode and the speed are kept on the phone', kept);
    check(!/podcast|example-panel/.test(await p.evaluate(() => localStorage.getItem('trialrun.v1'))), 'nothing about listening is in the synced save (trialrun.v1)');
    await p.reload(); await p.waitForSelector('#view h1');
    await p.goto(URL + '#learn'); await p.waitForSelector('#pc-listen');
    const carry = await p.evaluate(() => document.querySelector('#pc-listen [data-pc-ep="example-panel"]').textContent);
    check(/^Carry on from 2:(2|3)\d$/.test(carry), 'after a reload, Learn offers "Carry on from" where it stopped', carry);
    await openEpisode(p, 'example-panel');
    await p.click('#pc-play'); check(await playing(p), 'Carry on plays');
    const back = await A(p);
    check(back.t >= 148 && back.rate === 2, 'it carries on from the kept position at the kept speed', back);

    /* 5. keyboard and Media Session */
    await p.focus('#pc-play');
    await p.keyboard.press('k'); await settle(p, 150);
    check((await A(p)).paused, 'K pauses (focus in the player)');
    let k0 = (await A(p)).t; await p.keyboard.press('l'); await settle(p, 150);
    check((await A(p)).t - k0 >= 29, 'L: forward 30 s');
    k0 = (await A(p)).t; await p.keyboard.press('j'); await settle(p, 150);
    check(k0 - (await A(p)).t >= 14, 'J: back 15 s');
    await p.keyboard.press('n'); await settle(p, 150);
    check(Math.abs((await A(p)).t - 240) < 1, 'N: the next chapter', (await A(p)).t);
    await p.keyboard.press('p'); await settle(p, 150);
    check(Math.abs((await A(p)).t - 150) < 1, 'P at the start of a chapter: the chapter before', (await A(p)).t);
    await p.keyboard.press('Shift+Comma'); await settle(p, 100);
    check((await A(p)).rate === 1.75 && await p.evaluate(() => document.getElementById('pc-rate').value === '1.75'), '< slower (and the speed list follows)');
    await p.keyboard.press('Shift+Period'); await settle(p, 100);
    check((await A(p)).rate === 2, '> faster');
    await p.focus('#pc-q'); await p.keyboard.type('k'); await settle(p, 100);
    check((await A(p)).paused && await p.evaluate(() => document.getElementById('pc-q').value === 'k'), 'typing in the transcript search never triggers a shortcut');
    await p.fill('#pc-q', '');
    const keysList = await p.evaluate(() => [...document.querySelectorAll('.pc-keys li')].map((l) => l.textContent));
    check(keysList.length === 7 && keysList[0] === 'K Play or pause', 'the shortcuts are listed in the player', keysList);
    const ms = await p.evaluate(() => ({ title: navigator.mediaSession.metadata && navigator.mediaSession.metadata.title, artist: navigator.mediaSession.metadata && navigator.mediaSession.metadata.artist, album: navigator.mediaSession.metadata && navigator.mediaSession.metadata.album, keys: Object.keys(window.__ms).sort() }));
    check(/Example panel/.test(ms.title) && /Example Vet/.test(ms.artist) && ms.album === 'Pawprentice: the podcast' && ['nexttrack', 'pause', 'play', 'previoustrack', 'seekbackward', 'seekforward', 'seekto'].every((k) => ms.keys.includes(k)), 'Media Session: title, speakers, the show, and the play, pause, seek and chapter buttons', ms);
    k0 = (await A(p)).t;
    await p.evaluate(() => window.__ms.seekbackward({ action: 'seekbackward' })); await settle(p, 100);
    check(k0 - (await A(p)).t >= 14, 'Media Session: the lock screen back button goes back 15 s');
    await p.evaluate(() => window.__ms.play({ action: 'play' }));
    check(await playing(p), 'Media Session: play');
    await p.evaluate(() => window.__ms.pause({ action: 'pause' })); await settle(p, 100);
    check((await A(p)).paused, 'Media Session: pause');

    /* 6. the transcript */
    const tx = await p.evaluate(() => ({ cues: document.querySelectorAll('#pc-cues .pc-cue').length, times: document.querySelectorAll('#pc-cues .pc-at').length, lang: document.getElementById('pc-cues').lang, first: document.querySelector('#pc-cues .pc-at').getAttribute('aria-label'), who: document.querySelector('#pc-cues .pc-who').textContent, label: document.getElementById('pc-q').labels[0].textContent.trim() }));
    check(tx.cues === 8 && tx.times === 8 && tx.lang === 'en' && tx.first === 'Play from 0:00' && tx.who === 'Example Host:' && /^Search the transcript/.test(tx.label), 'the transcript beside the player: every line with its time and speaker, in the episode\'s language, labelled search', tx);
    await p.click('.pc-cue[data-cue="5"] .pc-at'); await settle(p, 300);
    const at = await p.evaluate(() => ({ t: document.getElementById('pc-audio').currentTime, on: document.querySelector('.pc-cue.pc-on') && document.querySelector('.pc-cue.pc-on').dataset.cue, cur: document.querySelector('.pc-cue[aria-current="true"]') && document.querySelector('.pc-cue[aria-current="true"]').dataset.cue }));
    check(at.t >= 150 && at.t < 153 && at.on === '5' && at.cur === '5', 'a line\'s time plays from there, and follow-along marks the line playing', at);
    await p.evaluate(() => { const a = document.getElementById('pc-audio'); a.pause(); a.currentTime = 200; }); await settle(p, 300);
    check(await p.evaluate(() => document.querySelector('.pc-cue.pc-on').dataset.cue === '6'), 'follow-along moves with the audio');
    await p.fill('#pc-q', 'CRATE'); await settle(p, 100);
    const s1 = await p.evaluate(() => ({ n: document.getElementById('pc-q-n').textContent, role: document.getElementById('pc-q-n').getAttribute('role'), cues: [...document.querySelectorAll('#pc-cues .pc-cue')].map((c) => c.dataset.cue), marks: [...document.querySelectorAll('#pc-cues mark')].map((m) => m.textContent) }));
    check(s1.n === '2 matches' && s1.role === 'status' && JSON.stringify(s1.cues) === '["5","6"]' && JSON.stringify(s1.marks) === '["crate","crate","crate"]', 'search: the matching lines, the words marked, "2 matches" said politely', s1);
    await p.fill('#pc-q', 'cafe'); await settle(p, 100);
    check(await p.evaluate(() => document.getElementById('pc-q-n').textContent === '1 match' && document.querySelector('#pc-cues mark').textContent === 'Café'), 'search ignores accents (cafe finds Café)');
    await p.fill('#pc-q', 'zzzz'); await settle(p, 100);
    check(await p.evaluate(() => document.getElementById('pc-q-n').textContent === 'No matches' && !document.querySelector('#pc-cues .pc-cue')), 'no match: "No matches"');
    await p.fill('#pc-q', ''); await settle(p, 100);
    check(await p.evaluate(() => document.querySelectorAll('#pc-cues .pc-cue').length === 8 && document.getElementById('pc-q-n').textContent === ''), 'clearing the search shows every line again');
    await p.uncheck('#pc-follow');
    check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.podcasts.v1')).follow === false), 'follow-along can be switched off, and that is kept');
    await p.check('#pc-follow');
    /* the lessons it goes with */
    const topics = await p.evaluate(() => [...document.querySelectorAll('#pc-player [data-lesson]')].map((b) => b.dataset.lesson + ':' + b.textContent));
    check(topics.length === 2 && /^5:Lesson 5: /.test(topics[0]) && /^9:Lesson 9: /.test(topics[1]), 'the lessons it goes with, by name', topics);
    await p.click('#pc-play'); check(await playing(p), 'playing again');
    await p.click('#pc-player [data-lesson="5"]'); await settle(p, 200);
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 5 && document.getElementById('pc-audio').paused), 'a lesson link opens that lesson and pauses the episode (its place is kept)');
    /* the plain text episode */
    await p.goto(URL + '#episode=example-plain'); await p.waitForSelector('#pc-player');
    await p.waitForFunction(() => document.querySelectorAll('#pc-cues .pc-cue').length === 3);
    const pl = await p.evaluate(() => ({ title: document.getElementById('pc-now-h').textContent, times: document.querySelectorAll('#pc-cues .pc-at').length, follow: document.getElementById('pc-follow-row').hidden, region: [document.getElementById('pc-cues').getAttribute('role'), document.getElementById('pc-cues').tabIndex], chapters: !!document.getElementById('pc-chaps'), sleep: [...document.querySelectorAll('#pc-sleep option')].map((o) => o.value) }));
    check(/plain transcript/.test(pl.title) && pl.times === 0 && pl.follow && pl.region[0] === 'region' && pl.region[1] === 0 && !pl.chapters && !pl.sleep.includes('chapter'), '#episode= opens an episode; a plain text transcript is by paragraph, without times or follow-along, and its box can be reached by keyboard; no chapters, no "end of chapter" timer', pl);
    await p.fill('#pc-q', 'first week'); await settle(p, 100);
    check(await p.evaluate(() => document.getElementById('pc-q-n').textContent === '1 match'), 'a plain transcript can be searched too');
    noErrors(p, 'Listen with the fixture');
    await ctx.close();
  }

  /* ---------- 7. Review mode, the feed link, the feed itself ---------- */
  {
    const { ctx, p } = await mk({ flags: { podcasts: true, reviewMode: true }, query: '?review=1', hash: '#listen', config: { podcastFeed: true } });
    await p.waitForSelector('#pc-h');
    const r = await p.evaluate(() => ({ eps: [...document.querySelectorAll('.pc-eps [data-pc-ep]')].map((b) => b.dataset.pcEp), chip: [...document.querySelectorAll('.pc-eps .chip.warn')].map((c) => c.textContent), feed: document.querySelector('a[href="podcast/feed.xml"]') && document.querySelector('a[href="podcast/feed.xml"]').textContent }));
    check(JSON.stringify(r.eps) === '["example-draft","example-panel","example-plain"]' && JSON.stringify(r.chip) === '["Draft: not published"]', 'review mode: the draft shows too, marked "Draft: not published" (never the one without a transcript)', r);
    check(r.feed === 'Subscribe in a podcast app (RSS feed)', 'with podcastFeed: the Subscribe link to the RSS feed', r.feed);
    noErrors(p, 'review mode');
    await ctx.close();
    /* the fixture's feed, built by the script, parsed by the browser's own XML parser */
    const F = await import(path.join(__dirname, '..', 'scripts', 'podcast-feed.mjs'));
    const M = await F.loadModel(ROOT);
    const items = JSON.parse(FIXTURE).items.map((x) => Object.assign({}, x, { audio: Object.assign({}, x.audio, { bytes: AUDIO.length }) }));
    const eps = items.filter((x) => x.status === 'approved' && M.ready(x));
    const feed = F.buildFeed({ M, episodes: eps, strings: JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-podcasts.json'))), brand: JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'))), meta: JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/meta.json'))), www: ROOT });
    const { ctx: c2, p: p2 } = await mk({ flags: {} });
    const x = await p2.evaluate((xml) => {
      const d = new DOMParser().parseFromString(xml, 'application/xml');
      const IT = 'http://www.itunes.com/dtds/podcast-1.0.dtd', PC = 'https://podcastindex.org/namespace/1.0';
      return { err: !!d.querySelector('parsererror'), root: d.documentElement.nodeName, items: d.getElementsByTagName('item').length, dur: [...d.getElementsByTagNameNS(IT, 'duration')].map((n) => n.textContent), tx: [...d.getElementsByTagNameNS(PC, 'transcript')].map((n) => n.getAttribute('type')), chapters: d.getElementsByTagNameNS(PC, 'chapters').length, people: d.getElementsByTagNameNS(PC, 'person').length };
    }, feed.xml);
    check(!x.err && x.root === 'rss' && x.items === 2 && JSON.stringify(x.dur) === '["300","300"]' && JSON.stringify(x.tx) === '["text/vtt","text/plain"]' && x.chapters === 1 && x.people === 4, 'the feed parses in the browser as XML, with the iTunes and Podcasting 2.0 namespaces', x);
    check(F.validateFeed(feed.xml).length === 0, 'and passes the feed script\'s own validation');
    await c2.close();
  }

  /* ---------- 8. 320 px, dark, reduced motion, German, Welsh ---------- */
  for (const [colorScheme, reducedMotion] of [['light', 'no-preference'], ['dark', 'reduce']]) {
    const { ctx, p } = await mk({ viewport: { width: 320, height: 720 }, colorScheme, reducedMotion, hash: '#episode=example-panel' });
    await p.waitForSelector('#pc-player');
    await p.waitForFunction(() => document.querySelectorAll('#pc-cues .pc-cue').length === 8);
    const s = await sideways(p);
    check(!s[0] && !s[1], `320 px ${colorScheme}${reducedMotion === 'reduce' ? ', reduced motion' : ''}: nothing scrolls sideways`, s);
    const d = await p.evaluate(() => ({ h1: document.querySelectorAll('h1').length, bg: getComputedStyle(document.querySelector('.pc-cues')).backgroundColor, ink: getComputedStyle(document.querySelector('.pc-cue')).color, small: [...document.querySelectorAll('#pc-player button, #pc-player select, #pc-seek, .pc-at')].filter((n) => n.getClientRects().length && (n.getBoundingClientRect().height < 24 || n.getBoundingClientRect().width < 24)).map((n) => n.outerHTML.slice(0, 60)) }));
    check(d.h1 === 1 && d.small.length === 0, `320 px ${colorScheme}: one h1, every control at least 24 px`, d);
    if (colorScheme === 'dark') check(d.bg !== 'rgb(233, 238, 232)', 'dark mode: the transcript box follows the dark colours', d.bg);
    noErrors(p, '320 px ' + colorScheme);
    await ctx.close();
  }
  for (const [loc, title, spoken, play] of [['de', 'Hören', /Gesprochen auf Englisch/, 'Abspielen'], ['cy', 'Gwrando', /Yn Saesneg/, 'Chwarae']]) {
    const { ctx, p } = await mk({ flags: { podcasts: true, locales: ['en', loc] }, save: Object.assign({}, SAVE, { locale: loc }), hash: '#episode=example-panel', locale: loc });
    await p.waitForSelector('#pc-player');
    const r = await p.evaluate(() => ({ h1: document.querySelector('#view h1').textContent, text: document.getElementById('pc-player').textContent, play: document.getElementById('pc-play').textContent, lang: document.documentElement.lang, rate: document.querySelector('#pc-rate option').textContent }));
    check(r.h1 === title && spoken.test(r.text) && r.play === play && r.lang === loc, `${loc}: Listen in ${loc}, saying the audio is in English`, r);
    if (loc === 'de') check(r.rate === '0,75×', 'de: speeds written the German way (0,75×)', r.rate);
    noErrors(p, loc);
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('podcasts: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
