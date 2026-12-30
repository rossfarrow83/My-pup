#!/usr/bin/env node
/* Search pages: static, script-free checklist pages in www/guides/ built only from the course's content files, so people
   searching for "getting a Labrador in Wales" can find the course. See docs/seo.md.

     node scripts/seo-pages.mjs            write www/guides/ (pages, guides.css, sitemap.xml) and www/robots.txt
     node scripts/seo-pages.mjs --check    exit 1 if any of them is out of date (CI)
     node scripts/seo-pages.mjs --out DIR  write the same files under DIR instead of www/ (tests, previews)

   What goes on a page, and from where (nothing else: no figure, rule or claim is written here):
     breed page    breeds.json (the breed's note, size and 1-5 needs), lessons.json lesson 2 (Choosing well) and the
                   general handover checklist in places.json
     place page    places.json: the place's rules (with Checked or To check), the general checklist, the place's own
                   steps and their note
     breed+place   both of the above for one breed and one place, only for the places in config.js seo.combos
     topic guide   one how-to question (TOPICS below): lesson cards word for word (lessons.json, cat-lessons.json,
                   rescue-lessons.json), the lesson's draft clip, links into the app and to the breed matcher; only for
                   courses that are on (config.js flags cats, rescue), the others "Coming soon" on the index. Its share
                   picture (guides/og/) is drawn by scripts/guide-images.mjs; --check fails while one is out of date
     index         links to the pages (when published: only to the indexable ones)
   Page wording (titles, headings, labels, notices) is content/<locale>/seo.json, reviewed like every other content
   file. The brand name and site address come from www/brand.json (scripts/brand.mjs's source).

   The gate (config.js seo): with publish false every page is noindex, the sitemap is empty and robots.txt disallows
   everything, as before. With publish true, a page is indexable only when every content item on it (wording
   included) is approved, or with includeDrafts; robots.txt then allows /guides/ and names the sitemap. The app itself
   stays disallowed and noindex either way. publish is refused while brand.json siteUrl is a GitHub Pages address or a
   sub-path (robots.txt only counts at the root of a host).

   A page is made in a language only when every item it shows exists in that language's content (no English mixed
   in); hreflang links the languages a page exists in. Approval is read from each item's status; CI's
   content-review check makes sure an approved status is backed by the review log. */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import * as L from "./review/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
export const DIR = "guides";
export const LOCALES = ["en", "de", "cy"];
const HREFLANG = { en: "en", de: "de", cy: "cy" };
const OG_LOCALE = { en: "en_GB", de: "de_DE", cy: "cy_GB" };

export const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const slugify = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

class Missing extends Error {}

/* ---------- Topic guides ---------- */
/* One guide per how-to question people search for (the marketing plan's long videos, YL01 to YL23), made only from the
   course's lesson cards, word for word. Which cards a guide shows, in this order: [lesson number, card id or "eyes"].
   lesson is the lesson the guide opens in the app (and whose clip it shows); game an exercise to practise it
   ("ad": Spot the dodgy advert, "snack": Safe to eat?); related the guides it links to; breeds: it lists the breed
   pages; mood the face on its share picture (else the lesson's "eyes" mood). The slug is the page's address: keep it
   once published. Wording (title, description, opening line) is seo.json topics; a topic without it gets no page. */
