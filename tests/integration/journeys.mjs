#!/usr/bin/env node
/* Pawprentice end to end, against a real local stack (tests/integration/README.md). Started by run.sh once the local
   Supabase is up; reads where it is from the environment:
     IT_API_URL, IT_ANON_KEY, IT_SERVICE_ROLE_KEY   the local Supabase API and its two keys (supabase status)
     IT_DB_URL                                      its database (as postgres), for checks only
     IT_MAIL_URL                                    its mail catcher (Mailpit or Inbucket), for the sign-in codes
     IT_REALTIME=0                                  the stack has no Realtime (a stand-in without it): skip the checks
                                                    that need it instead of failing them
     IT_ONLY=signin,household,...                   run only these journeys (they build on each other, in order)
     IT_BYHAND=1                                    the launch by hand (lib/byhand.mjs): the database made by pasting
                                                    dist/supabase-all-in-one.sql, the app pointed at it by
                                                    npm run connect:supabase, no Worker addresses in the app (so the
                                                    stripe and ask journeys, and the invite by email, are left out)
     IT_HEADED=1, IT_VERBOSE=1                      watch the browser; the Workers' logs
   Starts the payments, ask, email and push Workers in Miniflare with Stripe, Anthropic, the email provider and the push
   services stubbed
   (lib/stubs.mjs), serves the web app staged with those addresses (lib/web.mjs), then drives Chromium through the
   journeys below and checks the database after each step. Exits 1 if any check failed.

   Journeys (each a named block below, in this order; later ones use the people made by earlier ones):
     signin      sign-in by emailed code (read from the mail catcher), progress synced both ways across two browsers
     devices     progress follows a person between a phone and a computer: the phone's progress on the computer, the
                 computer's back on the phone, an older phone sent to the background never overwriting newer progress;
                 then with deviceSync on, an open phone catching up without a reload and an older open phone's change
                 added to the computer's progress instead of replacing it
     household   a household, an invite sent by email (the email Worker's cron, the provider stubbed), joined from
                 the emailed link by a second person (IT_BYHAND: from the invite link itself)
     stripe      web checkout (a monthly subscription) through the payments Worker; a signed Stripe webhook grants the plan + second person, which
                 covers the other member too; a repeated and a forged webhook; a RevenueCat webhook
     live        a live trial shared with the household: the same puppy on both phones (needs Realtime)
     notifications  reminders: browser notifications through the app's one flow (nativePush), then the server's
                 path: the push Worker's cron finds a due moment in a shared live trial and reminds the person on
                 duty on each of their devices (Web Push, APNs and FCM, stubbed, with this run's made-up keys), once;
                 the app's "Send a test notification" path (POST /native/test)
     marking     the theory test drawn and marked by the database, a certificate, checked on verify.html
     ask         a question to the AI service (the ask Worker, Anthropic stubbed)
     pilot       joining a pilot group with a code and sending feedback
     backers     redeeming a Kickstarter backer code (and a used code refused)
     account     the admin console: the Pilot tab counts the pilot group; an admin exports a person's data; the person
                 deletes their account */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createStubs, stripeSignature, TEST_KEYS, pushTestKeys, browserSubscription, readJwt } from "./lib/stubs.mjs";
import { startWorkers } from "./lib/workers.mjs";
import { stageApp, serve } from "./lib/web.mjs";
import { mailbox } from "./lib/mail.mjs";
import { connect, createUser } from "./lib/db.mjs";
import { byhandPrepare } from "./lib/byhand.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ready = require("../lib/ready.js");
const ME = require("../lib/me.js");   /* Me in sections (meGroups, on as shipped): opens the section holding a card first */
const WORK = path.join(HERE, ".stack");
const SHOTS = path.join(WORK, "shots");

