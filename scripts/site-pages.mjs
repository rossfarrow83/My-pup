#!/usr/bin/env node
/* The public website: a small static "front door" for the product in www/site/ (home, how it works, rescues and
   breeders, pricing, about, questions), built only from the brand, the course's own files and its wording file.
   See docs/site.md.

     node scripts/site-pages.mjs              write www/site/ (the pages, site.css, img/mark.svg, sitemap.xml)
     node scripts/site-pages.mjs --check      exit 1 if any of them is out of date, or the pictures are (CI)
     node scripts/site-pages.mjs --out DIR    write the same files under DIR instead of www/ (tests, previews)
     node scripts/site-pages.mjs --root --out DIR
                                              the launch layout: the site at the root of DIR, the app under DIR/app/
                                              (docs/site.md, "Moving the site to the root")

   Where everything comes from (nothing is written here but structure):
     the name, tagline, colours, fonts and mark   www/brand.json (rebrand: scripts/rebrand.mjs, then npm run site)
     every sentence                               content/en/site.json (reviewed like all content; English only so far)
     every number                                 the course's files, read at build time (FIGURES below); each page
                                                  lists the numbers it shows and the file each one comes from
     prices                                       www/site-settings.json pricing (the launch subscription; the one place
                                                  to change it) and data/partner-plans.json (partner plans), both marked
                                                  on the page as not final; the app's own content/en/prices.json is not
                                                  read: it still holds the earlier one-off passes
     the pre-order button                         www/site-settings.json checkoutUrl: no button while it is empty
     plan and pass names, quoted app wording      content/en/strings*.json (the app's own words)
     lesson and road stop titles, guide titles    lessons.json, road.json, seo.json (topics)
     the screenshots and the share picture        www/site/img/, made by scripts/site-images.mjs (Playwright) from the
                                                  live app; --check fails while the share picture is out of date
   Switches read from www/config.js: flags.payments (the pricing wording), flags.cats and flags.rescue ("Coming soon"),
   flags.partnerPortal (a link to the portal), kickstarterUrl (the Kickstarter and supporters links), and seo.publish
   (indexing, as for the guides: with publish off every page is noindex and the sitemap is empty; with it on, a page
   is indexable only when every item it shows is approved, or with seo.includeDrafts, or seo.siteDrafts for these six
   pages alone: npm run launch -- --index-drafts site, docs/launch.md).
   German and Welsh (docs/sitelangs.md): the same six pages are written to site/de/ and site/cy/ from
   content/de/site.json and content/cy/site.json (drafts), with the course's German and Welsh titles. config.js
   flags.siteLangs (off) decides whether they are public: off, nothing in English links to them, they are noindex,
   out of the sitemap and no hreflang points at them, and the English pages are exactly as before; on, the pages carry
   hreflang alternates (en, de, cy, x-default), follow the English pages' indexing (seo.publish, above) and the footer
   links the languages. A "Draft translation, not yet reviewed" notice stays on a language's pages until
   www/site-settings.json languages.<de|cy>.reviewed is true (with the reviewer's initials and role and the date).
   The pages have no script at all (script-src 'none'), load nothing from another site, and are not in the app's
   offline list (scripts/sw-list.mjs leaves content/<locale>/site.json out; the app never opens them). */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import * as L from "./review/lib.mjs";
import { TOPICS, courseOn, settings } from "./seo-pages.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
export const DIR = "site";

export const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* The pages, in menu order. id is the page's key in links ([text](id)) and in site.json (<id>-title, -desc, -lede). */
export const PAGES = [
  { id: "home", file: "index.html", nav: "nav-home", title: "home-title", desc: "home-desc" },
  { id: "how", file: "how-it-works.html", nav: "nav-how", title: "how-title", desc: "how-desc" },
  { id: "partners", file: "partners.html", nav: "nav-partners", title: "partners-title", desc: "partners-desc" },
  { id: "pricing", file: "pricing.html", nav: "nav-pricing", title: "pricing-title", desc: "pricing-desc" },
  { id: "about", file: "about.html", nav: "nav-about", title: "about-title", desc: "about-desc" },
  { id: "faq", file: "faq.html", nav: "nav-faq", title: "faq-title", desc: "faq-desc" }
];
/* The website's other languages (content/<loc>/site.json; docs/sitelangs.md), their hreflang and Open Graph locale. */
export const LANGS = ["de", "cy"];
const HREFLANG = { en: "en", de: "de", cy: "cy" };
const OG_LOCALE = { en: "en_GB", de: "de_DE", cy: "cy_GB" };
/* The partner plans' names and notes, which the English pages take from the app's own wording (the portal is English
   only), are site.json items in German and Welsh: portal.plan_name.rescue -> plan-name-rescue. */
const siteIdOf = (key) => key.replace(/^portal\./, "").replace(/[._]/g, "-");

/* config.js flags.siteLangs (public or hidden) and the reviewers' marks in www/site-settings.json languages. A language
   is marked reviewed only with who reviewed it (initials and role, as in the content review) and when. */
/* Who must have reviewed a language before its draft notice goes: a native speaker, and for German also the lawyer
   (the pages are advertising copy; legal review list P178). Welsh: P179 asks whether a legal review is needed too. */
export const REVIEW_ROLES = { de: ["native", "legal"], cy: ["native"] };
export function langSettings(config, settingsFile) {
  const on = !!(config && config.flags && config.flags.siteLangs === true);
  const marks = (settingsFile && settingsFile.languages) || {};
  const reviewed = {};
  for (const loc of LANGS) {
    const m = marks[loc] || {};
    reviewed[loc] = m.reviewed === true;
    if (!reviewed[loc]) continue;
    const roles = REVIEW_ROLES[loc] || ["native"];
    if (!(m.reviewer && L.REVIEWER_RX.test(m.reviewer) && roles.every((r) => m.reviewer.includes("(" + r + ")")) && /^\d{4}-\d{2}-\d{2}$/.test(m.reviewedAt || "")))
      throw new Error(`site-pages: site-settings.json languages.${loc}.reviewed is true, but reviewer (initials and role, needing ${roles.map((r) => "(" + r + ")").join(" and ")}, e.g. "AB (native), CD (legal)") or reviewedAt (YYYY-MM-DD) is missing (docs/sitelangs.md)`);
  }
  return { on, reviewed };
}

/* Pages of the app's site the wording may link to ([text](join)), relative to www/. */
const APP_PAGES = { app: "", join: "join.html", privacy: "privacy.html", terms: "terms.html", support: "support.html", verify: "verify.html", apply: "provider-apply.html",
  status: "status.html", security: "security.html", back: "back.html", supporters: "supporters.html", guides: "guides/", portal: "partners/" };

/* The screenshots (scripts/site-images.mjs takes them from the live app): id -> what is on screen. The caption is
   site.json shot-<id>. */
export const SHOTS = ["setup", "day", "card", "debrief", "road", "learn", "test"];
/* The share picture (Open Graph and Twitter), drawn by scripts/site-images.mjs. */
export const OG = { file: "img/og.png", w: 1200, h: 630 };
export const OG_VERSION = 1;   /* bump when scripts/site-images.mjs draws the share picture differently */
export const IMG_MANIFEST = DIR + "/img/manifest.json";
/* What the share picture is drawn from: the brand's colours, mark, display font and tagline (not the name, so a change
   of name needs no new picture), and the screenshot on it. */
export function ogHash(www, brand) {
  const h = crypto.createHash("sha1").update("site-og" + OG_VERSION);
  h.update(JSON.stringify([brand.colours && brand.colours.light, brand.mark, brand.fonts && brand.fonts.display, brand.tagline]));
  const shot = path.join(www, DIR, "img", "day.webp");
  h.update(fs.existsSync(shot) ? fs.readFileSync(shot) : "");
  for (const f of ["fonts/bricolage-grotesque-400-800-latin.woff2"]) h.update(fs.existsSync(path.join(www, f)) ? fs.readFileSync(path.join(www, f)) : "");
  return h.digest("hex").slice(0, 16);
}

