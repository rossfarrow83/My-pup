/* npm run phone:ios and phone:android (scripts/phone-*.sh), run on this Linux machine against stand-ins for the Mac's
   tools (xcodebuild, xcrun devicectl, security), so the steps, the signing settings and the messages are checked
   without a Mac or a phone. Run with: node --test tests/phone-install.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const REPO = path.join(__dirname, "..");
const sh = (s) => "#!/usr/bin/env bash\n" + s + "\n";

/* A throwaway copy of the repo shape the script needs, a bin folder of stand-ins, and a log of every call. */
function rig(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phone-"));
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.copyFileSync(path.join(REPO, "scripts/phone-ios.sh"), path.join(dir, "scripts/phone-ios.sh"));
  fs.writeFileSync(path.join(dir, "package-lock.json"), "{}");
  const bin = path.join(dir, "bin"); fs.mkdirSync(bin);
  const calls = path.join(dir, "calls.log");
  const pem = path.join(dir, "certs.pem");
  const teams = opts.teams || ["ABCDE12345"];
  let pems = "";
  teams.forEach((t, i) => {
    const key = path.join(dir, "k" + i + ".pem"), crt = path.join(dir, "c" + i + ".pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "1",
      "-subj", "/UID=X/CN=Apple Development: Test (ZZZZZZZZZZ)/OU=" + t + "/O=Test/C=GB"], { stdio: "ignore" });
    pems += fs.readFileSync(crt, "utf8");
  });
  fs.writeFileSync(pem, pems);
  const devices = opts.devices || [{ identifier: "DEV-1", deviceProperties: { name: "Ross's iPhone", developerModeStatus: "enabled" },
    hardwareProperties: { platform: "iOS", udid: "00008110-000A", reality: "physical" }, connectionProperties: { pairingState: "paired" } }];
  const stubs = {
    uname: sh('echo Darwin'),
    "xcode-select": sh('echo /Applications/Xcode.app/Contents/Developer'),
    scutil: sh('echo TestMac'),
    security: sh(`echo "security $*" >> ${calls}; cat ${pem}`),
    npm: sh(`echo "npm $*" >> ${calls}`),
    npx: sh(`echo "npx $*" >> ${calls}`),
    xcodebuild: sh(`echo "xcodebuild $*" >> ${calls}
[ "$1" = -version ] && { echo "Xcode 16.4"; exit 0; }
${opts.buildFails ? "exit 65" : ""}
while [ $# -gt 0 ]; do [ "$1" = -derivedDataPath ] && D="$2"; shift; done
mkdir -p "$D/Build/Products/Debug-iphoneos/App.app"`),
    xcrun: sh(`echo "xcrun $*" >> ${calls}
[ "$2" = --version ] && { echo 400; exit 0; }
if [ "$2" = list ]; then while [ $# -gt 0 ]; do [ "$1" = --json-output ] && F="$2"; shift; done
  cat > "$F" <<'J'
${JSON.stringify({ result: { devices } })}
J
exit 0; fi
[ "$3" = process ] && exit ${opts.launchFails ? 1 : 0}
exit 0`),
  };
  for (const [n, s] of Object.entries(stubs)) { fs.writeFileSync(path.join(bin, n), s); fs.chmodSync(path.join(bin, n), 0o755); }
  const run = (args = [], env = {}) => {
    const r = spawnSync("bash", [path.join(dir, "scripts/phone-ios.sh"), ...args], { encoding: "utf8",
      env: Object.assign({}, process.env, { PATH: bin + ":" + process.env.PATH, TR_TEAM_ID: "", TR_BUNDLE_ID: "", TR_DEVICE: "" }, env) });
    return { code: r.status, out: r.stdout + r.stderr, calls: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "" };
  };
  return { dir, run };
}

