/* Unit tests for the admin console's data layer (www/js/admin/api.js) and helpers (www/js/admin/util.js), and the
   word filter's data file (supabase/word-filter.json and scripts/word-filter.mjs). No browser, no network.
   Run with: node --test tests/admin-api.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MESSAGES, classify, createAdminApi, fail } from "../www/js/admin/api.js";
import { csvCell, html, isHtml, sla, textOrHtml, toCsv, waitlistCsv } from "../www/js/admin/util.js";
import { readList, toSql } from "../scripts/word-filter.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/* A fake fetch that records calls and answers with the next queued response. */
function fakeFetch(answers = []) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const a = answers.length ? answers.shift() : { status: 200, body: null };
    if (a.throw) throw new Error("offline");
    return { ok: a.status >= 200 && a.status < 300, status: a.status, text: async () => (a.body === undefined ? "" : JSON.stringify(a.body)) };
  };
  f.calls = calls;
  return f;
}
const api = (fetch, token = "tok") => createAdminApi({ url: "https://proj.supabase.co/", anonKey: "anon", token: async () => token, fetch });

test("calls go to the REST rpc endpoint with the anon key and the admin's own token", async () => {
  const f = fakeFetch([{ status: 200, body: "admin" }]);
  const r = await api(f).role();
  assert.deepEqual(r, { ok: true, role: "admin" });
  assert.equal(f.calls[0].url, "https://proj.supabase.co/rest/v1/rpc/my_admin_role");
  assert.equal(f.calls[0].init.method, "POST");
  assert.equal(f.calls[0].init.headers.apikey, "anon");
  assert.equal(f.calls[0].init.headers.Authorization, "Bearer tok");
  assert.equal(f.calls[0].init.credentials, "omit");
});

test("an unknown role is null; not configured, signed out and offline never call the server", async () => {
  assert.equal((await api(fakeFetch([{ status: 200, body: null }])).role()).role, null);
  assert.equal((await api(fakeFetch([{ status: 200, body: "superuser" }])).role()).role, null);
  const off = createAdminApi({ url: "", anonKey: "", token: async () => "t", fetch: fakeFetch() });
  assert.equal(off.enabled, false);
  assert.equal((await off.dashboard()).error.code, "disabled");
  const f = fakeFetch();
  assert.equal((await api(f, null).dashboard()).error.code, "signed_out");
  assert.equal(f.calls.length, 0);
  assert.equal((await api(fakeFetch([{ throw: true }])).dashboard()).error.code, "network");
});

test("server errors become friendly codes, never the server's own text", () => {
  assert.equal(classify(400, { code: "P0001", message: "not_admin" }), "not_admin");
  assert.equal(classify(400, { code: "P0001", message: "confirm_required" }), "confirm_required");
  assert.equal(classify(404, { code: "PGRST202", message: "Could not find the function" }), "not_set_up");
  assert.equal(classify(401, { code: "PGRST301", message: "JWT expired" }), "session_expired");
  assert.equal(classify(403, { code: "42501", message: "permission denied for function admin_dashboard" }), "not_admin");
  assert.equal(classify(400, { code: "23514", message: "new row violates check constraint" }), "invalid_input");
  assert.equal(classify(500, { message: "select * from secrets" }), "unknown");
  assert.equal(classify(500, null), "unknown");
  assert.deepEqual(fail("made_up"), { ok: false, error: { code: "unknown", message: MESSAGES.unknown } });
  for (const [k, v] of Object.entries(MESSAGES)) assert.ok(v.length > 10 && /[.)]$/.test(v), k);
});

test("every action needs a reason before anything is sent", async () => {
  const f = fakeFetch(), a = api(f);
  for (const r of [
    await a.reportAction("r", "dismiss", ""), await a.reportAction("r", "warn", "  x "), await a.hideMeetup("m", true, "no"),
    await a.sanction("u", "warning", ""), await a.liftSanction("s", ""), await a.contactEmail("u", ""), await a.concernAction("c", "reviewed", ""),
    await a.filterDecision("f", "approve", ""), await a.verifyPartner("o", "verified", ""), await a.partnerPlan("o", "pilot", null, null, ""),
    await a.findUser("a@b.co", ""), await a.revokeCertificate("TRC1", "", "TRC1"), await a.grantPass("u", "learner", ""),
    await a.revokePass("e", "", "REVOKE"), await a.exportUser("u", ""), await a.deleteUser("u", "", "a@b.co", "a@b.co"), await a.logExport("waitlist_csv", 1, ""),
    await a.addNote("report", "r", "")
  ]) assert.equal(r.error.code, "reason_required");
  assert.equal(f.calls.length, 0);
});

