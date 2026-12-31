#!/usr/bin/env node
/* Content lint: a quality check over the wording and content in www/content/{en,de,cy}, to make the vet,
   behaviourist, lawyer and native-speaker reviews faster. See docs/content-lint.md.

     node scripts/content-lint.mjs                 print the counts and every error; exit 1 if there is an error
     node scripts/content-lint.mjs --report        also write docs/content-lint-report.md, grouped by reviewer
     node scripts/content-lint.mjs --all           also print every warning
     node scripts/content-lint.mjs --json          every finding as JSON

   Errors (fail): key parity between en, de and cy; placeholders, markup and numbers that differ from English; empty
   text; card, lesson, screen and page references that point nowhere; duplicate ids in a list; markup the app would not
   show as written; the consistency rules (docs/content-consistency.md): banned phrases, the case of room and place
   labels, and question marks on titles that ask; hard-coded English in the app's code (scripts/js-english.mjs). Warnings (report only): long English sentences, a reading level harder than about age 12, US
   spellings, terms that differ from docs/content-glossary.md, health and legal claim words, and external links by
   domain.

   It reuses the loaders of the other content tools: the review plan's units (scripts/review/lib.mjs, the same items and
   reviewers as the review packs) and the translation memory's segments (scripts/tm.mjs, the same text keys and the
   same placeholder and markup check as tm:check). It never fetches anything.

   Options: --content DIR (default www/content), --glossary FILE (default docs/content-glossary.md),
   --out FILE (report, default docs/content-lint-report.md), --min-ease N (default 60). */
import fs from "fs";
import path from "path";
import * as L from "./review/lib.mjs";
import * as TM from "./tm.mjs";
import * as JS from "./js-english.mjs";

export const REPO = L.REPO;
const WWW = path.join(REPO, "www");
const DEFAULT_GLOSSARY = path.join(REPO, "docs/content-glossary.md");
const DEFAULT_REPORT = path.join(REPO, "docs/content-lint-report.md");
export const LOCALES = TM.LOCALES;

/* Who works each list. Errors in English go to the editor, errors in a translation to its native speaker. */
export const REVIEWERS = {
  vet: "Vet and behaviourist",
  legal: "Lawyer",
  de: "German reviewer",
  cy: "Welsh reviewer",
  editor: "Editor",
};
export const CHECKS = {
  parity: "Key parity",
  placeholder: "Placeholders and markup",
  number: "Numbers",
  empty: "Empty text",
  link: "Broken reference",
  "duplicate-id": "Duplicate id",
  markup: "Markup",
  "banned-phrase": "Banned phrase",
  "label-case": "Label case",
  "question-mark": "Question mark",
  hardcoded: "Hard-coded English",
  "long-sentence": "Long sentence",
  "reading-level": "Reading level",
  "us-spelling": "US spelling",
  glossary: "Glossary term",
  claim: "Claim word",
  "external-link": "External link",
  "same-as-english": "Same as English",
};

const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const isWording = (file) => /^strings(-[\w-]+)?\.json$/.test(path.basename(file));
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const REVIEW_FIELDS = new Set(["status", "reviewer", "reviewedAt"]);
/* Wording only shown in English (the partner portal), as tm.mjs and tests/structure.js. */
const ENGLISH_ONLY = /^portal\./;
/* Files written in English first, not translated yet (tests/structure.js NOT_YET): none since December 2026 (the public
   website's wording, site.json, has German and Welsh drafts). A file listed here has its German and Welsh copies not
   asked for until it is translated. */
const NOT_YET = /^$/;
const PLURAL_FORMS = ["zero", "one", "two", "few", "many", "other"];
const isPlural = (v) => isObj(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => PLURAL_FORMS.includes(k));
/* Fields that hold the main text of an item: never empty when present. Other fields may be "" to mean "none"
   (a button with no label, a source with no link yet, an optional note). */
const REQUIRED_TEXT = new Set(["text", "title", "q", "t", "label", "body", "heading", "caption", "description", "summary", "question", "subject"]);
/* Folders of content/<locale>/ that hold text. The simulations' folders hold only the files and items with text
   (features/sim/data.js); emails/ holds a whole copy of every email, so it is checked like the top-level files: a
   missing email file or item is an error (German and Welsh have every email since December 2026). */
const FOLDERS = ["sim", "kitsim", "lifeevents"];   /* lifeevents: the life events in the puppy simulation (lifeEvents flag) */
const WHOLE_FOLDERS = ["emails"];
const isWhole = (f) => !f.includes("/") || WHOLE_FOLDERS.includes(f.split("/")[0]);
/* Files that are data in every language (the regional editions' word lists and rules), not English prose. */
const DATA_FILES = new Set(["regional-german.json"]);
const DATA_KEYS = { "us-edition.json": new Set(["spelling", "keep", "units", "vocabulary"]) };

/* ---------- Files ---------- */
function jsonFiles(dir, rel = "") {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) out.push(...jsonFiles(p, rel + f + "/"));
    else if (f.endsWith(".json")) out.push(rel + f);
  }
  return out;
}
/* Top-level files, emails/ and the simulations' folders, as key parity covers them. */
const parityFiles = (contentDir) => jsonFiles(path.join(contentDir, "en")).filter((f) => (isWhole(f) || FOLDERS.includes(f.split("/")[0])) && f !== "meta.json");

/* Every string in a JSON value with its path: [[path, value, key, parent]] */
function strings(v, p = "", k = "", parent = null, out = []) {
  if (typeof v === "string") out.push([p, v, k, parent]);
  else if (Array.isArray(v)) {
    const byId = v.length && v.every((x) => isObj(x) && "id" in x);
    v.forEach((x, i) => strings(x, p + (byId ? "[" + x.id + "]" : "[@" + i + "]"), k, v, out));
  } else if (isObj(v)) for (const kk of Object.keys(v)) strings(v[kk], p ? p + "." + kk : kk, kk, v, out);
  return out;
}

/* ---------- Text measures ---------- */
const plain = (s) => String(s).replace(/<[^>]*>/g, " ").replace(/\{\w+\}/g, "Name").replace(/&[a-z]+;/g, " ");
export const words = (s) => plain(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
/* Sentences: split after . ! ? or … followed by a space, and at line breaks. */
export const sentences = (s) => plain(s).split(/(?<=[.!?…])["”’)]?\s+(?=["“‘(]?[\p{Lu}\p{N}])|\n+/u).map((x) => x.trim()).filter((x) => words(x).length);
/* Syllables in an English word, by vowel groups: a silent final e (not -le), -es and -ed (not -ted, -ded) do not
   count, a y at the start is a consonant; every word has at least one. A guide, right for most everyday words. */
export function syllables(word) {
  let w = String(word).toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return /\d/.test(word) ? 1 : 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouytd]ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const m = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}
