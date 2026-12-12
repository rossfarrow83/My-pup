/* Sound and haptics (soundEngine flag, off by default; docs/sound.md), in the browser, with stand-ins for the Web Audio
   API (a recording AudioContext) and navigator.vibrate. Nothing real is played.
   0. The rules on their own (cues.js): which puppy sounds a change in the simulation's view calls for, the rate limits,
      "Fewer sounds", quieter at night.
   1. Flag off (as shipped): no sound module or wording is fetched; Me has the old "Sound and vibration" row; the old
      fx() sounds and buzzes exactly as before with the setting on, and nothing with it off; the game's settings panel
      keeps its own Sound captions and Vibration switches.
   2. Flag on, setting off (the default): nothing is created, played or buzzed while playing the simulation and
      answering; captions only when chosen.
   3. Flag on, never autoplay: with the setting saved on, opening straight into a running simulation makes no
      AudioContext until the person taps; then the room sound starts.
   4. Flag on, setting on: interface sounds and gentle buzzes; the simulation's moments (toilet, alone, crying at night,
      a visitor, fireworks, play, drinking) give the right puppy sounds; edges, repeats and rate limits hold; "Fewer
      sounds"; quieter at night; the page hidden pauses everything; room sounds stop when the game is paused.
   5. Captions for puppy sounds: a setting, shown over the room ("[whining]"), with sound on or off; gone when switched
      off.
   6. Haptics: Automatic is off with reduced motion, On overrides it, Off is off; off with the setting off; the game's
      haptic() goes through the same rules; someone who had the game's own Vibration on starts with On.
   7. Settings in Me and in the game's settings panel: the switch, volumes per channel (kept on this phone), Fewer
      sounds, captions, vibration; keyboard; 320 px without sideways scrolling, light and dark.
   8. German: the wording is there, no missing keys.
   Run with: NODE_PATH=$(npm root -g) node tests/sound.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };

/* The stand-ins: an AudioContext that records what is made, and navigator.vibrate that records each pattern. */
const STUBS = () => {
  const R = window.__snd = { ctx: 0, osc: 0, src: 0, vib: [], suspend: 0, resume: 0 };
  class Param { constructor(v) { this.value = v || 0; } setValueAtTime(v) { this.value = v; return this; } linearRampToValueAtTime() { return this; } exponentialRampToValueAtTime() { return this; } setTargetAtTime(v) { this.value = v; return this; } }
  class Node { constructor(c) { this.context = c; } connect(n) { return n; } disconnect() {} }
  class Ctx {
    constructor() { R.ctx++; this.sampleRate = 8000; this.currentTime = 0; this.state = 'running'; this.destination = new Node(this); }
    createGain() { const n = new Node(this); n.gain = new Param(1); return n; }
    createOscillator() { R.osc++; const n = new Node(this); n.frequency = new Param(440); n.start = () => {}; n.stop = () => {}; return n; }
    createBiquadFilter() { const n = new Node(this); n.frequency = new Param(350); n.Q = new Param(1); return n; }
    createBufferSource() { R.src++; const n = new Node(this); n.start = () => {}; n.stop = () => {}; return n; }
    createBuffer(ch, len, sr) { const d = new Float32Array(len); return { length: len, sampleRate: sr, getChannelData: () => d }; }
    decodeAudioData() { return Promise.resolve({ duration: 1 }); }
    suspend() { R.suspend++; this.state = 'suspended'; return Promise.resolve(); }
    resume() { R.resume++; this.state = 'running'; return Promise.resolve(); }
  }
  window.AudioContext = Ctx; window.webkitAudioContext = Ctx;
  Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: function (p) { R.vib.push(p); return true; } });
};

/* A view of the simulation, as getView() gives it, with the parts the sound rules read. */
const VIEW = (o = {}) => ({
  puppy: Object.assign({ behaviour: 'explore', signals: [], asleep: false }, o.puppy || {}),
  world: Object.assign({ visitor: null, noise: null }, o.world || {}),
  clock: Object.assign({ isNight: false, weather: { kind: 'dry' } }, o.clock || {}),
  player: Object.assign({ room: 'kitchen', away: false }, o.player || {}),
  indicators: { bubbles: o.bubbles || [] }, activity: o.activity || null
});

