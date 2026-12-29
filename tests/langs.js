/* More languages and a US edition (usEdition and regionalGerman flags; docs/i18n/us-edition.md,
   docs/i18n/regional-german.md, docs/langs.md).
   0. Without a browser: the translation memory check passes (scripts/tm.mjs check), and in a copy of the content a
      changed English text makes its translation stale, the XLIFF and CSV exports carry it, an import with a wrong
      placeholder writes nothing, a good import writes the translation and it is no longer stale. The en-US rules leave
      no British spelling in any wording file beyond the allow-list (names kept on purpose), keep placeholders and
      markup, and put US units beside metric figures; de-CH leaves no ß in any German wording or content file.
   1. Flags off (as shipped): German in Zurich and English in the United States are exactly as before: no module or
      file of this feature is fetched, the Swiss wording keeps ß, the US place has its three rules and says "licence",
      dates stay en-GB, and with payments on the US sees the UK price as before.
   2. regionalGerman on: German in Zurich has no ß and Swiss quotes in its wording and content, html lang de-CH, the
      note in Settings; Austria has the same wording as Germany (no Januar to change) and Jänner in dates; Bremen and
      English in Zurich are unchanged; a wording key replaced for de-CH in regional-german.json shows only there;
      changing the place in Settings offers a reload, which brings the other variant; axe, 320 px, light and dark.
   3. usEdition on: English in the United States has US spelling in what is on screen and in every wording key, html
      lang en-US and M/D dates, the place card's extra rules (To check, each with its sources, opening in a new tab),
      "license"; English in England is unchanged; German in the United States sees the extra rules in German and no
      spelling change; with payments on, the US sees no price (no USD market), and a USD market in prices.json shows
      its price; the UK price is unchanged; axe, 320 px, light and dark, keyboard.
   Run with: NODE_PATH=$(npm root -g) node tests/langs.js */
