#!/usr/bin/env node
/* Hard-coded English in the app's code: text a person sees or hears (a heading, a button label, a status word, an
   aria-label, a toast, an error message) written into www/js/app as an English string instead of a wording key
   (t("...") with the text in www/content/<locale>/strings*.json). Such text stays English in German and Welsh.
   See docs/content-lint.md ("Hard-coded English"); the content lint runs it (an error), so it runs in CI's checks job.

     node scripts/js-english.mjs              list what it finds in www/js/app (exit 1 if anything is not allowed)
     node scripts/js-english.mjs --all        also list what the allowlist lets through, with the reason

   How it reads the code. It finds every string in a .js file ("...", '...' and `...`, the parts of a template between
   ${...}), skipping comments and regular expressions, and keeps:
   - in HTML (a string or template with a tag in it): the text between tags, and the values of aria-label, title,
     placeholder, alt, aria-description, aria-roledescription, aria-valuetext and label;
   - a string a ${...} of HTML gives as its value, in the text or in one of those attributes (`<b>${on ? "On" : "Off"}`,
     `placeholder="${x || "Your name"}"`), but not one handed to a function that builds HTML, nor a class or a data-;
   - a string passed to something that shows or reads it out, directly or as a branch of ?: or the fallback of ||
     (say, toast, announce, alert, confirm, prompt, status; a .textContent, .innerText, .title, .placeholder, .ariaLabel,
     .msg or .label assignment; setAttribute("aria-label" | "title" | "placeholder" | "alt", ...); a msg, message, label,
     title, status or text field), unless it is a lower-case name such as a key;
   - any other string that reads as an English sentence (words with a capital or an ending: "Saving...", "Not now",
     "Try again.").
   A kept text is English when it has a word of two or more letters once placeholders, entities, colours and numbers
   are taken out. Not user-facing on purpose, and so not reported: console messages, thrown errors (for developers),
   analytics events, comparisons (e.key === "Escape"), CSS, selectors, class lists, keys and anything in a comment.
   The generated copies of the English content (*.generated.js) are skipped: their text is shown through the content
   files, which are translated. A quote that runs past the end of its line is reported as "unreadable", so a misread
   file is fixed here instead of going unchecked.

   What is allowed anyway is in ALLOW below, by file and exact text, each with its reason (a brand name, a language's
   own name, a developer-only screen). A new entry needs a reason a reviewer can check. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP = path.join(REPO, "www/js/app");

/* ---------- Tokenizer: the strings of a JS file ---------- */
const HTML_RX = /<\/?([a-z][\w-]*|\u0001)[\s>/\u0001]|<\/?[a-z][\w-]*$/i;
/* Each string as { text, line, before, inHtml, kind }: text is the literal's content with ${...} parts replaced by
   \u0001; before is the code just before it (up to 60 characters, comments removed); inHtml says where it is when it
   is inside a ${...} of an HTML template: "text" (`<b>${on ? "On" : "Off"}</b>`), "attr:<name>" (inside an
   attribute's value) or "tag" (between the attributes); false elsewhere. */
