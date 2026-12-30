/* Search pages (scripts/seo-pages.mjs, www/guides/, docs/seo.md), without a browser:
   1. As shipped (publish off): www/guides/ and www/robots.txt are what the script makes; every page is noindex, the
      sitemap is empty, robots.txt disallows everything; nothing in the app links to the pages.
   2. Every word on every page comes from the content items recorded for that page (seo.json wording with its
      placeholders, breeds, places, lessons, the language names, the brand): nothing is invented. No ratings, reviews,
      FAQ markup or keywords meta.
   3. Every link between the pages, to the app, the styles and the icon resolves; one h1; lang; canonical; hreflang
      both ways.
   4. The gate: publish is refused on a GitHub Pages address, a sub-path or http; published with nothing approved,
      nothing is indexable and robots.txt stays closed; with one breed page's items approved, only that page and the
      index are indexable, in the sitemap, with Article data and the review date; includeDrafts opens every page.
   5. A page is made in a language only when every item it shows is translated; hreflang follows.
   6. Topic guides: one per topic of a course that is on (the kitten and rescue ones "Coming soon" on the index, without
      a page); every paragraph of a lesson card is that card's text, word for word, marked with its ref, and only cards
      the guide lists; each card and the page carry a draft notice; the lesson's clip (captions, nothing preloaded,
      English only, never with lessonClips off, in launch mode or on a page indexed without drafts); the links into the
      app (#learn, or #lesson=N and the game with guideLinks on), the breed matcher, related guides and breed pages;
      the share picture (1200 x 630 PNG, drawn from the current inputs); published and approved, Article and
      BreadcrumbList data that parse, with no FAQ or HowTo.
   Run with: node --test tests/seo.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build, slugify, TOPICS, COURSES, staleImages, launchRobots, PUBLIC_PAGES } from "../scripts/seo-pages.mjs";
import * as L from "../scripts/review/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const BRAND = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8"));
const REAL = Object.assign({}, BRAND, { siteUrl: "https://puppy.example.test/" });
const GH = Object.assign({}, BRAND, { siteUrl: "https://rossfarrow83.github.io/My-pup/" });   /* the GitHub Pages address (brand.json's until a domain is chosen) */
const CONFIG = L.readConfig(path.join(WWW, "config.js"));
/* Published (not launched, no drafts) whatever config.js holds, so these tests mean the same before and after the launch. */
const ON = (seo) => Object.assign({}, CONFIG, { seo: Object.assign({}, CONFIG.seo, { publish: true, launched: false, includeDrafts: false, siteDrafts: false }, seo || {}) });
/* npm run launch (docs/launch.md) switches seo.launched on: the shipped-state test then checks the launched state. */
const LAUNCHED = CONFIG.seo.launched === true;
/* config.js as shipped before the launch (the same as CONFIG until then): the tests of the pages themselves use it, so
   they mean the same on the launch branch. */
