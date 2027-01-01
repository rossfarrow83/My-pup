/* Progress from two devices put together (www/js/app/features/devicesync/merge.js; deviceSync flag, docs/device-sync.md).
   Run with: node --test tests/device-sync.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { mergeProgress, progressKey } from "../www/js/app/features/devicesync/merge.js";

const base = () => ({
  v: 1, name: "Ada", xp: 100, view: "learn", pup: { name: "Biscuit", look: 1 },
  learn: { done: { 1: true, 2: true }, open: 3, card: 2 },
  road: { done: { s1: 1000 }, trialDone: false },
  onboard: { done: true, step: "done" },
  badges: { first: true }, steps: {}, jsteps: { "sco:a": true }, qr: { "L1.0": 1 }, review: {},
  skillLv: { toilet: 1 }, best: { sit: 1, walk: -1, toilets: 2, acc: 3, nightClean: false },
  daily: { best: 2, streak: 1 },
  test: { mc: { status: "idle", passed: false, score: 0 }, hz: { status: "idle", passed: false }, rd: { status: "idle", passed: false } },
  certOnline: null, local: { area: "EH6" }
});

test("nothing finished on the other device is lost; this device's settings and screen stay", () => {
  const phone = base();
  const desk = Object.assign(base(), { name: "Ada L", xp: 160, view: "road", pup: { name: "Rolo", look: 2 } });
  desk.learn.done[4] = true; desk.road.done.s2 = 2000; desk.road.done.s1 = 500; desk.road.trialDone = true;
  desk.badges.streak = true; desk.qr["L4.1"] = 0; desk.skillLv.toilet = 3; desk.skillLv.play = 1;
  desk.best = { sit: 3, walk: 4, toilets: 1, acc: 1, nightClean: true };
  desk.test.mc = { status: "done", passed: true, score: 18 }; desk.daily.best = 5;
  desk.certOnline = { code: "TRC-AAAA-BBBB", link: "https://example.test/verify.html?code=TRC-AAAA-BBBB" };
  const m = mergeProgress(phone, desk);
  assert.equal(m.name, "Ada"); assert.equal(m.view, "learn"); assert.equal(m.pup.name, "Biscuit"); assert.equal(m.learn.open, 3);
  assert.deepEqual(Object.keys(m.learn.done).sort(), ["1", "2", "4"]);
  assert.deepEqual(m.road.done, { s1: 500, s2: 2000 });
  assert.equal(m.road.trialDone, true);
  assert.equal(m.xp, 160);
  assert.deepEqual(m.badges, { first: true, streak: true });
  assert.deepEqual(m.qr, { "L1.0": 1, "L4.1": 0 });
  assert.deepEqual(m.skillLv, { toilet: 3, play: 1 });
  assert.deepEqual(m.best, { sit: 3, walk: 4, toilets: 2, acc: 1, nightClean: true });
  assert.equal(m.daily.best, 5); assert.equal(m.daily.streak, 1);
  assert.equal(m.test.mc.passed, true); assert.equal(m.test.mc.score, 18);
  assert.equal(m.certOnline.code, "TRC-AAAA-BBBB");
  assert.equal(m.local.area, "EH6");
  /* the inputs are not changed */
  assert.deepEqual(phone, base());
});

test("both ways round give the same progress, and merging again changes nothing", () => {
  const a = base(), b = base();
  a.learn.done[5] = true; a.xp = 130; b.learn.done[6] = true; b.road.done.s3 = 3000; b.xp = 120;
  const ab = mergeProgress(a, b), ba = mergeProgress(b, a);
  assert.equal(progressKey(ab), progressKey(ba));
  assert.equal(progressKey(mergeProgress(ab, b)), progressKey(ab));
  assert.notEqual(progressKey(ab), progressKey(a));
});

test("a test part under way here, or already passed here, is kept; a failed part elsewhere adds nothing", () => {
  const here = base(), there = base();
  here.test.hz = { status: "run", passed: false, found: [1] };
  there.test.hz = { status: "done", passed: true, found: [1, 2, 3] };
  here.test.rd = { status: "done", passed: true, score: 12 };
  there.test.rd = { status: "done", passed: true, score: 14 };
  there.test.mc = { status: "done", passed: false, score: 9 };
  const m = mergeProgress(here, there);
  assert.equal(m.test.hz.status, "run");
  assert.equal(m.test.rd.score, 12);
  assert.equal(m.test.mc.passed, false); assert.equal(m.test.mc.score, 0);
});

test("odd shapes: missing fields, nulls, arrays and prototype keys do no harm", () => {
  assert.equal(mergeProgress(null, null), null);
  assert.deepEqual(mergeProgress(null, { v: 1, xp: 3 }), { v: 1, xp: 3 });
  assert.deepEqual(mergeProgress({ v: 1, xp: 2 }, null), { v: 1, xp: 2 });
  const m = mergeProgress({ v: 1 }, JSON.parse('{"v":1,"xp":5,"learn":{"done":{"__proto__":{"x":1},"2":true}},"badges":[1],"best":{"sit":"x"}}'));
  assert.equal(m.xp, 5);
  assert.deepEqual(Object.keys(m.learn.done), ["2"]);
  assert.equal(({}).x, undefined);
  assert.equal(m.badges, undefined);
});
