#!/usr/bin/env node
/* Makes a release: bumps the version, updates CHANGELOG.md, commits and tags. It never pushes (docs/release.md).

     npm run release -- patch            0.2.0 -> 0.2.1   (also: minor, major, or an exact version such as 1.0.0)
     npm run release -- minor --dry-run  show what would change, change nothing

   Steps:
   1. stops unless the working tree is clean (--allow-dirty to skip) and the new tag does not exist yet;
   2. writes the version into package.json and package-lock.json, then runs scripts/version.mjs, which copies it into
      the app (core/version.js), Android (build.gradle) and iOS (project.pbxproj);
   3. in CHANGELOG.md, turns "## Unreleased" into "## <version> - <date>" and starts a new empty "## Unreleased". If
      nothing was written under Unreleased, it lists the commit subjects since the last tag instead (edit them later);
   4. commits "Release <version>" and makes the annotated tag v<version>.
   Then push it yourself: git push origin HEAD --follow-tags. The tag starts .github/workflows/release.yml.

   Options: --date YYYY-MM-DD (default today), --root DIR (another checkout; the tests use a copy). */
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(HERE, ".."));
const DRY = args.includes("--dry-run");
const DATE = opt("--date") || new Date().toISOString().slice(0, 10);
const bump = args.find((a, i) => !a.startsWith("--") && !["--root", "--date"].includes(args[i - 1]));

const stop = (msg) => { console.error("release: " + msg); process.exit(1); };
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

if (!bump) stop("say which part to bump: npm run release -- patch | minor | major | x.y.z");
if (!/^\d{4}-\d{2}-\d{2}$/.test(DATE)) stop("--date must be YYYY-MM-DD");
try { git("rev-parse", "--is-inside-work-tree"); } catch (e) { stop(ROOT + " is not a git checkout"); }

const pkgFile = path.join(ROOT, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
const cur = SEMVER.exec(pkg.version || "");
if (!cur) stop("package.json version " + JSON.stringify(pkg.version) + " is not major.minor.patch");
let [maj, min, pat] = cur.slice(1).map(Number);
let next;
if (bump === "major") next = `${maj + 1}.0.0`;
else if (bump === "minor") next = `${maj}.${min + 1}.0`;
else if (bump === "patch") next = `${maj}.${min}.${pat + 1}`;
else if (SEMVER.test(bump)) next = bump;
else stop("unknown bump " + JSON.stringify(bump) + ": use patch, minor, major or x.y.z");
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
if (!newer(next, pkg.version)) stop(`${next} is not newer than ${pkg.version}`);
const tag = "v" + next;

if (!args.includes("--allow-dirty") && git("status", "--porcelain")) stop("the working tree has changes: commit or put them aside first (or --allow-dirty)");
if (git("tag", "--list", tag)) stop(`the tag ${tag} already exists`);

/* The changelog: the Unreleased section becomes the release. */
const logFile = path.join(ROOT, "CHANGELOG.md");
const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "# Changelog\n\n## Unreleased\n";
const head = /^## Unreleased[ \t]*$/m.exec(log);
if (!head) stop("CHANGELOG.md has no \"## Unreleased\" heading");
const bodyStart = head.index + head[0].length;
const nextHead = /^## /m.exec(log.slice(bodyStart));
const bodyEnd = nextHead ? bodyStart + nextHead.index : log.length;
let body = log.slice(bodyStart, bodyEnd).trim();
if (!body) {
  let last = "";
  try { last = git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*"); } catch (e) { /* no tag yet: every commit */ }
  const subjects = git("log", "--no-merges", "--format=%s", ...(last ? [`${last}..HEAD`] : [])).split("\n").filter((s) => s && !/^Release \d/.test(s));
  body = subjects.length ? subjects.reverse().map((s) => "- " + s).join("\n") : "- No changes recorded.";
}
const newLog = log.slice(0, head.index) + `## Unreleased\n\n## ${next} - ${DATE}\n\n${body}\n` + (nextHead ? "\n" + log.slice(bodyEnd) : "");

console.log(`Release ${pkg.version} -> ${next} (${tag}, ${DATE})`);
console.log(`CHANGELOG.md, ${next}:\n${body.split("\n").map((l) => "  " + l).join("\n")}`);
if (DRY) { console.log("Dry run: nothing changed."); process.exit(0); }

pkg.version = next;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
const lockFile = path.join(ROOT, "package-lock.json");
if (fs.existsSync(lockFile)) {
  const lock = JSON.parse(fs.readFileSync(lockFile, "utf8"));
  lock.version = next;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = next;
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + "\n");
}
execFileSync(process.execPath, [path.join(HERE, "version.mjs"), "--root", ROOT], { stdio: "inherit" });
fs.writeFileSync(logFile, newLog);

const files = ["package.json", "package-lock.json", "CHANGELOG.md", "www/js/app/core/version.js", "android/app/build.gradle", "ios/App/App.xcodeproj/project.pbxproj"]
  .filter((f) => fs.existsSync(path.join(ROOT, f)));
git("add", "--", ...files);
git("commit", "-q", "-m", `Release ${next}`);
git("tag", "-a", tag, "-m", `Pawprentice ${next}`);
console.log(`Committed "Release ${next}" and tagged ${tag}. Nothing was pushed. When ready:\n  git push origin HEAD --follow-tags`);
