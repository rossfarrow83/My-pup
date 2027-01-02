/* Replay and coaching (features/replay, behind the replay flag, which ships OFF; docs/replay.md).
   A key day is played on a fixed seed with known choices (no trips for four hours, one telling-off, then toilet trips
   on signs only, then the rest of the day on the plan), then:
   1. Flag off: the end-of-day summary is exactly as before (no replay card), no replay module or wording is fetched,
      nothing is recorded in the save.
   2. Flag on: the summary has a "Replay the day" card; the replay screen has one h1, the two lanes (You, Careful
      carer) on one time axis and lined up, marks of every kind with their own shape, a need and calm strip under each.
   3. The careful carer is deterministic: the same lane in two separate browsers, and the same as the engine gives in
      Node from the same day-start snapshot (record.js buildDay).
   4. The timeline is one slider: arrow keys, Home, End and Page Up/Down move between moments; the detail, the cursor,
      the room and the list follow. A click on the lanes picks the nearest moment.
   5. The "All moments" table is the same list: a row per moment, the same words as the slider's value, the chosen row
      marked (aria-current).
   6. The biggest three moments: at most three, framed as "next time", nothing shaming; "Show" opens that moment and
      moves focus to it.
   7. Lesson links: the tip at a moment links to its lesson (the lesson button), or to the adaptive "Why?" card when
      that flag is on.
   8. The room: the simulation's own puppy, or the animated puppy (animatedPuppy flag); with reduced motion no "Play
      through the day", stills only, and the buttons step through them.
   9. 320 px: no sideways scroll on the page; dark mode draws; no console errors.
   10. Key days 2 and 3: earlier days are offered on the summary, and every kept day on the result; at most 3 kept.
   Run with: NODE_PATH=$(npm root -g) node tests/replay.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const SEED = 424242;
const SHAMING_RE = /\b(fail|failed|wrong|bad|mistake|poor|should have|you didn)/i;

(async () => {
  await new Promise((r) => server.listen(+process.env.REPLAY_PORT || 0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [];
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const R = await import(path.join(__dirname, '..', 'www/js/app/features/replay/record.js'));

  const mk = async ({ flags = { replay: true }, viewport = { width: 390, height: 844 }, hold = '', reducedMotion = 'no-preference', colorScheme = 'light' } = {}) => {
    const ctx = await b.newContext({ viewport, timezoneId: 'Europe/London', locale: 'en-GB', reducedMotion, colorScheme, serviceWorkers: 'block' });
    await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, SAVE);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ sim2: true, art2: false }, flags))});` }));
    let release = () => {}; const held = new Promise((r) => { release = r; });
    if (hold) await ctx.route(hold, async (r) => { await held; await r.continue(); });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.release = release;
    p.log = []; p.asked = [];
    p.on('request', (r) => p.asked.push(r.url()));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked|fonts|net::/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    await p.goto(URL);
    return { ctx, p };
  };
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  const settle = (p, ms = 150) => p.waitForTimeout(ms);

  /* Key day 1 on SEED with the known choices, held still (the sim's pause on), then "End the day now": the plan runs
     the rest and the summary opens. Returns the day-start snapshot and the commands, for the Node comparison. */
  const playDay = async (p) => {
    await p.waitForSelector('[data-sim="start"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    const r = await p.evaluate((seed) => {
      const E = TR.simEngine;
      const s = E.startQuickTrial({ seed, difficulty: 'realistic', breed: 'lab', name: 'Biscuit', month: 3 });
      TR.adoptSave(s.serialize(), { mode: 'quick', seed });
      const st = TR.simS(); st.difficulty = 'realistic'; st.paused = true; st.session = { choice: 0, budgetMs: 0, usedMs: 0, ended: false };
      const m = TR.sim();
      E.runPolicy(m, E.neglectPolicy(), 240);
      m.act({ type: 'tellOff' });
      E.runPolicy(m, E.planPolicy({ toilet: 'signsOnly' }), 180);
      TR.persist(true); TR.render();
      return { dayStart: st.dayStart, t0: st.dayStartT };
    }, SEED);
    await p.waitForSelector('[data-sim="endDay"]');
    await p.click('[data-sim="endDay"]');
    await p.waitForFunction(() => /How key day \d went/.test((document.querySelector('h1') || {}).textContent || ''));
    r.inputs = await p.evaluate(() => TR.sim().s.inputs);
    r.untilT = await p.evaluate(() => TR.sim().s.t);
    r.planFromT = await p.evaluate(() => TR.simS().planFromT);
    return r;
  };
  const openReplay = async (p) => {
    await p.waitForSelector('#rp-entry [data-rp-open]', { timeout: 15000 });
    await p.click('#rp-entry [data-rp-open]');
    await p.waitForSelector('#rp-lanes');
    await settle(p);
  };
  const state = (p) => p.evaluate(() => {
    const sl = document.getElementById('rp-lanes'), rows = [...document.querySelectorAll('#rp-list [data-rp-row]')];
    const cur = rows.find((r) => r.getAttribute('aria-current') === 'true');
    return {
      now: +sl.getAttribute('aria-valuenow'), max: +sl.getAttribute('aria-valuemax'), text: sl.getAttribute('aria-valuetext'),
      detail: (document.getElementById('rp-detail-h') || {}).textContent || '', rows: rows.length,
      curRow: cur ? +cur.dataset.rpRow : -1, curTime: cur ? cur.querySelector('th').textContent : '',
      cursor: document.getElementById('rp-cursor').style.left, scene: document.getElementById('rp-scene-you').getAttribute('aria-label')
    };
  });

  /* ---------- 1. Flag off: the summary is as before, nothing fetched, nothing recorded ---------- */
  let offSummary;
  {
    const { ctx, p } = await mk({ flags: { replay: false } });
    await playDay(p); await settle(p, 400);
    check(await p.locator('#rp-entry').count() === 0, 'flag off: no replay card on the end-of-day summary');
    check(!p.asked.some((u) => /features\/replay\/|strings-replay/.test(u)), 'flag off: no replay module or wording is fetched', p.asked.filter((u) => /replay/.test(u)));
    check(await p.evaluate(() => !('replays' in TR.S.sim) && !('replayOpen' in TR.S.sim)), 'flag off: nothing is recorded in the save');
    check(await p.locator('h1').count() === 1, 'flag off: one h1 on the summary');
    offSummary = await p.evaluate(() => [...document.querySelectorAll('#view > *')].map((n) => n.tagName + '.' + n.className + '#' + n.id).join('|'));
    noErrors(p, 'flag off');
    await ctx.close();
  }

  /* ---------- 2 to 7. Flag on ---------- */
  let firstCarer = null, firstYou = null;
  {
    const { ctx, p } = await mk();
    const day = await playDay(p);
    await p.waitForSelector('#rp-entry');
    const onSummary = await p.evaluate(() => [...document.querySelectorAll('#view > *')].filter((n) => n.id !== 'rp-entry').map((n) => n.tagName + '.' + n.className + '#' + n.id).join('|'));
    check(onSummary === offSummary, 'flag on: the summary is the same apart from the replay card');
    check(await p.evaluate(() => { const e = document.getElementById('rp-entry'); return !!e && e.previousElementSibling === document.querySelector('#view > .card'); }), 'the replay card sits under the summary\'s first card');
    await openReplay(p);
    check(await p.locator('h1').count() === 1 && /Replay of key day 1/.test(await p.locator('h1').innerText()), 'the replay screen has one h1: "Replay of key day 1"');
    check(await p.evaluate(() => TR.S.view) === 'simReplay', 'the replay is its own view');

    /* Both lanes, lined up on one axis. */
    const lanes = await p.evaluate(() => ['you', 'carer'].map((l) => { const tr = document.querySelector('.rp-lane-' + l + ' .rp-track'), r = tr.getBoundingClientRect(); return { l, left: Math.round(r.left), width: Math.round(r.width), name: document.querySelector('.rp-lane-' + l + ' .rp-name').textContent, marks: tr.querySelectorAll('.rp-m, .rp-r').length, strip: !!document.querySelector('.rp-lane-' + l + ' svg.rp-strip rect') }; }));
    check(lanes[0].name === 'You' && lanes[1].name === 'Careful carer', 'two lanes: You and Careful carer', lanes.map((x) => x.name));
    check(lanes[0].left === lanes[1].left && lanes[0].width === lanes[1].width && lanes[0].width > 200, 'the two lanes share one time axis (same left edge and width)', lanes);
    check(lanes.every((x) => x.marks > 10 && x.strip), 'each lane has its marks and a need and calm strip', lanes.map((x) => [x.marks, x.strip]));
    const kinds = await p.evaluate(() => ['act', 'trip', 'meal', 'out', 'dec', 'acc', 'sig', 'nap', 'uns', 'alone'].map((k) => [k, document.querySelectorAll('.rp-track .rp-' + k).length]));
    check(['trip', 'meal', 'out', 'dec', 'acc', 'nap'].every((k) => kinds.find((x) => x[0] === k)[1] > 0), 'the marks include toilet trips, meals, outside, choices, accidents and naps', kinds);
    /* Not colour alone: every kind in the key has a different shape (size, corners, clip or border). */
    const shapes = await p.evaluate(() => [...document.querySelectorAll('.rp-legend .rp-key')].map((n) => { const c = getComputedStyle(n); return [c.width, c.height, c.borderRadius, c.clipPath, c.borderStyle, c.transform, c.backgroundImage === 'none' ? '' : 'pattern'].join(' '); }));
    check(shapes.length === 10 && new Set(shapes).size === 10, 'every kind of mark has its own shape, and the key names them in words', shapes);
    check(await p.locator('.rp-vis[aria-hidden="true"]').count() === 1, 'the drawn lanes are hidden from screen readers (the slider and the table say the same)');
    check(await p.evaluate(() => TR.S.sim.planFromT != null && !!document.querySelector('.rp-lane-you .rp-plan')), 'where the plan took over is shaded and said in words');

    /* 3. The careful carer: the same as Node's engine from the same snapshot. */
    const kept = await p.evaluate(() => TR.S.sim.replays);
    check(Array.isArray(kept) && kept.length === 1, 'one day kept in the save', kept && kept.length);
    const stored = kept[0];
    const node = R.buildDay({ dayStart: day.dayStart, inputs: day.inputs, untilT: day.untilT, planFromT: day.planFromT, keyDay: 1, difficulty: 'realistic' }).day;
    check(JSON.stringify(stored.carer) === JSON.stringify(node.carer), 'the careful carer\'s lane in the browser equals the engine\'s in Node');
    check(JSON.stringify(stored.you) === JSON.stringify(node.you), 'the player\'s lane in the browser equals a replay of the commands in Node');
    check(JSON.stringify(stored).length <= R.MAX_DAY_CHARS, 'the kept day is under the size cap', JSON.stringify(stored).length);
    console.log('  kept day:', JSON.stringify(stored).length, 'characters;', stored.you.ev.length, 'and', stored.carer.ev.length, 'events');
    firstCarer = JSON.stringify(stored.carer); firstYou = JSON.stringify(stored.you);

    /* 4. Keyboard. */
    await p.focus('#rp-lanes');
    await p.keyboard.press('Home'); let s = await state(p);
    check(s.now === 1 && s.curRow === 0, 'Home: the first moment', s);
    const firstDetail = s.detail;
    await p.keyboard.press('ArrowRight'); s = await state(p);
    check(s.now === 2 && s.curRow === 1 && s.detail !== firstDetail, 'Arrow right: the next moment, the detail follows', s);
    await p.keyboard.press('ArrowLeft'); s = await state(p);
    check(s.now === 1, 'Arrow left: back one', s.now);
    await p.keyboard.press('PageUp'); s = await state(p);
    check(s.now === 6, 'Page Up: five on', s.now);
    await p.keyboard.press('End'); s = await state(p);
    check(s.now === s.max && s.curRow === s.max - 1, 'End: the last moment', s);
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'rp-lanes', 'focus stays on the timeline while moving');
    await p.keyboard.press('Home');
    /* A click on the lanes picks the nearest moment. */
    await p.evaluate(() => { const sl = document.getElementById('rp-lanes'); sl.scrollLeft = (sl.scrollWidth - sl.clientWidth) / 2; });   /* the day scrolls sideways on a phone */
    const box = await p.locator('.rp-lane-you .rp-track').boundingBox();
    await p.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2); s = await state(p);
    check(s.now > 1 && s.now < s.max, 'a click in the middle of the day picks a moment in the middle', s.now);

    /* 5. The list alternative matches. */
    check(s.rows === s.max && s.rows > 10, 'the "All moments" table has a row for every moment on the slider', [s.rows, s.max]);
    const rowMatch = await p.evaluate(() => { const sl = document.getElementById('rp-lanes'), row = document.querySelector('#rp-list [aria-current="true"]'), c = row.querySelectorAll('td'); const v = sl.getAttribute('aria-valuetext'); return v.includes(row.querySelector('th').textContent) && v.includes(c[0].textContent) && v.includes(c[1].textContent); });
    check(rowMatch, 'the chosen row says what the slider says (time, you, careful carer)');
    check(s.detail.includes(s.curTime), 'the detail heading has the chosen moment\'s time', [s.detail, s.curTime]);
    await p.click('#rp-list [data-rp-row="3"] [data-rp-sel]'); s = await state(p);
    check(s.now === 4 && await p.evaluate(() => document.activeElement.id) === 'rp-detail-h', '"Show" in the table opens that moment and moves focus to it', s.now);
    const detail = await p.locator('#rp-detail').innerText();
    for (const h of ['What you did', 'What your puppy was showing', 'What the careful carer did', 'The next 90 minutes']) check(detail.includes(h), 'the moment says: ' + h);

    /* 6. The biggest three. */
    const big = await p.evaluate(() => [...document.querySelectorAll('#rp-big li')].map((li) => li.querySelector('p').textContent));
    check(big.length >= 1 && big.length <= 3, 'up to three moments to try next time', big.length);
    check(big.every((x) => /Next time|Start the day/.test(x)) && !big.some((x) => SHAMING_RE.test(x)), 'framed as what to try next time, nothing shaming', big);
    check(!SHAMING_RE.test(await p.locator('#rp-big').innerText()), 'the summary of the three has no shaming words');
    const bigI = await p.locator('#rp-big [data-rp-sel]').first().getAttribute('data-rp-sel');
    await p.click('#rp-big [data-rp-sel] >> nth=0'); s = await state(p);
    check(s.now === +bigI + 1, '"Show" on the first of the three opens it', [s.now, bigI]);
    check(await p.locator('#rp-detail .rp-try').count() === 1, 'one of the three has "Next time, try this"');

    /* 7. Lesson link (adaptive off: the lesson button). */
    let link = 0;
    for (const x of await p.locator('#rp-big [data-rp-sel]').all()) { await x.click(); if (await p.locator('#rp-detail [data-lesson]').count()) { link = 1; break; } }
    check(link === 1, 'a tip links to its lesson');
    if (link) { await p.click('#rp-detail [data-lesson] >> nth=0'); await settle(p, 300); check(await p.evaluate(() => TR.S.view !== 'simReplay'), 'the lesson link opens the lesson', await p.evaluate(() => TR.S.view)); }

    /* 8. The room: the simulation's own puppy (animatedPuppy off). */
    await p.evaluate(() => { TR.S.view = 'simReplay'; TR.render(); }); await p.waitForSelector('#rp-lanes');
    check(await p.locator('#rp-pup-you svg').count() === 1 && await p.locator('#rp-pup-you svg.pr').count() === 0, 'animatedPuppy off: the room draws the simulation\'s own puppy');
    check(await p.locator('#rp-play').count() === 1, 'motion allowed: "Play through the day" is offered');
    const before = (await state(p)).now;
    await p.click('#rp-play'); await p.waitForTimeout(1800);
    check((await state(p)).now > before, 'Play through the day moves on through the moments');
    await p.click('#rp-play');
    check(await p.locator('#rp-play').getAttribute('aria-pressed') === 'false', 'Pause stops it');
    s = await state(p); const scene0 = s.scene;
    await p.click('[data-rp="next"]'); const s2 = await state(p);
    check(s2.now === s.now + 1 && /^Your day: /.test(s2.scene), 'Later moment steps on; the room says where the puppy is and what it is doing', s2.scene);
    void scene0;
    /* Back to the summary. */
    await p.click('[data-rp="back"]'); await p.waitForSelector('#rp-entry');
    check(/How key day 1 went/.test(await p.locator('h1').innerText()), 'Back returns to the summary');
    noErrors(p, 'flag on');

    /* 10. Key days 2 and 3. */
    await p.click('[data-sim="toPlanner"]'); await settle(p, 300);
    const runSkip = await p.locator('[data-sim="runSkip"]').count();
    if (runSkip) {
      await p.click('[data-sim="runSkip"]');
      await p.waitForSelector('[data-sim="startDay"]', { timeout: 60000 });
      await p.click('[data-sim="startDay"]');
      await p.waitForSelector('[data-sim="endDay"]');
      await p.click('[data-sim="endDay"]');
      await p.waitForFunction(() => /How key day 2 went/.test((document.querySelector('h1') || {}).textContent || ''), null, { timeout: 30000 });
      await p.waitForSelector('#rp-entry [data-rp-open]', { timeout: 15000 });
      check(await p.locator('#rp-entry [data-rp-open]').count() === 2 && /Earlier key days/.test(await p.locator('#rp-entry').innerText()), 'key day 2: its replay, and key day 1 under "Earlier key days"');
      await p.click('#rp-entry [data-rp-open] >> nth=1'); await p.waitForSelector('#rp-lanes');
      check(/key day 1/.test(await p.locator('h1').innerText()), 'an earlier day opens from the summary');
      await p.click('[data-rp="back"]'); await p.waitForSelector('#rp-entry');
      await p.click('[data-sim="toPlanner"]'); await settle(p, 300);
      await p.click('[data-sim="runSkip"]');
      await p.waitForSelector('[data-sim="startDay"]', { timeout: 60000 });
      await p.click('[data-sim="startDay"]'); await p.waitForSelector('[data-sim="endDay"]');
      await p.click('[data-sim="endDay"]');
      await p.waitForSelector('#rp-entry [data-rp-open]', { timeout: 30000 });
      await p.click('[data-sim="toResult"]');
      await p.waitForSelector('#rp-entry [data-rp-open]', { timeout: 30000 });
      check(await p.locator('#rp-entry [data-rp-open]').count() === 3, 'the result offers every kept key day');
      const kc = await p.evaluate(() => TR.S.sim.replays.map((d) => [d.keyDay, JSON.stringify(d).length]));
      check(kc.length === 3 && kc.every(([, n]) => n <= R.MAX_DAY_CHARS), 'three days kept, each under the cap', kc);
      console.log('  kept days:', JSON.stringify(kc), 'total', kc.reduce((a, [, n]) => a + n, 0), 'characters');
      await p.click('#rp-entry [data-rp-open] >> nth=0'); await p.waitForSelector('#rp-lanes');
      check(await p.locator('[data-rp="back"]').innerText() === 'Back to the result', 'from the result, Back says so');
      await p.click('[data-rp="back"]'); await settle(p, 300);
      check(await p.evaluate(() => TR.S.sim.phase) === 'result' && await p.locator('#rp-entry').count() === 1, 'Back returns to the result');
    } else check(false, 'the planner has "Run the weeks"');
    noErrors(p, 'key days 2 and 3');
    await ctx.close();
  }

  /* ---------- 3 again: a second browser gives the same careful carer ---------- */
  {
    const { ctx, p } = await mk();
    await playDay(p); await openReplay(p);
    const st = await p.evaluate(() => TR.S.sim.replays[0]);
    check(JSON.stringify(st.carer) === firstCarer, 'the careful carer\'s lane is the same in a second browser');
    check(JSON.stringify(st.you) === firstYou, 'the player\'s lane is the same in a second browser');
    /* A reload keeps the open replay. */
    await p.reload(); await p.waitForSelector('#rp-lanes');
    check(await p.evaluate(() => TR.S.view) === 'simReplay' && await p.locator('h1').count() === 1, 'after a reload the replay is still open');
    noErrors(p, 'second browser');
    await ctx.close();
  }

  /* ---------- 7 with adaptive: the tip links to the "Why?" card ---------- */
  {
    const { ctx, p } = await mk({ flags: { replay: true, adaptive: true } });
    await playDay(p); await openReplay(p);
    let why = null;
    for (const x of await p.locator('#rp-big [data-rp-sel]').all()) { await x.click(); if (await p.locator('#rp-detail [data-why]').count()) { why = await p.locator('#rp-detail [data-why]').first().getAttribute('data-why'); break; } }
    check(!!why, 'adaptive on: a tip links to the lesson card ("Why?")');
    if (why) {
      await p.click('#rp-detail [data-why] >> nth=0'); await settle(p, 300);
      const got = await p.evaluate(() => location.hash);
      check(got === '#card=' + why, 'the "Why?" link opens that exact card', [got, why]);
    }
    noErrors(p, 'adaptive on');
    await ctx.close();
  }

  /* ---------- 7b. A slow connection: the day ends before the replay's screen has loaded ---------- */
  {
    const { ctx, p } = await mk({ hold: '**/features/replay/view.js*' });
    await playDay(p);
    check(await p.locator('#rp-entry').count() === 0, 'replay still loading: the summary has no replay card yet');
    await p.release();
    await openReplay(p);
    check(await p.locator('#rp-list [data-rp-row]').count() > 0, 'the card arrives once the replay has loaded, without leaving the summary');
    noErrors(p, 'replay loaded late');
    await ctx.close();
  }

  /* ---------- 8. Animated puppy on; reduced motion; 320 px; dark mode ---------- */
  {
    const { ctx, p } = await mk({ flags: { replay: true, animatedPuppy: true } });
    await playDay(p); await openReplay(p);
    check(await p.locator('#rp-pup-you svg.pr').count() === 1 && await p.locator('#rp-pup-carer svg.pr').count() === 1, 'animatedPuppy on: both rooms draw the animated puppy');
    const pose = (l) => p.evaluate((x) => { const s = document.querySelector('#rp-pup-' + x + ' svg.pr'); return s && (s.getAttribute('data-pose') || s.closest('[data-pose]') && s.closest('[data-pose]').getAttribute('data-pose')); }, l);
    const p1 = await pose('you');
    await p.focus('#rp-lanes'); await p.keyboard.press('Home'); await settle(p);
    for (let i = 0; i < 20 && (await pose('you')) === p1; i++) { await p.keyboard.press('ArrowRight'); await settle(p, 50); }
    check((await pose('you')) !== p1, 'the animated puppy\'s pose follows the chosen moment', [p1, await pose('you')]);
    noErrors(p, 'animated puppy');
    await ctx.close();
  }
  {
    /* The new art (art2, on as shipped; switched off elsewhere here unless asked for): both rooms draw it. */
    const { ctx, p } = await mk({ flags: { replay: true, art2: true } });
    await playDay(p); await openReplay(p);
    await p.waitForFunction(() => window.TR && TR.art2, null, { timeout: 15000 }); await settle(p);
    check(await p.locator('#rp-pup-you svg.pr-art2').count() === 1 && await p.locator('#rp-pup-carer svg.pr-art2').count() === 1, 'art2 on: both rooms draw the new puppy', await p.locator('#rp-pup-you svg').getAttribute('class'));
    noErrors(p, 'art2');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ reducedMotion: 'reduce', flags: { replay: true, animatedPuppy: true } });
    await playDay(p); await openReplay(p);
    check(await p.locator('#rp-play').count() === 0, 'reduced motion: no "Play through the day"');
    check(/Reduced motion is on/.test(await p.locator('#rp-room').innerText()), 'reduced motion: the room says it shows stills');
    check(await p.evaluate(() => document.querySelector('#rp-pup-you svg.pr').classList.contains('pr-reduced')), 'reduced motion: the animated puppy is still');
    const a = await state(p);
    await p.click('[data-rp="next"]'); const c = await state(p);
    check(c.now === a.now + 1 && c.scene !== '' && c.cursor !== a.cursor, 'reduced motion: Later moment steps to the next still');
    noErrors(p, 'reduced motion');
    await ctx.close();
  }
  for (const colorScheme of ['light', 'dark']) {
    const { ctx, p } = await mk({ viewport: { width: 320, height: 720 }, colorScheme });
    await playDay(p); await openReplay(p);
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    check(w[0] <= w[1], `320 px (${colorScheme}): no sideways scroll on the page`, w);
    const box = await p.evaluate(() => { const sl = document.getElementById('rp-lanes'), r = sl.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), sl.scrollWidth > sl.clientWidth]; });
    check(box[0] >= 0 && box[1] <= 320 && box[2], `320 px (${colorScheme}): the day scrolls sideways inside the timeline, not the page`, box);
    await p.focus('#rp-lanes'); await p.keyboard.press('End');
    const seen = await p.evaluate(() => { const sl = document.getElementById('rp-lanes'), c = document.getElementById('rp-cursor').getBoundingClientRect(), r = sl.getBoundingClientRect(); return c.left >= r.left && c.left <= r.right; });
    check(seen, `320 px (${colorScheme}): the chosen moment is scrolled into view`);
    check(await p.evaluate(() => { const n = document.querySelector('.rp-lane-carer .rp-name').getBoundingClientRect(), r = document.getElementById('rp-lanes').getBoundingClientRect(); return n.left >= r.left - 1; }), `320 px (${colorScheme}): the lane names stay in view`);
    const sc = await p.evaluate(() => getComputedStyle(document.querySelector('.rp-scenes')).gridTemplateColumns.split(' ').length);
    check(sc === 1, `320 px (${colorScheme}): the two rooms stack`, sc);
    if (colorScheme === 'dark') {
      const ink = await p.evaluate(() => [getComputedStyle(document.querySelector('.rp-name')).color, getComputedStyle(document.body).backgroundColor]);
      check(ink[0] !== ink[1], 'dark mode: the lane names draw in the dark theme\'s ink', ink);
    }
    noErrors(p, '320 px ' + colorScheme);
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('\nreplay: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
