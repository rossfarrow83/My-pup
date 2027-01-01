/* Used by tests/a11y.js, loaded with `node -r` into another test suite (account, admin, analytics, partners...):
   after each top-level page action of that suite (goto, click, fill, check, selectOption, reload) it runs axe on the
   page as it is, in light and dark mode and at 320 and 1280 px wide, then puts the page back as it was. Each distinct
   screen is checked once. Violations are written, one JSON line each, to the file named by A11Y_OUT.
   This reuses the stand-ins those suites already have (accounts, the admin database, the partner service, live
   households, payments), so the screens behind them are checked without copying them here. */
const pw = require('playwright');
const fs = require('fs'), path = require('path');
const { AxeBuilder } = require(path.join(__dirname, '..', '..', 'node_modules', '@axe-core', 'playwright'));
const { TAGS, falsePositive } = require('./a11y-rules');
const OUT = process.env.A11Y_OUT, SUITE = process.env.A11Y_SUITE || '';
const seen = new Set();
let busy = false;

async function axe(p) {
  let timer;
  const r = await Promise.race([new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze(), new Promise((res) => { timer = setTimeout(() => res(null), 8000); })]);
  clearTimeout(timer);
  return r;
}
async function scan(p, why) {
  if (busy || p.isClosed()) return;
  const url = p.url(); if (!/^https?:\/\/localhost[:/]/.test(url)) return;   /* our pages only, not a stand-in for Stripe */
  busy = true;
  try {
    /* The same screen (ignoring numbers, which change with the clock) is checked once. */
    const sig = await p.evaluate(() => { const s = location.pathname + '|' + document.body.innerHTML.replace(/\d+/g, '#'); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }).catch(() => null);
    if (sig === null || seen.has(sig)) return;
    seen.add(sig);
    /* A scroll the app has just started (a card brought into view smoothly) ends first: resized in the middle of it,
       the screen would be left half way (with the tablet layouts, wideLayouts, the place on the screen is kept across
       a resize), not as the person would see it. Until nothing has moved for 150 ms; at most 1.5 s.
       The same for anything that can be tapped and is still moving, and for a one-off animation still playing (a card
       sliding or fading in, a button's bounce): axe measures where a target is and how far it is from the next one
       (target-size) and the colours as drawn (color-contrast), so caught half way it reports a screen nobody sees at
       rest (docs/ci.md, "Flaky checks"). Endless decorative loops, and animations that would outlast the wait, are left
       alone (the motion checks in tests/a11y.js cover them), and so is the simulation's puppy, which walks for as long as the day runs: what it can overlap is
       the documented exception in tests/lib/a11y-rules.js. */
    /* a demo tour stop still setting up (scripts/demo/demo.js marks <html data-demo-busy> until its step has loaded
       and scrolled): checked once it is done, or the widths below would move the page under it (seen on GitHub: the
       pilot trends stop left under the banner). At most 20 s, then checked as it is. */
    for (let i = 0; i < 100; i++) { const busy = await p.evaluate(() => document.documentElement.hasAttribute('data-demo-busy')).catch(() => false); if (!busy) break; await new Promise((r) => setTimeout(r, 200)); }
    {
      /* read from here, not timed in the page: a suite may have the page's clock stopped (page.clock) */
      const pos = () => p.evaluate(() => {
        const scroll = [...document.querySelectorAll('*')].map((e) => e.scrollTop).join();
        const TAP = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [tabindex]:not([tabindex="-1"])';
        const boxes = [...document.querySelectorAll(TAP)].filter((e) => !e.closest('.sim-pup')).map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); }).join(';');
        /* one-off animations that end within the wait; a longer one (the Me puppy's zoomies, 5.8 s) counts as a loop */
        const playing = document.getAnimations().filter((a) => { if (a.playState !== 'running' || !a.effect || (a.effect.target && a.effect.target.closest && a.effect.target.closest('.sim-pup'))) return false; const t = a.effect.getComputedTiming(); return Number.isFinite(t.endTime) && t.endTime - (t.localTime || 0) <= 1500; }).length;
        return { at: scroll + '|' + boxes, playing };
      }).catch(() => null);
      let last = await pos(), still = 0;
      for (let i = 0; i < 20 && still < 2; i++) { await new Promise((r) => setTimeout(r, 75)); const now = await pos(); if (!now) break; still = last && now.at === last.at && !now.playing ? still + 1 : 0; last = now; }
    }
    const vp = p.viewportSize();
    /* where the app's screen is scrolled to (it scrolls inside its own container, not the page): the widths below can
       clamp that (a shorter screen at 1280 px), so it is put back after, as the suite left it. So is the page's own
       scroll, for pages that scroll as a whole (the admin, the website). */
    const at = await p.evaluate(() => { const doc = [document.scrollingElement, document.documentElement, document.body]; window.__a11yAt = [...document.querySelectorAll('*')].filter((e) => !doc.includes(e) && (e.scrollTop || e.scrollLeft)).map((e) => [e, e.scrollLeft, e.scrollTop]); window.__a11yWin = [scrollX, scrollY]; return true; }).catch(() => null);
    const view = await p.evaluate(() => (window.TR && TR.S ? TR.S.view : location.pathname.split('/').slice(-2).join('/') + location.hash)).catch(() => '');
    /* No transitions while the width changes and back: a position in % would otherwise glide from where it was at
       1280px for a second after the check, and the suite's own layout checks would catch it half way. */
    await p.evaluate(() => { const st = document.createElement('style'); st.id = 'a11y-no-transition'; st.textContent = '*, *::before, *::after { transition: none !important; }'; document.head.appendChild(st); }).catch(() => {});
    /* Me in sections (meGroups, on as shipped): axe skips hidden content, so Me's closed sections are shown for the
       check and closed again after it. Only the attributes are changed (not kept on the phone, no event, focus left
       where it is); the "More ..." disclosures stay as they are, since opening one is kept on the phone. */
    const meShut = await p.evaluate(() => {
      const out = [];
      for (const b of document.querySelectorAll('#view .me-sec-btn[aria-expanded="false"]')) {
        const body = document.getElementById(b.getAttribute('aria-controls'));
        if (!body || !body.hasAttribute('hidden')) continue;
        out.push([b.id, body.id, body.getAttribute('hidden')]);
        b.setAttribute('aria-expanded', 'true'); body.removeAttribute('hidden');
      }
      return out;
    }).catch(() => []);
    try {
      /* both schemes at 320 px first, then both at 1280: axe runs as soon as the width is set, and the app answers a
         change of width in its own time (the game's bar and rooms redrawn for the new size, the tablet layouts'
         handlers). 320 straight after 1280 could be caught half way on a slow machine (seen on GitHub: the paused
         game's room buttons, dark, 320 px); from the suite's own phone width to 320 the layout barely changes. A wait
         after each width (tried on 1 January) made the scans slow enough to time out suites' own waits. */
      for (const width of [320, 1280]) for (const scheme of ['light', 'dark']) {
        await p.emulateMedia({ colorScheme: scheme });
        if (vp) await p.setViewportSize({ width, height: vp.height });
        const r = await axe(p);
        if (!r || !/^https?:\/\/localhost[:/]/.test(r.url)) continue;   /* the click may have gone on to the stand-in */
        for (const v of r.violations) for (const n of v.nodes) {
          if (await falsePositive(p, v.id, n)) continue;
          fs.appendFileSync(OUT, JSON.stringify({ suite: SUITE, rule: v.id, impact: v.impact, target: n.target.join(' '), html: n.html.slice(0, 160), msg: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 200), where: `${SUITE}:${view} ${scheme} ${width} (after ${why})` }) + '\n');
        }
      }
    } finally {
      if (meShut.length) await p.evaluate((shut) => { for (const [b, body, h] of shut) { const x = document.getElementById(b), y = document.getElementById(body); if (x && y) { x.setAttribute('aria-expanded', 'false'); y.setAttribute('hidden', h); } } }, meShut).catch(() => {});
      await p.emulateMedia({ colorScheme: null }).catch(() => {});
      if (vp) await p.setViewportSize(vp).catch(() => {});
      /* and the page's own scroll (the admin, the website), which the widths move too (clamped, or the browser's scroll
         anchoring): seen on GitHub, the demo's pilot trends left under its banner after a check */
      if (at) await p.evaluate(() => { for (const [e, x, y] of window.__a11yAt || []) e.scrollTo({ left: x, top: y, behavior: 'instant' }); delete window.__a11yAt;
        if (window.__a11yWin) { window.scrollTo({ left: window.__a11yWin[0], top: window.__a11yWin[1], behavior: 'instant' }); delete window.__a11yWin; } }).catch(() => {});
      await p.evaluate(() => { void document.body.offsetHeight; const st = document.getElementById('a11y-no-transition'); if (st) st.remove(); }).catch(() => {});
    }
  } catch (e) { /* the page went away mid-check */ } finally { busy = false; }
}
function wrapPage(p) {
  if (p.__a11y) return p; p.__a11y = true;
  for (const m of ['goto', 'click', 'fill', 'check', 'selectOption', 'reload']) {
    const orig = p[m]; if (typeof orig !== 'function') continue;
    p[m] = async function (...a) { const r = await orig.apply(this, a); await scan(p, m + ' ' + String(a[0]).slice(0, 50)); return r; };
  }
  return p;
}
function wrapCtx(c) {
  if (c.__a11y) return c; c.__a11y = true;
  const np = c.newPage.bind(c); c.newPage = async (...a) => wrapPage(await np(...a));
  return c;
}
if (process.env.A11Y_COUNT) process.on('exit', () => fs.writeFileSync(process.env.A11Y_COUNT, String(seen.size)));
const launch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (...a) => {
  const b = await launch(...a);
  const nc = b.newContext.bind(b); b.newContext = async (...x) => wrapCtx(await nc(...x));
  const np = b.newPage.bind(b); b.newPage = async (...x) => wrapPage(await np(...x));
  return b;
};