export const TOPICS = [
  { id: "toilet-training", slug: "how-to-toilet-train-a-puppy", course: "dog", lesson: 5, parts: [[5, "l5-c3"], [5, "l5-c2"], [5, "eyes"], [8, "l8-c3"]], related: ["first-night", "leaving-alone", "biting-chewing"] },
  { id: "first-night", slug: "puppys-first-night", course: "dog", lesson: 5, parts: [[5, "l5-c1"], [5, "l5-c2"], [5, "l5-c3"], [5, "l5-c4"], [5, "eyes"], [6, "l6-c3"], [7, "l7-c1"]], related: ["toilet-training", "leaving-alone", "toxic-foods"] },
  { id: "body-language", slug: "puppy-body-language", course: "dog", lesson: 9, mood: "lick", parts: [[9, "l9-c1"], [9, "l9-c2"], [9, "l9-c3"], [9, "l9-c4"], [11, "l11-c4"]], related: ["biting-chewing", "socialisation", "vet-emergency"] },
  { id: "buy-safely", slug: "how-to-buy-a-puppy-safely", course: "dog", lesson: 3, game: "ad", parts: [[3, "l3-c1"], [3, "l3-c2"], [3, "l3-c3"], [3, "l3-c4"], [3, "eyes"], [4, "l4-c2"]], related: ["choosing-breed", "right-time", "dog-law"] },
  { id: "right-time", slug: "is-now-the-right-time-to-get-a-puppy", course: "dog", lesson: 1, parts: [[1, "l1-c1"], [1, "l1-c2"], [1, "l1-c3"], [1, "l1-c4"], [1, "eyes"]], related: ["choosing-breed", "buy-safely", "leaving-alone"] },
  { id: "toxic-foods", slug: "foods-and-medicines-dangerous-for-dogs", course: "dog", lesson: 6, game: "snack", parts: [[6, "l6-c1"], [6, "l6-c2"], [6, "l6-c3"], [6, "l6-c4"], [6, "eyes"], [11, "l11-c2"]], related: ["vet-emergency", "first-night", "vaccinations"] },
  { id: "vaccinations", slug: "puppy-vaccinations-and-the-first-vet-visit", course: "dog", lesson: 7, parts: [[7, "l7-c1"], [7, "l7-c2"], [7, "l7-c3"], [7, "l7-c4"], [7, "eyes"]], related: ["socialisation", "vet-emergency", "first-night"] },
  { id: "socialisation", slug: "puppy-socialisation", course: "dog", lesson: 8, parts: [[8, "l8-c1"], [8, "l8-c2"], [8, "eyes"], [8, "l8-c3"]], related: ["body-language", "vaccinations", "biting-chewing"] },
  { id: "biting-chewing", slug: "puppy-biting-and-chewing", course: "dog", lesson: 9, parts: [[9, "eyes"], [10, "eyes"], [10, "l10-c2"], [8, "l8-c3"]], related: ["body-language", "socialisation", "leaving-alone"] },
  { id: "leaving-alone", slug: "leaving-a-puppy-alone", course: "dog", lesson: 10, mood: "needy", parts: [[5, "l5-c4"], [10, "l10-c3"], [10, "l10-c2"], [1, "eyes"]], related: ["first-night", "right-time", "biting-chewing"] },
  { id: "dog-law", slug: "dog-law-for-new-owners", course: "dog", lesson: 4, parts: [[4, "l4-c1"], [4, "l4-c2"], [4, "l4-c3"], [4, "l4-c4"], [4, "eyes"]], related: ["buy-safely", "right-time", "choosing-breed"] },
  { id: "choosing-breed", slug: "how-to-choose-a-dog-breed", course: "dog", lesson: 2, breeds: true, parts: [[2, "l2-c1"], [2, "l2-c2"], [2, "l2-c3"], [2, "l2-c4"], [2, "eyes"]], related: ["right-time", "buy-safely", "dog-law"] },
  { id: "vet-emergency", slug: "when-to-call-the-vet", course: "dog", lesson: 11, parts: [[11, "l11-c1"], [11, "l11-c2"], [11, "l11-c3"], [11, "l11-c4"], [11, "eyes"]], related: ["toxic-foods", "vaccinations", "body-language"] },
  { id: "kitten-right", slug: "is-a-kitten-right-for-you", course: "cat", lesson: 1, parts: [[1, "l1-c1"], [1, "l1-c2"], [1, "l1-c3"], [1, "l1-c4"], [1, "eyes"]], related: ["kitten-proofing", "litter-training"] },
  { id: "litter-training", slug: "kitten-litter-training", course: "cat", lesson: 7, parts: [[7, "l7-c1"], [7, "l7-c2"], [7, "l7-c3"], [7, "l7-c4"], [7, "eyes"], [4, "l4-c2"]], related: ["kitten-proofing", "kitten-right"] },
  { id: "kitten-proofing", slug: "getting-your-home-ready-for-a-kitten", course: "cat", lesson: 4, parts: [[4, "l4-c1"], [4, "l4-c2"], [4, "l4-c3"], [4, "l4-c4"], [4, "eyes"]], related: ["litter-training", "kitten-right"] },
  { id: "choose-rescue", slug: "how-to-choose-a-dog-rescue", course: "rescue", lesson: 3, parts: [[3, "l3-c1"], [3, "l3-c2"], [3, "l3-c3"], [3, "l3-c4"], [3, "eyes"]], related: ["rescue-first-weeks"] },
  { id: "rescue-first-weeks", slug: "a-rescue-dogs-first-weeks", course: "rescue", lesson: 6, parts: [[6, "l6-c1"], [6, "l6-c2"], [6, "l6-c3"], [6, "l6-c4"], [6, "eyes"]], related: ["choose-rescue"] }
];
/* The courses: their lessons file, the config.js flag that opens them (a course that is off gets no guide pages,
   only a "Coming soon" line on the index), the lesson clips' course name (www/video/lessons/manifest.json) and the
   face drawn on the share picture (scripts/guide-images.mjs): the puppy's, the kitten's, or for the adult rescue dog
   course the adult dog's (art2/face.js adultFace, docs/adult-dog-art.md). */
export const COURSES = {
  dog: { file: "lessons", flag: null, clip: "puppy", face: "puppy" },
  cat: { file: "cat-lessons", flag: "cats", clip: "kitten", face: "kitten" },
  rescue: { file: "rescue-lessons", flag: "rescue", clip: null, face: "adult" }
};
export const courseOn = (config, c) => !COURSES[c].flag || !!(config.flags && config.flags[COURSES[c].flag] === true);
/* The share picture (Open Graph and Twitter), drawn by scripts/guide-images.mjs at OG_W x OG_H from the app's own art.
   Its address, and the hash of everything drawn on it: the build only names it; guide-images.mjs writes it, and
   --check fails while one is missing or was drawn from older inputs. */
export const OG_W = 1200, OG_H = 630, OG_DIR = DIR + "/og";
const ART_FILES = ["js/app/features/art2/face.js", "js/app/features/art2/kitten-art.js", "fonts/bricolage-grotesque-400-800-latin.woff2", "fonts/bricolage-grotesque-400-800-latin-ext.woff2"];
export const OG_VERSION = 3;   /* bump when scripts/guide-images.mjs draws differently (a course's face is in each picture's own hash) */
/* The art, and from brand.json only what is drawn (the colours, the mark, the display font): not the name, so a
   rebrand (scripts/rebrand.mjs) does not need the pictures drawn again; the name is in og:site_name. */
function artHash(www) {
  const h = crypto.createHash("sha1").update("og" + OG_VERSION);
  for (const f of ART_FILES) h.update(f + "\0" + (fs.existsSync(path.join(www, f)) ? fs.readFileSync(path.join(www, f)) : ""));
  const b = JSON.parse(fs.readFileSync(path.join(www, "brand.json"), "utf8"));
  h.update(JSON.stringify([b.colours && b.colours.light, b.mark, b.fonts && b.fonts.display]));
  return h.digest("hex");
}
/* What a guide's share picture shows, its file and the hash of it all (guide-images.mjs draws exactly this). */
function ogOf(t, loc, title, label, mood, brand, art) {
  const file = `${OG_DIR}/${loc === "en" ? "" : loc + "-"}${t.slug}.png`;
  const draw = { title, label, face: COURSES[t.course].face, mood: t.mood || mood || "happy" };
  return { file, draw, hash: crypto.createHash("sha1").update(art + JSON.stringify(draw)).digest("hex").slice(0, 16) };
}
/* Every wording item a guide may show. */
const TOPIC_WORDING = ["index-topics", "topic-lesson", "eyes-dog", "eyes-cat", "eyes-rescue", "topic-app", "topic-app-text", "topic-open", "topic-game-ad", "topic-game-snack",
  "topic-start-cat", "topic-start-rescue", "clip-heading", "clip-text", "clip-open", "match-heading", "match-text", "match-cta", "related", "topic-breeds", "index-title"];
/* The draft lesson clips the app would show (features/lessonclips: the lessonClips flag on, not in launch mode, draft
   entries of www/video/lessons/manifest.json whose three files are there). */
