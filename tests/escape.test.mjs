/* HTML escaping (docs/security-review.md, finding 28): the app's shared esc() (core/ui.js) escapes the single quote
   as well as & < > ", like the admin console's and the partner portal's, so a value is safe in element content and in
   attribute values whichever quote they use. Also checks that no other HTML escaper in www/ leaves the quote out. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(REPO, "www");

/* Just enough of a browser for core/ui.js and what it imports to load. */
const noop = () => null;
const el = () => ({ setAttribute: noop, appendChild: noop, style: {}, classList: { add: noop, remove: noop } });
Object.assign(globalThis, {
  window: globalThis, TR_CONFIG: { flags: {} }, addEventListener: noop,
  document: { documentElement: {}, querySelector: noop, querySelectorAll: () => [], getElementById: noop, createElement: el, head: el(), body: el(), addEventListener: noop },
  localStorage: { getItem: noop, setItem: noop, removeItem: noop },
  location: { hash: "", search: "", hostname: "localhost", href: "http://localhost/" }
});
const { esc } = await import(pathToFileURL(path.join(WWW, "js/app/core/ui.js")).href);
const admin = await import(pathToFileURL(path.join(WWW, "js/admin/util.js")).href);

test("esc() escapes the five HTML characters", () => {
  assert.equal(esc(`<a href="x" title='y'>Tom & Jerry's</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
  assert.equal(esc("'"), "&#39;");
  assert.equal(esc(`"'`), "&quot;&#39;");
});

test("esc() leaves safe text, numbers and other characters alone", () => {
  assert.equal(esc("Biscuit"), "Biscuit");
  assert.equal(esc(42), "42");
  assert.equal(esc("Größe · ŵ ŷ “quoted” – ok"), "Größe · ŵ ŷ “quoted” – ok");
  assert.equal(esc(""), "");
});

test("esc() output cannot close a single- or double-quoted attribute", () => {
  for (const hostile of [`' onmouseover='alert(1)`, `" onfocus="alert(1)`, `x' autofocus onfocus='alert(1)' '`]) {
    const out = esc(hostile);
    assert.ok(!/['"<>]/.test(out), out);
  }
});

test("esc() escapes & first, so entities in the input are shown as typed", () => {
  assert.equal(esc("&#39;"), "&amp;#39;");
  assert.equal(esc("&amp;"), "&amp;amp;");
});

test("the app's esc() and the admin console's agree", () => {
  for (const s of [`Bob's "dog" <b> & co`, "plain", "'", "&<>\"'"]) assert.equal(esc(s), admin.esc(s));
});

test("no HTML escaper in www/ leaves out the single quote", () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (f.name !== "vendor") walk(p); } else if (/\.(m?js|html)$/.test(f.name)) files.push(p);
  } };
  walk(WWW);
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    /* A character class with & < and > but no ' (the shape of every hand-written escaper here). */
    for (const m of src.matchAll(/\/\[([^\]\n]*)\]\/g/g)) {
      const cls = m[1];
      if (cls.includes("&") && cls.includes("<") && cls.includes(">") && !cls.includes("'")) bad.push(path.relative(REPO, f) + ": " + m[0]);
    }
  }
  assert.deepEqual(bad, []);
});
