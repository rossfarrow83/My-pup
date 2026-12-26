/* Helpers for the admin console's operations tabs (js/admin/ops.js; docs/operations.md) that need no browser: the
   proposed remote switches file and its checks, a line diff, Worker health addresses, data request due dates, the
   content review counts per area, dashboard links for payments, and the support reply templates.
   Tested in tests/ops.test.mjs (Node) and tests/ops.js (the console). */
import { REMOTE_POLICY, applyRemote } from "../app/core/remote-flags.js";
import { AREAS, plan } from "../app/features/review-plan.js";

/* ---------- Remote switches (www/flags.json) ---------- */

/* What REMOTE_POLICY allows for one flag, in words, and as { off, on, narrow, needs } for the form. */
export function allowedFor(name, policy = REMOTE_POLICY) {
  const p = Object.prototype.hasOwnProperty.call(policy, name) ? policy[name] : null;
  if (!p) return { listed: false, off: false, on: false, narrow: false, needs: [], text: "Never switched remotely (not in REMOTE_POLICY)" };
  if (p.narrow) return { listed: true, off: false, on: false, narrow: true, needs: [], text: "Can only be narrowed (never adds a value)" };
  const needs = p.on ? [...(p.on.config || []).map((c) => "config.js " + c), ...(p.on.flags || []).map((f) => "flag " + f + " on")] : [];
  const on = p.on ? (needs.length ? "on only with " + needs.join(", ") : "on") : "never on";
  return { listed: true, off: !!p.off, on: !!p.on, narrow: false, needs, text: (p.off ? "Off or " : "Never off; ") + on };
}

/* Checks a proposed set of switches against REMOTE_POLICY and the deployment's config.js, the same way the app will
   (applyRemote), and returns the file to commit.
   base: the flags in config.js (this deployment). wanted: { flag: true | false | [values] }. cfg: window.TR_CONFIG.
   keep: other parts of the live file to carry over unchanged (its "experiments" list: docs/experiments.md).
   Returns { ok, errors: [{ flag, message }], notes: [string], flags, text, effect }. Nothing is written anywhere. */
export function proposeFlags({ base, wanted, cfg = {}, expires = "", about = "", now = Date.now(), policy = REMOTE_POLICY, keep = null }) {
  const errors = [], notes = [], flags = {};
  const err = (flag, message) => errors.push({ flag, message });
  for (const k of Object.keys(wanted || {}).sort()) {
    const v = wanted[k], p = Object.prototype.hasOwnProperty.call(policy, k) ? policy[k] : null;
    if (v === undefined || v === null || v === "") continue;
    if (!p) { err(k, "is not in REMOTE_POLICY, so the app would ignore it. Change it with a release."); continue; }
    if (!base || !(k in base)) { err(k, "is not a flag in config.js."); continue; }
    if (p.narrow) {
      if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) { err(k, "must be a list."); continue; }
      const extra = v.filter((x) => !base[k].includes(x));
      if (extra.length) { err(k, "can only be narrowed: " + extra.join(", ") + " is not offered in config.js."); continue; }
      const kept = base[k].filter((x) => (k === "locales" && x === "en") || v.includes(x));
      if (kept.join() === base[k].join()) { notes.push(k + ": the same as config.js, so it is left out."); continue; }
      flags[k] = kept;
      continue;
    }
    if (typeof v !== "boolean") { err(k, "must be on or off."); continue; }
    if (v === base[k]) { notes.push(k + ": already " + (v ? "on" : "off") + " in config.js, so it is left out."); continue; }
    if (!v && !p.off) { err(k, "can never be switched off remotely."); continue; }
    if (v && !p.on) { err(k, "can never be switched on remotely: it needs a release (see the comment in REMOTE_POLICY)."); continue; }
    flags[k] = v;
  }
  if (expires) {
    const t = Date.parse(expires);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || isNaN(t)) err("expires", "must be a date like 2027-02-01.");
    else if (t <= now) err("expires", "must be in the future, or the app ignores the whole file.");
  }
  /* The app's own rules, as a second opinion: prerequisites in config.js and other flags. */
  const effect = applyRemote(base || {}, flags, cfg);
  for (const r of effect.refused) {
    if (errors.some((e) => e.flag === r.flag)) continue;
    const why = { needs_config: "needs " + (r.missing || []).join(", ") + " filled in config.js first", needs_flags: "needs " + (r.missing || []).join(", ") + " on as well",
      on_not_allowed: "can never be switched on remotely", off_not_allowed: "can never be switched off remotely", not_switchable: "is not switchable",
      wrong_type: "has the wrong type", not_offered: "can only be narrowed" }[r.why] || r.why;
    err(r.flag, why + ", so the app would refuse it.");
  }
  const file = { about: about || DEFAULT_ABOUT, flags };
  if (expires && !errors.some((e) => e.flag === "expires")) file.expires = expires;
  if (keep && Array.isArray(keep.experiments)) file.experiments = keep.experiments;
  return { ok: errors.length === 0, errors, notes, flags, effect, text: JSON.stringify(file, null, 2) + "\n" };
}
export const DEFAULT_ABOUT = "Remote switches, read by the app at start-up. Only the flags and directions allowed in js/app/core/remote-flags.js (REMOTE_POLICY) take effect; anything else is ignored. Optional: \"expires\": an ISO date after which this file is ignored. See docs/release.md.";

