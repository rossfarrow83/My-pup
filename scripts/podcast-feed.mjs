#!/usr/bin/env node
/* The podcast's RSS feed (docs/podcasts.md), from approved episodes only.

     node scripts/podcast-feed.mjs           write www/podcast/feed.xml and www/podcast/chapters/<id>.json, or remove
                                             them when the feed is not published (npm run podcast:feed)
     node scripts/podcast-feed.mjs --check   CI: fail if an approved episode is not ready or its files are missing, if the
                                             feed is not valid, or if the files on disk are not exactly what this
                                             script would write (a feed that is out of date, or there while unpublished)

   Published only when www/config.js has flags.podcasts and podcastFeed both true. Until then no feed file exists (the
   check still builds the feed in memory and validates it, so it is ready the day it is switched on).

   The feed: RSS 2.0 with the iTunes tags Apple Podcasts reads and the Podcasting 2.0 tags (podcast:guid,
   podcast:transcript, podcast:chapters with a JSON chapters file, podcast:person). Nothing in it changes unless the
   content does: no build date, so "current" is a plain comparison.

   Options (for the tests): --content FILE (default www/content/en/podcasts.json), --www DIR (default www), --out DIR
   (default <www>/podcast), --config FILE (default <www>/config.js), --publish (as if both switches were on). */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/* The episode rules are the app's own (features/podcasts/model.js), loaded from its source text as the review tools
   load the review plan. */
export async function loadModel(www = path.join(ROOT, "www")) {
  const src = fs.readFileSync(path.join(www, "js/app/features/podcasts/model.js"), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
}

/* Apple's category for the show. An assumption to confirm against Apple's current list before submitting. */
export const CATEGORY = ["Kids & Family", "Pets & Animals"];

const xmlEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
/* Text that is valid in XML 1.0: control characters other than tab and newline are dropped. */
const clean = (s) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const abs = (site, u) => (/^https:\/\//i.test(u) ? u : site + String(u).replace(/^\.?\//, ""));

/* UUIDv5 (RFC 4122) of the feed address without its scheme and trailing slashes, in the Podcasting 2.0 namespace. */
export function podcastGuid(feedUrl) {
  const ns = Buffer.from("ead4c236bf5858c6a2c6a6b28d128cb6", "hex");
  const name = String(feedUrl).replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/+$/, "");
  const h = crypto.createHash("sha1").update(Buffer.concat([ns, Buffer.from(name, "utf8")])).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export function readConfig(file) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), ctx, { filename: file, timeout: 1000 });
  return ctx.window.TR_CONFIG || {};
}
export const published = (cfg) => !!(cfg && cfg.flags && cfg.flags.podcasts === true && cfg.podcastFeed === true);

/* The episodes that go in the feed, and the reasons any approved one cannot (missing fields or files). */
export function feedEpisodes(M, items, www) {
  const errors = [], out = [];
  for (const x of Array.isArray(items) ? items : []) {
    if (!x || x.status !== "approved") continue;
    const why = M.problems(x);
    const local = (u) => !/^https:\/\//i.test(u);
    for (const [what, u] of [["audio file", x.audio && x.audio.src], ["transcript", x.transcript]]) {
      if (typeof u === "string" && M.okSrc(u) && local(u) && !fs.existsSync(path.join(www, u))) why.push(`its ${what} ${u} is not in www/`);
    }
    if (x.audio && M.okSrc(x.audio.src) && !local(x.audio.src) && !x.audio.bytes) why.push("audio.bytes is needed for an audio file on another server (the feed must give its size)");
    if (why.length) { errors.push(`episode "${x.id}" is approved but cannot be published: ${why.join("; ")}`); continue; }
    out.push(x);
  }
  out.sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : String(a.id).localeCompare(String(b.id))));
  return { episodes: out, errors };
}

