#!/usr/bin/env node
/* Store screenshots (docs/store-polish.md): the key screens of the app in the App Review demo state, at the exact
   pixel sizes the App Store and Google Play ask for, light mode, optionally with a caption band above each picture.
   Run it on your own computer; nothing here runs in CI. It serves www/ itself, blocks every other address (no
   sign-in, no network: the demo progress is put on the "phone" before the app starts) and writes PNG files to
   store-screenshots/ (gitignored).

     NODE_PATH=$(npm root -g) node scripts/store-screenshots.mjs                 the default devices, English
     ... --locale en,de,cy          German and Welsh too (drafts: docs/i18n/)
     ... --device iphone-6.9,android-phone   chosen devices (ids in scripts/store/screenshots.json); --device all for every one
     ... --screens road,learn       chosen screens
     ... --captions                 a caption band above each picture, from content/<locale>/store-captions.json (drafts)
     ... --format jpeg              JPEG instead of PNG (both stores take either; neither takes transparency)
     ... --out <folder>             somewhere else than store-screenshots/
     ... --list                     print the devices and screens, take nothing
     ... --check-captions           only check that every caption, in every language, fits the band (captionMax in
                                    screenshots.json, 65 characters; --caption-max <n> for another limit); take nothing

   Sizes, the demo state and the screens are in scripts/store/screenshots.json; check the sizes against the stores'
   current rules before each submission (the sources are in docs/store-polish.md). Every picture is checked after it is
   written: exact size, no alpha channel, a caption of at most three lines. With --captions, captions longer than
   captionMax are refused before anything is taken. The trial screen ("play": "simMidDay") plays the realistic puppy
   game to just after noon on its first key day, in a phone of its own, so the puppy and the action bar are in the
   picture, with every room button on screen and none under the action bar (checked again as the picture is taken). First-run tips are not in the pictures: the phone starts with the app's own marks for tips already seen
   (screenshots.json "seen", put over the demo state), as for someone who has used the app a while, and every picture
   is checked for a tip left showing. The Google Play feature graphic is scripts/feature-graphic.mjs. */
import fs from "fs";
import http from "http";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/store/screenshots.json"), "utf8"));
const args = process.argv.slice(2);
const has = (a) => args.includes(a);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
const fail = (m) => { console.error("store-screenshots: " + m); process.exit(2); };

const devArg = list(opt("--device", ""));
const DEVICES = devArg.includes("all") ? CFG.devices : devArg.length ? devArg.map((id) => CFG.devices.find((d) => d.id === id) || fail("unknown device " + id)) : CFG.devices.filter((d) => d.default);
const LOCALES = list(opt("--locale", "en"));
for (const l of LOCALES) if (!CFG.locales[l]) fail("unknown locale " + l + " (one of " + Object.keys(CFG.locales).join(", ") + ")");
const scrArg = list(opt("--screens", ""));
const SCREENS = scrArg.length ? scrArg.map((id) => CFG.screens.find((s) => s.id === id) || fail("unknown screen " + id)) : CFG.screens;
const CAPTIONS = has("--captions");
const CAPTION_MAX = +opt("--caption-max", CFG.captionMax || 65);
if (!(CAPTION_MAX > 0)) fail("--caption-max is a number of characters");
const FORMAT = opt("--format", "png");
if (!["png", "jpeg"].includes(FORMAT)) fail("--format is png or jpeg");
const OUT = path.resolve(opt("--out", path.join(ROOT, "store-screenshots")));
for (const d of DEVICES) if (d.width % d.scale || d.height % d.scale) fail(d.id + ": width and height must divide by scale");

if (has("--list")) {
  for (const d of CFG.devices) console.log(`${d.default ? "*" : " "} ${d.id.padEnd(14)} ${String(d.width + " x " + d.height).padEnd(12)} ${d.store.padEnd(7)} ${d.label}`);
  console.log("screens: " + CFG.screens.map((s) => s.id).join(", ") + "    (* = taken by default)");
  process.exit(0);
}

/* Captions: content/<locale>/store-captions.json, English for anything missing. */
const captionsFor = (loc) => {
  const read = (l) => { try { return JSON.parse(fs.readFileSync(path.join(WWW, "content", l, "store-captions.json"), "utf8")).items; } catch (e) { return []; } };
  const en = read("en"), mine = read(loc), out = {};
  for (const it of en) out[it.id] = (mine.find((x) => x.id === it.id) || it).caption;
  return out;
};