const need = (k) => { if (!process.env[k]) { console.error(`journeys: ${k} is not set (run.sh sets it from "supabase status")`); process.exit(2); } return process.env[k]; };
const STACK = {
  api: (process.env.IT_API_URL || "http://127.0.0.1:55321").replace(/\/+$/, ""),
  anonKey: need("IT_ANON_KEY"),
  serviceKey: need("IT_SERVICE_ROLE_KEY"),
  db: process.env.IT_DB_URL || "postgresql://postgres:postgres@127.0.0.1:55322/postgres",
  mail: process.env.IT_MAIL_URL || "http://127.0.0.1:55324",
  realtime: process.env.IT_REALTIME !== "0"
};
const PORTS = { web: 55380, payments: 55381, ask: 55382, email: 55383, push: 55384 };
const ONLY = (process.env.IT_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const BYHAND = process.env.IT_BYHAND === "1";
/* The launch by hand sets up no Worker for the app (docs/launch-by-hand.md): these journeys need one in the app. */
const NEEDS_WORKER_IN_APP = ["stripe", "ask"];

/* One run's people. A fresh address each run, so a kept stack (KEEP_STACK=1) can run the suite again. */
const RUN = Date.now().toString(36) + crypto.randomBytes(2).toString("hex");
const who = (n) => `${n}.${RUN}@integration.test`;
const ADA = who("ada"), BEN = who("ben"), CAT = who("cat"), ADMIN = who("admin"), DEE = who("dee");
const PILOT_CODE = "ITPIL-OTABC", BACKER_CODE = "KMNP-QRST-UVWX-YZ23";   /* from stack/seed.sql */
/* What this phone has saved already: the first run done, so each journey starts on the Road. */
const SAVE = (name) => ({ v: 1, view: "road", onboard: { done: true, step: "done" }, nation: "eng", breed: "lab", match: { step: 0, a: {}, done: true }, pup: { name: "Biscuit", look: 1 }, name });

const errs = [], notes = [];
const check = (c, m, extra) => { if (!c) errs.push("FAIL " + m + (extra !== undefined ? " " + JSON.stringify(extra).slice(0, 500) : "")); else console.log("ok", m); return !!c; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.rmSync(SHOTS, { recursive: true, force: true }); fs.mkdirSync(SHOTS, { recursive: true });
  const supaHost = new URL(STACK.api);
  const stubs = createStubs({ passThrough: (u) => u.host === supaHost.host });
  /* localhost, not 127.0.0.1: the email Worker only puts https:// or http://localhost links in emails. */
  const origin = `http://localhost:${PORTS.web}`, site = origin + "/";
  const pushKeys = pushTestKeys();
  /* The Workers first: their ports (553xx) are inside Linux's range for outgoing connections, so binding them before
     the many database connections below leaves no chance of one of those holding the same number. */
  const workers = await startWorkers({ ports: PORTS, urls: { origin, site }, supabase: { url: STACK.api, anonKey: STACK.anonKey, serviceKey: STACK.serviceKey }, stubs, push: pushKeys });
  /* The launch by hand: the database from the pasted bundle, the app's address and key from connect:supabase. */
  let byhand = null;
  if (BYHAND) {
    console.log("\n== byhand (the database pasted from dist/supabase-all-in-one.sql; the app connected by connect:supabase)");
    /* the key the owner sends: the anon key, or (IT_BYHAND_KEY=publishable) the newer publishable key */
    const PUB = process.env.IT_BYHAND_KEY === "publishable";
    if (PUB && !/^sb_publishable_/.test(process.env.IT_PUBLISHABLE_KEY || "")) throw new Error("IT_BYHAND_KEY=publishable, but this Supabase CLI gave no publishable key (supabase status)");
    if (PUB) STACK.appKey = process.env.IT_PUBLISHABLE_KEY;
    byhand = await byhandPrepare({ work: WORK, dbUrl: STACK.db, api: STACK.api, anonKey: STACK.appKey || STACK.anonKey });
    const ran = byhand.first.notices.filter((n) => / ran$/.test(n)).length, skippedAgain = byhand.second.notices.filter((n) => /already recorded: skipped$/.test(n)).length;
    check(byhand.bundle.fresh, "byhand: the database had none of the app's tables before the paste");
    check(!byhand.first.superuser && byhand.first.role === "postgres", "byhand: pasted as postgres, not a superuser (as the SQL Editor runs it on a hosted project)", { role: byhand.first.role, superuser: byhand.first.superuser });
    check(ran === byhand.bundle.migrations, `byhand: the paste runs every migration once (${ran} of ${byhand.bundle.migrations}, ${Math.round(byhand.bundle.bytes / 1024)} KB, ${Math.round(byhand.first.ms / 1000)} s, fingerprint ${byhand.bundle.fingerprint})`, byhand.first.notices.slice(-3));
    check(skippedAgain === byhand.bundle.migrations && !byhand.second.notices.some((n) => / ran$/.test(n)), "byhand: pasting it again runs nothing twice", byhand.second.notices.slice(0, 3));
    const cfgLines = byhand.connect.after.split("\n").filter((l, i) => l !== byhand.connect.before.split("\n")[i]);
    check(byhand.connect.res.changed && byhand.connect.res.type === (STACK.appKey ? "publishable" : "anon") && cfgLines.length === 2 && cfgLines.every((l) => /supabaseUrl|supabaseAnonKey/.test(l)) && !byhand.connect.keyShown, `byhand: connect:supabase writes the local address and the ${STACK.appKey ? "publishable" : "anon"} key into config.js, nothing else, the key masked in what it prints`, cfgLines.map((l) => l.replace(STACK.appKey || STACK.anonKey, "<key>")));
    const counts = await (async () => { const d = await connect(STACK.db); try { return await d.one("select (select count(*) from supabase_migrations.schema_migrations)::int as migrations, (select count(*) from public.test_answer_key)::int as answers, (select count(*) from public.word_filter_terms)::int as terms, (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'live_actions')::int as realtime"); } catch (e) { return { error: e.message }; } finally { await d.close(); } })();
    check(counts.migrations === byhand.bundle.migrations && counts.answers > 0 && counts.terms > 0 && counts.realtime === 1, "byhand: after the paste the migrations are recorded, the answer key and word filter are in, and live households are on Realtime", counts);
  }
  if (BYHAND) stageApp(path.join(WORK, "www"), { siteUrl: site }, { from: byhand.www, overlay: path.join(HERE, "overlay-byhand.json") });
  else stageApp(path.join(WORK, "www"), { siteUrl: site, supabaseUrl: STACK.api, supabaseAnonKey: STACK.anonKey, askUrl: workers.ask + "/ask", paymentsUrl: workers.payments, emailUrl: workers.email, pushUrl: workers.push });
  const web = await serve(path.join(WORK, "www"), PORTS.web, "localhost");
  const APP = web.url;
  const db = await connect(STACK.db);
  const mail = mailbox(STACK.mail);
  /* Live households on Realtime: the action log in its publication and the channel rules on realtime.messages. The
     seed already asks, but the CLI can seed before Realtime has made its tables, so ask again now everything is up. */
  if (STACK.realtime) console.log("live_enable_realtime:", JSON.stringify((await db.one("select public.live_enable_realtime() as done")).done));
  const browser = await chromium.launch({ headless: !process.env.IT_HEADED });
  console.log(`stack: ${STACK.api} (realtime ${STACK.realtime ? "on" : "off"}), mail ${STACK.mail} (${await mail.detect()}), app ${APP}`);
  console.log(`workers: payments ${workers.payments}, ask ${workers.ask}, email ${workers.email}, push ${workers.push}${BYHAND ? " (by hand: none of them in the app)" : ""}`);
  /* Before the first sign-in: Supabase Auth must be sending the app's own sign-in email, with its six-digit code. Right
     after "supabase start" it can still be sending its built-in default (no code), see waitForTemplates in lib/mail.mjs. */
  try {
    const t = await mail.waitForTemplates({ api: STACK.api, anonKey: STACK.anonKey, address: who("probe") });
    console.log(`auth: sends the app's sign-in email (${JSON.stringify(t.subject)}, after ${t.tries} ${t.tries === 1 ? "try" : "tries"})`);
  } catch (e) { errs.push(`FAIL stack: ${e.message}`); }

  const pages = new Set();
  /* A phone: its own browser context (storage), the app's real cloud.js and Supabase client. The Content-Security-Policy
     is bypassed because it lists the live service addresses, not these local ones. */
  /* opts: { viewport (a phone, 390 x 844, unless given), flags (switched on in this browser only, over the staged
     config.js), init (a script run before the page's own) } */
  const phone = async (label, save, opts = {}) => {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, locale: "en-GB", timezoneId: "Europe/London", serviceWorkers: "block", bypassCSP: true, acceptDownloads: true });
    if (opts.flags) await ctx.route("**/config.js", async (route) => { const r = await route.fetch(); route.fulfill({ response: r, body: (await r.text()) + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(opts.flags)});\n` }); });
    if (opts.init) await ctx.addInitScript(opts.init);
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem("it-seeded")) { sessionStorage.setItem("it-seeded", "1"); if (!localStorage.getItem("trialrun.v1")) localStorage.setItem("trialrun.v1", JSON.stringify(s)); } }, save);
    const p = await ctx.newPage();
    ready(p);
    p.label = label;
    p.on("pageerror", (e) => errs.push(`PAGEERR ${label} ${e.message}`));
    p.on("console", (m) => { if (m.type() === "error" && !/favicon|fonts|Service Worker registration blocked|realtime|websocket/i.test(m.text())) notes.push(`console ${label}: ${m.text().slice(0, 200)}`); });
    p.on("dialog", (d) => d.accept());
    pages.add(p); p.on("close", () => pages.delete(p));
    return p;
  };
  const until = async (p, fn, arg, label, timeout = 20000) => {
    try { await p.waitForFunction(fn, arg, { timeout }); return true; } catch (e) { errs.push(`TIMEOUT ${p.label}: ${label}`); return false; }
  };
  const text = (p, sel) => p.locator(sel).first().innerText().catch(() => "");
  /* Sign in on the Me screen with the code from the email, as people do in the app. */
  const signIn = async (p, email) => {
    if (!(await p.evaluate(() => S.view === "me"))) await p.evaluate(() => go("me"));
    await ME.openMeFor(p, "#acct", { timeout: 15000 });
    await p.waitForSelector("#acct-email");
    const before = await mail.seen(email);
    await p.fill("#acct-email", email);
    await p.click('[data-act="asend"]');
    /* Supabase Auth sends one email per address at most once a second here (max_frequency; a minute by default on a
       project): a second device asking straight after the first is told to wait, as a person would be. Then ask again. */
    if (!(await p.waitForSelector("#acct-code", { timeout: 8000 }).then(() => true, () => false))) {
      notes.push(`sign-in ${p.label}: ${(await text(p, "#acct-msg")).slice(0, 120)} (asked again)`);
      await sleep(2000);
      await p.click('[data-act="asend"]');
      await p.waitForSelector("#acct-code");
    }
    const got = await mail.waitForCode(email, before);
    await p.fill("#acct-code", got.code);
    await p.click('[data-act="acode"]');
    const ok = await until(p, (e) => window.TRCloud.user() && window.TRCloud.user().email === e && !document.querySelector("#acct-code"), email, "signed in as " + email);
    return { ok, subject: got.subject };
  };
  const ids = {};
  const want = (name) => !ONLY.length || ONLY.includes(name);
  /* What later journeys need from earlier ones. Where one is missing (the journey that makes it failed, or IT_ONLY left
     it out), the journey or the part that needs it is skipped and says why, instead of failing on an undefined page. */
  const have = {};
  const NEEDS = {
    ada: "Ada signed in (journey signin)",
    ben: "Ben signed in (journey household)",
    house: "Ben in Ada's household (journey household)",
    cat: "Cat signed in (journey backers)",
    pilot: "Ben in the pilot group with feedback sent (journey pilot)"
  };
  const skipped = [];
  const skip = (what, needs) => {
    const lack = needs.filter((n) => !have[n]);
    if (!lack.length) return false;
    const line = `SKIP ${what}: needs ${lack.map((n) => NEEDS[n]).join(", ")}`;
    console.log(line); skipped.push(line);
    return true;
  };
  const journey = async (name, needs, body) => {
    if (!want(name)) return;
    console.log(`\n== ${name}`);
    if (BYHAND && NEEDS_WORKER_IN_APP.includes(name)) { console.log(`not run by hand: the launch by hand puts no Worker in the app (docs/launch-by-hand.md)`); return; }
    if (skip(name, needs)) return;
    const before = errs.length;
    try { await body(); } catch (e) { errs.push(`FAIL ${name}: ${e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e}`); }
    if (errs.length > before) for (const p of pages) await p.screenshot({ path: path.join(SHOTS, `${name}-${p.label}.png`), fullPage: true }).catch(() => {});
  };

  let ada, ben, cat;

  /* ---------- Sign-in by email code; progress synced across two browsers ---------- */
  await journey("signin", [], async () => {
    ada = await phone("ada", SAVE("Ada Lovelace"));
    await ada.goto(APP + "#me");
    const s = await signIn(ada, ADA);
    check(s.ok && /Pawprentice/.test(s.subject), "sign-in: the emailed code (the app's own email template) signs Ada in", s);
    if (BYHAND) check(/^Confirm your email for Pawprentice$/.test(s.subject), "sign-in (by hand, Confirm email on): a new person's first email is the Confirm signup template, and its code signs her in", s.subject);
    ids.ada = await db.userId(ADA);
    have.ada = check(!!ids.ada, "sign-in: the account exists in Supabase Auth") && s.ok;
    const first = await db.until(() => db.one("select state from public.progress where user_id = $1", [ids.ada]));
    check(first && first.state.name === "Ada Lovelace" && first.state.pup.name === "Biscuit", "sync: this phone's progress is uploaded at the first sign-in", first && first.state.name);
    /* A change on phone A, saved the way the app saves (save(): local storage, then the upload after a quiet pause). */
    const xpA = await ada.evaluate(() => { S.xp = (S.xp || 0) + 40; save(); return S.xp; });
    const up = await db.until(async () => { const r = await db.one("select (state->>'xp')::int as xp from public.progress where user_id = $1", [ids.ada]); return r && r.xp === xpA ? r : null; }, { timeout: 30000 });
    check(!!up, "sync: a change on phone A reaches the database", { xpA });
    /* Phone B: a fresh browser, same account. */
    const b = await phone("ada-2");
    await b.goto(APP + "#me");
    const s2 = await signIn(b, ADA);
    check(s2.ok, "sign-in: a second browser signs in to the same account with a new code");
    await until(b, (x) => S.xp === x && S.name === "Ada Lovelace" && S.pup && S.pup.name === "Biscuit", xpA, "phone B takes the account's progress");
    check(await b.evaluate((x) => S.xp === x && S.name === "Ada Lovelace", xpA), "sync: phone B gets phone A's progress (name, puppy, points)");
    const xpB = await b.evaluate(() => { S.xp += 7; save(); return S.xp; });
    await db.until(async () => { const r = await db.one("select (state->>'xp')::int as xp from public.progress where user_id = $1", [ids.ada]); return r && r.xp === xpB; }, { timeout: 30000 });
    await ada.reload();
    await until(ada, (x) => S.xp === x, xpB, "phone A takes phone B's newer progress");
    check(await ada.evaluate((x) => S.xp === x && !!localStorage.getItem("trialrun.v1.backup"), xpB), "sync: phone A takes phone B's newer progress at its next start, keeping a backup of its own");
    await b.context().close();
  });

  /* ---------- Progress follows a person between a phone and a computer ---------- */
  await journey("devices", [], async () => {
    const DESK = { width: 1280, height: 800 };
    const row = () => db.one("select (state->>'xp')::int as xp, state->'learn'->'done' as done, updated_at from public.progress where user_id = $1", [ids.dee]);
    const has = (r, ...n) => !!r && !!r.done && n.every((k) => r.done[k]);
    const fetched = (p) => p.evaluate(() => performance.getEntriesByType("resource").some((e) => /features\/devicesync\//.test(e.name)));
    const background = (p) => p.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pagehide"));
    });
    const foreground = (p) => p.evaluate(() => {
      delete document.hidden; delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus"));
    });
    /* As shipped (deviceSync off): the phone's progress on the computer and back, each at its next start or sign-in. */
    const A = await phone("dee-phone", SAVE("Dee Rao"));
    await A.goto(APP + "#me");
    const s = await signIn(A, DEE);
    ids.dee = await db.userId(DEE);
    if (!check(s.ok && !!ids.dee, "devices: Dee signs in on her phone (390 x 844)")) return;
    const x1 = await A.evaluate(() => { S.learn.done[1] = true; S.learn.done[2] = true; S.xp = (S.xp || 0) + 50; save(); return S.xp; });
    check(!!(await db.until(async () => { const r = await row(); return r && r.xp === x1 && has(r, 1, 2) ? r : null; }, { timeout: 30000 })), "devices: the phone's progress (lessons 1 and 2, points) reaches her account", { x1 });
    const B = await phone("dee-desk", null, { viewport: DESK });
    await B.goto(APP + "#me");
    check((await signIn(B, DEE)).ok, "devices: she signs in on a computer (1280 x 800) with a new code");
    await until(B, (x) => S.xp === x && !!S.learn.done[1] && !!S.learn.done[2] && S.name === "Dee Rao" && S.pup && S.pup.name === "Biscuit", x1, "the computer takes the phone's progress");
    check(await B.evaluate((x) => S.xp === x && !!S.learn.done[1] && !!S.learn.done[2] && S.name === "Dee Rao", x1), "devices: the computer shows the phone's progress: her name, her puppy, lessons 1 and 2, the points");
    check(await B.evaluate(() => document.documentElement.classList.contains("wl") && innerWidth === 1280) && !(await A.evaluate(() => document.documentElement.classList.contains("wl"))), "devices: the computer in its wide layout, the phone in the phone layout");
    check(!(await fetched(A)) && !(await fetched(B)), "devices (deviceSync off, as shipped): nothing of it is fetched");
    const x2 = await B.evaluate(() => { S.learn.done[3] = true; S.xp += 25; save(); return S.xp; });
    check(!!(await db.until(async () => { const r = await row(); return r && r.xp === x2 && has(r, 3) ? r : null; }, { timeout: 30000 })), "devices: a lesson finished on the computer reaches the account");
    /* The phone, left open with the older progress, goes to the background (the fix of December 2026: it keeps "last
       in" on the phone only, core/state.js saveLocal) and is reloaded: it never uploads its older copy over the newer one. */
    await background(A);
    await sleep(4500);   /* longer than the 3-second pause before an upload */
    const after = await row();
    check(after && after.xp === x2 && has(after, 1, 2, 3), "devices: the phone, still holding older progress, sent to the background uploads nothing over the computer's newer progress", after && { xp: after.xp, done: after.done });
    await foreground(A);
    await A.reload();
    await until(A, (x) => S.xp === x && !!S.learn.done[3], x2, "the phone takes the computer's progress at its next start");
    check(await A.evaluate((x) => S.xp === x && !!S.learn.done[3] && !!localStorage.getItem("trialrun.v1.backup"), x2), "devices: at its next start the phone shows the lesson finished on the computer (its own older copy kept as a backup)");
    const x3 = await A.evaluate(() => { S.learn.done[4] = true; S.xp += 10; save(); return S.xp; });
    check(!!(await db.until(async () => { const r = await row(); return r && r.xp === x3 && has(r, 1, 2, 3, 4) ? r : null; }, { timeout: 30000 })), "devices: a lesson finished on the phone reaches the account");
    await B.reload();
    await until(B, (x) => S.xp === x && !!S.learn.done[4], x3, "the computer takes the phone's progress at its next start");
    check(await B.evaluate((x) => S.xp === x && [1, 2, 3, 4].every((n) => S.learn.done[n]), x3), "devices: and the computer shows it at its next start");
    await A.context().close(); await B.context().close();

    /* With deviceSync on (docs/device-sync.md): both stay open, and neither needs a reload. */
    const on = { deviceSync: true };
    const A2 = await phone("dee-phone-sync", null, { flags: on });
    await A2.goto(APP + "#me");
    check((await signIn(A2, DEE)).ok, "devices (deviceSync): Dee signs in on the phone again");
    const B2 = await phone("dee-desk-sync", null, { viewport: DESK, flags: on });
    await B2.goto(APP + "#me");
    check((await signIn(B2, DEE)).ok, "devices (deviceSync): and on the computer");
    for (const p of [A2, B2]) await until(p, (x) => S.xp === x && !!localStorage.getItem("trialrun.v1.syncedAt"), x3, "the account's progress, and the time it was had, on " + p.label, 30000);
    check(await fetched(A2) && await fetched(B2), "devices (deviceSync): its module is fetched, after the first screen, on both");
    const x4 = await B2.evaluate(() => { S.learn.done[5] = true; S.xp += 5; save(); return S.xp; });
    check(!!(await db.until(async () => { const r = await row(); return r && r.xp === x4 && has(r, 5) ? r : null; }, { timeout: 30000 })), "devices (deviceSync): a lesson finished on the computer reaches the account");
    /* every message the toast shows, in order (a stop done on the Road can come first) */
    const toasts = (p) => p.evaluate(() => { const n = document.getElementById("toast"); window.__toasts = []; new MutationObserver(() => { if (n.textContent) window.__toasts.push(n.textContent); }).observe(n, { childList: true, characterData: true, subtree: true }); });
    await toasts(A2);
    await background(A2); await sleep(300); await foreground(A2);
    await until(A2, (x) => S.xp === x && !!S.learn.done[5], x4, "the open phone catches up when it comes back into view");
    await until(A2, () => window.__toasts.some((m) => /other device/.test(m)), null, "the phone says where the progress came from", 20000);
    const caught = await A2.evaluate((x) => ({ xp: S.xp === x, lesson: !!S.learn.done[5], toasts: window.__toasts }), x4);
    check(caught.xp && caught.lesson && caught.toasts.some((m) => /other device/.test(m)), "devices (deviceSync): the open phone shows the computer's new lesson when it comes back into view, without a reload, and says so", caught);
    /* The phone, open and not brought back into view, has older progress; the computer finishes lesson 6, then the
       phone finishes lesson 7. As shipped the phone's upload would put its copy, without lesson 6, over the account's. */
    const x5 = await B2.evaluate(() => { S.learn.done[6] = true; S.xp += 6; save(); return S.xp; });
    check(!!(await db.until(async () => { const r = await row(); return r && r.xp === x5 && has(r, 6) ? r : null; }, { timeout: 30000 })), "devices (deviceSync): lesson 6 finished on the computer reaches the account");
    check(await A2.evaluate(() => !S.learn.done[6]), "devices (deviceSync): the phone, not looked at since, does not have lesson 6 yet");
    await A2.evaluate(() => { S.learn.done[7] = true; S.xp += 7; save(); });
    const both = await db.until(async () => { const r = await row(); return r && has(r, 6, 7) ? r : null; }, { timeout: 30000 });
    check(both && has(both, 1, 2, 3, 4, 5, 6, 7) && both.xp >= x5, "devices (deviceSync): the older phone's new lesson is added to the account's progress, not put over it (lessons 6 and 7 both kept)", both && { xp: both.xp, done: both.done });
    await until(A2, () => !!S.learn.done[6] && !!S.learn.done[7], null, "the phone shows both");
    check(await A2.evaluate(() => !!S.learn.done[6] && !!S.learn.done[7]), "devices (deviceSync): the phone now shows lesson 6 from the computer as well as its own lesson 7");
    await background(B2); await sleep(300); await foreground(B2);
    await until(B2, () => !!S.learn.done[7], null, "the computer catches up with lesson 7");
    check(await B2.evaluate(() => [1, 2, 3, 4, 5, 6, 7].every((n) => S.learn.done[n])), "devices (deviceSync): the computer catches up too: lessons 1 to 7 on both");
    await A2.context().close(); await B2.context().close();
  });

  /* ---------- Household: invite by email, join from the link, a shared live trial ---------- */
  await journey("household", ["ada"], async () => {
    await ada.evaluate(() => go("me"));
    await ME.openMeFor(ada, "#acct");
    await ada.click('[data-act="ahouse"]');
    await ada.waitForSelector('[data-act="ainvite"]');
    ids.house = (await db.one("select household_id from public.household_members where user_id = $1 and role = 'owner'", [ids.ada]) || {}).household_id;
    check(!!ids.house, "household: Ada's household is made, with Ada as owner");
    await ada.click('[data-act="ainvite"]');
    await ada.waitForSelector("#acct-invite");
    const link = await ada.inputValue("#acct-invite");
    const code = (/#invite=([A-Za-z0-9-]+)/.exec(link) || [])[1];
    check(!!code && link.startsWith(APP), "household: an invite link to this site", link);
    /* Email it to Ben: queued in the database, sent by the email Worker's every-minute cron through the provider.
       By hand there is no email Worker (emails flag off): Ada sends Ben the link herself, as the app says. */
    let emailed = null;
    if (!BYHAND) {
      await ME.openMeFor(ada, "#em-invite-to");
      await ada.waitForSelector("#em-invite-to");
      await ada.fill("#em-invite-to", BEN);
      await ada.click('[data-act="eminvite"]');
      await until(ada, () => /sent|on its way/i.test((document.querySelector("#em-invite-msg") || {}).textContent || ""), null, "invite email queued");
      const queued = await db.one("select id, status from public.scheduled_sends where template = 'household_invite' and to_email = $1", [BEN]);
      check(queued && queued.status === "pending", "email: the invite is queued for the email Worker", queued);
      await workers.cron("email", "* * * * *");
      const sent = await db.until(() => db.one("select status, provider_id from public.scheduled_sends where id = $1 and status <> 'pending' and status <> 'sending'", [queued && queued.id]));
      check(sent && sent.status === "sent" && /^re_/.test(sent.provider_id || ""), "email: the Worker's cron sends it through the provider (Resend, stubbed) and marks it sent", sent);
      const msg = stubs.log.email.find((m) => m.body && JSON.stringify(m.body.to || "").includes(BEN));
      emailed = msg && (/https?:\/\/[^\s"'<>]+#invite=[A-Za-z0-9-]+/.exec(`${msg.body.html || ""} ${msg.body.text || ""}`) || [])[0];
      check(emailed && emailed.endsWith("#invite=" + code) && msg.body.from && /Pawprentice/.test(msg.body.subject || ""), "email: Ben's email has the invite link, from the Pawprentice address", msg && { subject: msg.body.subject, emailed });
    } else check(await ada.locator("#em-invite-to").count() === 0, "household (by hand): no invite by email without the email Worker; the link is there to send");
    /* Ben opens the link (from the email), signs in, and joins. */
    ben = await phone("ben", SAVE("Ben Jones"));
    await ben.goto(emailed || link);
    await ME.openMeFor(ben, "#acct", { timeout: 15000 });
    await ben.waitForSelector("#acct-email");
    check(/sign in to join/i.test(await text(ben, "#acct")), "household: the invite link asks Ben to sign in to join");
    const s = await signIn(ben, BEN);
    ids.ben = await db.userId(BEN);
    have.ben = s.ok && !!ids.ben;
    await until(ben, () => /Ada/.test((document.querySelector("#acct") || {}).textContent || "") && /Ben/.test((document.querySelector("#acct") || {}).textContent || ""), null, "Ben sees the household");
    const members = await db.q("select user_id, role, display_name from public.household_members where household_id = $1 order by joined_at", [ids.house]);
    have.house = check(s.ok && members.length === 2 && members[1].user_id === ids.ben && members[1].role === "member", "household: after signing in, Ben is a member of Ada's household", members.map((m) => [m.role, m.display_name]));
    check(!!(await db.one("select used_at from public.household_invites where code = $1 and used_at is not null", [code])), "household: the invite is used up");
  });

  /* ---------- Web checkout; a signed Stripe webhook grants the pass (to the household); RevenueCat ---------- */
  await journey("stripe", ["ada"], async () => {
    /* Stripe's hosted Checkout page, stood in for: "Pay" sends the webhook Stripe would, then goes back to the app. */
    const hooks = [];
    await ada.context().route("https://checkout.stripe.com/**", async (route) => {
      const u = new globalThis.URL(route.request().url());
      const id = (/(cs_test_[A-Za-z0-9]+)/.exec(u.pathname) || [])[1];
      const s = id && stubs.sessions.get(id);
      if (!s) return route.fulfill({ status: 404, body: "no such session" });
      if (!u.pathname.endsWith("/paid")) {
        return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><title>Stripe test checkout</title><h1>Pay ${s.amount_total / 100} ${String(s.currency).toUpperCase()}</h1><a id="pay" href="${u.origin}${u.pathname}/paid">Pay</a>` });
      }
      const ev = stubs.pay(id), body = JSON.stringify(ev);
      const res = await fetch(workers.payments + "/webhooks/stripe", { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": stripeSignature(body) }, body });
      hooks.push({ status: res.status, body: await res.json().catch(() => null), event: ev });
      const back = s.success_url.replace("{CHECKOUT_SESSION_ID}", id);
      return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><meta http-equiv="refresh" content="0;url=${back}"><title>Paid</title>` });
    });
    await ada.evaluate(() => go("me"));
    await ME.openMeFor(ada, "#pay-me");
    await ada.click('#pay-me [data-act="paysee"]');
    await ada.click('[data-act="paypick"][data-pass="household"]');
    await ada.check("#pay-consent");
    await ada.click('[data-act="paycheckout"]');
    await ada.waitForURL(/checkout\.stripe\.com/);
    const made = stubs.log.stripe.find((x) => x.method === "POST" && x.path === "/v1/checkout/sessions");
    check(made && made.body.mode === "subscription" && made.body.line_items.length === 2 && made.body.metadata.user_id === ids.ada && made.body.metadata.pass === "household" && made.body.metadata.app === "trial-run" && /^(uk|eu):/.test(made.body.metadata.consent || "") && made.auth === `Bearer ${TEST_KEYS.STRIPE_SECRET_KEY}`,
      "stripe: the Worker makes a Checkout session for Ada's account, with the pass and her consent, using the test key", made && made.body.metadata);
    await ada.click("#pay");
    await ada.waitForURL((u) => u.origin === origin);
    await ada.waitForFunction(() => window.TR && window.TR.ready, null, { timeout: 15000 });
    await until(ada, () => S.view === "paid" && /Monthly plan \+ second person/.test(document.querySelector("#view").innerText), null, "back in the app, paid");
    check(hooks.length === 1 && hooks[0].status === 200 && hooks[0].body && hooks[0].body.received, "stripe: the signed webhook is accepted", hooks[0] && { status: hooks[0].status, body: hooks[0].body });
    const ent = await db.until(() => db.one("select pass, source, source_ref, sandbox, revoked_at from public.entitlements where user_id = $1 and source = 'stripe'", [ids.ada]));
    check(ent && ent.pass === "household" && ent.sandbox === true && !ent.revoked_at && /^cs_test_/.test(ent.source_ref), "stripe: the webhook grants Ada the plan + second person in the database (marked as a test payment)", ent);
    check(/Monthly plan \+ second person/.test(await text(ada, "#view")), "stripe: back from Checkout, the app says Ada has the plan + second person");
    await ada.evaluate(() => go("me"));
    await ME.openMeFor(ada, "#pay-me");
    await until(ada, () => /Monthly plan \+ second person/.test((document.querySelector("#pay-me") || {}).textContent || ""), null, "the pass in Me");
    check(/Monthly plan \+ second person/.test(await text(ada, "#pay-me")), "stripe: Me shows the plan from the account");
    /* Ben, in Ada's household, is covered by it on his own phone. */
    if (!skip("stripe: Ben covered by the household pass", ["ben", "house"])) {
      await ben.reload();
      await ben.evaluate(() => go("me"));
      await ME.openMeFor(ben, "#pay-me");
      await until(ben, () => /Monthly plan \+ second person/.test((document.querySelector("#pay-me") || {}).textContent || ""), null, "Ben covered by the household pass");
      check(/Monthly plan \+ second person/.test(await text(ben, "#pay-me")), "stripe: Ben's phone has the plan through Ada's household (the second seat)");
    }
    /* The same event again: counted once. A forged signature: refused, nothing granted. */
    const ev = hooks[0] && hooks[0].event, body = JSON.stringify(ev);
    const again = await fetch(workers.payments + "/webhooks/stripe", { method: "POST", headers: { "Stripe-Signature": stripeSignature(body) }, body }).then((r) => r.json());
    check(again.duplicate === true && (await db.q("select 1 from public.entitlements where user_id = $1", [ids.ada])).length === 1, "stripe: a repeated webhook is recognised and grants nothing more", again);
    const forged = JSON.stringify({ ...ev, id: "evt_test_forged" + RUN, data: { object: { ...ev.data.object, id: "cs_test_forged" + RUN, metadata: { ...ev.data.object.metadata, user_id: ids.ben } } } });
    const bad = await fetch(workers.payments + "/webhooks/stripe", { method: "POST", headers: { "Stripe-Signature": stripeSignature(forged, "whsec_wrong_secret") }, body: forged });
    check(bad.status === 400 && !(await db.one("select 1 from public.entitlements where source_ref = $1", ["cs_test_forged" + RUN])), "stripe: a webhook signed with another secret is refused and grants nothing", bad.status);
    /* RevenueCat (the app stores): its webhook, with the shared secret, grants a store purchase to the account. */
    if (!skip("revenuecat: a store purchase for Ben's account", ["ben"])) {
      const rc = { api_version: "1.0", event: { id: "rc-" + RUN, type: "INITIAL_PURCHASE", product_id: "plan_monthly", store: "APP_STORE", transaction_id: "it-tx-" + RUN, original_transaction_id: "it-tx-" + RUN, app_user_id: ids.ben, environment: "SANDBOX" } };
      const noAuth = await fetch(workers.payments + "/webhooks/revenuecat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rc) });
      const rcRes = await fetch(workers.payments + "/webhooks/revenuecat", { method: "POST", headers: { "Content-Type": "application/json", Authorization: TEST_KEYS.REVENUECAT_WEBHOOK_AUTH }, body: JSON.stringify(rc) });
      const rcEnt = await db.one("select pass, source, sandbox from public.entitlements where user_id = $1 and source = 'app_store'", [ids.ben]);
      check(noAuth.status === 401 && rcRes.status === 200 && rcEnt && rcEnt.pass === "learner" && rcEnt.sandbox, "revenuecat: the webhook needs its secret, then grants the store subscription (the monthly plan) to the account", { noAuth: noAuth.status, rc: rcRes.status, rcEnt });
    }
    check(stubs.log.refused.length === 0, "no Worker tried to reach anything but the local Supabase and the stubs", stubs.log.refused);
  });

  /* ---------- The same puppy on both phones: a live trial shared with the household ---------- */
  await journey("live", ["ada", "ben", "house"], async () => {
    /* Sharing needs the household's Realtime channel (lhShare waits for it), so a stack without Realtime skips this. */
    if (!STACK.realtime) { notes.push("live: skipped, the stack has no Realtime (IT_REALTIME=0)"); return; }
    /* The same puppy on both phones: Ada starts a live trial shared with the household; Ben joins it. */
    await ada.reload(); await ben.reload();
    /* Ben's app is open on the Trial screen, connected to the household channel, before Ada shares anything. */
    await ben.evaluate(() => go("trial"));
    await until(ben, () => window.TR.RT.status === "live", null, "Ben's phone is connected before the trial is shared", 30000);
    await ada.evaluate(() => go("trial"));
    await ada.click('button[data-pick="lab"]', { timeout: 3000 }).catch(() => {});
    await ada.waitForSelector('[data-sim="start"]');
    await ada.click('[data-sim-mode="live"]');
    await ada.click('[data-sim-days="3"]', { timeout: 3000 }).catch(() => {});
    await until(ada, () => document.querySelector('#lh-panel [data-act="lhshareon"]'), null, "the share choice on the live trial set-up");
    check(/Ada, Ben|Ben, Ada/.test(await text(ada, "#lh-panel")), "live: the set-up offers to share the trial with the household (first names)", await text(ada, "#lh-panel"));
    await ada.click('#lh-panel [data-act="lhshareon"]');
    await until(ada, () => window.TR.RT.status === "live", null, "Ada's phone is connected to the household channel (Realtime)", 30000);
    await ada.click('[data-sim="start"]');
    await ada.waitForSelector("#sim-bar");
    await until(ada, () => window.TR.LH.trial && window.TR.LH.snapSeq >= 1, null, "Ada shares the trial");
    const trial = await db.until(() => db.one("select id, status, cardinality(members) as n, snapshot is not null as snap from public.live_trials where household_id = $1 and status = 'running'", [ids.house]));
    check(trial && trial.n === 2 && trial.snap, "live: the trial is on the server, for both members, with a snapshot for the next phone", trial);
    /* No reload: the trial's first log row reaches Ben's open app over Realtime and it loads the household again
       (features/live/sync.js, lhDiscover; tests/live-households.js covers the same). */
    await until(ben, () => document.querySelector('#lh-panel [data-act="lhjoin"]'), null, "Ben is offered the running trial", 30000);
    await ben.click('#lh-panel [data-act="lhjoin"]');
    await until(ben, () => window.TR.lhLinked() && window.S.sim && window.S.sim.phase === "play", null, "Ben joins the trial");
    const pair = await Promise.all([ada, ben].map((p) => p.evaluate(() => ({ seed: S.sim.seed, start: S.sim.live.startedAt, lid: window.TR.LH.lid, mode: S.sim.mode }))));
    check(pair[0].seed === pair[1].seed && pair[0].start === pair[1].start && pair[0].lid === pair[1].lid && pair[1].mode === "live", "live: both phones run the same simulated puppy from the same start", pair);
    await until(ben, () => window.TR.RT.status === "live", null, "Ben's phone is connected to Realtime", 30000);
    check(await ben.evaluate(() => window.TR.RT.status === "live"), "live: Ben's phone is connected to the household channel (Realtime)");
    await ada.click('[data-sim="endLive"]');
    const ended = await db.until(() => db.one("select status from public.live_trials where id = $1 and status = 'ended'", [trial && trial.id]));
    check(!!ended, "live: ending it on Ada's phone ends it on the server");
    await until(ben, () => window.S.sim && window.S.sim.phase === "result", null, "the end reaches Ben", 30000);
    check(await ben.evaluate(() => window.S.sim.phase === "result"), "live: the end reaches Ben's phone");
  });

  /* ---------- Reminders: browser notifications, and the server's push for a shared live trial ---------- */
  await journey("notifications", ["ada", "ben", "house"], async () => {
    /* 1. On the website (nativePush on in this browser): the explain-first flow, then the browser's own notifications
       (a stand-in for window.Notification, as tests/notifications.js: a headless browser shows none to look at). */
    const WEBNOTE = () => {
      window.__notes = []; window.__wreq = 0;
      let perm = "default";
      function N(title, o) { window.__notes.push({ title, body: o && o.body, tag: o && o.tag }); }
      Object.defineProperty(N, "permission", { get: () => perm });
      N.requestPermission = async () => { window.__wreq++; perm = "granted"; return perm; };
      window.Notification = N;
    };
    const w = await phone("ben-web", null, { flags: { nativePush: true }, init: WEBNOTE });
    await w.goto(APP + "#me");
    check((await signIn(w, BEN)).ok, "notifications: Ben signs in on a browser with notifications switched on (nativePush)");
    await ME.openMeFor(w, "#nt-me", { inner: true });
    check(/Notifications/.test(await text(w, "#nt-me")) && /hand-overs/i.test(await text(w, "#nt-me")), "notifications: Me has the Notifications card, with household hand-overs (he is in a household)", (await text(w, "#nt-me")).slice(0, 200));
    await w.click('#nt-me [data-act="ntturnon"]');
    check(await w.evaluate(() => window.__wreq) === 0, "notifications: turning them on explains first; the browser is not asked yet");
    await w.click('[data-act="ntallow"]');
    await until(w, () => window.__wreq === 1 && Notification.permission === "granted", null, "the browser asked once");
    const shown = await w.evaluate(() => { const R = { web: "on" }; TR.webShowNote(R, { title: "Biscuit: dinner", body: "Your turn." }, "trialrun-it-meal"); TR.webShowNote(R, { title: "Biscuit", body: "Awake" }, "trialrun-it-night"); return window.__notes.map((n) => n.tag); });
    check(shown.length === 1 && shown[0] === "trialrun-it-meal", "notifications: after Allow, the browser is asked once; a moment is shown, a night waking he did not opt into is held back", shown);
    await w.context().close();

    /* 2. The server's path: Ben's devices as the apps and the browser register them (a browser subscription made here,
       as PushManager.subscribe() would; an iPhone's APNs token; an Android phone's FCM token). */
    const sub = browserSubscription(RUN), apnsToken = crypto.randomBytes(32).toString("hex"), fcmToken = "itfcm_" + RUN + "_" + crypto.randomBytes(12).toString("hex");
    const reg = await ben.evaluate(async ([s, a, f]) => [await TRCloud.pushSubscribe("web", s.endpoint, s.p256dh, s.auth), await TRCloud.pushSubscribe("apns", a), await TRCloud.pushSubscribe("fcm", f)].map((r) => r.ok), [{ endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }, apnsToken, fcmToken]);
    const subs = await db.q("select id, platform from public.push_subscriptions where user_id = $1 order by platform", [ids.ben]);
    check(reg.every(Boolean) && subs.map((x) => x.platform).join() === "apns,fcm,web", "notifications: Ben's browser, iPhone and Android devices are registered for reminders", { reg, subs: subs.map((x) => x.platform) });
    /* Ada starts a trial shared with the household with Ben on duty all day, and a moment that opened a minute ago. */
    const day = new Date().toISOString().slice(0, 10), now = Date.now();
    const started = await ada.evaluate(async ([h, b, d, t]) => TRCloud.liveStart(h, { days: 3, quiet: { from: 23, to: 7 } },
      [{ id: d + "-itmeal", kind: "meal", g: "day", at: t - 60000, win: 30 }, { id: d + "-itwalk", kind: "walk", g: "day", at: t + 3 * 3600e3, win: 30 }],
      { morning: b, day: b, evening: b, night: b }, "itclient" + Math.random().toString(36).slice(2, 8), "itaction" + Math.random().toString(36).slice(2, 8)), [ids.house, ids.ben, day, now]);
    if (!check(started && started.ok && started.trial_id, "notifications: a live trial shared with the household, Ben on duty, a moment due now", started)) return;
    const before = stubs.log.push.length;
    await workers.cron("push", "* * * * *");
    const sent = async (n) => { for (let i = 0; i < 60 && stubs.log.push.length - before < n; i++) await sleep(250); return stubs.log.push.slice(before); };
    const got = await sent(4);
    const apns = got.find((x) => x.service === "apns"), fcm = got.find((x) => x.service === "fcm"), oauth = got.find((x) => x.service === "google_oauth"), web = got.find((x) => x.service === "webpush");
    const aj = apns && readJwt((apns.headers.authorization || "").replace(/^bearer /i, ""), pushKeys.apnsPublic);
    check(apns && apns.host === "api.sandbox.push.apple.com" && apns.path === "/3/device/" + apnsToken && apns.headers["apns-topic"] === "com.pawprentice.app" && apns.headers["apns-push-type"] === "alert"
      && aj && aj.valid && aj.header.alg === "ES256" && aj.header.kid === "ITKEY00001" && aj.payload.iss === "ITTEAM0001"
      && apns.body && apns.body.route === "trial" && /Your turn/.test(apns.body.aps.alert.body),
      "push: the cron reminds Ben, on duty, on his iPhone: APNs (sandbox), the app's topic, a signed token, \"Your turn\", opening the trial", apns && { host: apns.host, topic: apns.headers["apns-topic"], jwt: aj && aj.valid, body: apns.body });
    const oj = oauth && readJwt(oauth.assertion, pushKeys.fcmPublic);
    check(oauth && oj && oj.valid && oj.header.alg === "RS256" && oj.payload.iss === "push@pawprentice-integration.example.test" && /firebase\.messaging/.test(oj.payload.scope)
      && fcm && fcm.path === "/v1/projects/pawprentice-integration/messages:send" && fcm.headers.authorization === "Bearer ya29.integration-not-real" && fcm.body.message.token === fcmToken && fcm.body.message.data.route === "trial",
      "push: and on his Android phone: an OAuth token from the service account (signed), then FCM's send with his token, opening the trial", fcm && { path: fcm.path, data: fcm.body.message.data });
    let wp = null;
    try { wp = web && JSON.parse(sub.decrypt(web.body)); } catch (e) { wp = { error: e.message }; }
    check(web && web.endpoint === sub.endpoint && web.headers["content-encoding"] === "aes128gcm" && new RegExp("^vapid t=[^,]+, k=" + pushKeys.VAPID_PUBLIC_KEY + "$").test(web.headers.authorization || "") && wp && wp.url === "./#trial" && /Your turn/.test(wp.body || ""),
      "push: and in his browser: Web Push, encrypted for that browser alone (read back here with its keys), signed with the VAPID key", wp);
    check(!JSON.stringify(got.map((x) => ({ b: x.body && !Buffer.isBuffer(x.body) ? x.body : null, a: x.assertion || "" }))).match(/@integration\.test/), "push: nothing sent to Apple or Google carries an email address");
    const okRows = await db.until(async () => { const r = await db.q("select platform from public.push_subscriptions where user_id = $1 and last_ok_at is not null", [ids.ben]); return r.length === 3 ? r : null; });
    check(!!okRows, "push: the Worker reports each delivery back (push_report: last_ok_at on all three)");
    const n1 = stubs.log.push.length;
    await workers.cron("push", "* * * * *"); await sleep(2500);
    check(stubs.log.push.length === n1, "push: the next minute's run reminds nobody again for the same moment (live_push_claim)", stubs.log.push.length - n1);
    /* The app's "Send a test notification" (Me, in the apps): the Worker checks who is asking from their sign-in. */
    const tok = await ben.evaluate(async () => { const r = await TRCloud.accessToken(); return r && r.ok ? r.token : null; });
    const n2 = stubs.log.push.length;
    const t1 = await fetch(workers.push + "/native/test", { method: "POST", headers: { Authorization: "Bearer " + tok } });
    const tj = await t1.json().catch(() => null);
    const tests = stubs.log.push.slice(n2).filter((x) => x.service === "apns" || x.service === "fcm");
    check(t1.status === 200 && tj && tj.sent === 2 && tests.length === 2 && tests.every((x) => (x.body.route || (x.body.message && x.body.message.data.route)) === "me"), "push: POST /native/test with Ben's sign-in sends one test to his iPhone and Android phone (not the browser)", { status: t1.status, tj });
    const anon = await fetch(workers.push + "/native/test", { method: "POST" });
    check(anon.status === 401, "push: without a sign-in the test is refused", anon.status);
    /* Cleanup for the journeys after: the trial ends as its owner would end it. */
    await db.q("update public.live_trials set status = 'ended', ended_at = now() where id = $1", [started.trial_id]);
  });

  /* ---------- Theory test marked by the database; certificate checked on verify.html ---------- */
  await journey("marking", ["ada"], async () => {
    await ada.evaluate(() => go("test"));
    await until(ada, () => /marks your answers/.test((document.querySelector("#mark-note") || {}).textContent || ""), null, "the marking note");
    await ada.click('button[data-act="mcstart"]');
    await ada.waitForSelector("button[data-tq]");
    const att = await ada.evaluate(() => ({ att: S.test.mc.att, n: S.test.mc.qs.length }));
    const row = await db.one("select id, cardinality(question_ids) as n, closed_at from public.test_attempts where user_id = $1 order by started_at desc limit 1", [ids.ada]);
    check(row && row.id === att.att && row.n === 20 && att.n === 20 && !row.closed_at, "marking: the database draws the 20 questions (an open attempt)", { att, row });
    await ada.evaluate(() => {
      const mc = S.test.mc;
      while (mc.status === "run" && mc.i < mc.qs.length) document.querySelector('button[data-tq="' + bankQ(mc.qs[mc.i].id).a + '"]').click();
    });
    await until(ada, () => S.test.mc.mk === "server", null, "marked by the server");
    const closed = await db.one("select score, passed, outcome from public.test_attempts where id = $1", [att.att]);
    check(closed && closed.passed && closed.score === 20 && (await ada.evaluate(() => S.test.mc.score === 20 && S.test.mc.passed)), "marking: the answers are marked by the database (20 of 20, passed) and the app shows its mark", closed);
    check(/Marked online by Pawprentice/.test(await text(ada, "#mark-note")), "marking: the result says it was marked online");
    /* The other two parts and the trial are passed on the phone (not server-marked); then the certificate. */
    await ada.evaluate(() => { S.trial.status = "done"; ["hz", "rd"].forEach((k) => { S.test[k].passed = true; S.test[k].status = "done"; }); S.test.rd.score = 12; save(); go("pass"); });
    await ada.click('button[data-act="acert"]');
    await ada.waitForSelector(".certqr");
    const cert = await ada.evaluate(() => S.certOnline);
    const c = await db.one("select code, server_marked, attempt_id, first_name, parts from public.certificates where user_id = $1", [ids.ada]);
    check(cert && c && c.code === cert.code && c.server_marked && c.attempt_id === att.att && c.first_name === "Ada" && c.parts.mc_marked === "server", "certificate: issued by the database from the server-marked pass", c);
    check(cert && cert.link && cert.link.startsWith(APP + "verify.html"), "certificate: its check link points at this site", cert);
    const v = await phone("breeder");
    await v.goto(cert.link);
    await until(v, () => /Genuine certificate/.test(document.body.innerText), null, "verify.html says genuine");
    const vt = await v.locator("body").innerText();
    check(/Genuine certificate/.test(vt) && /marked online by Pawprentice/i.test(vt) && /\bA\b/.test(vt), "verify.html: anyone can check it (genuine, first initial, marked online)", vt.slice(0, 300));
    await v.goto(APP + "verify.html?code=TRC-ZZZZ-ZZZZ");
    await until(v, () => !/Checking/i.test(document.body.innerText) && /not|no certificate/i.test(document.body.innerText), null, "verify.html: unknown code");
    check(!/Genuine certificate/.test(await v.locator("body").innerText()), "verify.html: an unknown code is not genuine");
    await v.context().close();
    /* Server marking is required (seed.sql): without a server-marked pass the database refuses a certificate. */
    if (!skip("marking: Ben's certificate refused without a server-marked pass", ["ben"])) {
      const r = await ben.evaluate(() => window.TRCloud.issueCertificate({ first_name: "Ben", nation: "eng", parts: { mc: 20, hz: 10, rd: 12 } }));
      check(r && !r.ok && !(await db.one("select 1 from public.certificates where user_id = $1", [ids.ben])), "certificate: refused without a pass marked by the database", r);
    }
  });

  /* ---------- AI question (ask Worker; Anthropic stubbed) ---------- */
  await journey("ask", ["ada"], async () => {
    await ada.evaluate(() => go("learn"));
    await ada.waitForSelector("#ask-box textarea");
    await ada.fill("#ask-box textarea", "How long should a training session be for a 10 week old puppy?");
    await ada.click('#ask-box button[type="submit"]');
    await until(ada, () => /Integration stub answer/.test((document.querySelector("#ask-box") || {}).textContent || ""), null, "the answer appears");
    const call = stubs.log.anthropic[stubs.log.anthropic.length - 1];
    check(call && call.key === TEST_KEYS.ANTHROPIC_API_KEY && /10 week old puppy/.test(call.question || ""), "ask: the Worker asks Claude (stubbed) with the question and the test key, and the app shows the answer", call && { model: call.model });
    check(!/SAFETY/.test(await text(ada, "#ask-box")), "ask: the safety line is taken out of the answer");
  });

  /* ---------- Pilot: join with a code, send feedback ---------- */
  await journey("pilot", ["ben"], async () => {
    await ben.evaluate(() => go("me"));
    await ME.openMeFor(ben, "#me-pilot");
    await ben.waitForSelector("#pilot-code");
    await ben.fill("#pilot-code", PILOT_CODE);
    await ben.click('#me-pilot [data-act="pilotjoin"]');
    await until(ben, () => /Integration pilot/.test((document.querySelector("#me-pilot") || {}).textContent || ""), null, "Ben is in the pilot group");
    const m = await db.one("select c.label from public.pilot_members m join public.pilot_cohorts c on c.id = m.cohort_id where m.user_id = $1", [ids.ben]);
    check(m && m.label === "Integration pilot", "pilot: the code puts Ben's account in the pilot group", m);
    const WHAT = "Integration run " + RUN + ": the hazard clip paused once.";
    await ben.click(".pfb-top");
    await ben.waitForSelector("#pilot-fb[open] #pfb-what");
    await ben.fill("#pfb-what", WHAT);
    await ben.check('input[name="pfb-rating"][value="4"]', { force: true });
    await ben.click('[data-act="pfbreview"]');
    check(/sent with your account/.test(await text(ben, "#pilot-fb .note")), "pilot: the check step says it goes with the account");
    await ben.click('[data-act="pfbsend"]');
    await until(ben, () => /has been sent/.test((document.querySelector("#pilot-fb") || {}).textContent || ""), null, "feedback sent");
    const fb = await db.one("select f.what, f.rating, f.context, c.label from public.pilot_feedback f left join public.pilot_cohorts c on c.id = f.cohort_id where f.user_id = $1", [ids.ben]);
    check(fb && fb.what === WHAT && fb.rating === 4 && fb.label === "Integration pilot" && fb.context.screen, "pilot: the feedback is in the database, filed under the group, with its details", fb && { rating: fb.rating, label: fb.label, screen: fb.context.screen });
    await ben.click('[data-act="pfbclose"]');
    have.pilot = true;
  });

  /* ---------- Kickstarter backer code ---------- */
  await journey("backers", [], async () => {
    cat = await phone("cat", SAVE("Cat Smith"));
    await cat.goto(APP + "#me");
    check((await signIn(cat, CAT)).ok, "backers: Cat signs in");
    ids.cat = await db.userId(CAT);
    have.cat = !!ids.cat && !!(await cat.evaluate(() => window.TRCloud.user()));
    await cat.goto(APP + "#redeem=" + BACKER_CODE);
    await cat.waitForSelector("#bk-code");
    check(await cat.inputValue("#bk-code") === BACKER_CODE, "backers: the #redeem= link fills in the code");
    await cat.click('[data-act="bkredeem"]');
    await cat.waitForSelector("#bk-ok");
    check(/Founding household/.test(await text(cat, "#bk-ok")), "backers: the app says which reward it is", await text(cat, "#bk-ok"));
    const b = await db.one("select redeemed_by from public.backers where backer_ref = 'IT-0001'");
    const e = await db.one("select pass, source from public.entitlements where user_id = $1 and revoked_at is null", [ids.cat]);
    check(b && b.redeemed_by === ids.cat && e && e.pass === "household", "backers: the code is redeemed by Cat's account and gives a Household pass", { b, e });
    /* A used code says so, for anyone else. */
    if (skip("backers: a used code refused for Ben", ["ben"])) return;
    await ben.goto(APP + "#redeem=" + BACKER_CODE);
    await ben.waitForSelector("#bk-code");
    await ben.click('[data-act="bkredeem"]');
    await until(ben, () => !window.TR.BK.busy && /used|not recognised|already/i.test((document.querySelector("#bk-msg") || {}).textContent || ""), null, "a used code is refused");
    check(!(await db.one("select 1 from public.entitlements where user_id = $1 and source = 'backer'", [ids.ben])), "backers: a used code gives nobody else anything", await text(ben, "#bk-msg"));
  });

  /* ---------- Data export (admin console) and account deletion ---------- */
  await journey("account", [], async () => {
    ids.admin = await createUser(STACK.api, STACK.serviceKey, ADMIN);
    await db.q("insert into public.admin_users (user_id, role, note) values ($1, 'admin', 'Integration test')", [ids.admin]);
    const adm = await phone("admin");
    await adm.goto(APP + "admin/");
    await adm.waitForSelector("#a-email");
    const before = await mail.seen(ADMIN);
    await adm.fill("#a-email", ADMIN);
    await adm.click('form[data-form="signin"] button[type="submit"]');
    await adm.waitForSelector("#a-code");
    await adm.fill("#a-code", (await mail.waitForCode(ADMIN, before)).code);
    await adm.click('form[data-form="signin"] button[type="submit"]');
    await adm.waitForSelector(".anav");
    check(await adm.locator('.anav [data-tab="people"]').count() === 1, "admin: the admin signs in to the console with an emailed code");
    /* The pilot dry run's check against the real report (docs/pilot-dryrun.md): the Pilot tab counts Ben's group. */
    if (!skip("pilot: the Pilot tab counts Ben's group", ["pilot"])) {
      await adm.click('.anav [data-tab="pilot"]');
      await adm.waitForSelector("#pi-cohorts");
      const row = await adm.$$eval("#pi-cohorts tbody tr", (trs) => trs.map((tr) => [tr.querySelector("th").textContent.trim()].concat([...tr.querySelectorAll("td")].map((td) => td.textContent.trim()))).find((r) => r[0] === "Integration pilot"));
      check(row && parseInt(row[1], 10) >= 1 && parseInt(row[9], 10) >= 1, "pilot: the admin's Pilot tab shows Ben's group with its members and feedback, from admin_pilot_report()", row);
    }
    if (skip("account: Cat's data exported by the admin, then her account deleted", ["cat"])) { await adm.context().close(); return; }
    await adm.click('[data-tab="people"]');
    await adm.fill("#u-email", CAT);
    await adm.fill("#u-reason", "Subject access request IT-" + RUN);
    await adm.click('form[data-form="lookup"] button');
    await adm.waitForSelector("#person");
    check(new RegExp(CAT.replace(/[.]/g, "\\.")).test(await text(adm, "#person")) && /household/i.test(await text(adm, "#person")), "admin: finds Cat, with her passes", (await text(adm, "#person")).slice(0, 200));
    const dl = adm.waitForEvent("download");
    await adm.click('[data-act="u-export"]');
    await adm.waitForSelector("#dlg[open]");
    await adm.fill("#dlg-reason", "Subject access request IT-" + RUN);
    await adm.click("#dlg-ok");
    const file = await dl;
    const exported = JSON.parse(fs.readFileSync(await file.path(), "utf8"));
    check(exported.account && exported.account.email === CAT && Array.isArray(exported.entitlements) && exported.entitlements.length >= 1, "export: a JSON file with Cat's account and passes", Object.keys(exported));
    const audit = await db.one("select reason from public.admin_audit where action = 'data_exported' and actor_id = $1", [ids.admin]);
    check(audit && /IT-/.test(audit.reason), "export: recorded in the audit log with its reason", audit);
    await adm.context().close();
    /* Cat deletes her account in the app. */
    await cat.evaluate(() => go("me"));
    await ME.openMeFor(cat, "#acct");
    await cat.click('[data-act="adelete"]');
    await until(cat, () => !window.TRCloud.user() && /deleted/i.test((document.querySelector("#acct-msg") || document.body).textContent || ""), null, "account deleted");
    const gone = await db.one("select (select count(*) from auth.users where id = $1)::int as users, (select count(*) from public.progress where user_id = $1)::int as progress", [ids.cat]);
    check(gone && gone.users === 0 && gone.progress === 0, "delete: the account and its saved progress are gone from the database", gone);
    check(!(await cat.evaluate(() => window.TRCloud.user())), "delete: the app is signed out");
  });

  await browser.close();
  await workers.close();
  await web.close();
  await db.close();
  if (notes.length) console.log("\nnotes:\n  " + notes.slice(0, 30).join("\n  "));
  if (skipped.length) console.log("\nskipped (a prerequisite failed or was not run):\n  " + skipped.join("\n  "));
  console.log("\nerrors", JSON.stringify(errs, null, 1));
  if (errs.length) console.log(`screenshots of the pages at each failure: ${SHOTS}`);
  process.exit(errs.length || skipped.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
