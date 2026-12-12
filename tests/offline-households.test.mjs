/* Offline-first households, the merge rules (features/offline/merge.js; docs/offline-households.md). No browser.
   - The phone's clock is moved onto the server's (serverTime).
   - Two phones feed the puppy in the same hour: both recorded, counted once, for whoever did it first, in either order.
   - Duty hand-over conflicts: decided by time on the server's clock and who was allowed at that point, in either order.
   - Property checks, on randomised households: whatever order the actions reach the server in (and with copies sent
     again after a lost answer), the server ends exactly where merge() of the whole set does; every action is in the log
     once or refused with a reason; each moment counts once.
   - What the phone makes of the server's answers; catching up skips moment rows a later row in the batch replaces.
   - TRCloud.liveReplay (www/js/cloud.js) sends the phone's clock with each action and keeps the server's answer.
   Run with: node --test tests/offline-households.test.mjs   (OH_SEEDS=n for more random households; default 300) */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import * as M from "../www/js/app/features/offline/merge.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADA = "a1", BEN = "b2", CY = "c3";
const T0 = Date.UTC(2026, 11, 14, 8, 0);   // Monday 14 December 2026, 08:00
const min = (n) => n * 60000;
const owner = (uid) => uid === ADA;

/* A small seeded generator, so a failing household can be found again (seed in the message). */
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, list) => list[Math.floor(r() * list.length)];
function shuffle(r, list) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

test("the phone's clock is moved onto the server's", () => {
  const now = T0 + min(60);
  /* Within the grace (the trip to the server): taken as it is. */
  assert.equal(M.serverTime(T0, now - 3000, now), T0);
  /* A phone ten minutes fast: its action at "08:10" happened at 08:00 on the server's clock. */
  assert.equal(M.serverTime(T0 + min(10), now + min(10), now), T0);
  /* A phone five minutes slow. */
  assert.equal(M.serverTime(T0 - min(5), now - min(5), now), T0);
  /* Never later than the server's now. */
  assert.equal(M.serverTime(now + min(1), now, now), now);
  assert.equal(M.serverTime(T0 + 0.7, now, now), T0);
});

const MOMENTS = { breakfast: { at: T0, win: 30 }, lunch: { at: T0 + min(240), win: 30 }, supper: { at: T0 + min(600), win: 30 } };
const START = { morning: ADA, day: ADA, evening: BEN, night: ADA };
const ctx = { isOwner: owner, moments: MOMENTS, members: [ADA, BEN, CY] };

test("two phones feed the puppy in the same hour: both recorded, counted once, for whoever was first, in either order", () => {
  const ada = { cid: "momen-ada000000001", actor: ADA, kind: "moment", moment: "breakfast", payload: { opt: 0 }, at: T0 + min(1) };
  const ben = { cid: "momen-ben000000001", actor: BEN, kind: "moment", moment: "breakfast", payload: { opt: 0 }, at: T0 + min(3) };
  /* Ben's phone reconnects first, then Ada's (whose answer was earlier). */
  const s1 = M.serverState(START);
  assert.equal(M.serverStep(s1, ben, ctx).status, "applied");
  const r1 = M.serverStep(s1, ada, ctx);
  assert.equal(r1.status, "applied");
  assert.equal(r1.took_over_from, BEN, "Ada's earlier answer takes the credit from Ben's");
  /* The other order. */
  const s2 = M.serverState(START);
  M.serverStep(s2, ada, ctx);
  const r2 = M.serverStep(s2, ben, ctx);
  assert.equal(r2.status, "already_done");
  assert.equal(r2.done_by, ADA);
  for (const s of [s1, s2]) {
    assert.equal(s.done.breakfast.actor, ADA, "it counts for Ada");
    assert.deepEqual(s.log.map((x) => x.cid).sort(), [ada.cid, ben.cid].sort(), "both are recorded");
  }
  assert.deepEqual(s1.log.map((x) => x.kind), ["moment", "moment"]);
  assert.deepEqual(s2.log.map((x) => x.kind), ["moment", "moment_also"]);
  const m = M.foldMoments([ben, ada]).breakfast;
  assert.equal(m.counted.cid, ada.cid);
  assert.deepEqual(m.also.map((x) => x.cid), [ben.cid]);
  /* Sending Ben's again (a lost answer) changes nothing. */
  const again = M.serverStep(s2, ben, ctx);
  assert.equal(again.status, "duplicate");
  assert.equal(again.kind, "moment_also");
  assert.equal(M.outcome({ ok: true, result: again }).type, "also");
  assert.equal(s2.log.length, 2);
  /* The same time on both phones: the client action id settles it, the same way every time. */
  const tie = M.foldMoments([Object.assign({}, ben, { at: ada.at }), ada]).breakfast;
  assert.equal(tie.counted.cid, ada.cid);
  /* Outside the window (with the two minutes' grace): refused, with a reason. */
  assert.deepEqual(M.serverStep(M.serverState(START), Object.assign({}, ben, { cid: "momen-late00000001", at: T0 + min(33) }), ctx), { error: "window_closed" });
  assert.equal(M.serverStep(M.serverState(START), Object.assign({}, ben, { cid: "momen-edge00000001", at: T0 + min(32) }), ctx).status, "applied");
});

