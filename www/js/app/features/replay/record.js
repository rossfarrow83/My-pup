/* Replay and coaching (replay flag; docs/replay.md): the recording, and the careful carer's day beside it.
   Pure: no DOM, no clock, no Math.random. Imports only the engine, so the Node tests use it as it is.

   buildDay() takes a key day's start snapshot (simui/store.js keeps it for rewinds and "What if?") and the commands
   recorded that day, and plays the day twice from that snapshot, minute by minute:
     - "you": the player's own commands, replayed at the minutes they were given (as replayFrom does), so the lane is
       exactly the day that was played;
     - "carer": the careful carer (carerPolicy, spec 9.1) taking over the same puppy at the same minute. The random
       draws are counter-based (rng.js draw(seed, stream, ...)), so the carer meets the same seeded weather, visitors
       and milestones, and two runs give the same lane (tests/replay.test.mjs).
   Each lane keeps a compact event log (what was done, what the puppy did) and one sample every 10 minutes (room, pose,
   needs and calm in bands), small enough to keep with the progress for the last few days (KEEP_DAYS, MAX_DAY_CHARS).

   Day record (S.sim.replays[i], plain JSON):
     { v, id, keyDay, diff, t0, len, sm, ageW, plan, dict: { p: [pose ids], r: [room ids] },
       you: { ev: [[dt, kind, detail, bodyLanguage?]], smp }, carer: { ev: [[dt, kind, detail, "", why]], smp } }
   dt: minutes from the day's start. kind: a action, c choice on a card, x accident, o wee or poo outside, n nap,
   u unsettled (ladder rung 3 or more, or crying), l alone, s toilet signs, v visitor. smp: 4 characters a sample
   (room and pose as an index into dict in base 36, needs band 0 to 2, calm band 0 to 2). */
import { ageWeeks, carerPolicy, deserialize, observe } from "../sim/index.js";
import { bodyLanguage } from "../sim/bodylang.js";

export const REPLAY_V = 1;
export const SAMPLE_MINUTES = 10;   /* one sample of room, pose, needs and calm every 10 simulated minutes */
export const KEEP_DAYS = 3;         /* the last three days played are kept (a quick trial has three key days) */
export const MAX_EVENTS = 140;      /* per lane; lower-priority events go first when a day is busier */
export const MAX_DAY_CHARS = 14000; /* JSON characters per day, both lanes; a day over this is trimmed (pruneDay) */
export const WINDOW = 90;           /* minutes after a moment over which the two lanes' outcomes are compared */
export const CLUSTER = 10;          /* markers this close together (minutes) are one moment */
export const UNSETTLED_RUNG = 3;    /* the warning ladder's "turns away" rung and above (bodylang.json) count as unsettled */

const NEEDS = ["hunger", "thirst", "bladder", "bowel", "social", "boredom", "sleepPressure"];
/* Commands that are part of something else, or say little on their own: not kept when the day is busy. */
const MINOR = { goTo: 1, carry: 1, stroke: 1, pat: 1, attend: 1, mark: 1, openDoor: 1, closeDoor: 1, radio: 1, endPlay: 1, reward: 1, water: 1, ignore: 1, openBin: 1 };
const TRIP = { takeOut: 1, carryOut: 1, nightTrip: 1 };

/* ---------- Bands, as the meters show them (bodylang.json meterBands, tuning.json indicatorThresholds) ---------- */
function needBand(sim) {
  const s = sim.s, D = sim.D;
  if (s.beh.id === "sleep") return 0;
  const c = sim.rt.ctx || {};
  let worst = 0;
  for (const k of NEEDS) worst = Math.max(worst, s.needs[k] || 0);
  if (c.toiletNeed != null) worst = Math.max(worst, c.toiletNeed);
  return worst >= D.N.urgentNeedAt ? 2 : worst >= D.meterBands.medium ? 1 : 0;
}
function calmBand(sim) {
  const I = sim.D.T.indicatorThresholds, x = sim.s.needs.stress;
  return x > I.stressWorriedAbove ? 2 : x > I.stressUnsettledAbove ? 1 : 0;
}
const unsettled = (sim) => sim.s.beh.id !== "sleep" && (((sim.rt.ladder && sim.rt.ladder.shown) || 0) >= UNSETTLED_RUNG || sim.s.beh.id === "cry");
const clean = (x) => String(x == null ? "" : x).replace(/[^\w.:!|-]/g, "").slice(0, 60);