/* Flesch reading ease: 206.835 - 1.015 x (words / sentences) - 84.6 x (syllables / words). Higher is easier: 90-100
   is easy for an 11-year-old, 70-80 fairly easy (about age 12 to 13), 60-70 plain English (13 to 15), below 60
   fairly difficult. */
export function readingEase(text) {
  const ss = sentences(text), ws = ss.flatMap(words);
  if (!ws.length) return { ease: 100, words: 0, sentences: 0 };
  const syl = ws.reduce((n, w) => n + syllables(w), 0);
  const ease = 206.835 - 1.015 * (ws.length / Math.max(1, ss.length)) - 84.6 * (syl / ws.length);
  return { ease: Math.round(ease * 10) / 10, words: ws.length, sentences: ss.length };
}

/* Numbers written in digits, for comparing a translation with its English: thousands separators and decimal commas
   are read as numbers (1,000 / 1.000 / 1’000 = 1000; 1,5 = 1.5), 12-hour times become 24-hour ("9pm" = 21), "03:00"
   is 3, and digits joined to letters (EH6, CF10, Pos1) are codes, not numbers. Emergency and helpline numbers (999,
   112, 111, 101, 116, 110, 911) are local and may differ. */
const LOCAL_NUMBERS = new Set(["999", "112", "111", "101", "116", "110", "911"]);
export function numbers(s) {
  let t = String(s).replace(/\{\w+\}/g, " ").replace(/<[^>]*>/g, " ");
  t = t.replace(/(?<![\p{L}\d])(\d{1,2})(?:[:.](\d\d))? ?([ap])\.?m\.?(?![\p{L}])/giu, (m, h, mm, ap) => " " + ((+h % 12) + (/p/i.test(ap) ? 12 : 0)) + (mm && mm !== "00" ? ":" + mm : "") + " ");
  const out = [];
  for (const m of t.matchAll(/(?<![\p{L}\d.,:’'])\d{1,3}(?:[.,’' ]\d{3})+(?![\d\p{L}])|(?<![\p{L}\d.,:’'])\d+(?:[.,:]\d+)?(?![\d\p{L}])/gu)) {
    let v = m[0];
    if (/^\d{1,3}([.,’' ]\d{3})+$/.test(v) && !/^\d+[.,]\d{3}$/.test(v.replace(/[’' ]/g, "")) || /^\d{1,3}[’' ]\d{3}/.test(v)) v = v.replace(/[.,’' ]/g, "");
    else if (/^\d+[.,]\d{3}$/.test(v)) v = v.replace(/[.,]/, "");
    else if (/^\d+:\d\d$/.test(v)) { const [h, mm] = v.split(":"); v = String(+h) + (mm === "00" ? "" : ":" + mm); }
    else v = String(+v.replace(",", "."));
    if (!LOCAL_NUMBERS.has(v)) out.push(v);
  }
  return out;
}

/* ---------- Markup ---------- */
/* What the app accepts in wording: t() output is inserted as HTML, so wording may use <b>, <i>, <br> (and <strong>,
   <em>) and links to the app's own pages or https sites (core/i18n.js). Anything else that looks like a tag is
   either swallowed by the browser (<time>, <name>) or a risk; write &lt; and &gt; to show angle brackets. Content
   files are escaped when shown, so a tag there would show as text. */
const INLINE = new Set(["b", "i", "strong", "em"]);
export function markupProblems(s, { wording }) {
  const probs = [], stack = [];
  const text = String(s);
  for (const m of text.matchAll(/<\/?([a-zA-Z][\w-]*)([^<>]*)>|<|>/g)) {
    if (m[0] === "<" || m[0] === ">") { probs.push(`a stray "${m[0]}" (write ${m[0] === "<" ? "&lt;" : "&gt;"})`); continue; }
    const tag = m[1].toLowerCase(), close = m[0].startsWith("</"), attrs = m[2].trim();
    if (!wording) { probs.push(`<${m[1]}> in content text (content is escaped, so it shows as typed)`); continue; }
    if (tag === "br") { if (close || (attrs && attrs !== "/")) probs.push(`${m[0]} (use <br>)`); continue; }
    if (tag === "a") {
      if (close) { if (stack.pop() !== "a") probs.push("</a> without <a>"); continue; }
      const href = /^href="([^"]*)"$/.exec(attrs);
      if (!href) { probs.push(`<a ${attrs}> (a link takes only href="...")`); continue; }
      stack.push("a"); continue;
    }
    if (!INLINE.has(tag)) { probs.push(`<${m[1]}> is not a tag the wording may use (b, i, strong, em, br, a); write &lt;${m[1]}&gt; to show it`); continue; }
    if (attrs) probs.push(`${m[0]} (no attributes on <${tag}>)`);
    if (close) { if (stack.pop() !== tag) probs.push(`</${tag}> does not close the last tag opened`); } else stack.push(tag);
  }
  if (stack.length) probs.push(`<${stack.join(">, <")}> not closed`);
  return probs;
}
const hrefs = (s) => [...String(s).matchAll(/<a\s+href="([^"]*)"/g)].map((m) => m[1]);

/* ---------- Glossary and spelling lists ---------- */
/* docs/content-glossary.md: the table rows "| use | instead of | note |" (several terms separated by commas), and the
   bullet list under "Names kept as written" (names and titles the spelling and glossary checks skip). */