/* ---------- The numbers ---------- */
/* Every figure the wording may use ({lessons} ...), read from the course's own files, with the file it comes from. A
   figure that cannot be read stops the build: the site never shows a number the app does not have. */
function figures(www, C, strings, settings) {
  const need = (v, what) => { if (v === undefined || v === null || v === "" || Number.isNaN(v)) throw new Error("site-pages: cannot read " + what); return v; };
  const fromText = (key, rx) => { const s = strings[key]; const m = s && rx.exec(typeof s === "string" ? s : s.other); return m ? Number(m[1]) : NaN; };
  const theory = fs.readFileSync(path.join(www, "js/app/features/test/theory.js"), "utf8");
  const num = (name) => { const m = new RegExp("\\b" + name + " = (\\d+)").exec(theory); return m ? Number(m[1]) : NaN; };
  const P = settings.pricing || {};
  const money = (amount, currency, locale = "en-GB") => new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
  const launch = (k) => (Number.isInteger(P[k]) && P[k] > 0 && P.currency ? money(P[k], P.currency, P.locale || "en-GB") : NaN);
  const free = (C.access.items || []).find((a) => a.id === "free") || { gates: [] };
  const F = {
    lessons: [C.lessons.items.length, "content/en/lessons.json"],
    seconds: [fromText("learn.lessons.twelve_short_lessons_of_about", /about (\d+) seconds/), "content/en/strings.json, learn.lessons.twelve_short_lessons_of_about"],
    stops: [C.road.items.length, "content/en/road.json"],
    days: [C["sim/schedule"].items.length, "content/en/sim/schedule.json"],
    mcTotal: [num("MC_TOTAL"), "js/app/features/test/theory.js, MC_TOTAL"],
    mcPass: [num("MC_PASS"), "js/app/features/test/theory.js, MC_PASS"],
    breeds: [C.breeds.items.length, "content/en/breeds.json"],
    places: [C.places.items.length, "content/en/places.json"],
    price: [launch("monthly"), "www/site-settings.json, pricing.monthly (" + (P.status || "launch pricing") + ")"],
    addon: [launch("secondPerson"), "www/site-settings.json, pricing.secondPerson (" + (P.status || "launch pricing") + ")"],
    freeLessons: [free.gates.filter((g) => /^l\d+$/.test(g)).length, "content/en/access.json, free"]
  };
  for (const [k, [v]] of Object.entries(F)) need(v, k);
  return { F, money };
}

/* ---------- Paths ---------- */
/* Within the output: the site's pages are in site/ (or at the root with --root); the app is at the root (or app/). */
function layout(root) {
  return root ? { pre: "", up: "app/" } : { pre: DIR + "/", up: "../" };
}

/* ---------- Building ---------- */
export async function build(opts = {}) {
  const www = opts.www || WWW;
  const contentDir = opts.content || path.join(www, "content");
  const config = opts.config || L.readConfig(path.join(www, "config.js"));
  const brand = opts.brand || JSON.parse(fs.readFileSync(path.join(www, "brand.json"), "utf8"));
  const root = !!opts.root;
  const { seo, site } = settings(config, brand);
  const { content: C, units } = await L.collect(contentDir, "en");
  const U = new Map(units.map((u) => [u.ref, u]));
  if (!C.site) throw new Error("site-pages: content/en/site.json is missing");
  const strings = {};
  for (const f of fs.readdirSync(path.join(contentDir, "en")).filter((f) => /^strings(-[\w-]+)?\.json$/.test(f)).sort()) Object.assign(strings, JSON.parse(fs.readFileSync(path.join(contentDir, "en", f), "utf8")));
  const settingsFile = opts.settings || JSON.parse(fs.readFileSync(path.join(www, "site-settings.json"), "utf8"));
  const { F, money } = figures(www, C, strings, settingsFile);
  const checkout = typeof settingsFile.checkoutUrl === "string" && /^https:\/\/[^\s"<>]+$/.test(settingsFile.checkoutUrl) ? settingsFile.checkoutUrl : "";
  const plans = JSON.parse(fs.readFileSync(path.join(www, "data/partner-plans.json"), "utf8"));
  const mfFile = path.join(www, IMG_MANIFEST);
  const images = fs.existsSync(mfFile) ? JSON.parse(fs.readFileSync(mfFile, "utf8")) : { shots: {} };
  const { pre, up } = layout(root);
  const base = root ? site : site + DIR + "/";
  const flags = config.flags || {};
  const og = ogHash(www, brand);
  const langs = langSettings(config, settingsFile);
  /* German and Welsh: their wording, the course's titles in that language and the language's name. The numbers are the
     English course's (the same course), their sources without the English status note. */
  const meta = { en: C.meta || { intl: "en-GB", name: "English" } };
  const LU = { en: U };
  const locs = ["en"];
  for (const loc of LANGS) {
    if (!fs.existsSync(path.join(contentDir, loc, "site.json"))) continue;
    const r = await L.collect(contentDir, loc);
    LU[loc] = new Map(r.units.map((u) => [u.ref, u]));
    meta[loc] = r.content.meta || { intl: loc, name: loc };
    locs.push(loc);
  }
  const status = " (" + ((settingsFile.pricing || {}).status || "launch pricing") + ")";
  const Fother = Object.fromEntries(Object.entries(F).map(([k, [v, src]]) => [k, [v, src.split(status).join("")]]));
  const lc = { on: langs.on, reviewed: langs.reviewed, locs, meta, UE: U };

  const render = (page, loc = "en") => renderPage({ page, C, U: LU[loc], strings, F: loc === "en" ? F : Fother, money, plans, images, brand, config, flags, www, loc, lc,
    up: loc === "en" ? up : "../" + up, here: loc === "en" ? "" : "../", base: loc === "en" ? base : base + loc + "/", siteBase: base, seo, checkout });
  const files = new Map(), pages = [], langPages = [];
  const done = [];
  for (const loc of locs) for (const page of PAGES) {
    const r = render(page, loc);
    const approved = r.units.every((u) => u.status === "approved");
    /* The German and Welsh pages follow the English ones' indexing only while config.js flags.siteLangs is on. */
    const indexable = (loc === "en" || langs.on) && seo.publish && (approved || seo.includeDrafts || seo.siteDrafts);
    const dir = loc === "en" ? pre : pre + loc + "/";
    const info = { id: page.id, loc, path: dir + page.file, url: base + (loc === "en" ? "" : loc + "/") + (page.file === "index.html" ? "" : page.file), indexable, approved, units: r.units.map((u) => u.ref), figures: r.figures, title: r.title, links: r.links };
    if (loc !== "en") info.reviewed = langs.reviewed[loc];
    (loc === "en" ? pages : langPages).push(info);
    done.push([info, r.html]);
  }
  /* hreflang and the other languages' Open Graph locales: only with siteLangs on. From an indexable page, only to the
     languages whose page is indexable too (as the guides, scripts/seo-pages.mjs); otherwise to every one. */
  const all = pages.concat(langPages);
  for (const [info, html] of done) {
    let alts = [];
    if (langs.on) {
      const same = locs.map((l) => all.find((x) => x.id === info.id && x.loc === l));
      alts = (info.indexable ? same.filter((x) => x.indexable) : same).map((x) => x.loc);
      if (alts.length < 2) alts = [];
    }
    const url = (l) => all.find((x) => x.id === info.id && x.loc === l).url;
    const links = alts.map((l) => `\n<link rel="alternate" hreflang="${HREFLANG[l]}" href="${esc(url(l))}">`).join("") + (alts.includes("en") ? `\n<link rel="alternate" hreflang="x-default" href="${esc(url("en"))}">` : "");
    const ogAlts = alts.filter((l) => l !== info.loc).map((l) => `\n<meta property="og:locale:alternate" content="${OG_LOCALE[l]}">`).join("");
    files.set(info.path, html.replace("<!--ROBOTS-->", info.indexable ? "index, follow" : "noindex, nofollow").replace("<!--ALTS-->", links).replace("<!--OGALTS-->", ogAlts));
  }
  files.set(pre + "site.css", css(brand, up));
  if (locs.length > 1) files.set(pre + "langs.css", langsCss());
  files.set(pre + "img/mark.svg", markSvg(brand));
  files.set(pre + "sitemap.xml", sitemap(all.filter((p) => p.indexable)));
  const taglineStale = locs.length > 1 && (U.get("site/tagline") || { item: {} }).item.text !== brand.tagline;
  return { files, pages, langPages, langs, taglineStale, seo, site, base, root, og, images };
}

/* The URLs of the pages that may be indexed (scripts/seo-pages.mjs opens robots.txt for them). */
export async function indexed(opts = {}) {
  const r = await build(opts);
  return r.pages.concat(r.langPages).filter((p) => p.indexable).map((p) => p.url);
}

/* The share picture or a screenshot is missing, or the share picture was drawn from other inputs. */
export function staleImages(r, out = WWW) {
  const pre = r.root ? "" : DIR + "/";
  const mf = r.images || {};
  const stale = [];
  if (!mf.og || mf.og.hash !== r.og || !fs.existsSync(path.join(out, pre + OG.file))) stale.push(pre + OG.file);
  for (const id of SHOTS) { const s = (mf.shots || {})[id]; if (!s || !fs.existsSync(path.join(out, pre + s.file))) stale.push(pre + "img/" + id + ".webp"); }
  if (!mf.puppy || !fs.existsSync(path.join(out, pre + mf.puppy.file))) stale.push(pre + "img/puppy.svg");
  return stale;
}

/* ---------- The mark (favicon and logo) ---------- */
function markInner(brand, k = "L") {
  const M = brand.mark, P = M.paths;
  return `<path d="${P.box}" fill="${M.plate}" stroke="${M.outline}" stroke-width="4"/><path d="${k === "P" ? P.passed : P.learner}" fill="${k === "P" ? M.passed : M.learner}" fill-rule="evenodd"/>`;
}
function markSvg(brand) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 5 60 60" width="60" height="60">${markInner(brand)}</svg>\n`;
}

