#!/usr/bin/env node
/* Translation gaps: every user-facing English text that German or Welsh does not have yet, per language and file,
   less the gaps that are there on purpose (docs/i18n/gaps-allowlist.json, each with its reason). A new gap fails the
   check, so gaps cannot grow without someone translating them or writing down why they stay English.
   See docs/i18n/translation-gaps.md.

     node scripts/i18n-gaps.mjs            (npm run i18n:gaps) the gaps per language and file; exit 1 on a new gap or
                                           on an allow-list entry that no longer matches anything (take it out)
     node scripts/i18n-gaps.mjs --all      also list every allowed gap with its reason
     node scripts/i18n-gaps.mjs --json     the result as JSON

   What counts as a text is the translation memory's rule (scripts/tm.mjs segmentsOf): wording keys, the text fields of
   content items (not ids, URLs, numbers or the data fields in features/langs/text.js NOT_TEXT), the text fields of the
   simulations' folders (features/sim/data.js SIM_TEXT_KEYS), not developer notes, and not the partner portal's
   portal.* keys (English only). A text is missing when the translation has no value or an empty one; the app then
   shows the English (core/content.js overlay) and marks it lang="en".
   Options: --content DIR (default www/content), --allow FILE (default docs/i18n/gaps-allowlist.json). */
import fs from "fs";
import path from "path";
import { collect, LOCALES } from "./tm.mjs";
import { REPO } from "./review/lib.mjs";

export const DEFAULT_ALLOW = path.join(REPO, "docs/i18n/gaps-allowlist.json");

/* An allow-list key is a translation-memory key (<file>#<path>) where * stands for any run of characters. */
const toRx = (glob) => new RegExp("^" + glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");

export function readAllow(file = DEFAULT_ALLOW) {
  const a = JSON.parse(fs.readFileSync(file, "utf8"));
  const probs = [];
  if (!Array.isArray(a.items)) probs.push("the allow-list has no items list");
  const items = (a.items || []).map((x, i) => {
    const where = `allow-list entry ${i + 1}${x && x.key ? " (" + x.key + ")" : ""}`;
    if (!x || typeof x.key !== "string" || !x.key.includes("#")) probs.push(where + ": key must be <file>#<path>");
    if (!x || typeof x.reason !== "string" || x.reason.trim().length < 10) probs.push(where + ": needs a reason");
    const locales = x && Array.isArray(x.locales) ? x.locales : LOCALES;
    for (const l of locales) if (!LOCALES.includes(l)) probs.push(where + ": unknown locale " + l);
    return { key: x && x.key, reason: x && x.reason, locales, rx: toRx(String(x && x.key || "")) };
  });
  return { items, probs };
}

/* The gaps for each locale: { locale: { gaps: [segment], allowed: [{ seg, entry }], unused: [entry] } } */
export function findGaps({ content, allow = DEFAULT_ALLOW, locales = LOCALES } = {}) {
  const { items, probs } = readAllow(allow);
  const out = { probs, locales: {} };
  const used = new Map(items.map((e) => [e, new Set()]));
  for (const l of locales) {
    const segs = collect(l, content ? { content } : {}).filter((s) => s.state === "untranslated");
    const gaps = [], allowed = [];
    for (const s of segs) {
      const e = items.find((x) => x.locales.includes(l) && x.rx.test(s.key));
      if (e) { allowed.push({ seg: s, entry: e }); used.get(e).add(l); } else gaps.push(s);
    }
    out.locales[l] = { gaps, allowed };
  }
  /* An entry that allows nothing any more (translated since, or the English is gone) should be taken out, so the
     list stays the list of what is really missing. Checked only for the locales looked at. */
  out.unused = items.filter((e) => e.locales.some((l) => locales.includes(l) && !used.get(e).has(l)))
    .map((e) => ({ key: e.key, locales: e.locales.filter((l) => locales.includes(l) && !used.get(e).has(l)) }));
  return out;
}

const byFile = (list) => list.reduce((m, s) => ((m[s.file] = (m[s.file] || 0) + 1), m), {});

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all" || a === "--json") o[a.slice(2)] = true;
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}

export function main(argv = process.argv.slice(2)) {
  const o = args(argv);
  const r = findGaps({ content: o.content ? path.resolve(o.content) : undefined, allow: o.allow ? path.resolve(o.allow) : DEFAULT_ALLOW });
  const fail = r.probs.length + r.unused.length + Object.values(r.locales).reduce((n, x) => n + x.gaps.length, 0);
  if (o.json) {
    console.log(JSON.stringify({
      ok: !fail, problems: r.probs, unused: r.unused,
      locales: Object.fromEntries(Object.entries(r.locales).map(([l, x]) => [l, { gaps: x.gaps.map((s) => ({ key: s.key, source: s.source })), allowed: x.allowed.map(({ seg, entry }) => ({ key: seg.key, reason: entry.reason })) }]))
    }, null, 1));
    return fail ? 1 : 0;
  }
  for (const p of r.probs) console.error("FAIL " + p);
  for (const [l, x] of Object.entries(r.locales)) {
    const files = byFile(x.gaps), allowedFiles = byFile(x.allowed.map((a) => a.seg));
    console.log(`${l}: ${x.gaps.length} missing texts${x.gaps.length ? " (new: translate them, or add them to docs/i18n/gaps-allowlist.json with the reason)" : ""}; ${x.allowed.length} missing on purpose`);
    for (const [f, n] of Object.entries(files)) console.log(`  missing ${String(n).padStart(4)}  ${f}`);
    for (const s of x.gaps) console.error(`FAIL ${l} ${s.key}: "${String(s.source).slice(0, 70)}"`);
    for (const [f, n] of Object.entries(allowedFiles)) console.log(`  allowed ${String(n).padStart(4)}  ${f}`);
    if (o.all) for (const { seg, entry } of x.allowed) console.log(`    ${seg.key}: ${entry.reason}`);
  }
  for (const u of r.unused) console.error(`FAIL allow-list entry ${u.key} matches no missing text in ${u.locales.join(", ")}: take it out (or narrow its locales)`);
  return fail ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) process.exit(main());
