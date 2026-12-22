/* Regression checks from the second security review (docs/security-review-2.md) that need neither a browser nor a
   database. The others live with their code: tests/golive.test.mjs (#33), worker/ask/test/budget.test.ts (#36) and
   supabase/tests/secreview2_check.sql (#31, #32).
   Run with: node --test tests/secreview2.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { capture, personalTag, readArrival } from "../www/js/app/features/launch/campaign.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/* #34: a campaign link may carry the subscriber's email address in a tag (some mailing tools do). The cleaning only
   turned "@" into "_", so "sam_example.test" went into the usage statistics event and the waitlist queue. */
test("#34 campaign tags that carry an email address are dropped, not cleaned", () => {
  const a = readArrival("?utm_source=newsletter&utm_medium=email&utm_campaign=wk1&utm_content=sam%40example.test");
  assert.deepEqual(a.tags, { source: "newsletter", medium: "email", campaign: "wk1" });
  assert.equal(readArrival("?utm_content=Sam@Example.test").tags, null);
  assert.equal(readArrival("?utm_content=sam%2540example.test").tags, null, "double-encoded");
  assert.equal(readArrival("?utm_content=sam\uFF20example.test").tags, null, "a full-width at sign");
  assert.deepEqual(readArrival("?utm_source=insta&utm_campaign=spring_2026").tags, { source: "insta", campaign: "spring_2026" }, "ordinary tags are kept");
  for (const v of ["a@b", "%40", "\uFF20"]) assert.ok(personalTag(v), v);
  for (const v of ["insta", "wk-1", "", null, undefined, 5]) assert.ok(!personalTag(v), String(v));
  /* nothing of it is kept on the device either, with usage statistics consent */
  const m = new Map(), storage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const got = capture(storage, "?utm_source=mail&utm_content=sam%40example.test", true);
  assert.deepEqual(got.tags, { source: "mail" });
  assert.ok(!/example/.test(m.get("trialrun.launch.v1") || ""), m.get("trialrun.launch.v1"));
});

/* #35: the changes job prints the changed file names, which come from the push or pull request. A file named like
   "::error::..." (or any other workflow command) would be run as one; they are printed with workflow commands paused. */
test("#35 the Tests workflow prints changed file names only with workflow commands paused", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github/workflows/tests.yml"), "utf8");
  const step = /- name: The changed files and the jobs they can affect[\s\S]*?(?=\n {6}- |\n {2}[a-z])/.exec(yml);
  assert.ok(step, "the changes step is there");
  const lines = step[0].split("\n").map((l) => l.trim());
  const printAt = lines.findIndex((l) => /head -n \d+ "\$files"/.test(l));
  assert.ok(printAt > 0, "it prints the list");
  const stopAt = lines.findIndex((l) => /^echo "::stop-commands::\$(\w+)"$/.test(l));
  const token = stopAt >= 0 ? /::stop-commands::\$(\w+)/.exec(lines[stopAt])[1] : null;
  const resumeAt = lines.findIndex((l) => l === `echo "::$${token}::"`);
  assert.ok(stopAt >= 0 && stopAt < printAt && resumeAt > printAt, "paused before the names are printed and resumed after");
  assert.ok(lines.some((l) => new RegExp(`^${token}="\\$\\(openssl rand -hex (1[6-9]|[2-9]\\d)\\)"$`).test(l)), "with a random token nobody can put in a file name in advance");
  /* every other place the workflows echo something that came from outside goes through env, never ${{ }} in run: */
  for (const f of fs.readdirSync(path.join(ROOT, ".github/workflows")).filter((x) => /\.ya?ml$/.test(x))) {
    const text = fs.readFileSync(path.join(ROOT, ".github/workflows", f), "utf8");
    for (const m of text.matchAll(/\$\{\{\s*(github\.event\.[\w.]+|github\.head_ref)\s*\}\}/g)) {
      const line = text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index));
      const safe = /^\s*[A-Z_]+:\s/.test(line) || /\.(number|sha|before|after)\b/.test(m[1]) || /\b(name|group):\s/.test(line);
      assert.ok(safe, `${f}: ${line.trim()}`);
    }
    assert.ok(!/^\s*-?\s*["']?pull_request_target["']?\s*:?\s*$|\bon:\s*\[?[^\n]*\bpull_request_target\b/m.test(text), `${f} uses pull_request_target`);
  }
});
