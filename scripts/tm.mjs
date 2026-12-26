#!/usr/bin/env node
/* Translation memory: every English text in www/content paired with its German and Welsh translation, so translators
   can see what is missing or out of date, work in their own tools (XLIFF 2.0 or CSV), and send it back.
   See docs/langs.md.

     node scripts/tm.mjs build [--out FILE]              the memory as JSON: key, source, target, status, reviewer, hashes,
                                                          state (default dist/tm/translation-memory.json; dist/ is not in git)
     node scripts/tm.mjs report [--locale de] [--all]     counts per locale, and the untranslated and stale keys
     node scripts/tm.mjs record [--locale de] [--accept KEY ...]
                                                          remember the English each translation was made from (the
                                                          baseline, docs/i18n/tm-baseline.json); stale ones stay stale
                                                          unless accepted
     node scripts/tm.mjs export --locale de [--format xliff|csv] [--only todo|untranslated|stale|all] [--out FILE]
     node scripts/tm.mjs import FILE --locale de [--dry-run]
                                                          write the translations from an XLIFF or CSV file back into
                                                          www/content/<locale>/; nothing is written if any row is wrong
     node scripts/tm.mjs check   (or --check)             CI: fails only on structural problems (placeholders or markup
                                                          that differ from English, a translation that is not text, a
                                                          key that is not unique, a broken baseline); drafts, missing
                                                          and stale translations are reported, never failures

   A key is <file>#<path>: strings.json#me.title, strings.json#road.stops/one (a plural form),
   places.json#items[us].rules[us-r1].text (items by id), matcher.json#questions[@2].text (plain lists by position).
   A translation is stale when its English has changed since it was recorded and the translation has not.
   Common options: --content DIR (default www/content), --baseline FILE (default docs/i18n/tm-baseline.json). */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { parseCsv, REPO, toCsv } from "./review/lib.mjs";

export const LOCALES = ["de", "cy"];
const DEFAULT_CONTENT = path.join(REPO, "www/content");
const DEFAULT_BASELINE = path.join(REPO, "docs/i18n/tm-baseline.json");
const FOLDERS = ["sim", "kitsim", "lifeevents", "emails"];   /* lifeevents: the life events in the puppy simulation (lifeEvents flag) */
const REVIEW = new Set(["status", "reviewer", "reviewedAt"]);

/* What counts as text: the same rules as the app's regional wording (features/langs/text.js), and for the simulations'
   folders only their text fields (features/sim/data.js SIM_TEXT_KEYS), as tests/structure.js reads them. */
const load = (rel) => import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(path.join(REPO, rel), "utf8")).toString("base64"));
const TEXT = await load("www/js/app/features/langs/text.js");
const SIM = await load("www/js/app/features/sim/data.js");
const KITSIM_FILES = JSON.parse(/KITSIM_TEXT_FILES = (\[[^\]]*\])/.exec(fs.readFileSync(path.join(REPO, "www/js/app/features/kitsim/data.js"), "utf8"))[1]);
const SKIP = TEXT.NOT_TEXT;
const ID_RX = /^[a-z0-9][a-z0-9_.:/-]*$/;
/* Wording only ever shown in English: the partner portal's pages (as tests/structure.js ENGLISH_ONLY). */
const ENGLISH_ONLY = /^portal\./;
/* Files that are mostly data, the same in every locale folder: only these top-level keys hold text to translate. */
const DATA_ONLY = { "regional-german.json": [], "us-edition.json": ["items"] };

export const hash = (s) => crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, 8);
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const isWording = (file) => /^strings(-[\w-]+)?\.json$/.test(file);
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const tags = (s) => [...String(s).matchAll(/<\/?([a-zA-Z][\w-]*)[^>]*>/g)].map((m) => m[0].startsWith("</") ? "/" + m[1].toLowerCase() : m[1].toLowerCase()).sort();