test("destructive actions need the typed confirmation, checked here and sent to the server", async () => {
  const f = fakeFetch([{ status: 204 }, { status: 204 }, { status: 204 }, { status: 204 }]), a = api(f);
  assert.equal((await a.reportAction("r", "ban", "Abuse", { confirm: "ban" })).error.code, "confirm_required");
  assert.equal((await a.sanction("u", "ban", "Abuse", {})).error.code, "confirm_required");
  assert.equal((await a.revokeCertificate("TRC7Q4K9MZP", "Cheating", "TRC7Q4K9MZ")).error.code, "confirm_required");
  assert.equal((await a.revokePass("e1", "Refund", "revoke")).error.code, "confirm_required");
  assert.equal((await a.deleteUser("u1", "Erasure", "someone@else.com", "alice@example.com")).error.code, "confirm_required");
  assert.equal(f.calls.length, 0);
  assert.ok((await a.reportAction("r", "ban", "Abuse", { confirm: "BAN" })).ok);
  assert.deepEqual(f.calls[0].body, { p_report: "r", p_action: "ban", p_reason: "Abuse", p_days: null, p_confirm: "BAN" });
  assert.ok((await a.revokeCertificate("TRC7Q4K9MZP", " Cheating ", "trc-7q4k-9mzp")).ok);
  assert.deepEqual(f.calls[1].body, { p_code: "TRC7Q4K9MZP", p_reason: "Cheating", p_confirm: "trc-7q4k-9mzp" });
  assert.ok((await a.deleteUser("u1", "Erasure ER-1", " Alice@Example.com ", "alice@example.com")).ok);
  assert.equal(f.calls[2].body.p_confirm_email, "Alice@Example.com");
  assert.ok((await a.reportAction("r", "suspend", "Spam", { days: "14" })).ok);
  assert.equal(f.calls[3].body.p_days, 14);
});

test("rejecting a partner needs a note for the organisation; lookups need a real email", async () => {
  const f = fakeFetch([{ status: 204 }]), a = api(f);
  assert.equal((await a.verifyPartner("o", "rejected", "No licence", "")).error.code, "note_required");
  assert.equal((await a.findUser("not an email", "Ticket 1")).error.code, "invalid_email");
  assert.equal(f.calls.length, 0);
  assert.ok((await a.partnerPlan("o", "rescue", "2027-12-31", "", "Invoice 1")).ok);
  assert.deepEqual(f.calls[0].body, { p_org: "o", p_plan: "rescue", p_until: "2027-12-31", p_seats: null, p_reason: "Invoice 1" });
});

test("CSV cells cannot run as spreadsheet formulas", () => {
  for (const bad of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\tx", "\rx"]) assert.equal(csvCell(bad)[1], "'", bad);
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell("a,b"), '"a,b"');
  const csv = toCsv(["a"], [["x"]]);
  assert.ok(csv.startsWith("﻿") && csv.endsWith("\r\n"));
});

test("the waitlist CSV holds only people who agreed to marketing, once per email, newest sign-up first wins", () => {
  const out = waitlistCsv([
    { email: "A@x.com", first_name: "Old", marketing_consent: true, created_at: "2026-01-01" },
    { email: "a@x.com ", first_name: "New", marketing_consent: true, created_at: "2026-02-01" },
    { email: "b@x.com", first_name: "No", marketing_consent: false, created_at: "2026-03-01" },
    { email: "c@x.com", first_name: "=cmd|' /C calc'!A0", marketing_consent: true, created_at: "2026-04-01" },
    { email: "d@x.com", first_name: "Maybe", marketing_consent: "true", created_at: "2026-04-01" }
  ]);
  assert.equal(out.rows, 2);
  assert.ok(/"a@x\.com","New"/.test(out.text) && !/Old|"No"|b@x|Maybe/.test(out.text));
  assert.ok(out.text.includes(`"'=cmd`));
});

test("the response target: due, then overdue after 24 hours", () => {
  const t0 = Date.parse("2026-12-10T10:00:00Z");
  assert.deepEqual([sla("2026-12-10T10:00:00Z", t0 + 2 * 3600e3).label, sla("2026-12-10T10:00:00Z", t0 + 2 * 3600e3).overdue], ["Due in 22 h", false]);
  assert.equal(sla("2026-12-10T10:00:00Z", t0 + 23.75 * 3600e3).label, "Due in 15 min");
  assert.deepEqual([sla("2026-12-10T10:00:00Z", t0 + 30 * 3600e3).label, sla("2026-12-10T10:00:00Z", t0 + 30 * 3600e3).overdue], ["Overdue by 6 h", true]);
});