/* A line diff (longest common subsequence): [{ op: " " | "-" | "+", line }]. Files here are a few dozen lines. */
export function diffLines(a, b) {
  const x = String(a || "").replace(/\n$/, "").split("\n"), y = String(b || "").replace(/\n$/, "").split("\n");
  const n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ op: " ", line: x[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: "-", line: x[i++] });
    else out.push({ op: "+", line: y[j++] });
  }
  while (i < n) out.push({ op: "-", line: x[i++] });
  while (j < m) out.push({ op: "+", line: y[j++] });
  return out;
}

/* ---------- Service health ---------- */

/* The Workers the console checks: [id, name, config.js key]. Each answers GET /health with { ok, version }. */
export const SERVICES = [
  ["ask", "AI helper (worker/ask)", "askUrl"],
  ["payments", "Payments (worker/payments)", "paymentsUrl"],
  ["email", "Emails (worker/email)", "emailUrl"],
  ["insurer", "Insurer hand-off (worker/insurer)", "insurerUrl"],
  ["push", "Push reminders (worker/push)", "pushUrl"]
];
/* The /health address for a Worker address from config.js, or "" when it is not set or not a web address. askUrl may
   be the Worker's /ask route; the others are the Worker's base address. */
export function healthUrl(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return "";
    u.pathname = u.pathname.replace(/\/ask\/?$/, "/").replace(/\/+$/, "") + "/health";
    u.search = ""; u.hash = "";
    return u.href;
  } catch (e) { return ""; }
}
/* The app version from js/app/core/version.js's text. */
export const versionFrom = (text) => { const m = /APP_VERSION\s*=\s*"([^"]+)"/.exec(String(text || "")); return m ? m[1] : ""; };

/* ---------- Data requests ---------- */
/* How a data request stands against its due date (one month after it arrived): { overdue, label }. */
export function dueLabel(dueAt, now = Date.now()) {
  const t = Date.parse(dueAt); if (!dueAt || isNaN(t)) return null;
  const days = (t - now) / 864e5, d = Math.abs(days);
  const n = d < 1 ? Math.max(1, Math.round(d * 24)) + " h" : Math.round(d) + (Math.round(d) === 1 ? " day" : " days");
  return { overdue: days < 0, soon: days >= 0 && days < 7, label: days < 0 ? "Overdue by " + n : "Due in " + n };
}

/* ---------- Content review status ---------- */
/* The content files for each locale, from the service worker's offline list (www/sw.js SHELL), which lists every
   file: { en: ["badges", "sim/ages", ...], de: [...] }. Folders other than sim/ (emails/) are not reviewed here. */
export function contentFiles(swText) {
  const m = /^const SHELL = (\[.*\]);$/m.exec(String(swText || ""));
  const out = {}; if (!m) return out;
  for (const f of JSON.parse(m[1])) {
    const x = /^content\/([a-z]{2,3})\/((?:sim\/)?[\w-]+)\.json$/.exec(f);
    if (x) (out[x[1]] = out[x[1]] || []).push(x[2]);
  }
  return out;
}
/* Counts per review area for one locale's loaded content ({ name: data }), as scripts/content-review.mjs coverage
   does: { rows: [{ id, title, draft, in_review, approved, total, blocking, blockingOpen }], total }. */
export function coverage(content, locale = "en") {
  const rows = AREAS.map((a) => ({ id: a.id, title: a.title, draft: 0, in_review: 0, approved: 0, total: 0, blocking: 0, blockingOpen: 0 }));
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  for (const u of plan(content, locale)) {
    const r = by[u.area] || by.other, st = ["draft", "in_review", "approved"].includes(u.item.status) ? u.item.status : "draft";
    r.total++; r[st]++;
    if (u.blocking) { r.blocking++; if (st !== "approved") r.blockingOpen++; }
  }
  const total = { id: "all", title: "All areas", draft: 0, in_review: 0, approved: 0, total: 0, blocking: 0, blockingOpen: 0 };
  for (const r of rows) for (const k of ["draft", "in_review", "approved", "total", "blocking", "blockingOpen"]) total[k] += r[k];
  return { rows: rows.filter((r) => r.total), total };
}
/* A page in the repository on GitHub, worked out from a GitHub Pages siteUrl (https://user.github.io/repo/), or "". */
export function repoDoc(siteUrl, file) {
  const m = /^https:\/\/([a-z0-9-]+)\.github\.io\/([\w.-]+)\/?/i.exec(String(siteUrl || ""));
  return m ? `https://github.com/${m[1]}/${m[2]}/blob/main/${file}` : "";
}