function clipList(www, config) {
  const f = path.join(www, "video/lessons/manifest.json");
  if (!(config.flags && config.flags.lessonClips === true) || config.launchMode === true || !fs.existsSync(f)) return [];
  const m = JSON.parse(fs.readFileSync(f, "utf8"));
  return (Array.isArray(m.clips) ? m.clips : []).filter((c) => c && c.status === "draft" && /^lesson-\d+$/.test(c.lesson) && ["en", "de", "cy"].includes(c.lang) && ["vet", "behaviourist", "both"].includes(c.needs) && Number.isFinite(c.duration))
    .map((c) => Object.assign({}, c, { base: `video/lessons/${c.course}/${c.lesson}/` + (c.lang === "en" ? "" : c.lang + "/") }))
    .filter((c) => ["clip.mp4", "captions.vtt", "poster.jpg"].every((x) => fs.existsSync(path.join(www, c.base, x))));
}

/* ---------- Settings ---------- */
export function settings(config, brand) {
  const seo = Object.assign({ publish: false, includeDrafts: false, siteDrafts: false, launched: false, combos: [] }, (config && config.seo) || {});
  seo.publish = seo.publish === true; seo.includeDrafts = seo.includeDrafts === true;
  seo.siteDrafts = seo.siteDrafts === true; seo.launched = seo.launched === true;
  if (seo.launched && !seo.publish) throw new Error("seo.launched is on, but seo.publish is off: the launch (npm run launch, docs/launch.md) switches both on.");
  if (!Array.isArray(seo.combos)) seo.combos = [];
  const site = new URL(brand.siteUrl);
  if (!site.pathname.endsWith("/")) site.pathname += "/";
  if (seo.publish) {
    if (/\.github\.io$/i.test(site.hostname)) throw new Error(`seo.publish is on, but brand.json siteUrl is the GitHub Pages address ${site.href}. Choose the name and domain first, set siteUrl to it, then publish (docs/seo.md).`);
    if (site.pathname !== "/") throw new Error(`seo.publish is on, but brand.json siteUrl ${site.href} is not the root of its host: robots.txt and the sitemap only count at the root (docs/seo.md).`);
    if (site.protocol !== "https:") throw new Error(`seo.publish is on, but brand.json siteUrl ${site.href} is not https.`);
  }
  return { seo, site: site.href };
}

/* ---------- The public launch (config.js seo.launched; npm run launch; docs/launch.md) ---------- */
/* Before the launch the whole site is closed to search engines (robots.txt Disallow: /, every page noindex). Once
   seo.launched is on (with publish, at the product's own domain), robots.txt lets crawlers in everywhere except PRIVATE,
   these hand-written pages lose their noindex and get a canonical address, and www/sitemap.xml lists them. The guides
   (www/guides/) and the website (www/site/) keep their own gate: a page is indexable only once its content is approved
   (or with seo.includeDrafts, or seo.siteDrafts for the website's six pages). */
export const PUBLIC_PAGES = ["index.html", "join.html", "privacy.html", "terms.html"];
/* Never for search engines, before or after the launch: robots.txt disallows them, and each keeps its noindex. */
export const PRIVATE = [
  ["admin/", "the admin console (staff only)"],
  ["partners/", "the partner portal (rescues and breeders, signed in)"],
  ["staging/", "the staging copy (scripts/stage.mjs, also noindex)"],
  ["demo/", "the demo with sample data (scripts/demo.mjs, also noindex)"],
  ["verify.html", "certificate checks: each link carries a certificate's code and shows a first name"],
  ["email-preferences.html", "one person's email settings, opened from a link with their token"],
  ["*?", "any address with a query: invite, gift, pilot and check codes (?invite=, ?gift=, ?code=) and campaign tags"]
];
/* Pages that keep their noindex after the launch, though crawlers may reach them (so they can see it): the Kickstarter
   page and the backers' list (until config.js kickstarterUrl is set and they are linked), the service status page (it
   changes by the hour and says nothing a search should find), and every page of the app's flows that only makes sense
   from a link (pilot codes, household invites and the like are #fragments of index.html, never crawled). */
export const KEEP_NOINDEX = ["back.html", "supporters.html", "status.html"];
const ROBOTS_META = /<meta name="robots" content="[^"]*">(\n<link rel="canonical" href="[^"]*">)?/;
/* A hand-written public page with its robots line for the state of the launch: noindex as shipped, else indexable with
   its canonical address (the same page at the old GitHub Pages address, or with an invite in its query, then counts as
   this one). */
export function launchPage(html, launched, url) {
  if (!ROBOTS_META.test(html)) throw new Error("seo-pages: a public page has no <meta name=\"robots\"> line to set");
  return html.replace(ROBOTS_META, launched ? `<meta name="robots" content="index, follow">\n<link rel="canonical" href="${esc(url)}">` : '<meta name="robots" content="noindex, nofollow">');
}
const publicUrl = (site, p) => site + (p === "index.html" ? "" : p);

/* ---------- Paths ---------- */
const pagePath = (loc, slug) => [DIR + "/", loc === "en" ? "" : loc + "/", slug === "index" ? "index.html" : slug + ".html"].join("");
/* The address of a page as it is linked and canonical: an index is its folder. */
const urlPath = (p) => p.replace(/(^|\/)index\.html$/, "$1");
function rel(from, to) {
  const dir = to === "" || to.endsWith("/");
  const r = path.posix.relative(path.posix.dirname(from), dir ? to.replace(/\/$/, "") || "." : to);
  return dir ? (r ? r + "/" : "./") : r;
}

