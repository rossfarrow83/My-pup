/* Me in sections (meGroups flag, on as shipped since December 2026, remotely only off; docs/me-groups.md).
   Checks, with a dozen features that add cards to Me switched on (notifications, lifecycle messages, check-ins, weekly
   challenges, adaptive learning, the companion, usage statistics, sound, the rescue course, the animated puppy,
   payments, the simulation's Play settings, three languages):
   0. As shipped: the flag is on in www/config.js and core/flags.js, and the remote switches may only turn it off.
   1. Flag off: nothing new is fetched (the module, its wording), Me is exactly as before (no sections or contents list,
      the cards straight in the page, the features' own h2 headings, "Start over" last above the footer), and a button
      that names a Me card (data-me) is a plain link to Me.
   2. Flag on, 390 px, English: one h2 per section, each holding a disclosure button that names and controls its body;
      every card inside a section and headed by an h3, no h2 inside a card; "Start over" last, straight after the
      sections, with the footer after it; only the first section open at first, each with a one-line status; the
      height with everything closed (under 4 phone screens), as it opens and with everything open, reported; the
      contents list opens and jumps to each section and puts focus on its button without changing the address; the
      buttons work by keyboard (Enter and Space), keep focus, and a closed section's controls are out of the tab order;
      which sections are open is kept across a new render and a reload, and nothing else is kept; a choice inside a
      section re-renders with the section open and focus on the same control; "More" disclosures and "See all" badges;
      a card that arrives after the first render (the simulation's Play settings, a test card) goes into its section,
      and one that names no section into the first; buttons and code that send someone to a particular card open its
      section, scroll to it and move focus to it.
   3. Accessibility: axe (WCAG 2.2 AA) at 320 px, light and dark, as Me opens and with everything open; nothing wider
      than the screen at 320 px; no animation with reduced motion; a visible focus outline on the section buttons.
   4. German and Welsh: translated section names and statuses, the same structure; heights reported.
   5. Accounts: the account section's status says signed in or not, never the email address.
   Run with: NODE_PATH=$(npm root -g) node tests/me-groups.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'me', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
/* Features that add a card to Me and run without accounts. sim2 (on by default) brings Play settings after the first screen. */
const MANY = { nativePush: true, lifecycle: true, checkins: true, seasons: true, adaptive: true, companion: true, analytics: true, soundEngine: true, rescue: true, animatedPuppy: true, payments: true, locales: ['en', 'de', 'cy'] };
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const UID = 'a1100000-0000-0000-0000-00000000000b';
/* A stand-in for the accounts module (js/cloud.js), signed in unless sessionStorage says otherwise. */
const CLOUD = `(function () {
  var subs = [], uid = sessionStorage.getItem("__out") ? null : "${UID}", ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: uid ? { id: uid, email: "pat@example.test" } : null }); },
    user: function () { return uid ? { id: uid, email: "pat@example.test" } : null; },
    onChange: function (f) { subs.push(f); return function () {}; },
    accessToken: function () { return ok({ token: "TOKEN" }); },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "local", state: s }); },
    acceptInvite: function () { return ok({}); },
    listHousehold: function () { return ok({ household: null }); },
    signOut: function () { uid = null; sessionStorage.setItem("__out", "1"); subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return ok(); }
  };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const report = [];
  const mk = async ({ flags = {}, lang = 'en', width = 390, scheme = 'light', reducedMotion = 'no-preference', cloud = false, save = SAVE } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, reducedMotion, serviceWorkers: 'block' });
    await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: save, lang });
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` + (cloud ? '\nwindow.TR_CONFIG.supabaseUrl = "https://demo.supabase.co"; window.TR_CONFIG.supabaseAnonKey = "public";' : '');
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (cloud) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CLOUD }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`FAIL console error (${lang} ${width}px): ${m.text().slice(0, 300)}`); });
    await p.goto(URL + '#me');
    await p.waitForSelector('#me-start');
    /* the simulation's Play settings arrive after the first screen */
    if (flags.sim2 !== false) await p.waitForSelector('#sim-settings-me', { state: 'attached', timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(300);
    return { ctx, p };
  };
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing on Me: ${label}`, bad);
  };
  const structureOk = (s, label) => {
    check(s.grouped && s.sections.length >= 4 && s.sections[0] === 'progress', `${label}: Me is in sections (${s.sections.join(', ')})`, s.sections);
    check(s.h2 === s.sections.length && s.sectionHeads.every((h) => h.h2 === 1 && h.first === 'H2' && h.button && h.body), `${label}: one h2 for each section, holding a button that controls the section's body`, s.sectionHeads);
    check(!s.outside.length, `${label}: every card (but "Start over") is inside a section`, s.outside);
    check(!s.notH3.length && !s.bigInside.length, `${label}: every card's own heading is an h3, with no h1 or h2 inside a card (${s.cards} cards)`, { notH3: s.notH3, bigInside: s.bigInside });
    check(!s.emptySections.length, `${label}: no empty section is shown`, s.emptySections);
    check(s.startOverLast && !s.afterFooter.length, `${label}: "Start over" is the last card, straight after the sections, and the footer comes after it`, s.afterFooter);
    check(JSON.stringify(s.toc) === JSON.stringify(s.sections) && s.tocHrefs, `${label}: the contents list has a link to each section shown, in order`, s.toc);
  };

  /* ---------- 0. As shipped: on (docs/ux-ideas.md idea 2) ---------- */
  {
    check(/^\s+meGroups: true,?\s*$/m.test(CONFIG), 'as shipped: meGroups is on in www/config.js');
    const FL = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8'), RF = fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8');
    check(/^\s+meGroups: true,/m.test(FL), 'as shipped: meGroups is on in core/flags.js DEFAULTS');
    check(/^\s+meGroups:\s+\{ off: true,\s+on: false \}/m.test(RF), 'the remote switches may turn meGroups off, never on');
    const { ctx, p } = await mk({});
    check(await p.evaluate(() => !!document.querySelector('#view .me-secs') && !!document.getElementById('me-toc')), 'as shipped (no flags set by the test): Me is in sections, with the contents list');
    await ctx.close();
  }

  /* ---------- 1. Flag off ---------- */
  {
    const { ctx, p } = await mk({ flags: Object.assign({}, MANY, { meGroups: false }) });
    const r = await p.evaluate(() => {
      const v = document.getElementById('view'), top = [...v.children], cards = top.filter((e) => e.matches('.card, section'));
      const note = top.findIndex((e) => e.matches('p.note'));
      return {
        secs: !!v.querySelector('.me-secs, .me-toc, .me-sec, .me-more, [data-me-badges]'),
        startLast: cards.slice(0, cards.findIndex((c) => c.id === 'me-start') + 1).length > 0 && top.slice(0, note).filter((e) => e.matches('.card, section')).pop().id === 'me-start',
        h2: ['#tw-me', '#cmp-me', '#lc-card'].filter((s) => document.querySelector(s + ' h2')).length,
        cards: cards.length,
        style: !!document.getElementById('me-groups-style')
      };
    });
    check(!p.fetched.some((u) => /me-groups|strings-megroups/.test(u)), 'flag off: the Me sections module and its wording are never fetched');
    check(!r.secs && !r.style && r.cards > 10, `flag off: Me has no sections, contents list or "More" disclosures; its ${r.cards} cards sit straight in the page as before`);
    check(r.h2 === 3, 'flag off: the features\' own card headings are untouched (weekly challenges, the companion and the welcome message keep their h2)', r.h2);
    check(r.startLast, 'flag off: "Start over" is still the last card above the footer (cards drawn after it apart, as before)');
    /* a button naming a card is a plain link to Me: top of the page, focus on the h1 */
    await p.evaluate(() => TR.go('lifecycle'));
    await p.click('[data-go="me"][data-me="lc-me"]');
    const back = await p.evaluate(() => ({ view: TR.S.view, top: document.getElementById('view').scrollTop, focus: document.activeElement && document.activeElement.tagName }));
    check(back.view === 'me' && back.top === 0 && back.focus === 'H1', 'flag off: "Back" from Messages goes to the top of Me with focus on its heading, as before', back);
    await ctx.close();
  }

  /* ---------- 2. Flag on, 390 px, English ---------- */
  const FLAGS = Object.assign({}, MANY, { meGroups: true });
  {
    const { ctx, p } = await mk({ flags: FLAGS });
    check(p.fetched.some((u) => /me-groups\/index\.js/.test(u)) && p.fetched.some((u) => /en\/strings-megroups\.json/.test(u)), 'flag on: the module and its English wording load');
    const s = await ME.meStructure(p);
    structureOk(s, 'en 390px');
    const heads = s.sectionHeads;
    check(heads[0].open && !heads[0].hidden && heads.slice(1).every((h) => !h.open && h.hidden), 'only the first section is open at first', heads.map((h) => [h.id, h.open, h.hidden]));
    check(heads.every((h) => h.status.trim().length > 3 && h.name.includes(h.status.trim())), 'every section shows a one-line status inside its button (so its name says it too)', heads.map((h) => h.status));
    const st = Object.fromEntries(heads.map((h) => [h.id.replace('me-sec-', ''), h.status]));
    check(/^\d+ of \d+ stops done · \d+ of \d+ badges$/.test(st.progress), `the first section's status counts stops and badges ("${st.progress}")`);
    check(/^\d+ kinds? of reminder on$|^No reminders on$/.test(st.reminders), `the reminders section's status counts what reminders are on ("${st.reminders}")`);
    check(/England/.test(st.settings) && /English/.test(st.settings) && /Sound (on|off)/.test(st.settings), `the settings section's status names the place, the language and the sound ("${st.settings}")`);
    /* heights */
    const h = await ME.meHeights(p);
    report.push(`en 390px: as it opens ${h.now} px (${(h.now / h.screen).toFixed(1)} screens), all closed ${h.closed} px (${(h.closed / h.screen).toFixed(1)}), all open ${h.open} px (${(h.open / h.screen).toFixed(1)})`);
    console.log('Me heights, ' + report[report.length - 1]);
    check(h.closed <= 4 * h.screen, `with every section closed, Me is under 4 phone screens (${h.closed} px, ${(h.closed / h.screen).toFixed(1)} screens)`);

    /* the status follows a change made without a new render */
    await ME.openMeFor(p, '[data-ntcat="seasonal"]');
    const before = await p.evaluate(() => document.getElementById('me-sec-reminders-st').textContent);
    await p.click('[data-ntcat="seasonal"]'); await p.waitForTimeout(100);
    const after = await p.evaluate(() => document.getElementById('me-sec-reminders-st').textContent);
    check(before !== after, `the reminders status follows a ticked box ("${before}" → "${after}")`);

    /* the contents list */
    await p.evaluate(() => TR.meSecAll(false));
    for (const sec of s.sections) {
      await p.click(`.me-toc a[data-me-toc="${sec}"]`); await p.waitForTimeout(50);
      const j = await p.evaluate((sec) => {
        const box = document.getElementById('me-sec-' + sec), btn = document.getElementById(`me-sec-${sec}-btn`), v = document.getElementById('view');
        return { open: btn.getAttribute('aria-expanded') === 'true' && !document.getElementById(`me-sec-${sec}-body`).hasAttribute('hidden'), top: Math.round(box.getBoundingClientRect().top - v.getBoundingClientRect().top), focus: document.activeElement === btn, hash: location.hash };
      }, sec);
      check(j.open && Math.abs(j.top) <= 2 && j.focus && j.hash === '#me', `the contents link to "${sec}" opens it, scrolls it to the top and puts focus on its button, keeping the address`, j);
    }

    /* keyboard: Enter and Space on a section's button; focus stays; a closed section's controls are not in the tab order */
    await p.evaluate(() => { TR.meSecAll(false); document.getElementById('view').scrollTop = 0; });
    await p.focus('#me-sec-settings-btn');
    await p.keyboard.press('Enter');
    let k = await p.evaluate(() => ({ open: document.getElementById('me-sec-settings-btn').getAttribute('aria-expanded'), focus: document.activeElement.id }));
    check(k.open === 'true' && k.focus === 'me-sec-settings-btn', 'Enter on a section\'s button opens it, and focus stays on the button', k);
    await p.keyboard.press('Space');
    k = await p.evaluate(() => ({ open: document.getElementById('me-sec-settings-btn').getAttribute('aria-expanded'), focus: document.activeElement.id }));
    check(k.open === 'false' && k.focus === 'me-sec-settings-btn', 'Space closes it again, focus still on the button', k);
    await p.keyboard.press('Tab');
    k = await p.evaluate(() => document.activeElement.id);
    check(k === 'me-sec-community-btn', 'Tab from a closed section\'s button goes to the next section\'s button, not into the closed section', k);
    const ring = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; });
    check(ring, 'a section\'s button shows a visible focus outline');

    /* kept: across a render and a reload, and nothing else */
    await p.click('#me-sec-settings-btn');
    await p.evaluate(() => TR.render());
    k = await p.evaluate(() => document.getElementById('me-sec-settings-btn').getAttribute('aria-expanded'));
    check(k === 'true', 'an open section stays open after a new render', k);
    const was = await p.evaluate(() => [...document.querySelectorAll('.me-sec-btn')].map((b) => b.dataset.meSec + ':' + b.getAttribute('aria-expanded')));
    await p.reload(); await p.waitForSelector('#me-sec-settings-btn');
    const kept = await p.evaluate(() => ({ open: [...document.querySelectorAll('.me-sec-btn')].map((b) => b.dataset.meSec + ':' + b.getAttribute('aria-expanded')), raw: localStorage.getItem('trialrun.me.v1') }));
    check(JSON.stringify(kept.open) === JSON.stringify(was) && kept.open.includes('settings:true') && kept.open.includes('community:false'), 'which sections are open is kept across a reload', { was, now: kept.open });
    const raw = JSON.parse(kept.raw || '{}');
    check(Object.keys(raw).sort().join() === 'badges,folds,open,v' && !/@|Biscuit/.test(kept.raw), 'only which sections and disclosures are open is kept (trialrun.me.v1), nothing personal', kept.raw);

    /* a choice inside a section: re-rendered with the section open and focus on the same control */
    await p.waitForSelector('#sim-settings-me', { state: 'attached', timeout: 15000 });
    await ME.openMeFor(p, '#sim-settings-me [data-sim-set="difficulty:gentle"]');
    await p.focus('#sim-settings-me [data-sim-set="difficulty:gentle"]');
    await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    k = await p.evaluate(() => ({ sel: document.activeElement && document.activeElement.dataset.simSet, pressed: document.querySelector('#sim-settings-me [data-sim-set="difficulty:gentle"]').getAttribute('aria-pressed'), open: document.getElementById('me-sec-settings-btn').getAttribute('aria-expanded'), inSettings: !!document.querySelector('#me-sec-settings-body > #sim-settings-me') }));
    check(k.sel === 'difficulty:gentle' && k.pressed === 'true' && k.open === 'true' && k.inSettings, 'Play settings (drawn after the first screen) sit in Settings; choosing one by keyboard keeps the section open and focus on the choice', k);

    /* "More" disclosures */
    const more = await p.evaluate(() => [...document.querySelectorAll('#view details.me-more')].map((d) => ({ key: d.dataset.meFold, open: d.open, label: d.querySelector('summary').textContent })));
    check(['me-pup-card:looks', 'me-settings:rules', 'me-settings:sound', 'sim-settings-me:play', 'nt-me:more'].every((x) => more.some((m) => m.key === x && !m.open)), `the tall cards keep their less used options behind closed "More" disclosures (${more.map((m) => m.label).join('; ')})`, more);
    const seen = () => p.evaluate(() => document.querySelector('#sim-settings-me [data-sim-set="motion:off"]').checkVisibility());
    const hidden = await seen();
    await p.click('#sim-settings-me details.me-more > summary');
    const shown = await seen();
    await p.evaluate(() => TR.render());
    const still = await p.evaluate(() => document.querySelector('#sim-settings-me details.me-more').open);
    check(!hidden && shown && still, '"More play options" shows the motion setting when opened, and stays open after a render');

    /* badges */
    await p.click('#me-sec-progress-btn[aria-expanded="false"]').catch(() => {});
    const bd = await p.evaluate(() => { const shelf = document.getElementById('me-badge-shelf'), b = document.querySelector('[data-me-badges]'); return { all: shelf.children.length, shown: [...shelf.children].filter((li) => li.getClientRects().length).length, words: [...shelf.querySelectorAll('li > .small')].filter((x) => x.getClientRects().length).length, expanded: b && b.getAttribute('aria-expanded'), label: b && b.textContent, controls: b && b.getAttribute('aria-controls') }; });
    check(bd.shown === 6 && bd.words === 0 && bd.expanded === 'false' && bd.controls === 'me-badge-shelf' && /See all \d+ badges/.test(bd.label), `badges show as a compact grid of 6 of ${bd.all}, with "${bd.label}"`, bd);
    await p.click('[data-me-badges]');
    const bd2 = await p.evaluate(() => { const shelf = document.getElementById('me-badge-shelf'), b = document.querySelector('[data-me-badges]'); return { shown: [...shelf.children].filter((li) => li.getClientRects().length).length, words: [...shelf.querySelectorAll('li > .small')].filter((x) => x.getClientRects().length).length, expanded: b.getAttribute('aria-expanded'), focus: document.activeElement === b }; });
    check(bd2.shown === bd.all && bd2.words === bd.all && bd2.expanded === 'true' && bd2.focus, '"See all" shows every badge with its words, and keeps focus', bd2);
    await p.click('[data-me-badges]');

    /* a card that arrives later goes into its section; one that names no section into the first */
    const late = await p.evaluate(() => new Promise((res) => {
      TR.registerMeCard('zz-late', 'community');
      const start = document.getElementById('me-start');
      start.insertAdjacentHTML('beforebegin', '<div class="card" id="zz-late"><h2>Late card</h2><h3>Inside</h3></div><div class="card" id="zz-free"><h3>No section</h3></div>');
      setTimeout(() => res({ late: document.getElementById('zz-late').parentElement.id, head: document.querySelector('#zz-late > :first-child').tagName, inner: document.querySelector('#zz-late > :nth-child(2)').tagName, free: document.getElementById('zz-free').parentElement.id }), 50);
    }));
    check(late.late === 'me-sec-community-body' && late.head === 'H3' && late.inner === 'H4' && late.free === 'me-sec-progress-body', 'a card added after the first render goes into the section it names, its headings an h3 and h4; one that names none goes into the first section', late);
    await p.evaluate(() => TR.render());

    /* buttons and code that send someone to a particular card */
    await p.evaluate(() => { TR.meSecAll(false); TR.go('lifecycle'); });
    await p.click('[data-go="me"][data-me="lc-me"]'); await p.waitForTimeout(50);
    let to = await p.evaluate(() => { const c = document.getElementById('lc-me'), v = document.getElementById('view'); return { view: TR.S.view, open: document.getElementById('me-sec-reminders-btn').getAttribute('aria-expanded'), top: Math.round(c.getBoundingClientRect().top - v.getBoundingClientRect().top), focus: document.activeElement === c.querySelector('h3') }; });
    check(to.view === 'me' && to.open === 'true' && Math.abs(to.top) <= 2 && to.focus, '"Back" from Messages opens the reminders section, scrolls to the Messages card and puts focus on its heading', to);
    await p.evaluate(() => { TR.meSecAll(false); TR.go('road'); TR.go('me'); TR.showMeCard('ci-me'); });
    to = await p.evaluate(() => ({ open: document.getElementById('me-sec-reminders-btn').getAttribute('aria-expanded'), seen: (() => { const r = document.getElementById('ci-me').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })() }));
    check(to.open === 'true' && to.seen, 'showMeCard (after check-ins and research send someone back to Me) opens the card\'s section and shows the card', to);
    await p.evaluate(() => { TR.meSecAll(false); TR.go('road'); });
    await p.evaluate(() => TR.go('learn'));
    const settingsLink = await p.evaluate(() => { TR.S.local.area = ''; TR.go('local'); return !!document.querySelector('[data-go="me"][data-me="me-settings"]'); });
    if (settingsLink) {
      await p.click('[data-go="me"][data-me="me-settings"]'); await p.waitForTimeout(50);
      to = await p.evaluate(() => ({ open: document.getElementById('me-sec-settings-btn').getAttribute('aria-expanded'), focus: document.activeElement === document.querySelector('#me-settings h3') }));
      check(to.open === 'true' && to.focus, 'the Me settings link in Local help opens Settings and puts focus on the Settings card', to);
    }
    await ctx.close();
  }

  /* ---------- 3. Accessibility at 320 px, light and dark; reduced motion ---------- */
  for (const scheme of ['light', 'dark']) {
    const { ctx, p } = await mk({ flags: FLAGS, width: 320, scheme, reducedMotion: 'reduce' });
    await axe(p, `320 px ${scheme}, as it opens`);
    await ME.openAllMe(p); await p.waitForTimeout(100);
    await axe(p, `320 px ${scheme}, everything open`);
    const wide = await p.evaluate(() => { const v = document.getElementById('view'), max = v.getBoundingClientRect().right + 1; return [...v.querySelectorAll('.me-toc, .me-toc *, .me-sec, .me-sec-btn, .me-sec-btn *, .me-sec-body > .card, details.me-more, details.me-more > summary')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > max).map((e) => (e.id || e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().right)); });
    check(!wide.length && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `320 px ${scheme}: nothing on Me is wider than the screen`, wide);
    if (scheme === 'light') {
      await p.click('#me-sec-community-btn'); await p.click('#me-sec-community-btn');
      const anim = await p.evaluate(() => document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.me-secs, .me-toc')).length);
      /* (the sections' own parts; what is inside a card is its feature's) */
      const trans = await p.evaluate(() => [...document.querySelectorAll('.me-toc, .me-toc *, .me-sec, .me-sec-h, .me-sec-btn, .me-sec-btn *, .me-sec-body, details.me-more, details.me-more > summary, [data-me-badges], #me-badge-shelf > li')].filter((e) => parseFloat(getComputedStyle(e).transitionDuration) > 0 || getComputedStyle(e).animationName !== 'none').map((e) => e.className.baseVal || e.className || e.tagName));
      check(!anim && !trans.length, 'with reduced motion nothing animates as sections, disclosures and badges open and close', { anim, trans });
    }
    await ctx.close();
  }

  /* ---------- 4. German and Welsh ---------- */
  const EN = { progress: 'Your puppy and progress', reminders: 'Reminders and notifications', settings: 'Settings and accessibility', community: 'Community and partners', account: 'Account, privacy and data' };
  for (const lang of ['de', 'cy']) {
    const { ctx, p } = await mk({ flags: FLAGS, lang });
    const s = await ME.meStructure(p);
    structureOk(s, `${lang} 390px`);
    const names = await p.evaluate(() => [...document.querySelectorAll('.me-sec-btn')].filter((b) => !b.closest('[hidden]')).map((b) => [b.dataset.meSec, b.querySelector('.me-sec-t').textContent, b.querySelector('.me-sec-st').textContent, document.querySelector(`.me-toc a[data-me-toc="${b.dataset.meSec}"]`).textContent]));
    check(names.every(([sec, title, status, link]) => title && title !== EN[sec] && link === title && status.length > 3) && p.fetched.some((u) => new RegExp(lang + '/strings-megroups\\.json').test(u)), `${lang}: section names, the contents list and statuses are in ${lang === 'de' ? 'German' : 'Welsh'}`, names);
    const h = await ME.meHeights(p);
    report.push(`${lang} 390px: as it opens ${h.now} px (${(h.now / h.screen).toFixed(1)} screens), all closed ${h.closed} px (${(h.closed / h.screen).toFixed(1)}), all open ${h.open} px (${(h.open / h.screen).toFixed(1)})`);
    console.log('Me heights, ' + report[report.length - 1]);
    check(h.closed <= 4 * h.screen, `${lang}: with every section closed, Me is under 4 phone screens (${h.closed} px)`);
    await axe(p, `${lang} 390 px light, as it opens`);
    await ctx.close();
  }

  /* ---------- 5. Accounts: signed in or not, never the email ---------- */
  {
    const { ctx, p } = await mk({ flags: { meGroups: true, sim2: false }, cloud: true });
    await p.waitForSelector('#acct', { state: 'attached' });
    let st = await p.evaluate(() => ({ status: document.getElementById('me-sec-account-st').textContent, sec: document.getElementById('acct').closest('.me-sec').id }));
    check(st.status === 'Signed in' && st.sec === 'me-sec-account', 'the account card sits in "Account, privacy and data", whose status says "Signed in" (not the email address)', st);
    await ME.openMeFor(p, '[data-act="aout"]');
    await p.click('[data-act="aout"]'); await p.waitForTimeout(200);
    st = await p.evaluate(() => document.getElementById('me-sec-account-st').textContent);
    check(st === 'Not signed in', 'signed out, the status says "Not signed in"', st);
    const s = await ME.meStructure(p);
    structureOk(s, 'only meGroups and accounts on');
    await ctx.close();
  }

  await b.close(); web.close();
  console.log('\n' + report.join('\n'));
  if (errs.length) { console.error([...new Set(errs)].join('\n')); process.exit(1); }
  console.log('me-groups: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