/* ---------- Files and segments ---------- */
function files(contentDir) {
  const en = path.join(contentDir, "en"), out = [];
  for (const f of fs.readdirSync(en).sort()) {
    const p = path.join(en, f);
    if (fs.statSync(p).isDirectory()) {
      if (!FOLDERS.includes(f)) continue;
      for (const g of fs.readdirSync(p).sort()) if (g.endsWith(".json")) {
        if (f === "sim" && !SIM.SIM_TEXT_FILES.includes(g.slice(0, -5))) continue;
        if (f === "kitsim" && !KITSIM_FILES.includes(g.slice(0, -5))) continue;
        out.push(f + "/" + g);
      }
    } else if (f.endsWith(".json") && f !== "meta.json") out.push(f);
  }
  return out;
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
function readPair(contentDir, locale, file) {
  const en = readJson(path.join(contentDir, "en", file));
  const lp = path.join(contentDir, locale, file);
  return { en, loc: fs.existsSync(lp) ? readJson(lp) : null };
}

/* Every English text in one file with its translation: { key, file, path, source, target, status, reviewer }. */
export function segmentsOf(file, en, loc) {
  const out = [];
  const add = (p, source, target, unit) => out.push({ key: file + "#" + p, file, path: p, source, target: target === undefined ? null : target,
    status: unit ? unit.status || "draft" : "draft", reviewer: unit ? unit.reviewer || "" : "", bad: target != null && typeof target !== "string" });
  if (isWording(file)) {
    for (const [k, v] of Object.entries(en)) {
      if (ENGLISH_ONLY.test(k)) continue;
      const t = loc ? loc[k] : undefined;
      if (typeof v === "string") add(k, v, t);
      else if (isObj(v)) {
        const forms = isObj(t) ? Object.keys(t) : Object.keys(v);
        for (const f of forms) add(k + "/" + f, v[f] != null ? v[f] : v.other, isObj(t) ? t[f] : t === undefined ? undefined : t);
      }
    }
    return out;
  }
  const folder = file.includes("/") ? file.split("/")[0] : "", sim = folder === "sim" || folder === "kitsim" || folder === "lifeevents";
  const whole = (k) => REVIEW.has(k) || ["about", "type", "version", "sources"].includes(k);
  const walk = (e, l, p, k, unit) => {
    if (k && whole(k)) return;
    if (typeof e === "string") {
      if ((sim ? SIM.SIM_TEXT_KEYS.has(k) : !SKIP.has(k)) && e.trim() && !ID_RX.test(e) && !(sim && k === "value" && !/\s/.test(e))) add(p, e, l, unit);
      return;
    }
    if (Array.isArray(e)) {
      const byId = e.length && e.every((x) => isObj(x) && "id" in x);
      e.forEach((x, i) => {
        const lx = Array.isArray(l) ? (byId ? l.find((y) => isObj(y) && y.id === x.id) : l[i]) : undefined;
        walk(x, lx, p + (byId ? "[" + x.id + "]" : "[@" + i + "]"), k, unit);
      });
      return;
    }
    if (isObj(e)) {
      const u = isObj(l) && "status" in l ? l : unit;
      for (const kk of Object.keys(e)) walk(e[kk], isObj(l) ? l[kk] : undefined, p ? p + "." + kk : kk, kk, u);
    }
  };
  if (DATA_ONLY[file]) { for (const k of DATA_ONLY[file]) walk(en[k], isObj(loc) ? loc[k] : undefined, k, k, null); }
  else walk(en, loc, "", "", null);
  return out;
}

/* Every segment for a locale, with hashes and state ("translated", "untranslated", "same" as English, "stale"). */
export function collect(locale, { content = DEFAULT_CONTENT, baseline = null } = {}) {
  const base = (baseline && baseline.locales && baseline.locales[locale]) || {};
  const recordedOf = (s) => (base[s.file] || {})[s.path];
  const list = [];
  for (const file of files(content)) {
    const { en, loc } = readPair(content, locale, file);
    for (const s of segmentsOf(file, en, loc)) {
      s.locale = locale;
      s.sourceHash = hash(s.source);
      s.targetHash = typeof s.target === "string" ? hash(s.target) : "";
      const b = recordedOf(s);
      s.recorded = b ? b.split(":")[0] : "";
      if (typeof s.target !== "string" || !s.target.trim()) s.state = "untranslated";
      else if (b && b.split(":")[0] !== s.sourceHash && b.split(":")[1] === s.targetHash) s.state = "stale";
      else if (s.target === s.source && /[A-Za-z]{3}/.test(s.source)) s.state = "same";
      else s.state = "translated";
      list.push(s);
    }
  }
  return list;
}

/* ---------- Baseline ----------
   { about, version: 1, locales: { de: { "<file>": { "<path>": "<hash of the English>:<hash of the translation>" } } } } */
const BASE_ABOUT = "Translation memory baseline (scripts/tm.mjs record): for each locale and key, the hash of the English a translation was made from and of the translation itself, so a change to the English marks the translation stale until it is updated. docs/langs.md.";
export function readBaseline(file = DEFAULT_BASELINE) {
  if (!fs.existsSync(file)) return { about: BASE_ABOUT, version: 1, locales: {} };
  return readJson(file);
}
const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, isObj(o[k]) ? sorted(o[k]) : o[k]]));
export function writeBaseline(b, file = DEFAULT_BASELINE) {
  const locales = sorted(b.locales);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ about: BASE_ABOUT, version: 1, locales }, null, 1) + "\n");
}
/* Records the current translations: every one that is not stale (or is accepted) is remembered against today's English;
   keys no longer in English are dropped; stale ones keep their old entry, so they stay stale. */