/* ---------- Why the careful carer did what it did, from what an owner could see (observe()) ---------- */
export function carerReason(sim, a, o) {
  const C = sim.D.schedule.carer;
  switch (a.type) {
    case "takeOut": {
      if (a.force) return "bedtime";
      if (o.toiletSignal) return "signal";
      if (o.lastMeal != null && o.t - o.lastMeal >= C.afterMealMinutes[0] && o.t - o.lastMeal <= C.afterMealMinutes[1]) return "afterMeal";
      if (!o.asleep && o.awakeFor <= C.afterWakeMinutes + C.eventWindowMinutes) return "afterWake";
      if (o.lastPlayEnd != null && o.t - o.lastPlayEnd <= C.afterPlayMinutes + C.eventWindowMinutes) return "afterPlay";
      return "gap";
    }
    case "nightTrip": return "nightWake";
    case "comfort": return "nightComfort";
    case "feed": return "meal";
    case "reward": return o.night ? "rewardNight" : "reward";
    case "interrupt": return "accident";
    case "clean": return "clean";
    case "giveSpace": case "stepIn": case "endVisit": return "uneasy";
    case "childJob": return "child";
    case "briefVisitor": return "visitor";
    case "redirect": return "mouthing";
    case "play": return "play";
    case "train": return "train";
    case "putMat": return "mat";
    case "handle": return "handle";
    case "expose": return "newThings";
    case "leave": return "alone";
    case "comeBack": return "comeBack";
    case "walk": return "walk";
    case "bedPlace": return "bedMove";
    case "puppyProof": return "proof";
    default: return "other";
  }
}

/* ---------- Watching one lane minute by minute ---------- */
function makeLane(sim, t0, len, dict, withBody) {
  const s = sim.s;
  const L = { ev: [], smp: "", open: null, lastLog: s.log.length ? s.log[s.log.length - 1] : null, signals: s.stats.toiletSignals };
  const idx = (list, id) => { let i = list.indexOf(id); if (i < 0) { i = list.length; list.push(id); } return Math.min(35, i).toString(36); };
  const body = () => {
    if (!withBody) return "";
    const b = bodyLanguage(sim);
    return [clean(s.room), clean(b.pose), b.ladderRung || 0, b.signals.slice(0, 4).map((x) => clean(x.id)).join(".")].join("|");
  };
  const dt = () => s.t - t0;
  L.push = (k, d, extra) => { const e = [dt(), k, clean(d)]; if (extra) e.push(...extra); L.ev.push(e); return e; };
  L.sample = () => {
    const b = bodyLanguage(sim);
    L.smp += idx(dict.r, s.room) + idx(dict.p, s.beh.id === "sleep" ? "lieAsleep" : b.pose) + needBand(sim) + calmBand(sim);
  };
  L.action = (a, r, why) => {
    if (!r || r.ok === false || a.type === "decide") return;
    const param = a.type === "leave" ? a.minutes : a.type === "clean" ? a.product : a.type === "handle" ? a.area : a.type === "bedPlace" ? a.place : a.type === "expose" ? a.category : "";
    L.push("a", a.type + (param != null && param !== "" ? ":" + param : ""), withBody ? [body()] : ["", why || ""]);
  };
  /* After each minute: what the log says happened, the toilet signs, unsettled spells and the sample. */
  L.minute = () => {
    let i = L.lastLog ? s.log.lastIndexOf(L.lastLog) + 1 : 0;
    if (L.lastLog && i === 0) i = s.log.findIndex((e) => e.t >= s.t);
    for (; i >= 0 && i < s.log.length; i++) {
      const e = s.log[i], at = (x) => Math.max(0, x - t0);
      if (e.type === "accident" || e.type === "accidentHidden") L.push("x", e.spot + (e.type === "accidentHidden" ? "|h" : ""), withBody ? [body()] : []);
      else if (e.type === "weeOutside" || e.type === "pooOutside") L.push("o", e.wee && e.poo ? "wp" : e.poo ? "p" : "w");
      else if (e.type === "slept" && e.minutes >= 20) { const from = at(e.from); L.ev.push([from, "n", String(Math.min(len - from, e.minutes - (from - (e.from - t0))))]); }
      else if (e.type === "aloneEnded") L.ev.push([at(e.t - e.minutes), "l", e.minutes + (e.cut ? "!" : "")]);
      else if (e.type === "decided" && !e.expired) L.push("c", [e.card, e.option, e.grade].map(clean).join("|"), withBody ? [body()] : []);
      else if (e.type === "visitor") L.push("v", e.category);
    }
    L.lastLog = s.log.length ? s.log[s.log.length - 1] : null;
    if (s.stats.toiletSignals > L.signals) { L.signals = s.stats.toiletSignals; L.push("s", "toilet", withBody ? [body()] : []); }
    const u = unsettled(sim);
    if (u && !L.open) L.open = { from: dt(), bl: body() };
    else if (!u && L.open) L.close();
    if (dt() % SAMPLE_MINUTES === 0 && dt() < len) L.sample();
  };
  L.close = () => { if (!L.open) return; const n = dt() - L.open.from; if (n >= 2) L.ev.push([L.open.from, "u", String(n), L.open.bl]); L.open = null; };
  L.done = () => { L.close(); L.ev.sort((x, y) => x[0] - y[0]); return { ev: trim(dedupe(L.ev)), smp: L.smp }; };
  L.sample();
  return L;
}