/* ---------- Building ---------- */
export async function build(opts = {}) {
  const www = opts.www || WWW;
  const contentDir = opts.content || path.join(www, "content");
  const config = opts.config || L.readConfig(path.join(www, "config.js"));
  const brand = opts.brand || JSON.parse(fs.readFileSync(path.join(www, "brand.json"), "utf8"));
  const { seo, site } = settings(config, brand);
  const iconOk = fs.existsSync(path.join(www, "icons/icon-512.png"));

  /* Content per language, with every review unit by its ref. */
  const C = {};
  for (const loc of LOCALES) {
    if (!fs.existsSync(path.join(contentDir, loc, "seo.json"))) continue;
    const { content, units } = await L.collect(contentDir, loc);
    C[loc] = { content, meta: content.meta || { intl: loc }, units: new Map(units.map((u) => [u.ref, u])) };
  }
  const locs = LOCALES.filter((l) => C[l]);
  const EN = C.en.content;

  /* The pages, keyed the same in every language; slugs from the English names. */
  const phrases = new Set((EN.seo.places || []).map((p) => p.id));
  const breeds = EN.breeds.items.map((b) => ({ key: "breed:" + b.id, kind: "breed", breed: b.id, slug: slugify(b.name) }));
  const places = EN.places.items.filter((p) => phrases.has(p.id)).map((p) => ({ key: "place:" + p.id, kind: "place", place: p.id, slug: slugify(p.name) }));
  const combos = [];
  for (const pl of places) if (seo.combos.includes(pl.place)) for (const b of breeds) combos.push({ key: `combo:${b.breed}:${pl.place}`, kind: "combo", breed: b.breed, place: pl.place, slug: `${b.slug}-in-${pl.slug}` });
  /* Topic guides: for the courses that are on; the others are "Coming soon" on the index. */
  const named = new Set((EN.seo.topics || []).map((t) => t.id));
  const topics = TOPICS.filter((t) => named.has(t.id)).map((t) => ({ key: "topic:" + t.id, kind: "topic", topic: t, slug: t.slug }));
  const soon = topics.filter((s) => !courseOn(config, s.topic.course));
  const specs = [...topics.filter((s) => courseOn(config, s.topic.course)), ...breeds, ...places, ...combos];
  const byKey = new Map(specs.map((s) => [s.key, s]));
  const index = { key: "index", kind: "index", slug: "index" };
  const clips = clipList(www, config);
  const art = artHash(www);
  const deep = !!(config.flags && config.flags.guideLinks === true);   /* #lesson=N links (features/guides/links.js) */

  const state = { exists: () => false, indexable: () => false, listed: () => [] };
  const render = (spec, loc) => renderPage({ spec, loc, C, EN, brand, site, seo, state, byKey, specs, locs, iconOk, soon, clips, art, deep });

  /* 1. Which pages exist in which language (every item they show is translated). */
  const exists = new Map();
  for (const loc of locs) for (const s of specs) { try { render(s, loc); exists.set(s.key + "@" + loc, true); } catch (e) { if (!(e instanceof Missing)) throw e; } }
  state.exists = (key, loc) => key === "index" || exists.has(key + "@" + loc);

  /* 2. What each page shows, whether all of it is approved, and so whether it may be indexed. */
  const info = new Map();
  const judge = (s, loc) => {
    const r = render(s, loc);
    const approved = r.units.every((u) => u.status === "approved");
    return { spec: s, loc, path: pagePath(loc, s.slug), units: r.units, approved, reviewed: approved ? r.units.map((u) => u.item.reviewedAt || "").sort().pop() || "" : "" };
  };
  for (const loc of locs) for (const s of specs) if (state.exists(s.key, loc)) {
    const i = judge(s, loc); i.indexable = seo.publish && (i.approved || seo.includeDrafts); info.set(s.key + "@" + loc, i);
  }
  state.indexable = (key, loc) => !!(info.get(key + "@" + loc) || {}).indexable;
  state.listed = (loc) => specs.filter((s) => state.exists(s.key, loc) && (!seo.publish || seo.includeDrafts || state.indexable(s.key, loc)));
  for (const loc of locs) {
    const i = judge(index, loc); i.indexable = seo.publish && (i.approved || seo.includeDrafts) && state.listed(loc).length > 0; info.set("index@" + loc, i);
  }

  /* 3. The pages themselves. */
  const files = new Map();
  const pages = [];
  for (const loc of locs) for (const s of [index, ...specs]) {
    const i = info.get(s.key + "@" + loc); if (!i) continue;
    const r = render(s, loc);
    files.set(i.path, r.html);
    pages.push({ key: s.key, kind: s.kind, loc, path: i.path, url: site + urlPath(i.path), indexable: i.indexable, approved: i.approved, reviewed: i.reviewed, units: i.units.map((u) => u.ref), title: r.title, og: r.og || null, cards: r.cards || [] });
  }
  files.set(DIR + "/guides.css", CSS);
  const indexed = pages.filter((p) => p.indexable);
  files.set(DIR + "/sitemap.xml", sitemap(indexed));
  /* The public website (www/site/, scripts/site-pages.mjs, docs/site.md) follows the same publish switch: robots.txt
     also opens for its pages once one of them may be indexed. */
  const siteOpen = opts.site !== false && seo.publish ? (await (await import("./site-pages.mjs")).indexed({ www, content: contentDir, config, brand })).length > 0 : false;
  files.set("robots.txt", seo.launched ? launchRobots(site) : robots(indexed.length > 0 || siteOpen, site, siteOpen));
  /* The hand-written public pages (PUBLIC_PAGES) and, once launched, www/sitemap.xml listing them. */
  if (opts.pages !== false) for (const p of PUBLIC_PAGES) {
    const f = path.join(www, p);
    if (fs.existsSync(f)) files.set(p, launchPage(fs.readFileSync(f, "utf8"), seo.launched, publicUrl(site, p)));
  }
  if (seo.launched) files.set("sitemap.xml", sitemap(PUBLIC_PAGES.map((p) => ({ url: publicUrl(site, p) }))).replace("only pages that may be indexed. Empty while config.js seo.publish is off.", "the app and its public pages, after the launch (seo.launched)."));
  /* The share pictures the pages name (one per guide and language), for scripts/guide-images.mjs. */
  const images = pages.filter((p) => p.og).map((p) => Object.assign({ page: p.path }, p.og));
  return { files, pages, seo, site, images };
}

/* Share pictures that are missing or were drawn from other inputs, and pictures no page names, against
   guides/og/manifest.json (written by scripts/guide-images.mjs). */
export function staleImages(images, out = WWW) {
  const mf = path.join(out, OG_DIR, "manifest.json");
  const have = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, "utf8")).images || {} : {};
  const stale = images.filter((i) => have[i.file] !== i.hash || !fs.existsSync(path.join(out, i.file))).map((i) => i.file);
  const want = new Set(images.map((i) => i.file));
  const dir = path.join(out, OG_DIR);
  const extra = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".png")).map((f) => OG_DIR + "/" + f).filter((f) => !want.has(f)) : [];
  return { stale, extra };
}