test("the word filter file is valid, bad terms are caught, and the generated SQL is up to date", () => {
  const { terms, problems } = readList(JSON.parse(fs.readFileSync(path.join(ROOT, "supabase", "word-filter.json"), "utf8")));
  assert.deepEqual(problems, []);
  assert.ok(["block", "review", "allow"].every((a) => terms.some((t) => t[1] === a)));
  const bad = readList({ block: { profanity: ["Shout", "ok term", "ok term"] }, review: {}, allow: ["x"] }).problems;
  assert.equal(bad.length, 3, bad.join("; "));
  assert.equal(toSql(terms), fs.readFileSync(path.join(ROOT, "supabase", "word-filter.sql"), "utf8"));
  assert.ok(toSql([["o'clock", "review", "money"]]).includes("'o''clock'"));
});

test("AI answer reports: the queue and closing one (reason required) call the 0009 functions", async () => {
  const f = fakeFetch([{ status: 200, body: [{ id: "a", reference: "ABCD2345" }] }, { status: 204 }]);
  const a = api(f);
  assert.deepEqual(await a.aiReports("closed"), { ok: true, reports: [{ id: "a", reference: "ABCD2345" }] });
  assert.equal(f.calls[0].url, "https://proj.supabase.co/rest/v1/rpc/admin_ai_reports");
  assert.deepEqual(f.calls[0].body, { p_status: "closed" });
  assert.equal((await a.aiReportAction("a", "reviewed", "")).error.code, "reason_required");
  assert.equal(f.calls.length, 1);
  assert.equal((await a.aiReportAction("a", "actioned", "  changed the prompt ")).ok, true);
  assert.deepEqual(f.calls[1].body, { p_report: "a", p_status: "actioned", p_reason: "changed the prompt" });
});

/* docs/security-review.md, finding 30: the console's dialog (ask() in console.js) shows intro and confirmLabel as
   text unless they are built with html`...`, which escapes every value it is given. */
test("html`...` escapes every value and keeps its own markup", () => {
  const name = '<img src=x onerror="alert(1)">Eve\'s';
  const h = html`<b>${name}</b> loses access (${3} days).`;
  assert.ok(isHtml(h));
  assert.equal(String(h), "<b>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;Eve&#39;s</b> loses access (3 days).");
  assert.equal(String(html`${["<a>", html`<i>ok</i>`]} and ${null}`), "&lt;a&gt;<i>ok</i> and ");
  assert.equal(String(html`for ${1 === 1 ? html`each of <b>${"<n>"}</b>` : "one"}`), "for each of <b>&lt;n&gt;</b>");
  assert.ok(!isHtml("<b>x</b>"));
});

test("the dialog inserts plain text escaped, and only html`...` as markup", () => {
  assert.equal(textOrHtml("Tom & <b>Jerry</b>'s"), "Tom &amp; &lt;b&gt;Jerry&lt;/b&gt;&#39;s");
  assert.equal(textOrHtml(html`<b>${"Tom & Jerry"}</b>`), "<b>Tom &amp; Jerry</b>");
  assert.equal(textOrHtml(undefined), "");
});

test("no dialog caller passes markup as a plain string, or escapes a value twice", () => {
  const dir = path.join(ROOT, "www/js/admin"), bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    fs.readFileSync(path.join(dir, f), "utf8").split("\n").forEach((line, i) => {
      const at = `${f}:${i + 1}`;
      /* intro and confirmLabel values, and the intro builders handed to decide() in meetups.js and qa.js */
      if (!/\b(intro|confirmLabel): |decide\(.*=> \(?/.test(line) || /^\s*(\/\*|\*)/.test(line)) return;
      if (/(^|[^l])`[^`$]*<(b|code|i|a|br)\b/.test(line)) bad.push(at + ": markup in a plain template (use html`...`)");
      if (/html`[^`]*\$\{esc\(/.test(line) || /(intro|confirmLabel): `[^`]*\$\{esc\(/.test(line)) bad.push(at + ": esc() inside a dialog text (it is escaped already)");
    });
  }
  assert.deepEqual(bad, []);
});