/* Every caption must fit the band: at most CFG.captionMax characters (three lines of the band's type on the narrowest
   device; docs/store-polish.md). Checked before anything is taken, for every locale asked for. */
const captionProblems = (locales = Object.keys(CFG.locales)) => {
  const out = [], max = CAPTION_MAX;
  for (const l of locales) { const caps = captionsFor(l); for (const s of CFG.screens) { const c = caps[s.id] || ""; if ([...c].length > max) out.push(`${l} ${s.id}: the caption is ${[...c].length} characters, over ${max}: "${c}"`); } }
  return out;
};

if (has("--check-captions")) {
  const bad = captionProblems();
  if (bad.length) fail("captions too long for the band:\n- " + bad.join("\n- "));
  console.log(`store-screenshots: every caption fits (${CAPTION_MAX} characters at most) in ${Object.keys(CFG.locales).join(", ")}`);
  process.exit(0);
}
if (CAPTIONS) { const bad = captionProblems(LOCALES); if (bad.length) fail("captions too long for the band (fix them in content/<locale>/store-captions.json):\n- " + bad.join("\n- ")); }

/* The realistic puppy game (sim2, the Puppy tab's "Practice week"), its first key day played on to just after noon
   with the puppy awake and the action bar showing, as the demo tour's midDay() does (scripts/demo/demo.js): the
   game's own engine runs minute by minute, and each decision card on the way is answered with its first choice,
   through the screen. Page time is then held still. Returns a problem, or "" when the game is on screen. */