/* The same command again within 3 minutes (stroking twice, offering a toy again) is one moment. */
function dedupe(ev) {
  const last = {};
  return ev.filter((e) => { if (e[1] !== "a") return true; const k = e[2].split(":")[0]; if (last[k] != null && e[0] - last[k] < 3) return false; last[k] = e[0]; return true; });
}
const rank = (e) => (e[1] === "a" ? (MINOR[e[2].split(":")[0]] ? 0 : TRIP[e[2].split(":")[0]] ? 3 : 2) : e[1] === "s" || e[1] === "v" || e[1] === "n" ? 1 : 4);
function trim(ev, max = MAX_EVENTS) {
  if (ev.length <= max) return ev;
  const order = ev.map((e, i) => [rank(e), i]).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const drop = new Set(order.slice(0, ev.length - max).map((x) => x[1]));
  return ev.filter((e, i) => !drop.has(i));
}

/* ---------- The two lanes ---------- */
/* The player's day: the recorded commands from the day-start snapshot, minute by minute (as replayFrom does). */
export function playerLane(dayStart, inputs, untilT, opts = {}) {
  const sim = deserialize(dayStart, opts);
  sim.muted++;
  const t0 = sim.s.t, len = untilT - t0, dict = opts.dict || { p: [], r: [] };
  const L = makeLane(sim, t0, len, dict, true);
  const stuck = () => { const c = sim.cardView(); if (c) { const r = sim.act({ type: "decide", option: c.options[0].id }); L.action({ type: "decide" }, r); } };
  const go = (to) => {
    let guard = 0;
    while (sim.s.t < to && guard++ < 100000) {
      if (sim.s.events.pending && !sim.isLive()) { stuck(); if (sim.s.events.pending) break; continue; }
      sim.step(1); L.minute();
    }
  };
  for (const rec of inputs || []) {
    if (rec.t < sim.s.t) continue;
    if (rec.t > untilT) break;
    go(rec.t);
    const r = sim.act(rec.a);
    L.action(rec.a, r);
  }
  go(untilT);
  sim.muted--;
  return { lane: L.done(), sim };
}

/* The careful carer's day: carerPolicy from the same snapshot, as runPolicy runs it, noting why it did each thing. */
export function carerLane(dayStart, untilT, opts = {}) {
  const sim = deserialize(dayStart, opts);
  sim.muted++;
  const t0 = sim.s.t, len = untilT - t0, dict = opts.dict || { p: [], r: [] }, policy = carerPolicy();
  const L = makeLane(sim, t0, len, dict, false);
  let guard = 0;
  while (sim.s.t < untilT) {
    if (sim.s.events.pending) {
      sim.act({ type: "decide", option: policy.decide(sim, sim.s.events.pending.card) });
      if (++guard > 10000) throw new Error("carerLane: stuck on a decision");
      continue;
    }
    const o = observe(sim);
    for (const a of policy.tick(sim, o) || []) {
      const r = sim.act(a);
      L.action(a, r, carerReason(sim, a, o));
      if (sim.s.events.pending) break;
    }
    if (sim.s.events.pending) continue;
    sim.step(1); L.minute();
  }
  sim.muted--;
  return { lane: L.done(), sim };
}

/* One day, both lanes. dayStart: the day-start save; inputs: that day's commands (sim.s.inputs); untilT: where the
   day ended; planFromT: when "Finish the day on your plan" took over, if it did. Returns { day, youHash, carerHash }. */