export function readGlossary(file = DEFAULT_GLOSSARY) {
  const terms = [], keep = [];
  if (!fs.existsSync(file)) return { terms, keep };
  let section = "";
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (/^#+ /.test(line)) { section = line.replace(/^#+ /, "").trim().toLowerCase(); continue; }
    if (/^names kept/.test(section)) { const m = /^\s*[-*] (.+)$/.exec(line); if (m) keep.push(m[1].replace(/[*`]/g, "").trim()); continue; }
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < 2 || /^:?-+:?$/.test(cells[0]) || /^use$/i.test(cells[0])) continue;
    const use = cells[0].replace(/[*`]/g, "").trim(), avoid = cells[1].split(",").map((x) => x.replace(/[*`]/g, "").trim()).filter(Boolean);
    if (use && avoid.length) terms.push({ use, avoid, note: cells[2] || "" });
  }
  return { terms, keep };
}
/* US spellings to look for: the US edition's reviewed list (content/en/us-edition.json, UK to US) read the other way.
   Words that are also correct British English in some sense are left out: license and practice (verbs), program
   (computers), story (a tale), tire (to get tired), curb (to hold back), meter (a device), learned, toward, inquiry and
   judgment (in law). */
const AMBIGUOUS = new Set(["license", "licenses", "practice", "practices", "program", "programs", "story", "tire", "tires", "curb", "meter", "meters", "learned", "toward", "inquiry", "inquiries", "judgment", "judgments"]);
function usSpellings(contentDir) {
  const f = fs.existsSync(path.join(contentDir, "en/us-edition.json")) ? path.join(contentDir, "en/us-edition.json") : path.join(WWW, "content/en/us-edition.json");
  if (!fs.existsSync(f)) return { map: new Map(), keep: [] };
  const d = readJson(f), map = new Map();
  for (const s of d.spelling || []) if (s.apply !== false && s.uk && s.us && !AMBIGUOUS.has(s.us.toLowerCase())) map.set(s.us.toLowerCase(), s.uk);
  return { map, keep: (d.keep || []).map((k) => k.text).filter(Boolean) };
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const B = "(?<![\\p{L}\\p{N}-])", E = "(?![\\p{L}\\p{N}])";
/* Text with names that stay as written (the keep list, organisations' and books' titles) blanked out. */
const withoutKept = (s, keep) => keep.reduce((t, k) => t.split(k).join(" ".repeat(k.length)), String(s).replace(/\{\w+\}|<[^>]*>/g, (m) => " ".repeat(m.length)));

/* Claim words for the specialists: absolute statements and promises (vet and behaviourist, or the lawyer for items
   about the law), and statements about the law (the lawyer). */
export const CLAIMS = [
  { word: "always", rx: /\balways\b/i, kind: "absolute" },
  { word: "never", rx: /\bnever\b/i, kind: "absolute" },
  { word: "guaranteed", rx: /\bguarantee(?:s|d)?\b/i, kind: "absolute" },
  { word: "cure", rx: /\bcur(?:e|es|ed|ing)\b/i, kind: "health" },
  { word: "illegal", rx: /\billegal(?:ly)?\b/i, kind: "legal" },
  { word: "law requires", rx: /\b(?:the )?law requires\b|\brequired by law\b|\bby law\b|\blegally required\b|\bagainst the law\b/i, kind: "legal" },
];

/* ---------- Consistency rules (docs/content-consistency.md) ----------
   Banned phrases: wording that contradicted the reviewed version of a claim somewhere in the app or the marketing.
   Each is an error in any English text. Change the text to the wording given, never the rule, unless the reviewer
   named in docs/content-consistency.md has agreed a new wording. */
export const BANNED = [
  {
    id: "never-punished", reviewer: "vet",
    rx: /\bnever (?:been |be |gets? |got )?punished\b/gi,
    why: "the trials let you tell the puppy or kitten off, so it is not true that it is never punished. Describe the game as \"the puppy is never hurt, and telling it off never helps\" (marketing claim MC05), or say what the player did (\"no accident punished\")",
  },
  {
    id: "wag-means-happy", reviewer: "vet",
    rx: /\bwag(?:s|ging|gy)?(?: tail)?(?: (?:always|usually|just|only))? (?:means?|shows?|signals?|is a sign of|says|=) (?:(?:a|that (?:the|your) (?:dog|puppy) is|the (?:dog|puppy) is|it is|it's|it’s) )?(?:happy|friendly|pleased|content|glad)\b|\bhappy wag|\bwag(?:s|ging)? (?:happily|in a friendly way)\b/gi,
    why: "a wag on its own does not mean a dog is happy or friendly. Use the lesson card's wording: \"A wagging tail does not always mean a friendly dog. Read the whole body\" (lessons.json l9-c1). Allowed when the sentence says it is a myth",
    unless: (sentence) => /\bmyths?\b/i.test(sentence),
  },
  {
    id: "no-licence", reviewer: "legal",
    rx: /\b(?:do not|don't|don’t|does not|doesn't|doesn’t|no longer|never) (?:need|have to (?:have|get)) (?:a |any )?(?:dog )?licen[cs]e\b|\bno (?:dog )?licen[cs]e (?:is )?(?:needed|required)\b|\bnot (?:legally )?required to (?:have|get|hold) a (?:dog )?licen[cs]e\b/gi,
    why: "true only in England, Scotland and Wales: in Northern Ireland every dog needs a licence from the local council (places.json ni-r1). Say so in the same text, or leave the licence out",
    unlessText: (text) => /\bNorthern Ireland\b/i.test(text),
  },
];
export function bannedIn(text) {
  const out = [], s = String(text);
  for (const b of BANNED) {
    if (b.unlessText && b.unlessText(s)) continue;
    for (const m of s.matchAll(b.rx)) {
      const start = Math.max(s.lastIndexOf(".", m.index), s.lastIndexOf("!", m.index), s.lastIndexOf("?", m.index), s.lastIndexOf("\n", m.index)) + 1;
      if (b.unless && b.unless(s.slice(start, m.index + m[0].length))) continue;
      out.push({ id: b.id, reviewer: b.reviewer, match: m[0], at: m.index, why: b.why });
    }
  }
  return out;
}
/* Labels for rooms and places, shown on their own (a button, a heading): sentence case in every language, as every
   other label in the app ("Garden door", "Living room"). Code lowers them with midSentence() inside a sentence. */
export const LABEL_KEYS = /^(?:sim\.ui\.room\.[a-z]+|sim\.ui\.obj\.[a-z_]+|onboarding\.(?:garden_door|bed|bowl)|cats\.over\.onboarding\.garden_door)$/;
export function labelCase(v, loc = "en") {
  const s = String(v).replace(/^(?:\{\w+\}\s*)+/, "");
  if (!/^\p{L}/u.test(s)) return [];
  const probs = [];
  if (!/^\p{Lu}/u.test(s)) probs.push("a room or place label starts with a capital letter (sentence case, like \"Garden door\")");
  const ws = s.split(/[\s,]+/).filter((w) => /^\p{L}{3,}/u.test(w));
  if (loc === "en" && ws.length > 1 && ws.every((w) => /^\p{Lu}/u.test(w))) probs.push("sentence case, not Title Case: only the first word has a capital (\"Living room\")");
  return probs;
}
/* Titles checked for a question mark: the Roads' stops and items, and the lessons. */
const TITLED = /^(?:(?:cat-|rescue-)?road|(?:cat-|rescue-)?lessons)\.json$/;
/* A title that asks: it starts with a verb ("Is now the right time", "Can you ...") or a question word and then a verb
   ("What is ...", "How do ..."). "Where you live" and "When something is wrong" are not questions. */
const AUX = "is|are|am|can|could|do|does|did|should|shall|will|would|have|has|was|were|must";
const QUESTION_START = new RegExp(`^(?:(?:${AUX})|(?:what|which|who|why|how|when|where)(?:'s| (?:${AUX})))\\s`, "i");
function titlesOf(d, e) {
  const out = [];
  const enOf = (list, id) => (Array.isArray(list) ? list.find((x) => isObj(x) && x.id === id) : null);
  for (const key of ["items", "roadItems"]) for (const x of Array.isArray(d && d[key]) ? d[key] : []) {
    if (!isObj(x) || typeof x.title !== "string") continue;
    const ex = enOf(e && e[key], x.id);
    out.push([key + "[" + x.id + "].title", x.title, ex ? ex.title : undefined]);
  }
  return out;
}
/* The site's own pages (www/*.html and the search pages in www/guides/), as text, for the banned phrases. */
export function sitePages(www = WWW) {
  const out = [];
  for (const dir of ["", "guides"]) {
    const d = path.join(www, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).sort()) if (f.endsWith(".html")) {
      const html = fs.readFileSync(path.join(d, f), "utf8");
      const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&rsquo;/g, "’").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ");
      out.push({ file: "../" + (dir ? dir + "/" : "") + f, text });
    }
  }
  return out;
}

/* ---------- References: what the app can open ---------- */
/* Screens: every registerView("name") in the app. */
export function appViews(www = WWW) {
  const out = new Set();
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith(".js")) for (const m of fs.readFileSync(p, "utf8").matchAll(/registerView\("([\w-]+)"/g)) out.add(m[1]); } };
  if (fs.existsSync(path.join(www, "js/app"))) walk(path.join(www, "js/app"));
  return out;
}
function targets(contentDir, en) {
  const get = (f) => en[f] || null;
  const cardsOf = (f) => {
    const d = get(f), ids = new Set(), lessons = new Set();
    if (!d) return null;
    for (const l of d.items || []) { if (l.n != null) lessons.add(+l.n); for (const c of l.cards || []) ids.add(c.id); if (l.eyes && l.n != null) ids.add("l" + l.n + "-eyes"); }
    return { ids, lessons };
  };
  const idsIn = (f, key = "items") => { const d = get(f); return d ? new Set((Array.isArray(d[key]) ? d[key] : []).map((x) => x && x.id).filter((x) => x != null)) : null; };
  const lessonMap = (f) => { const d = get(f); return d && isObj(d.lessonMap) ? d.lessonMap : null; };
  return {
    cards: { dog: cardsOf("lessons.json"), cat: cardsOf("cat-lessons.json"), rescue: cardsOf("rescue-lessons.json") },
    skills: { dog: idsIn("skills.json"), cat: idsIn("cat-skills.json"), rescue: idsIn("rescue-skills.json") },
    stops: (() => { const d = get("road.json"); return d ? new Set((d.items || []).map((x) => +x.n).filter(Boolean)) : null; })(),
    simSources: new Set([...(idsIn("sim/sources.json") || []), ...(idsIn("kitsim/sources.json") || [])]),
    /* the simulation's cards are events.json cards and items (milestones), features/sim/data.js */
    simCards: new Set(["sim/events.json", "kitsim/events.json"].flatMap((f) => [...((get(f) || {}).cards || []), ...((get(f) || {}).items || [])]).map((c) => c && c.id)),
    lessonMap: { sim: lessonMap("sim/events.json"), lifeevents: lessonMap("sim/events.json"), kitsim: Object.assign({}, lessonMap("sim/events.json") || {}, lessonMap("kitsim/events.json") || {}) },
  };
}
const familyOf = (file) => (/^cat-|^kitsim\//.test(file) ? "cat" : /^rescue-/.test(file) ? "rescue" : "dog");

/* ---------- The lint ---------- */
/* opts: content (dir), glossary (file), views (a Set of screen names; default: read from www/js/app), www (dir for
   relative links), minEase (reading ease below which an item is flagged), longSentence (words), minWords (an item
   shorter than this has no reading level). Returns { findings, counts, meta }. */
export async function lint(opts = {}) {
  const content = path.resolve(opts.content || L.CONTENT_DIR);
  const www = opts.www || (content === path.resolve(L.CONTENT_DIR) ? WWW : path.dirname(content));
  const views = opts.views || appViews();
  const minEase = opts.minEase != null ? +opts.minEase : 60, longSentence = opts.longSentence || 30, minWords = opts.minWords || 20;
  const { terms: glossary, keep: glossaryKeep } = readGlossary(opts.glossary || DEFAULT_GLOSSARY);
  const findings = [];
  const add = (f) => findings.push(Object.assign({ level: "warning", locale: "en", key: "", ref: "", text: "" }, f));
  const short = (s, n = 180) => { const t = String(s).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

  /* Load every file of every locale once. */
  const files = { en: {}, de: {}, cy: {} };
  for (const loc of ["en", ...LOCALES]) for (const f of jsonFiles(path.join(content, loc))) {
    try { files[loc][f] = readJson(path.join(content, loc, f)); } catch (e) { add({ level: "error", check: "markup", reviewer: loc === "en" ? "editor" : loc, locale: loc, file: f, message: "not valid JSON: " + e.message }); }
  }
  const en = files.en;

  /* 1. Key parity (top-level files, emails/ and the simulations' folders) */
  const segs = {};
  for (const loc of LOCALES) {
    segs[loc] = fs.existsSync(path.join(content, loc)) ? TM.collect(loc, { content }) : [];
    const cats = new Intl.PluralRules(loc).resolvedOptions().pluralCategories;
    for (const f of parityFiles(content)) {
      const e = en[f], t = files[loc][f];
      if (!e) continue;
      if (!t) {
        if (!isWhole(f) || NOT_YET.test(f)) continue;   /* the simulations' folders hold only the files with text; tm.mjs lists them */
        add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, message: `no ${loc}/${f}: copy the English file as a draft to translate` });
        continue;
      }
      if (isWording(f)) {
        for (const [k, v] of Object.entries(e)) {
          if (ENGLISH_ONLY.test(k)) continue;
          const x = t[k];
          if (x === undefined) { add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: k, message: "missing key", text: short(isObj(v) ? v.other : v) }); continue; }
          if (isPlural(v) !== isPlural(x)) { add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: k, message: isPlural(v) ? "needs plural forms like the English" : "should be one text, as in English" }); continue; }
          if (isPlural(v)) { const lack = cats.filter((c) => typeof x[c] !== "string"); if (lack.length) add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: k, message: `plural forms missing for ${loc}: ${lack.join(", ")}` }); }
        }
        for (const k of Object.keys(t)) if (!(k in e)) add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: k, message: "extra key: not in English (remove it, or add it to English)" });
        continue;
      }
      if (DATA_FILES.has(f)) continue;
      /* items by id, both ways, at every level; extra keys the English does not have. The simulations' folders hold only
         the items with text (features/sim/data.js), so there a missing item is a missing text, found below. */
      const textOnly = !isWhole(f);
      const walk = (a, b, p) => {
        if (Array.isArray(a)) {
          if (!Array.isArray(b)) return;
          const byId = a.length && a.every((x) => isObj(x) && "id" in x);
          if (!byId) { a.forEach((x, i) => walk(x, b[i], p + "[@" + i + "]")); return; }
          for (const x of a) { const y = b.find((z) => isObj(z) && z.id === x.id); if (!y) { if (!textOnly) add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: p + "[" + x.id + "]", message: "missing item" }); } else walk(x, y, p + "[" + x.id + "]"); }
          for (const y of b) if (!isObj(y) || !a.some((x) => x.id === y.id)) add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: p + "[" + (isObj(y) ? y.id : "@") + "]", message: "extra item: not in English" });
          return;
        }
        if (isObj(a) && isObj(b)) {
          if (isPlural(a) || isPlural(b)) return;
          for (const k of Object.keys(b)) if (!(k in a) && !REVIEW_FIELDS.has(k)) add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: f, key: (p ? p + "." : "") + k, message: "extra key: not in English" });
          for (const k of Object.keys(a)) if (k in b && !["type", "version", "about"].includes(k)) walk(a[k], b[k], (p ? p + "." : "") + k);
        }
      };
      walk(e, t, "");
    }
    /* texts the English has and the translation does not (the item is there, its text is not) */
    for (const s of segs[loc]) {
      if (isWording(s.file) || !files[loc][s.file]) continue;
      if (/\.note$/.test(s.path) || /^[A-Z]{2,3}$|^[\d\s.,:+-]+$/.test(s.source) || /^about$|\.about$/.test(s.path)) continue;
      if (s.target === null || s.target === undefined) add({ level: "error", check: "parity", reviewer: loc, locale: loc, file: s.file, key: s.path, message: "missing text (the English is used): copy the English as a draft to translate", text: short(s.source) });
    }
  }

  /* 2. Placeholders and markup in translations: the translation memory's own check (tm.mjs structural) */
  for (const loc of LOCALES) for (const p of TM.structural(segs[loc], null)) {
    const m = /^([^#]+)#(\S+): (.*)$/.exec(p);
    add({ level: "error", check: "placeholder", reviewer: loc, locale: loc, file: m ? m[1] : "", key: m ? m[2] : "", message: m ? m[3] : p });
  }
  /* 3. Numbers: where both copies use digits, they are the same numbers */
  for (const loc of LOCALES) for (const s of segs[loc]) {
    if (typeof s.target !== "string" || !s.target.trim() || s.target === s.source) continue;
    const a = numbers(s.source), b = numbers(s.target);
    if (!a.length || !b.length) continue;
    const A = new Set(a), Bs = new Set(b), miss = [...A].filter((x) => !Bs.has(x)), extra = [...Bs].filter((x) => !A.has(x));
    if (miss.length || extra.length) add({ level: "error", check: "number", reviewer: loc, locale: loc, file: s.file, key: s.path, message: `numbers ${b.join(", ")} where the English has ${a.join(", ")}`, text: short(s.target) });
  }
  /* Texts still the same as the English (the repository's mark for a draft waiting to be translated) */
  for (const loc of LOCALES) for (const s of segs[loc]) if (s.state === "same") add({ check: "same-as-english", reviewer: loc, locale: loc, file: s.file, key: s.path, message: "the same as the English: translate it, or confirm it stays (a name)", text: short(s.source) });

  /* 4. Empty text, duplicate ids, markup: every file of every locale */
  for (const loc of ["en", ...LOCALES]) for (const [f, d] of Object.entries(files[loc])) {
    const who = loc === "en" ? "editor" : loc;
    const enStrings = loc === "en" ? null : en[f] ? new Map(strings(en[f]).map(([p, v]) => [p, v])) : null;
    for (const [p, v, k] of strings(d)) {
      if (REVIEW_FIELDS.has(k) || k === "about") continue;
      const wording = isWording(f);
      if (!v.trim()) {
        const enV = enStrings ? enStrings.get(p) : undefined;
        const wanted = loc === "en" ? (wording || REQUIRED_TEXT.has(k)) : typeof enV === "string" && enV.trim() !== "";
        if (wanted) add({ level: "error", check: "empty", reviewer: who, locale: loc, file: f, key: p, message: loc === "en" ? "empty text" : "empty, where the English has text", text: enV ? short(enV) : "" });
        continue;
      }
      if (!(wording || !notText(k, v)) || /^emails\//.test(f)) continue;
      for (const why of markupProblems(v, { wording })) add({ level: "error", check: "markup", reviewer: who, locale: loc, file: f, key: p, message: why, text: short(v) });
      for (const h of hrefs(v)) {
        if (/^https:\/\//.test(h)) continue;
        const page = h.split(/[?#]/)[0];
        if (!page || /^(javascript|data|http):/i.test(h) || !fs.existsSync(path.join(www, page))) add({ level: "error", check: "link", reviewer: who, locale: loc, file: f, key: p, message: `link to "${h}", which is not a page of the app` });
      }
    }
    /* ids are unique within each list */
    const dup = (v, p) => {
      if (Array.isArray(v)) {
        const seen = new Set();
        v.forEach((x, i) => { if (isObj(x) && x.id != null) { if (seen.has(x.id)) add({ level: "error", check: "duplicate-id", reviewer: who, locale: loc, file: f, key: p, message: `id "${x.id}" is used twice in this list` }); seen.add(x.id); } dup(x, p + "[" + (isObj(x) && x.id != null ? x.id : "@" + i) + "]"); });
      } else if (isObj(v)) for (const k of Object.keys(v)) dup(v[k], p ? p + "." + k : k);
    };
    dup(d, "");
  }

  /* 5. References in the content: lesson cards, skills, the simulation's lesson tags, sources and cards, screens, road
     stops and lessons named in the text */
  const T = targets(content, en);
  for (const [f, d] of Object.entries(en)) {
    if (/^emails\//.test(f)) continue;
    const fam = familyOf(f), cards = T.cards[fam] || T.cards.dog, skills = T.skills[fam] || T.skills.dog;
    const bad = (key, message) => add({ level: "error", check: "link", reviewer: "editor", file: f, key, message });
    const walk = (v, p, k) => {
      if (typeof v === "string") {
        if (k === "card" && cards && !/^sim\/|^kitsim\/|^lifeevents\//.test(f) && !cards.ids.has(v)) bad(p, `card "${v}" is not a card of ${fam === "dog" ? "lessons" : fam + "-lessons"}.json (l<n>-c<k> or l<n>-eyes)`);
        if (k === "skill" && skills && skills.size && !/^(sim|kitsim|lifeevents)\//.test(f) && !skills.has(v)) bad(p, `skill "${v}" is not in ${fam === "dog" ? "" : fam + "-"}skills.json`);
        if (k === "lesson" && /^(sim|kitsim|lifeevents)\//.test(f)) { const map = T.lessonMap[f.split("/")[0]]; if (map && !(v in map)) bad(p, `lesson tag "${v}" is not in ${f.split("/")[0]}/events.json lessonMap`); }
        if (k === "ref" && /^(sim|kitsim)\/scenarios/.test(f) && T.simCards.size && !T.simCards.has(v)) bad(p, `beat ref "${v}" is not a card in events.json`);
        if ((k === "go" || k === "goCompanion") && f === "lifecycle.json") {
          const m = /^stop:(\d+)$/.exec(v);
          if (m ? T.stops && !T.stops.has(+m[1]) : !views.has(v)) bad(p, m ? `road stop ${m[1]} does not exist` : `screen "${v}" is not a registered view`);
        }
        if (k === "template" && f === "lifecycle.json" && !en["emails/" + v + ".json"]) bad(p, `email template "${v}" is not in content/en/emails/`);
        return;
      }
      if (Array.isArray(v)) {
        if (k === "sourceIds" && T.simSources.size) for (const id of v) if (typeof id === "string" && !T.simSources.has(id)) bad(p, `source "${id}" is not in sim/sources.json or kitsim/sources.json`);
        const byId = v.length && v.every((x) => isObj(x) && "id" in x);
        v.forEach((x, i) => walk(x, p + (byId ? "[" + x.id + "]" : "[@" + i + "]"), k));
        return;
      }
      if (isObj(v)) for (const kk of Object.keys(v)) walk(v[kk], p ? p + "." + kk : kk, kk);
    };
    walk(d, "", "");
    /* the Road's stops list lessons (l<n>) and the road items named in the same file's roadItems */
    if (/^(cat-|rescue-)?road\.json$/.test(f) && Array.isArray(d.items)) {
      const named = new Set((d.roadItems || []).map((x) => x.id)), ls = (T.cards[fam] || T.cards.dog || { lessons: new Set() }).lessons;
      for (const st of d.items) for (const id of st.items || []) {
        const m = /^l(\d+)$/.exec(id);
        if (m ? ls.size && !ls.has(+m[1]) : !named.has(id)) bad("items[" + st.id + "].items", m ? `lesson ${m[1]} does not exist` : `road item "${id}" is not in roadItems`);
      }
    }
    for (const map of f === "sim/events.json" || f === "kitsim/events.json" ? [d.lessonMap || {}] : []) {
      const lessons = (f.startsWith("kitsim") ? T.cards.cat : T.cards.dog) || T.cards.dog;
      for (const [tag, n] of Object.entries(map)) if (lessons && !lessons.lessons.has(+n)) bad("lessonMap." + tag, `lesson ${n} does not exist`);
    }
  }
  /* "lesson 7" in English text: a lesson that exists */
  const lessonCount = (fam) => (T.cards[fam] || T.cards.dog || { lessons: new Set() }).lessons;

  /* 6. English: the warnings, item by item (the review plan's units, so findings carry the review sheet id and go to
     the reviewers the item already needs), then the wording files key by key */
  const { P, units } = await L.collect(content, "en");
  const spell = usSpellings(content);
  const spellRx = spell.map.size ? new RegExp(B + "(" + [...spell.map.keys()].sort((a, b) => b.length - a.length).map(esc).join("|") + ")" + E, "giu") : null;
  const gloss = glossary.map((g) => ({ g, rx: new RegExp(B + "(" + g.avoid.sort((a, b) => b.length - a.length).map((w) => esc(w).replace(/[- ]/g, "[- ]")).join("|") + ")" + E, "giu") }));
  const texts = [];
  for (const u of units) {
    const f = u.file + ".json";
    if (DATA_FILES.has(f) || (DATA_KEYS[f] && DATA_KEYS[f].has(u.key))) continue;
    /* cited sources keep their published titles */
    const own = P.texts(u.item).filter((s) => !(isObj(u.item) && u.item.url && s === u.item.title));
    if (!own.length) continue;
    const roles = u.roles || [];
    texts.push({ file: f, ref: u.ref, key: "", list: own, roles, sourceTitle: /(^|\/)sources$/.test(u.file) });
  }
  for (const [f, d] of Object.entries(en)) {
    if (!isWording(f)) continue;
    for (const [k, v] of Object.entries(d)) texts.push({ file: f, ref: "", key: k, list: isObj(v) ? Object.values(v).filter((x) => typeof x === "string") : typeof v === "string" ? [v] : [], roles: [], wording: true });
  }
  for (const x of texts) {
    const where = { file: x.file, ref: x.ref, key: x.key };
    const joined = x.list.join("\n");
    /* long sentences */
    for (const s of x.list.flatMap(sentences)) { const n = words(s).length; if (n > longSentence) add(Object.assign({ check: "long-sentence", reviewer: "editor", message: `${n} words in one sentence`, text: short(s, 240) }, where)); }
    /* reading level, over the whole item */
    const prose = x.list.filter((t) => words(t).length >= 4 && /[.!?…]["”’)]?\s*$/.test(t.trim())).join("\n");
    const r = readingEase(prose);
    if (r.words >= minWords && r.ease < minEase) add(Object.assign({ check: "reading-level", reviewer: "editor", message: `reading ease ${r.ease} (below ${minEase}: harder than about age 12; ${r.words} words, ${r.sentences} sentences)`, text: short(prose, 240) }, where));
    if (x.sourceTitle) continue;
    const clean = withoutKept(joined, spell.keep.concat(glossaryKeep));
    /* US spellings */
    if (spellRx) for (const m of clean.matchAll(spellRx)) add(Object.assign({ check: "us-spelling", reviewer: "editor", message: `"${m[1]}": British spelling is "${spell.map.get(m[1].toLowerCase())}"`, text: short(context(joined, m.index)) }, where));
    /* glossary */
    for (const { g, rx } of gloss) for (const m of clean.matchAll(rx)) add(Object.assign({ check: "glossary", reviewer: "editor", message: `"${m[1]}": the glossary says "${g.use}"${g.note ? " (" + g.note + ")" : ""}`, text: short(context(joined, m.index)) }, where));
    /* claim words */
    for (const c of CLAIMS) {
      const m = c.rx.exec(clean);
      if (!m) continue;
      const to = new Set();
      if (c.kind === "legal") to.add("legal");
      else {
        if (x.roles.includes("vet") || x.roles.includes("behaviourist")) to.add("vet");
        if (x.roles.includes("legal")) to.add("legal");
        if (c.kind === "health" && !to.size) to.add("vet");
      }
      if (!to.size) to.add("editor");
      for (const rv of to) add(Object.assign({ check: "claim", reviewer: rv, message: `"${m[0]}": ${c.kind === "legal" ? "a statement about the law: check it is right for every place it is shown" : c.kind === "health" ? "a health claim: check it is supported" : "an absolute statement: check it holds in every case"}`, text: short(context(joined, m.index)) }, where));
    }
    /* "lesson N" in the text */
    for (const m of clean.matchAll(/\blesson (\d+)\b/gi)) { const ls = lessonCount(familyOf(x.file)); if (ls.size && !ls.has(+m[1])) add(Object.assign({ level: "error", check: "link", reviewer: "editor", message: `"${m[0]}": there is no lesson ${m[1]}`, text: short(context(joined, m.index)) }, where)); }
  }

  /* 7. Consistency (docs/content-consistency.md): the same claim in the same words everywhere. Errors, because each
     rule stands for a mistake that shipped once: a banned phrase in any English text (content, emails, the
     simulations and the site's pages), a room or place label in the wrong case, a Road stop or lesson title that asks
     a question without a question mark. */
  const pageTexts = opts.pages !== undefined ? opts.pages : sitePages(www);
  const enTexts = [];
  for (const [f, d] of Object.entries(en)) {
    if (DATA_FILES.has(f)) continue;
    for (const [p, v, k] of strings(d)) if (!REVIEW_FIELDS.has(k) && k !== "about" && !(DATA_KEYS[f] && DATA_KEYS[f].has(p.split(/[.[]/)[0]))) enTexts.push({ file: f, key: p, text: v });
  }
  for (const pg of pageTexts) enTexts.push({ file: pg.file, key: "", text: pg.text });
  for (const x of enTexts) for (const b of bannedIn(x.text)) add({ level: "error", check: "banned-phrase", reviewer: b.reviewer, file: x.file, key: x.key, message: `"${b.match}": ${b.why}`, text: short(context(x.text, b.at)) });
  for (const loc of ["en", ...LOCALES]) {
    const who = loc === "en" ? "editor" : loc;
    for (const [f, d] of Object.entries(files[loc])) {
      if (isWording(f)) {
        for (const [k, v] of Object.entries(d)) if (typeof v === "string" && LABEL_KEYS.test(k)) for (const why of labelCase(v, loc)) add({ level: "error", check: "label-case", reviewer: who, locale: loc, file: f, key: k, message: why, text: short(v) });
        continue;
      }
      /* the simulations' room names are used inside sentences ("Carried to the {room}"): lower case where the language
         does not capitalise nouns (German does) */
      if (/^(sim|kitsim)\/rooms\.json$/.test(f) && loc !== "de" && Array.isArray(d.items)) for (const r of d.items) {
        if (r && typeof r.label === "string" && /^\p{Lu}/u.test(r.label)) add({ level: "error", check: "label-case", reviewer: who, locale: loc, file: f, key: "items[" + r.id + "].label", message: "a room name used inside a sentence starts with a small letter (the room buttons show it in sentence case)", text: short(r.label) });
      }
      /* titles phrased as questions end with a question mark, in English and in every translation of one */
      if (TITLED.test(f)) for (const [p, title, enTitle] of titlesOf(d, en[f])) {
        const asks = (s) => /\?\s*$/.test(s);
        if (loc === "en" ? QUESTION_START.test(title) && !asks(title) : typeof enTitle === "string" && asks(enTitle) && !asks(title))
          add({ level: "error", check: "question-mark", reviewer: who, locale: loc, file: f, key: p, message: loc === "en" ? "a title phrased as a question ends with a question mark" : "the English title is a question: end the translation with a question mark too", text: short(title) });
      }
    }
  }

  /* 8. External links, by domain (never fetched) */
  for (const loc of ["en", ...LOCALES]) for (const [f, d] of Object.entries(files[loc])) for (const [p, v] of strings(d)) {
    for (const m of String(v).matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) {
      let host = "";
      try { host = new URL(m[0]).hostname.replace(/^www\./, ""); } catch (e) { host = "(not a valid address)"; }
      add({ check: "external-link", reviewer: "editor", locale: loc, file: f, key: p, message: host, text: m[0].replace(/[.,;:]+$/, "") });
    }
  }

  /* 9. Hard-coded English in the app's code (www/js/app): text a person sees written into a .js file instead of a
     wording key, so German and Welsh show it in English (scripts/js-english.mjs, with its allowlist). */
  const appDir = path.join(www, "js/app"), allow = opts.jsAllow || (path.resolve(www) === path.resolve(WWW) ? JS.ALLOW : {});
  const js = JS.scan(appDir, allow);
  for (const f of js) if (!f.allowed) add({ level: "error", check: "hardcoded", reviewer: "editor", file: "js/app/" + f.file, key: "line " + f.line, message: f.why === "unreadable" ? "this file could not be read (scripts/js-english.mjs)" : "English written into the code: move it to a wording key (t(...)) in content/{en,de,cy}/strings*.json, or add it to the allowlist in scripts/js-english.mjs with the reason it is not shown", text: f.text });
  for (const u of JS.unusedAllows(js, allow)) add({ level: "error", check: "hardcoded", reviewer: "editor", file: "js/app/" + u.file, message: "an allowlist entry in scripts/js-english.mjs that matches nothing any more: remove it", text: u.text });

  return { findings, counts: countsOf(findings), meta: { minEase, longSentence, minWords, glossary: glossary.length, usSpellings: spell.map.size } };
}

/* Which keys hold reader-facing text in a content file: the translation memory's rule (features/langs/text.js NOT_TEXT
   and identifiers), so the lint and tm agree. */
const TEXT_NOT = (await import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(path.join(WWW, "js/app/features/langs/text.js"), "utf8")).toString("base64"))).NOT_TEXT;
const notText = (k, v) => TEXT_NOT.has(k) || /^[a-z0-9][a-z0-9_.:/-]*$/.test(v);

function context(s, at, n = 70) {
  const a = Math.max(0, at - n), b = Math.min(s.length, at + n);
  return (a > 0 ? "…" : "") + s.slice(a, b).trim() + (b < s.length ? "…" : "");
}

export function countsOf(findings) {
  const c = { errors: 0, warnings: 0, byReviewer: {}, byCheck: {} };
  for (const f of findings) {
    c[f.level === "error" ? "errors" : "warnings"]++;
    const r = (c.byReviewer[f.reviewer] = c.byReviewer[f.reviewer] || { errors: 0, warnings: 0 });
    r[f.level === "error" ? "errors" : "warnings"]++;
    const k = (c.byCheck[f.check] = c.byCheck[f.check] || { errors: 0, warnings: 0 });
    k[f.level === "error" ? "errors" : "warnings"]++;
  }
  return c;
}

/* ---------- Report ---------- */
const cell = (s) => String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const whereOf = (f) => `${f.locale !== "en" ? f.locale + "/" : ""}${f.file}${f.ref ? " " + f.ref : ""}${f.key ? "#" + f.key : ""}`;
const ORDER = ["vet", "legal", "de", "cy", "editor"];
const INTRO = {
  vet: "Claim words in items you review: absolute statements (always, never, guaranteed) and health claims (cure). Check each holds in every case, or say how to soften it. The id is the item's id in your review sheet.",
  legal: "Statements about the law (illegal, the law requires, by law) anywhere, and absolute statements in items about the law. Check each is right for every place it is shown.",
  de: "Structural problems in the German copy (missing keys, placeholders, numbers), then texts that are still the same as the English: translate them, or confirm they stay (names).",
  cy: "Structural problems in the Welsh copy (missing keys, placeholders, numbers), then texts that are still the same as the English: translate them, or confirm they stay (names).",
  editor: "Errors in the English, then long sentences, reading level, US spellings, glossary terms, claim words in the app's own wording, and every external link by domain. Long sentences and reading level are a guide: shorten where it helps, never at the cost of what a specialist approved.",
};
export function reportMd(res) {
  const { findings, counts, meta } = res;
  const out = ["# Content lint report", "",
    "Written by `npm run content:lint -- --report` (scripts/content-lint.mjs; how to use it: docs/content-lint.md). Do not edit by hand: fix the content and run it again.", "",
    `**${counts.errors} errors, ${counts.warnings} warnings.** Errors fail CI; warnings are for the reviewers below.`, "",
    "| Reviewer | Errors | Warnings |", "|---|---:|---:|"];
  for (const r of ORDER) { const c = counts.byReviewer[r] || { errors: 0, warnings: 0 }; out.push(`| [${REVIEWERS[r]}](#${REVIEWERS[r].toLowerCase().replace(/ /g, "-")}) | ${c.errors} | ${c.warnings} |`); }
  out.push("", "| Check | Errors | Warnings |", "|---|---:|---:|");
  for (const [k, label] of Object.entries(CHECKS)) { const c = counts.byCheck[k]; if (c) out.push(`| ${label} | ${c.errors} | ${c.warnings} |`); }
  out.push("", `Settings: a long sentence is over ${meta.longSentence} words; reading ease is flagged below ${meta.minEase} for items of ${meta.minWords} words or more; ${meta.usSpellings} US spellings from the US edition's list; ${meta.glossary} glossary terms (docs/content-glossary.md).`);
  for (const r of ORDER) {
    const mine = findings.filter((f) => f.reviewer === r);
    out.push("", `## ${REVIEWERS[r]}`, "", INTRO[r], "");
    if (!mine.length) { out.push("Nothing to look at."); continue; }
    const groups = new Map();
    for (const f of mine) { const g = (f.level === "error" ? "Errors: " : "") + CHECKS[f.check]; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(f); }
    const keys = [...groups.keys()].sort((a, b) => (b.startsWith("Errors") - a.startsWith("Errors")));
    for (const g of keys) {
      const list = groups.get(g);
      out.push(`### ${g} (${list.length})`, "");
      if (g === CHECKS["external-link"]) {
        const by = new Map();
        for (const f of list) { if (!by.has(f.message)) by.set(f.message, []); by.get(f.message).push(f); }
        out.push("| Domain | Links | Where (file and key) |", "|---|---:|---|");
        for (const [host, l] of [...by.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
          const shown = l.slice(0, 12).map((f) => `${whereOf(f)}: ${f.text}`), more = l.length > 12 ? [`… and ${l.length - 12} more`] : [];
          out.push(`| ${cell(host)} | ${l.length} | ${cell(shown.concat(more).join("; "))} |`);
        }
        out.push("");
        continue;
      }
      out.push("| Where | Finding | Text |", "|---|---|---|");
      for (const f of list) out.push(`| ${cell(whereOf(f))} | ${cell(f.message)} | ${cell(f.text)} |`);
      out.push("");
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

/* ---------- Command line ---------- */
export async function main(argv = process.argv.slice(2)) {
  const o = {};
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (!a.startsWith("--")) continue; const k = a.slice(2); if (["report", "all", "json"].includes(k)) o[k] = true; else o[k] = argv[++i]; }
  const res = await lint({ content: o.content, glossary: o.glossary, minEase: o["min-ease"] });
  if (o.json) { console.log(JSON.stringify(res, null, 1)); return res.counts.errors ? 1 : 0; }
  const { counts } = res;
  console.log(`Content lint: ${counts.errors} errors, ${counts.warnings} warnings`);
  for (const r of ORDER) { const c = counts.byReviewer[r]; if (c) console.log(`  ${REVIEWERS[r].padEnd(22)} ${String(c.errors).padStart(4)} errors ${String(c.warnings).padStart(6)} warnings`); }
  for (const f of res.findings) if (f.level === "error" || o.all) console.log(`${f.level === "error" ? "ERROR" : "warn "} [${f.check}] ${whereOf(f)}: ${f.message}${f.text ? "  «" + f.text + "»" : ""}`);
  if (o.report) {
    const out = path.resolve(o.out || DEFAULT_REPORT);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, reportMd(res));
    console.log("Wrote " + path.relative(process.cwd(), out));
  }
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Content lint\n\n${counts.errors} errors, ${counts.warnings} warnings (report: npm run content:lint -- --report)\n\n`);
  return counts.errors ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main().then((c) => process.exit(c), (e) => { console.error((e && e.stack) || e); process.exit(1); });