/* ---------- One page ---------- */
function renderPage({ page, C, U, strings, F, money, plans, images, brand, config, flags, www, loc = "en", lc, up, here = "", base, siteBase = base, seo, checkout }) {
  const used = new Map(), usedFigures = new Set(), links = [], sources = [];
  const en = loc === "en";
  /* The tagline: brand.json's in English; in German and Welsh site.json "tagline", while the English item is still
     brand.json's tagline (after a new tagline, until the translations are redone, the English one, marked as English). */
  const taglineOk = !en && (lc.UE.get("site/tagline") || { item: {} }).item.text === brand.tagline;
  const tagline = en || !taglineOk ? brand.tagline : String(U.get("site/tagline") ? U.get("site/tagline").item.text : brand.tagline);
  const tagLang = en || taglineOk ? "" : ' lang="en-GB"';
  const unit = (ref) => { const u = U.get(ref); if (!u) throw new Error(`site-pages: no content item ${ref}${en ? "" : " in " + loc}`); used.set(ref, u); return u; };
  /* The app's own wording (English only: the portal is English); in German and Welsh the site.json item instead. */
  const app = (key) => {
    if (!en) return String(unit("site/" + siteIdOf(key)).item.text).replace(/\{brand\}/g, brand.name);
    const s = strings[key]; if (typeof s !== "string") throw new Error("site-pages: no app wording " + key); return s.replace(/\{brand\}/g, brand.name);
  };
  /* The guides in this language (scripts/seo-pages.mjs writes guides/<loc>/ for the ones fully translated). */
  const guidesIn = en ? "" : fs.existsSync(path.join(www, "guides", loc, "index.html")) ? loc + "/" : null;
  const href = (key) => {
    const p = PAGES.find((x) => x.id === key);
    let h = p ? (p.file === "index.html" ? "./" : p.file) : key in APP_PAGES ? up + APP_PAGES[key] : null;
    if (key === "guides" && !en && guidesIn) h += guidesIn;
    /* [text](en): this page in English (the German and Welsh draft notice) */
    if (key === "en" && !en) h = "../" + (page.file === "index.html" ? "" : page.file);
    if (h === null) throw new Error("site-pages: unknown link target " + key);
    links.push(h); return h;
  };
  /* A wording item: placeholders filled ({brand}, {tagline}, the figures, vars), escaped, [text](page) made links. */
  const w = (id, vars = {}) => fill(unit("site/" + id), vars);
  /* The same item in English, beside the German or Welsh (the draft notice); not counted in this page's approval. */
  const wEn = (id) => { const u = lc.UE.get("site/" + id); if (!u) throw new Error("site-pages: no content item site/" + id); return fill(u, {}); };
  const fill = (u, vars) => {
    const text = String(u.item.text).replace(/\{(\w+)\}/g, (m, k) => {
      if (k === "brand") return brand.name;
      if (k === "tagline") return tagline.replace(/\.$/, "");
      if (k in vars) return vars[k];
      if (k in F) { usedFigures.add(k); return F[k][0]; }
      throw new Error(`site-pages: site.json ${id} has an unknown placeholder {${k}}`);
    });
    /* "P-plate" never breaks after its hyphen (a word joiner, as the app's tie() in core/content.js does). */
    return esc(text).replace(/\[([^\]]+)\]\((\w+)\)/g, (m, t, k) => `<a href="${href(k)}">${t}</a>`).replace(/(^|[^\p{L}])([LPD])-(?=\p{L})/gu, "$1$2-\u2060");
  };
  const plain = (id, vars) => w(id, vars).replace(/<[^>]+>/g, "").replace(/\u2060/g, "");
  const lessonTitle = (n) => { const l = C.lessons.items.find((x) => x.n === n); return esc(unit("lessons/" + l.id).item.title); };
  const soon = `<span class="chip soon">${w("coming-soon")}</span>`;
  const notFinal = `<span class="chip">${w("not-final")}</span>`;
  /* The pre-order or checkout button: only once www/site-settings.json checkoutUrl is set. */
  const preorder = (cls = "") => (checkout ? `<a class="btn${cls}" href="${esc(checkout)}" rel="noopener">${w("preorder")}</a>` : "");
  const btn = (key, text, cls = "") => `<a class="btn${cls}" href="${href(key)}">${text}</a>`;
  const section = (id, heading, body, cls = "") => `<section class="band${cls}" aria-labelledby="${id}"><div class="container">
<h2 id="${id}">${heading}</h2>
${body}
</div></section>`;
  const card = (heading, body, cls = "", level = 3) => `<div class="card${cls}"><h${level}>${heading}</h${level}>${body}</div>`;
  const shot = (id, opts = {}) => {
    const s = (images.shots || {})[id];
    if (!s) return "";
    const cap = w("shot-" + id);
    return `<figure class="shot${opts.cls || ""}"><div class="phone"><img src="${esc(here + s.file)}" width="${s.w}" height="${s.h}" alt="${cap}"${opts.eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></div>${opts.nocap ? "" : `<figcaption aria-hidden="true">${cap}</figcaption>`}</figure>`;
  };
  const kittensOn = courseOn(config, "cat"), rescueOn = courseOn(config, "rescue"), paid = flags.payments === true;
  const guideLink = (t) => `<li><a href="${href("guides")}${esc(t.slug)}.html">${esc(unit("seo/topics/" + t.id).item.title)}</a></li>`;
  const guides = TOPICS.filter((t) => courseOn(config, t.course) && U.has("seo/topics/" + t.id) && (en || (guidesIn !== null && fs.existsSync(path.join(www, "guides", loc, t.slug + ".html")))));
  const qa = (q, a, level = 2) => `<div class="qa"><h${level}>${w(q)}</h${level}><p>${w(a)}</p></div>`;
  const FAQ = [["q-free", paid ? "a-free-on" : "a-free"], ["q-account", "a-account"], ["q-vets", "a-vets"], ["q-cert", "a-cert"], ["q-where", "a-where"], ["q-family", "a-family"],
    ...(kittensOn && rescueOn ? [] : [["q-species", "a-species"]]), ["q-offline", "a-offline"], ["q-apps", "a-apps"], ["q-data", "a-data"], ["q-partner", "a-partner"], ["q-who", "a-who"]];

  const blocks = [];
  let hero;
  const intro = (lede) => `<div class="intro container"><h1>${w(page.title)}</h1><p class="lede">${lede}</p></div>`;

  if (page.id === "home") {
    /* The first screen: the headline and the two buttons beside the app's own puppy (img/puppy.svg, from
       scripts/site-images.mjs) on a warm disc, with the plate as a badge. Decoration only: aria-hidden, no text. */
    const pup = images.puppy;
    const art = pup ? `<div class="hero-art" aria-hidden="true"><div class="disc"></div><img class="pup" src="${esc(here + pup.file)}" width="${pup.w}" height="${pup.h}" alt="" fetchpriority="high" decoding="async"><svg class="badge" viewBox="3 5 60 60" width="96" height="96" focusable="false">${markInner(brand)}</svg></div>` : shot("day", { eager: true, cls: " hero-shot", nocap: true });
    hero = `<div class="hero container">
<div class="hero-text">
<p class="kicker"><svg class="mini" viewBox="3 5 60 60" width="22" height="22" aria-hidden="true" focusable="false">${markInner(brand)}</svg>${w("home-kicker")}</p>
<h1${tagLang}>${esc(tagline)}</h1>
<p class="lede">${w("home-lede")}</p>
<div class="actions">${btn("app", w("cta-try"), " big")}${btn("join", w("cta-waitlist"), " ghost big")}</div>
<p class="small">${w("home-free-note")}</p>
</div>
${art}
</div>`;
    /* Why practise first: three things the app does (the trial, the breed matcher, the test and its certificate). */
    const why = (n, icon) => `<li><span class="why-icon" aria-hidden="true">${icon}</span><div><h3>${w("why" + n + "-title")}</h3><p>${w("why" + n + "-text")}</p></div></li>`;
    const ICONS = {
      paw: `<svg viewBox="0 0 24 24" width="28" height="28" focusable="false"><ellipse cx="6" cy="10" rx="2.2" ry="2.8"/><ellipse cx="10" cy="6" rx="2.2" ry="2.8"/><ellipse cx="14" cy="6" rx="2.2" ry="2.8"/><ellipse cx="18" cy="10" rx="2.2" ry="2.8"/><path d="M12 11.5c3 0 5.5 3.6 5.5 6 0 2-1.6 3-3.2 3-1 0-1.5-.6-2.3-.6s-1.3.6-2.3.6c-1.6 0-3.2-1-3.2-3 0-2.4 2.5-6 5.5-6Z"/></svg>`,
      heart: `<svg viewBox="0 0 24 24" width="28" height="28" focusable="false"><path d="M12 20.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.9c0 5.6-7.5 10-7.5 10Z"/></svg>`,
      plate: `<svg viewBox="3 5 60 60" width="38" height="38" focusable="false">${markInner(brand, "P")}</svg>`   /* the brand's own P-plate: the card is about earning it */
    };
    blocks.push(section("why", w("why-heading"), `<ul class="why">${why(1, ICONS.paw)}${why(2, ICONS.heart)}${why(3, ICONS.plate)}</ul>`, " why-band"));
    blocks.push(section("steps", w("steps-heading"), `<ol class="steps">
<li class="card"><span class="num" aria-hidden="true">1</span><h3>${w("step1-title")}</h3><p>${w("step1-text")}</p></li>
<li class="card"><span class="num" aria-hidden="true">2</span><h3>${w("step2-title")}</h3><p>${w("step2-text")}</p></li>
<li class="card"><span class="num p" aria-hidden="true">3</span><h3>${w("step3-title")}</h3><p>${w("step3-text")}</p></li>
</ol>
<p><a href="${href("how")}">${w("steps-more")}</a></p>`));
    blocks.push(section("game", w("game-heading"), `<p class="lede">${w("game-lede")}</p>
<div class="gallery">${["setup", "day", "card", "debrief"].map((id) => shot(id)).join("")}</div>
<p class="small">${w("game-note")}</p>
<div class="actions">${btn("app", w("cta-try"))}</div>`, " alt"));
    const who = [
      card(w("who-puppy-title"), `<p>${w("who-puppy-text")}</p>`),
      card(w("who-kitten-title") + (kittensOn ? "" : " " + soon), `<p>${w("who-kitten-text")}</p>`, kittensOn ? "" : " muted"),
      card(w("who-rescue-title") + (rescueOn ? "" : " " + soon), `<p>${w("who-rescue-text")}</p>`, rescueOn ? "" : " muted"),
      card(w("who-family-title"), `<p>${w("who-family-text")}</p>`)
    ];
    blocks.push(section("who", w("who-heading"), `<div class="grid four">${who.join("")}</div>`));
    blocks.push(section("more", w("partners-teaser-heading") + " · " + w("pricing-teaser-heading"), `<div class="grid two">
${card(w("partners-teaser-heading"), `<p>${w("partners-teaser")}</p><p><a href="${href("partners")}">${w("partners-teaser-link")}</a></p>`)}
${card(w("pricing-teaser-heading"), `<p>${w(paid ? "pricing-teaser-on" : "pricing-teaser-free")}</p><p><a href="${href("pricing")}">${w("pricing-teaser-link")}</a></p>${checkout ? `<div class="actions">${preorder()}</div>` : ""}`)}
</div>`, " alt visually-hidden-heading"));
    blocks.push(section("guides", w("guides-heading"), `<p class="lede">${w("guides-lede")}</p>
<ul class="links cols">${guides.slice(0, 8).map(guideLink).join("")}</ul>
<p><a href="${href("guides")}">${w("guides-all")}</a></p>`));
    blocks.push(section("trust", w("trust-heading"), `<div class="grid four">
${card(w("trust-review-title"), `<p>${w("trust-review-text")}</p>`)}
${card(w("trust-welfare-title"), `<p>${w("trust-welfare-text")}</p>`)}
${card(w("trust-safety-title"), `<p>${w("trust-safety-text")}</p>`)}
${card(w("trust-privacy-title"), `<p>${w("trust-privacy-text")}</p>`)}
</div>`, " alt"));
    blocks.push(section("faq", w("faq-teaser-heading"), `<div class="faq">${FAQ.slice(0, 4).map(([q, a]) => qa(q, a, 3)).join("")}</div>
<p><a href="${href("faq")}">${w("faq-teaser-link")}</a></p>`));
  } else if (page.id === "how") {
    hero = intro(w("how-lede"));
    blocks.push(section("road", w("road-heading"), `<p>${w("road-text")}</p>
<div class="split"><ol class="road">${C.road.items.map((r) => `<li>${esc(unit("road/" + r.id).item.title)}</li>`).join("")}</ol>${shot("road")}</div>`));
    blocks.push(section("lessons", w("lessons-heading"), `<p>${w("lessons-text")}</p>
<div class="split"><ol class="lessons">${C.lessons.items.map((l) => `<li>${lessonTitle(l.n)}</li>`).join("")}</ol>${shot("learn")}</div>
<p class="flag">${w("health-note")}</p>`, " alt"));
    blocks.push(section("trial", w("trial-heading"), `<p>${w("trial-text")}</p>
<div class="gallery">${["setup", "day", "card", "debrief"].map((id) => shot(id)).join("")}</div>`));
    blocks.push(section("test", w("test-heading"), `<p>${w("test-text")}</p>
<div class="split"><ul class="ticks"><li>${w("test-theory")}</li><li>${w("test-hazards")}</li><li>${w("test-reading")}</li></ul>${shot("test")}</div>`, " alt"));
    blocks.push(section("cert", w("cert-heading"), `<div class="split plates"><div><p>${w("cert-text")}</p><p class="note">${w("cert-note")}</p><p><a href="${href("verify")}">${w("foot-verify")}</a></p></div>
<div class="flip" aria-hidden="true"><svg viewBox="3 5 60 60" width="96" height="96" focusable="false">${markInner(brand, "L")}</svg><span class="arrow">→</span><svg viewBox="3 5 60 60" width="96" height="96" focusable="false">${markInner(brand, "P")}</svg></div></div>`));
    blocks.push(section("match", w("match-heading"), `<p>${w("match-text")}</p><div class="actions">${btn("app", w("cta-try"))}</div>`, " alt"));
  } else if (page.id === "partners") {
    hero = intro(w("partners-lede"));
    blocks.push(section("p-how", w("p-how-heading"), `<ol class="steps">${["p-how-1", "p-how-2", "p-how-3"].map((id, i) => `<li class="card"><span class="num${i === 2 ? " p" : ""}" aria-hidden="true">${i + 1}</span><p>${w(id)}</p></li>`).join("")}</ol>`));
    blocks.push(section("p-see", w("p-see-heading"), `<p>${w("p-see-text")}</p>`, " alt"));
    blocks.push(section("p-checked", w("p-checked-heading"), `<p>${w("p-checked-text")}</p>`));
    const planCards = plans.plans.map((p) => card(esc(app("portal.plan_name." + p.id)), `<p>${esc(app("portal.plan_about." + p.id))}</p>
<dl class="facts"><div><dt>${w("col-price")}</dt><dd>${p.price_per_year ? esc(money(p.price_per_year * 100, plans.currency)) : w("free")}</dd></div><div><dt>${w("col-seats")}</dt><dd>${p.seats}</dd></div><div><dt>${w("col-invites")}</dt><dd>${p.invites_per_year}</dd></div></dl>`));
    blocks.push(section("p-plans", w("p-plans-heading") + " " + notFinal, `<p>${w("p-plans-note")}</p><p class="small">${esc(app("portal.plans_note"))}</p>
<div class="grid three">${planCards.join("")}</div>`, " alt"));
    sources.push(["fig-plans", "data/partner-plans.json"]);
    const portal = flags.partnerPortal === true;
    blocks.push(section("p-start", w("p-start-heading"), `<p>${w(portal ? "p-start-on" : "p-start-text")}</p><div class="actions">${portal ? btn("portal", w("p-portal")) : ""}${btn("support", w("p-contact"), portal ? " ghost" : "")}</div>`));
    blocks.push(section("p-more", w("p-verify-heading") + " · " + w("p-directory-heading"), `<div class="grid two">
${card(w("p-verify-heading"), `<p>${w("p-verify-text")}</p><p><a href="${href("verify")}">${w("foot-verify")}</a></p>`)}
${card(w("p-directory-heading"), `<p>${w("p-directory-text")}</p><p><a href="${href("apply")}">${w("p-directory-link")}</a></p>`)}
</div>`, " alt visually-hidden-heading"));
  } else if (page.id === "pricing") {
    hero = intro(w("pricing-lede"));
    blocks.push(section("now", w("now-heading"), `<p class="big-text">${w(paid ? "now-on" : "now-free")}</p><div class="actions">${btn("app", w("cta-try"))}</div>`));
    /* Launch pricing: www/site-settings.json, the one place it is set. */
    const launchChip = `<span class="chip">${w("launch-pricing")}</span>`;
    const plan = (name, price, per, who) => card(w(name), `<p class="price">${w(price)}<span class="per"> ${w(per)}</span></p><p>${w(who)}</p>`, " pass");
    blocks.push(section("passes", w("passes-heading") + " " + launchChip, `<div class="grid two">${plan("plan-name", "plan-price", "per-month", "plan-who")}${plan("addon-name", "addon-price", "per-month", "addon-who")}</div>
<p><strong>${w("cancel")}</strong></p>
<p class="small">${w("passes-note")}</p>${checkout ? `<div class="actions">${preorder(" big")}</div>` : ""}`, " alt"));
    blocks.push(section("always", w("always-free-heading"), `<ul class="ticks"><li>${w("always-free-start")}</li><li>${w("always-free-safety", { l6: lessonTitle(6), l11: lessonTitle(11) })}</li></ul>
<p>${w("pricing-partners")}</p>`, " alt"));
  } else if (page.id === "about") {
    hero = intro(w("about-lede"));
    blocks.push(section("mission", w("mission-heading"), `<p class="big-text">${w("mission-text")}</p>`));
    blocks.push(section("principles", w("principles-heading"), `<ul class="ticks">${["principle-welfare", "principle-honest", "principle-plain", "principle-privacy"].map((id) => `<li>${w(id)}</li>`).join("")}</ul>`, " alt"));
    /* For Ross: who is behind the product. Left as a marked gap on purpose: no invented team or story (docs/site.md). */
    blocks.push(section("team", w("team-heading"), `<div class="todo" role="note"><strong>${w("todo")}:</strong> ${w("team-todo")}</div>`));
    blocks.push(section("contact", w("contact-heading"), `<p>${w("contact-text")}</p>`, " alt"));
  } else if (page.id === "faq") {
    hero = intro(w("faq-lede"));
    blocks.push(`<div class="band"><div class="container faq">${FAQ.map(([q, a]) => qa(q, a, 2)).join("\n")}</div></div>`);
  }

  /* The numbers on this page and where they come from. */
  const figs = [...usedFigures].filter((k) => k in F);
  if (figs.length || sources.length) blocks.push(`<div class="band tight"><div class="container"><details class="figures"><summary>${w("figures-heading")}</summary><p class="small">${w("figures-text")}</p>
<ul>${figs.map((k) => `<li><strong>${esc(F[k][0])}</strong> ${w("fig-" + k)} <span class="src">(${esc(F[k][1])})</span></li>`).join("")}${sources.map(([id, src]) => `<li>${w(id)} <span class="src">(${esc(src)})</span></li>`).join("")}</ul></details></div></div>`);

  /* Wording every page carries, shown or not, so a page is approved only when its notices and menu are. */
  /* The language links and the draft translation notice: on every German and Welsh page; in English only with siteLangs on. */
  const langsShown = !en || lc.on;
  if (taglineOk) w("tagline");
  const notice = !en && !lc.reviewed[loc];
  for (const id of ["draft-page", "draft-page-more", "foot-disclaimer", ...(langsShown ? ["foot-languages-on", "lang-nav-label"] : ["foot-languages"]), ...(notice ? ["lang-draft", "lang-draft-more"] : []), "figures-heading", "figures-text", "nav-label", "menu", "logo-label", "skip"]) w(id);
  const units = [...used.values()];
  const approved = units.every((u) => u.status === "approved");
  const title = page.id === "home" ? plain("home-title") : plain(page.title) + " – " + brand.name;
  const desc = plain(page.desc);
  const canonical = base + (page.file === "index.html" ? "" : page.file);
  const nav = (cls) => `<nav class="${cls}" aria-label="${w("nav-label")}"><ul>${PAGES.filter((p) => p.id !== "home").map((p) => `<li><a href="${href(p.id)}"${p.id === page.id ? ' aria-current="page"' : ""}>${w(p.nav)}</a></li>`).join("")}</ul></nav>`;
  const kick = typeof config.kickstarterUrl === "string" && /^https:\/\//.test(config.kickstarterUrl);
  const foot = (heading, list) => `<div><h2>${heading}</h2><ul>${list.map(([k, id]) => `<li><a href="${href(k)}">${w(id)}</a></li>`).join("")}</ul></div>`;
  /* Slim, but always there and in words: not launched, wording being checked (the page's own approval decides). */
  const banner = approved ? "" : `<div class="draft" role="note"><div class="container"><strong>${w("draft-page")}</strong> <span>${w("draft-page-more")}</span></div></div>`;
  const ogImage = images.og ? siteBase + OG.file : "";
  /* This page in each language, from here (site/ and site/<loc>/ hold the same files). */
  const langHref = (l) => (l === loc ? "./" : (en ? "" : "../") + (l === "en" ? "" : l + "/")) + (page.file === "index.html" ? "" : page.file);
  const langNav = langsShown ? `\n<nav class="langs" aria-label="${w("lang-nav-label")}"><ul>${lc.locs.map((l) => { const m = lc.meta[l]; const lang = esc(m.intl || l);
    if (l === loc) return `<li><span aria-current="true" lang="${lang}">${esc(m.name || l)}</span></li>`;
    const h = langHref(l); links.push(h); return `<li><a href="${esc(h)}" hreflang="${HREFLANG[l]}" lang="${lang}">${esc(m.name || l)}</a></li>`; }).join("")}</ul></nav>` : "";
  /* German and Welsh until a reviewer marks the language reviewed (site-settings.json languages): in the language and in English. */
  const langDraft = notice ? `\n<div class="langdraft" role="note"><div class="container"><p><strong>${w("lang-draft")}</strong> ${w("lang-draft-more")}</p><p lang="en-GB"><strong>${wEn("lang-draft")}</strong> ${wEn("lang-draft-more")}</p></div></div>` : "";

  const html = `<!DOCTYPE html>
<html lang="${esc(lc && lc.meta[loc] ? lc.meta[loc].intl : "en-GB")}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'none'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'">
<meta name="robots" content="<!--ROBOTS-->">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="${esc(brand.colours.light.paper)}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="${esc(brand.colours.dark.paper)}" media="(prefers-color-scheme: dark)">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${esc(canonical)}"><!--ALTS-->
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(brand.name)}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:locale" content="${OG_LOCALE[loc]}"><!--OGALTS-->${ogImage ? `
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:image:width" content="${OG.w}">
<meta property="og:image:height" content="${OG.h}">
<meta property="og:image:alt" content="${esc(tagline)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${esc(ogImage)}">
<meta name="twitter:image:alt" content="${esc(tagline)}">` : ""}
<link rel="icon" href="${here}img/mark.svg" type="image/svg+xml">
<link rel="icon" href="${up}icons/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="${up}icons/apple-touch-icon.png">
<link rel="stylesheet" href="${up}css/brand.css">
<link rel="stylesheet" href="${here}site.css">${langsShown ? `\n<link rel="stylesheet" href="${here}langs.css">` : ""}
</head>
<body class="site page-${page.id}">
<a class="skip" href="#main">${w("skip")}</a>
<header class="masthead">
<div class="container bar">
<a class="logo" href="${href("home")}" aria-label="${w("logo-label")}"${page.id === "home" ? ' aria-current="page"' : ""}><svg viewBox="3 5 60 60" width="40" height="40" aria-hidden="true" focusable="false">${markInner(brand)}</svg><span>${esc(brand.name)}</span></a>
${nav("nav-wide")}
<a class="btn try" href="${href("app")}">${w("cta-try")}</a>
<details class="nav-narrow"><summary>${w("menu")}</summary>${nav("menu-list")}</details>
</div>
</header>
<main id="main" tabindex="-1">
${banner}${langDraft}
${hero}
${blocks.join("\n")}
</main>
<footer class="foot">
<div class="container">
<div class="foot-brand"><a class="logo" href="${href("home")}"><svg viewBox="3 5 60 60" width="32" height="32" aria-hidden="true" focusable="false">${markInner(brand)}</svg><span>${esc(brand.name)}</span></a><p${tagLang}>${esc(tagline)}</p></div>
<div class="foot-cols">
${foot(w("foot-course"), [["how", "nav-how"], ["pricing", "nav-pricing"], ["guides", "foot-guides"], ["join", "cta-waitlist"], ...(kick ? [["back", "foot-back"], ["supporters", "foot-supporters"]] : [])])}
${foot(w("foot-help"), [["faq", "nav-faq"], ["support", "foot-support"], ["status", "foot-status"], ["verify", "foot-verify"], ["partners", "nav-partners"], ["apply", "foot-apply"]])}
${foot(w("foot-small"), [["privacy", "foot-privacy"], ["terms", "foot-terms"], ["security", "foot-security"], ["about", "nav-about"]])}
</div>
<p class="small">${w("foot-disclaimer")}</p>
<p class="small">${w(langsShown ? "foot-languages-on" : "foot-languages")}</p>${langNav}
</div>
</footer>
</body>
</html>
`;
  return { html, units, title, figures: figs, links };
}