test("duty hand-over conflicts are settled by time on the server's clock, the other phone told", () => {
  /* Ben holds the evening. Offline, Ada (who owns the household) gives it to Cy at 10:00; Ben, also offline and still
     thinking it is his, gives it to Ada at 10:05. By then it was Cy's, so Ben's change does not stand. */
  const adaCover = { cid: "cover-ada000000001", actor: ADA, kind: "cover", payload: { grp: "evening", to: CY }, at: T0 + min(120) };
  const benCover = { cid: "cover-ben000000001", actor: BEN, kind: "cover", payload: { grp: "evening", to: ADA }, at: T0 + min(125) };
  /* Ben reconnects first: his change is applied (it is all the server knows), then Ada's earlier one overrules it. */
  const s1 = M.serverState(START);
  assert.equal(M.serverStep(s1, benCover, ctx).status, "applied");
  assert.equal(s1.cover.evening, ADA);
  const r = M.serverStep(s1, adaCover, ctx);
  assert.equal(r.status, "applied");
  assert.equal(r.holder, CY);
  const row = s1.log[s1.log.length - 1];
  assert.equal(row.payload.to, CY, "the row says who holds it now, for phones that apply rows in order");
  assert.ok(M.undoes({ kind: "cover", grp: "evening", to: ADA, at: benCover.at }, { kind: "cover", actor: ADA, payload: row.payload, at: row.at }, BEN), "Ben's phone sees its change was undone");
  /* Ada reconnects first: Ben's change arrives later and is superseded at once. */
  const s2 = M.serverState(START);
  M.serverStep(s2, adaCover, ctx);
  const sup = M.serverStep(s2, benCover, ctx);
  assert.equal(sup.status, "superseded");
  assert.equal(sup.holder, CY);
  assert.equal(sup.by, ADA);
  assert.deepEqual(M.outcome({ ok: true, result: sup }), { type: "superseded", holder: CY, by: ADA, at: adaCover.at });
  for (const s of [s1, s2]) assert.equal(s.cover.evening, CY, "Cy holds the evening either way");
  const all = M.merge(START, [benCover, adaCover], owner);
  assert.equal(all.cover.evening, CY);
  assert.deepEqual(all.stands, { [adaCover.cid]: true, [benCover.cid]: false });
  /* Latest change wins when both could make it: Ada gives the night to Ben at 10:00, then to Cy at 10:10. */
  const a1 = { cid: "cover-ada000000002", actor: ADA, kind: "cover", payload: { grp: "night", to: BEN }, at: T0 + min(120) };
  const a2 = { cid: "cover-ada000000003", actor: ADA, kind: "cover", payload: { grp: "night", to: CY }, at: T0 + min(130) };
  for (const order of [[a1, a2], [a2, a1]]) { const s = M.serverState(START); order.forEach((a) => M.serverStep(s, a, ctx)); assert.equal(s.cover.night, CY); }
  /* Someone who never held it, and is not the owner, cannot take it. */
  const cy = { cid: "cover-cy0000000001", actor: CY, kind: "cover", payload: { grp: "morning", to: CY }, at: T0 + min(5) };
  const s3 = M.serverState(START);
  assert.equal(M.serverStep(s3, cy, ctx).status, "superseded");
  assert.equal(s3.cover.morning, ADA);
  /* Anyone outside the trial cannot be given a part. */
  assert.deepEqual(M.serverStep(M.serverState(START), Object.assign({}, a1, { cid: "cover-bad000000001", payload: { grp: "night", to: "zz" } }), ctx), { error: "invalid_input" });
});

