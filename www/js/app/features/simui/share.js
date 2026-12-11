/* The simulation's live trial with a household (sim2 and liveHouseholds flags; see docs/live-households.md).
   features/live/sync.js does the sharing (the server's action log, Realtime, the offline queue, presence, the rota
   and swaps) for whichever live trial is on this phone; this module plugs the simulation in as lhHosts.sim.

   What is shared, as with the hour-by-hour trial: the moments of the routine plan (store.js livePlanned) and the
   night wakings the model expects at the start (simui/reminders.js), each answered once; the rota; swap requests;
   the end. The server reminds whoever is on duty at those moments. Each phone runs the same simulation from the
   same snapshot (the engine is deterministic) and applies everyone's answers at the minute they were given; what
   each person does with the puppy on their own screen besides that stays on their phone.

   Also here: answering a moment on this phone (the "Do it now" buttons, or the same care from the action bar while a
   moment is open), which the reminders and the household both follow. */
import { t } from "../../core/i18n.js";
import { onBoot } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { safeText } from "../../core/untrusted.js";
import { isYou, shared, who } from "../household.js";
import { LH, LH_ON, lhEnqueue, lhHosts, lhIdx, lhLinked, lhMe } from "../live/sync.js";
import { liveSchedule } from "../trial/reminders.js";
import { forecastNightWakings } from "../sim/index.js";
import { SIM_WANTED } from "./load.js";
import { P, doAct, onAct, setLine } from "./play.js";
import { MOMENT_KEYS, remDef } from "./reminders.js";
import { adoptSave, endTrialNow, liveAt, liveDayOf, liveEndT, liveGroup, liveNowT, livePlanned, persist, sim, simData, simS } from "./store.js";

const GROUPS = ["morning", "day", "evening", "night"];
const KINDS = ["meal", "toilet", "train", "walk", "night"];
const keyOf = (id) => String(id || "").replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/^night\d+$/, "night");
const label = (k) => t("sim.ui.moment." + (MOMENT_KEYS.includes(keyOf(k)) ? keyOf(k) : "other"));
const L = () => S.sim && S.sim.live;
const isSimLive = () => !!(S.sim && S.sim.mode === "live" && L() && S.sim.save);
export const liveLid = () => { const l = L(); if (!l) return null; if (!l.lid) l.lid = "s" + ((S.sim.seed >>> 0).toString(36)); return l.lid; };
/* Who covers a part of the day, as an index in S.house.people (the rota from the set-up, or the household's). */
const coverIdx = (g) => { const i = S.liveSetup.cover && S.liveSetup.cover[g]; return S.house.people[i] != null ? i : 0; };

/* "Your turn." / "Ada's turn." in a reminder, as in the hour-by-hour trial's reminders. */
export function shareTurn(g) {
  if (!shared()) return "";
  const i = coverIdx(g || "day");
  return isYou(i) || (lhLinked() && i === lhMe()) ? t("trial.reminders.your_turn") : t("trial.reminders.s_turn", { i: who(i) });
}

/* ---------- Answering a moment ---------- */
/* Who answers on this phone: this member when shared, otherwise whoever covers that part of the day. */
const actor = (x) => (lhLinked() && lhMe() >= 0 ? lhMe() : coverIdx(x.g));
function record(x, i, tt) {
  const l = L(); if (!l) return;
  l.answered.push({ k: x.k, t: tt, who: i, id: x.id });
  if (l.answered.length > 400) l.answered.splice(0, l.answered.length - 400);
}
/* The night moment shared with the household that is open now, if any (from the snapshot of moments sent at the start). */
const openShared = (kind) => { const now = Date.now(); return (L().shared || []).find((x) => x.kind === kind && now >= x.at && now <= x.at + x.win * 60000 && !L().answered.some((a) => a.id === x.id)); };
let answering = false;
/* The "Do it now" button of a planned moment (k), inside its window. */
export function answerMoment(k) {
  const m = sim(); if (!m || !isSimLive()) return null;
  /* The button follows the real clock; the simulation may be a few ticks behind it (a timer not run yet): catch up. */
  const now = Math.min(liveNowT(), liveEndT()); if (now > m.s.t) m.stepTo(now);
  const x = livePlanned(m.s.t - 60, m.s.t + 1).find((y) => y.k === k && !y.done && m.s.t >= y.t && m.s.t <= y.t + y.win);
  if (!x) return null;
  answering = true;
  let r;
  try { r = doAct(x.command); } finally { answering = false; }
  answered(x);
  return r;
}
function answered(x) {
  const m = sim(), i = actor(x);
  record(x, i, m.s.t);
  if (lhLinked()) lhEnqueue("moment", x.id, { opt: 0 });
  persist(true);
  liveSchedule();
}
/* The same care from the action bar while a moment is open counts as answering it (as in the hour-by-hour trial). */
const BY_TYPE = { takeOut: true, feed: true, train: true, walk: true, nightTrip: true };
function followAct(action, r) {
  if (answering || !r || !r.ok || !BY_TYPE[action.type] || !isSimLive()) return;
  const m = sim();
  if (action.type === "nightTrip") { const x = lhLinked() && openShared("night"); if (x) answered(x); return; }
  const x = livePlanned(m.s.t - 60, m.s.t + 1).find((y) => !y.done && y.command.type === action.type && m.s.t >= y.t && m.s.t <= y.t + y.win);
  if (x) answered(x);
}

