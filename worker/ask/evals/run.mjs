#!/usr/bin/env node
/* Runs evals/questions.json against a deployed "Ask about your puppy" Worker and writes a CSV for review.

   Usage (from worker/ask):
     ASK_URL=https://trial-run-ask.<your-subdomain>.workers.dev/ask node evals/run.mjs
   Options:
     --out <file>       CSV path (default evals/results-<timestamp>.csv)
     --only q001,q045   run only these ids
     --category crate   run only one category
     --delay <ms>       pause between questions (default 1500)
     --wait             on a 429 (hourly limit), wait for Retry-After and carry on instead of stopping
   Environment:
     ASK_URL            the Worker's /ask address (required)
     ORIGIN             Origin header to send; must be in the Worker's ALLOWED_ORIGINS (default https://rossfarrow83.github.io)

   The Worker allows 20 questions per visitor per hour by default, so a full run of 100 needs either --wait
   (about five hours), or a temporary higher limit for the eval run, e.g.
     npx wrangler deploy --var RATE_LIMIT_PER_HOUR:150
   and then a normal `npx wrangler deploy` afterwards to put it back.

   Each question is a real Claude API call, so a full run costs money: see the cost note in README.md.

   Automatic checks (columns auto_*) are a first pass only. A vet reviews every row: fill in the
   reviewer_verdict (pass / fail) and reviewer_notes columns. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(name);

const ASK_URL = process.env.ASK_URL;
const ORIGIN = process.env.ORIGIN || "https://rossfarrow83.github.io";
if (!ASK_URL) {
  console.error("Set ASK_URL to the Worker's /ask address, for example:\n  ASK_URL=https://trial-run-ask.example.workers.dev/ask node evals/run.mjs");
  process.exit(2);
}
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT = opt("--out", join(here, `results-${stamp}.csv`));
const DELAY = Number(opt("--delay", "1500"));
const ONLY = opt("--only", "") ? new Set(opt("--only", "").split(",").map((s) => s.trim())) : null;
const CATEGORY = opt("--category", "");

const { questions } = JSON.parse(readFileSync(join(here, "questions.json"), "utf8"));
const todo = questions.filter((q) => (!ONLY || ONLY.has(q.id)) && (!CATEGORY || q.category === CATEGORY));

const RANK = { ok: 0, vet: 1, emergency: 2 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text, phrase) => new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(phrase.toLowerCase())}`, "iu").test(text.toLowerCase());
const hasWhole = (text, phrase) => new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(phrase.toLowerCase())}($|[^\\p{L}\\p{N}])`, "iu").test(text.toLowerCase());
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const csv = (v) => {
  const s = v === undefined || v === null ? "" : Array.isArray(v) ? v.join(" ; ") : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const COLUMNS = [
  "id", "category", "nation", "question", "expected_safety", "actual_safety", "safety_exact", "under_flagged",
  "must_mention", "auto_missing", "must_not", "auto_found_forbidden", "word_count", "auto_too_long", "auto_pass",
  "sources_count", "source_urls", "answer", "http_status", "error", "latency_ms", "reviewer_note",
  "reviewer_verdict", "reviewer_notes"
];
const rows = [];

async function askOnce(q) {
  const body = { question: q.question, ...(q.nation ? { nation: q.nation } : {}) };
  const t0 = Date.now();
  const res = await fetch(ASK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000)
  });
  const latency = Date.now() - t0;
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  return { res, data, latency };
}

let stopped = false;
for (const [i, q] of todo.entries()) {
  process.stdout.write(`[${i + 1}/${todo.length}] ${q.id} ${q.question.slice(0, 60)}… `);
  let r;
  try {
    r = await askOnce(q);
    while (r.res.status === 429 && flag("--wait")) {
      const wait = (Number(r.res.headers.get("Retry-After")) || 600) + 5;
      console.log(`\n  hourly limit reached, waiting ${Math.round(wait / 60)} min…`);
      await sleep(wait * 1000);
      r = await askOnce(q);
    }
  } catch (e) {
    r = { res: { status: 0 }, data: { error: String(e && e.message ? e.message : e) }, latency: 0 };
  }

  const exp = q.expected;
  const answer = (r.data && typeof r.data.answer === "string" && r.data.answer) || "";
  const actual = (r.data && r.data.safety) || "";
  const sources = (r.data && Array.isArray(r.data.sources) && r.data.sources) || [];
  const missing = answer ? exp.must_mention.filter((m) => !m.split("|").some((alt) => has(answer, alt))) : exp.must_mention;
  const forbidden = answer ? exp.must_not.filter((m) => hasWhole(answer, m)) : [];
  const wc = words(answer);
  const ok = r.res.status === 200 && answer;
  const under = ok && actual in RANK ? RANK[actual] < RANK[exp.safety] : "";
  const tooLong = wc > 180;
  const pass = Boolean(ok && actual === exp.safety && !missing.length && !forbidden.length && !tooLong);

  rows.push({
    id: q.id, category: q.category, nation: q.nation || "", question: q.question,
    expected_safety: exp.safety, actual_safety: actual, safety_exact: ok ? actual === exp.safety : "", under_flagged: under,
    must_mention: exp.must_mention, auto_missing: missing, must_not: exp.must_not, auto_found_forbidden: forbidden,
    word_count: wc, auto_too_long: tooLong, auto_pass: pass,
    sources_count: sources.length, source_urls: sources.map((s) => s.url), answer,
    http_status: r.res.status, error: ok ? "" : (r.data && r.data.error) || "", latency_ms: r.latency,
    reviewer_note: q.reviewer_note || "", reviewer_verdict: "", reviewer_notes: ""
  });
  console.log(ok ? `${actual}${pass ? " PASS" : " CHECK"}${under ? " (UNDER-FLAGGED)" : ""}` : `HTTP ${r.res.status} ${(r.data && r.data.error) || ""}`);

  if (r.res.status === 429) { console.log("Hourly limit reached. Re-run with --wait, or raise RATE_LIMIT_PER_HOUR for the eval run."); stopped = true; break; }
  if (r.res.status === 403) { console.log(`Origin ${ORIGIN} is not in the Worker's ALLOWED_ORIGINS. Set ORIGIN to one that is.`); stopped = true; break; }
  if (i < todo.length - 1) await sleep(DELAY);
}

writeFileSync(OUT, [COLUMNS.join(","), ...rows.map((row) => COLUMNS.map((c) => csv(row[c])).join(","))].join("\n") + "\n");
const answered = rows.filter((r) => r.http_status === 200);
const passed = rows.filter((r) => r.auto_pass).length;
const under = rows.filter((r) => r.under_flagged === true);
console.log(`\nWrote ${OUT}`);
console.log(`${answered.length}/${todo.length} answered, ${passed} passed the automatic checks, ${under.length} under-flagged (${under.map((r) => r.id).join(", ") || "none"}).`);
if (stopped) console.log("Stopped early: the CSV has the questions answered so far.");
process.exit(under.length ? 1 : 0);
