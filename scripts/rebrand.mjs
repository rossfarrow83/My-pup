#!/usr/bin/env node
/* Rebrand the whole product with one command (docs/rebrand.md). "Trial Run" is a working name: when the real name is
   chosen, this changes it everywhere a person can see it, on a new branch, in one commit for review. Never pushes.

     npm run rebrand -- --name "Paw Permit" [--short "Paw Permit"] [--title "Paw Permit"] [--domain pawpermit.example]
                        [--app-id com.pawpermit.app] [--logo path/to/logo.svg|png] [--slug paw-permit] [--dry-run]
     npm run rebrand -- --scan [--json]     only list every remaining "Trial Run" / trialrun / TrialRun, by category

   --name     the product name: in the app, the web pages, emails, notifications, the native apps, docs (at most 30
              characters: the App Store and Google Play limit for an app's name)
   --short    the name under the home-screen icon (iOS shows about 12 characters); default: --name
   --title    the browser tab title (brand.json title); default: --name
   --domain   the site's own domain (no https://): siteUrl, the Workers' SITE_URL and allowed origins, app link hosts,
              the support and security contact addresses (support@ and security@ the domain)
   --app-id   the iOS bundle id and Android application id (reverse DNS, like com.pawpermit.app); the Android Java
              package moves with it
   --logo     the chosen logo (SVG, or a square PNG of at least 1024 px): every app icon and splash screen is drawn from
              it with scripts/app-icons.mjs (needs Playwright: NODE_PATH=$(npm root -g))
   --slug     the lower-case form used in file names (default: from --name, e.g. "paw-permit")
   --dry-run  show what would change, change nothing (no branch, no files, no commit)

   What it does, in order:
   1. Checks the input, and that the working copy has no unsaved edits and is not on main or master.
   2. Makes the branch rebrand/<slug> (or stays on it when run again).
   3. Rewrites the name (and app id, domain, notification icon, download file names) in every text file it may change,
      sets the home-screen names in the native projects, moves the Android Java package, and writes www/brand.json.
   4. Runs the generators that copy the brand: scripts/brand.mjs, seo-pages.mjs, site-pages.mjs, byhand/guide.mjs, app-links.mjs, the email Worker's
      templates, sw-list.mjs, and app-icons.mjs when --logo is given.
   5. Checks the Android and iOS ids agree, then scans for every remaining old name (SCAN_RULES below says which are
      allowed and why). Any one a person could see fails the run: nothing is committed, and the list says where.
   6. Commits everything on the branch. Review it (docs/rebrand.md), then merge it like any other branch.

   What it never changes, on purpose (SCAN_RULES has the reason for each): device storage keys (trialrun.v1 and every
   trialrun.* key: people would lose their progress), service worker cache names, saved-file and export formats,
   calendar UIDs, notification tags and in-page event names, analytics event names and flag names (they have no
   product name in them), database names, migrations and cron jobs, Worker and Pages project names, the partner webhook
   header names (X-TrialRun-*), and the native class, plugin and target names. */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/* The working name, in every form it takes. */
export const WORKING = { name: "Trial Run", slug: "trial-run", appId: "com.example.trialrun", icon: "ic_stat_trialrun", siteUrl: "https://rossfarrow83.github.io/My-pup/" };

/* ---------- input ---------- */

const JAVA_WORDS = new Set("abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record yield".split(" "));

export function parseArgs(argv) {
  const o = { dryRun: false, scan: false, json: false, help: false };
  const val = new Set(["--name", "--short", "--title", "--domain", "--app-id", "--logo", "--slug"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--scan") o.scan = true;
    else if (a === "--json") o.json = true;
    else if (a === "--help" || a === "-h") o.help = true;
    else if (val.has(a)) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new Error(a + " needs a value");
      o[a.slice(2).replace(/-(\w)/g, (m, c) => c.toUpperCase())] = argv[++i];
    } else throw new Error("unknown option " + a + " (see --help)");
  }
  return o;
}