async function simMidDay(page) {
  const on = await page.waitForFunction(() => document.querySelector('[data-sim="start"], #sim-session, #sim-bar [data-sim-act]'), null, { timeout: 20000 }).then(() => true, () => false);
  if (!on) return "the puppy game did not show (is sim2 off?)";
  if (!(await page.locator("#sim-bar [data-sim-act]").count())) {
    if (await page.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await page.click('[data-sim-mode="quick"]');
    if (await page.locator('[data-sim="start"]').count()) await page.click('[data-sim="start"]');
    await page.click('[data-sim-session="0"]', { timeout: 20000 });
    await page.waitForSelector("#sim-bar [data-sim-act]", { timeout: 20000 });
  }
  /* Time held still from here: only the steps below move the game. */
  for (let a = 10; ; a *= 4) {
    try { await page.clock.pauseAt(await page.evaluate((x) => Date.now() + x, a)); break; }
    catch (e) { if (!/fast-forward to the past|in the past/i.test(String(e && e.message)) || a > 20000) throw e; }
  }
  const got = await page.evaluate(async () => {
    const T = window.TR, m = T.sim && T.sim(); if (!m) return "no game";
    const tick = () => new Promise((r) => queueMicrotask(r));
    const answer = async () => {
      T.rerender(); await tick();
      const o = document.querySelector("#sim-card [data-sim-opt]"); if (o) o.click(); await tick();
      const c = document.querySelector('[data-sim="choose"]'); if (c) c.click(); await tick();
    };
    /* On to just after noon, then on until the puppy is awake, free (not asleep, busy, away or at night) and in the
       room you are in, so it is in the picture. */
    for (let n = 0; n < 1500; n++) {
      const v = m.getView({});
      if (v.decision) { await answer(); continue; }
      const free = !v.puppy.asleep && !v.activity && !v.player.away && !v.clock.isNight && v.puppy.room === v.player.room;
      if (v.clock.minuteOfDay >= 12 * 60 + 10 && free) break;
      m.step(1);
    }
    T.rerender();
    const v = m.getView({});
    return v.decision ? "a decision card" : v.puppy.asleep ? "the puppy asleep" : v.puppy.room !== v.player.room ? "the puppy in another room" : v.clock.minuteOfDay > 17 * 60 ? "past the afternoon" : "";
  });
  if (got) return "the puppy game is not mid-day with the puppy awake: " + got;
  /* From the top of the screen (the game's clock and day in view); if that leaves the puppy or the action bar off
     screen (a short phone), from the status line, then from the room, then with the bar's end at the bottom. The room
     buttons must also be on screen and clear of the bar, which sticks to the bottom of the screen and draws over what
     is behind it (seen on the iPhone 6.5-inch picture with its caption band): when none of those places manages that,
     the page scrolls on from each until the buttons sit just above the bar. */
  const ok = (x) => x.pup && x.bar && x.clear;
  let seen = null;
  for (const at of ["top", "status", "scene", "end"]) { seen = await page.evaluate(simLayout, at); if (ok(seen)) break; }
  if (!ok(seen)) for (const at of ["top", "status", "scene"]) {
    seen = await page.evaluate(simLayout, at);
    if (seen.pup && seen.bar) seen = await page.evaluate(simLayout, "rooms");
    if (ok(seen)) break;
  }
  if (!seen.pup || !seen.bar || !seen.acts) return "the puppy and the action bar are not both on screen " + JSON.stringify(seen);
  if (!seen.clear) return "the action bar covers room buttons, or they are off screen " + JSON.stringify(seen);
  return "";
}

/* In the page: scrolls the puppy game for the picture ("top", "status", "scene", "end", "rooms", or "none" to only
   look) and says what is on screen: the puppy (as drawn), the whole action bar and its buttons, and whether every
   room button is on screen and clear of the bar and the tab bar (clear; covered and off list the ones that are not,
   with the boxes in "at"). Evaluated by Playwright, so it takes only its argument. */
function simLayout(at) {
  const $ = (id) => document.getElementById(id);
  const inView = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1; };
  /* the puppy as drawn: clipped by the room (overflow hidden), so a pose that reaches above the room's top edge (a
     jump, a stretch) counts by what shows, not by its whole box (seen once on GitHub: German, Android phone) */
  const pupShown = () => { const p = $("sim-pup"), sc = $("sim-scene"); if (!p || !sc) return false;
    const a = p.getBoundingClientRect(), b = sc.getBoundingClientRect(); const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom);
    return a.width > 0 && bottom - top >= Math.min(40, a.height) && top >= 0 && bottom <= innerHeight + 1; };
  const rooms = () => [...document.querySelectorAll("#sim-rooms [data-sim-room]")];
  /* what draws over the page: the action bar when it sticks to the bottom, and the tab bar */
  const over = () => [$("sim-bar"), $("tabs")].filter((e) => e && e.getClientRects().length && /sticky|fixed/.test(getComputedStyle(e).position));
  const hits = (a, b) => a.bottom > b.top + 0.5 && a.top < b.bottom - 0.5 && a.right > b.left + 0.5 && a.left < b.right - 0.5;
  const look = () => {
    const rs = rooms(), obs = over().map((e) => e.getBoundingClientRect());
    const covered = rs.filter((e) => obs.some((o) => hits(e.getBoundingClientRect(), o))).map((e) => e.dataset.simRoom);
    const off = rs.filter((e) => !inView(e)).map((e) => e.dataset.simRoom);
    const s = { pup: pupShown(), bar: inView($("sim-bar")), acts: document.querySelectorAll("#sim-bar [data-sim-act]").length, rooms: rs.length, clear: rs.length > 0 && !covered.length && !off.length, covered, off };
    if (!(s.pup && s.bar && s.clear)) { const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return [b.top, b.bottom, b.width].map(Math.round); };
      s.at = { pup: r($("sim-pup")), scene: r($("sim-scene")), rooms: r($("sim-rooms")), bar: r($("sim-bar")), tabs: r($("tabs")), h: innerHeight }; }
    return s;
  };
  /* the box that scrolls the game: #view, or the page */
  const scroller = () => { let b = $("sim-rooms"); while (b && b !== document.body && !(/(auto|scroll)/.test(getComputedStyle(b).overflowY) && b.scrollHeight > b.clientHeight)) b = b.parentElement;
    return b && b !== document.body ? b : document.scrollingElement; };
  if (at === "top") { const v = $("view"); if (v) v.scrollTop = 0; window.scrollTo(0, 0); }
  else if (at === "status") { const st = $("sim-status") || $("sim-scene"); if (st) st.scrollIntoView({ block: "start" }); }
  else if (at === "scene") { const sc = $("sim-scene"); if (sc) sc.scrollIntoView({ block: "start" }); }
  /* A screen under 560 px tall (a11y.css) keeps the bar in the page rather than stuck to the bottom: its end at the
     bottom of the screen, with the room above it. */
  else if (at === "end") { const b = $("sim-bar"); if (b) b.scrollIntoView({ block: "end" }); }
  /* the lowest room button just above the highest thing drawn over it (the bar keeps its place, the page moves up) */
  else if (at === "rooms") {
    const rs = rooms(), obs = over();
    if (rs.length && obs.length) {
      const low = Math.max(...rs.map((e) => e.getBoundingClientRect().bottom)), top = Math.min(...obs.map((e) => e.getBoundingClientRect().top));
      const by = Math.ceil(low + 6 - top);
      if (by > 0) {
        const sc = scroller(); sc.scrollTop += by;
        /* no line of the game's clock and day cut in half at the top of the screen: all of it scrolled away instead */
        const st = $("sim-status"), edge = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
        if (st) { const r = st.getBoundingClientRect(); if (r.top < edge && r.bottom > edge) sc.scrollTop += Math.ceil(r.bottom - edge); }
      }
    }
  }
  return look();
}