function htmlPlace(s) {
  const lt = s.lastIndexOf("<"), gt = s.lastIndexOf(">");
  if (lt <= gt) return "text";
  const m = /([\w:-]+)\s*=\s*(["'])[^"']*$/.exec(s.slice(lt));
  return m ? "attr:" + m[1].toLowerCase() : "tag";
}
const REGEX_BEFORE = /(^|[(,=:[!&|?{};+\-*%<>~^]|\b(return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await))\s*$/;
export function stringsOf(src) {
  const out = [];
  let i = 0, line = 1, code = "", inHtml = false;
  const n = src.length;
  const push = (text, kind, start) => out.push({ text, kind, line: start, before: code.slice(-60), inHtml });
  function readQuoted(q) {
    const start = line; let s = ""; i++;
    while (i < n && src[i] !== q) {
      if (src[i] === "\\") { s += unescape1(src[i + 1]); i += 2; continue; }
      if (src[i] === "\n") { line++; out.unreadable = out.unreadable || start; }   /* a quote never closed: the reading went wrong */
      s += src[i++];
    }
    i++;
    return { s, start };
  }
  function readTemplate() {
    const start = line, outer = inHtml; let s = ""; i++;
    while (i < n && src[i] !== "`") {
      if (src[i] === "\\") { s += unescape1(src[i + 1]); i += 2; continue; }
      if (src[i] === "$" && src[i + 1] === "{") {
        i += 2; s += "\u0001";
        /* strings in a ${...} of a template that is HTML so far are shown, unless the code says otherwise */
        const saved = code, wasHtml = inHtml; code = ""; inHtml = HTML_RX.test(s) ? htmlPlace(s) : outer;
        readCode("}");
        code = saved + "${}"; inHtml = wasHtml;
        i++;
        continue;
      }
      if (src[i] === "\n") line++;
      s += src[i++];
    }
    i++;
    return { s, start };
  }
  /* Reads code up to an unmatched close (or the end), collecting strings on the way. */
  function readCode(close) {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === "\n") { line++; code += c; i++; continue; }
      if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); const body = src.slice(i, e < 0 ? n : e + 2); line += (body.match(/\n/g) || []).length; i = e < 0 ? n : e + 2; code += " "; continue; }
      if (c === '"' || c === "'") { const b = code; const { s, start } = readQuoted(c); code = b; push(s, "q", start); code += c + (/^[\w-]{1,24}$/.test(s) ? s : "") + c; continue; }   /* a short name stays in the code: setAttribute("aria-label", ...) */
      if (c === "`") { const b = code; const { s, start } = readTemplate(); code = b; push(s, "t", start); code += "``"; continue; }
      if (c === "/" && REGEX_BEFORE.test(code)) {
        /* a regular expression: skip to its closing slash (not inside a [...] class) */
        i++; let cls = false;
        while (i < n && src[i] !== "\n") { const x = src[i]; if (x === "\\") { i += 2; continue; } if (x === "[") cls = true; else if (x === "]") cls = false; else if (x === "/" && !cls) break; i++; }
        i++; while (i < n && /[a-z]/i.test(src[i])) i++;
        code += "/re/"; continue;
      }
      if (close && (c === "{" || c === "(" || c === "[")) depth++;
      if (close && (c === "}" || c === ")" || c === "]")) { if (depth === 0 && c === close) return; depth--; }
      code += c; i++;
      if (code.length > 400) code = code.slice(-200);
    }
  }
  readCode(null);
  return out;
}
function unescape1(c) { return c === "n" ? "\n" : c === "t" ? "\t" : c === undefined ? "" : c; }

/* ---------- What a person would see ---------- */
const SHOWN_ATTRS = new Set(["aria-label", "title", "placeholder", "alt", "aria-description", "aria-roledescription", "aria-valuetext", "label"]);
/* The texts of an HTML string: the runs between tags and the shown attributes' values. A string that starts in the
   middle of a tag (`" class="x">Text`) is read from its first ">". */