/* ---------- Payments dashboards (refunds are made there, never from the console) ---------- */
export function dashboardLink(e) {
  if (!e) return null;
  const ref = (s) => encodeURIComponent(String(s || ""));
  if (e.source === "stripe") {
    const test = e.sandbox ? "test/" : "";
    if (/^pi_/.test(e.payment_ref || "")) return { label: "Open the payment in Stripe", href: `https://dashboard.stripe.com/${test}payments/${ref(e.payment_ref)}` };
    return { label: "Search Stripe for this purchase", href: `https://dashboard.stripe.com/${test}search?query=${ref(e.payment_ref || e.source_ref)}` };
  }
  if (e.source === "app_store" || e.source === "play_store") return { label: "Open RevenueCat (search for the transaction id)", href: "https://app.revenuecat.com/" };
  return null;
}

/* ---------- Support ---------- */
export const KINDS = { general: "General", account: "Account or sign-in", billing: "Passes and payments", bug: "Something broken", content: "Something in the app",
  privacy: "Privacy question", data_access: "Data request: a copy (access)", data_erasure: "Data request: deletion (erasure)",
  data_correction: "Data request: correction", data_other: "Data request: other" };
export const isData = (k) => /^data_/.test(k || "");
export const STATUSES = { new: "New", in_progress: "In progress", waiting: "Waiting for them", closed: "Closed" };

/* Reply templates: DRAFTS, not reviewed by a lawyer or anyone else. Every one is copied, edited and sent by a person
   from the support inbox's own email account; the console never sends anything. [Square brackets] must be filled in. */
export const TEMPLATES = [
  { id: "thanks", title: "Thanks for your feedback", kinds: ["general", "bug", "content"],
    body: "Hello [first name],\n\nThank you for taking the time to tell us about this. We have read it and passed it on to the person who looks after that part of Pawprentice.\n\n[One or two sentences about what happens next, if anything.]\n\nBest wishes,\n[your name]\nPawprentice support · [support email]" },
  { id: "signin", title: "Sign-in email not arriving", kinds: ["account"],
    body: "Hello [first name],\n\nSorry you are having trouble signing in. The sign-in email comes from [sender address]. Please check your spam or junk folder, and search your inbox for \"Pawprentice\". The code in the email works for [minutes] minutes, so ask for a new one if it has run out.\n\nIf it still does not arrive, reply to this email and tell us which email provider you use, and we will look into it.\n\nBest wishes,\n[your name]\nPawprentice support · [support email]" },
  { id: "pass", title: "A pass that did not arrive", kinds: ["billing"],
    body: "Hello [first name],\n\nSorry about this. We have checked your account and [your pass is now active / we have added a pass by hand]. Please open the app, go to Me and press \"Restore purchases\" if it does not show straight away.\n\nIf you would rather have a refund, reply to this email and we will arrange it.\n\nBest wishes,\n[your name]\nPawprentice support · [support email]" },
  { id: "dsar-received", title: "Data request received (access, erasure or correction)", kinds: ["privacy", "data_access", "data_erasure", "data_correction", "data_other"],
    body: "Hello [first name],\n\nThank you for your request about your personal data, which we received on [date received]. Our reference is [reference].\n\nWe will reply by [due date: one month after we received it]. [If we need to confirm who you are: To make sure we only share or delete your own data, please reply from the email address on your Pawprentice account, or tell us [what we need].]\n\nYou can also download or delete your data yourself at any time in the app, under Me.\n\nBest wishes,\n[your name]\nPawprentice · [contact email for data protection]" },
  { id: "dsar-done", title: "Data request completed", kinds: ["data_access", "data_erasure", "data_correction", "data_other"],
    body: "Hello [first name],\n\nWe have completed your request [reference].\n\n[Access: Your data is attached as a file / is available at a secure link until [date].]\n[Erasure: Your account and the data linked to it have been deleted. Some records are kept as the privacy notice explains, without your account: [list].]\n[Correction: We have corrected [what].]\n\nIf you are not happy with how we handled your request, you can reply to this email, and you also have the right to complain to the Information Commissioner's Office (ico.org.uk).\n\nBest wishes,\n[your name]\nPawprentice · [contact email for data protection]" },
  { id: "closing", title: "Closing this request", kinds: ["general", "account", "billing", "bug", "content", "privacy"],
    body: "Hello [first name],\n\nWe have not heard back from you, so we are closing this request for now. If you still need help, just reply to this email and we will pick it up again.\n\nBest wishes,\n[your name]\nPawprentice support · [support email]" }
];
export const DRAFT_MARK = "DRAFT, not reviewed: fill in every [bracket] and check it before sending.";
/* A template with what the console knows filled in: the reference, and the due date for data requests. */
export function fillTemplate(t, item = {}) {
  let s = t.body;
  if (item.reference) s = s.split("[reference]").join(item.reference);
  if (item.due) s = s.split("[due date: one month after we received it]").join(item.due);
  if (item.received) s = s.split("[date received]").join(item.received);
  return s;
}