export const slugify = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/* Returns { errors, warnings, value } with the cleaned-up options. */
export function validate(o) {
  const errors = [], warnings = [];
  const v = { ...o };
  const nameOk = (s) => /^[\p{L}\p{N}][\p{L}\p{N} .!-]*$/u.test(s) && !/\s{2}/.test(s) && !/\s$/.test(s);
  if (!o.name) errors.push("--name is required, e.g. --name \"Paw Permit\"");
  else {
    v.name = o.name.trim();
    if (!nameOk(v.name)) errors.push(`--name "${o.name}": use letters, digits, single spaces, hyphens, full stops or "!" only (no quotes, apostrophes, & or < >: the name goes into code, JSON, XML and HTML unescaped)`);
    if ([...v.name].length < 2) errors.push("--name is too short");
    if ([...v.name].length > 30) errors.push(`--name is ${[...v.name].length} characters: the App Store and Google Play allow at most 30 for an app's name`);
    if (/trial ?run/i.test(v.name)) errors.push("--name must not contain the working name");
  }
  v.short = (o.short || v.name || "").trim();
  if (o.short !== undefined) {
    if (!nameOk(v.short)) errors.push(`--short "${o.short}": same characters as --name`);
    if ([...v.short].length > 30) errors.push("--short is longer than 30 characters");
  }
  if (v.short && [...v.short].length > 12) warnings.push(`the home-screen name "${v.short}" is ${[...v.short].length} characters: iOS shows about 12 under the icon and cuts the rest ("${[...v.short].slice(0, 11).join("")}…"); pass --short for a shorter one`);
  v.title = (o.title || v.name || "").trim();
  if (o.title !== undefined && !nameOk(v.title)) errors.push(`--title "${o.title}": same characters as --name`);
  if (o.title !== undefined && [...v.title].length > 60) warnings.push("--title is longer than 60 characters: search results cut it");
  v.slug = o.slug !== undefined ? o.slug : slugify(v.name || "");
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(v.slug)) errors.push(`the slug "${v.slug}" must be lower-case letters and digits with single hyphens, starting with a letter (pass --slug)`);
  if (v.slug === WORKING.slug) errors.push("the slug must differ from the working name's");
  if (o.domain !== undefined) {
    v.domain = o.domain.trim().toLowerCase();
    if (/^[a-z]+:\/\//.test(v.domain) || v.domain.includes("/")) errors.push(`--domain "${o.domain}": give the domain only, like pawpermit.example (no https://, no path)`);
    else if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v.domain)) errors.push(`--domain "${o.domain}" is not a domain name like pawpermit.example`);
    else if (/(^|\.)github\.io$/.test(v.domain)) errors.push("--domain: a github.io address is not the product's own domain");
  }
  if (o.appId !== undefined) {
    v.appId = o.appId.trim();
    const parts = v.appId.split(".");
    if (parts.length < 2 || parts.some((p) => !/^[a-z][a-z0-9_]*$/.test(p))) errors.push(`--app-id "${o.appId}" must be reverse DNS in lower case, like com.pawpermit.app (each part starts with a letter; letters, digits and _ only, as Android requires)`);
    else if (parts.some((p) => JAVA_WORDS.has(p))) errors.push(`--app-id "${o.appId}": "${parts.find((p) => JAVA_WORDS.has(p))}" is a Java keyword, which Android refuses in a package name`);
    else if (v.appId.length > 150) errors.push("--app-id is too long");
    else if (v.appId === WORKING.appId) errors.push("--app-id is the placeholder id");
    if (/^com\.example\./.test(v.appId || "")) warnings.push(`--app-id ${v.appId}: the stores refuse com.example ids; fine for a trial, not for a release`);
  }
  if (o.logo !== undefined) {
    v.logo = path.resolve(o.logo);
    if (!/\.(svg|png)$/i.test(v.logo)) errors.push("--logo must be an .svg or a square .png");
    else if (!fs.existsSync(v.logo)) errors.push("--logo: no such file " + v.logo);
  }
  return { errors, warnings, value: v };
}

/* ---------- which files may change ---------- */

/* Never rewritten. Each of these keeps the old name on purpose (SCAN_RULES gives the reasons). */
export const NEVER_REWRITE = [
  /^CHANGELOG\.md$/, /^supabase\//, /^\.github\//, /(^|\/)package-lock\.json$/,
  /^scripts\/rebrand\.mjs$/, /^tests\/rebrand\.test\.mjs$/, /^docs\/rebrand\.md$/
];
const BINARY = /\.(png|jpe?g|gif|webp|ico|icns|mp3|mp4|m4a|aac|wav|ogg|webm|woff2?|ttf|otf|pdf|zip|jar|keystore|jks|p12|car|gz)$/i;
const isText = (buf) => !buf.subarray(0, 8000).includes(0);

/* Download file names that start with the slug: these change (people see them in their Downloads); these names after
   the slug stay (formats, Workers, CI artefacts, the demo bundle, the business repo: SCAN_RULES). */
const KEEP_AFTER_SLUG = ["my-data-v\\d", "subject-access-v\\d", "directory-record-v\\d", "research-v\\d", "business", "demo", "debug-apk", "preview", "integration-tests", "ask", "email", "push", "payments", "insurer", "reports"];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hyphened = (s) => s.replace(/ /g, "-");

const TEST_PATH = /^(tests\/|worker\/[^/]+\/(test|evals)\/)/;

/* The text rules, given what changes. Each is [id, regex, replacement, only in these paths (optional)]. */
export function textRules(ctx) {
  const R = [];
  const names = [...new Set([WORKING.name, ctx.oldName].filter((n) => n && n !== ctx.name))];
  for (const from of names) {
    const f = esc(from);
    /* English article: "a Trial Run admin" but "an Example Pets admin" (by the first letter; check names like
       "Unicorn" or "Hour" by hand: docs/rebrand.md). */
    const an = /^[AEIOUaeiou]/.test(ctx.name);
    R.push(["name", new RegExp(`(?<![\\w-])(a|an|A|An) (?=${f}(?![\\w]))`, "g"), (m, art) => (art[0] === "A" ? "A" : "a") + (an ? "n " : " ")]);
    /* German compounds: "Trial-Run-Website", "Pawprentice-Website" become "Example-Pets-Website". Before the plain name,
       which would otherwise take a one-word name out of its compound ("Example Pets-Website"). */
    R.push(["name", new RegExp(`(?<!(?<!\\\\)[\\w-])${esc(hyphened(from))}(?=-[\\p{L}])`, "gu"), () => hyphened(ctx.name)]);
    /* Possessive: a name ending in s takes only the apostrophe ("Example Pets' admins"). */
    R.push(["name", new RegExp(`(?<!(?<!\\\\)[\\w-])${f}(['’])s\\b`, "g"), (m, q) => ctx.name + q + (/s$/i.test(ctx.name) ? "" : "s")]);
    R.push(["name", new RegExp(`(?<!(?<!\\\\)[\\w-])${f}(?![\\w])`, "g"), () => ctx.name]);
    R.push(["name", new RegExp(`(?<!(?<!\\\\)[\\w-])${esc(from.toUpperCase())}(?![\\w])`, "g"), () => ctx.name.toUpperCase()]);
  }
  for (const from of [...new Set([WORKING.slug, ctx.oldSlug].filter((s) => s && s !== ctx.slug))]) {
    const keep = from === WORKING.slug ? `(?!(?:${KEEP_AFTER_SLUG.join("|")})(?![a-z0-9]))` : "";
    R.push(["file-names", new RegExp(`(?<![\\w.-]|\\/\\/)${esc(from)}-${keep}(?=[a-z0-9$"'\`])`, "g"), () => ctx.slug + "-"]);
  }
  if (ctx.appId && ctx.oldAppId !== ctx.appId) {
    R.push(["app-id", new RegExp(`(?<![\\w])${esc(ctx.oldAppId)}(?![\\w])`, "g"), () => ctx.appId]);
    R.push(["app-id", new RegExp(`(?<![\\w])${esc(ctx.oldAppId.replace(/\./g, "/"))}(?![\\w])`, "g"), () => ctx.appId.replace(/\./g, "/")]);
  }
  if (ctx.oldIcon && ctx.icon !== ctx.oldIcon) R.push(["notification-icon", new RegExp(`(?<![\\w])${esc(ctx.oldIcon)}(?![\\w])`, "g"), () => ctx.icon]);
  if (ctx.domain) {
    R.push(["contacts", /(?<![\w.+-])(support|security)@trialrun\.example(?![\w-])/g, (m, who) => `${who}@${ctx.domain}`]);
    /* The placeholder host in examples and comments; tests keep theirs (made-up data). */
    R.push(["contacts", /(?<![\w.@+-])trialrun\.example(?![\w-])/g, () => ctx.domain, (rel) => !TEST_PATH.test(rel)]);
  }
  return R;
}