export function htmlTexts(s) {
  const out = [];
  let st = "text", buf = "", val = "";
  const firstGt = s.indexOf(">"), firstLt = s.indexOf("<");
  if (firstGt >= 0 && (firstLt < 0 || firstGt < firstLt) && /^[^<>]*=\s*["']?[^<>]*$|^\s*\u0001?\s*["']?\s*$|^[\s\w"'=\u0001-]*$/.test(s.slice(0, firstGt))) {
    /* the start is inside a tag: its attributes still count */
    tagAttrs(s.slice(0, firstGt), out);
    s = s.slice(firstGt + 1);
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (st === "text") {
      if (c === "<" && /[a-z/!\u0001]/i.test(s[i + 1] || "")) { if (buf.trim()) out.push(buf); buf = ""; st = "tag"; val = ""; continue; }
      buf += c;
    } else { /* tag */
      if (c === '"' || c === "'") { const e = s.indexOf(c, i + 1); val += s.slice(i, e < 0 ? s.length : e + 1); i = e < 0 ? s.length : e; continue; }
      if (c === ">") { tagAttrs(val, out); st = "text"; buf = ""; continue; }
      val += c;
    }
  }
  if (st === "text" && buf.trim()) out.push(buf);
  else if (st === "tag") tagAttrs(val, out);
  return out;
}
function tagAttrs(t, out) {
  for (const m of t.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) if (SHOWN_ATTRS.has(m[1].toLowerCase())) out.push(m[3] != null ? m[3] : m[4]);
}
/* English words in a text once placeholders, entities, numbers and symbols are taken out. */
export function englishIn(text) {
  const t = String(text).replace(/\u0001/g, " ").replace(/&[#\w]+;/g, " ").replace(/\{[\w.]+\}/g, " ").replace(/#[0-9a-f]{3,8}\b/gi, " ");
  return /[A-Za-z]{2,}/.test(t) && !/^[\s\W\d]*$/.test(t);
}
/* Code that shows or reads out the string that follows; the string may be one branch of a ?: or the fallback of ||. */
const SINK_BEFORE = /(\b(say|toast|announce|alert|confirm|prompt|status|setStatus|notice|flash|speak|showError|showMsg|message)\(|\.(textContent|innerText|title|placeholder|ariaLabel|msg|label)\s*=(?!=)|setAttribute\(\s*["'](aria-label|title|placeholder|alt)["']\s*,|\b(msg|message|label|title|status|text)\s*:)\s*([^();=]*(\?|:|\|\||\?\?)\s*)?$/;
/* Code before a string that is never shown: developers' messages, events, selectors, classes, keys, comparisons. */
const NOT_SHOWN_BEFORE =/(console\.\w+\(|\bError\(|throw\s+|track\(|trackEvent\(|import\(|querySelector(All)?\(|\$\$?\(|closest\(|matches\(|createElement(NS)?\(|addEventListener\(|removeEventListener\(|dispatchEvent\(new \w+\(|classList\.\w+\(|className\s*[+]?=\s*|setAttribute\(\s*["'](?!aria-label|title|placeholder|alt)[\w-]+["']\s*,\s*|getAttribute\(|\b[tT]\(|hasT\(|localStorage\.\w+\(|sessionStorage\.\w+\(|fetch\(|postMessage\(|getItem\(|setItem\(|style\.\w+\s*=\s*|cssText\s*=\s*|\.style\s*=\s*|loadCss\(|registerView\(|\b(on|later|warn|log|debug|info)\(|\bkey\s*===?\s*|\bcode\s*===?\s*|\btype\s*===?\s*|\.key\s*===?\s*|\.code\s*===?\s*)\s*$/;
/* A sentence: words with a space between them and either a capital at the start or an ending (. ! ? … ...). */
const SENTENCE = (t) => /^[A-Z][a-z']+([ ,;:–—-]+[A-Za-z'’]+)+[.!?…:]*\s*$/.test(t.trim()) || /^[A-Za-z][\w'’ ,;:-]*[A-Za-z](\.\.\.|…|[.!?])$/.test(t.trim()) && /\s/.test(t.trim()) || /^[A-Z][a-z]+(\.\.\.|…)$/.test(t.trim());
const CSS = (t) => /[\w)\]*-]\s*\{[^{}]*:[^{}]*\}/.test(t) || /^@(media|keyframes|supports|font-face)\b/.test(t);
const CODEY = (t) => CSS(t) || /^[\w$.#:\[\]=>~+*()\-/]+$/.test(t) && !/^[A-Z][a-z]+(\.\.\.|[.!?])$/.test(t) || /^[\w-]+( [\w-]+)*$/.test(t) && !/[A-Z]/.test(t) && !/\s/.test(t);

/* The findings in one file's source: { line, text, why }. */
export function scanSource(src) {
  const found = [], all = stringsOf(src);
  /* A quote that runs past the end of its line means the file was misread (a regular expression taken for a
     division, or the reverse): reported, so the reading is fixed rather than the rest of the file going unchecked. */
  if (all.unreadable) found.push({ line: all.unreadable, text: "(this file could not be read from here: fix scripts/js-english.mjs)", why: "unreadable" });
  for (const s of all) {
    const before = s.before.replace(/\s+/g, " ");
    if (NOT_SHOWN_BEFORE.test(before)) continue;
    if (HTML_RX.test(s.text)) {
      for (const x of htmlTexts(s.text)) {
        const parts = x.split("\u0001").map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
        for (const p of parts) if (englishIn(p) && !/^[\s\W\d]*$/.test(p) && !/^[;:,.)(\]\[ ]*[a-z]?$/i.test(p)) found.push({ line: s.line, text: p, why: "html" });
      }
      continue;
    }
    const parts = s.text.split("\u0001").map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
    const sink = SINK_BEFORE.test(before);
    /* in the text of HTML, a string the ${...} gives as its value ("On" in ${on ? "On" : "Off"} or ${x || "None"}), not
       one handed to a function that builds the HTML (an attribute, a colour) */
    const place = s.inHtml, value = /(^|[?:]|\|\||\?\?)\s*$/.test(before);
    const shownPlace = place === "text" ? value : typeof place === "string" && SHOWN_ATTRS.has(place.slice(5));
    if (place && place !== "text" && !shownPlace && !sink) continue;   /* a class, an id, a data- attribute, a tag's name: not shown */
    for (const p of parts) {
      if (!englishIn(p) || CSS(p)) continue;
      if (sink && !/^[a-z0-9_.:/-]+$/.test(p)) found.push({ line: s.line, text: p, why: "shown" });
      else if (shownPlace && !/^[a-z0-9_.:/-]+$/.test(p) && !/^[A-Z][A-Z0-9_]+$/.test(p)) found.push({ line: s.line, text: p, why: "html" });
      else if (!CODEY(p) && SENTENCE(p)) found.push({ line: s.line, text: p, why: "sentence" });
    }
  }
  return found;
}

function jsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) out.push(...jsFiles(p)); else if (f.endsWith(".js")) out.push(p); }
  return out;
}

/* ---------- Allowed on purpose ---------- */
/* The product's name (www/brand.json, so it follows a rebrand), where the code has it as the fallback for BRAND.name.
   Listed only when the reader reports the name at all: a name of two words reads as an English sentence,
   a one-word name does not, and an entry that matches nothing would be stale. */
const BRAND_NAME = (() => { try { return JSON.parse(fs.readFileSync(path.join(REPO, "www/brand.json"), "utf8")).name || ""; } catch { return ""; } })();
const brandName = (byFile) => (BRAND_NAME && scanSource(JSON.stringify(BRAND_NAME) + ";").length
  ? Object.fromEntries(Object.entries(byFile).map(([file, why]) => [file, { [BRAND_NAME]: why }])) : {});

/* file (relative to www/js/app) → { text: reason }. "*" as the text allows the whole file (a developer-only screen). */
export const ALLOW = {
  ...brandName({
    "features/meetups/index.js": "the brand name, the fallback when config.js has none (BRAND.name)",
    "features/meetups/rules.js": "the brand name, the fallback for the calendar file's organiser"
  }),
  "main.js": {
    "Could not load the course": "shown when the content files cannot load, so the wording file may be what failed (loadFailed); docs/i18n/translation-gaps.md",
    "Check your connection and try again.": "as above: the screen for content that failed to load",
    "Try again": "as above: the screen for content that failed to load",
  },
  "features/backers.js": { "XXXX-XXXX-XXXX-XXXX": "the backer code's format as a placeholder, the same in every language" },
  "features/experiments/model.js": { "*": "the admin console's experiment builder: English only, like the rest of the console" },
  "features/pilot/store.js": { "Samsung Internet": "a browser's name in the details attached to pilot feedback (for the team, never shown)" },
  "features/polish/linkmap.js": {
    "Certificate check": "a comment in the apple-app-site-association file, never shown",
    "Partner invitation": "a comment in the apple-app-site-association file, never shown",
    "Household invitation": "a comment in the apple-app-site-association file, never shown",
    "Hand-over link": "a comment in the apple-app-site-association file, never shown",
  },
  "features/review-plan.js": { "*": "the content review plan's roles and areas, as in the reviewers' packs and sheets (docs/content-review.md); in the app only in review mode, the team's tool" },
};
/* Generated copies of the English content (features/sim/defaults.generated.js, features/kitsim/data.generated.js):
   the app shows their text through the content files, which German and Welsh translate. */
export const GENERATED = /\.generated\.js$/;

/* Every finding in a folder (default www/js/app): { file, line, text, why, allowed, reason }. */
export function scan(dir = APP, allow = ALLOW) {
  const out = [];
  for (const f of jsFiles(dir)) {
    if (GENERATED.test(f)) continue;
    const rel = path.relative(dir, f).split(path.sep).join("/");
    const a = allow[rel] || {};
    for (const x of scanSource(fs.readFileSync(f, "utf8"))) {
      const reason = a["*"] || a[x.text];
      out.push(Object.assign({ file: rel, allowed: !!reason, reason: reason || "" }, x));
    }
  }
  return out;
}

/* Allow entries that no longer match anything (so the list does not grow stale). */
export function unusedAllows(found, allow = ALLOW) {
  const used = new Set(found.filter((f) => f.allowed).map((f) => f.file + "\n" + (allow[f.file]["*"] ? "*" : f.text)));
  const out = [];
  for (const [file, texts] of Object.entries(allow)) for (const text of Object.keys(texts)) if (!used.has(file + "\n" + text)) out.push({ file, text });
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = process.argv.includes("--all");
  const found = scan();
  const bad = found.filter((f) => !f.allowed), stale = unusedAllows(found);
  for (const f of found) if (!f.allowed || all) console.log(`${f.allowed ? "allowed" : "ENGLISH"} www/js/app/${f.file}:${f.line} [${f.why}] «${f.text}»${f.allowed ? "  (" + f.reason + ")" : ""}`);
  for (const s of stale) console.log(`UNUSED  allowlist entry www/js/app/${s.file}: «${s.text}»`);
  console.log(`Hard-coded English: ${bad.length} not allowed, ${found.length - bad.length} allowed, ${stale.length} unused allowlist entries`);
  process.exitCode = bad.length || stale.length ? 1 : 0;   /* not process.exit: a piped listing would be cut short */
}