/* ---------- Property checks ---------- */
function household(seed) {
  const r = rng(seed), people = [ADA, BEN, CY], acts = [];
  const start = {}; for (const g of M.GROUPS) start[g] = pick(r, people);
  const n = 4 + Math.floor(r() * 18);
  for (let i = 0; i < n; i++) {
    const actor = pick(r, people), cid = (r() < 0.5 ? "momen-" : "cover-") + seed.toString(36) + "x" + i.toString(36) + Math.floor(r() * 1e6).toString(36);
    /* Times on a coarse grid, so ties happen and the client action id has to settle them. */
    const at = T0 + Math.floor(r() * 24) * min(30) + (r() < 0.3 ? 0 : Math.floor(r() * 3) * 1000);
    const k = r();
    if (k < 0.45) acts.push({ cid, actor, kind: "moment", moment: pick(r, Object.keys(MOMENTS)), payload: { opt: 0 }, at: pick(r, Object.values(MOMENTS)).at + Math.floor((r() * 40 - 5) * 60000) });
    else if (k < 0.9) acts.push({ cid, actor, kind: "cover", payload: { grp: pick(r, M.GROUPS), to: pick(r, people) }, at });
    else acts.push({ cid, actor, kind: "swap_answer", payload: { grp: pick(r, M.GROUPS), accept: true, swap: "s" + i }, at });
  }
  return { start, acts };
}
/* Where the server ended: who holds each part, who each moment counts for, what was recorded and refused. */
function project(s, refused) {
  const counted = {}; for (const k of Object.keys(s.done)) counted[k] = s.done[k].cid;
  return { cover: s.cover, counted, recorded: s.log.map((x) => x.cid).sort(), refused: [...refused].sort() };
}
function run(start, order, r) {
  const s = M.serverState(start), refused = new Set();
  for (const a of order) {
    const res = M.serverStep(s, a, ctx);
    if (res.error) refused.add(a.cid);
    /* Now and then the phone did not hear the answer and sends the same action again. */
    if (r() < 0.25) { const again = M.serverStep(s, a, ctx); assert.ok(again.status === "duplicate" || (again.error && res.error), "a copy is recognised"); }
  }
  return project(s, refused);
}

test("property: the order actions reach the server in never changes where the household ends", () => {
  const SEEDS = +process.env.OH_SEEDS || 300;
  let checked = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { start, acts } = household(seed), r = rng(seed * 7 + 3);
    /* What merge() says of the whole set. */
    const ok = acts.filter((a) => a.kind !== "moment" || M.inWindow(MOMENTS[a.moment], a.at));
    const m = M.merge(start, ok, owner), counted = {};
    for (const k of Object.keys(m.moments)) counted[k] = m.moments[k].counted.cid;
    const expect = { cover: Object.assign({}, start, m.cover), counted, recorded: ok.map((a) => a.cid).sort(), refused: acts.filter((a) => !ok.includes(a)).map((a) => a.cid).sort() };
    for (let i = 0; i < 12; i++) {
      const got = run(start, i === 0 ? acts : i === 1 ? acts.slice().reverse() : shuffle(r, acts), r);
      assert.deepEqual(got, expect, `household ${seed}, order ${i}`);
      checked++;
    }
    /* Each moment counts once: one counted answer, every other answer to it "also done". */
    for (const k of Object.keys(m.moments)) assert.equal(1 + m.moments[k].also.length, ok.filter((a) => a.kind === "moment" && a.moment === k).length);
  }
  assert.ok(checked >= 12 * 300 || process.env.OH_SEEDS);
});

