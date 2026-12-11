#!/usr/bin/env node
/* One version number for everything: the "version" in package.json. This copies it to the places that need their own
   copy (docs/release.md):
     www/js/app/core/version.js     APP_VERSION, shown in Me and attached to pilot feedback
     android/app/build.gradle       versionName, and versionCode (a whole number the stores need to go up every release)
     ios/App/App.xcodeproj          MARKETING_VERSION, and CURRENT_PROJECT_VERSION (the build number)
   The build number is worked out from the version: major * 1000000 + minor * 1000 + patch (0.2.0 is 2000, 1.4.12 is
   1004012), so every release has a higher one without keeping a counter.

     node scripts/version.mjs            write the copies (npm run release does this for you)
     node scripts/version.mjs --check    exit 1 if a copy differs from package.json (run in CI)
     node scripts/version.mjs --root DIR work on another checkout (the tests use a copy) */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const args = process.argv.slice(2);
const rootArg = args.indexOf("--root");
const ROOT = rootArg >= 0 ? path.resolve(args[rootArg + 1]) : path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = args.includes("--check");

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
function buildNumber(v) {
  const m = SEMVER.exec(v);
  if (!m) throw new Error("version " + JSON.stringify(v) + " is not major.minor.patch");
  const [maj, min, pat] = m.slice(1).map(Number);
  if (min > 999 || pat > 999) throw new Error("minor and patch must be below 1000");
  return maj * 1000000 + min * 1000 + pat;
}

const version = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const build = buildNumber(version);

/* Each target: the file, and a function from its text to the wanted text. A file that is not there is skipped. */
const TARGETS = [
  ["www/js/app/core/version.js", () => `/* The app's version. Generated from package.json by scripts/version.mjs: do not edit; run npm run release. */
export const APP_VERSION = ${JSON.stringify(version)};
export const APP_BUILD = ${build};
`],
  ["android/app/build.gradle", (s) => s.replace(/^(\s*versionCode )\d+$/m, `$1${build}`).replace(/^(\s*versionName )"[^"]*"$/m, `$1"${version}"`)],
  ["ios/App/App.xcodeproj/project.pbxproj", (s) => s.replace(/(MARKETING_VERSION = )[^;]+;/g, `$1${version};`).replace(/(CURRENT_PROJECT_VERSION = )[^;]+;/g, `$1${build};`)],
];

const stale = [];
for (const [rel, make] of TARGETS) {
  const f = path.join(ROOT, rel);
  const exists = fs.existsSync(f);
  if (!exists && rel !== TARGETS[0][0]) continue;
  const before = exists ? fs.readFileSync(f, "utf8") : "";
  const after = make(before);
  if (after === before) continue;
  stale.push(rel);
  if (!CHECK) { fs.writeFileSync(f, after); console.log(`${rel}: ${version} (build ${build})`); }
}
if (CHECK) {
  if (stale.length) { console.error(`Out of step with package.json (${version}): ${stale.join(", ")}. Run: node scripts/version.mjs`); process.exit(1); }
  console.log(`Version ${version} (build ${build}) everywhere.`);
} else if (!stale.length) console.log(`Version ${version} (build ${build}).`);
