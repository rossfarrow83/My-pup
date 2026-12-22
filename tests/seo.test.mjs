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
   Run with: node --test tests/seo.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build, slugify } from "../scripts/seo-pages.mjs";
import * as L from "../scripts/review/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const BRAND = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8"));
const REAL = Object.assign({}, BRAND, { siteUrl: "https://puppy.example.test/" });
const GH = Object.assign({}, BRAND, { siteUrl: "https://rossfarrow83.github.io/My-pup/" });   /* the GitHub Pages address (brand.json's until a domain is chosen) */
const CONFIG = L.readConfig(path.join(WWW, "config.js"));
const ON = (seo) => Object.assign({}, CONFIG, { seo: Object.assign({}, CONFIG.seo, { publish: true }, seo || {}) });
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

test("as shipped: the committed pages and robots.txt are up to date, all noindex, empty sitemap, robots.txt closed", async () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/seo-pages.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const { files, pages, seo } = await build();
  assert.equal(seo.publish, false, "config.js ships with seo.publish off");
  assert.equal(seo.includeDrafts, false);
  assert.ok(pages.length >= 100, pages.length + " pages");
  for (const p of pages) {
    assert.equal(p.indexable, false, p.path);
    assert.equal(robotsOf(files.get(p.path)), "noindex, nofollow", p.path);
    assert.doesNotMatch(files.get(p.path), /application\/ld\+json/, p.path + ": no structured data while unpublished");
  }
  assert.doesNotMatch(files.get("guides/sitemap.xml"), /<url>/);
  assert.equal(fs.readFileSync(path.join(WWW, "robots.txt"), "utf8").replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\n", "robots.txt is as it was");
  assert.match(fs.readFileSync(path.join(WWW, "index.html"), "utf8"), /<meta name="robots" content="noindex, nofollow">/, "the app stays noindex");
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
  const { files, pages } = await build();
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
  const { files, pages, site } = await build();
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
    const hrefs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => decode(m[1])).filter((h) => !/^(https?:|#)/.test(h));
    for (const h of hrefs) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(p.path), h)).replace(/^\.\/?$/, "") ;
      const file = target === "" || h.endsWith("/") ? path.posix.join(target, "index.html") : target;
      assert.ok(exists(file), `${p.path}: link ${h} -> ${file} exists`);
    }
    assert.ok(hrefs.some((h) => /^(\.\.\/)+$/.test(h)), p.path + ": links to the app (Try a 3-day puppy trial)");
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
  await assert.rejects(build({ config: ON(), brand: GH }), /GitHub Pages/);
  await assert.rejects(build({ config: ON(), brand: Object.assign({}, BRAND, { siteUrl: "https://puppy.example.test/app/" }) }), /root of its host/);
  await assert.rejects(build({ config: ON(), brand: Object.assign({}, BRAND, { siteUrl: "http://puppy.example.test/" }) }), /https/);
  const off = await build({ brand: GH });
  assert.equal(off.seo.publish, false, "unpublished on the GitHub Pages address is fine");
});

test("published with nothing approved: nothing is indexable, the sitemap is empty, robots.txt stays closed", async () => {
  const { files, pages } = await build({ config: ON(), brand: REAL });
  assert.equal(pages.filter((p) => p.indexable).length, 0);
  assert.doesNotMatch(files.get("guides/sitemap.xml"), /<url>/);
  assert.equal(files.get("robots.txt").replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\n");
  assert.match(files.get("guides/labrador-retriever.html"), /<div class="draft" role="note">/);
});

test("published: only pages whose every item is approved are indexable, with Article data, the review date and the sitemap", async () => {
  /* Approve everything the English Labrador page shows, and nothing else (English only). */
  const shown = (await build({ brand: REAL })).pages.find((p) => p.path === "guides/labrador-retriever.html").units;
  const index = (await build({ brand: REAL })).pages.find((p) => p.path === "guides/index.html").units.filter((r) => r.startsWith("seo/"));
  const lab = new Set(shown.concat(index));
  const dir = await contentWith((ref, loc) => loc === "en" && lab.has(ref) && ref !== "places/general/vet", "2026-12-18");
  const dir2 = await contentWith((ref, loc) => loc === "en" && lab.has(ref), "2026-12-20");
  /* one item still a draft: not indexable, and its draft notice shows */
  let r = await build({ config: ON(), brand: REAL, content: dir });
  let lp = r.pages.find((p) => p.path === "guides/labrador-retriever.html");
  assert.equal(lp.indexable, false);
  assert.match(r.files.get(lp.path), /I have registered with a vet<p class="flag">Draft\. Not yet reviewed by: a lawyer<\/p>/);
  /* all approved */
  r = await build({ config: ON(), brand: REAL, content: dir2 });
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
  const all = await build({ config: ON({ includeDrafts: true }), brand: REAL });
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
  const { files, pages } = await build({ brand: REAL, content: dir });
  assert.ok(!files.has("guides/de/greyhound.html") && !files.has("guides/de/greyhound-in-wales.html"), "no German Greyhound pages");
  assert.ok(files.has("guides/cy/greyhound.html") && files.has("guides/greyhound.html"));
  assert.doesNotMatch(files.get("guides/greyhound.html"), /hreflang="de"/);
  assert.doesNotMatch(files.get("guides/de/index.html"), /greyhound/);
  assert.ok(pages.some((p) => p.path === "guides/de/labrador-retriever.html"));
  assert.equal(slugify("Canton Neuchâtel"), "canton-neuchatel");
  fs.rmSync(dir, { recursive: true, force: true });
});