export function record(b, locale, segs, accept = []) {
  const prev = b.locales[locale] || {}, next = {};
  for (const s of segs) {
    if (s.state === "untranslated") continue;
    (next[s.file] = next[s.file] || {})[s.path] = s.state === "stale" && !accept.includes(s.key) ? prev[s.file][s.path] : s.sourceHash + ":" + s.targetHash;
  }
  b.locales[locale] = next;
  return b;
}

/* ---------- Check ---------- */
export function structural(segs, b) {
  const probs = [], seen = new Set();
  for (const s of segs) {
    if (seen.has(s.key)) probs.push(s.key + ": the key is not unique (two items share an id)");
    seen.add(s.key);
    if (s.bad) { probs.push(s.key + ": the translation is not text"); continue; }
    if (typeof s.target !== "string" || !s.target.trim()) continue;
    const want = holes(s.source), got = holes(s.target);
    const plural = /\/(zero|one|two|few|many|other)$/.test(s.key) && isWording(s.file);
    const missing = plural ? [] : want.filter((h) => !got.includes(h)), extra = got.filter((h) => !want.includes(h));
    if (missing.length || extra.length) probs.push(s.key + ": placeholders {" + got.join("}, {") + "} instead of {" + want.join("}, {") + "}");
    if (tags(s.source).join() !== tags(s.target).join()) probs.push(s.key + ": markup " + (tags(s.target).join(" ") || "none") + " instead of " + (tags(s.source).join(" ") || "none"));
  }
  if (b) {
    if (b.version !== 1 || !isObj(b.locales)) probs.push("baseline: not a version 1 baseline");
    else for (const [l, m] of Object.entries(b.locales)) {
      if (!LOCALES.includes(l)) probs.push("baseline: unknown locale " + l);
      for (const [f, paths] of Object.entries(m || {})) {
        if (!isObj(paths)) { probs.push("baseline: " + l + " " + f + " is not a list of texts"); continue; }
        for (const [k, v] of Object.entries(paths)) if (!/^[0-9a-f]{8}:[0-9a-f]{8}$/.test(v)) probs.push("baseline: " + l + " " + f + "#" + k + " is not two hashes");
      }
    }
  }
  return probs;
}