test("property: replaying the same queue twice, or in two halves from two phones, ends the same", () => {
  for (let seed = 1000; seed < 1150; seed++) {
    const { start, acts } = household(seed), r = rng(seed);
    const once = run(start, acts, r);
    const twice = run(start, acts.concat(shuffle(r, acts)), r);
    assert.deepEqual(twice, once, `household ${seed}: a whole queue sent again changes nothing`);
    /* Two phones' queues, each in its own order (as each phone keeps it), interleaved at random. */
    const a = acts.filter((x) => x.actor !== BEN), b = acts.filter((x) => x.actor === BEN), mixed = [];
    while (a.length || b.length) mixed.push((b.length && (!a.length || r() < 0.5) ? b : a).shift());
    assert.deepEqual(run(start, mixed, r), once, `household ${seed}: interleaved queues`);
  }
});

/* ---------- On the phone ---------- */
test("what the phone makes of the server's answers", () => {
  assert.equal(M.outcome({ ok: false, error: { code: "offline" } }).type, "retry");
  assert.equal(M.outcome({ ok: false, error: { code: "too_many_requests" } }).type, "retry");
  assert.deepEqual(M.outcome({ ok: false, error: { code: "window_closed" } }), { type: "refused", code: "window_closed" });
  assert.deepEqual(M.outcome({ ok: false, error: { code: "trial_ended" } }), { type: "refused", code: "trial_ended" });
  assert.equal(M.outcome({ ok: true, result: { status: "applied", seq: 3 } }).type, "synced");
  assert.equal(M.outcome({ ok: true, result: { status: "applied", seq: 3, took_over_from: BEN } }).took_over_from, BEN);
  assert.equal(M.outcome({ ok: true, result: { status: "duplicate", seq: 3, kind: "moment" } }).type, "synced");
  const also = M.outcome({ ok: true, result: { status: "already_done", done_by: ADA, done_at: "2026-12-14T08:01:00Z", name: "Ada" } });
  assert.deepEqual(also, { type: "also", by: ADA, name: "Ada", at: Date.parse("2026-12-14T08:01:00Z") });
  assert.equal(M.outcome({ ok: true, result: { status: "duplicate", kind: "cover_superseded", holder: CY } }).holder, CY);
  assert.equal(M.outcome(null).type, "retry");
});

test("a row that undoes this phone's action is recognised; later changes are just changes", () => {
  const mine = { kind: "moment", moment: "breakfast", at: T0 + min(3) };
  assert.ok(M.undoes(mine, { kind: "moment", actor: ADA, moment_id: "breakfast", occurred_at: new Date(T0 + min(1)).toISOString() }, BEN));
  assert.ok(!M.undoes(mine, { kind: "moment", actor: ADA, moment_id: "breakfast", occurred_at: new Date(T0 + min(5)).toISOString() }, BEN), "a later answer is not counted over Ben's");
  assert.ok(!M.undoes(mine, { kind: "moment_also", actor: ADA, moment_id: "breakfast", occurred_at: new Date(T0).toISOString() }, BEN));
  assert.ok(!M.undoes(mine, { kind: "moment", actor: BEN, moment_id: "breakfast", occurred_at: new Date(T0).toISOString() }, BEN), "not my own row");
  const cover = { kind: "cover", grp: "night", to: BEN, at: T0 + min(10) };
  assert.ok(!M.undoes(cover, { kind: "cover", actor: ADA, payload: { grp: "night", to: CY }, occurred_at: new Date(T0 + min(20)).toISOString() }, BEN));
  assert.ok(!M.undoes(cover, { kind: "cover", actor: ADA, payload: { grp: "night", to: BEN }, occurred_at: new Date(T0).toISOString() }, BEN), "same result: nothing to tell");
  assert.ok(!M.undoes(cover, { kind: "cover", actor: ADA, payload: { grp: "day", to: CY }, occurred_at: new Date(T0).toISOString() }, BEN));
});

