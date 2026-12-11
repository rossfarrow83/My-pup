/* npm run release (scripts/release.mjs) and scripts/version.mjs, on a throwaway copy of the files they touch.
   Run with: node --test tests/release.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const REPO = path.join(__dirname, "..");
const FILES = ["package.json", "package-lock.json", "www/js/app/core/version.js", "android/app/build.gradle", "ios/App/App.xcodeproj/project.pbxproj"];
const git = (dir, ...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8", env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" }) }).trim();
const release = (dir, ...a) => spawnSync(process.execPath, [path.join(REPO, "scripts/release.mjs"), "--root", dir, ...a], { encoding: "utf8", env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" }) });
const read = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");

/* A git repo holding copies of the versioned files, at version 0.2.0, with the given changelog. */
function sandbox(changelog) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-release-"));
  for (const f of FILES) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(REPO, f), path.join(dir, f)); }
  const pkg = JSON.parse(read(dir, "package.json")); pkg.version = "0.2.0"; fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  execFileSync(process.execPath, [path.join(REPO, "scripts/version.mjs"), "--root", dir], { stdio: "pipe" });
  fs.writeFileSync(path.join(dir, "CHANGELOG.md"), changelog);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Start");
  return dir;
}

test("version.mjs: the app, Android and iOS copies follow package.json, and --check notices a stale copy", () => {
  const dir = sandbox("# Changelog\n\n## Unreleased\n");
  assert.match(read(dir, "www/js/app/core/version.js"), /APP_VERSION = "0\.2\.0";\nexport const APP_BUILD = 2000;/);
  const pkg = JSON.parse(read(dir, "package.json")); pkg.version = "1.4.12"; fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
  const check = spawnSync(process.execPath, [path.join(REPO, "scripts/version.mjs"), "--root", dir, "--check"], { encoding: "utf8" });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /core\/version\.js, android\/app\/build\.gradle, ios\/App\/App\.xcodeproj\/project\.pbxproj/);
  execFileSync(process.execPath, [path.join(REPO, "scripts/version.mjs"), "--root", dir], { stdio: "pipe" });
  assert.match(read(dir, "android/app/build.gradle"), /versionCode 1004012\n\s*versionName "1\.4\.12"/);
  const pbx = read(dir, "ios/App/App.xcodeproj/project.pbxproj");
  assert.equal((pbx.match(/MARKETING_VERSION = 1\.4\.12;/g) || []).length, 2);
  assert.equal((pbx.match(/CURRENT_PROJECT_VERSION = 1004012;/g) || []).length, 2);
  assert.equal(spawnSync(process.execPath, [path.join(REPO, "scripts/version.mjs"), "--root", dir, "--check"]).status, 0);
});

test("the repository's own copies match package.json", () => {
  const r = spawnSync(process.execPath, [path.join(REPO, "scripts/version.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("release patch: bumps everywhere, moves Unreleased into the new version, commits and tags", () => {
  const dir = sandbox("# Changelog\n\nIntro.\n\n## Unreleased\n\n### Fixes\n- The puppy sleeps.\n\n## 0.2.0 - 2026-12-11\n\n- First.\n");
  const r = release(dir, "patch", "--date", "2026-12-20");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(read(dir, "package.json")).version, "0.2.1");
  const lock = JSON.parse(read(dir, "package-lock.json"));
  assert.equal(lock.version, "0.2.1"); assert.equal(lock.packages[""].version, "0.2.1");
  assert.match(read(dir, "www/js/app/core/version.js"), /"0\.2\.1"/);
  assert.match(read(dir, "android/app/build.gradle"), /versionCode 2001/);
  assert.equal(read(dir, "CHANGELOG.md"), "# Changelog\n\nIntro.\n\n## Unreleased\n\n## 0.2.1 - 2026-12-20\n\n### Fixes\n- The puppy sleeps.\n\n## 0.2.0 - 2026-12-11\n\n- First.\n");
  assert.equal(git(dir, "log", "-1", "--format=%s"), "Release 0.2.1");
  assert.equal(git(dir, "describe", "--tags", "--exact-match"), "v0.2.1");
  assert.equal(git(dir, "cat-file", "-t", "v0.2.1"), "tag", "an annotated tag");
  assert.equal(git(dir, "status", "--porcelain"), "", "everything committed");
  assert.match(r.stdout, /Nothing was pushed/);
});

test("release with nothing under Unreleased lists the commits since the last tag", () => {
  const dir = sandbox("# Changelog\n\n## Unreleased\n");
  assert.equal(release(dir, "minor", "--date", "2026-12-20").status, 0);
  fs.writeFileSync(path.join(dir, "a.txt"), "a"); git(dir, "add", "a.txt"); git(dir, "commit", "-q", "-m", "Walk game: a longer lead");
  fs.writeFileSync(path.join(dir, "b.txt"), "b"); git(dir, "add", "b.txt"); git(dir, "commit", "-q", "-m", "Road: a new stop");
  const r = release(dir, "1.0.0", "--date", "2027-01-05");
  assert.equal(r.status, 0, r.stderr);
  const log = read(dir, "CHANGELOG.md");
  assert.match(log, /## Unreleased\n\n## 1\.0\.0 - 2027-01-05\n\n- Walk game: a longer lead\n- Road: a new stop\n\n## 0\.3\.0 - 2026-12-20\n\n- Start\n/);
  assert.doesNotMatch(log.split("## 0.3.0")[0], /Release 0\.3\.0/, "release commits are not listed");
  assert.match(read(dir, "android/app/build.gradle"), /versionCode 1000000/);
});

test("release refuses a dirty tree, an older version, an unknown bump and an existing tag; --dry-run changes nothing", () => {
  const dir = sandbox("# Changelog\n\n## Unreleased\n\n- x\n");
  fs.writeFileSync(path.join(dir, "loose.txt"), "x");
  let r = release(dir, "patch");
  assert.equal(r.status, 1); assert.match(r.stderr, /working tree has changes/);
  fs.unlinkSync(path.join(dir, "loose.txt"));
  r = release(dir, "0.1.9"); assert.equal(r.status, 1); assert.match(r.stderr, /not newer/);
  r = release(dir, "huge"); assert.equal(r.status, 1); assert.match(r.stderr, /unknown bump/);
  r = release(dir); assert.equal(r.status, 1); assert.match(r.stderr, /say which part/);
  git(dir, "tag", "v0.2.1");
  r = release(dir, "patch"); assert.equal(r.status, 1); assert.match(r.stderr, /already exists/);
  r = release(dir, "minor", "--dry-run");
  assert.equal(r.status, 0); assert.match(r.stdout, /0\.2\.0 -> 0\.3\.0/); assert.match(r.stdout, /Dry run/);
  assert.equal(JSON.parse(read(dir, "package.json")).version, "0.2.0");
  assert.equal(git(dir, "status", "--porcelain"), "");
});