export function buildFeed({ M, episodes, strings, brand, meta, www, ownerEmail = "" }) {
  const warnings = [];
  const site = String(brand.siteUrl || "").replace(/\/?$/, "/");
  const feedUrl = site + "podcast/feed.xml";
  const S = (k, v = {}) => fill(strings["podcasts." + k] || "", Object.assign({ brand: brand.name }, v));
  const cover = fs.existsSync(path.join(www, "icons/podcast-cover.png")) ? "icons/podcast-cover.png" : "icons/icon-1024.png";
  if (cover !== "icons/podcast-cover.png") warnings.push("no www/icons/podcast-cover.png: the feed uses icons/icon-1024.png, but Apple Podcasts asks for square artwork of 1400 to 3000 px");
  if (!ownerEmail) warnings.push("config.js podcastOwnerEmail is empty: Apple Podcasts asks for an owner email (itunes:owner) when you submit the feed");
  const lang = String(meta.intl || meta.id || "en").toLowerCase();
  const chapters = {};
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0" xmlns:atom="http://www.w3.org/2005/Atom">');
  L.push("<channel>");
  L.push(`<title>${xmlEsc(clean(S("show_title")))}</title>`);
  L.push(`<link>${xmlEsc(site)}</link>`);
  L.push(`<atom:link href="${xmlEsc(feedUrl)}" rel="self" type="application/rss+xml"/>`);
  L.push(`<description>${xmlEsc(clean(S("show_description")))}</description>`);
  L.push(`<language>${xmlEsc(lang)}</language>`);
  L.push(`<podcast:guid>${podcastGuid(feedUrl)}</podcast:guid>`);
  L.push(`<itunes:author>${xmlEsc(clean(brand.name))}</itunes:author>`);
  L.push(`<itunes:image href="${xmlEsc(site + cover)}"/>`);
  L.push(`<itunes:category text="${xmlEsc(CATEGORY[0])}"><itunes:category text="${xmlEsc(CATEGORY[1])}"/></itunes:category>`);
  L.push("<itunes:explicit>false</itunes:explicit>");
  L.push("<itunes:type>episodic</itunes:type>");
  if (ownerEmail) L.push(`<itunes:owner><itunes:name>${xmlEsc(clean(brand.name))}</itunes:name><itunes:email>${xmlEsc(ownerEmail)}</itunes:email></itunes:owner>`);
  if (episodes[0]) L.push(`<pubDate>${new Date(episodes[0].published + "T00:00:00Z").toUTCString()}</pubDate>`);
  for (const x of episodes) {
    const bytes = x.audio.bytes || fs.statSync(path.join(www, x.audio.src)).size;
    const vtt = M.isVtt(x.transcript);
    const who = x.guests.map((p) => `${p.name}, ${p.role}. ${S("declared", { conflicts: /^none$/i.test(String(p.conflicts).trim()) ? S("no_conflicts") : p.conflicts })}`);
    const desc = [x.summary, "", S("guests") + ":", ...who, "", S("transcript") + ": " + abs(site, x.transcript)].join("\n");
    L.push("<item>");
    L.push(`<title>${xmlEsc(clean(x.title))}</title>`);
    L.push(`<description>${xmlEsc(clean(desc))}</description>`);
    L.push(`<link>${xmlEsc(site + "#episode=" + x.id)}</link>`);
    L.push(`<guid isPermaLink="false">${xmlEsc("trialrun-podcast-" + x.id)}</guid>`);
    L.push(`<pubDate>${new Date(x.published + "T00:00:00Z").toUTCString()}</pubDate>`);
    L.push(`<enclosure url="${xmlEsc(abs(site, x.audio.src))}" length="${bytes}" type="${xmlEsc(x.audio.type)}"/>`);
    L.push(`<itunes:duration>${Math.round(x.duration)}</itunes:duration>`);
    L.push("<itunes:episodeType>full</itunes:episodeType>");
    if (x.number) L.push(`<itunes:episode>${x.number}</itunes:episode>`);
    L.push("<itunes:explicit>false</itunes:explicit>");
    L.push(`<podcast:transcript url="${xmlEsc(abs(site, x.transcript))}" type="${vtt ? "text/vtt" : "text/plain"}" language="${xmlEsc(x.lang || "en")}"${vtt ? ' rel="captions"' : ""}/>`);
    if ((x.chapters || []).length) {
      L.push(`<podcast:chapters url="${xmlEsc(site + "podcast/chapters/" + x.id + ".json")}" type="application/json+chapters"/>`);
      chapters[x.id] = JSON.stringify({ version: "1.2.0", chapters: x.chapters.map((c) => ({ startTime: +c.t, title: c.title })) }, null, 2) + "\n";
    }
    for (const p of x.guests) L.push(`<podcast:person role="${p.kind === "host" ? "host" : "guest"}">${xmlEsc(clean(p.name))}</podcast:person>`);
    L.push("</item>");
  }
  L.push("</channel>");
  L.push("</rss>");
  return { xml: L.join("\n") + "\n", chapters, warnings, feedUrl };
}