/* ---------- One page ---------- */
function renderPage({ spec, loc, C, EN, brand, site, seo, state, byKey, specs, locs, iconOk, soon, clips, art, deep }) {
  const L10 = C[loc], used = new Map();
  const unit = (ref) => { const u = L10.units.get(ref); if (!u) throw new Missing(loc + ": " + ref); used.set(ref, u); return u; };
  const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k === "brand" ? brand.name : vars && vars[k] !== undefined ? vars[k] : m));
  const w = (id, vars) => fill(unit("seo/" + id).item.text, vars);
  const inPlace = (id) => unit("seo/places/" + id).item.in;
  const breedName = (id) => unit("breeds/" + id).item.name;
  const fmtDate = (d) => new Intl.DateTimeFormat(L10.meta.intl || loc, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z"));
  const me = pagePath(loc, spec.slug);
  const link = (key, l = loc) => rel(me, urlPath(pagePath(l, key === "index" ? "index" : byKey.get(key).slug)));
  const topicText = (id, k) => unit("seo/topics/" + id).item[k];
  const titleOf = (s) => (s.kind === "topic" ? topicText(s.topic.id, "title") : s.kind === "breed" ? w("breed-title", { breed: breedName(s.breed) }) : s.kind === "place" ? w("place-title", { in: inPlace(s.place) }) : w("combo-title", { breed: breedName(s.breed), in: inPlace(s.place) }));

  /* A draft notice for one content item that is not approved, naming who still has to check it. */
  const flag = (u) => (u.status === "approved" ? "" : `<p class="flag">${esc(w("draft-item", { who: u.roles.map((r) => w("role-" + r)).join(", ") }))}</p>`);
  const sources = (u) => (Array.isArray(u.item.sources) && u.item.sources.length ? `<p class="small">${esc(w("sources"))}: ${u.item.sources.filter((s) => /^https:\/\//.test(s.url || "")).map((s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.title || s.url)}</a>`).join(", ")}</p>` : "");
  const text = (u, k = "text") => esc(fill(u.item[k]));

  const blocks = [];
  const card = (id, heading, body, cls = "") => `<section class="card${cls}" aria-labelledby="${id}"><h2 id="${id}">${esc(heading)}</h2>${body}</section>`;
  const breedCard = (b) => {
    const u = unit("breeds/" + b), it = u.item;
    const facts = [["size", w("size-" + it.size)], ["score-ex", w("score", { n: it.ex })], ["score-groom", w("score", { n: it.groom })], ["score-health", w("score", { n: it.health })]];
    return card("about", w("breed-about", { breed: it.name }), `<p>${text(u, "note")}</p>${flag(u)}${sources(u)}
<dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(w(k))}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
<p class="small">${esc(w("score-key"))}</p>`);
  };
  const choosing = () => {
    const lesson = EN.lessons.items.find((l) => l.n === 2);
    const lu = unit("lessons/" + lesson.id);
    const cards = lesson.cards.map((c) => { const u = unit(`lessons/${lesson.id}/cards/${c.id}`); return `<div class="item"><h3>${text(u, "title")}</h3><p>${text(u)}</p>${flag(u)}${sources(u)}</div>`; });
    return card("choose", fill(lu.item.title), cards.join(""));
  };
  const rulesCard = (p) => {
    const en = EN.places.items.find((x) => x.id === p);
    const lis = en.rules.map((r) => { const u = unit(`places/${p}/rules/${r.id}`); return `<li><span class="chip${u.item.checked ? " good" : ""}">${esc(w(u.item.checked ? "checked" : "to-check"))}</span> ${text(u)}${flag(u)}${sources(u)}</li>`; });
    return card("rules", w("rules", { in: inPlace(p) }), `<ul class="rules">${lis.join("")}</ul><p class="small">${esc(w("checked-key"))}</p>`);
  };
  const steps = (p) => {
    const gen = EN.places.general.map((s) => { const u = unit("places/general/" + s.id); return `<li>${text(u)}${flag(u)}</li>`; });
    let body = `<p class="small">${esc(w("collect-intro"))}</p><ul class="checklist">${gen.join("")}</ul>`;
    const en = p && EN.places.items.find((x) => x.id === p);
    if (en && en.steps && en.steps.length) {
      const lis = en.steps.map((s) => { const u = unit(`places/${p}/steps/${s.id}`); return `<li>${text(u)}${flag(u)}</li>`; });
      body += `<h3>${esc(w("collect-place", { in: inPlace(p) }))}</h3><ul class="checklist">${lis.join("")}</ul>`;
      if (en.stepsNote) { const pu = unit("places/" + p); body += `<p class="note">${text(pu, "stepsNote")}</p>${flag(pu)}`; }
    }
    return card("collect", w("collect"), body);
  };
  const cta = () => card("try", w("cta-heading"), `<p>${esc(w("cta-text"))}</p><a class="btn" href="${rel(me, "")}">${esc(w("cta"))}</a>`, " cta");
  const links = (id, heading, list) => (list.length ? `<nav class="card" aria-labelledby="${id}"><h2 id="${id}">${esc(heading)}</h2><ul class="links">${list.map((s) => `<li><a href="${link(s.key)}">${esc(titleOf(s))}</a></li>`).join("")}</ul></nav>` : "");
  const here = (keys) => keys.map((k) => byKey.get(k)).filter((s) => s && state.exists(s.key, loc));

  /* A topic guide: its lesson cards word for word, grouped by lesson, each paragraph marked with the content item it
     comes from (data-ref; tests/seo.test.mjs checks the text is that item's); the lesson's clip; links into the app. */
  const cards = [];
  const topicPage = (t) => {
    const course = COURSES[t.course], file = course.file, data = EN[file];
    const lessonOf = (n) => { const l = data && data.items.find((x) => x.n === n); if (!l) throw new Missing(file + " lesson " + n); return l; };
    const groups = [];
    for (const [n, part] of t.parts) { let g = groups.find((x) => x.n === n); if (!g) groups.push(g = { n, parts: [] }); g.parts.push(part); }
    const out = groups.map((g, gi) => {
      const l = lessonOf(g.n), lu = unit(`${file}/${l.id}`);
      const items = g.parts.map((part) => {
        const ref = part === "eyes" ? `${file}/${l.id}/eyes/${l.eyes.id}` : `${file}/${l.id}/cards/${part}`;
        const u = unit(ref); cards.push(ref);
        const head = part === "eyes" ? esc(w("eyes-" + t.course)) : text(u, "title");
        return `<div class="item"><h3>${head}</h3><p data-ref="${esc(ref)}">${text(u)}</p>${flag(u)}${sources(u)}</div>`;
      });
      return card("lesson-" + (gi + 1), w("topic-lesson", { n: g.n, lesson: fill(lu.item.title) }), items.join(""), " lesson");
    });
    /* The lesson's clip (a draft, lessonClips flag, in this language only), never on a page indexed without drafts. */
    const clip = clips.find((c) => c.course === course.clip && c.lesson === lessonOf(t.lesson).id && c.lang === loc);
    if (clip && !(state.indexable(spec.key, loc) && !seo.includeDrafts)) {
      const base = rel(me, clip.base);
      const who = clip.needs === "both" ? ["vet", "behaviourist"] : [clip.needs];
      out.push(card("clip", w("clip-heading"), `<p>${esc(w("clip-text", { n: t.lesson, s: clip.duration }))}</p>