/* ---------- XLIFF 2.0 and CSV ---------- */
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unxml = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const XSTATE = (s) => (s.state === "untranslated" ? "initial" : s.status === "approved" ? "final" : s.status === "in_review" ? "reviewed" : "translated");
export function toXliff(locale, segs) {
  const byFile = new Map();
  for (const s of segs) { if (!byFile.has(s.file)) byFile.set(s.file, []); byFile.get(s.file).push(s); }
  let n = 0, f = 0;
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', `<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en" trgLang="${xml(locale)}">`];
  for (const [file, list] of byFile) {
    out.push(`  <file id="f${++f}" original="${xml(file)}">`);
    for (const s of list) {
      out.push(`    <unit id="u${++n}" name="${xml(s.key)}">`,
        "      <notes>",
        `        <note category="state">${s.state}</note>`,
        `        <note category="status">${xml(s.status)}</note>`,
        `        <note category="reviewer">${xml(s.reviewer)}</note>`,
        `        <note category="source-hash">${s.sourceHash}</note>`,
        "      </notes>",
        `      <segment state="${XSTATE(s)}">`,
        `        <source>${xml(s.source)}</source>`);
      if (typeof s.target === "string" && s.target) out.push(`        <target>${xml(s.target)}</target>`);
      out.push("      </segment>", "    </unit>");
    }
    out.push("  </file>");
  }
  out.push("</xliff>");
  return out.join("\n") + "\n";
}
export function fromXliff(text) {
  const rows = [];
  const lang = /trgLang="([^"]*)"/.exec(text);
  for (const m of text.matchAll(/<unit\b[^>]*\bname="([^"]*)"[^>]*>([\s\S]*?)<\/unit>/g)) {
    const body = m[2], h = /<note category="source-hash">([^<]*)<\/note>/.exec(body), t = /<target(?:\s[^>]*)?>([\s\S]*?)<\/target>/.exec(body);
    rows.push({ key: unxml(m[1]), source_hash: h ? h[1].trim() : "", target: t ? unxml(t[1]) : "" });
  }
  return { locale: lang ? lang[1] : "", rows };
}
const CSV_COLUMNS = ["key", "file", "state", "status", "reviewer", "source_hash", "source", "target"];
export const toTmCsv = (segs) => toCsv([CSV_COLUMNS].concat(segs.map((s) => [s.key, s.file, s.state, s.status, s.reviewer, s.sourceHash, s.source, s.target || ""])));
export function fromTmCsv(text) {
  const [head, ...rows] = parseCsv(text.replace(/^﻿/, ""));
  const ix = (c) => head.indexOf(c);
  if (ix("key") < 0 || ix("target") < 0 || ix("source_hash") < 0) throw new Error("the CSV needs key, source_hash and target columns");
  return { locale: "", rows: rows.filter((r) => r.some((c) => c !== "")).map((r) => ({ key: r[ix("key")], source_hash: r[ix("source_hash")], target: r[ix("target")] || "" })) };
}

/* ---------- Import ---------- */
function parsePath(p) {
  const out = [];
  for (const m of p.matchAll(/([^.[\]]+)|\[@(\d+)\]|\[([^\]]+)\]/g)) out.push(m[1] !== undefined ? { k: m[1] } : m[2] !== undefined ? { i: +m[2] } : { id: m[3] });
  return out;
}
const fresh = (v) => { const c = JSON.parse(JSON.stringify(v)); const reset = (o) => { if (Array.isArray(o)) o.forEach(reset); else if (isObj(o)) { if ("status" in o) Object.assign(o, { status: "draft", reviewer: "", reviewedAt: "" }); Object.values(o).forEach(reset); } }; reset(c); return c; };
/* Puts value at path in loc, building what is missing from English (as a draft) where allowed. */
function setAt(en, loc, tokens, value, create) {
  let e = en, l = loc;
  for (let i = 0; i < tokens.length - 1; i++) {
    const tk = tokens[i];
    let ne, nl;
    if (tk.k !== undefined) {
      ne = e[tk.k]; nl = l[tk.k];
      if (nl === undefined) { if (!create) return false; l[tk.k] = nl = fresh(ne); }
    } else if (tk.id !== undefined) {
      ne = e.find((x) => isObj(x) && String(x.id) === tk.id); nl = l.find((x) => isObj(x) && String(x.id) === tk.id);
      if (!nl) {
        if (!create) return false;
        nl = fresh(ne);
        const at = e.indexOf(ne), before = e.slice(0, at).reverse().map((x) => l.findIndex((y) => isObj(y) && y.id === x.id)).find((j) => j >= 0);
        l.splice(before === undefined ? 0 : before + 1, 0, nl);
      }
    } else { ne = e[tk.i]; nl = l[tk.i]; if (nl === undefined) return false; }
    e = ne; l = nl;
    if (e === undefined || l === null || typeof l !== "object") return false;
  }
  const last = tokens[tokens.length - 1];
  if (last.k !== undefined) l[last.k] = value; else if (last.i !== undefined && Array.isArray(l)) l[last.i] = value; else return false;
  return true;
}
export function importRows(locale, rows, { content = DEFAULT_CONTENT, dryRun = false, baseline = DEFAULT_BASELINE } = {}) {
  const segs = collect(locale, { content }), by = new Map(segs.map((s) => [s.key, s]));
  const errors = [], skipped = [], ok = [];
  for (const r of rows) {
    const s = by.get(r.key), t = String(r.target || "");
    if (!s) { errors.push(r.key + ": no such key in English"); continue; }
    if (!t.trim()) continue;
    if (r.source_hash !== s.sourceHash) { skipped.push(r.key + ": the English changed since this file was made; export it again"); continue; }
    const probs = structural([Object.assign({}, s, { target: t, bad: false })], null);
    if (probs.length) { errors.push(...probs); continue; }
    if (t !== s.target) ok.push({ s, t });
  }
  if (errors.length) return { errors, skipped, written: 0 };
  if (dryRun) return { errors, skipped, written: ok.length, dryRun: true };
  const cache = new Map(), changedUnits = [];
  for (const { s, t } of ok) {
    if (!cache.has(s.file)) { const { en, loc } = readPair(content, locale, s.file); cache.set(s.file, { en, loc: loc || (isWording(s.file) ? {} : { type: en.type, version: en.version, about: en.about, items: [] }) }); }
    const { en, loc } = cache.get(s.file);
    if (isWording(s.file)) {
      const [k, form] = s.path.split("/");
      if (form) { if (!isObj(loc[k])) loc[k] = {}; loc[k][form] = t; } else loc[k] = t;
    } else {
      const create = !/^(sim|kitsim|lifeevents)\//.test(s.file);
      if (!setAt(en, loc, parsePath(s.path), t, create)) { errors.push(s.key + ": the item is not in content/" + locale + "/" + s.file + " yet; add it there first"); continue; }
      if (s.status !== "draft") changedUnits.push(s.key);
    }
  }
  if (errors.length) return { errors, skipped, written: 0 };
  for (const [file, { loc }] of cache) { const p = path.join(content, locale, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(loc, null, 2) + "\n"); }
  /* what was imported is now the translation of today's English */
  const b = readBaseline(baseline), after = collect(locale, { content, baseline: b }), keys = new Set(ok.map((x) => x.s.key));
  const m = (b.locales[locale] = b.locales[locale] || {});
  for (const s of after) if (keys.has(s.key)) (m[s.file] = m[s.file] || {})[s.path] = s.sourceHash + ":" + s.targetHash;
  writeBaseline(b, baseline);
  return { errors, skipped, written: ok.length, changedUnits };
}

