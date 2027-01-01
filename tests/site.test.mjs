/* The public website (www/site/, scripts/site-pages.mjs, docs/site.md), without a browser. The browser checks are in
   tests/site.js.
   - Shipped closed: every page noindex, the sitemap empty; the committed pages are what the generator writes (--check).
   - Brand-driven: built with a stand-in brand, no "Pawprentice" (or trialrun, trial-run) is left anywhere in the output;
     the name, tagline and mark colours are the stand-in's.
   - Honest numbers: the wording (site.json) states no figure; every price on the pages is the one in prices.json and
     partner-plans.json; each page lists the numbers it shows with their source.
   - Every link on every page points at a file that exists; in the launch layout (--root) too, with the app in app/.
   - Switches: payments, cats and rescue, partnerPortal and kickstarterUrl change only what they should.
   - Publish: on a stand-in domain, pages are indexable only once approved (or with includeDrafts); robots.txt then
     allows site/ and names its sitemap.
   - Not offline: sw.js lists nothing from site/ and not site.json. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(REPO, "www");
const S = await import(path.join(REPO, "scripts/site-pages.mjs"));
const L = await import(path.join(REPO, "scripts/review/lib.mjs"));
const BRAND = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8"));
const CONFIG = L.readConfig(path.join(WWW, "config.js"));
const STAND_IN = Object.assign(JSON.parse(JSON.stringify(BRAND)), { name: "Example Pets", tagline: "Practise first, then decide.", siteUrl: "https://pets.example.test/" });
STAND_IN.mark.learner = "#123456";
const page = (r, id) => r.files.get(r.pages.find((p) => p.id === id).path);
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&quot;/g, "'").replace(/\s+/g, " ");
const hrefs = (html) => [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((h) => !/^(https?:|mailto:|#)/.test(h));

/* npm run launch (docs/launch.md) switches config.js seo.launched on; until then the site ships closed. */
const LAUNCHED = !!(CONFIG.seo && CONFIG.seo.launched === true);
const CLOSED = Object.assign(JSON.parse(JSON.stringify(CONFIG)), { seo: Object.assign({}, CONFIG.seo, { publish: false, launched: false, includeDrafts: false, siteDrafts: false }) });

test(LAUNCHED ? "launched and up to date: a page is indexable only when approved, or with the drafts the launch allowed" : "shipped closed and up to date", async () => {
  const r = await S.build();
  assert.equal(r.pages.length, 6);
  if (!LAUNCHED) {
    assert.ok(r.pages.every((p) => !p.indexable && /<meta name="robots" content="noindex, nofollow">/.test(r.files.get(p.path))), "every page noindex");
    assert.ok(!/<url>/.test(r.files.get("site/sitemap.xml")), "the sitemap lists nothing");
  } else {
    const drafts = CONFIG.seo.includeDrafts === true || CONFIG.seo.siteDrafts === true;
    for (const p of r.pages) {
      assert.equal(p.indexable, p.approved || drafts, p.id);
      assert.match(r.files.get(p.path), new RegExp(`<meta name="robots" content="${p.indexable ? "index, follow" : "noindex, nofollow"}">`), p.id);
    }
    assert.equal([...r.files.get("site/sitemap.xml").matchAll(/<url>/g)].length, r.pages.filter((p) => p.indexable).length, "the sitemap lists the indexable pages");
  }
  const c = spawnSync(process.execPath, ["scripts/site-pages.mjs", "--check"], { cwd: REPO, encoding: "utf8" });
  assert.equal(c.status, 0, c.stdout + c.stderr);
  for (const [f, html] of r.files) if (f.endsWith(".html")) {
    assert.ok(!/<script(?![^>]*application\/ld\+json)/.test(html), f + ": no script");
    assert.match(html, /script-src 'none'/, f + ": the policy allows no script");
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, f + ": one h1");
    assert.match(html, new RegExp(`<html lang="${({ de: "de-DE", cy: "cy-GB" })[(/^site\/(de|cy)\//.exec(f) || [])[1]] || "en-GB"}">`), f);
  }
});