export function buildDay({ dayStart, inputs, untilT, planFromT = null, keyDay = 1, difficulty = "", data, words } = {}) {
  const opts = { data, words, dict: { p: [], r: [] } };
  const probe = deserialize(dayStart, { data });
  const t0 = probe.s.t, len = Math.max(0, untilT - t0);
  // The careful carer goes first so its lane (dictionary indices included) never depends on the player's day.
  const carer = carerLane(dayStart, untilT, opts), you = playerLane(dayStart, inputs, untilT, opts);
  const day = {
    v: REPLAY_V, id: (probe.s.seed >>> 0) + ":" + t0, keyDay: keyDay | 0, diff: clean(difficulty), t0, len,
    sm: ((probe.s.startMinute + t0) % 1440 + 1440) % 1440, ageW: ageWeeks(probe.s),
    plan: planFromT != null && planFromT > t0 && planFromT < untilT ? planFromT - t0 : null,
    dict: opts.dict, you: you.lane, carer: carer.lane
  };
  return { day: pruneDay(day), youHash: you.sim.hash(), carerHash: carer.sim.hash() };
}

/* Keeps a day under MAX_DAY_CHARS: each lane gets a fixed half (after a reserve for the header) and trims its own least
   telling events (routine commands first), so the careful carer's lane never depends on the player's day. */
const HEAD_CHARS = 1200; // header and pose/room dictionary (in practice about 300)
export function pruneDay(day, max = MAX_DAY_CHARS) {
  const each = Math.floor((max - HEAD_CHARS) / 2); // a fixed share: never depends on the other lane
  for (const lane of [day.you, day.carer]) {
    let n = MAX_EVENTS;
    lane.ev = trim(lane.ev, n);
    while (JSON.stringify(lane).length > each && n > 20) { n -= 10; lane.ev = trim(lane.ev, n); }
  }
  return day;
}
export const dayChars = (day) => JSON.stringify(day).length;

/* Adds a day to the kept list (newest last, one per id, the last KEEP_DAYS). */
export function keepDay(list, day, keep = KEEP_DAYS) {
  const out = (Array.isArray(list) ? list : []).filter((d) => d && d.id !== day.id);
  out.push(day);
  return out.slice(-keep);
}

/* ---------- Reading a kept day back (from the save, so checked: it may come from another device) ---------- */
const KINDS = { a: 1, c: 1, x: 1, o: 1, n: 1, u: 1, l: 1, s: 1, v: 1 };
const str = (x, n = 60) => (typeof x === "string" ? x.replace(/[^\w.:!|,-]/g, "").slice(0, n) : "");
function readLane(l, len, nSamples) {
  if (!l || typeof l !== "object" || !Array.isArray(l.ev)) return null;
  const ev = [];
  for (const e of l.ev.slice(0, MAX_EVENTS * 2)) {
    if (!Array.isArray(e) || !Number.isFinite(e[0]) || !KINDS[e[1]]) continue;
    const t = Math.max(0, Math.min(len, Math.round(e[0])));
    ev.push({ t, k: e[1], d: str(e[2]), bl: str(e[3], 80), w: str(e[4], 20) });
  }
  ev.sort((a, b) => a.t - b.t);
  const raw = typeof l.smp === "string" ? l.smp.slice(0, nSamples * 4) : "";
  const smp = [];
  for (let i = 0; i + 3 < raw.length; i += 4) smp.push({ r: parseInt(raw[i], 36) || 0, p: parseInt(raw[i + 1], 36) || 0, need: Math.min(2, +raw[i + 2] || 0), calm: Math.min(2, +raw[i + 3] || 0) });
  return { ev, smp };
}
export function readDay(d) {
  if (!d || typeof d !== "object" || d.v !== REPLAY_V) return null;
  const len = Number.isFinite(d.len) ? Math.max(60, Math.min(2880, Math.round(d.len))) : 0;
  if (!len) return null;
  const n = Math.ceil(len / SAMPLE_MINUTES);
  const you = readLane(d.you, len, n), carer = readLane(d.carer, len, n);
  if (!you || !carer) return null;
  const dict = d.dict && typeof d.dict === "object" ? d.dict : {};
  const ids = (x) => (Array.isArray(x) ? x.slice(0, 36).map((v) => str(v, 20)) : []);
  return {
    id: str(String(d.id), 40), keyDay: Math.max(0, Math.min(9, d.keyDay | 0)), diff: str(d.diff, 12), t0: Number.isFinite(d.t0) ? d.t0 : 0, len,
    sm: Number.isFinite(d.sm) ? ((Math.round(d.sm) % 1440) + 1440) % 1440 : 420, plan: Number.isFinite(d.plan) ? Math.max(0, Math.min(len, d.plan)) : null,
    poses: ids(dict.p), rooms: ids(dict.r), you, carer
  };
}