/* ---------- Sitemap ---------- */
function sitemap(pages) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Written by scripts/site-pages.mjs (docs/site.md): only pages that may be indexed. Empty while config.js seo.publish is off. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${esc(p.url)}</loc></url>\n`).join("")}</urlset>
`;
}

/* ---------- Styles ---------- */
/* The brand's colours and fonts come from css/brand.css (written from brand.json); only the mark's own colours are
   written in here, from brand.json too. */
export function css(brand, up) {
  const f = (w, sub) => `${up}fonts/${w}-${sub}.woff2`;
  const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
  const EXT = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF";
  const face = (family, weight, file) => [["latin-ext", EXT], ["latin", LATIN]].map(([s, r]) => `@font-face { font-family: '${family}'; font-style: normal; font-weight: ${weight}; font-display: swap; src: url(${f(file, s)}) format('woff2'); unicode-range: ${r}; }`).join("\n");
  const M = brand.mark;
  return `/* The public website (www/site/). Written by scripts/site-pages.mjs from www/brand.json: edit it there, then run npm run site. */
${face("Atkinson Hyperlegible", 400, "atkinson-hyperlegible-400")}
${face("Atkinson Hyperlegible", 700, "atkinson-hyperlegible-700")}
${face("Bricolage Grotesque", "400 800", "bricolage-grotesque-400-800")}
:root { --plate: ${M.plate}; --plate-line: ${M.outline}; --plate-l: ${M.learner}; --plate-p: ${M.passed}; --radius: 20px;
  --blob: #FBE3A6; --lift: 0 1px 2px rgba(43, 32, 26, 0.05), 0 14px 30px -22px rgba(43, 32, 26, 0.4); }
@media (prefers-color-scheme: dark) { :root { --blob: #E9CF8F; --lift: none; } }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: var(--body); font-size: 1.0625rem; line-height: 1.55; }
img, svg { max-width: 100%; }
img { height: auto; display: block; }
p { margin: 0; }
/* lines short enough to read on a wide screen (a 1920 px window): about 75 characters at most */
:where(main, footer) :is(p, li) { max-width: 75ch; }
a { color: var(--green); text-underline-offset: 3px; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 3px solid var(--ink); outline-offset: 3px; border-radius: 4px; }
h1, h2, h3 { font-family: var(--display); color: var(--ink); text-wrap: balance; overflow-wrap: break-word; margin: 0; }
h1 { font-weight: 800; font-size: clamp(2.25rem, 1.4rem + 4vw, 4rem); line-height: 1.02; letter-spacing: -0.025em; }
h2 { font-weight: 800; font-size: clamp(1.625rem, 1.2rem + 1.8vw, 2.375rem); line-height: 1.1; letter-spacing: -0.015em; }
h3 { font-weight: 700; font-size: 1.1875rem; line-height: 1.2; }
.container { width: 100%; max-width: 1160px; margin: 0 auto; padding: 0 clamp(16px, 4vw, 40px); }
.skip { position: absolute; left: -9999px; top: 8px; z-index: 10; background: var(--surface); color: var(--ink); padding: 10px 14px; border-radius: 10px; }
.skip:focus { left: 8px; }
main:focus { outline: none; }
.small { font-size: 0.875rem; color: var(--muted); }
.lede { color: var(--muted); font-size: clamp(1.0625rem, 1rem + 0.4vw, 1.25rem); max-width: 62ch; }
.big-text { font-size: clamp(1.125rem, 1rem + 0.5vw, 1.375rem); max-width: 60ch; }
.note { font-size: 0.9375rem; color: var(--muted); border-left: 3px solid var(--line); padding-left: 12px; }
.flag { font-size: 0.9375rem; border-left: 4px solid var(--sun); padding: 2px 0 2px 12px; max-width: 70ch; }
.chip { display: inline-block; vertical-align: middle; font-family: var(--body); font-size: 0.8125rem; font-weight: 700; letter-spacing: 0; line-height: 1.6; padding: 0 10px; border-radius: 999px; background: var(--sun); color: #2B201A; }
.chip.soon { background: var(--paper); color: var(--ink); border: 1px solid var(--muted); }
/* Buttons */
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 10px 20px; border-radius: 14px; border: 2px solid var(--green); background: var(--green); color: var(--on-green); font: inherit; font-weight: 700; text-decoration: none; text-align: center; }
.btn:not(.ghost) { box-shadow: 0 2px 0 rgba(43, 32, 26, 0.18); }
.btn:hover { filter: brightness(1.08); }
.btn.ghost { background: transparent; color: var(--ink); border-color: var(--ink); }
.btn.big { min-height: 56px; padding: 12px 26px; font-size: 1.125rem; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
/* Header */
.masthead { background: var(--surface); border-bottom: 1px solid var(--line); }
.bar { display: flex; align-items: center; gap: 16px; min-height: 68px; padding-top: 10px; padding-bottom: 10px; flex-wrap: wrap; }
.logo { display: inline-flex; align-items: center; gap: 10px; color: var(--ink); text-decoration: none; font-family: var(--display); font-weight: 800; font-size: 1.375rem; letter-spacing: -0.02em; }
.logo svg { flex: none; }
.nav-wide { display: none; margin-left: auto; }
.nav-wide ul, .menu-list ul { list-style: none; margin: 0; padding: 0; display: flex; gap: 4px; }
.nav-wide a, .menu-list a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 12px; border-radius: 10px; color: var(--ink); text-decoration: none; font-weight: 700; }
.nav-wide a:hover, .menu-list a:hover { background: var(--paper); }
.nav-wide a[aria-current="page"], .menu-list a[aria-current="page"] { background: var(--green-soft); text-decoration: underline; text-underline-offset: 6px; }
.btn.try { margin-left: auto; min-height: 44px; padding: 8px 16px; }
.nav-narrow { flex-basis: 100%; order: 3; }
.nav-narrow summary { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 14px; border: 2px solid var(--line); border-radius: 10px; cursor: pointer; font-weight: 700; list-style: none; }
.nav-narrow summary::-webkit-details-marker { display: none; }
.nav-narrow summary::before { content: ""; width: 16px; height: 12px; border-top: 2px solid currentColor; border-bottom: 2px solid currentColor; background: linear-gradient(currentColor, currentColor) center / 100% 2px no-repeat; }
.nav-narrow[open] summary { background: var(--paper); }
.menu-list ul { flex-direction: column; padding: 8px 0 4px; }
@media (min-width: 1000px) {
  .nav-wide { display: block; }
  .nav-narrow { display: none; }
  .btn.try { margin-left: 8px; }
}
/* Draft notice: a slim bar under the header, on every page that is not approved */
.draft { background: var(--sun); color: #2B201A; border-bottom: 1px solid rgba(43, 32, 26, 0.25); font-size: 0.875rem; line-height: 1.45; padding: 8px 0; }
.draft strong { font-weight: 700; }
/* Bands */
.band { padding: clamp(40px, 6vw, 80px) 0; }
.band.alt { background: var(--surface); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.band.alt .card, .band.alt .qa { box-shadow: none; }
.band .container > * + * { margin-top: 20px; }
.band.visually-hidden-heading h2:first-child { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
.band.visually-hidden-heading .container > h2 + * { margin-top: 0; }
.intro { padding-top: clamp(32px, 6vw, 72px); padding-bottom: 8px; }
.intro .lede { margin-top: 16px; }
/* Hero: the words and buttons beside the app's own puppy on a warm disc, the plate as a badge (above them on a phone) */
.hero { display: grid; gap: 20px; padding-top: clamp(20px, 5vw, 64px); padding-bottom: clamp(32px, 5vw, 72px); align-items: center; }
.hero-text > * + * { margin-top: 18px; }
.kicker { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; color: var(--muted); }
.hero-shot { justify-self: center; width: min(320px, 82vw); }
.hero-art { position: relative; justify-self: center; width: min(250px, 66vw); aspect-ratio: 1 / 0.8; order: -1; }
.hero-art .disc { position: absolute; left: 6%; right: 6%; top: 0; aspect-ratio: 1; border-radius: 50%; background: var(--blob); }
.hero-art .pup { position: absolute; left: 0; bottom: 0; width: 100%; height: auto; }
.hero-art .badge { position: absolute; left: 0; top: 2%; width: 26%; height: auto; transform: rotate(-9deg); filter: drop-shadow(0 6px 10px rgba(43, 32, 26, 0.22)); }
@media (min-width: 900px) {
  .hero { grid-template-columns: 1.1fr 0.9fr; gap: 40px; }
  .hero-art { order: 0; width: min(500px, 100%); }
}
/* Phones and screenshots */
.shot { margin: 0; display: flex; flex-direction: column; gap: 10px; }
.phone { border: 8px solid var(--plate-line); border-radius: 28px; overflow: hidden; background: var(--plate-line); box-shadow: 0 18px 40px -24px rgba(0, 0, 0, 0.55); }
.phone img { width: 100%; }
.shot figcaption { font-size: 0.9375rem; color: var(--muted); }
.gallery { display: grid; gap: 20px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (min-width: 900px) { .gallery { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 28px; } }
.split { display: grid; gap: 28px; align-items: start; }
.split > .shot { width: min(280px, 100%); justify-self: center; }
@media (min-width: 800px) { .split { grid-template-columns: 1fr 280px; } }
/* computers: a larger screenshot, the words beside its middle rather than a gap under them */
@media (min-width: 1200px) {
  .split { grid-template-columns: minmax(0, 1fr) 340px; column-gap: 64px; align-items: center; }
  .split > .shot { width: 340px; }
}
/* Cards and grids */
.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px; display: flex; flex-direction: column; gap: 10px; box-shadow: var(--lift); }
/* Why practise first */
ul.why { list-style: none; margin: 0; padding: 0; display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); }
ul.why li { display: flex; gap: 16px; align-items: flex-start; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px; box-shadow: var(--lift); }
ul.why h3 { margin-bottom: 6px; }
.why-icon { flex: none; width: 52px; height: 52px; border-radius: 16px; display: grid; place-items: center; background: var(--red-soft); color: var(--red); }
.why-icon svg { fill: currentColor; }
ul.why li:nth-child(2) .why-icon { background: var(--green-soft); color: var(--green); }
ul.why li:nth-child(3) .why-icon { background: var(--blob); color: #2B201A; }
.band.why-band { padding-top: 8px; }
.band.alt .card { background: var(--paper); }
.card.muted h3 { color: var(--muted); }
.grid { display: grid; gap: 16px; }
.grid.two { grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); }
.grid.three { grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }
.grid.four { grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); }
ol.steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }
.num { width: 48px; height: 48px; display: grid; place-items: center; background: var(--plate); border: 3px solid var(--plate-line); border-radius: 12px; font-family: var(--display); font-weight: 800; font-size: 1.625rem; line-height: 1; color: var(--plate-l); }
.num.p { color: var(--plate-p); }
dl.facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
dl.facts div { background: var(--paper); border-radius: 10px; padding: 8px 10px; }
.band.alt dl.facts div { background: var(--surface); }
dl.facts dt { font-size: 0.8125rem; color: var(--muted); }
dl.facts dd { margin: 0; font-weight: 700; }
.price { font-family: var(--display); font-weight: 800; font-size: 2.5rem; line-height: 1; }
.price .per { font-family: var(--body); font-weight: 400; font-size: 1rem; color: var(--muted); letter-spacing: 0; }
/* Lists */
ol.road, ol.lessons { margin: 0; padding-left: 1.6em; display: grid; gap: 8px; font-weight: 700; }
ol.lessons { grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); column-gap: 28px; }
ul.ticks { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; max-width: 70ch; }
ul.ticks li { position: relative; padding-left: 34px; }
ul.ticks li::before { content: ""; position: absolute; left: 0; top: 2px; width: 22px; height: 22px; border-radius: 6px; background: var(--green-soft); border: 2px solid var(--green); }
ul.ticks li::after { content: ""; position: absolute; left: 8px; top: 6px; width: 6px; height: 11px; border: solid var(--green); border-width: 0 3px 3px 0; transform: rotate(45deg); }
ul.links { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
ul.links.cols { grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); }
ul.links a { display: inline-block; padding: 4px 0; font-weight: 700; }
/* P-plate */
.flip { display: flex; align-items: center; gap: 16px; justify-content: center; }
.flip .arrow { font-size: 2rem; color: var(--muted); }
/* Questions */
.faq { display: grid; gap: 16px; }
.qa { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px; box-shadow: var(--lift); }
.band.alt .qa { background: var(--paper); }
.qa h2, .qa h3 { font-size: 1.25rem; font-weight: 700; letter-spacing: 0; margin-bottom: 8px; }
.page-faq .qa { max-width: 860px; }
/* Gaps for the owner */
.todo { border: 2px dashed var(--muted); border-radius: 12px; padding: 16px; max-width: 70ch; }
/* Where the numbers come from */
.band.tight { padding: 24px 0; }
details.figures summary { cursor: pointer; font-weight: 700; min-height: 44px; display: inline-flex; align-items: center; gap: 10px; list-style: none; }
details.figures summary::-webkit-details-marker { display: none; }
details.figures summary::before { content: ""; width: 8px; height: 8px; border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(-45deg); }
details.figures[open] summary::before { transform: rotate(45deg); }
details.figures ul { margin: 8px 0 0; padding-left: 20px; display: grid; gap: 4px; }
details.figures .src { color: var(--muted); font-size: 0.875rem; overflow-wrap: anywhere; }
/* Footer */
.foot { background: var(--surface); border-top: 1px solid var(--line); padding: 40px 0 48px; }
.foot .container > * + * { margin-top: 16px; }
.foot-brand p { color: var(--muted); margin-top: 6px; }
.foot-cols { display: grid; gap: 24px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); padding-bottom: 8px; }
.foot h2 { font-size: 1rem; font-weight: 700; letter-spacing: 0; margin-bottom: 6px; }
.foot ul { list-style: none; margin: 0; padding: 0; }
.foot li a { display: inline-block; padding: 6px 0; min-height: 24px; }
@media (prefers-reduced-motion: no-preference) {
  .btn, .nav-wide a, .menu-list a { transition: background-color 0.15s ease, filter 0.15s ease; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }
}
@media (forced-colors: active) {
  .btn, .card, .qa, .chip { border: 1px solid CanvasText; }
}
@media print {
  .masthead nav, .nav-narrow, .btn.try, .skip { display: none; }
}
`;
}

