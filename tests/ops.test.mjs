/* Unit tests for the admin console's operations helpers (www/js/admin/ops-lib.js): the proposed remote switches file
   against REMOTE_POLICY, the line diff, Worker health addresses, data request due dates, the content review counts,
   the payment dashboard links and the reply templates. No browser, no network.
   Run with: node --test tests/ops.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DRAFT_MARK, SERVICES, TEMPLATES, allowedFor, contentFiles, coverage, dashboardLink, diffLines, dueLabel, fillTemplate, healthUrl, proposeFlags, repoDoc, versionFrom } from "../www/js/admin/ops-lib.js";
import { REMOTE_POLICY, applyRemote } from "../www/js/app/core/remote-flags.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = { payments: false, cats: false, meetups: false, aiConsent: true, priceTest: false, animatedPuppy: false, locales: ["en", "de"], seasonEvents: ["fireworks", "christmas", "summer"] };
const CFG = { supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", paymentsUrl: "" };

test("allowedFor describes REMOTE_POLICY in words", () => {
  assert.equal(allowedFor("meetups").on, false);
  assert.equal(allowedFor("meetups").off, true);
  assert.match(allowedFor("meetups").text, /never on/);
  assert.equal(allowedFor("aiConsent").off, false);
  assert.match(allowedFor("aiConsent").text, /Never off/);
  assert.equal(allowedFor("locales").narrow, true);
  assert.match(allowedFor("payments").text, /paymentsUrl/);
  assert.equal(allowedFor("notAFlag").listed, false);
});

test("proposeFlags: an allowed proposal makes a file the app accepts in full", () => {
  const r = proposeFlags({ base: BASE, wanted: { cats: true, animatedPuppy: true, seasonEvents: ["fireworks"], locales: ["en"] }, cfg: CFG, expires: "2099-01-01", now: Date.parse("2026-12-12") });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const file = JSON.parse(r.text);
  assert.deepEqual(file.flags, { animatedPuppy: true, cats: true, locales: ["en"], seasonEvents: ["fireworks"] });
  assert.equal(file.expires, "2099-01-01");
  assert.match(file.about, /REMOTE_POLICY/);
  assert.equal(applyRemote(BASE, file.flags, CFG).refused.length, 0);
});

test("proposeFlags: off-only flags cannot be switched on, never-off flags cannot be switched off", () => {
  const r = proposeFlags({ base: BASE, wanted: { meetups: true, aiConsent: false }, cfg: CFG });
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => e.flag).sort(), ["aiConsent", "meetups"]);
  assert.match(r.errors.find((e) => e.flag === "meetups").message, /never be switched on remotely/);
  assert.match(r.errors.find((e) => e.flag === "aiConsent").message, /never be switched off remotely/);
  assert.deepEqual(r.flags, {});
});

test("proposeFlags: narrow-only lists can only shrink, and English stays", () => {
  let r = proposeFlags({ base: BASE, wanted: { seasonEvents: ["fireworks", "easter"], locales: ["en", "de", "fr"] }, cfg: CFG });
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => e.flag).sort(), ["locales", "seasonEvents"]);
  r = proposeFlags({ base: BASE, wanted: { locales: [] }, cfg: CFG });
  assert.equal(r.ok, true);
  assert.deepEqual(r.flags.locales, ["en"]);
  r = proposeFlags({ base: BASE, wanted: { locales: "en" }, cfg: CFG });
  assert.match(r.errors[0].message, /must be a list/);
});

test("proposeFlags: prerequisites in config.js and other flags, unknown flags, wrong types, the same as config.js", () => {
  let r = proposeFlags({ base: BASE, wanted: { payments: true }, cfg: CFG });
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /paymentsUrl/);
  r = proposeFlags({ base: BASE, wanted: { priceTest: true }, cfg: Object.assign({}, CFG, { paymentsUrl: "https://pay.example" }) });
  assert.match(r.errors[0].message, /payments on as well/);
  r = proposeFlags({ base: BASE, wanted: { companionX: true, cats: "yes", meetups: false }, cfg: CFG });
  assert.deepEqual(r.errors.map((e) => e.flag).sort(), ["cats", "companionX"]);
  assert.ok(r.notes.some((n) => /meetups: already off/.test(n)));
});

test("proposeFlags: expires must be a future date", () => {
  const now = Date.parse("2026-12-12");
  assert.equal(proposeFlags({ base: BASE, wanted: {}, expires: "2026-01-01", now }).ok, false);
  assert.equal(proposeFlags({ base: BASE, wanted: {}, expires: "next week", now }).ok, false);
  assert.equal(proposeFlags({ base: BASE, wanted: {}, expires: "2027-01-01", now }).ok, true);
});

test("every flag in REMOTE_POLICY is described and proposeFlags agrees with applyRemote", () => {
  for (const k of Object.keys(REMOTE_POLICY)) assert.equal(allowedFor(k).listed, true, k);
  const cfg = fs.readFileSync(path.join(ROOT, "www", "config.js"), "utf8");
  const box = { window: {} };
  new Function("window", cfg)(box.window);
  const base = box.window.TR_CONFIG.flags;
  for (const k of Object.keys(REMOTE_POLICY)) {
    if (!(k in base) || Array.isArray(base[k])) continue;
    const r = proposeFlags({ base, wanted: { [k]: !base[k] }, cfg: box.window.TR_CONFIG });
    const app = applyRemote(base, { [k]: !base[k] }, box.window.TR_CONFIG);
    assert.equal(r.ok, app.refused.length === 0, k);
  }
});

test("diffLines marks added and removed lines", () => {
  const d = diffLines('{\n  "a": 1,\n  "b": 2\n}\n', '{\n  "a": 1,\n  "c": 3\n}\n');
  assert.deepEqual(d.filter((x) => x.op !== " ").map((x) => x.op + x.line.trim()), ['-"b": 2', '+"c": 3']);
  assert.equal(diffLines("", "x").filter((x) => x.op === "+").length, 1);
});

test("healthUrl: /health on each Worker, https only (localhost allowed), empty when unset", () => {
  assert.equal(healthUrl(""), "");
  assert.equal(healthUrl(undefined), "");
  assert.equal(healthUrl("https://ask.example.workers.dev/ask"), "https://ask.example.workers.dev/health");
  assert.equal(healthUrl("https://pay.example.workers.dev/"), "https://pay.example.workers.dev/health");
  assert.equal(healthUrl("https://w.example/base?x=1"), "https://w.example/base/health");
  assert.equal(healthUrl("http://localhost:8787"), "http://localhost:8787/health");
  assert.equal(healthUrl("http://insurer.example.com"), "");
  assert.equal(healthUrl("javascript:alert(1)"), "");
  assert.deepEqual(SERVICES.map((s) => s[2]), ["askUrl", "paymentsUrl", "emailUrl", "insurerUrl", "pushUrl"]);
  const cfg = fs.readFileSync(path.join(ROOT, "www", "config.js"), "utf8");
  for (const [, , key] of SERVICES) assert.match(cfg, new RegExp("\\b" + key + ': ""'), key + " is in config.js, empty");
});

test("versionFrom reads APP_VERSION", () => {
  assert.equal(versionFrom('export const APP_VERSION = "1.4.0";'), "1.4.0");
  assert.equal(versionFrom("nothing"), "");
  assert.notEqual(versionFrom(fs.readFileSync(path.join(ROOT, "www", "js", "app", "core", "version.js"), "utf8")), "");
});

test("dueLabel: due, due soon and overdue", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.deepEqual(dueLabel("2026-12-30T12:00:00Z", now), { overdue: false, soon: false, label: "Due in 18 days" });
  assert.equal(dueLabel("2026-12-15T12:00:00Z", now).soon, true);
  assert.deepEqual(dueLabel("2026-12-11T12:00:00Z", now), { overdue: true, soon: false, label: "Overdue by 1 day" });
  assert.match(dueLabel("2026-12-12T15:00:00Z", now).label, /Due in 3 h/);
  assert.equal(dueLabel(null, now), null);
});

test("contentFiles and coverage count the review status per area, as scripts/content-review.mjs does", () => {
  const sw = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");
  const files = contentFiles(sw);
  assert.ok(files.en && files.en.length > 5, "English content files are listed");
  assert.ok(!Object.values(files).flat().some((f) => /emails\//.test(f)));
  const en = {};
  for (const n of files.en) en[n] = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "content", "en", n + ".json"), "utf8"));
  const c = coverage(en, "en");
  assert.ok(c.total.total > 0);
  assert.equal(c.total.draft + c.total.in_review + c.total.approved, c.total.total);
  assert.equal(c.rows.reduce((s, r) => s + r.total, 0), c.total.total);
  assert.ok(c.total.blockingOpen <= c.total.blocking);
  assert.deepEqual(contentFiles("no list here"), {});
});

test("dashboardLink: Stripe payment or search, test mode, RevenueCat, nothing for others", () => {
  assert.equal(dashboardLink({ source: "stripe", payment_ref: "pi_1" }).href, "https://dashboard.stripe.com/payments/pi_1");
  assert.equal(dashboardLink({ source: "stripe", payment_ref: "pi_1", sandbox: true }).href, "https://dashboard.stripe.com/test/payments/pi_1");
  assert.equal(dashboardLink({ source: "stripe", source_ref: "cs_1 x" }).href, "https://dashboard.stripe.com/search?query=cs_1%20x");
  assert.equal(dashboardLink({ source: "play_store", source_ref: "GPA.1" }).href, "https://app.revenuecat.com/");
  assert.equal(dashboardLink({ source: "admin" }), null);
  assert.equal(repoDoc("https://someone.github.io/repo/", "docs/operations.md"), "https://github.com/someone/repo/blob/main/docs/operations.md");
  assert.equal(repoDoc("https://example.com/", "docs/x.md"), "");
});

test("reply templates are drafts with placeholders, and invent no contact details", () => {
  assert.match(DRAFT_MARK, /DRAFT/);
  for (const t of TEMPLATES) {
    assert.match(t.body, /\[your name\]/, t.id);
    assert.ok(!/@[a-z0-9-]+\.[a-z]/i.test(t.body), t.id + " has no email address");
    assert.ok(!/\+?\d[\d ]{7,}/.test(t.body), t.id + " has no phone number");
  }
  const t = TEMPLATES.find((x) => x.id === "dsar-received");
  const s = fillTemplate(t, { reference: "REF00009", due: "12 Jan 2027", received: "12 Dec 2026" });
  assert.match(s, /REF00009/);
  assert.match(s, /12 Jan 2027/);
  assert.ok(!/\[due date/.test(s) && !/\[date received\]/.test(s));
  assert.match(s, /\[first name\]/);
});