/* ---------- Moments: markers from either lane, gathered where they fall close together ---------- */
const evStart = (e) => e.t;
export function moments(dd) {
  const all = [];
  for (const lane of ["you", "carer"]) for (const e of dd[lane].ev) all.push({ lane, e });
  all.sort((a, b) => evStart(a.e) - evStart(b.e) || (a.lane === "you" ? -1 : 1));
  const out = [];
  let cur = null;
  for (const x of all) {
    if (!cur || x.e.t - cur.t >= CLUSTER) { cur = { t: x.e.t, you: [], carer: [] }; out.push(cur); }
    cur[x.lane].push(x.e);
  }
  out.forEach((m, i) => { m.i = i; });
  return out;
}

/* What followed in one lane over the next WINDOW minutes: accidents, wees and poos outside, unsettled minutes and
   minutes with a need building to urgent (from the samples). */
export function outcome(dd, lane, t, win = WINDOW) {
  const L = dd[lane], end = Math.min(dd.len, t + win);
  let acc = 0, out = 0, uns = 0, urgent = 0;
  for (const e of L.ev) {
    if (e.k === "x" && e.t >= t && e.t <= end) acc++;
    else if (e.k === "o" && e.t >= t && e.t <= end) out++;
    else if (e.k === "u") { const a = Math.max(t, e.t), b = Math.min(end, e.t + (+e.d || 0)); if (b > a) uns += b - a; }
  }
  for (let i = Math.floor(t / SAMPLE_MINUTES); i * SAMPLE_MINUTES < end && i < L.smp.length; i++) if (L.smp[i].need >= 2) urgent += SAMPLE_MINUTES;
  return { acc, out, uns, urgent };
}
/* How much better the careful carer's next 90 minutes went (positive) or yours did (negative). An accident weighs
   most; then unsettled minutes, urgent-need minutes, and wees outside. */
export function score(o) { return o.acc * 30 + o.uns + o.urgent * 0.5 - o.out * 5; }
export function difference(dd, m, win = WINDOW) {
  const you = outcome(dd, "you", m.t, win), carer = outcome(dd, "carer", m.t, win);
  return { you, carer, diff: score(you) - score(carer) };
}

/* Did the two of you do something different at this moment? (Commands, by type; choices on a card, by option.) */
const doing = (evs) => new Set(evs.filter((e) => e.k === "a" || e.k === "c").map((e) => (e.k === "c" ? "c:" + e.d.split("|").slice(0, 2).join("|") : e.d.split(":")[0])));
export function differs(m) {
  const a = doing(m.you), b = doing(m.carer);
  if (a.size !== b.size) return true;
  for (const x of a) if (!b.has(x)) return true;
  return false;
}

/* The biggest three moments: where the careful carer's next 90 minutes went most clearly better and the two of you
   did something different, at least WINDOW minutes apart, largest first. Framed in the view as what to try next time. */
export function biggest(dd, ms = moments(dd), n = 3, minDiff = 5) {
  const cand = ms.map((m) => Object.assign({ m }, difference(dd, m))).filter((x) => x.diff >= minDiff && differs(x.m)).sort((a, b) => b.diff - a.diff || a.m.t - b.m.t);
  const out = [];
  for (const c of cand) { if (out.length >= n) break; if (out.every((o) => Math.abs(o.m.t - c.m.t) >= WINDOW)) out.push(c); }
  return out;
}

/* The sample at minute t of a lane, and the body language the player saw nearest t (an event's own, else the sample). */
export function sampleAt(dd, lane, t) { const s = dd[lane].smp; return s.length ? s[Math.max(0, Math.min(s.length - 1, Math.floor(t / SAMPLE_MINUTES)))] : null; }
export function bodyAt(dd, m) {
  const e = m.you.find((x) => x.bl);
  if (e) { const [room, pose, rung, sig] = e.bl.split("|"); return { room, pose, rung: +rung || 0, signals: sig ? sig.split(".").filter(Boolean) : [], exact: true }; }
  const s = sampleAt(dd, "you", m.t);
  return s ? { room: dd.rooms[s.r] || "kitchen", pose: dd.poses[s.p] || "stand", rung: 0, signals: [], exact: false } : null;
}