/* The German and Welsh pages' own styles (and the English pages' language links once siteLangs is on), apart from
   site.css so that the English pages are unchanged while the languages are hidden (docs/sitelangs.md). */
export function langsCss() {
  return `/* The website's German and Welsh pages (www/site/de/, www/site/cy/) and its language links. Written by scripts/site-pages.mjs: edit it there, then run npm run site. */
/* Draft translation notice: in the page's language, then in English, until a reviewer marks the language reviewed */
.langdraft { background: var(--surface); border-bottom: 1px solid var(--line); padding: 12px 0; font-size: 0.9375rem; line-height: 1.45; }
.langdraft .container > p { border-left: 6px solid var(--sun); padding-left: 12px; }
.langdraft .container > p + p { margin-top: 6px; color: var(--muted); }
.langdraft a { color: var(--green); }
/* Language links in the footer */
.foot .langs ul { display: flex; flex-wrap: wrap; gap: 4px 20px; }
.foot .langs a, .foot .langs span { display: inline-block; padding: 6px 0; min-height: 24px; }
.foot .langs span[aria-current] { font-weight: 700; }
/* Long German and Welsh words break at a hyphen rather than run out of a narrow screen */
:lang(de) :is(h1, h2, h3, p, li, dt, dd, summary, .btn), :lang(cy) :is(h1, h2, h3, p, li, dt, dd, summary, .btn) { hyphens: auto; overflow-wrap: break-word; }
`;
}