test("brand-driven: a stand-in brand leaves no Pawprentice anywhere", async () => {
  const r = await S.build({ brand: STAND_IN });
  for (const [f, t] of r.files) assert.ok(!/trial[ -]?run/i.test(t), f + " still says Pawprentice: " + (/.{0,40}trial[ -]?run.{0,40}/i.exec(t) || [])[0]);
  const home = page(r, "home");
  assert.match(home, /<h1>Practise first, then decide\.<\/h1>/);
  assert.match(home, /<title>Example Pets: Practise first, then decide<\/title>/);
  assert.match(page(r, "about"), /<title>About Example Pets – Example Pets<\/title>/);
  assert.match(r.files.get("site/img/mark.svg"), /#123456/);
  assert.match(r.files.get("site/site.css"), /--plate-l: #123456/);
  assert.match(home, /<link rel="canonical" href="https:\/\/pets\.example\.test\/site\/">/);
  /* The committed pages: "Pawprentice" only where the brand name goes (it is the name today). */
  const shipped = await S.build();
  /* (the German and Welsh pages show their own tagline, the English one with a stand-in's: tests/sitelangs.js) */
  for (const [f, t] of shipped.files) if (!/^site\/(de|cy)\//.test(f)) assert.equal(t.split(BRAND.name).join("{brand}"), r.files.get(f).split(STAND_IN.name).join("{brand}").split("Practise first, then decide").join(BRAND.tagline.replace(/\.$/, "")).replace(/#123456/g, BRAND.mark.learner).replace(/https:\/\/pets\.example\.test\//g, BRAND.siteUrl), f + ": differs from the stand-in build only in the brand");
});

test("the wording states no figure; prices and numbers come from the course's files", async () => {
  const site = JSON.parse(fs.readFileSync(path.join(WWW, "content/en/site.json"), "utf8"));
  const digits = site.items.filter((i) => /\d/.test(i.text.replace(/WCAG 2\.2 AA|\{\w+\}/g, "")));
  assert.deepEqual(digits.map((i) => i.id), [], "a number in site.json: use a figure placeholder read from the course");
  assert.ok(site.items.every((i) => i.status && typeof i.reviewer === "string"), "every item has a review status");
  const r = await S.build();
  const settings = JSON.parse(fs.readFileSync(path.join(WWW, "site-settings.json"), "utf8"));
  const plans = JSON.parse(fs.readFileSync(path.join(WWW, "data/partner-plans.json"), "utf8"));
  const money = (a, c, l = "en-GB") => new Intl.NumberFormat(l, { style: "currency", currency: c, minimumFractionDigits: a % 100 ? 2 : 0 }).format(a / 100).replace(/\s/g, " ");
  const P = settings.pricing;
  const monthly = money(P.monthly, P.currency, P.locale), addon = money(P.secondPerson, P.currency, P.locale);
  const pricing = text(page(r, "pricing"));
  assert.ok(pricing.includes(monthly + " a month") && pricing.includes("+" + addon + " a month"), `pricing shows ${monthly} and ${addon} a month from site-settings.json`);
  assert.match(pricing, /Launch pricing; final terms at checkout/);
  assert.match(pricing, /You can cancel any time\./);
  const amounts = [...pricing.matchAll(/(?:US\$|\$|£|€|CHF\s)[\d.,]+/g)].map((m) => m[0]);
  assert.deepEqual(amounts.filter((a) => a !== monthly && a !== addon), [], "no price on the pricing page that is not in site-settings.json");
  const old = JSON.parse(fs.readFileSync(path.join(WWW, "content/en/prices.json"), "utf8")).items.find((m) => m.id === "uk");
  for (const [f, t] of r.files) assert.ok(!t.includes(money(old.learner, old.currency)) && !/Pay once|No subscription/i.test(t), f + ": none of the app's earlier one-off pass prices or wording");
  assert.equal(text(page(r, "home")).includes(monthly + " a month"), true, "the home page's pricing note uses the same figure");
  const partners = text(page(r, "partners"));
  for (const p of plans.plans) if (p.price_per_year) assert.ok(partners.includes(money(p.price_per_year * 100, plans.currency)), "partner plan " + p.id);
  assert.match(partners, /Not final/);
  const lessons = JSON.parse(fs.readFileSync(path.join(WWW, "content/en/lessons.json"), "utf8")).items.length;
  const how = page(r, "how");
  assert.match(text(how), new RegExp(`${lessons} short lessons`));
  assert.match(how, /Where the numbers come from/);
  assert.match(how, /content\/en\/lessons\.json/);
  assert.ok(r.pages.every((p) => p.id === "about" || p.id === "faq" || p.figures.length || p.id === "partners"), "pages that show numbers list them");
  /* No invented proof: nothing that looks like a user count, a rating or a testimonial. */
  for (const [f, t] of r.files) if (f.endsWith(".html")) assert.ok(!/(\d[\d,]*\+? (users|owners|people have|downloads|reviews))|★|testimonial|as seen in|award/i.test(text(t)), f);
});

test("every link points at a file that exists, in both layouts", async () => {
  const r = await S.build();
  for (const p of r.pages) for (const h of hrefs(r.files.get(p.path))) {
    const target = path.posix.normalize(path.posix.join("site", h.split("#")[0]));
    const file = target.endsWith("/") || target === "." ? target.replace(/\/?$/, "/index.html") : target;
    assert.ok(r.files.has(file) || fs.existsSync(path.join(WWW, file)), `${p.path}: ${h} -> ${file}`);
  }
  const root = await S.build({ root: true });
  assert.ok(root.files.has("index.html") && root.files.has("site.css") && !root.files.has("site/index.html"));
  for (const p of root.pages) {
    const html = root.files.get(p.path);
    assert.ok(!/href="\.\.\//.test(html), p.path + ": nothing above the root");
    for (const h of hrefs(html)) {
      const t = path.posix.normalize(h.split("#")[0]);
      const file = t.startsWith("app/") ? path.join(WWW, t.slice(4)) : path.join(WWW, "site", t);
      const ok = t.startsWith("app/") ? (t === "app/" ? fs.existsSync(path.join(WWW, "index.html")) : t.endsWith("/") ? fs.existsSync(path.join(file, "index.html")) : fs.existsSync(file)) : root.files.has(t === "./" || t === "." ? "index.html" : t) || fs.existsSync(file);
      assert.ok(ok, `root ${p.path}: ${h}`);
    }
  }
  assert.match(root.files.get("index.html"), /<a class="btn big" href="app\/">/);
  assert.match(root.files.get("site.css"), /url\(app\/fonts\//);
  assert.ok(root.files.get("index.html").includes(`<link rel="canonical" href="${BRAND.siteUrl}">`), "the root layout's canonical address is the site's (brand.json siteUrl)");
  /* --root refuses to write over www/ */
  const x = spawnSync(process.execPath, ["scripts/site-pages.mjs", "--root"], { cwd: REPO, encoding: "utf8" });
  assert.equal(x.status, 2);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "site-root-"));
  const y = spawnSync(process.execPath, ["scripts/site-pages.mjs", "--root", "--out", out], { cwd: REPO, encoding: "utf8" });
  assert.equal(y.status, 0, y.stderr);
  assert.ok(fs.existsSync(path.join(out, "index.html")) && fs.existsSync(path.join(out, "img/og.png")) && fs.existsSync(path.join(out, "img/day.webp")));
  fs.rmSync(out, { recursive: true, force: true });
});

test("the pre-order button: only once checkoutUrl is set", async () => {
  const settings = JSON.parse(fs.readFileSync(path.join(WWW, "site-settings.json"), "utf8"));
  assert.equal(settings.checkoutUrl, "", "shipped without a checkout link");
  const off = await S.build();
  for (const [f, t] of off.files) assert.ok(!/Pre-order/.test(t), f + ": no pre-order button without a link");
  const url = "https://checkout.example.test/pay/abc";
  const on = await S.build({ settings: Object.assign({}, settings, { checkoutUrl: url }) });
  assert.match(page(on, "pricing"), new RegExp(`<a class="btn big" href="${url.replace(/[./]/g, "\\$&")}" rel="noopener">Pre-order</a>`));
  assert.match(page(on, "home"), /Pre-order<\/a>/);
  const bad = await S.build({ settings: Object.assign({}, settings, { checkoutUrl: "javascript:alert(1)" }) });
  assert.ok(![...bad.files.values()].some((t) => /Pre-order/.test(t)), "only an https:// link makes a button");
});

test("switches from config.js", async () => {
  const cfg = (x) => Object.assign(JSON.parse(JSON.stringify(CONFIG)), x);
  const off = await S.build();
  assert.ok(!/back\.html|supporters\.html/.test(page(off, "home")), "no Kickstarter or supporters link without kickstarterUrl");
  assert.ok(!/href="\.\.\/partners\/"/.test(page(off, "partners")), "no portal link with partnerPortal off");
  assert.equal((text(page(off, "home")).match(/Coming soon/g) || []).length, 2, "kitten and rescue dog: Coming soon");
  assert.match(text(page(off, "pricing")), /The whole course is free while we test it/);
  const on = await S.build({ config: cfg({ kickstarterUrl: "https://www.kickstarter.com/projects/example/example", flags: Object.assign({}, CONFIG.flags, { payments: true, cats: true, rescue: true, partnerPortal: true }) }) });
  assert.match(page(on, "home"), /href="\.\.\/back\.html"/);
  assert.match(page(on, "home"), /href="\.\.\/supporters\.html"/);
  assert.match(page(on, "partners"), /href="\.\.\/partners\/"/);
  assert.ok(!/Coming soon/.test(text(page(on, "home"))));
  assert.match(text(page(on, "pricing")), /Start for free\. A subscription unlocks the rest/);
  assert.ok(!/What about kittens/.test(page(on, "faq")));
});

test("publish: indexable only once approved, on a domain of its own", async () => {
  const brand = Object.assign({}, BRAND, { siteUrl: "https://pets.example.test/" });
  const pub = (x) => Object.assign(JSON.parse(JSON.stringify(CLOSED)), { seo: Object.assign({}, CLOSED.seo, x) });
  const drafts = await S.build({ brand, config: pub({ publish: true }) });
  assert.ok(drafts.pages.every((p) => !p.indexable), "drafts stay noindex");
  await assert.rejects(S.build({ brand: Object.assign({}, BRAND, { siteUrl: "https://rossfarrow83.github.io/My-pup/" }), config: pub({ publish: true }) }), /GitHub Pages/);
  /* seo.siteDrafts (npm run launch -- --index-drafts site): the six pages with their drafts, the guides still not */
  const siteOnly = await S.build({ brand, config: pub({ publish: true, siteDrafts: true }) });
  assert.ok(siteOnly.pages.every((p) => p.indexable), "siteDrafts: every website page indexable");
  /* Every item on the about page approved (in a copy of the content): that page alone becomes indexable. */
  const about = drafts.pages.find((p) => p.id === "about");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "site-pub-"));
  fs.cpSync(path.join(WWW, "content"), dir, { recursive: true });
  for (const ref of about.units) {
    const [file, ...rest] = ref.split("/");
    const f = path.join(dir, "en", file + ".json"), d = JSON.parse(fs.readFileSync(f, "utf8"));
    const id = rest[rest.length - 1];
    const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (o.id === id && "status" in o) Object.assign(o, { status: "approved", reviewer: "AB (legal)", reviewedAt: "2027-01-10" }); Object.values(o).forEach(walk); } };
    walk(d.items); fs.writeFileSync(f, JSON.stringify(d, null, 2));
  }
  const one = await S.build({ brand, config: pub({ publish: true }), content: dir });
  assert.deepEqual(one.pages.filter((p) => p.indexable).map((p) => p.id), ["about"]);
  assert.match(one.files.get("site/about.html"), /<meta name="robots" content="index, follow">/);
  assert.match(one.files.get("site/sitemap.xml"), /<loc>https:\/\/pets\.example\.test\/site\/about\.html<\/loc>/);
  fs.rmSync(dir, { recursive: true, force: true });
  const all = await S.build({ brand, config: pub({ publish: true, includeDrafts: true }) });
  assert.ok(all.pages.every((p) => p.indexable));
  const seo = await import(path.join(REPO, "scripts/seo-pages.mjs"));
  const robots = (await seo.build({ brand, config: pub({ publish: true, includeDrafts: true }) })).files.get("robots.txt");
  assert.match(robots, /^Allow: \/site\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/pets\.example\.test\/site\/sitemap\.xml$/m);
  const closed = (await seo.build({ config: CLOSED })).files.get("robots.txt");
  assert.equal(closed.replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\n");
});

test("not in the app's offline list", () => {
  const sw = fs.readFileSync(path.join(WWW, "sw.js"), "utf8");
  assert.ok(!/"site\//.test(sw) && !/site\.json"/.test(sw));
});