test("finds the team, builds signed for the plugged-in iPhone without push, installs and opens it", () => {
  const r = rig().run();
  assert.equal(r.code, 0, r.out);
  const build = r.calls.split("\n").find((l) => l.startsWith("xcodebuild -project"));
  assert.match(build, /-destination id=00008110-000A/);
  assert.match(build, /DEVELOPMENT_TEAM=ABCDE12345/);
  assert.match(build, /PRODUCT_BUNDLE_IDENTIFIER=com\.[a-z0-9]+\.trialrun\.t[0-9a-f]{6}/);
  assert.match(build, /CODE_SIGN_ENTITLEMENTS= /, "push entitlements left out for a free Apple ID");
  assert.match(build, /-allowProvisioningUpdates -allowProvisioningDeviceRegistration/);
  assert.match(r.calls, /npx cap sync ios/);
  assert.match(r.calls, /xcrun devicectl device install app --device DEV-1 .*Debug-iphoneos\/App\.app/);
  assert.match(r.calls, /xcrun devicectl device process launch --device DEV-1 com\./);
  assert.match(r.out, /Done\. Trial Run is on Ross's iPhone/);
});

test("the default app ID is the same on every run, so progress is kept", () => {
  const a = rig(), b = a.run(), c = a.run();
  const id = (r) => /PRODUCT_BUNDLE_IDENTIFIER=(\S+)/.exec(r.calls.split("\n").filter((l) => l.startsWith("xcodebuild -project")).pop())[1];
  assert.equal(id(b), id(c));
});

test("settings: TR_BUNDLE_ID and TR_TEAM_ID are used; com.example.trialrun and a bad team are refused", () => {
  const ok = rig({ teams: [] }).run([], { TR_TEAM_ID: "ZYXWV98765", TR_BUNDLE_ID: "com.ross.trialrun" });
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.calls, /DEVELOPMENT_TEAM=ZYXWV98765 PRODUCT_BUNDLE_IDENTIFIER=com\.ross\.trialrun /);
  const ex = rig().run([], { TR_BUNDLE_ID: "com.example.trialrun" });
  assert.equal(ex.code, 1); assert.match(ex.out, /can't be signed by your Apple ID/);
  const bad = rig().run([], { TR_TEAM_ID: "abc" });
  assert.equal(bad.code, 1); assert.match(bad.out, /10 capital letters/);
});

test("no certificate, or two teams: stops with what to do in Xcode", () => {
  const none = rig({ teams: [] }).run();
  assert.equal(none.code, 1); assert.match(none.out, /Xcode > Settings > Accounts/);
  const two = rig({ teams: ["ABCDE12345", "QWERT67890"] }).run();
  assert.equal(two.code, 1); assert.match(two.out, /more than one team/); assert.match(two.out, /export TR_TEAM_ID=/);
});

test("the phone: none, not paired, Developer Mode off, two phones, TR_DEVICE picks one", () => {
  const phone = (name, extra = {}) => Object.assign({ identifier: "ID-" + name, deviceProperties: { name, developerModeStatus: "enabled" },
    hardwareProperties: { platform: "iOS", udid: "UDID-" + name, reality: "physical" }, connectionProperties: { pairingState: "paired" } }, extra);
  let r = rig({ devices: [] }).run();
  assert.equal(r.code, 1); assert.match(r.out, /no iPhone found/);
  r = rig({ devices: [phone("A", { connectionProperties: { pairingState: "unpaired" } })] }).run();
  assert.equal(r.code, 1); assert.match(r.out, /Trust This Computer/);
  r = rig({ devices: [phone("A", { deviceProperties: { name: "A", developerModeStatus: "disabled" } })] }).run();
  assert.equal(r.code, 1); assert.match(r.out, /Developer Mode/);
  const two = rig({ devices: [phone("A"), phone("B")] });
  r = two.run();
  assert.equal(r.code, 1); assert.match(r.out, /more than one iPhone/);
  r = two.run([], { TR_DEVICE: "B" });
  assert.equal(r.code, 0, r.out); assert.match(r.calls, /-destination id=UDID-B/);
  r = rig({ devices: [Object.assign(phone("Sim"), { hardwareProperties: { platform: "iOS", udid: "S", reality: "virtual" } })] }).run();
  assert.equal(r.code, 1, "a simulator is never chosen");
});

test("a failed build stops before installing; a refused launch explains how to trust the Apple ID", () => {
  let r = rig({ buildFails: true }).run();
  assert.equal(r.code, 1); assert.match(r.out, /the Xcode build failed/); assert.doesNotMatch(r.calls, /device install/);
  r = rig({ launchFails: true }).run();
  assert.equal(r.code, 0); assert.match(r.out, /VPN & Device Management/);
  r = rig().run(["--no-launch"]);
  assert.equal(r.code, 0); assert.doesNotMatch(r.calls, /process launch/);
});

test("both scripts are valid bash, executable, and wired into package.json", () => {
  for (const f of ["scripts/phone-ios.sh", "scripts/phone-android.sh"]) {
    execFileSync("bash", ["-n", path.join(REPO, f)]);
    assert.ok(fs.statSync(path.join(REPO, f)).mode & 0o100, f + " is executable");
  }
  const s = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).scripts;
  assert.equal(s["phone:ios"], "bash scripts/phone-ios.sh");
  assert.equal(s["phone:android"], "bash scripts/phone-android.sh");
});

test("phone:android stops with plain steps when the Android SDK is missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phonea-"));
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.copyFileSync(path.join(REPO, "scripts/phone-android.sh"), path.join(dir, "scripts/phone-android.sh"));
  const r = spawnSync("bash", [path.join(dir, "scripts/phone-android.sh")], { encoding: "utf8",
    env: Object.assign({}, process.env, { ANDROID_HOME: "", HOME: dir, LOCALAPPDATA: dir }) });
  assert.equal(r.status, 1); assert.match(r.stdout, /Android SDK wasn't found/);
});
