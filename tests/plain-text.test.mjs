/* Text that leaves the app has no invisible word joiner. Run with: node --test tests/plain-text.test.mjs
   The content loader (core/content.js tie) adds U+2060 after a one-letter prefix's hyphen ("P-plate", "E-Mail") and a
   no-break space before "%" ("30 %"), for the screen. core/i18n.js plainText / plainJson take them out again, and every
   place where text leaves the app (clipboard, share sheet, calendar files, downloads, email links, Workers and the
   database) must go through one of them. This checks the helper on every content file, and looks through the app's
   code for exits that do not use it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(REPO, "www");
Object.assign(globalThis, { window: globalThis, TR_CONFIG: { flags: {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
const I = await import(pathToFileURL(path.join(WWW, "js/app/core/i18n.js")).href);
const C = await import(pathToFileURL(path.join(WWW, "js/app/core/content.js")).href);

test("plainText takes out what tie() adds, and nothing else", () => {
  assert.equal(I.plainText("P-⁠plate, E-⁠Mail, 30 %"), "P-plate, E-Mail, 30 %");
  assert.equal(I.plainText(C.tie("on the road to a P-plate: 30 % done")), "on the road to a P-plate: 30 % done");
  assert.equal(I.plainText("10 kg"), "10 kg", "a no-break space that is not before % stays");
  assert.equal(I.plainText(null), ""); assert.equal(I.plainText(undefined), ""); assert.equal(I.plainText(42), "42");
  assert.equal(I.plainJson({ a: "P-⁠plate", b: ["30 %"], n: 1 }), '{"a":"P-plate","b":["30 %"],"n":1}');
  assert.equal(I.plainJson({ a: "E-⁠Mail" }, 2), '{\n  "a": "E-Mail"\n}');
  assert.equal(I.plainJson(undefined), undefined);
  assert.equal(globalThis.TRPlainText, I.plainText, "the classic scripts (cloud.js, ask.js) find it on window");
});

test("every wording and content file comes back exactly as written", () => {
  let tied = 0;
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith(".json") ? [path.join(dir, d.name)] : []));
  const strings = (v, out = []) => { if (typeof v === "string") out.push(v); else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out); return out; };
  for (const f of walk(path.join(WWW, "content"))) {
    for (const s of strings(JSON.parse(fs.readFileSync(f, "utf8")))) {
      assert.ok(!/⁠/.test(s), `${path.relative(REPO, f)} has a word joiner of its own: the loader adds them`);
      const t = C.tie(s);
      if (t !== s) tied++;
      assert.equal(I.plainText(t), s, `${path.relative(REPO, f)}: ${JSON.stringify(s.slice(0, 60))}`);
    }
  }
  assert.ok(tied > 50, `the loader ties some wording (${tied} strings)`);
});

/* ---------- Every exit goes through plainText or plainJson ----------
   An exit line passes if it, or the top-level statement (function) around it, uses plainText / plainJson, or calls a
   function of the same file that does (icsText() for the companion's calendar file). */
const EXITS = [
  [/clipboard\.writeText\(/, "copied to the clipboard"],
  [/execCommand\("copy"\)/, "copied to the clipboard"],
  [/navigator\.share\(\{/, "given to the share sheet"],
  [/new Blob\(\[/, "saved as a file"],
  [/\.save\(\{ filename/, "saved as a file"],
  [/"data:text\//, "saved as a file"],
  [/mailto:/, "put in an email link"],
  [/\bbody: /, "sent to a Worker or the database"]
];
/* Lines that are exits by pattern but carry no wording, and why. */
const NOT_TEXT = [
  [/features\/handover\.js$/, /new Blob\(\[(raw|bytes)\]\)/, "the hand-over link's packed bytes, read back by the app"],
  [/features\/share\.js$/, /new File\(\[blob\]/, "the share card picture"],
  [/features\/security\/csp-reports\.js$/, /./, "CSP reports: addresses and directive names only, never wording"]
];
function statements(src) {
  const lines = src.split("\n"), out = [];
  let start = 0;
  for (let i = 1; i <= lines.length; i++) if (i === lines.length || (/^\S/.test(lines[i]) && !/^[}\])]/.test(lines[i]))) { out.push({ from: start, to: i - 1, text: lines.slice(start, i).join("\n") }); start = i; }
  return out;
}
function scan(file) {
  const src = fs.readFileSync(file, "utf8"), lines = src.split("\n"), stmts = statements(src), bad = [];
  const plainFns = new Set(stmts.filter((s) => /plainText\(|plainJson\(/.test(s.text)).map((s) => (s.text.match(/^(?:export )?(?:async )?(?:function\*? (\w+)|(?:const|let) (\w+) =)/) || []).slice(1).find(Boolean)).filter(Boolean));
  lines.forEach((line, i) => {
    for (const [re, what] of EXITS) {
      if (!re.test(line) || /^\s*(\/\/|\/\*|\*)/.test(line)) continue;
      if (re.source === "\\bbody: " && !/fetch\(|JSON\.stringify|body: body/.test(line) && !/fetch\(/.test(lines.slice(Math.max(0, i - 3), i).join(" "))) continue;
      if (NOT_TEXT.some(([f, l]) => f.test(file) && l.test(line))) continue;
      const st = stmts.find((s) => s.from <= i && i <= s.to);
      const ok = /plainText|plainJson|TRPlainText/.test(line) || /\bplain(Text|Json)\b|TRPlainText/.test(st.text)
        || [...st.text.matchAll(/\b(\w+)\(/g)].some((m) => plainFns.has(m[1]));
      if (!ok) bad.push(`${path.relative(REPO, file)}:${i + 1} ${what} without plainText: ${line.trim().slice(0, 120)}`);
    }
  });
  return bad;
}
test("every place where text leaves the app goes through plainText or plainJson", () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith(".js") ? [path.join(dir, d.name)] : []));
  const files = walk(path.join(WWW, "js/app")).concat([path.join(WWW, "js/ask.js")]);
  const bad = files.flatMap(scan);
  assert.deepEqual(bad, []);
  /* js/cloud.js: every Supabase request goes through timedFetch, which takes the joiners out of the body. */
  const cloud = fs.readFileSync(path.join(WWW, "js/cloud.js"), "utf8");
  assert.match(cloud, /function timedFetch\(input, init\) \{\n[^\n]*\n\s*if \(init && typeof init\.body === "string" && typeof window\.TRPlainText === "function"\) init = /, "cloud.js timedFetch cleans the body");
  assert.match(cloud, /global: \{ fetch: timedFetch \}/, "the Supabase client uses timedFetch");
});

test("the scan finds an exit that does not use plainText", () => {
  const tmp = path.join(REPO, "tests", ".plain-scan-sample.js");
  fs.writeFileSync(tmp, 'registerAction("x", () => {\n  navigator.clipboard.writeText(t("a.b"));\n});\nexport function f() { return fetch(u, { method: "POST", body: JSON.stringify(x) }); }\n');
  try { assert.equal(scan(tmp).length, 2); } finally { fs.unlinkSync(tmp); }
});
