#!/usr/bin/env node
/* Sources report: every source URL cited in the content and which items use it, the sources named in the text
   without a link, and the items that make a factual claim (figures, dates, the law, studies, what is toxic) with
   no source at all, so a reviewer can check them. Also lists the links the app shows in Local help
   (www/data/local-links.json).

     node scripts/content-sources.mjs                  print the report
     node scripts/content-sources.mjs --out DIR        also write DIR/sources-report.html and .md
     node scripts/content-sources.mjs --summary        counts only (used in CI)

   Items cite sources in an optional field: "sources": [{ "title": "PDSA Animal Wellbeing Report", "url": "https://..." }].
   Common options: --content DIR (default www/content), --locale en. See docs/content-review.md. */
import fs from "fs";
import path from "path";
import * as L from "./review/lib.mjs";
import { sourcesHtml } from "./review/render.mjs";

export async function report(opts = {}) {
  const { P, units } = await L.collect(opts.content, opts.locale);
  return L.sourcesReport(P, units);
}

export function asMarkdown(rep) {
  const out = ["# Sources report", "", `${rep.total} items. ${rep.withLinks} cite a source link. ${rep.factual} make a factual claim. ${rep.namedOnly.length} name a source in the text without a link. ${rep.unsourced.length} make a factual claim and name no source.`, "",
    `## Source links cited in the content (${rep.urls.length})`, ""];
  if (!rep.urls.length) out.push("None yet. Add them to items as \"sources\", or from reviewers' suggested sources.");
  for (const x of rep.urls) out.push(`- ${x.url}${x.title ? " (" + x.title + ")" : ""}: ${x.refs.join(", ")}`);
  out.push("", `## Sources named in the text, without a link (${rep.named.length})`, "");
  for (const x of rep.named) out.push(`- ${x.name}: ${x.refs.join(", ")}`);
  out.push("", `## Factual claims with no source (${rep.unsourced.length})`, "");
  for (const x of rep.unsourced) out.push(`- ${x.u.ref}: ${x.text.replace(/\s+/g, " ").slice(0, 160)}`);
  out.push("", `## Links shown in the app: Local help (${rep.appLinks.length})`, "");
  for (const x of rep.appLinks) out.push(`- ${x.url} (${x.name}, ${x.by}; ${x.type}): ${x.used.join("; ")}`);
  return out.join("\n") + "\n";
}

async function main() {
  const args = process.argv.slice(2), get = (k) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : undefined; };
  const rep = await report({ content: get("content") ? path.resolve(get("content")) : undefined, locale: get("locale") || "en" });
  if (args.includes("--summary")) {
    console.log(`Sources: ${rep.urls.length} source links cited by ${rep.withLinks} items; ${rep.named.length} sources named without a link (${rep.namedOnly.length} items); ${rep.unsourced.length} of ${rep.factual} items with factual claims have no source; ${rep.appLinks.length} Local help links to check.`);
    return 0;
  }
  const md = asMarkdown(rep);
  console.log(md);
  const out = get("out");
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "sources-report.md"), md);
    fs.writeFileSync(path.join(out, "sources-report.html"), sourcesHtml(rep, new Date().toISOString().slice(0, 10)));
    console.log("Wrote " + path.join(out, "sources-report.html"));
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main().then((c) => process.exit(c), (e) => { console.error(e && e.stack || e); process.exit(1); });