/* PNG header: width, height, alpha. */
function pngInfo(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6 };
}
function jpegSize(file) {
  const b = fs.readFileSync(file); let i = 2;
  while (i < b.length) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), alpha: false }; i += 2 + len; }
  return { w: 0, h: 0, alpha: false };
}

/* A static server for www/, as the browser tests use. */
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const f = path.join(WWW, decodeURIComponent(req.url.split("?")[0].replace(/\/$/, "/index.html")));
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { fail("Playwright is needed: run with NODE_PATH=$(npm root -g), as the browser tests do"); }

const CONFIG = fs.readFileSync(path.join(WWW, "config.js"), "utf8");
/* The phone's saved progress: the demo state with the marks for first-run tips already seen (screenshots.json "seen"). */
const merge = (a, b) => { const o = Object.assign({}, a); for (const [k, v] of Object.entries(b || {})) o[k] = v && typeof v === "object" && !Array.isArray(v) && a && typeof a[k] === "object" && a[k] ? merge(a[k], v) : v; return o; };
const SEED = merge(CFG.demoState.state, CFG.seen && CFG.seen.state);
/* First-run tips and their "Got it" buttons, and the dots on tabs not visited yet (onboarding2, simui/hints.js). */
const TIPS = "#ob2-tour, .ob2-tipcard, .ob2-note, #tabs .tab.ob2-new, #sim-coach, .sim-hintline, [data-act=\"ob2tip\"], [data-sim=\"coachOk\"], [data-sim=\"hintOk\"]";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const written = [], problems = [];
try {
  for (const loc of LOCALES) {
    const caps = captionsFor(loc);
    for (const d of DEVICES) {
      const W = d.width / d.scale, H = d.height / d.scale;
      const band = CAPTIONS ? Math.round(H * (CFG.captionBand || 0.2)) : 0;
      const newCtx = async () => {
        const ctx = await browser.newContext({ viewport: { width: W, height: H - band }, deviceScaleFactor: d.scale, colorScheme: "light",
          reducedMotion: "reduce", locale: CFG.locales[loc], timezoneId: "Europe/London", serviceWorkers: "block", isMobile: !d.tablet, hasTouch: true });
        /* Nothing outside this computer: the app's own fallbacks show (no accounts, no AI box answers, no remote switches). */
        await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
        /* The chosen language switched on, as a release would (config.js keeps English only until launch). */
        await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "text/javascript", body: CONFIG + `\nwindow.TR_CONFIG.flags.locales = ${JSON.stringify(Array.from(new Set(["en", loc])))};` }));
        await ctx.addInitScript((seed) => { try { if (!localStorage.getItem("trialrun.v1")) localStorage.setItem("trialrun.v1", JSON.stringify(seed)); } catch (e) { /* no storage */ } }, SEED);
        return ctx;
      };
      const ctx = await newCtx();
      for (const [n, s] of SCREENS.entries()) {
        /* A played screen gets a phone of its own (what it plays is saved, and must not show on the other screens),
           and holds page time still once it is set up (Playwright's clock), so the game does not move on between
           setting it up and the picture. */
        const own = s.play ? await newCtx() : null;
        const page = await (own || ctx).newPage();
        if (s.play) await page.clock.install();
        await page.goto(URL + "#" + s.hash);
        await page.waitForFunction(() => window.TR && (window.TR.ready === true || window.TR.ready === "failed"), null, { timeout: 30000 });
        if (s.play === "simMidDay") { const why = await simMidDay(page); if (why) problems.push(`${loc} ${d.id} ${s.id}: ${why}`); }
        /* a tablet in its own layout (wideLayouts, on as shipped: loaded before the first screen on a wide window) */
        if (d.tablet && !(await page.evaluate(() => document.documentElement.classList.contains("wl")))) problems.push(`${loc} ${d.id} ${s.id}: not in the tablet layout (is wideLayouts off?)`);
        if (await page.evaluate(() => window.TR.ready === "failed")) problems.push(`${loc} ${d.id} ${s.id}: the app could not load its content`);
        const tips = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => e.id || e.className || e.getAttribute("data-act") || e.getAttribute("data-sim")), TIPS);
        if (tips.length) problems.push(`${loc} ${d.id} ${s.id}: a first-run tip still shows (${[...new Set(tips)].join(", ")}): add its mark to screenshots.json "seen"`);
        await page.evaluate(async (keep) => { await document.fonts.ready; const t = document.getElementById("toast"); if (t) t.style.visibility = "hidden"; if (!keep) window.scrollTo(0, 0); }, !!s.play);
        await page.waitForTimeout(500);
        /* The picture as taken: the action bar covers no room button (it sticks to the bottom and draws over them). */
        if (s.play === "simMidDay") { const l = await page.evaluate(simLayout, "none");
          if (!l.clear) problems.push(`${loc} ${d.id} ${s.id}: the action bar or the tab bar covers room buttons (${l.covered.join(", ") || "none"}), or they are off screen (${l.off.join(", ") || "none"}) ${JSON.stringify(l.at || {})}`); }
        const shot = await page.screenshot({ type: "png" });
        await page.close();
        if (own) await own.close();
        const dir = path.join(OUT, loc, d.id);
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, String(n + 1).padStart(2, "0") + "-" + s.id + "." + (FORMAT === "jpeg" ? "jpg" : "png"));
        const page2 = await ctx.browser().newPage({ viewport: { width: W, height: H }, deviceScaleFactor: d.scale, colorScheme: "light" });
        /* The final picture: the caption band (if any) above the screen, at the exact store size. */
        await page2.setContent(`<!doctype html><html lang="${loc}"><head><base href="${URL}"><link rel="stylesheet" href="css/brand.css"><link rel="stylesheet" href="css/base.css">
          <style>html,body{margin:0;height:100%;overflow:hidden;background:var(--paper)}
          .band{height:${band}px;display:${band ? "flex" : "none"};align-items:center;justify-content:center;padding:0 ${Math.round(W * 0.08)}px;background:var(--green);color:var(--on-green)}
          .band p{margin:0;font-family:var(--display);font-weight:700;font-size:${Math.round(W * 0.068)}px;line-height:1.2;text-align:center;text-wrap:balance}
          img{display:block;width:${W}px;height:${H - band}px}</style></head>
          <body><div class="band"><p>${esc(caps[s.id] || "")}</p></div><img alt="" src="data:image/png;base64,${shot.toString("base64")}"></body></html>`);
        const lines = await page2.evaluate(async () => {
          await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
          const p = document.querySelector(".band p"); return p && p.textContent ? Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)) : 0;
        });
        /* The band holds three lines of caption; a fourth would crowd or overflow it. */
        if (lines > 3) problems.push(`${loc} ${d.id} ${s.id}: the caption takes ${lines} lines (3 fit): shorten it in content/${loc}/store-captions.json`);
        await page2.screenshot({ path: file, type: FORMAT, quality: FORMAT === "jpeg" ? 92 : undefined });
        await page2.close();
        const info = FORMAT === "jpeg" ? jpegSize(file) : pngInfo(file);
        if (info.w !== d.width || info.h !== d.height) problems.push(`${path.relative(ROOT, file)} is ${info.w} x ${info.h}, not ${d.width} x ${d.height}`);
        if (info.alpha) problems.push(path.relative(ROOT, file) + " has an alpha channel");
        written.push(file);
        console.log("wrote " + path.relative(process.cwd(), file) + ` (${d.width} x ${d.height})`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (problems.length) { console.error("Problems:\n- " + problems.join("\n- ")); process.exit(1); }
console.log(`${written.length} screenshots in ${path.relative(process.cwd(), OUT) || "."}. Check each one by eye before uploading.`);