/* ---------- Validation ---------- */
/* A small, strict XML reader: well-formedness (one root, matched tags, quoted attributes, no duplicate attributes,
   only the five named entities and character references, no stray & or <). Returns { root, errors }; nodes are
   { name, attrs, children, text }. */
export function parseXml(xml) {
  const errors = [], stack = [], root = { name: "#doc", attrs: {}, children: [], text: "" };
  let i = 0, top = null;
  const cur = () => stack[stack.length - 1] || root;
  const ent = (s, where) => s.replace(/&([^;\s]*);?/g, (m, n) => {
    if (!m.endsWith(";")) { errors.push(`a bare & in ${where}`); return m; }
    if (n === "amp") return "&"; if (n === "lt") return "<"; if (n === "gt") return ">"; if (n === "quot") return '"'; if (n === "apos") return "'";
    const c = /^#x([0-9a-f]+)$/i.exec(n) ? parseInt(n.slice(2), 16) : /^#(\d+)$/.exec(n) ? +n.slice(1) : NaN;
    if (isNaN(c)) { errors.push(`unknown entity &${n}; in ${where}`); return m; }
    return String.fromCodePoint(c);
  });
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) errors.push("the feed must start with the XML declaration (UTF-8)");
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const text = xml.slice(i, lt < 0 ? xml.length : lt);
    if (text.trim()) { if (!stack.length) errors.push("text outside the root element"); else cur().text += ent(text, "<" + cur().name + ">"); }
    if (lt < 0) break;
    if (xml.startsWith("<?", lt)) { const e = xml.indexOf("?>", lt); if (e < 0) { errors.push("an unclosed <?"); break; } i = e + 2; continue; }
    if (xml.startsWith("<!--", lt)) { const e = xml.indexOf("-->", lt); if (e < 0) { errors.push("an unclosed comment"); break; } i = e + 3; continue; }
    if (xml.startsWith("<![CDATA[", lt)) { const e = xml.indexOf("]]>", lt); if (e < 0) { errors.push("an unclosed CDATA section"); break; } cur().text += xml.slice(lt + 9, e); i = e + 3; continue; }
    if (xml.startsWith("<!", lt)) { errors.push("a DOCTYPE or declaration (not allowed in a feed)"); break; }
    const gt = xml.indexOf(">", lt);
    if (gt < 0) { errors.push("an unclosed tag"); break; }
    const tag = xml.slice(lt + 1, gt);
    i = gt + 1;
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim(), open = stack.pop();
      if (!open || open.name !== name) { errors.push(`</${name}> does not close <${open ? open.name : "nothing"}>`); break; }
      continue;
    }
    const self = tag.endsWith("/"), body = self ? tag.slice(0, -1) : tag;
    const m = /^([A-Za-z_][\w.:-]*)([\s\S]*)$/.exec(body);
    if (!m) { errors.push(`a bad tag <${tag.slice(0, 30)}>`); break; }
    const node = { name: m[1], attrs: {}, children: [], text: "" };
    const rest = m[2].replace(/\s+([A-Za-z_][\w.:-]*)\s*=\s*("([^"<]*)"|'([^'<]*)')/g, (all, k, q, a, b) => {
      if (k in node.attrs) errors.push(`<${node.name}> has ${k} twice`);
      node.attrs[k] = ent(a != null ? a : b, `<${node.name} ${k}>`); return "";
    });
    if (rest.trim()) errors.push(`<${node.name}> has a badly written attribute: ${rest.trim().slice(0, 40)}`);
    if (!stack.length) { if (top) errors.push("more than one root element"); top = node; }
    cur().children.push(node);
    if (!self) stack.push(node);
  }
  if (stack.length) errors.push(`<${stack[stack.length - 1].name}> is never closed`);
  if (!top) errors.push("no root element");
  return { root: top, errors };
}
const kids = (n, name) => (n ? n.children.filter((c) => c.name === name) : []);
const kid = (n, name) => kids(n, name)[0] || null;
const rfc822 = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} (GMT|[+-]\d{4})$/;