/* ---------- Command line ---------- */
async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const root = args.includes("--root");
  const outAt = args.indexOf("--out");
  if (root && outAt < 0) { console.error("site-pages: --root needs --out DIR (the launch layout is written to a separate folder, never over www/)"); process.exit(2); }
  const out = outAt >= 0 ? path.resolve(args[outAt + 1]) : WWW;
  let r;
  try { r = await build({ root }); } catch (e) { console.error(e.message.startsWith("site-pages") ? e.message : "site-pages: " + e.message); process.exit(1); }
  const pre = root ? "" : DIR + "/";
  const have = new Map();
  /* img/ holds the pictures (scripts/site-images.mjs) and mark.svg (written here): only mark.svg is compared */
  const dir = path.join(out, DIR);
  if (!root && fs.existsSync(dir)) for (const f of fs.readdirSync(dir, { recursive: true }).map(String)) {
    const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) continue;
    const rel = DIR + "/" + f.split(path.sep).join("/");
    if (rel.startsWith(DIR + "/img/") && rel !== DIR + "/img/mark.svg") continue;
    have.set(rel, fs.readFileSync(p, "utf8"));
  }
  if (root) for (const f of r.files.keys()) { const p = path.join(out, f); if (fs.existsSync(p)) have.set(f, fs.readFileSync(p, "utf8")); }
  const stale = [...r.files].filter(([f, t]) => have.get(f) !== t).map(([f]) => f);
  const extra = [...have.keys()].filter((f) => !r.files.has(f));
  const img = root ? [] : staleImages(r, out);
  const summary = `${r.pages.length} pages (${r.pages.filter((p) => p.indexable).length} indexable; publish ${r.seo.publish ? "on" : "off"})`;
  const other = [...new Set(r.langPages.map((p) => p.loc))];
  const langLine = other.length ? `; ${other.join(" and ")}: ${r.langPages.length} pages, ${r.langs.on ? r.langPages.filter((p) => p.indexable).length + " indexable (siteLangs on)" : "hidden (siteLangs off)"}${other.filter((l) => !r.langs.reviewed[l]).length ? ", draft notice on " + other.filter((l) => !r.langs.reviewed[l]).join(" and ") : ""}` : "";
  if (r.taglineStale) console.error("site-pages: brand.json's tagline is not content/en/site.json \"tagline\": the German and Welsh pages show the English tagline until site.json tagline is updated in en, de and cy (docs/sitelangs.md).");
  if (check) {
    if (!stale.length && !extra.length && !img.length) { console.log("Website pages are up to date: " + summary + langLine + "."); return; }
    if (stale.length || extra.length) console.error("www/site/ is out of date. Run: npm run site");
    if (stale.length) console.error("  changed or missing: " + stale.join(", "));
    if (extra.length) console.error("  no longer made: " + extra.join(", "));
    if (img.length) console.error("The website's pictures are missing or out of date. Run: npm run site:images\n  " + img.join(", "));
    process.exit(1);
  }
  for (const f of extra) fs.rmSync(path.join(out, f));
  for (const f of stale) { const p = path.join(out, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, r.files.get(f)); }
  if (root) {
    /* The pictures go with the pages. */
    const from = path.join(WWW, DIR, "img"), to = path.join(out, "img");
    if (fs.existsSync(from)) for (const f of fs.readdirSync(from)) if (f !== "mark.svg") fs.copyFileSync(path.join(from, f), path.join(to, f));
  }
  console.log(`Website pages${root ? " (at the root of " + path.relative(process.cwd(), out) + ", the app under app/)" : ""}: ${summary}; ${stale.length} files written, ${extra.length} removed${langLine}.`);
  if (img.length) console.error("The website's pictures are missing or out of date. Run: npm run site:images\n  " + img.join(", "));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
