/* Missing wording (docs/security-review.md, finding 29): t() falls back to the English string, then to a
   placeholder (MISSING), never the raw key. On a development or test server (localhost) a missing key is logged once
   as a console warning, which the browser suites fail on; elsewhere nothing is logged. */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
Object.assign(globalThis, {
  window: globalThis, TR_CONFIG: { flags: {} },
  document: { documentElement: {} },
  location: { hostname: "localhost" }
});
const I = await import(pathToFileURL(path.join(REPO, "www/js/app/core/i18n.js")).href);

const warnings = [];
const realWarn = console.warn;
console.warn = (...a) => { warnings.push(a.join(" ")); };
test.after(() => { console.warn = realWarn; });

I.setStrings(
  { "x.hello": "Helo", "x.count": { one: "{count} stop", other: "{count} stops" } },
  { "x.hello": "Hello", "x.only_en": "Only in English, {name}", "x.count": { one: "{count} stop", other: "{count} stops" } },
  { id: "cy", intl: "cy-GB", currency: "GBP", name: "Cymraeg" }
);

test("the locale's own string comes first", () => {
  assert.equal(I.t("x.hello"), "Helo");
  assert.equal(I.t("x.count", { count: 3 }), "3 stops");
});

test("a string missing in the locale falls back to English", () => {
  assert.equal(I.t("x.only_en", { name: "Biscuit" }), "Only in English, Biscuit");
  assert.equal(warnings.length, 0, "a key English has is not missing");
});

test("a string missing everywhere shows the placeholder, never the raw key", () => {
  const out = I.t("x.not_there");
  assert.equal(out, I.MISSING);
  assert.notEqual(out, "x.not_there");
  assert.ok(out.length > 0, "not empty, so a button or heading keeps a visible name");
  assert.ok(!/x\.|not_there/.test(I.t("x.not_there", { count: 2 })));
});

test("on a test server each missing key is warned about once", () => {
  warnings.length = 0;
  I.t("x.gone_a"); I.t("x.gone_a"); I.t("x.gone_b");
  assert.deepEqual(warnings, ["Missing wording: x.gone_a", "Missing wording: x.gone_b"]);
});

test("in production nothing is logged, and the placeholder is still shown", () => {
  warnings.length = 0;
  globalThis.location = { hostname: "pages.example.org" };
  try {
    assert.equal(I.t("x.gone_in_production"), I.MISSING);
    assert.deepEqual(warnings, []);
  } finally { globalThis.location = { hostname: "localhost" }; }
});

test("hasT() still tells a missing key from a present one", () => {
  assert.equal(I.hasT("x.only_en"), true);
  assert.equal(I.hasT("x.not_there"), false);
});