(async () => {
  /* ---------- 0. The rules on their own ---------- */
  {
    const C = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/features/sound/cues.js')).toString('base64'));
    let r = C.simCues(null, VIEW({ bubbles: [{ id: 'toilet' }] }), 0, {});
    check(r.cues.join() === 'whine', 'rules: needing the toilet calls for a whine', r.cues);
    check(C.simCues(r.now, VIEW({ bubbles: [{ id: 'toilet' }] }), 10, { whine: 0 }).cues.length === 0, 'rules: not again while it lasts (until its repeat time)');
    check(C.simCues(r.now, VIEW({ bubbles: [{ id: 'toilet' }] }), 41, { whine: 0 }).cues.join() === 'whine', 'rules: again after 40 s if it still needs to go');
    check(C.simCues(null, VIEW({ player: { away: true } }), 0, {}).cues.join() === 'whine', 'rules: alone (you are out) and awake: a whine');
    check(C.simCues(null, VIEW({ puppy: { behaviour: 'cry', signals: [{ id: 'whineSoft' }] }, clock: { isNight: true } }), 0, {}).cues.join() === 'cry', 'rules: crying at night is crying, with no whine on top');
    check(C.simCues(null, VIEW({ puppy: { asleep: true }, bubbles: [{ id: 'toilet' }] }), 0, {}).cues.length === 0, 'rules: an asleep puppy makes no sound');
    check(C.simCues(null, VIEW({ world: { visitor: { category: 'adult' } } }), 0, {}).cues.join() === 'bark', 'rules: a visitor arriving: a bark');
    check(C.simCues(null, VIEW({ world: { noise: 'fireworks' } }), 0, {}).cues.join() === 'bark', 'rules: fireworks: a bark');
    check(C.simCues(null, VIEW({ world: { noise: 'hoover' } }), 0, {}).cues.length === 0, 'rules: the hoover: no bark');
    check(C.simCues(null, VIEW({ activity: { kind: 'play' } }), 0, {}).cues.join() === 'squeak', 'rules: a game of play: the squeaky toy');
    check(C.simCues(null, VIEW({ puppy: { behaviour: 'drink' } }), 0, {}).cues.join() === 'lap', 'rules: drinking: lapping water');
    check(C.simCues(null, VIEW({ puppy: { behaviour: 'zoomies' } }), 0, {}).cues.join() === 'yip', 'rules: zoomies: a yip');
    const st = {};
    check(C.allowCue(st, 'whine', 0) && !C.allowCue(st, 'bark', 1) && C.allowCue(st, 'bark', 3) && !C.allowCue(st, 'whine', 20), 'rules: 2.5 s between any two puppy sounds, 25 s between two whines');
    const st2 = {}; let n = 0; for (let s = 0; s < 60; s += 1) for (const id of ['whine', 'cry', 'bark', 'growl', 'yip', 'squeak', 'lap']) if (C.allowCue(st2, id, s)) n++;
    check(n <= C.PUPPY_PER_MINUTE, `rules: at most ${C.PUPPY_PER_MINUTE} puppy sounds a minute, whatever happens (${n})`);
    const st3 = {}; let m = 0; for (let s = 0; s < 60; s += 1) for (const id of ['whine', 'cry', 'bark', 'growl', 'yip', 'squeak', 'lap']) if (C.allowCue(st3, id, s, { fewer: true })) m++;
    check(m <= C.FEWER.perMinute && !C.allowCue({}, 'squeak', 0, { fewer: true }) && !C.allowCue({}, 'tap', 0, { fewer: true }) && C.allowCue({}, 'whine', 0, { fewer: true }), `rules: Fewer sounds drops play noises and taps, keeps the whine, at most ${C.FEWER.perMinute} a minute (${m})`);
    check(C.nightGain('puppy', true) < 1 && C.nightGain('puppy', false) === 1 && C.isNightHour(22) && C.isNightHour(6) && !C.isNightHour(12), 'rules: quieter at night (9pm to 7am)');
    check(C.ambienceFor(VIEW({ clock: { weather: { kind: 'rain' } }, player: { room: 'garden' } })).rain === 1 && C.ambienceFor(VIEW()).rain === 0 && C.ambienceFor(VIEW()).room === 1, 'rules: the room tone always, rain when it rains');
    const E = fs.readFileSync(path.join(ROOT, 'js/app/features/sound/engine.js'), 'utf8');
    check(!/\.(mp3|m4a|ogg|wav|opus)["']/.test(E) && JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'sounds/manifest.json'), 'utf8')).sounds) === '{}', 'no recorded audio ships: every sound is made in code, the manifest is empty');
  }

  await new Promise((r) => server.listen(+process.env.SOUND_PORT || 0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async ({ flags = { soundEngine: true }, save = SAVE, reducedMotion = 'no-preference', colorScheme = 'light', width = 390, locale = 'en-GB', sound = null, prefs = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale, reducedMotion, colorScheme, serviceWorkers: 'block' });
    const s = Object.assign({}, save, sound == null ? {} : { sound });
    await ctx.addInitScript(([s, prefs]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); if (prefs) localStorage.setItem('trialrun.sound.v1', JSON.stringify(prefs)); } }, [s, prefs]);
    await ctx.addInitScript(STUBS);
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: 'application/json', body: '{}' }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.asked = [];
    p.on('request', (r) => p.asked.push(r.url()));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked|fonts|net::|Failed to load resource/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    await p.goto(URL);
    return { ctx, p };
  };
  const rec = (p) => p.evaluate(() => JSON.parse(JSON.stringify(window.__snd)));
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  /* The simulation's play screen, held still (paused), so only the views the test sends count. */
  const toSim = async (p, { paused = true } = {}) => {
    await p.click('[data-go="trial"], [data-tab="trial"]').catch(() => p.evaluate(() => TR.go('trial')));
    await p.waitForSelector('[data-sim="start"]', { timeout: 20000 });
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    if (paused) await p.evaluate(() => { TR.simS().paused = true; TR.persist(true); });
  };
  const send = (p, v) => p.evaluate((v) => TR.soundCue('sim', v), v);
  const played = (p) => p.evaluate(() => TR.SND.log.filter((x) => x.what === 'play').map((x) => x.id));
  const clock = (p, s) => p.evaluate((s) => { TR.SND.clock = s; }, s);

  /* ---------- 1. Flag off ---------- */
  {
    const { ctx, p } = await mk({ flags: {} });
    check(!p.asked.some((u) => /features\/sound\/|strings-sound/.test(u)), 'flag off: no sound module or wording is fetched', p.asked.filter((u) => /sound/.test(u)));
    check(await p.evaluate(() => !('SND' in TR) && TR.soundCue('owns', 'captions') === false && TR.soundHtml('me') === ''), 'flag off: nothing is registered (soundCue false, soundHtml empty)');
    await p.click('#tabs [data-go="me"]'); await ME.openMeFor(p, '[data-act="sound"]'); await p.waitForSelector('[data-act="sound"]');
    check(await p.locator('.snd-set').count() === 0 && await p.locator('[data-act="sound"][aria-pressed="false"]').count() === 1, 'flag off: Me has the old Sound and vibration row, off');
    await p.evaluate(() => TR.fx('good'));
    check((await rec(p)).ctx === 0 && (await rec(p)).vib.length === 0, 'flag off, setting off: fx() makes no sound and no buzz');
    await p.click('[data-act="sound"]');
    const r = await rec(p);
    check(r.ctx === 1 && r.osc === 2 && JSON.stringify(r.vib) === '[25]', 'flag off, setting on: fx("good") as before (two notes, a 25 ms buzz)', r);
    await p.evaluate(() => TR.fx('bad'));
    check(JSON.stringify((await rec(p)).vib) === '[25,[60,40,60]]', 'flag off: fx("bad") buzzes the old pattern');
    await p.evaluate(() => { TR.S.sound = false; TR.save(); });
    await toSim(p);
    await p.click('[data-sim="settings"]'); await p.waitForSelector('#sim-settings-trial');
    check(await p.locator('#sim-settings-trial [data-sim-set^="captions:"]').count() === 1 && await p.locator('#sim-settings-trial [data-sim-set^="haptics:"]').count() === 1 && await p.locator('#sim-settings-trial .snd-set').count() === 0, 'flag off: the game\'s settings keep their own Sound captions and Vibration switches');
    check(!(await p.evaluate(() => 'trialrun.sound.v1' in localStorage)), 'flag off: nothing is stored for sound');
    noErrors(p, 'flag off');
    await ctx.close();
  }

  /* ---------- 2. Flag on, setting off (the default) ---------- */
  {
    const { ctx, p } = await mk();
    check(p.asked.some((u) => /features\/sound\/index\.js/.test(u)) && p.asked.some((u) => /strings-sound\.json/.test(u)), 'flag on: the sound module and its wording load');
    check(await p.evaluate(() => TR.S.sound === false), 'flag on: sound is still off by default');
    await toSim(p, { paused: false });
    await p.waitForTimeout(1500);
    await p.evaluate(() => { TR.fx('good'); TR.fx('bad'); TR.haptic('mark'); });
    await p.evaluate((v) => TR.soundCue('sim', v), { puppy: { behaviour: 'cry', signals: [{ id: 'crying' }], asleep: false }, world: { visitor: { category: 'adult' } }, clock: { isNight: true }, player: { room: 'kitchen' }, indicators: { bubbles: [] } });
    const r = await rec(p);
    check(r.ctx === 0 && r.osc === 0 && r.src === 0 && r.vib.length === 0, 'flag on, setting off: no AudioContext, nothing played, no buzz while playing the simulation and answering', r);
    check(await p.locator('#snd-cap').count() === 0, 'flag on, setting off: no captions unless chosen');
    noErrors(p, 'flag on, setting off');
    await ctx.close();
  }

  /* ---------- 3. Never autoplay ---------- */
  {
    const { ctx, p } = await mk({ sound: true });
    await p.evaluate(() => { TR.S.view = 'trial'; TR.render(); });
    await p.waitForSelector('[data-sim="start"]');
    /* Start the game without a tap: the page's own code, as a restored session would. */
    await p.evaluate(() => document.querySelector('[data-sim="start"]').click()); await p.waitForSelector('#sim-session');
    await p.evaluate(() => document.querySelector('[data-sim-session="0"]').click()); await p.waitForSelector('#sim-bar [data-sim-act]');
    await p.waitForTimeout(1500);
    await p.evaluate(() => TR.fx('good'));
    check((await rec(p)).ctx === 0 && await p.evaluate(() => TR.ambiencePlaying().length === 0), 'never autoplay: with sound saved on, nothing is created or played before a tap on the page');
    await p.mouse.click(5, 5);
    await p.waitForFunction(() => TR.ambiencePlaying().includes('room'), null, { timeout: 8000 }).catch(() => {});
    check((await rec(p)).ctx === 1 && await p.evaluate(() => TR.ambiencePlaying().includes('room')), 'after a tap: one AudioContext, and the soft room tone plays while the game runs');
    await p.evaluate(() => { TR.simS().paused = true; });
    await p.waitForFunction(() => TR.ambiencePlaying().length === 0, null, { timeout: 4000 }).catch(() => {});
    check(await p.evaluate(() => TR.ambiencePlaying().length === 0), 'the room sound stops when the game is paused');
    noErrors(p, 'never autoplay');
    await ctx.close();
  }

  /* ---------- 4 and 5. Setting on: the moments, the limits, captions ---------- */
  {
    const { ctx, p } = await mk({ sound: true });
    await toSim(p);
    await clock(p, 1000);
    await p.evaluate(() => TR.fx('good'));
    let r = await rec(p);
    check(r.ctx === 1 && JSON.stringify(r.vib) === '[12]' && (await played(p)).join() === 'good', 'setting on: fx("good") plays the gentle interface sound and a 12 ms buzz', { r, played: await played(p) });
    const fresh = async () => p.evaluate(() => { TR.SND.log.length = 0; TR.SND.limits = {}; TR.SND.prev = null; TR.SND.memo = {}; });
    await fresh();
    await send(p, VIEW({ bubbles: [{ id: 'toilet' }] }));
    check((await played(p)).join() === 'whine', 'the simulation: needing the toilet, a whine');
    await clock(p, 1010); await send(p, VIEW({ bubbles: [{ id: 'toilet' }] }));
    check((await played(p)).join() === 'whine', 'the same need ten seconds on: no second whine');
    await clock(p, 1041); await send(p, VIEW({ bubbles: [{ id: 'toilet' }] }));
    check((await played(p)).join() === 'whine,whine', 'still needing to go 41 s later: one more whine');
    await clock(p, 1042); await send(p, VIEW({ bubbles: [{ id: 'toilet' }], world: { visitor: { category: 'adult' } } }));
    check((await played(p)).length === 2, 'a visitor one second after a whine: held back (2.5 s between puppy sounds)');
    await clock(p, 1050); await send(p, VIEW({ world: { visitor: null, noise: null } })); await send(p, VIEW({ world: { visitor: { category: 'adult' } } }));
    check((await played(p)).slice(-1)[0] === 'bark', 'a visitor arriving: a bark');
    await clock(p, 1055); await send(p, VIEW({ world: { visitor: { category: 'adult' }, noise: 'fireworks' } }));
    check((await played(p)).filter((x) => x === 'bark').length === 1, 'fireworks five seconds after a bark: held back (20 s between barks)');
    await clock(p, 1080); await send(p, VIEW({ world: { noise: 'doorbell' } }));
    check((await played(p)).filter((x) => x === 'bark').length === 2, 'the doorbell later: a bark');
    await fresh(); await clock(p, 2000);
    await send(p, VIEW({ activity: { kind: 'play' } }));
    await clock(p, 2003); await send(p, VIEW({ puppy: { behaviour: 'drink' } }));
    await clock(p, 2006); await send(p, VIEW({ puppy: { behaviour: 'zoomies' } }));
    check((await played(p)).join() === 'squeak,lap,yip', 'play: the squeaky toy; drinking: lapping; zoomies: a yip', await played(p));
    /* A busy minute: every moment changing every second. */
    await fresh();
    const views = [VIEW({ bubbles: [{ id: 'toilet' }] }), VIEW({ world: { visitor: { category: 'adult' } } }), VIEW({ activity: { kind: 'play' } }), VIEW({ puppy: { behaviour: 'drink' } }), VIEW({ puppy: { behaviour: 'zoomies' } }), VIEW({ puppy: { behaviour: 'cry' } }), VIEW()];
    for (let s = 0; s < 60; s++) { await clock(p, 3000 + s); await send(p, views[s % views.length]); }
    const busy = (await played(p)).length;
    check(busy > 0 && busy <= 6, `a busy minute in the simulation: at most 6 puppy sounds (${busy})`);
    /* Fewer sounds. */
    await p.evaluate(() => { TR.sndPrefs().fewer = true; TR.sndSave(); }); await fresh();
    for (let s = 0; s < 60; s++) { await clock(p, 4000 + s); await send(p, views[s % views.length]); }
    const few = await played(p);
    check(few.length <= 3 && few.every((x) => ['whine', 'cry', 'bark', 'growl'].includes(x)), 'Fewer sounds: only the sounds that tell you something, at most 3 a minute', few);
    await p.evaluate(() => { TR.SND.log.length = 0; TR.fx('tap'); });
    check((await played(p)).length === 0, 'Fewer sounds: no tap sounds');
    await p.evaluate(() => { TR.sndPrefs().fewer = false; TR.sndSave(); });
    /* Quieter at night. */
    await fresh(); await clock(p, 5000);
    const gains = (v) => p.evaluate((v) => { TR.soundCue('sim', v); return { puppy: TR.MIX.gains.puppy.gain.value, ambience: TR.MIX.gains.ambience.gain.value, ui: TR.MIX.gains.ui.gain.value }; }, v);
    const day = await gains(VIEW({ bubbles: [{ id: 'toilet' }] }));
    await clock(p, 5100);
    const night = await gains(VIEW({ clock: { isNight: true }, puppy: { behaviour: 'cry' } }));
    check(night.puppy < day.puppy && night.ambience < day.ambience && night.ui < day.ui && Math.abs(night.puppy - day.puppy / 2) < 0.01, 'at night in the trial every channel is quieter (puppy at half)', { day, night });
    await p.evaluate(() => { TR.SND.clock = 5150; TR.SND.simSeen = -100; TR.SND.hour = 23; TR.fx('good'); });
    const late = await p.evaluate(() => TR.MIX.gains.ui.gain.value);
    await p.evaluate(() => { TR.SND.clock = 5200; TR.SND.hour = 12; TR.fx('good'); });
    const noon = await p.evaluate(() => TR.MIX.gains.ui.gain.value);
    check(late < noon, 'outside the trial: quieter between 9pm and 7am on the phone\'s clock', { late, noon });
    await p.evaluate(() => { TR.SND.hour = null; });
    /* The page hidden. */
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await fresh(); await clock(p, 6000);
    await send(p, VIEW({ bubbles: [{ id: 'toilet' }] })); await p.evaluate(() => TR.fx('good'));
    r = await rec(p);
    check(r.suspend >= 1 && (await played(p)).length === 0, 'the page hidden: the AudioContext is suspended and nothing plays', r);
    await p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    check((await rec(p)).resume >= 1, 'shown again: it carries on');
    /* 5. Captions. */
    await fresh(); await clock(p, 7000);
    await send(p, VIEW({ bubbles: [{ id: 'toilet' }] }));
    check(await p.locator('#snd-cap').count() === 0, 'captions are off until chosen');
    await p.evaluate(() => { TR.sndPrefs().captions = true; TR.sndSave(); });
    await fresh(); await clock(p, 7100);
    await send(p, VIEW({ bubbles: [{ id: 'toilet' }] }));
    check(await p.locator('#sim-scene #snd-cap').innerText() === '[whining]', 'captions on: "[whining]" over the room with the whine');
    check(await p.locator('#snd-cap[aria-hidden="true"]').count() === 1, 'the caption repeats what the puppy\'s bubble and the live region already say, so screen readers skip it');
    /* The caption's contrast over the room, light and dark (axe leaves out text hidden from screen readers). */
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      const k = await p.evaluate(() => {
        const n = document.getElementById('snd-cap');
        const rgba = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number), k = /^color\(srgb/.test(c) ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] == null ? 1 : m[3]]; };
        const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1);
        const bgOf = (n) => { const layers = []; for (let x = n; x; x = x.parentElement) { const c = rgba(getComputedStyle(x).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; } let base = layers.length && layers[layers.length - 1][3] >= 1 ? layers.pop() : rgba(getComputedStyle(document.body).backgroundColor); while (layers.length) base = over(layers.pop(), base); return base; };
        const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const bg = bgOf(n), fg = over(rgba(getComputedStyle(n).color), bg), x = lum(fg), y = lum(bg);
        return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100;
      });
      check(k >= 4.5, `the caption's text contrast in ${scheme} mode is at least 4.5:1 (${k}:1)`);
    }
    await p.emulateMedia({ colorScheme: 'light' });
    await p.click('[data-sim="what"]');   /* any tap: the screen with its caption is checked by axe in the accessibility run */
    await clock(p, 7200); await send(p, VIEW()); await send(p, VIEW({ world: { visitor: { category: 'child' } } }));
    check(await p.locator('#snd-cap').innerText() === '[barking]', 'a visitor: "[barking]"');
    await p.evaluate(() => { TR.S.sound = false; }); await fresh(); await clock(p, 7300);
    await send(p, VIEW({ puppy: { behaviour: 'drink' } }));
    check(await p.locator('#snd-cap').innerText() === '[lapping water]' && (await played(p)).length === 0, 'with sound off, captions still show ("[lapping water]") and nothing plays');
    noErrors(p, 'setting on');
    await ctx.close();
  }

  /* ---------- 6. Haptics ---------- */
  {
    const { ctx, p } = await mk({ sound: true, reducedMotion: 'reduce' });
    await p.mouse.click(5, 5);
    await p.evaluate(() => { TR.SND.clock = 100; TR.fx('good'); TR.fx('bad'); TR.haptic('mark'); TR.soundCue('vibrate', 'celebrate'); });
    check((await rec(p)).vib.length === 0, 'reduced motion: Automatic vibration stays off');
    await p.evaluate(() => { TR.sndPrefs().vibrate = 'on'; TR.sndSave(); TR.SND.clock = 200; TR.fx('bad'); TR.SND.clock = 201; TR.haptic('mark'); TR.SND.clock = 202; TR.soundCue('vibrate', 'celebrate'); TR.fx('good'); });
    let v = (await rec(p)).vib;
    check(JSON.stringify(v) === '[[18,60,18],14,[16,40,24]]', 'vibration On: short, gentle patterns for wrong, marking and the celebration; no second buzz straight after', v);
    check(v.flat().every((ms) => ms <= 60), 'every buzz and gap is 60 ms or shorter');
    await p.evaluate(() => { TR.sndPrefs().vibrate = 'off'; TR.sndSave(); TR.SND.clock = 300; TR.fx('bad'); TR.SND.clock = 301; TR.haptic('urgent'); });
    check((await rec(p)).vib.length === 3, 'vibration Off: no buzz');
    await p.evaluate(() => { TR.sndPrefs().vibrate = 'on'; TR.S.sound = false; TR.SND.clock = 400; TR.fx('bad'); TR.haptic('urgent'); });
    check((await rec(p)).vib.length === 3, 'Sound and vibration off: no buzz, even with vibration On');
    noErrors(p, 'haptics');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ sound: true });
    await toSim(p);
    await p.evaluate(() => { TR.simS().settings.haptics = true; TR.persist(true); localStorage.removeItem('trialrun.sound.v1'); });
    await p.reload(); await p.click('#tabs [data-go="me"]'); await ME.openMeFor(p, '#snd-set-me', { inner: true }); await p.waitForSelector('.snd-set');
    check(await p.evaluate(() => TR.sndPrefs().vibrate) === 'on', 'someone who had switched the game\'s Vibration on starts with vibration On');
    await p.mouse.click(5, 5);
    await p.evaluate(() => { TR.SND.clock = 10; TR.haptic('drop'); });
    check(JSON.stringify((await rec(p)).vib) === '[12]', 'the game\'s haptic() goes through the same rules (drop: 12 ms)');
    await ctx.close();
  }

  /* ---------- 7. Settings in Me and in the game's settings panel ---------- */
  for (const [scheme, width] of [['light', 390], ['dark', 320]]) {
    const { ctx, p } = await mk({ colorScheme: scheme, width });
    await p.click('#tabs [data-go="me"]'); await ME.openMeFor(p, '#snd-set-me', { inner: true }); await p.waitForSelector('#snd-set-me');
    check(await p.locator('#view [data-act="sound"]').count() === 1 && await p.locator('#snd-set-me input[type="range"]').count() === 4, `${scheme} ${width}px: Me has the switch and four volumes (all, room, puppy, buttons), once`);
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${scheme} ${width}px: Me does not scroll sideways`);
    check(await p.evaluate(() => [...document.querySelectorAll('#snd-set-me input[type="range"]')].every((i) => i.labels.length === 1 && i.labels[0].textContent.trim() && i.getAttribute('aria-valuetext'))), 'every volume has a label and a spoken value');
    if (scheme === 'light') {
      await p.focus('#snd-vol-puppy-me'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
      await p.evaluate(() => document.getElementById('snd-vol-puppy-me').dispatchEvent(new Event('change', { bubbles: true })));
      check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.sound.v1')).vol.puppy) === 0.6 && await p.getAttribute('#snd-vol-puppy-me', 'aria-valuetext') === '60%', 'the puppy volume by keyboard: 60%, kept on this phone');
      await p.focus('#snd-set-me [data-snd-set^="captions:"]'); await p.keyboard.press('Enter');
      check(await p.getAttribute('#snd-set-me [data-snd-set^="captions:"]', 'aria-checked') === 'true' && await p.evaluate(() => document.activeElement && document.activeElement.matches('[data-snd-set^="captions:"]')), 'Captions switched on by keyboard; focus stays on the switch');
      await p.click('#snd-set-me [data-snd-set="fewer:on"]');
      await p.click('#snd-set-me [data-snd-set="vibrate:off"]');
      const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.sound.v1')));
      check(kept.fewer === true && kept.captions === true && kept.vibrate === 'off' && !('sound' in kept), 'Fewer sounds, captions and vibration are kept on this phone (the on/off switch stays in the progress)', kept);
      check(!(await p.evaluate(() => JSON.stringify(TR.S))).includes('trialrun.sound'), 'nothing of it goes in the synced progress');
      await p.click('#snd-set-me [data-act="sound"]');
      check(await p.getAttribute('#snd-set-me [data-act="sound"]', 'aria-pressed') === 'true' && await p.evaluate(() => TR.S.sound === true), 'the switch turns Sound and vibration on');
      await p.click('#snd-set-me [data-snd-set="captions:off"]');
      await toSim(p);
      await p.click('[data-sim="settings"]'); await p.waitForSelector('#sim-settings-trial .snd-set');
      check(await p.locator('#sim-settings-trial [data-sim-set^="captions:"]').count() === 0 && await p.locator('#sim-settings-trial [data-sim-set^="haptics:"]').count() === 0, 'the game\'s settings panel: its own captions and vibration switches give way to these');
      check(await p.locator('#sim-settings-trial .snd-set [data-act="sound"]').count() === 1 && await p.locator('#sim-settings-trial .snd-set input[type="range"]').count() === 4, 'the game\'s settings panel has the same sound settings');
      await p.click('#sim-settings-trial [data-snd-set="captions:on"]');
      check(await p.getAttribute('#sim-settings-trial [data-snd-set^="captions:"]', 'aria-checked') === 'true' && await p.evaluate(() => TR.sndPrefs().captions === true), 'captions switched on from the game\'s panel');
      await p.click('#tabs [data-go="me"]'); await ME.openMeFor(p, '#snd-set-me', { inner: true }); await p.waitForSelector('#snd-set-me');
      check(await p.locator('.snd-set').count() === 1, 'Me shows the sound settings once (not again in the game\'s settings card)');
    }
    noErrors(p, scheme + ' settings');
    await ctx.close();
  }

  /* ---------- 8. German ---------- */
  {
    const { ctx, p } = await mk({ flags: { soundEngine: true, locales: ['en', 'de'] }, save: Object.assign({}, SAVE, { locale: 'de' }), locale: 'de-DE' });
    await p.click('#tabs [data-go="me"]'); await ME.openMeFor(p, '#snd-set-me', { inner: true }); await p.waitForSelector('#snd-set-me');
    const text = await p.locator('#snd-set-me').innerText();
    check(/Raumklang/.test(text) && /Untertitel für Welpengeräusche/.test(text) && /Weniger Töne/.test(text), 'German: the sound settings in German');
    noErrors(p, 'German');
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('sound: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