/* ---------- The household host (features/live/sync.js) ---------- */
const quietFrom = () => { const h = Math.round(simData().N.lightsOutMinute / 60) % 24; return [21, 22, 23, 0].includes(h) ? h : 23; };
const quietTo = () => { const h = Math.round(simData().N.lightsOnMinute / 60); return [6, 7, 8].includes(h) ? h : 7; };
/* The moments sent to the server when sharing: the plan's moments still to come, and the night wakings expected. */
function sharedMoments() {
  const m = sim(), now = Math.max(m.s.t, liveNowT()), out = livePlanned(now - 60).filter((x) => !x.done && KINDS.includes(x.kind));
  let n = 0, last = -Infinity;
  const nightMo = simData().schedule.routinePlan.moments.find((x) => x.onNightWaking), win = (nightMo && nightMo.windowMinutes) || 20;
  let nights = [];
  try { nights = forecastNightWakings(m, liveEndT(), S.sim.plan.moments ? S.sim.plan : null); } catch (e) { nights = []; }
  for (const tt of nights) {
    if (tt - last < win) continue;
    last = tt;
    const at = liveAt(tt), d = new Date(at), id = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") + "-night" + (++n);
    out.push({ id, k: "night", kind: "night", g: "night", t: tt, at, win });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 200).map((x) => ({ id: x.id, kind: x.kind, g: GROUPS.includes(x.g) ? x.g : "day", at: x.at, win: Math.max(5, Math.min(60, x.win)) }));
}
/* Steps the simulation on to real time ms (no further than now), so an answer from another phone lands at its minute. */
function stepToMs(ms) {
  const m = sim(), target = Math.min(Math.floor((ms - L().startedAt) / 60000), liveNowT(), liveEndT());
  if (target > m.s.t) m.stepTo(target);
}
/* A snapshot from another phone, as plain data: finite numbers, true/false, null, strings without the characters that
   could start markup (core/untrusted.js safeText), no "__proto__"-style keys, at most 12 levels deep. */