<video controls preload="none" playsinline width="1280" height="720" poster="${base}poster.jpg" aria-labelledby="clip"><source src="${base}clip.mp4" type="video/mp4"><track kind="captions" src="${base}captions.vtt" srclang="${esc(loc)}" label="${esc(C[loc].meta.name || loc)}" default></video>
<p class="flag">${esc(w("draft-item", { who: who.map((r) => w("role-" + r)).join(", ") }))}</p>
<p><a href="${base}clip.mp4">${esc(w("clip-open"))}</a></p>`));
    }
    /* Into the app: the lesson (with the guideLinks flag, #lesson=N opens it; otherwise the Learn screen), and its game. */
    const app = rel(me, "");
    let into;
    if (t.course === "dog") {
      const game = deep && t.game ? `<p><a href="${app}#lesson=${t.game}">${esc(w("topic-game-" + t.game))}</a></p>` : "";
      into = `<p>${esc(w("topic-app-text"))}</p><a class="btn ghost" href="${app}${deep ? "#lesson=" + t.lesson : "#learn"}">${esc(w("topic-open", { n: t.lesson }))}</a>${game}`;
    } else into = `<p>${esc(w("topic-app-text"))}</p><a class="btn ghost" href="${app}">${esc(w("topic-start-" + t.course))}</a>`;
    out.push(card("app", w("topic-app"), into));
    out.push(card("try", w("match-heading"), `<p>${esc(w("match-text"))}</p><a class="btn" href="${app}#match">${esc(w("match-cta"))}</a>`, " cta"));
    out.push(links("related", w("related"), here(t.related.map((id) => "topic:" + id))));
    if (t.breeds) out.push(links("by-breed", w("topic-breeds"), here(specs.filter((s) => s.kind === "breed").map((s) => s.key))));
    return out;
  };

  let title, desc, lede;
  if (spec.kind === "topic") {
    title = topicText(spec.topic.id, "title"); desc = topicText(spec.topic.id, "desc"); lede = topicText(spec.topic.id, "lede");
    blocks.push(...topicPage(spec.topic));
  } else if (spec.kind === "breed") {
    const name = breedName(spec.breed);
    title = w("breed-title", { breed: name }); desc = w("breed-desc", { breed: name }); lede = w("breed-lede", { breed: name });
    blocks.push(breedCard(spec.breed), choosing(), steps(null), cta());
    blocks.push(links("more", w("breed-combos", { breed: name }), here(specs.filter((s) => s.kind === "combo" && s.breed === spec.breed).map((s) => s.key))));
    blocks.push(links("guides", w("breed-topics"), here(["topic:choosing-breed", "topic:buy-safely", "topic:right-time"])));
  } else if (spec.kind === "place") {
    const where = inPlace(spec.place);
    title = w("place-title", { in: where }); desc = w("place-desc", { in: where }); lede = w("place-lede", { in: where });
    blocks.push(rulesCard(spec.place), steps(spec.place), cta());
    blocks.push(links("more", w("place-combos", { in: where }), here(specs.filter((s) => s.kind === "combo" && s.place === spec.place).map((s) => s.key))));
  } else if (spec.kind === "combo") {
    const name = breedName(spec.breed), where = inPlace(spec.place);
    title = w("combo-title", { breed: name, in: where }); desc = w("combo-desc", { breed: name, in: where }); lede = w("combo-lede", { breed: name, in: where });
    blocks.push(breedCard(spec.breed), rulesCard(spec.place), steps(spec.place), cta());
    blocks.push(links("more", w("more"), here(["breed:" + spec.breed, "place:" + spec.place])));
  } else {
    title = w("index-title"); desc = w("index-desc"); lede = w("index-lede");
    const listed = state.listed(loc);
    const group = (id, heading, kind) => links(id, heading, listed.filter((s) => s.kind === kind));
    const groups = [group("by-breed", w("index-breeds"), "breed"), group("by-place", w("index-places"), "place"), group("by-combo", w("index-combos"), "combo")].filter(Boolean);
    /* Guides of a course that is not on yet: their titles only, no page and no link. */
    const later = ["cat", "rescue"].map((c) => [c, soon.filter((s) => s.topic.course === c && L10.units.has("seo/topics/" + s.topic.id))]).filter(([, l]) => l.length);
    const soonCard = later.length ? card("soon", w("index-soon"), `<p class="small">${esc(w("index-soon-text"))}</p>` + later.map(([c, l]) => `<h3>${esc(w("course-" + c))}</h3><ul class="soon">${l.map((s) => `<li>${esc(titleOf(s))}</li>`).join("")}</ul>`).join("")) : "";
    const guides = group("by-topic", w("index-topics"), "topic");
    blocks.push(...(guides || groups.length ? [guides, soonCard, ...groups] : [`<p>${esc(w("index-empty"))}</p>`, soonCard]), cta());
  }

  /* The wording every page carries (header, footer, the review line and the draft notices) counts too, shown or not, so a
     page is only approved once its notices are: then everything this page can show is in used. */
  for (const id of ["skip", "all", "disclaimer", "reviewed", "not-reviewed", "draft-page", "draft-page-more", "draft-item", "role-vet", "role-behaviourist", "role-legal", "role-native"]) w(id);
  /* A guide's wording, shown or not (the clip, the game links and the other courses' lines come and go with flags). */
  if (spec.kind === "topic") for (const id of TOPIC_WORDING) w(id);
  if (spec.kind === "index") for (const id of ["index-topics", "index-soon", "index-soon-text", "course-cat", "course-rescue"]) w(id);
  if (locs.some((l) => l !== loc && state.exists(spec.key, l))) w("languages");
  const units = [...used.values()];
  const approved = units.every((u) => u.status === "approved");
  const reviewed = approved ? units.map((u) => u.item.reviewedAt || "").sort().pop() : "";
  const indexable = state.indexable(spec.key, loc);
  const allLocs = locs.filter((l) => state.exists(spec.key, l));
  /* hreflang: from an indexable page, only to the languages whose page is indexable too; otherwise to every one. */
  const alts = indexable ? allLocs.filter((l) => state.indexable(spec.key, l)) : allLocs;
  const urlOf = (l) => site + urlPath(pagePath(l, spec.slug));
  const urlOfIndex = (l) => site + urlPath(pagePath(l, "index"));
  const canonical = urlOf(loc);
  const up = rel(me, "");   // the www/ root, relative to this page
  const lang = L10.meta.intl || loc;
  const status = approved ? (reviewed ? esc(w("reviewed", { date: fmtDate(reviewed) })) : "") : esc(w("not-reviewed"));
  const banner = approved ? "" : `<div class="draft" role="note">${esc(w("draft-page"))}<span>${esc(w("draft-page-more"))}</span></div>`;
  /* A guide's own share picture (scripts/guide-images.mjs); the other pages share the app icon. */
  const og = spec.kind === "topic" ? ogOf(spec.topic, loc, title, w("index-topics"), ((EN[COURSES[spec.topic.course].file].items.find((l) => l.n === spec.topic.lesson) || {}).eyes || {}).mood, brand, art) : null;
  const image = og ? site + og.file : iconOk ? site + "icons/icon-512.png" : "";
  const article = Object.assign({ "@type": "Article", headline: title, description: desc, inLanguage: HREFLANG[loc], url: canonical, mainEntityOfPage: canonical,
    publisher: { "@type": "Organization", name: brand.name, url: site } }, image ? { image } : {}, reviewed ? { dateModified: reviewed } : {});
  /* A guide adds its place in the site (the index, then the guide); no FAQ or HowTo: the cards are not questions and
     answers or numbered steps. */
  const data = spec.kind === "topic" ? { "@context": "https://schema.org", "@graph": [article, { "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: w("index-title"), item: urlOfIndex(loc) }, { "@type": "ListItem", position: 2, name: title, item: canonical }] }] }
    : Object.assign({ "@context": "https://schema.org" }, article);
  const ld = indexable && spec.kind !== "index" ? `\n<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>` : "";
  const others = allLocs.filter((l) => l !== loc);
  const html = `<!DOCTYPE html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'">
<meta name="robots" content="${indexable ? "index, follow" : "noindex, nofollow"}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="${esc(brand.colours.light.paper)}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="${esc(brand.colours.dark.paper)}" media="(prefers-color-scheme: dark)">
<title>${esc(title)} – ${esc(brand.name)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
${alts.length > 1 ? alts.map((l) => `<link rel="alternate" hreflang="${HREFLANG[l]}" href="${esc(urlOf(l))}">\n`).join("") + (alts.includes("en") ? `<link rel="alternate" hreflang="x-default" href="${esc(urlOf("en"))}">\n` : "") : ""}<meta property="og:type" content="${spec.kind === "index" ? "website" : "article"}">
<meta property="og:site_name" content="${esc(brand.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:locale" content="${OG_LOCALE[loc]}">${alts.filter((l) => l !== loc).map((l) => `\n<meta property="og:locale:alternate" content="${OG_LOCALE[l]}">`).join("")}${og ? `
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="${OG_W}">
<meta property="og:image:height" content="${OG_H}">
<meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="twitter:image:alt" content="${esc(title)}">` : iconOk ? `\n<meta property="og:image" content="${esc(site + "icons/icon-512.png")}">` : ""}
<link rel="icon" href="${up}icons/favicon-32.png" sizes="32x32">
<link rel="stylesheet" href="${up}pages.css">
<link rel="stylesheet" href="${rel(me, DIR + "/guides.css")}">${ld}
</head>
<body class="guide">
<a class="skip" href="#main">${esc(w("skip"))}</a>
<div class="wrap wide">
  <header class="top">
    <a class="home" href="${link("index")}"><span class="plate" aria-hidden="true">L</span><span class="brand"><b>${esc(brand.name)}</b><span>${esc(w("all"))}</span></span></a>
  </header>
  <main id="main" tabindex="-1">
    ${banner}
    <div class="card intro">
      <h1>${esc(title)}</h1>
      <p class="lede">${esc(lede)}</p>${status ? `\n      <p class="small">${status}</p>` : ""}
    </div>
    ${blocks.filter(Boolean).join("\n    ")}
  </main>
  <footer class="foot">
    <p class="small">${esc(w("disclaimer"))}</p>${others.length ? `
    <nav aria-label="${esc(w("languages"))}"><ul class="langs">${others.map((l) => `<li><a href="${link(spec.key, l)}" hreflang="${HREFLANG[l]}" lang="${esc(C[l].meta.intl || l)}">${esc(C[l].meta.name || l)}</a></li>`).join("")}</ul></nav>` : ""}
  </footer>
</div>
</body>
</html>
`;
  return { html, units, title, og, cards };
}

/* ---------- Sitemap and robots.txt ---------- */
function sitemap(pages) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Written by scripts/seo-pages.mjs (docs/seo.md): only pages that may be indexed. Empty while config.js seo.publish is off. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${esc(p.url)}</loc>${p.reviewed ? `<lastmod>${p.reviewed}</lastmod>` : ""}</url>\n`).join("")}</urlset>
`;
}
function robots(open, site, siteOpen = false) {
  const head = "# Written by scripts/seo-pages.mjs from www/config.js seo (docs/seo.md). The app itself is never indexed.\n";
  if (!open) return head + "User-agent: *\nDisallow: /\n";
  const base = new URL(site).pathname;
  /* The search pages and what they need to render (their styles, fonts and icon); nothing else. */
  if (siteOpen) return head + `User-agent: *\nDisallow: ${base}\nAllow: ${base}${DIR}/\nAllow: ${base}site/\nAllow: ${base}pages.css\nAllow: ${base}css/brand.css\nAllow: ${base}fonts/\nAllow: ${base}icons/\n\nSitemap: ${site}${DIR}/sitemap.xml\nSitemap: ${site}site/sitemap.xml\n`;
  return head + `User-agent: *\nDisallow: ${base}\nAllow: ${base}${DIR}/\nAllow: ${base}pages.css\nAllow: ${base}fonts/\nAllow: ${base}icons/\n\nSitemap: ${site}${DIR}/sitemap.xml\n`;
}

/* After the launch: everything may be crawled except the private paths; the three sitemaps. Only at the root of a host
   (settings() refuses publish anywhere else). */
export function launchRobots(site) {
  return "# Written by scripts/seo-pages.mjs from www/config.js seo (docs/seo.md, docs/launch.md). Launched: search engines may crawl\n" +
    "# everything except the private paths below (PRIVATE in scripts/seo-pages.mjs). Pages with drafts stay noindex.\nUser-agent: *\n" +
    PRIVATE.map(([p]) => "Disallow: /" + p + "\n").join("") + "Allow: /\n\n" +
    ["sitemap.xml", DIR + "/sitemap.xml", "site/sitemap.xml"].map((f) => "Sitemap: " + site + f + "\n").join("");
}

/* ---------- Styles (on top of pages.css) ---------- */
export const CSS = `/* Search pages (www/guides/). Written by scripts/seo-pages.mjs: edit it there. Loaded after pages.css. */
.guide h1 { overflow-wrap: break-word; hyphens: auto; }
.guide main { margin-bottom: 8px; }
.guide .card h2 { overflow-wrap: break-word; }
.guide .item { display: flex; flex-direction: column; gap: 4px; }
.guide .item + .item { border-top: 1px solid var(--line); padding-top: 10px; }
.guide ul.checklist, .guide ul.rules, .guide ul.links, .guide ul.langs { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
.guide ul.checklist li { position: relative; padding-left: 32px; min-height: 24px; }
.guide ul.checklist li::before { content: ""; position: absolute; left: 0; top: 1px; width: 22px; height: 22px; border: 2px solid var(--ink); border-radius: 6px; box-sizing: border-box; }
.guide .chip { display: inline-block; font-size: 13px; font-weight: 700; line-height: 1.5; padding: 0 8px; border-radius: 999px; border: 1px solid var(--muted); background: var(--paper); color: var(--ink); margin-right: 4px; }
.guide .chip.good { background: var(--green-soft); border-color: var(--green); }
.guide .flag { margin-top: 4px; font-size: 14px; border-left: 4px solid var(--sun); padding: 2px 0 2px 10px; }
.guide dl.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 8px; margin: 0; }
.guide dl.facts div { background: var(--paper); border-radius: 10px; padding: 8px 10px; }
.guide dl.facts dt { font-size: 13px; color: var(--muted); }
.guide dl.facts dd { margin: 0; font-weight: 700; }
.guide ul.links a, .guide ul.langs a { display: inline-block; padding: 2px 0; min-height: 24px; }
.guide ul.langs { flex-direction: row; flex-wrap: wrap; gap: 16px; }
.guide .cta .btn, .guide .card > .btn { align-self: flex-start; }
.guide video { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; border-radius: 10px; background: var(--ink); }
.guide ul.soon { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
.guide footer.foot { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }
@media print { .guide .cta, .guide .skip { display: none; } }
`;

/* ---------- Command line ---------- */
async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const outAt = args.indexOf("--out");
  const out = outAt >= 0 ? path.resolve(args[outAt + 1]) : WWW;
  let r;
  try { r = await build(); } catch (e) { console.error("seo-pages: " + e.message); process.exit(1); }
  const want = r.files;
  const have = new Map();
  /* guides/og/ (the share pictures) is scripts/guide-images.mjs's, checked below */
  const walk = (d) => { if (!fs.existsSync(d) || d === path.join(out, OG_DIR)) return; for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else have.set(path.relative(out, p).split(path.sep).join("/"), fs.readFileSync(p, "utf8")); } };
  walk(path.join(out, DIR));
  for (const f of ["robots.txt", "sitemap.xml", ...PUBLIC_PAGES]) if (fs.existsSync(path.join(out, f))) have.set(f, fs.readFileSync(path.join(out, f), "utf8"));
  /* With --out, a page of the app not copied there is left alone (only the guides and robots.txt are written) */
  if (out !== WWW) for (const f of PUBLIC_PAGES) if (!have.has(f)) want.delete(f);
  const stale = [...want].filter(([f, t]) => have.get(f) !== t).map(([f]) => f);
  const extra = [...have.keys()].filter((f) => !want.has(f));
  const summary = `${r.pages.length} pages (${r.pages.filter((p) => p.indexable).length} indexable; publish ${r.seo.publish ? "on" : "off"}${r.seo.includeDrafts ? ", drafts included" : ""}${r.seo.launched ? "; launched: " + PUBLIC_PAGES.length + " app pages indexable" : ""})`;
  const img = staleImages(r.images, out);
  const imgNote = () => {
    if (img.stale.length) console.error("  share pictures to draw: " + img.stale.slice(0, 10).join(", ") + (img.stale.length > 10 ? ` and ${img.stale.length - 10} more` : ""));
    if (img.extra.length) console.error("  share pictures no page uses: " + img.extra.join(", "));
  };
  if (check) {
    if (!stale.length && !extra.length && !img.stale.length && !img.extra.length) { console.log("Search pages are up to date: " + summary + "."); return; }
    if (stale.length || extra.length) console.error("www/guides/ or www/robots.txt is out of date. Run: npm run seo");
    if (stale.length) console.error("  changed or missing: " + stale.slice(0, 20).join(", ") + (stale.length > 20 ? ` and ${stale.length - 20} more` : ""));
    if (extra.length) console.error("  no longer made: " + extra.join(", "));
    if (img.stale.length || img.extra.length) { console.error("The guides' share pictures are out of date. Run: npm run seo:images"); imgNote(); }
    process.exit(1);
  }
  for (const f of extra) fs.rmSync(path.join(out, f));
  for (const f of stale) { const p = path.join(out, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, want.get(f)); }
  console.log(`Search pages: ${summary}; ${stale.length} files written, ${extra.length} removed.`);
  if (img.stale.length || img.extra.length) { console.error("The guides' share pictures are out of date. Run: npm run seo:images"); imgNote(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