/* Edits to particular files, after the text rules. Each returns the new text. */
export function fileEdits(ctx) {
  const E = {};
  const site = ctx.siteUrl, oldSite = ctx.oldSiteUrl;
  const bare = (u) => u.replace(/^https?:\/\//, "");
  const swapSite = (s) => (ctx.domain && oldSite !== site ? s.split(oldSite).join(site).split(bare(oldSite)).join(bare(site)) : s);
  E["www/brand.json"] = (s) => {
    const b = JSON.parse(s), out = {};
    for (const [k, v] of Object.entries(b)) {
      if (k === "shortName") continue;
      out[k] = v;
      if (k === "name") { out.name = ctx.name; out.shortName = ctx.short; }
    }
    out.title = ctx.title;
    if (ctx.appId) out.appId = ctx.appId;
    if (ctx.domain) out.siteUrl = site;
    return JSON.stringify(out, null, 2) + "\n";
  };
  E["ios/App/App/Info.plist"] = (s) => s.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, (m, a, b) => a + ctx.short + b);
  E["android/app/src/main/res/values/strings.xml"] = (s) => s.replace(/(<string name="app_name">)[^<]*(<\/string>)/, (m, a, b) => a + ctx.short + b).replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, (m, a, b) => a + ctx.name + b);
  if (ctx.domain) {
    const origin = "https://" + ctx.domain;
    E["www/config.js"] = (s) => swapSite(s).replace(/(\n\s*appLinkHosts: )\[([^\]]*)\]/, (m, a, list) => {
      const hosts = [...list.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
      return a + JSON.stringify(hosts.includes(ctx.domain) ? hosts : [...hosts, ctx.domain]).replace(/,/g, ", ");
    });
    E["www/.well-known/security.txt"] = swapSite;
    E["www/security-policy.html"] = swapSite;
    E["deploy/cloudflare/github-forward.html"] = (s) => s.replace(/https:\/\/NEW-DOMAIN\.example\//g, site);
    for (const n of ["confirm_signup", "magic_link"]) E[`worker/email/auth-templates/${n}.html`] = swapSite;
    for (const w of ["ask", "email", "insurer", "payments", "push", "reports"]) {
      E[`worker/${w}/wrangler.toml`] = (s) => s
        .replace(/^(SITE_URL = )"[^"]*"/m, (m, a) => `${a}"${site}"`)
        .replace(/^(ALLOWED_ORIGINS = )"([^"]*)"/m, (m, a, list) => { const l = list.split(",").filter(Boolean); return `${a}"${(l.includes(origin) ? l : [origin, ...l]).join(",")}"`; });
    }
  }
  return E;
}

const inlineScripts = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const sha = (s) => "'sha256-" + crypto.createHash("sha256").update(s).digest("base64") + "'";

/* ---------- reading the repository ---------- */

const git = (args, opts = {}) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
export const trackedFiles = (root = ROOT) => execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);

function readText(root, rel) {
  if (BINARY.test(rel)) return null;
  const file = path.join(root, rel);
  let st; try { st = fs.lstatSync(file); } catch { return null; }
  if (!st.isFile() || st.size > 8 * 1024 * 1024) return null;
  const buf = fs.readFileSync(file);
  return isText(buf) ? buf.toString("utf8") : null;
}

/* The context: what is changing, from the repository's current brand.json and capacitor.config.json. */
export function makeContext(v, root = ROOT) {
  const brand = JSON.parse(fs.readFileSync(path.join(root, "www/brand.json"), "utf8"));
  const cap = JSON.parse(fs.readFileSync(path.join(root, "capacitor.config.json"), "utf8"));
  const oldIcon = (cap.plugins && cap.plugins.LocalNotifications && cap.plugins.LocalNotifications.smallIcon) || WORKING.icon;
  return {
    name: v.name, short: v.short, title: v.title, slug: v.slug, domain: v.domain || "", appId: v.appId || "",
    oldName: brand.name, oldSlug: slugify(brand.name), oldAppId: brand.appId, oldSiteUrl: brand.siteUrl, oldIcon,
    icon: "ic_stat_" + v.slug.replace(/-/g, "_"),
    siteUrl: v.domain ? `https://${v.domain}/` : brand.siteUrl,
    logo: v.logo || ""
  };
}