/* Errors that make the feed invalid as a podcast RSS 2.0 feed (with the iTunes and Podcasting 2.0 tags it uses). */
export function validateFeed(xml) {
  const { root, errors } = parseXml(xml);
  if (errors.length) return errors;
  const e = [];
  if (root.name !== "rss" || root.attrs.version !== "2.0") e.push('the root must be <rss version="2.0">');
  const NS = { itunes: "http://www.itunes.com/dtds/podcast-1.0.dtd", podcast: "https://podcastindex.org/namespace/1.0", atom: "http://www.w3.org/2005/Atom" };
  const used = new Set(); const walk = (n) => { for (const k of [n.name, ...Object.keys(n.attrs)]) if (k.includes(":") && !k.startsWith("xmlns:")) used.add(k.split(":")[0]); n.children.forEach(walk); }; walk(root);
  for (const p of used) if (root.attrs["xmlns:" + p] !== NS[p]) e.push(`the ${p}: prefix is used but not declared as ${NS[p] || "a known namespace"}`);
  const ch = kids(root, "channel");
  if (ch.length !== 1) return e.concat("the feed needs exactly one <channel>");
  const c = ch[0];
  for (const n of ["title", "link", "description", "language"]) if (!kid(c, n) || !kid(c, n).text.trim()) e.push(`<channel> needs <${n}>`);
  if (kid(c, "link") && !/^https:\/\//.test(kid(c, "link").text)) e.push("<link> must be an https address");
  const self = kids(c, "atom:link").find((n) => n.attrs.rel === "self");
  if (!self || !/^https:\/\//.test(self.attrs.href || "")) e.push('<channel> needs <atom:link rel="self"> with the feed\'s https address');
  const img = kid(c, "itunes:image");
  if (!img || !/^https:\/\/.+\.(png|jpe?g)$/i.test(img.attrs.href || "")) e.push("<channel> needs <itunes:image href> (a .png or .jpg over https)");
  if (!kid(c, "itunes:category") || !kid(c, "itunes:category").attrs.text) e.push("<channel> needs <itunes:category text>");
  for (const n of [c, ...kids(c, "item")]) { const x = kid(n, "itunes:explicit"); if (x && !["true", "false"].includes(x.text)) e.push("<itunes:explicit> must be true or false"); }
  if (!kid(c, "itunes:explicit")) e.push("<channel> needs <itunes:explicit>");
  const g = kid(c, "podcast:guid");
  if (g && !/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(g.text)) e.push("<podcast:guid> must be a UUIDv5");
  const pd = kid(c, "pubDate"); if (pd && !rfc822.test(pd.text)) e.push("the channel's <pubDate> is not an RFC 822 date");
  const guids = new Set();
  kids(c, "item").forEach((it, k) => {
    const at = `item ${k + 1}`;
    if (!kid(it, "title") || !kid(it, "title").text.trim()) e.push(`${at} needs a <title>`);
    if (!kid(it, "description") || !kid(it, "description").text.trim()) e.push(`${at} needs a <description>`);
    const gu = kid(it, "guid");
    if (!gu || !gu.text.trim()) e.push(`${at} needs a <guid>`); else { if (guids.has(gu.text)) e.push(`${at}: guid ${gu.text} is used twice`); guids.add(gu.text); }
    const p = kid(it, "pubDate"); if (!p || !rfc822.test(p.text)) e.push(`${at} needs an RFC 822 <pubDate>`);
    const en = kids(it, "enclosure");
    if (en.length !== 1) e.push(`${at} needs exactly one <enclosure>`);
    else {
      if (!/^https:\/\//.test(en[0].attrs.url || "")) e.push(`${at}: the enclosure url must be https`);
      if (!/^[1-9]\d*$/.test(en[0].attrs.length || "")) e.push(`${at}: the enclosure length must be the file's size in bytes`);
      if (!/^audio\//.test(en[0].attrs.type || "")) e.push(`${at}: the enclosure type must be audio/...`);
    }
    const d = kid(it, "itunes:duration"); if (!d || !/^\d+$/.test(d.text)) e.push(`${at} needs <itunes:duration> in seconds`);
    const tr = kids(it, "podcast:transcript");
    if (!tr.length) e.push(`${at} needs a <podcast:transcript> (every episode has one)`);
    for (const x of tr) { if (!/^https:\/\//.test(x.attrs.url || "") || !["text/vtt", "text/plain", "application/x-subrip", "text/html", "application/json"].includes(x.attrs.type)) e.push(`${at}: <podcast:transcript> needs an https url and a transcript type`); }
    for (const x of kids(it, "podcast:chapters")) if (!/^https:\/\//.test(x.attrs.url || "") || x.attrs.type !== "application/json+chapters") e.push(`${at}: <podcast:chapters> needs an https url and type application/json+chapters`);
  });
  return e;
}
export function validateChapters(json) {
  let o; try { o = JSON.parse(json); } catch (x) { return ["not JSON"]; }
  const e = [];
  if (typeof o.version !== "string") e.push("no version");
  if (!Array.isArray(o.chapters) || !o.chapters.length) e.push("no chapters");
  else o.chapters.forEach((c, i) => { if (!(c.startTime >= 0) || typeof c.title !== "string" || !c.title || (i && !(c.startTime > o.chapters[i - 1].startTime))) e.push(`chapter ${i + 1} needs a startTime after the one before, and a title`); });
  return e;
}

/* ---------- Run ---------- */
export async function run(argv = process.argv.slice(2)) {
  const opt = (k) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : null; };
  const www = path.resolve(opt("www") || path.join(ROOT, "www"));
  const contentFile = path.resolve(opt("content") || path.join(www, "content/en/podcasts.json"));
  const out = path.resolve(opt("out") || path.join(www, "podcast"));
  const cfg = readConfig(path.resolve(opt("config") || path.join(www, "config.js")));
  const checking = argv.includes("--check"), publish = argv.includes("--publish") || published(cfg);
  const M = await loadModel(path.join(ROOT, "www"));
  const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  const content = json(contentFile);
  const { episodes, errors } = feedEpisodes(M, content.items, www);
  const feed = buildFeed({ M, episodes, strings: json(path.join(www, "content/en/strings-podcasts.json")), brand: json(path.join(www, "brand.json")), meta: json(path.join(www, "content/en/meta.json")), www, ownerEmail: typeof cfg.podcastOwnerEmail === "string" ? cfg.podcastOwnerEmail.trim() : "" });
  errors.push(...validateFeed(feed.xml).map((x) => "the feed is not valid: " + x));
  for (const [id, j] of Object.entries(feed.chapters)) errors.push(...validateChapters(j).map((x) => `chapters for ${id}: ${x}`));
  /* what should be on disk: the feed and its chapter files when published, nothing when not */
  const want = new Map();
  if (publish) { want.set(path.join(out, "feed.xml"), feed.xml); for (const [id, j] of Object.entries(feed.chapters)) want.set(path.join(out, "chapters", id + ".json"), j); }
  const have = [];
  if (fs.existsSync(path.join(out, "feed.xml"))) have.push(path.join(out, "feed.xml"));
  if (fs.existsSync(path.join(out, "chapters"))) for (const f of fs.readdirSync(path.join(out, "chapters"))) have.push(path.join(out, "chapters", f));
  const rel = (f) => path.relative(ROOT, f);
  const n = content.items.length, ok = episodes.length;
  if (checking) {
    for (const [f, body] of want) if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== body) errors.push(`${rel(f)} is out of date. Run: npm run podcast:feed`);
    for (const f of have) if (!want.has(f)) errors.push(publish ? `${rel(f)} should not be there. Run: npm run podcast:feed` : `${rel(f)} is there, but the feed is not published (config.js flags.podcasts and podcastFeed must both be true). Run: npm run podcast:feed`);
    for (const w of publish ? feed.warnings : []) console.warn("warning: " + w);
    for (const x of content.items) if (x && x.status !== "approved" && !M.ready(x)) console.warn(`warning: episode "${x.id}" (${x.status}) is not ready to be approved yet: ${M.problems(x).join("; ")}`);
    if (errors.length) { for (const x of errors) console.error(x); return 1; }
    console.log(`Podcast feed: ${ok} of ${n} episodes approved and ready; the feed is valid${publish ? " and up to date" : " (not published, so no feed file: correct)"}.`);
    return 0;
  }
  if (errors.length) { for (const x of errors) console.error(x); console.error("Nothing written."); return 1; }
  for (const f of have) if (!want.has(f)) fs.rmSync(f);
  for (const [f, body] of want) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); }
  if (!publish) { for (const d of [path.join(out, "chapters"), out]) if (fs.existsSync(d) && !fs.readdirSync(d).length) fs.rmdirSync(d); console.log("The podcast feed is not published (config.js flags.podcasts and podcastFeed must both be true): no feed file."); return 0; }
  for (const w of feed.warnings) console.warn("warning: " + w);
  console.log(`Wrote ${rel(path.join(out, "feed.xml"))}: ${ok} episodes (of ${n} in podcasts.json), ${Object.keys(feed.chapters).length} chapter files. Commit them with the content.`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