const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function cleanSnap(v, depth = 0) {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return safeText(v);
  if (depth > 12 || typeof v !== "object") return null;
  if (Array.isArray(v)) return v.map((x) => cleanSnap(x, depth + 1));
  const o = {};
  for (const k of Object.keys(v)) if (!BAD_KEYS.has(k)) o[safeText(k)] = cleanSnap(v[k], depth + 1);
  return o;
}
export const SIM_HOST = {
  kind: "sim",
  /* The simulation is the trial on this phone unless an hour-by-hour trial is still running here. */
  here: () => !(S.trial.status === "running" || S.trial.tr || S.trial.walk),
  lid: () => (isSimLive() ? liveLid() : null),
  running: () => isSimLive() && S.sim.phase === "play" && !!sim() && sim().s.t < liveEndT(),
  done: () => isSimLive() && S.sim.phase === "result",
  setupLive: () => (!S.sim || S.sim.phase === "idle") && !!(S.sim && S.sim.setup && S.sim.setup.mode === "live"),
  startedAt: () => L().startedAt,
  endedEarly: () => (L().endedT != null ? L().endedT : liveNowT()) < liveEndT() - 1,
  busy: () => !!(P.training || P.walk || P.pick),
  log: (text) => { const l = L(); if (l) { (l.diary = l.diary || []).unshift({ at: Date.now(), text }); l.diary.length = Math.min(l.diary.length, 30); } if (S.view === "trial") setLine(text); },
  shareArgs: () => {
    const moments = sharedMoments();
    L().shared = moments;
    return { config: { days: L().days === 7 ? 7 : 3, quiet: { from: quietFrom(), to: quietTo() }, breed: S.breed || "", lid: liveLid() }, moments, cover: Object.fromEntries(GROUPS.map((g) => [g, coverIdx(g)])) };
  },
  remap: (to) => { for (const a of L().answered) if (a.who != null) a.who = Math.max(0, to(a.who)); },
  canJoin: (snap) => !!(snap && snap.sim && snap.sim.save),
  /* Any member can store any snapshot: it is cleaned (cleanSnap) before it becomes this phone's trial, and one that
     does not read as a simulation save is refused (null), leaving this phone's own trial as it was. */
  join: (d) => {
    const snap = cleanSnap(d.trial.snapshot.sim), st = simS();
    if (!snap || !snap.save || typeof snap.save !== "object") return null;
    const live = snap.live && typeof snap.live === "object" ? snap.live : {};
    try {
      adoptSave(snap.save, { mode: "live", plan: snap.plan && typeof snap.plan === "object" ? snap.plan : null, seed: +snap.seed || 0,
        live: Object.assign({}, live, { startedAt: +live.startedAt || Date.now(), days: live.days === 7 ? 7 : 3, lid: null, rem: remDef(), seen: [], answered: Array.isArray(live.answered) ? live.answered.filter((a) => a && typeof a === "object") : [], shared: Array.isArray(live.shared) ? live.shared : [], diary: [] }) });
    } catch (e) { return null; }
    if (typeof live.lid === "string" && /^[a-z0-9]{1,20}$/.test(live.lid)) S.sim.live.lid = live.lid;
    st.phase = "play";
    if (d.trial.config && typeof d.trial.config.breed === "string") S.breed = d.trial.config.breed;
    return liveLid();
  },
  serverMoments: (list) => {
    const l = L();
    for (const sm of list) if (sm.status === "done" && !l.answered.some((a) => a.id === sm.id)) { const k = keyOf(sm.id), at = Date.parse(sm.done_at) || Date.now(); l.answered.push({ k, t: Math.floor((at - l.startedAt) / 60000), who: Math.max(0, lhIdx(sm.done_by)), id: sm.id }); }
  },
  resume: () => { P.liveResumed = false; P.away = null; persist(true); },
  setCover: (g, i) => { S.liveSetup.cover[g] = i; },
  settle: (id, j) => { const a = L().answered.find((x) => x.id === id); if (!a || a.who === j) return null; a.who = j; return label(a.k); },
  /* A moment answered on another phone: its care happens here too, at the minute they gave it. */
  applyMoment: (id, i, opt, at) => {
    const m = sim(); if (!m) return;
    const k = keyOf(id), l = L(), mine = l.answered.find((a) => a.id === id || (a.k === k && k !== "night" && liveDayOf(a.t) === liveDayOf(Math.floor((at - l.startedAt) / 60000))));
    if (mine) { if (mine.who !== i) { mine.who = i; mine.id = id; } return; }
    stepToMs(at);
    const plan = livePlanned(m.s.t - 120, m.s.t + 120).find((y) => y.id === id);
    const cmd = plan ? plan.command : k === "night" ? { type: "nightTrip", calm: opt !== 1 } : null;
    if (cmd) m.act(cmd);
    l.answered.push({ k, t: m.s.t, who: i, id });
    persist(true);
  },
  finish: () => { endTrialNow(); render(); },
  snapshot: () => {
    const m = sim(), st = S.sim, l = L();
    return { sim: { save: m.serialize(), seed: st.seed, plan: st.plan, live: { startedAt: l.startedAt, days: l.days, lid: liveLid(), answered: l.answered.slice(-200), shared: l.shared || [], lastSeenT: l.lastSeenT || 0, debriefDay: -1 } }, breed: S.breed || "" };
  },
  reschedule: () => liveSchedule(),
  dutyNow: () => { const m = sim(); return coverIdx(m ? liveGroup(m.s.t) : "day"); },
  label
};

if (SIM_WANTED) {
  if (LH_ON) lhHosts.sim = SIM_HOST;
  /* At boot, not now: play.js may not have run yet (the screen modules import each other). */
  onBoot(() => { onAct(followAct); if (S.sim && S.sim.live && !Array.isArray(S.sim.live.answered)) S.sim.live.answered = []; }, 902);
}
/* For the tests. */
export const simShared = () => (L() && L().shared) || [];
export const simLinked = () => !!(LH.trial && lhLinked());