test("catching up: only the last moment row in a batch decides the credit", () => {
  const rows = [{ seq: 4, kind: "moment", moment_id: "m1" }, { seq: 5, kind: "cover" }, { seq: 6, kind: "moment", moment_id: "m1" }, { seq: 7, kind: "moment", moment_id: "m2" }, { seq: 8, kind: "moment_also", moment_id: "m2" }];
  assert.deepEqual([...M.skipInBatch(rows)], [4]);
  assert.equal(M.skipInBatch([]).size, 0);
});

/* ---------- TRCloud.liveReplay ---------- */
test("TRCloud.liveReplay sends the action with the phone's clock, and keeps the server's answer", async () => {
  const SRC = fs.readFileSync(path.join(HERE, "..", "www", "js", "cloud.js"), "utf8");
  const calls = [];
  const client = {
    rpc: (name, args) => { calls.push({ name, args }); return Promise.resolve(args.p_moment === "closed" ? { data: null, error: { message: "window_closed" } } : { data: { status: "superseded", holder: CY, seq: 9 }, error: null }); },
    auth: { initialize: async () => ({ error: null }), getSession: async () => ({ data: { session: { user: { id: ADA } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }
  };
  const load = (online) => {
    const win = { TR_CONFIG: { supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "public", siteUrl: "https://site.example/" }, navigator: { onLine: online }, location: new URL("https://site.example/#home"),
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, history: { replaceState() {} }, addEventListener() {}, supabase: { createClient: () => client }, fetch: () => Promise.reject(new Error("no network")) };
    const sandbox = { window: win, console: { log() {}, warn() {}, error() {} }, URL, URLSearchParams, AbortController, JSON, Promise, setTimeout, clearTimeout, Date };
    vm.createContext(sandbox); vm.runInContext(SRC, sandbox, { filename: "cloud.js" });
    return win.TRCloud;
  };
  const C = load(true), TID = "c3300000-0000-0000-0000-000000000001";
  assert.equal(typeof C.liveReplay, "function");
  assert.equal((await C.liveReplay("nope", { kind: "cover", client_id: "device-1", cid: "cover-000001" })).error.code, "invalid_input");
  assert.equal(calls.length, 0, "bad ids never reach the server");
  const before = Date.now();
  const r = JSON.parse(JSON.stringify(await C.liveReplay(TID, { kind: "cover", payload: { grp: "night", to: CY }, client_id: "device-1", cid: "cover-000002", at: T0 })));
  assert.deepEqual(r, { ok: true, result: { status: "superseded", holder: CY, seq: 9 } });
  const sent = calls[0];
  assert.equal(sent.name, "live_replay");
  assert.equal(sent.args.p_client_action_id, "cover-000002");
  assert.equal(sent.args.p_occurred_at, new Date(T0).toISOString());
  assert.ok(Date.parse(sent.args.p_sent_at) >= before && Date.parse(sent.args.p_sent_at) <= Date.now(), "the phone's clock when sending");
  const bad = await C.liveReplay(TID, { kind: "moment", moment: "closed", client_id: "device-1", cid: "momen-000003", at: T0 });
  assert.equal(bad.error.code, "window_closed");
  const off = await load(false).liveReplay(TID, { kind: "moment", moment: "m", client_id: "device-1", cid: "momen-000004", at: T0 });
  assert.equal(off.error.code, "offline", "offline: nothing is sent; the app keeps it queued");
});

test("the service worker never caches the household's server calls", () => {
  const sw = fs.readFileSync(path.join(HERE, "..", "www", "sw.js"), "utf8");
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/, "requests to other origins (Supabase) are left to the network");
  assert.doesNotMatch(sw, /rpc\/|live_replay|supabase\.co/, "no server address is listed for caching");
});