const { chromium } = require('playwright');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): opens the section holding a control first */
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const REPO = path.join(__dirname, '..'), ROOT = path.join(REPO, 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const read = (loc, f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', loc, f), 'utf8'));
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };
const wordingFiles = (loc) => fs.readdirSync(path.join(ROOT, 'content', loc)).filter((f) => /^strings(-[\w-]+)?\.json$/.test(f)).sort();
const EN_KEYS = Object.keys(Object.assign({}, ...wordingFiles('en').map((f) => read('en', f)))).filter((k) => !/^portal\./.test(k));
const US = read('en', 'us-edition.json'), RG = read('en', 'regional-german.json');

/* British spellings that US English writes differently: patterns, minus the words they catch that are the same in both. */
const BRIT = [/\w+our(s|ed|ing|ite|ites|able|ful|hood|ist|ists|al|ally)?$/, /\w{2,}(is|ys)(e|ed|es|ing|ation|ations|er|ers|able)$/, /\w+(tre|tres)$/,
  /^(licence|licences|offence|offences|defence|pretence)$/, /(ae|oe)/,
  /^(cancel|label|model|travel|level|fuel|counsel|signal|channel|tunnel|equal|dial|pedal|total|jewel|duel|rival|shovel|panel|quarrel|marvel)l(ed|ing|er|ers|or|ors|ous)$/,
  /^(grey|mould|mouldy|practis\w*|programme\w*|kerb|tyres?|enrol\w*|fulfil|fulfilment|judgement\w*|ageing|catalogue|cheque|aluminium|pyjamas|sceptic\w*|plough|draught|manoeuvr\w*|mums?|learnt|towards|enquir\w*|storey|jewellery|instalment|skilful)$/];
const ALLOW = new Set(('our ours your yours hour hours four tour tours pour flour sour detour contour devour exercise exercised exercises exercising advise advised advises advising advertise advertised advertises advertising advertisement advertisements otherwise ' +
  'promise promised promises praise praised praises premise premises surprise surprised surprises surprising surprisingly noise noises rise rises raise raised raises raising arise arises ' +
  'wise likewise expertise franchise merchandise revise revised supervise supervised supervising televise devise disguise compromise compromised chastise concise precise paradise poise ' +
  'cruise bruise bruised bruises reprise enterprise despise apprise analysis paralysis does doesn doe shoe shoes toe toes canoe oboe goes heroes potatoes tomatoes echoes vetoes aerial ' +
  'aerobic israel michael aesthetic acre genre ogre massacre mediocre macabre whoever however').split(' '));
const KEEP = US.keep.map((k) => k.text);
function britishIn(text) {
  let s = String(text).replace(/\{\w+\}|<[^>]*>/g, ' ');
  for (const k of KEEP) s = s.split(k).join(' ');
  return (s.match(/\p{L}+/gu) || []).map((w) => w.toLowerCase()).filter((w) => !ALLOW.has(w) && BRIT.some((r) => r.test(w)));
}

(async () => {
  const T = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/features/langs/text.js')).toString('base64'));

  /* ---------- 0. Without a browser ---------- */
  {
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/tm.mjs'), 'check'], { encoding: 'utf8' });
    check(r.status === 0, 'translation memory: scripts/tm.mjs check passes (no structural problems)', (r.stdout + r.stderr).slice(-600));
    /* A copy of the content and the baseline, so nothing real is changed. */
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-')), content = path.join(tmp, 'content'), base = path.join(tmp, 'baseline.json');
    fs.cpSync(path.join(ROOT, 'content'), content, { recursive: true });
    fs.copyFileSync(path.join(REPO, 'docs/i18n/tm-baseline.json'), base);
    const tm = (...a) => spawnSync(process.execPath, [path.join(REPO, 'scripts/tm.mjs'), ...a, '--content', content, '--baseline', base], { encoding: 'utf8' });
    const KEY = 'me.settings';
    const enS = JSON.parse(fs.readFileSync(path.join(content, 'en/strings.json'), 'utf8')); enS[KEY] = enS[KEY] + ' and more'; fs.writeFileSync(path.join(content, 'en/strings.json'), JSON.stringify(enS, null, 2) + '\n');
    let out = tm('report', '--locale', 'de', '--all');
    check(out.status === 0 && new RegExp('stale:\\n\\s+strings\\.json#' + KEY.replace('.', '\\.')).test(out.stdout), 'translation memory: a changed English text makes its translation stale', out.stdout.slice(0, 400));
    check(tm('check').status === 0, 'translation memory: stale and untranslated texts are not failures');
    out = tm('export', '--locale', 'de', '--only', 'stale', '--out', path.join(tmp, 'de.xlf'));
    const xlf = fs.readFileSync(path.join(tmp, 'de.xlf'), 'utf8');
    check(/<xliff xmlns="urn:oasis:names:tc:xliff:document:2\.0" version="2\.0" srcLang="en" trgLang="de">/.test(xlf) && xlf.includes(`name="strings.json#${KEY}"`) && /<note category="state">stale<\/note>/.test(xlf) && (xlf.match(/<unit /g) || []).length === 1, 'translation memory: the XLIFF 2.0 export has the stale text with its state and source hash');
    tm('export', '--locale', 'de', '--format', 'csv', '--only', 'stale', '--out', path.join(tmp, 'de.csv'));
    const csv = fs.readFileSync(path.join(tmp, 'de.csv'), 'utf8');
    check(/^﻿?key,file,state,status,reviewer,source_hash,source,target/.test(csv) && csv.includes(KEY), 'translation memory: the CSV export has the same text');
    const deS = () => JSON.parse(fs.readFileSync(path.join(content, 'de/strings.json'), 'utf8'));
    const before = deS()[KEY];
    fs.writeFileSync(path.join(tmp, 'bad.xlf'), xlf.replace(/<target>[^<]*<\/target>/, '<target>Einstellungen {oops}</target>'));
    out = tm('import', path.join(tmp, 'bad.xlf'), '--locale', 'de');
    check(out.status === 1 && /placeholders/.test(out.stderr) && deS()[KEY] === before, 'translation memory: an import with a placeholder the English does not have writes nothing', out.stderr.slice(0, 300));
    fs.writeFileSync(path.join(tmp, 'good.xlf'), xlf.replace(/<target>[^<]*<\/target>/, '<target>Einstellungen und mehr</target>'));
    out = tm('import', path.join(tmp, 'good.xlf'), '--locale', 'de');
    check(out.status === 0 && deS()[KEY] === 'Einstellungen und mehr', 'translation memory: a good import writes the translation', out.stdout + out.stderr);
    out = tm('report', '--locale', 'de', '--all');
    check(!out.stdout.includes('strings.json#' + KEY), 'translation memory: once imported it is recorded and no longer stale');
    fs.rmSync(tmp, { recursive: true, force: true });

    /* en-US over every English wording file */
    const usRules = T.textRules('en-US', { us: US });
    const left = [], broken = [];
    for (const f of wordingFiles('en')) {
      const en = read('en', f), out2 = T.mapText(f.replace('.json', ''), en, usRules);
      for (const k of Object.keys(en)) {
        if (/^portal\./.test(k)) continue;
        const a = typeof en[k] === 'object' ? Object.values(en[k]) : [en[k]], b = typeof out2[k] === 'object' ? Object.values(out2[k]) : [out2[k]];
        b.forEach((v, i) => {
          for (const w of britishIn(v)) left.push(k + ': ' + w);
          const ph = (s) => [...String(s).matchAll(/\{\w+\}|<[^>]*>/g)].map((m) => m[0]).join('');
          if (ph(v) !== ph(a[i])) broken.push(k);
        });
      }
    }
    check(left.length === 0, `en-US: no British spelling left in any wording file (${EN_KEYS.length} keys) beyond the allow-list and the names kept`, left.slice(0, 20));
    check(broken.length === 0, 'en-US: placeholders and markup are never changed', broken.slice(0, 10));
    const w = T.wordMapper({ colour: 'color', behaviour: 'behavior', grey: 'gray' }, ['Animal Behaviour and Training Council']);
    check(w('Colour, BEHAVIOUR, greyhound, grey; the Animal Behaviour and Training Council') === 'Color, BEHAVIOR, greyhound, gray; the Animal Behaviour and Training Council', 'en-US: whole words only, case kept, names on the keep list unchanged');
    const u = T.unitMapper(US.units);
    check(u('at least 40 cm tall or 20 kg; 5 to 10 kg; 25°C; 3 kg (7 lb)') === 'at least 40 cm (16 in) tall or 20 kg (44 lb); 5 to 10 kg (11 to 22 lb); 25°C (77°F); 3 kg (7 lb)', 'en-US: US units beside the metric figure, once', u('at least 40 cm tall or 20 kg; 5 to 10 kg; 25°C; 3 kg (7 lb)'));
    check(US.vocabulary.every((v) => v.apply === false) && US.items.every((r) => r.checked === 0 && r.status === 'draft'), 'en-US: vocabulary candidates are not applied, and every extra US rule is To check and a draft');
    check(US.items.filter((r) => r.sources).every((r) => r.sources.every((s) => /^https:\/\/[\w.-]+\.(gov)\//.test(s.url))) && US.items.filter((r) => (r.sources || []).length).length === 3, 'en-US: the extra rules cite official .gov sources (the state rule cites none and names no state)');
    check(!/\b(Alabama|Alaska|Arizona|California|Colorado|Florida|Georgia|Illinois|Michigan|New York|Ohio|Pennsylvania|Texas|Virginia|Washington)\b/.test(JSON.stringify(US.items)), 'en-US: no state is named');

    /* de-CH over every German file */
    const chRules = T.textRules('de-CH', { de: RG });
    const withSz = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'content/de')).filter((x) => x.endsWith('.json') && x !== 'regional-german.json')) {
      const s = JSON.stringify(T.mapText(f.replace('.json', ''), read('de', f), chRules));
      if (/[ßẞ]/.test(s)) withSz.push(f + ': ' + s.slice(Math.max(0, s.search(/[ßẞ]/) - 60), s.search(/[ßẞ]/) + 10));
    }
    check(withSz.length === 0, 'de-CH: no ß in any German wording or content file', withSz.slice(0, 5));
    check(T.swissQuotes('P für „Prüfung bestanden“, “English”') === 'P für «Prüfung bestanden», “English”', 'de-CH: German quotes become Swiss ones, English quotes stay');
    check(T.variantFor({ locale: 'de', place: 'ch-zh', flags: { regionalGerman: true }, places: RG.variants }) === 'de-CH' && T.variantFor({ locale: 'de', place: 'at', flags: { regionalGerman: true }, places: RG.variants }) === 'de-AT' &&
      T.variantFor({ locale: 'de', place: 'de-hb', flags: { regionalGerman: true }, places: RG.variants }) === '' && T.variantFor({ locale: 'en', place: 'ch-zh', flags: { regionalGerman: true, usEdition: true }, places: RG.variants }) === '' &&
      T.variantFor({ locale: 'de', place: 'ch-zh', flags: {}, places: RG.variants }) === '' && T.variantFor({ locale: 'en', place: 'us', flags: { usEdition: true } }) === 'en-US' && T.variantFor({ locale: 'de', place: 'us', flags: { usEdition: true } }) === '',
    'the variant follows the place and the language, and only with its flag');
    const places = read('en', 'places.json').items.map((p) => p.id);
    check(RG.variants.every((v) => v.places.every((p) => places.includes(p))) && RG.items.every((c) => c.status === 'draft' && c.check === 'native speaker'), 'the variants name real places, and every convention is a draft to check by a native speaker');
  }

  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const SAVE = (nation, locale) => ({ v: 1, view: 'me', onboard: { done: true, step: 'done' }, nation, locale, road: { place: true }, pup: { name: 'Biscuit', look: 1 }, match: { step: 0, a: {}, done: true } });
  const mk = async ({ flags = {}, nation = 'eng', locale = 'en', width = 390, scheme = 'light', prices = null, regional = null }) => {
    const ctx = await b.newContext({ viewport: { width, height: 800 }, locale: locale === 'de' ? 'de-DE' : 'en-GB', timezoneId: 'Europe/London', serviceWorkers: 'block', colorScheme: scheme });
    const asked = [];
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: 'application/json', body: '{}' }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de'] }, flags))});` }));
    if (prices) await ctx.route('**/content/en/prices.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(prices) }));
    if (regional) await ctx.route('**/content/*/regional-german.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(regional) }));
    await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, SAVE(nation, locale));
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|favicon|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.type() + ' ' + m.text()); });
    await p.goto(URL + '#me');
    /* Me in sections (meGroups): the Settings section, and the place's rules behind their "More" disclosure (both kept open on this phone) */
    await ME.openMeFor(p, '#juris', { timeout: 15000 }); await ME.openMeFor(p, '#view ul.rules');
    await p.waitForSelector('#juris');
    return { ctx, p, asked };
  };
  const ours = (asked) => asked.filter((u) => /features\/langs\/|strings-langs\.json|us-edition\.json|regional-german\.json/.test(u));
  /* Every wording key this page load has (wording files of features that are off are not loaded), as { key: text }. */
  /* The wording loaded on the page. Not the every-screen-size wording (devices.*): a phone in portrait loads it only
     when its window turns wide, which under tests/a11y.js (its hook draws each screen at 1280 px and back) happens on
     some pages and not others, so two pages would differ by those keys alone. */
  const wordsOf = (p) => p.evaluate((keys) => Object.fromEntries(keys.filter((k) => !/^devices\./.test(k) && TR.hasT(k)).map((k) => [k, TR.t(k, { count: 2 })])), EN_KEYS);
  const words = async (p) => Object.values(await wordsOf(p));
  const card = (p) => p.locator('#juris').locator('xpath=ancestor::div[contains(@class,"card")][1]');
  const axe = async (p, label) => {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).include('#view').analyze(), bad = [];
      for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
      check(!bad.length, `axe: no WCAG 2.2 AA violations on ${label} (${scheme})`, bad.slice(0, 6));
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const narrow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const usRulesShown = (p) => p.locator('.rules li').allInnerTexts();

  /* ---------- 1. Flags off ---------- */
  let plainCh, plainChMap, plainUsRules;
  {
    const { ctx, p, asked } = await mk({ nation: 'ch-zh', locale: 'de' });
    plainChMap = await wordsOf(p); plainCh = Object.values(plainChMap);
    check(ours(asked).length === 0, 'flags off: no module or file of this feature is fetched (German in Zurich)', ours(asked));
    check(plainCh.join('').includes('ß') && await p.evaluate(() => document.documentElement.lang) === 'de-CH', 'flags off: Swiss German wording keeps ß, and the formats are Swiss as before');
    check(!(await p.locator('#langs-in-use, #langs-reload').count()), 'flags off: no variant note in Settings');
    await ctx.close();
  }
  {
    const { ctx, p, asked } = await mk({ nation: 'us', flags: { payments: true } });
    plainUsRules = await usRulesShown(p);
    check(ours(asked).length === 0, 'flags off: nothing fetched (English in the United States)', ours(asked));
    check(plainUsRules.length === 3 && plainUsRules.some((x) => /licence/.test(x)) && !(await p.locator('#langs-us-rules').count()), 'flags off: the United States has its three rules, in British spelling', plainUsRules);
    check(await p.evaluate(() => document.documentElement.lang === 'en' && TR.LOCALE.intl === 'en-GB' && TR.formatDate(Date.UTC(2027, 2, 14), { day: 'numeric', month: 'numeric', year: 'numeric' }) === '14/03/2027'), 'flags off: html lang en and en-GB dates in the United States');
    await p.evaluate(() => TR.go('paywall'));
    await p.waitForSelector('.pay-price');
    check(/\$6\.99 a month/.test(await p.locator('.pay-price').first().innerText()), 'flags off, payments on: the United States sees the UK market price, as before');
    await ctx.close();
  }

  /* ---------- 2. regionalGerman ---------- */
  {
    const { ctx, p, asked } = await mk({ flags: { regionalGerman: true }, nation: 'ch-zh', locale: 'de', width: 320 });
    const chMap = await wordsOf(p), ch = Object.values(chMap);
    check(ours(asked).some((u) => /features\/langs\/index\.js/.test(u)), 'regionalGerman on: the module loads');
    check(await p.evaluate(() => TR.langsState().variant) === 'de-CH' && await p.evaluate(() => document.documentElement.lang) === 'de-CH', 'Zurich, German: the de-CH variant, html lang de-CH');
    check(!ch.join('').match(/[ßẞ]/), 'Zurich, German: no ß in any wording key', ch.filter((x) => /ß/.test(x)).slice(0, 3));
    const content = await p.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(TR.CONTENT).filter(([k]) => k !== 'regional-german'))));
    check(!/[ßẞ]/.test(content) && !/„/.test(content), 'Zurich, German: no ß and no „ in the loaded content');
    const sim = await p.evaluate(() => { try { const d = TR.simData(); const seen = new Set(); return JSON.stringify(d, (k, v) => (v && typeof v === 'object' ? (seen.has(v) ? undefined : (seen.add(v), v)) : v)); } catch (e) { return 'ERR ' + e.message; } });
    check(!/^ERR/.test(sim) && /Welpe/.test(sim) && !/[ßẞ]/.test(sim), "Zurich, German: the simulation's own German text has no ß either", sim.slice(0, 120));
    check(ch.some((x) => /«Prüfung bestanden»/.test(x)) && ch.some((x) => /\bmuss\b/.test(x)), 'Zurich, German: Swiss quotes and ss in the wording');
    const differ = Object.keys(plainChMap).filter((k) => chMap[k] !== T.swissQuotes(T.eszett(plainChMap[k])));
    check(differ.length === 0, 'Zurich, German: only ß and the quotes differ from the German', differ.slice(0, 3));
    check(/Schweizer Hochdeutsch/.test(await p.locator('#langs-in-use').innerText()), 'Zurich, German: Settings says which variant is used (draft)');
    check(await narrow(p), 'Zurich, German: nothing wider than 320 px');
    await axe(p, 'Settings with the Swiss variant');
    /* change the place to Bremen: a reload is offered, and brings plain German */
    await p.selectOption('#juris', 'de-hb');
    await p.waitForSelector('#langs-reload');
    check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'juris'), 'changing the place keeps focus on the place menu (no unexpected reload)');
    check(/neu geladen/.test(await p.locator('#langs-reload').innerText()), 'changing to Bremen offers a reload for the spelling');
    await axe(p, 'Settings with the reload offer');
    await p.keyboard.press('Tab');
    /* With Me in sections (meGroups), the place's rules sit behind a "More ..." disclosure between the menu and the offer. */
    if (await p.evaluate(() => !!document.activeElement && document.activeElement.matches('details.me-more > summary'))) await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === 'langsreload'), 'the reload button is next in the keyboard order (after the rules\' "More" disclosure, with Me in sections)');
    await Promise.all([p.waitForEvent('load'), p.keyboard.press('Enter')]);
    await p.waitForFunction(() => window.TR && TR.ready === true);
    check(await p.evaluate(() => TR.langsState().variant) === '' && (await words(p)).join('').includes('ß'), 'after the reload in Bremen: plain German, with ß');
    check(!(await p.locator('#langs-in-use, #langs-reload').count()), 'Bremen: no variant note');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { regionalGerman: true }, nation: 'at', locale: 'de' });
    const at = await wordsOf(p);
    check(await p.evaluate(() => TR.langsState().variant) === 'de-AT' && await p.evaluate(() => document.documentElement.lang) === 'de-AT', 'Austria, German: the de-AT variant');
    check(Object.keys(plainChMap).every((k) => at[k] === plainChMap[k]), 'Austria, German: the wording is the German wording (no Januar to change, no guessed words)');
    check(await p.evaluate(() => TR.formatDate(Date.UTC(2027, 0, 14), { month: 'long' })) === 'Jänner' && /Österreichisches Deutsch/.test(await p.locator('#langs-in-use').innerText()), 'Austria, German: Jänner in dates, and the note in Settings');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { regionalGerman: true, usEdition: true }, nation: 'ch-zh', locale: 'en' });
    check(await p.evaluate(() => TR.langsState().variant) === '' && !(await p.locator('#langs-in-use').count()), 'English in Zurich: no variant, nothing changes');
    await ctx.close();
  }
  {
    /* a wording key replaced for de-CH by a native speaker */
    const reg = JSON.parse(JSON.stringify(RG)); reg.variants.find((v) => v.id === 'de-CH').strings = { 'me.settings': 'Einstellungen (CH)' };
    const ch = await mk({ flags: { regionalGerman: true }, nation: 'ch-zh', locale: 'de', regional: reg });
    check(await ch.p.evaluate(() => TR.t('me.settings')) === 'Einstellungen (CH)', 'a wording key replaced for de-CH shows in Zurich');
    await ch.ctx.close();
    const at = await mk({ flags: { regionalGerman: true }, nation: 'at', locale: 'de', regional: reg });
    check(await at.p.evaluate(() => TR.t('me.settings')) === read('de', 'strings.json')['me.settings'], '... and not in Austria');
    await at.ctx.close();
  }

  /* ---------- 3. usEdition ---------- */
  {
    const { ctx, p, asked } = await mk({ flags: { usEdition: true, payments: true }, nation: 'us', width: 320 });
    check(ours(asked).some((u) => /strings-langs\.json/.test(u)) && await p.evaluate(() => TR.langsState().variant) === 'en-US', 'usEdition on: English in the United States uses en-US');
    check(await p.evaluate(() => document.documentElement.lang === 'en-US' && TR.formatDate(Date.UTC(2027, 2, 14), { day: 'numeric', month: 'numeric', year: 'numeric' }) === '3/14/2027'), 'en-US: html lang en-US and M/D dates');
    const allMap = await wordsOf(p), all = Object.keys(allMap), left = all.flatMap((k) => britishIn(allMap[k]).map((w) => k + ': ' + w));
    check(left.length === 0, `en-US: no British spelling in the app's wording (${all.length} keys, beyond the allow-list)`, left.slice(0, 10));
    check(await p.evaluate(() => TR.t('learn.lessons.practise') === 'Practice' && /clinical animal behaviorist/.test(TR.t('learn.lessons.draft_content_a_vet_and'))), 'en-US: Practise is Practice, behaviourist is behaviorist');
    const view = await p.locator('#view').innerText();
    check(britishIn(view).length === 0, 'en-US: no British spelling on the Me screen', britishIn(view));
    const rules = await usRulesShown(p);
    check(rules.length === 7 && rules.some((x) => /dog license/.test(x)) && rules.slice(3).every((x) => /^To check/.test(x)), 'en-US: the US place has its three rules and four more, all To check, with "license"', rules);
    const links = await p.locator('#langs-us-rules a').evaluateAll((as) => as.map((a) => [a.href, a.target, a.rel, a.innerText]));
    check(links.length === 6 && links.every(([h, tg, rel]) => /^https:\/\/www\.(cdc|aphis\.usda|federalregister|govinfo)\.gov\//.test(h) && tg === '_blank' && /noopener/.test(rel)), 'en-US: each extra rule shows its official sources, opening in a new tab that says so', links);
    check(await p.evaluate(() => /40 cm \(16 in\) tall or 20 kg \(44 lb\)/.test(JSON.stringify(TR.CONTENT.places))), 'en-US: content numbers get US units beside them (the North Rhine-Westphalia rule)');
    check(/US English/.test(await p.locator('#langs-in-use').innerText()), 'en-US: Settings says US English (draft)');
    check(await narrow(p), 'en-US: nothing wider than 320 px');
    await axe(p, 'Settings in the US edition');
    await p.evaluate(() => TR.go('paywall'));
    await p.waitForSelector('#view .alert');
    check(!(await p.locator('.pay-price').count()) && /not on sale in United States/.test(await p.locator('#view').innerText()), 'en-US, payments on, no USD market: no price is shown, the passes are "not on sale here yet"');
    await ctx.close();
  }
  {
    const prices = read('en', 'prices.json'); prices.items.push({ id: 'us-test', name: 'United States', country: 'US', currency: 'USD', onSale: true, places: ['us'], plan: 1299, seat: 700, withdrawal: 'uk', note: 'test stand-in', status: 'draft', reviewer: '', reviewedAt: '' });
    const { ctx, p } = await mk({ flags: { usEdition: true, payments: true }, nation: 'us', prices });
    await p.evaluate(() => TR.go('paywall'));
    await p.waitForSelector('.pay-price');
    check(/\$12\.99/.test(await p.locator('.pay-price').first().innerText()), 'en-US with a USD market in prices.json (a stand-in): its price, in dollars');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { usEdition: true, payments: true }, nation: 'eng' });
    check(await p.evaluate(() => TR.langsState().variant === '' && document.documentElement.lang === 'en' && TR.t('learn.lessons.practise') === 'Practise'), 'usEdition on, England: no variant, British spelling, html lang en');
    await p.evaluate(() => TR.go('paywall'));
    await p.waitForSelector('.pay-price');
    check(/\$6\.99 a month/.test(await p.locator('.pay-price').first().innerText()), 'usEdition on, England: the UK price, unchanged');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { usEdition: true }, nation: 'us', locale: 'de', width: 320 });
    const rules = await usRulesShown(p), deUs = read('de', 'us-edition.json').items.map((r) => r.text);
    check(await p.evaluate(() => TR.langsState().variant) === '' && rules.length === 7 && deUs.every((x) => rules.some((r) => r.includes(x))), 'German in the United States: the extra rules in German, no spelling change');
    check((await card(p).innerText()).includes(read('de', 'strings-langs.json')['langs.more_rules']), 'German in the United States: the heading in German');
    await axe(p, 'German Settings with the US rules');
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('\nlangs: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