/* Works out every change without writing anything: { files: Map(rel -> { text, counts }), renames: [[from, to]] }. */
export function plan(ctx, root = ROOT) {
  const rules = textRules(ctx), edits = fileEdits(ctx), files = new Map(), renames = [];
  for (const rel of trackedFiles(root)) {
    if (NEVER_REWRITE.some((rx) => rx.test(rel))) continue;
    const old = readText(root, rel);
    if (old === null) continue;
    let s = old;
    const counts = {};
    for (const [id, rx, fn, only] of rules) if (!only || only(rel)) s = s.replace(rx, (...m) => { counts[id] = (counts[id] || 0) + 1; return fn(...m); });
    if (edits[rel]) { const t = edits[rel](s); if (t !== s) { counts.settings = (counts.settings || 0) + 1; s = t; } }
    if (s !== old) files.set(rel, { text: s, counts });
  }
  /* Pages whose Content-Security-Policy allows an inline script by its hash: a script whose wording changed gets a new
     hash, written in place of the old one wherever it appears (tests/security-smoke.js checks they match). */
  const hashes = new Map();
  for (const [rel, f] of files) {
    if (!/\.html$/.test(rel)) continue;
    const a = inlineScripts(readText(root, rel)), b = inlineScripts(f.text);
    if (a.length === b.length) a.forEach((x, i) => { if (x !== b[i]) hashes.set(sha(x), sha(b[i])); });
  }
  if (hashes.size) for (const rel of trackedFiles(root)) {
    if (NEVER_REWRITE.some((rx) => rx.test(rel))) continue;
    const cur = files.has(rel) ? files.get(rel).text : readText(root, rel);
    if (cur === null || !cur.includes("'sha256-")) continue;
    let t = cur, n = 0;
    for (const [from, to] of hashes) if (t.includes(from)) { t = t.split(from).join(to); n++; }
    if (n) { const f = files.get(rel) || { text: cur, counts: {} }; f.text = t; f.counts["csp-hashes"] = (f.counts["csp-hashes"] || 0) + n; files.set(rel, f); }
  }
  /* The notification icon's file, and the Android Java package when the app id changes. */
  const icon = `android/app/src/main/res/drawable/${ctx.oldIcon}.xml`;
  if (ctx.icon !== ctx.oldIcon && fs.existsSync(path.join(root, icon))) renames.push([icon, `android/app/src/main/res/drawable/${ctx.icon}.xml`]);
  if (ctx.appId && ctx.appId !== ctx.oldAppId) {
    const base = "android/app/src/main/java/", from = base + ctx.oldAppId.replace(/\./g, "/") + "/", to = base + ctx.appId.replace(/\./g, "/") + "/";
    for (const rel of trackedFiles(root)) if (rel.startsWith(from)) renames.push([rel, to + rel.slice(from.length)]);
  }
  return { files, renames };
}

function applyPlan(p) {
  for (const [rel, { text }] of p.files) fs.writeFileSync(path.join(ROOT, rel), text);
  for (const [from, to] of p.renames) {
    fs.mkdirSync(path.dirname(path.join(ROOT, to)), { recursive: true });
    git(["mv", "-k", from, to]);
  }
  /* Remove the Java folders the move emptied. */
  const java = path.join(ROOT, "android/app/src/main/java");
  const prune = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) prune(path.join(d, e.name)); if (d !== java && !fs.readdirSync(d).length) fs.rmdirSync(d); };
  prune(java);
}

/* ---------- the native projects agree with each other ---------- */

export function nativeCheck(root = ROOT) {
  const problems = [], read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  const brand = JSON.parse(read("www/brand.json")), cap = JSON.parse(read("capacitor.config.json"));
  const gradle = read("android/app/build.gradle");
  const ns = (/namespace\s*=?\s*"([^"]+)"/.exec(gradle) || [])[1], appId = (/applicationId\s+"([^"]+)"/.exec(gradle) || [])[1];
  if (appId !== brand.appId) problems.push(`android/app/build.gradle applicationId ${appId} is not brand.json appId ${brand.appId}`);
  if (cap.appId !== brand.appId) problems.push(`capacitor.config.json appId ${cap.appId} is not brand.json appId ${brand.appId}`);
  if (cap.appName !== brand.name) problems.push(`capacitor.config.json appName "${cap.appName}" is not brand.json name "${brand.name}" (run npm run brand)`);
  const javaRoot = "android/app/src/main/java/";
  const java = trackedFilesOrWalk(root, javaRoot).filter((f) => f.endsWith(".java"));
  for (const f of java) {
    const src = read(f), pkg = (/^\s*package\s+([\w.]+)\s*;/m.exec(src) || [])[1];
    const want = path.posix.dirname(f.slice(javaRoot.length)).replace(/\//g, ".");
    if (pkg !== want) problems.push(`${f} says package ${pkg}, but its folder is ${want}`);
    for (const m of src.matchAll(/^\s*import\s+([\w.]+)\.R\s*;/gm)) if (m[1] !== ns) problems.push(`${f} imports ${m[1]}.R, but the namespace (where R is made) is ${ns}`);
    for (const m of src.matchAll(/^\s*import\s+([\w.]+)\s*;/gm)) {
      const cls = m[1];
      if (!cls.startsWith(ns + ".") || cls === ns + ".R") continue;
      if (!java.includes(javaRoot + cls.replace(/\./g, "/") + ".java")) problems.push(`${f} imports ${cls}, which is not in the project`);
    }
  }
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  for (const m of manifest.matchAll(/android:name="(\.[\w.]+)"/g)) {
    const file = javaRoot + (ns + m[1]).replace(/\./g, "/") + ".java";
    if (!java.includes(file)) problems.push(`AndroidManifest.xml names ${m[1]}, but ${file} is missing (the namespace is ${ns})`);
  }
  for (const m of manifest.matchAll(/@drawable\/(\w+)/g)) {
    if (!["xml", "png"].some((x) => fs.existsSync(path.join(root, `android/app/src/main/res/drawable/${m[1]}.${x}`)))) problems.push(`AndroidManifest.xml uses @drawable/${m[1]}, which is missing`);
  }
  const small = cap.plugins && cap.plugins.LocalNotifications && cap.plugins.LocalNotifications.smallIcon;
  if (small && !fs.existsSync(path.join(root, `android/app/src/main/res/drawable/${small}.xml`))) problems.push(`capacitor.config.json smallIcon ${small} has no res/drawable/${small}.xml`);
  const strings = read("android/app/src/main/res/values/strings.xml");
  for (const k of ["package_name", "custom_url_scheme"]) { const v = (new RegExp(`<string name="${k}">([^<]*)<`).exec(strings) || [])[1]; if (v !== brand.appId) problems.push(`strings.xml ${k} ${v} is not ${brand.appId}`); }
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  for (const m of pbx.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)) if (m[1] !== brand.appId && !m[1].startsWith(brand.appId + ".")) problems.push(`project.pbxproj PRODUCT_BUNDLE_IDENTIFIER ${m[1]} is not ${brand.appId}`);
  const plist = read("ios/App/App/Info.plist");
  const display = (/<key>CFBundleDisplayName<\/key>\s*<string>([^<]*)</.exec(plist) || [])[1];
  if (display !== (brand.shortName || brand.name)) problems.push(`Info.plist CFBundleDisplayName "${display}" is not "${brand.shortName || brand.name}"`);
  for (const rel of ["ios/App/TrialRunWidgets/Extension/TrialRunWidgets.entitlements", "ios/App/TrialRunWidgets/Shared/TRWidgetState.swift"]) {
    if (fs.existsSync(path.join(root, rel)) && !read(rel).includes("group." + brand.appId)) problems.push(`${rel}: the App Group is not group.${brand.appId}`);
  }
  return problems;
}
function trackedFilesOrWalk(root, prefix) {
  const out = [], walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const r = d + e.name; if (e.isDirectory()) walk(r + "/"); else out.push(r); } };
  if (fs.existsSync(path.join(root, prefix))) walk(prefix);
  return out;
}