/* ---------- Command line ---------- */
function args(argv) {
  const o = { _: [], accept: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") { o._.unshift("check"); continue; }
    if (!a.startsWith("--")) { o._.push(a); continue; }
    const k = a.slice(2);
    if (["all", "dry-run"].includes(k)) { o[k] = true; continue; }
    if (k === "accept") { while (argv[i + 1] && !argv[i + 1].startsWith("--")) o.accept.push(argv[++i]); continue; }
    o[k] = argv[++i];
  }
  return o;
}
const summary = (segs) => { const c = { segments: segs.length, translated: 0, untranslated: 0, same: 0, stale: 0, unrecorded: 0 }; for (const s of segs) { c[s.state]++; if (s.state !== "untranslated" && !s.recorded) c.unrecorded++; } return c; };

export async function main(argv = process.argv.slice(2)) {
  const o = args(argv), cmd = o._[0] || "report";
  const content = o.content ? path.resolve(o.content) : DEFAULT_CONTENT, basePath = o.baseline ? path.resolve(o.baseline) : DEFAULT_BASELINE;
  const locales = o.locale ? [o.locale] : LOCALES;
  if (o.locale && !LOCALES.includes(o.locale)) { console.error("Unknown locale " + o.locale + " (" + LOCALES.join(", ") + ")"); return 2; }
  let b;
  try { b = readBaseline(basePath); } catch (e) { console.error("baseline: " + e.message); return 1; }
  const all = () => Object.fromEntries(locales.map((l) => [l, collect(l, { content, baseline: b })]));

  if (cmd === "build") {
    const out = path.resolve(o.out || path.join(REPO, "dist/tm/translation-memory.json")), segs = all();
    const entries = Object.values(segs).flat().map((s) => ({ key: s.key, locale: s.locale, source: s.source, target: s.target, status: s.status, reviewer: s.reviewer, state: s.state, sourceHash: s.sourceHash, targetHash: s.targetHash }));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ about: "Translation memory built by scripts/tm.mjs from www/content (en with de and cy). Not edited by hand.", built: new Date().toISOString().slice(0, 10), entries }, null, 1) + "\n");
    console.log("Wrote " + entries.length + " entries to " + path.relative(process.cwd(), out));
    return 0;
  }
  if (cmd === "report") {
    for (const [l, segs] of Object.entries(all())) {
      const c = summary(segs);
      console.log(`${l}: ${c.segments} texts; ${c.translated} translated, ${c.untranslated} untranslated, ${c.same} the same as English, ${c.stale} stale; ${c.unrecorded} not recorded yet (scripts/tm.mjs record)`);
      for (const st of ["stale", "untranslated", "same"]) {
        const list = segs.filter((s) => s.state === st);
        if (!list.length) continue;
        console.log(`  ${st}:`);
        for (const s of list.slice(0, o.all ? Infinity : 15)) console.log("    " + s.key);
        if (!o.all && list.length > 15) console.log(`    ... and ${list.length - 15} more (--all)`);
      }
    }
    return 0;
  }
  if (cmd === "record") {
    for (const [l, segs] of Object.entries(all())) record(b, l, segs, o.accept);
    writeBaseline(b, basePath);
    console.log("Recorded " + locales.join(", ") + " in " + path.relative(process.cwd(), basePath));
    return 0;
  }
  if (cmd === "export") {
    if (!o.locale) { console.error("export needs --locale"); return 2; }
    const only = o.only || "todo", format = o.format || "xliff";
    const segs = all()[o.locale].filter((s) => only === "all" || (only === "todo" ? ["untranslated", "stale", "same"].includes(s.state) : s.state === only));
    const out = path.resolve(o.out || path.join(REPO, `dist/tm/${o.locale}-${only}.${format === "csv" ? "csv" : "xlf"}`));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, format === "csv" ? toTmCsv(segs) : toXliff(o.locale, segs));
    console.log(`Wrote ${segs.length} texts (${only}) to ${path.relative(process.cwd(), out)}`);
    return 0;
  }
  if (cmd === "import") {
    const file = o._[1];
    if (!file || !o.locale) { console.error("import needs a file and --locale"); return 2; }
    const text = fs.readFileSync(file, "utf8");
    const parsed = /\.csv$/i.test(file) ? fromTmCsv(text) : fromXliff(text);
    if (parsed.locale && parsed.locale !== o.locale) { console.error(`The file is for ${parsed.locale}, not ${o.locale}`); return 1; }
    const r = importRows(o.locale, parsed.rows, { content, dryRun: !!o["dry-run"], baseline: basePath });
    for (const s of r.skipped) console.log("skipped " + s);
    if (r.errors.length) { console.error("Nothing written:\n  " + r.errors.join("\n  ")); return 1; }
    console.log(`${r.dryRun ? "Would write" : "Wrote"} ${r.written} translations to www/content/${o.locale}/`);
    if (r.changedUnits && r.changedUnits.length) console.log(`${r.changedUnits.length} were in review or approved: run npm run review:refresh -- --locale ${o.locale} so they are reviewed again.`);
    return 0;
  }
  if (cmd === "check") {
    let bad = 0;
    const probs0 = structural([], b);
    for (const p of probs0) console.error("FAIL " + p);
    bad += probs0.length;
    for (const [l, segs] of Object.entries(all())) {
      const probs = structural(segs, null), c = summary(segs);
      for (const p of probs) console.error(`FAIL ${l} ${p}`);
      bad += probs.length;
      const known = new Set(segs.map((s) => s.key)), gone = Object.entries((b.locales || {})[l] || {}).flatMap(([f, ps]) => Object.keys(ps || {}).map((p) => f + "#" + p)).filter((k) => !known.has(k)).length;
      console.log(`${l}: ${c.segments} texts, ${probs.length} structural problems; not failures: ${c.untranslated} untranslated, ${c.same} the same as English, ${c.stale} stale, ${c.unrecorded} not recorded${gone ? ", " + gone + " recorded keys no longer in English" : ""}`);
    }
    return bad ? 1 : 0;
  }
  console.error("Unknown command " + cmd);
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main().then((c) => process.exit(c), (e) => { console.error((e && e.stack) || e); process.exit(1); });