const CLOSED = Object.assign({}, CONFIG, { seo: Object.assign({}, CONFIG.seo, { publish: false, launched: false, includeDrafts: false, siteDrafts: false }) });
const B = (o = {}) => build(Object.assign({ config: CLOSED }, o));
const robotsOf = (html) => /<meta name="robots" content="([^"]*)">/.exec(html)[1];
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/* A copy of www/content with the items whose ref passes want() approved (by "AB (vet)" on the given date). */
async function contentWith(want, date = "2026-12-20", locales = ["en", "de", "cy"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-seo-"));
  fs.cpSync(path.join(WWW, "content"), dir, { recursive: true });
  const P = await L.loadPlan();
  for (const loc of locales) {
    const { content, files } = L.readContent(dir, loc);
    for (const [name, data] of Object.entries(content)) {
      if (P.isSkipped(name)) continue;
      let changed = false;
      for (const u of P.units(name, data)) if (want(u.ref, loc)) { Object.assign(u.item, { status: "approved", reviewer: "AB (vet)", reviewedAt: date }); changed = true; }
      if (changed) L.writeJson(files[name], data);
    }
  }
  return dir;
}

test(LAUNCHED ? "launched (npm run launch): the committed pages and robots.txt are up to date; drafts noindex; robots.txt open but for the private paths"
  : "as shipped: the committed pages and robots.txt are up to date, all noindex, empty sitemap, robots.txt closed", async () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/seo-pages.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const { files, pages, seo } = await build();
  assert.ok(pages.length >= 100, pages.length + " pages");
  if (!LAUNCHED) {
    assert.equal(seo.publish, false, "config.js ships with seo.publish off");
    assert.equal(seo.includeDrafts, false);
    for (const p of pages) {
      assert.equal(p.indexable, false, p.path);
      assert.equal(robotsOf(files.get(p.path)), "noindex, nofollow", p.path);
      assert.doesNotMatch(files.get(p.path), /application\/ld\+json/, p.path + ": no structured data while unpublished");
    }
    assert.doesNotMatch(files.get("guides/sitemap.xml"), /<url>/);
    assert.equal(fs.readFileSync(path.join(WWW, "robots.txt"), "utf8").replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\n", "robots.txt is as it was");
    assert.match(fs.readFileSync(path.join(WWW, "index.html"), "utf8"), /<meta name="robots" content="noindex, nofollow">/, "the app stays noindex");
    assert.ok(!fs.existsSync(path.join(WWW, "sitemap.xml")), "no sitemap of the app's pages before the launch");
  } else {
    assert.equal(seo.publish, true);
    for (const p of pages) {
      assert.equal(robotsOf(files.get(p.path)), p.indexable ? "index, follow" : "noindex, nofollow", p.path);
      assert.equal(p.indexable, p.approved || seo.includeDrafts, p.path + ": indexable only when approved (or with drafts)");
    }
    assert.equal(fs.readFileSync(path.join(WWW, "robots.txt"), "utf8"), launchRobots(new URL(BRAND.siteUrl).href), "robots.txt open but for the private paths");
    for (const f of PUBLIC_PAGES) assert.match(fs.readFileSync(path.join(WWW, f), "utf8"), /<meta name="robots" content="index, follow">\n<link rel="canonical" href="https:\/\/[^"]+">/, f + ": indexable, with its address");
  }
  /* the kinds of page: one per breed, one per place with an "in" phrase, breed x combos place, an index per language */
  const en = pages.filter((p) => p.loc === "en");
  const EN = L.readContent(undefined, "en").content;
  assert.equal(en.filter((p) => p.kind === "breed").length, EN.breeds.items.length);
  assert.equal(en.filter((p) => p.kind === "place").length, EN.seo.places.length);
  assert.ok(!en.some((p) => p.key === "place:other"), "no page for 'Somewhere else'");
  assert.equal(en.filter((p) => p.kind === "combo").length, EN.breeds.items.length * CONFIG.seo.combos.length);
  assert.ok(en.some((p) => p.path === "guides/labrador-retriever-in-wales.html" && p.title === "Getting a Labrador Retriever in Wales: a checklist"));
  for (const loc of ["en", "de", "cy"]) assert.equal(pages.filter((p) => p.loc === loc && p.kind === "index").length, 1, loc + " index");
});

test("nothing in the app, its pages or the offline list links to the search pages", () => {
  const files = [path.join(WWW, "index.html"), path.join(WWW, "sw.js"), ...fs.readdirSync(WWW).filter((f) => f.endsWith(".html")).map((f) => path.join(WWW, f)),
    ...fs.readdirSync(path.join(WWW, "js"), { recursive: true }).map(String).filter((f) => f.endsWith(".js")).map((f) => path.join(WWW, "js", f)),
    ...fs.readdirSync(path.join(WWW, "content"), { recursive: true }).map(String).filter((f) => f.endsWith(".json") && !/(^|\/)seo\.json$/.test(f)).map((f) => path.join(WWW, "content", f))];
  /* an address into guides/ (a page, the folder or the sitemap), not a mention of the folder in a comment */
  const linking = files.filter((f) => /guides\/(?:[\w-]+\/)?(?:[\w-]+\.(?:html|xml))?["'`]/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(WWW, f));
  assert.deepEqual(linking, []);
  assert.doesNotMatch(fs.readFileSync(path.join(WWW, "sw.js"), "utf8"), /seo\.json/, "the wording is not cached for offline use");
});

test("every word on every page comes from the content items recorded for it; no ratings, reviews, FAQ or keywords", async () => {
  const { files, pages } = await B();
  const P = await L.loadPlan();
  const C = {}; for (const loc of ["en", "de", "cy"]) C[loc] = await L.collect(undefined, loc);
  const byRef = {}; for (const loc in C) byRef[loc] = new Map(C[loc].units.map((u) => [u.ref, u]));
  const metaNames = Object.values(C).map((c) => c.content.meta.name);
  const usedWording = new Set();
  for (const p of pages) {
    const html = files.get(p.path);
    assert.doesNotMatch(html, /aggregateRating|"Review"|FAQPage|<meta name="keywords"|ratingValue/i, p.path);
    assert.ok(p.units.length > 5, p.path);
    let text = "\n" + decode(html.slice(html.indexOf("<body"), html.indexOf("</body>")).replace(/<[^>]+>/g, "\n")) + "\n";
    const head = decode(/<title>([^<]*)<\/title>/.exec(html)[1] + "\n" + /<meta name="description" content="([^"]*)">/.exec(html)[1]);
    const units = p.units.map((r) => byRef[p.loc].get(r));
    /* content strings first, longest first, each left as a marker on its line; then the wording templates, whose
       placeholders may match anything on one line (a breed's name, an "in <place>" phrase, a number, a date) */
    const strings = units.filter((u) => !(u.file === "seo" && u.key === "items")).flatMap((u) => P.texts(u.item)).sort((a, b) => b.length - a.length);
    let rest = head + text;
    for (const s of strings) rest = rest.split(s).join("\u0001");
    const tpl = units.filter((u) => u.file === "seo" && u.key === "items").map((u) => ({ id: u.id, t: u.item.text.replace(/\{brand\}/g, BRAND.name) })).sort((a, b) => b.t.length - a.t.length);
    for (const { id, t } of tpl) {
      const rx = new RegExp(t.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, "[^\\n]*?"), "g");
      if (rx.test(rest)) usedWording.add(p.loc + ":" + id);
      rest = rest.replace(rx, "\n");
    }
    for (const s of metaNames.concat([BRAND.name])) rest = rest.split(s).join("\u0001");   // the language names, the brand
    rest = rest.replace(/^L$/m, "");   // the plate in the header
    assert.match(rest, /^[\s.,:;–—\u0001-]*$/, `${p.path}: text that is not from its content items: ${JSON.stringify(rest.replace(/\s+/g, " ").trim().slice(0, 200))}`);
  }
  /* every wording item is named in the script (w("id"), or built: role-, size-, score-), and every name it uses exists */
  const src = fs.readFileSync(path.join(ROOT, "scripts/seo-pages.mjs"), "utf8");
  const named = new Set([...src.matchAll(/\bw\("([\w-]+)"/g), ...src.matchAll(/"([\w-]+)"/g)].map((m) => m[1]));
  for (const loc of ["en", "de", "cy"]) {
    const ids = C[loc].content.seo.items.map((i) => i.id);
    const unused = ids.filter((id) => !named.has(id) && !/^(role|size)-/.test(id));
    assert.deepEqual(unused, [], loc + ": every wording item in seo.json is used by the script");
    for (const m of src.matchAll(/\bw\("([\w-]+)"[,)]/g)) assert.ok(ids.includes(m[1]), loc + ": seo.json has " + m[1]);
  }
  assert.ok(usedWording.size > 100, "the wording was found on the pages");
});

test("pages: one h1, lang, canonical, valid links between pages, to the app, styles and icon; hreflang both ways", async () => {
  const { files, pages, site } = await B();
  const exists = (p) => files.has(p) || fs.existsSync(path.join(WWW, p));
  const byPath = new Map(pages.map((p) => [p.path, p]));
  for (const p of pages) {
    const html = files.get(p.path);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, p.path + ": one h1");
    assert.match(html, new RegExp(`<html lang="${p.loc === "en" ? "en-GB" : p.loc === "de" ? "de-DE" : "cy-GB"}">`), p.path);
    assert.match(html, /<a class="skip" href="#main">/);
    assert.ok(html.includes(`<link rel="canonical" href="${p.url}">`), p.path + ": canonical");
    assert.ok(p.url.startsWith(site + "guides/"), p.url);
    assert.doesNotMatch(html, /<script(?![^>]*type="application\/ld\+json")/, p.path + ": no script");
    const hrefs = [...html.matchAll(/(?:href|src|poster)="([^"]+)"/g)].map((m) => decode(m[1])).filter((h) => !/^(https?:|#)/.test(h));
    for (const h0 of hrefs) {
      const h = h0.split("#")[0];   /* a link into the app may carry a screen (../#learn, ../#match) */
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(p.path), h)).replace(/^\.\/?$/, "") ;
      const file = target === "" || h.endsWith("/") ? path.posix.join(target, "index.html") : target;
      assert.ok(exists(file), `${p.path}: link ${h} -> ${file} exists`);
    }
    assert.ok(hrefs.some((h) => /^(\.\.\/)+(#(learn|match))?$/.test(h)), p.path + ": links to the app (Try a 3-day puppy trial, or a guide's lesson and the breed matcher)");
    /* hreflang: every alternate exists and links back */
    const alts = [...html.matchAll(/<link rel="alternate" hreflang="(\w+)" href="([^"]+)">/g)].filter((m) => m[1] !== "x-default");
    for (const [, lang, url] of alts) {
      const other = pages.find((q) => q.url === url);
      assert.ok(other, p.path + ": hreflang " + lang + " exists");
      assert.ok(files.get(other.path).includes(`hreflang="${p.loc}" href="${p.url}"`), `${other.path} links back to ${p.path}`);
    }
  }
  assert.ok(byPath.get("guides/de/labrador-retriever-in-wales.html"), "German combination page");
  assert.match(files.get("guides/de/labrador-retriever-in-wales.html"), /<h1>Labrador Retriever in Wales: Checkliste vor dem Kauf<\/h1>/);
  assert.match(files.get("guides/cy/wales.html"), /<h1>Cael ci bach yng Nghymru: rhestr wirio<\/h1>/);
});

test("the gate: publish is refused on a GitHub Pages address, a sub-path or http", async () => {
  await assert.rejects(B({ config: ON(), brand: GH }), /GitHub Pages/);
  await assert.rejects(B({ config: ON(), brand: Object.assign({}, BRAND, { siteUrl: "https://puppy.example.test/app/" }) }), /root of its host/);
  await assert.rejects(B({ config: ON(), brand: Object.assign({}, BRAND, { siteUrl: "http://puppy.example.test/" }) }), /https/);
  const off = await B({ brand: GH });
  assert.equal(off.seo.publish, false, "unpublished on the GitHub Pages address is fine");
});

test("published with nothing approved: nothing is indexable, the sitemap is empty, robots.txt stays closed", async () => {
  const { files, pages } = await B({ config: ON(), brand: REAL });
  assert.equal(pages.filter((p) => p.indexable).length, 0);
  assert.doesNotMatch(files.get("guides/sitemap.xml"), /<url>/);
  assert.equal(files.get("robots.txt").replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\n");
  assert.match(files.get("guides/labrador-retriever.html"), /<div class="draft" role="note">/);
});

test("published: only pages whose every item is approved are indexable, with Article data, the review date and the sitemap", async () => {
  /* Approve everything the English Labrador page shows, and nothing else (English only). */
  const shown = (await B({ brand: REAL })).pages.find((p) => p.path === "guides/labrador-retriever.html").units;
  const index = (await B({ brand: REAL })).pages.find((p) => p.path === "guides/index.html").units.filter((r) => r.startsWith("seo/"));
  const lab = new Set(shown.concat(index));
  const dir = await contentWith((ref, loc) => loc === "en" && lab.has(ref) && ref !== "places/general/vet", "2026-12-18");
  const dir2 = await contentWith((ref, loc) => loc === "en" && lab.has(ref), "2026-12-20");
  /* one item still a draft: not indexable, and its draft notice shows */
  let r = await B({ config: ON(), brand: REAL, content: dir });
  let lp = r.pages.find((p) => p.path === "guides/labrador-retriever.html");
  assert.equal(lp.indexable, false);
  assert.match(r.files.get(lp.path), /I have registered with a vet<p class="flag">Draft\. Not yet reviewed by: a lawyer<\/p>/);
  /* all approved */
  r = await B({ config: ON(), brand: REAL, content: dir2 });
  lp = r.pages.find((p) => p.path === "guides/labrador-retriever.html");
  const html = r.files.get(lp.path);
  assert.equal(lp.indexable, true);
  assert.equal(robotsOf(html), "index, follow");
  assert.doesNotMatch(html, /class="flag"|class="draft"/, "no draft notices");
  assert.match(html, /<p class="small">Last reviewed 20 December 2026<\/p>/);
  const ld = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(html)[1]);
  assert.deepEqual([ld["@type"], ld.headline, ld.inLanguage, ld.url, ld.dateModified, ld.publisher.name], ["Article", "Getting a Labrador Retriever: a checklist", "en", "https://puppy.example.test/guides/labrador-retriever.html", "2026-12-20", BRAND.name]);
  assert.doesNotMatch(html, /<link rel="alternate" hreflang=/, "its German and Welsh pages are drafts, so no hreflang from an indexable page to them");
  assert.match(html, /<link rel="canonical" href="https:\/\/puppy\.example\.test\/guides\/labrador-retriever\.html">/);
  const indexed = r.pages.filter((p) => p.indexable).map((p) => p.path).sort();
  assert.deepEqual(indexed, ["guides/index.html", "guides/labrador-retriever.html"]);
  /* the index lists only the indexable pages once published */
  const idx = r.files.get("guides/index.html");
  assert.deepEqual([...idx.matchAll(/<ul class="links">.*?<\/ul>/g)].flatMap((m) => [...m[0].matchAll(/href="([^"]+)"/g)].map((x) => x[1])), ["labrador-retriever.html"]);
  assert.doesNotMatch(idx, /application\/ld\+json/, "no Article data on the index");
  /* sitemap and robots.txt */
  const sm = r.files.get("guides/sitemap.xml");
  assert.deepEqual([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort(), ["https://puppy.example.test/guides/", "https://puppy.example.test/guides/labrador-retriever.html"]);
  assert.match(sm, /<lastmod>2026-12-20<\/lastmod>/);
  assert.equal(r.files.get("robots.txt").replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\nAllow: /guides/\nAllow: /pages.css\nAllow: /fonts/\nAllow: /icons/\n\nSitemap: https://puppy.example.test/guides/sitemap.xml\n");
  /* a page with drafts stays noindex; includeDrafts opens every page */
  assert.equal(robotsOf(r.files.get("guides/wales.html")), "noindex, nofollow");
  const all = await B({ config: ON({ includeDrafts: true }), brand: REAL });
  assert.ok(all.pages.every((p) => p.indexable));
  assert.equal([...all.files.get("guides/sitemap.xml").matchAll(/<url>/g)].length, all.pages.length);
  assert.match(all.files.get("guides/wales.html"), /<div class="draft" role="note">/, "drafts still say so when included");
  const w = all.files.get("guides/wales.html");
  for (const l of ["en", "de", "cy"]) assert.match(w, new RegExp(`<link rel="alternate" hreflang="${l}" href="https://puppy\\.example\\.test/guides/${l === "en" ? "" : l + "/"}wales\\.html">`));
  assert.match(w, /<link rel="alternate" hreflang="x-default" href="https:\/\/puppy\.example\.test\/guides\/wales\.html">/);
  for (const d of [dir, dir2]) fs.rmSync(d, { recursive: true, force: true });
});

test("a page is made in a language only when every item it shows is translated", async () => {
  const dir = await contentWith(() => false);
  const f = path.join(dir, "de", "breeds.json"), d = JSON.parse(fs.readFileSync(f, "utf8"));
  d.items = d.items.filter((b) => b.id !== "greyhound"); fs.writeFileSync(f, JSON.stringify(d));
  const { files, pages } = await B({ brand: REAL, content: dir });
  assert.ok(!files.has("guides/de/greyhound.html") && !files.has("guides/de/greyhound-in-wales.html"), "no German Greyhound pages");
  assert.ok(files.has("guides/cy/greyhound.html") && files.has("guides/greyhound.html"));
  assert.doesNotMatch(files.get("guides/greyhound.html"), /hreflang="de"/);
  assert.doesNotMatch(files.get("guides/de/index.html"), /greyhound/);
  assert.ok(pages.some((p) => p.path === "guides/de/labrador-retriever.html"));
  assert.equal(slugify("Canton Neuchâtel"), "canton-neuchatel");
  fs.rmSync(dir, { recursive: true, force: true });
});

/* ---------- 6. Topic guides ---------- */
const topicPages = (pages) => pages.filter((p) => p.kind === "topic");
const pngSize = (f) => { const b = fs.readFileSync(f); return b.slice(1, 4).toString() === "PNG" ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };

test("topic guides: one per topic of a course that is on; the others are only 'Coming soon' on the index", async () => {
  const { files, pages } = await B();
  const EN = L.readContent(undefined, "en").content;
  const dog = TOPICS.filter((t) => t.course === "dog");
  assert.ok(dog.length >= 12, "about twelve dog topics");
  for (const loc of ["en", "de", "cy"]) {
    const mine = topicPages(pages).filter((p) => p.loc === loc);
    assert.deepEqual(mine.map((p) => p.key).sort(), dog.map((t) => "topic:" + t.id).sort(), loc + ": a guide per dog topic (cats and rescue are off as shipped)");
  }
  assert.equal(CONFIG.flags.cats, false); assert.equal(CONFIG.flags.rescue, false);
  for (const t of TOPICS.filter((t) => t.course !== "dog")) assert.ok(![...files.keys()].some((f) => f.endsWith("/" + t.slug + ".html")), t.id + ": no page while its course is off");
  const idx = files.get("guides/index.html");
  assert.match(idx, /<h2 id="by-topic">Guides<\/h2>/, "the index has a Guides section");
  assert.ok(idx.indexOf('id="by-topic"') < idx.indexOf('id="by-breed"'), "Guides come first");
  const soon = /<section class="card" aria-labelledby="soon">(.*?)<\/section>/.exec(idx)[1];
  for (const t of EN.seo.topics.filter((t) => TOPICS.find((x) => x.id === t.id).course !== "dog")) assert.ok(soon.includes("<li>" + t.title.replace(/'/g, "'") + "</li>") || soon.includes(t.title), t.id + " is coming soon");
  assert.doesNotMatch(soon, /href=/, "coming soon: titles only, no links");
  /* every topic has its wording in English; the script's list and seo.json agree */
  assert.deepEqual(EN.seo.topics.map((t) => t.id).sort(), TOPICS.map((t) => t.id).sort());
  for (const t of TOPICS) { assert.match(t.slug, /^[a-z0-9-]+$/); assert.ok(COURSES[t.course]); for (const r of t.related) assert.ok(TOPICS.some((x) => x.id === r && x.course === t.course), t.id + " -> " + r); }
  assert.equal(new Set(TOPICS.map((t) => t.slug)).size, TOPICS.length, "slugs are unique");
  /* the guides' own wording adds no figure: any number on a guide is a lesson card's, or a lesson number or clip length */
  for (const loc of ["en", "de", "cy"]) for (const t of L.readContent(undefined, loc).content.seo.topics) for (const k of ["title", "desc", "lede"]) assert.doesNotMatch(t[k], /\d/, `${loc} ${t.id}.${k}: no figures in the wording`);
});

test("topic guides: every card paragraph is a lesson card's own text, word for word, recorded with its ref; drafts say so", async () => {
  const { files, pages } = await B();
  const C = {}; for (const loc of ["en", "de", "cy"]) C[loc] = new Map((await L.collect(undefined, loc)).units.map((u) => [u.ref, u]));
  for (const p of topicPages(pages)) {
    const html = files.get(p.path), t = TOPICS.find((x) => "topic:" + x.id === p.key), file = COURSES[t.course].file;
    const sections = [...html.matchAll(/<section class="card lesson" [^>]*>(.*?)<\/section>/g)].map((m) => m[1]);
    assert.equal(sections.length, new Set(t.parts.map(([n]) => n)).size, p.path + ": a section per lesson");
    const paras = sections.flatMap((s) => [...s.matchAll(/<p( [^>]*)?>(.*?)<\/p>/g)]).filter((m) => !/class="(flag|small)"/.test(m[1] || ""));
    const refs = [];
    for (const m of paras) {
      const ref = (/data-ref="([^"]+)"/.exec(m[1] || "") || [])[1];
      assert.ok(ref, `${p.path}: every card paragraph names the item it comes from: ${m[2].slice(0, 60)}`);
      const u = C[p.loc].get(ref);
      assert.ok(u, `${p.path}: ${ref} is a content item`);
      assert.ok(ref.startsWith(file + "/"), `${p.path}: ${ref} is from the guide's own course (${file})`);
      assert.equal(decode(m[2]), u.item.text, `${p.path}: ${ref} word for word`);
      assert.ok(p.units.includes(ref), `${p.path}: ${ref} is recorded for the page`);
      refs.push(ref);
    }
    const want = t.parts.map(([n, part]) => { const l = L.readContent(undefined, "en").content[file].items.find((x) => x.n === n); return part === "eyes" ? `${file}/${l.id}/eyes/${l.eyes.id}` : `${file}/${l.id}/cards/${part}`; });
    assert.deepEqual(refs.slice().sort(), want.slice().sort(), p.path + ": exactly the cards the guide lists");
    assert.deepEqual(p.cards.slice().sort(), want.slice().sort(), p.path + ": the generator records the cards");
    /* nothing is approved yet: the page banner and a notice on every card name who still has to check it */
    assert.match(html, /<div class="draft" role="note">/, p.path + ": draft banner");
    const items = sections.flatMap((s) => s.split('<div class="item">').slice(1));
    for (const it of items) assert.match(it, /<p class="flag">[^<]+<\/p>/, p.path + ": a draft notice on every card");
    if (p.loc === "en") assert.match(html, /<p class="flag">Draft\. Not yet reviewed by: a (vet|behaviourist)/, p.path + ": the notice names the vet or behaviourist");
    assert.doesNotMatch(html, /FAQPage|HowTo|aggregateRating/, p.path);
  }
});

test("topic guides: the lesson clip (draft, captions, nothing preloaded), only where the app would show it", async () => {
  const { files, pages } = await B();
  const manifest = JSON.parse(fs.readFileSync(path.join(WWW, "video/lessons/manifest.json"), "utf8"));
  for (const p of topicPages(pages)) {
    const html = files.get(p.path), t = TOPICS.find((x) => "topic:" + x.id === p.key);
    const clip = manifest.clips.find((c) => c.course === "puppy" && c.lesson === "lesson-" + t.lesson && c.lang === p.loc && c.status === "draft");
    const video = /<video ([^>]*)>(.*?)<\/video>/.exec(html);
    assert.equal(!!video, !!clip, p.path + ": a clip exactly where the manifest has one in this language");
    if (!video) continue;
    assert.match(video[1], /\bcontrols\b/); assert.match(video[1], /preload="none"/, "nothing of the clip loads before a play"); assert.doesNotMatch(video[1], /autoplay/);
    assert.match(video[2], /<track kind="captions" src="[^"]+captions\.vtt" srclang="en" label="English" default>/, "captions on");
    assert.match(html, new RegExp(`about ${clip.duration} seconds`), "its length, from the manifest");
    assert.match(html, /<\/video>\n<p class="flag">Draft\. Not yet reviewed by: [^<]+<\/p>\n<p><a href="[^"]+clip\.mp4">Watch|<\/video>\n<p class="flag">Draft\. Not yet reviewed by: [^<]+<\/p>\n<p><a href="[^"]+clip\.mp4">Open the clip on its own<\/a><\/p>/, "the clip's own draft notice, and a link to it");
  }
  const off = await B({ config: Object.assign({}, CLOSED, { flags: Object.assign({}, CONFIG.flags, { lessonClips: false }) }) });
  assert.ok(topicPages(off.pages).every((p) => !/<video/.test(off.files.get(p.path))), "lessonClips off: no clip");
  const launch = await B({ config: Object.assign({}, CLOSED, { launchMode: true }) });
  assert.ok(topicPages(launch.pages).every((p) => !/<video/.test(launch.files.get(p.path))), "launch mode: no draft clip");
});

test("topic guides: links into the app (flag off: the Learn screen; guideLinks: the lesson and its game), the matcher, related guides and breeds", async () => {
  const { files, pages } = await B();
  const html = files.get("guides/how-to-buy-a-puppy-safely.html");
  assert.match(html, /<a class="btn ghost" href="\.\.\/#learn">Open lesson 3 in the app<\/a>/, "flag off: the Learn screen");
  assert.doesNotMatch(html, /#lesson=/, "flag off: no #lesson= links");
  assert.match(html, /<a class="btn" href="\.\.\/#match">Try the free breed matcher<\/a>/);
  assert.match(files.get("guides/de/how-to-buy-a-puppy-safely.html"), /<a class="btn" href="\.\.\/\.\.\/#match">/, "two folders up from German");
  const on = await B({ config: Object.assign({}, CLOSED, { flags: Object.assign({}, CONFIG.flags, { guideLinks: true }) }) });
  const h2 = on.files.get("guides/how-to-buy-a-puppy-safely.html");
  assert.match(h2, /<a class="btn ghost" href="\.\.\/#lesson=3">Open lesson 3 in the app<\/a><p><a href="\.\.\/#lesson=ad">Exercise: spot the dodgy advert<\/a><\/p>/);
  assert.match(on.files.get("guides/foods-and-medicines-dangerous-for-dogs.html"), /href="\.\.\/#lesson=snack">Game: safe to eat\?<\/a>/);
  /* related guides and breed pages, both ways */
  const choose = files.get("guides/how-to-choose-a-dog-breed.html");
  const EN = L.readContent(undefined, "en").content;
  for (const b of EN.breeds.items) assert.ok(choose.includes(`href="${slugify(b.name)}.html"`), "the breed guide lists " + b.name);
  for (const b of EN.breeds.items) assert.match(files.get(`guides/${slugify(b.name)}.html`), /<h2 id="guides">Guides for choosing a puppy<\/h2><ul class="links"><li><a href="how-to-choose-a-dog-breed\.html">/, b.name + " links to the guides");
  for (const p of topicPages(pages)) assert.match(files.get(p.path), /<h2 id="related">/, p.path + ": related guides");
  /* published, a guide links only to indexable pages: covered by the index test above (state.listed) */
});

test("topic guides: share pictures 1200 x 630, drawn from the current inputs; Open Graph and Twitter tags", async () => {
  const { files, pages, images } = await B();
  assert.equal(images.length, topicPages(pages).length, "one picture per guide page");
  assert.deepEqual(staleImages(images), { stale: [], extra: [] }, "every picture is drawn from its current inputs (npm run seo:images)");
  for (const p of topicPages(pages)) {
    const html = files.get(p.path), img = images.find((i) => i.page === p.path);
    assert.deepEqual(pngSize(path.join(WWW, img.file)), [1200, 630], img.file);
    assert.ok(html.includes(`<meta property="og:image" content="${p.url.replace(/guides\/.*$/, "") + img.file}">`), p.path + ": og:image");
    for (const tag of ['property="og:image:width" content="1200"', 'property="og:image:height" content="630"', 'name="twitter:card" content="summary_large_image"', 'name="twitter:image"', 'name="twitter:title"', 'property="og:image:alt"']) assert.ok(html.includes("<meta " + tag), p.path + ": " + tag);
    assert.equal(img.draw.title, p.title, "the picture shows the page's own title");
  }
});

test("topic guides, published: noindex until approved; then Article and BreadcrumbList that parse, no clip, in the sitemap", async () => {
  const off = await B({ config: ON(), brand: REAL });
  assert.ok(topicPages(off.pages).every((p) => !p.indexable && robotsOf(off.files.get(p.path)) === "noindex, nofollow"), "drafts stay noindex when published");
  const base = await B({ brand: REAL });
  const shown = base.pages.find((p) => p.path === "guides/how-to-toilet-train-a-puppy.html").units;
  const idx = base.pages.find((p) => p.path === "guides/index.html").units.filter((r) => r.startsWith("seo/"));
  const want = new Set(shown.concat(idx));
  const dir = await contentWith((ref, loc) => loc === "en" && want.has(ref), "2026-12-21");
  const r = await B({ config: ON(), brand: REAL, content: dir });
  const p = r.pages.find((x) => x.path === "guides/how-to-toilet-train-a-puppy.html");
  const html = r.files.get(p.path);
  assert.equal(p.indexable, true);
  assert.equal(robotsOf(html), "index, follow");
  assert.doesNotMatch(html, /<video|class="flag"|class="draft"/, "approved and indexed: no draft clip, no draft notices");
  const ld = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(html)[1]);
  assert.equal(ld["@context"], "https://schema.org");
  const [art, crumbs] = ld["@graph"];
  assert.deepEqual([art["@type"], art.headline, art.inLanguage, art.url, art.dateModified, art.image], ["Article", "How to toilet train a puppy", "en", "https://puppy.example.test/guides/how-to-toilet-train-a-puppy.html", "2026-12-21", "https://puppy.example.test/guides/og/how-to-toilet-train-a-puppy.png"]);
  assert.equal(crumbs["@type"], "BreadcrumbList");
  assert.deepEqual(crumbs.itemListElement.map((i) => [i.position, i.item]), [[1, "https://puppy.example.test/guides/"], [2, "https://puppy.example.test/guides/how-to-toilet-train-a-puppy.html"]]);
  assert.equal(ld["@graph"].length, 2, "Article and BreadcrumbList only: no FAQPage or HowTo");
  assert.match(r.files.get("guides/sitemap.xml"), /<loc>https:\/\/puppy\.example\.test\/guides\/how-to-toilet-train-a-puppy\.html<\/loc><lastmod>2026-12-21<\/lastmod>/);
  /* its related guides are drafts: not linked from an indexable page's index list, and they stay noindex */
  assert.equal(robotsOf(r.files.get("guides/puppys-first-night.html")), "noindex, nofollow");
  const list = [...r.files.get("guides/index.html").matchAll(/<ul class="links">.*?<\/ul>/g)].flatMap((m) => [...m[0].matchAll(/href="([^"]+)"/g)].map((x) => x[1]));
  assert.deepEqual(list, ["how-to-toilet-train-a-puppy.html"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("topic guides: a course switched on gets its guides (kitten: its own clip and 'Start the kitten course'); hreflang to de and cy", async () => {
  const { files, pages } = await B({ config: Object.assign({}, CLOSED, { flags: Object.assign({}, CONFIG.flags, { cats: true }) }) });
  const k = files.get("guides/kitten-litter-training.html");
  assert.ok(k, "the kitten guides are made with the cats flag on");
  assert.match(k, /data-ref="cat-lessons\/lesson-7\/cards\/l7-c1"/);
  assert.match(k, /<a class="btn ghost" href="\.\.\/">Start the kitten course<\/a>/);
  assert.match(k, /src="\.\.\/video\/lessons\/kitten\/lesson-7\/clip\.mp4"/, "the kitten lesson's clip");
  assert.doesNotMatch(files.get("guides/index.html"), /<h3>Kitten course<\/h3>/, "no longer coming soon");
  assert.match(files.get("guides/index.html"), /<h3>Rescue dog course<\/h3>/, "rescue still coming soon");
  assert.ok(pages.some((p) => p.path === "guides/de/kitten-litter-training.html"));
  const html = (await B()).files.get("guides/puppy-body-language.html");
  for (const l of ["en", "de", "cy"]) assert.match(html, new RegExp(`<link rel="alternate" hreflang="${l}" href="[^"]*guides/${l === "en" ? "" : l + "/"}puppy-body-language\\.html">`), "hreflang " + l);
});

test("topic guides: the rescue course's share pictures show the adult dog's face; the puppy and kitten ones are unchanged", async () => {
  assert.deepEqual(Object.fromEntries(Object.entries(COURSES).map(([c, x]) => [c, x.face])), { dog: "puppy", cat: "kitten", rescue: "adult" });
  const { images } = await B({ config: Object.assign({}, CLOSED, { flags: Object.assign({}, CONFIG.flags, { rescue: true, cats: true }) }) });
  const courseOf = (i) => TOPICS.find((t) => i.file.endsWith("/" + t.slug + ".png") || i.file.endsWith("-" + t.slug + ".png")).course;
  const rescue = images.filter((i) => courseOf(i) === "rescue");
  assert.equal(rescue.length, 6, "en, de and cy for both rescue guides");
  for (const i of images) assert.equal(i.draw.face, { dog: "puppy", cat: "kitten", rescue: "adult" }[courseOf(i)], i.file);
  /* as shipped (rescue off) there is no rescue picture, and the puppy pictures' hashes are those already drawn */
  assert.ok(!(await B()).images.some((i) => courseOf(i) === "rescue"));
});