/* ---------- the final scan ---------- */

/* Every remaining "Trial Run", "trialrun", "TrialRun", "trial-run" (and the old name, when this is a second rebrand) is
   put in the first category it fits, and may stay for the reason given. A match that fits none is something a person
   could see, and fails the run. pending: may stay only until the option named is given. followUp: may stay in this
   branch, but is listed as work for after the merge. */
export const SCAN_RULES = [
  { id: "tool", reason: "The rebrand tool, its guide and its test name the working name on purpose.",
    when: (x) => /^(scripts\/rebrand\.mjs|tests\/rebrand\.test\.mjs|docs\/rebrand\.md)$/.test(x.path) },
  { id: "launch-domain", reason: "The domain chosen for the public launch, in the launch command's examples and guides (npm run launch -- --domain pawprentice.com; docs/launch.md, docs/launch-phone-test.md). A rename before the launch means choosing a new domain: then give that one to npm run launch and update these examples by hand.",
    when: (x) => /^(scripts\/launch\.mjs|docs\/launch(-phone-test)?\.md|docs\/switch-on\.md)$/.test(x.path) && x.match === x.match.toLowerCase() && /^\.com\b/.test(x.after)
      || x.path === "docs/launch-by-hand.md" && x.match === x.match.toLowerCase() && /^\.(com|co\.uk|uk)\b/.test(x.after) },
  { id: "history", reason: "Release history: what shipped under the old name stays as it was written.",
    when: (x) => x.path === "CHANGELOG.md" },
  { id: "database-replaced", reason: "Words an applied migration once wrote for people to read, since replaced by a later migration: the research data dictionary's heading (0038) is brand-neutral since 0053_research_heading.sql.",
    when: (x) => x.path === "supabase/migrations/0038_research.sql" && /research dataset: data dictionary/.test(x.line) },
  { id: "database-text", followUp: true, reason: "Words a database function writes for people to read (the research data dictionary's heading). An applied migration is never edited, so this needs a new migration after the rebrand (docs/rebrand.md, \"After merging\").",
    when: (x) => /^supabase\/migrations\//.test(x.path) && x.display && !/--/.test(x.before) && !/^\s*(\/\*|\*)/.test(x.line) },
  { id: "database", reason: "Database history and its tests: applied migrations are never edited (comments in them say what was true then), and database, cron job and export format names stay so existing data, jobs and downloads keep working.",
    when: (x) => /^supabase\//.test(x.path) },
  { id: "ci", reason: "GitHub Actions job and artefact names: seen only by the people who run the builds.",
    when: (x) => /^\.github\//.test(x.path) },
  { id: "packages", reason: "npm package names (package.json name, lock files): internal, never shown; renaming them gains nothing.",
    when: (x) => /(^|\/)package(-lock)?\.json$/.test(x.path) && !x.display },
  { id: "storage", reason: "Keys the app saves people's data under on their device (localStorage and sessionStorage: trialrun.v1, trialrun.<feature>.v1, trialrun.auth; the widgets' shared settings). Renaming one loses that person's progress, settings or sign-in.",
    when: (x) => x.match === "trialrun" && (/^(\.|\\\.|\[\.-\]|\.\*)/.test(x.after) && !/^\.(example|app|test)\b/.test(x.after) || /^_widgets\b/.test(x.after)) },
  { id: "caches", reason: "Service worker cache names (trialrun-shell-*, trialrun-media, the staging copies): the update code finds old caches by this prefix, so renaming it would strand the offline copy people already have.",
    when: (x) => x.match === "trialrun" && /^-(shell|media|staging)/.test(x.after) },
  { id: "formats", reason: "Names of saved-file and export formats (trialrun-sim, trial-run-my-data-v1 and the like): files people already downloaded or saved must still load.",
    when: (x) => /^(trialrun-sim|trial-run-(my-data|subject-access|directory-record|research)-v\d)/.test(x.match + x.after) },
  { id: "calendar", reason: "Calendar event UIDs (…@trialrun, UID:trialrun-…): a calendar that already imported the events would get duplicates instead of updates if they changed.",
    when: (x) => x.match === "trialrun" && !/^\.(example|app|test)\b/.test(x.after) && (/UID/.test(x.line) || /@$/.test(x.before)) },
  { id: "tags-and-events", reason: "Notification tags (trialrun-live, \"trialrun-\" + id) and in-page event names (trialrun:pilot): internal labels, never shown. A changed tag would stop a new reminder replacing the one already on the screen.",
    when: (x) => x.match === "trialrun" && /^[-:]/.test(x.after) && !/^-(retention|directory)/.test(x.after) },
  { id: "partner-api", reason: "Header names in the partner webhook API (X-TrialRun-Signature, -Delivery, -Event): partners' systems check them by name.",
    when: (x) => /X-$/i.test(x.before) && /^trialrun$/i.test(x.match) },
  { id: "native-names", reason: "Class, target, plugin and resource names in the native apps (TrialRunWidgets, TrialRunWidget.java, trialrun_widget_*.xml, TrialRun.ipa): internal, never shown. Renaming them means renaming the Xcode target and the plugin bridge in step, for nothing a person sees.",
    when: (x) => x.match === "TrialRun" || /^_widget/.test(x.after) && x.match === "trialrun" || /TrialRunWidgets\//.test(x.path) && !x.display },
  { id: "infrastructure", reason: "Names of the Cloudflare Workers and Pages project, CI artefacts, the demo bundle, the private business repo, database cron jobs and test databases, and the app tag on payments: renaming makes a new Worker or project at a new address. Rename them in the dashboards if wanted (docs/rebrand.md); the code does not need to change.",
    when: (x) => /^trial-run(-(ask|email|push|payments|insurer|reports)\b|\.pages\.dev|-business\b|-demo\b|-debug-apk|-preview\b|-integration-tests)/.test(x.match + x.after) || x.match === "trial-run" && /^["'`]$|^["'`]?[,;)]/.test(x.after.slice(0, 2)) && /["'`]$/.test(x.before)
      || /puppy-$/.test(x.before) || x.match === "trial-run" && /pages project|PAGES_PROJECT/.test(x.line) || x.match === "trialrun" && /^(_rls_test|_golive_check|-retention|-directory-expire)/.test(x.after) },
  { id: "fixtures", reason: "Made-up test data (accounts like ada@trialrun.example, hosts, links, tags) inside tests: never shown to users.",
    when: (x) => TEST_PATH.test(x.path) && !x.display && !(/(support|security)@$/.test(x.before) && /^\.example\b/.test(x.after)) },
  { id: "developer-phone-ids", reason: "Bundle ids for a developer's own test install (com.yourname.trialrun): never the store app.",
    when: (x) => /com\.(yourname|ross|\$USERPART|\$\{USERPART\}|[a-z]+)\.$/.test(x.before) && !/com\.example\.$/.test(x.before) && /(phone|install)/.test(x.path) },
  { id: "words", reason: "The ordinary words \"trial run\" (the simulation's practice run, the trial_running error code), not the product's name.",
    when: (x) => /^trial[ _]run/.test(x.match) || /^Trial run/.test(x.match) },
  { id: "placeholder-contacts", pending: "--domain", reason: "The placeholder addresses support@ and security@trialrun.example (and trialrun.example in examples): replaced by the real ones with --domain.",
    when: (x) => /^\.example\b/.test(x.after) && x.match === "trialrun" },
  { id: "app-id", reason: "The app id already chosen (iOS bundle id, Android application id, its Java package folder, the App Group), kept because --app-id was not given: once the app is in the stores its id can never change, so a later rename keeps it. Only checked on a rename after the first.",
    when: (x) => !!x.keptAppId && [x.keptAppId, x.keptAppId.replace(/\./g, "/")].some((id) => {
      const full = x.before + x.match + x.after, at = x.before.length;
      for (let i = full.indexOf(id); i >= 0; i = full.indexOf(id, i + 1)) if (i <= at && at + x.match.length <= i + id.length) return true;
      return false;
    }) },
  { id: "placeholder-app-id", pending: "--app-id", reason: "The placeholder app id com.example.trialrun (and its Java package folder): replaced with --app-id once the store ids are chosen.",
    when: (x) => /com[./]example[./]$/.test(x.before) && x.match === "trialrun" }
];

/* The patterns looked for: the working name in any spacing and case, and the old name when it is not the working one. */
function scanPattern(extraNames) {
  const alts = ["trial[\\s_-]?run(?:ning|s)?"].concat(extraNames.filter((n) => !/^trial[\s-]?run$/i.test(n)).map((n) => esc(n).replace(/\\? /g, "[\\s_-]?")));
  return new RegExp(`(${alts.join("|")})`, "gi");
}

/* Scan a set of { path, text } (text null: only the path is checked). Returns { byRule, failing, pending, followUp }.
   opts: extraNames (the old name when it is not the working one), domain and appId (whether they were given), keptAppId
   (the old app id when it stays: SCAN_RULES "app-id"). */
export function scan(entries, opts = {}) {
  const rx = scanPattern(opts.extraNames || []);
  const given = { "--domain": !!opts.domain, "--app-id": !!opts.appId };
  const byRule = {}, failing = [], pending = [], followUp = [];
  const classify = (x) => {
    /* Shown: the name as it is written (or in capitals), not a lower-case id or file name made from it. */
    x.display = /^(Trial[\s-]Run|TRIAL RUN)$/.test(x.match) || (opts.extraNames || []).some((n) => [n, hyphened(n), n.toUpperCase(), hyphened(n).toUpperCase()].includes(x.match));
    x.keptAppId = opts.keptAppId || "";
    const rule = SCAN_RULES.find((r) => r.when(x));
    const at = x.before.length, hit = { path: x.path, line: x.lineNo, match: x.match, text: (at > 70 ? "…" : "") + x.line.slice(Math.max(0, at - 70), at + x.match.length + 70).trim() };
    if (!rule) return failing.push(hit);
    if (rule.pending && given[rule.pending]) return failing.push({ ...hit, why: `still here although ${rule.pending} was given` });
    (byRule[rule.id] = byRule[rule.id] || { reason: rule.reason, count: 0, examples: [] }).count++;
    if (byRule[rule.id].examples.length < 3) byRule[rule.id].examples.push(`${x.path}:${x.lineNo}`);
    if (rule.pending) pending.push({ ...hit, needs: rule.pending });
    if (rule.followUp) followUp.push(hit);
  };
  for (const e of entries) {
    for (const m of e.path.matchAll(rx)) classify({ path: e.path, line: e.path, lineNo: 0, match: m[0], before: e.path.slice(0, m.index), after: e.path.slice(m.index + m[0].length) });
    if (e.text == null) continue;
    const lines = e.text.split("\n");
    lines.forEach((line, i) => {
      if (!/trial|run/i.test(line) && !(opts.extraNames || []).length) return;
      for (const m of line.matchAll(rx)) classify({ path: e.path, line, lineNo: i + 1, match: m[0], before: line.slice(0, m.index), after: line.slice(m.index + m[0].length) });
    });
  }
  return { byRule, failing, pending, followUp };
}

/* The old site address left in places a person reaches (only checked when --domain was given). */
export function siteLeft(entries, oldSite) {
  const out = [];
  for (const e of entries) {
    /* core/site.js keeps the GitHub Pages address as its fallback for a missing siteUrl: it forwards to the new site. */
    if (e.text == null || !/^(www\/|worker\/[^/]+\/(src\/|wrangler\.toml|auth-templates\/))/.test(e.path) || /^worker\/[^/]+\/src\/.*\.test\./.test(e.path) || e.path === "www/js/app/core/site.js") continue;
    e.text.split("\n").forEach((l, i) => { if (l.includes(oldSite.replace(/^https?:\/\//, ""))) out.push({ path: e.path, line: i + 1, text: l.trim().slice(0, 160) }); });
  }
  return out;
}

export function repoEntries(root = ROOT, overlay = null) {
  const out = [];
  const renamed = new Map((overlay && overlay.renames) || []);
  for (const rel of trackedFiles(root)) {
    const p = renamed.get(rel) || rel;
    const text = overlay && overlay.files.has(rel) ? overlay.files.get(rel).text : readText(root, rel);
    out.push({ path: p, text });
  }
  return out;
}

function printScan(r, log = console.log) {
  for (const [id, x] of Object.entries(r.byRule)) log(`  allowed  ${id} (${x.count}): ${x.reason}\n           e.g. ${x.examples.join(", ")}`);
  if (r.pending.length) {
    const by = {}; for (const p of r.pending) by[p.needs] = (by[p.needs] || 0) + 1;
    log("  pending  " + Object.entries(by).map(([k, n]) => `${n} until ${k} is given`).join("; "));
  }
  if (r.followUp.length) { log("  follow-up (not in this branch):"); for (const f of r.followUp) log(`           ${f.path}:${f.line}  ${f.text}`); }
  if (r.failing.length) {
    log(`  FAIL     ${r.failing.length} a person could see:`);
    for (const f of r.failing.slice(0, 200)) log(`           ${f.path}:${f.line}  ${f.text}${f.why ? "  (" + f.why + ")" : ""}`);
    if (r.failing.length > 200) log(`           … and ${r.failing.length - 200} more`);
  }
}

/* ---------- main ---------- */

/* What the scan after a rename looks for: the old name too, when this is not the first rename; the old app id may stay
   unless --app-id was given (the placeholder has its own rule). */
const scanOpts = (ctx) => ({ extraNames: ctx.oldName !== WORKING.name ? [ctx.oldName] : [], domain: !!ctx.domain, appId: !!ctx.appId,
  keptAppId: !ctx.appId && ctx.oldAppId !== WORKING.appId ? ctx.oldAppId : "" });

const HELP = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "");

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed:\n${(r.stdout || "") + (r.stderr || "")}`.trim());
  return r.stdout;
}

function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.error("rebrand: " + e.message); return 2; }
  if (o.help) { console.log(HELP); return 0; }

  if (o.scan) {
    const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "www/brand.json"), "utf8"));
    const r = scan(repoEntries(), { extraNames: [], domain: !/trialrun\.example/.test(fs.readFileSync(path.join(ROOT, "www/config.js"), "utf8")), appId: brand.appId !== WORKING.appId, keptAppId: brand.appId !== WORKING.appId ? brand.appId : "" });
    if (o.json) console.log(JSON.stringify(r, null, 1));
    else { console.log(`Remaining old names (brand.json name: ${brand.name}):`); printScan(r); }
    return r.failing.length ? 1 : 0;
  }

  const { errors, warnings, value: v } = validate(o);
  for (const w of warnings) console.log("warning: " + w);
  if (errors.length) { for (const e of errors) console.error("rebrand: " + e); return 2; }

  /* The working copy */
  let branch;
  try { branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).trim(); } catch { console.error("rebrand: this is not a git working copy"); return 2; }
  if (branch === "HEAD") { console.error("rebrand: check out a branch first (this is a detached HEAD)"); return 2; }
  if (!v.dryRun && (branch === "main" || branch === "master")) { console.error(`rebrand: refusing to run on ${branch}. Check out another branch (for example git switch -c prep-rebrand) and run it again; it makes its own branch rebrand/${v.slug} from there.`); return 2; }
  const dirty = git(["status", "--porcelain"]).trim();
  if (dirty && !v.dryRun) { console.error("rebrand: the working copy has unsaved edits. Commit or stash them first, so the rebrand is a commit of its own:\n" + dirty.split("\n").slice(0, 20).join("\n")); return 2; }

  const ctx = makeContext(v);
  const target = "rebrand/" + v.slug;
  const p = plan(ctx);
  const summary = {}; for (const { counts } of p.files.values()) for (const [k, n] of Object.entries(counts)) summary[k] = (summary[k] || 0) + n;
  console.log(`Rebrand: "${ctx.oldName}" to "${ctx.name}" (home screen "${ctx.short}", title "${ctx.title}", file names ${ctx.slug}-*)` +
    (ctx.appId ? `; app id ${ctx.oldAppId} to ${ctx.appId}` : "; app id unchanged (" + ctx.oldAppId + ")") + (ctx.domain ? `; site ${ctx.siteUrl}` : "; site address unchanged"));
  console.log(`${p.files.size} files change (${Object.entries(summary).map(([k, n]) => `${k} ${n}`).join(", ")}); ${p.renames.length} files move.`);

  if (v.dryRun) {
    for (const [rel, { counts }] of [...p.files].sort()) console.log(`  ${rel}  ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
    for (const [a, b] of p.renames) console.log(`  move ${a} -> ${b}`);
    console.log(`Then it would run: scripts/brand.mjs, seo-pages.mjs, site-pages.mjs, byhand/guide.mjs, app-links.mjs, worker/email/scripts/build-templates.mjs, sw-list.mjs${ctx.logo ? ", app-icons.mjs --master " + ctx.logo : ""}; and commit on ${branch === target ? branch : "a new branch " + target}.`);
    const r = scan(repoEntries(ROOT, p), scanOpts(ctx));
    console.log("Scan of the result:"); printScan(r);
    console.log("Dry run: nothing was changed.");
    return r.failing.length ? 1 : 0;
  }

  if (branch !== target) {
    try { git(["rev-parse", "--verify", "--quiet", "refs/heads/" + target]); console.error(`rebrand: the branch ${target} already exists. Check it out to run the rebrand again there, or delete it.`); return 2; } catch { /* free */ }
    git(["switch", "-q", "-c", target]);
    console.log(`On a new branch ${target} (from ${branch}).`);
  }
  const rollback = (why) => {
    console.error("rebrand: " + why);
    console.error(`Undoing: the working copy is back as it was${branch !== target ? `, on ${branch}` : ""}.`);
    try { git(["reset", "-q", "--hard"]); git(["clean", "-q", "-fd"]); if (branch !== target) { git(["switch", "-q", branch]); git(["branch", "-q", "-D", target]); } } catch (e) { console.error(String(e.message || e)); }
    return 1;
  };

  try {
    applyPlan(p);
    run(process.execPath, ["scripts/brand.mjs"]);
    run(process.execPath, ["scripts/seo-pages.mjs"]);
    run(process.execPath, ["scripts/site-pages.mjs"]);
    run(process.execPath, ["scripts/byhand/guide.mjs"]);
    run(process.execPath, ["scripts/app-links.mjs"]);
    run(process.execPath, ["worker/email/scripts/build-templates.mjs"]);
    if (ctx.logo) {
      const env = { ...process.env };
      if (!env.NODE_PATH) try { env.NODE_PATH = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(); } catch { /* none */ }
      run(process.execPath, ["scripts/app-icons.mjs", "--master", ctx.logo], { env });
    }
    run(process.execPath, ["scripts/sw-list.mjs"]);
  } catch (e) { return rollback(String(e.message || e)); }

  if (!git(["status", "--porcelain"]).trim()) {
    if (branch !== target) { git(["switch", "-q", branch]); git(["branch", "-q", "-D", target]); }
    console.log(`Nothing to change: the product is already "${ctx.name}" here. No branch, no commit.`);
    return 0;
  }
  /* A new offline copy for everyone, since the wording changed (the cache's prefix stays: SCAN_RULES "caches"). */
  const swFile = path.join(ROOT, "www/sw.js"), sw = fs.readFileSync(swFile, "utf8");
  if (!git(["diff", "--name-only", "--", "www/sw.js"]).trim()) fs.writeFileSync(swFile, sw.replace(/^const CACHE = "trialrun-shell-(\d+)";$/m, (m, n) => `const CACHE = "trialrun-shell-${Number(n) + 1}";`));

  const problems = nativeCheck();
  const r = scan(repoEntries(), scanOpts(ctx));
  const sites = ctx.domain ? siteLeft(repoEntries(), ctx.oldSiteUrl) : [];
  console.log("Scan:"); printScan(r);
  if (problems.length || r.failing.length || sites.length) {
    for (const x of problems) console.error("  native   " + x);
    for (const x of sites) console.error(`  site     ${x.path}:${x.line} still has ${ctx.oldSiteUrl}`);
    console.error(`rebrand: not committed. The changes are in the working copy on ${target}: fix what is listed (or add a reasoned rule to SCAN_RULES in scripts/rebrand.mjs), then commit. To start again: git reset --hard && git clean -fd${branch !== target ? ` && git switch ${branch} && git branch -D ${target}` : ""}`);
    return 1;
  }

  git(["add", "-A"]);
  const msg = `Rebrand: ${ctx.oldName} is now ${ctx.name}\n\nMade by npm run rebrand (scripts/rebrand.mjs; docs/rebrand.md): ${p.files.size} files rewritten, ${p.renames.length} moved` +
    `${ctx.appId ? `, app id ${ctx.appId}` : ""}${ctx.domain ? `, site ${ctx.siteUrl}` : ""}${ctx.logo ? ", icons from " + path.basename(ctx.logo) : ""}.\n` +
    `Storage keys, cache names, formats, calendar UIDs and the other names in SCAN_RULES are unchanged on purpose.\n`;
  git(["commit", "-q", "-m", msg]);
  console.log(`\nCommitted on ${target}. Nothing was pushed. Review it:\n  git show --stat HEAD\n  git diff ${branch === target ? "HEAD~1" : branch}..${target}\nthen follow docs/rebrand.md ("Reviewing the branch" and "Outside this repository").`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
