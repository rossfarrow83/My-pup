/* The kitten's live trial with a household (cats and liveHouseholds flags; see docs/live-households.md).
   features/live/sync.js does the sharing (the server's action log, Realtime, the offline queue, presence, the rota
   and swaps) for whichever live trial is on this phone; this module plugs the kitten trial in as lhHosts.kitten,
   as features/simui/share.js does for the puppy simulation.

   What is shared: the moments of the kitten routine (meals, litter checks, play, the bedtime game, the first vet
   visit and the night of zoomies), each answered once and credited to whoever answered it; the rota for the four
   parts of the day; swap requests; the end. Each phone runs the same kitten from the same snapshot; an answer from
   another phone does the same care here, quietly (features/cats/trial.js catMomentDone). Decisions (lilies, the
   window...) and care from the tray between moments stay on the phone where they happen. */
import { t } from "../../core/i18n.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { cleanLike } from "../../core/untrusted.js";
import { LH, LH_ON, lhEnqueue, lhHosts, lhIdx, lhLinked, lhMe, lhName } from "../live/sync.js";
import { liveSchedule } from "../trial/reminders.js";
import { catMode } from "./species.js";
import { catCoverIdx, catCredit, catDragging, catDutyNow, catExt, catFinish, catLive, catLiveAdvance, catLogLine, catMomentDone, catMomentWords, catNewTrial, catState } from "./trial.js";

const GROUPS = ["morning", "day", "evening", "night"];
/* The kinds of moment a kitten trial sends (supabase/migrations/0021_live_kittens.sql allows them). */
export const KITTEN_KINDS = ["meal", "litter", "play", "bedtime", "vet", "night"];
const ID = /^\d{4}-\d{2}-\d{2}-[a-z0-9]{1,20}$/;
const T = () => S.cat && S.cat.trial;
const L = () => T() && T().live;
const isLive = () => !!(catMode && T() && catLive(T()));
const find = (id) => (L() ? L().moments.find((x) => x.id === id) : null);

/* This member, when the kitten trial is shared: reminders and the Today panel say "your turn" for them. */
export const kittenLinkedMe = () => (isLive() && lhLinked() ? lhMe() : -1);

/* ---------- Answering on this phone ---------- */
/* Shared: whoever answers on this phone is this member. */
const actor = () => (lhLinked() && lhMe() >= 0 ? lhMe() : null);
function told(x, i, opt) { if (lhLinked() && ID.test(x.id)) lhEnqueue("moment", x.id, { opt: +opt || 0 }); }

/* ---------- A snapshot from another phone ---------- */
/* Any member can store any snapshot: it is cleaned against the shape of a new kitten trial (core/untrusted.js)
   before it becomes this phone's trial, and one that does not read as a running live kitten trial is refused. */
const LIVE_DEF = () => ({ id: "", days: 3, start: 0, end: 0, h0: 0, last: 0, quiet: { from: 23, to: 7 }, moments: [], diary: [], queue: [], seen: [], ended: null, cover: {} });
const EVENTS = ["insure", "lilies", "window", "zoomies", "vet", "visitor", "string", "spoton"];
export function cleanKitten(src) {
  if (!src || typeof src !== "object" || !src.live || typeof src.live !== "object") return null;
  const tt = cleanLike(src, catNewTrial()), live = cleanLike(src.live, LIVE_DEF());
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  if (!/^[a-z0-9]{1,20}$/.test(live.id) || !num(live.start) || !num(live.end) || live.end <= live.start) return null;
  live.days = live.days === 7 ? 7 : 3;
  live.quiet = { from: [21, 22, 23, 0].includes(live.quiet.from) ? live.quiet.from : 23, to: [6, 7, 8].includes(live.quiet.to) ? live.quiet.to : 7 };
  live.moments = (Array.isArray(live.moments) ? live.moments : []).filter((x) => x && typeof x === "object" && ID.test(x.id) && KITTEN_KINDS.includes(x.kind) && num(x.at) && num(x.win))
    .slice(0, 200).map((x) => ({ id: x.id, k: String(x.k || "").replace(/[^a-z0-9]/g, "").slice(0, 20), kind: x.kind, g: GROUPS.includes(x.g) ? x.g : "day", at: x.at, win: Math.max(5, Math.min(60, x.win)), st: ["due", "done", "missed"].includes(x.st) ? x.st : "due", who: Number.isInteger(x.who) && x.who >= 0 && x.who < 6 ? x.who : null, doneAt: num(x.doneAt) ? x.doneAt : null, bad: x.bad === true }));
  live.diary = []; live.seen = []; live.ended = null; live.rem = null; live.remSeen = [];
  live.queue = (Array.isArray(live.queue) ? live.queue : []).filter((e) => EVENTS.includes(e));
  const cover = {}; for (const g of GROUPS) { const i = live.cover && live.cover[g]; cover[g] = Number.isInteger(i) && i >= 0 && i < 6 ? i : 0; } live.cover = cover;
  const by = {};
  if (tt.by && typeof tt.by === "object") for (const k of Object.keys(tt.by)) if (/^\d$/.test(k) && tt.by[k] && typeof tt.by[k] === "object") by[k] = cleanLike(tt.by[k], { acts: 0, nights: 0, calls: 0 });
  tt.by = by;
  tt.ledger = (Array.isArray(tt.ledger) ? tt.ledger : []).filter((l) => l && typeof l === "object").map((l) => ({ d: num(l.d) ? l.d : 1, label: typeof l.label === "string" ? l.label : "", amount: num(l.amount) ? l.amount : 0 }));
  tt.log = (Array.isArray(tt.log) ? tt.log : []).filter((l) => typeof l === "string").slice(0, 5);
  tt.fired = (Array.isArray(tt.fired) ? tt.fired : []).filter((e) => EVENTS.includes(e));
  tt.pending = null; tt.result = null; tt.decision = null;
  tt.mode = "live"; tt.status = "running"; tt.live = live;
  for (const k of Object.keys(tt.m)) tt.m[k] = Math.max(0, Math.min(100, Math.round(tt.m[k])));
  return tt;
}

/* ---------- The household host (features/live/sync.js) ---------- */
export const KITTEN_HOST = {
  kind: "kitten",
  /* With a kitten, the kitten trial is the only trial on this phone. */
  here: () => catMode,
  lid: () => (isLive() ? L().id : null),
  running: () => isLive() && T().status === "running",
  done: () => isLive() && T().status === "done",
  setupLive: () => !!T() && T().status === "idle" && S.liveSetup.mode === "live",
  startedAt: () => L().start,
  endedEarly: () => (L().ended || Date.now()) < L().end - 60000,
  busy: () => catDragging(),
  log: (text, at) => catLogLine(text, at),
  /* What live_start() needs: settings (species: the server keeps it, so the other phones know it is a kitten), the
     moments still to come, and the rota by person on this phone. */
  shareArgs: () => {
    const l = L(), now = Date.now();
    const moments = l.moments.filter((x) => x.st === "due" && ID.test(x.id) && x.at + x.win * 60000 > now - 3600000).map((x) => ({ id: x.id, kind: x.kind, g: x.g || "day", at: x.at, win: x.win }));
    return { config: { days: l.days, quiet: l.quiet, breed: "", lid: l.id, species: "cat" }, moments, cover: Object.fromEntries(GROUPS.map((g) => [g, catCoverIdx(g)])) };
  },
  remap: (to) => {
    const tt = T(), old = tt.by || {};
    tt.by = {}; Object.keys(old).forEach((i) => { const j = to(+i); if (j >= 0) { tt.by[j] = tt.by[j] || { acts: 0, nights: 0, calls: 0 }; for (const k in old[i]) tt.by[j][k] = (tt.by[j][k] || 0) + old[i][k]; } });
    L().moments.forEach((x) => { if (x.who != null) x.who = Math.max(0, to(x.who)); });
  },
  canJoin: (snap) => !!(snap && snap.kitten && typeof snap.kitten === "object"),
  join: (d) => {
    const tt = cleanKitten(d.trial.snapshot.kitten); if (!tt) return null;
    catState(); S.cat.trial = tt; catState();
    return tt.live.id;
  },
  /* The server's moments are the last word on what was done and by whom. */
  serverMoments: (list) => {
    for (const sm of list) { const x = find(sm.id); if (x && sm.status === "done" && x.st === "due") { x.st = "done"; x.who = Math.max(0, lhIdx(sm.done_by)); x.doneAt = Date.parse(sm.done_at) || Date.now(); } }
  },
  resume: () => { catLiveAdvance(Date.now()); },
  setCover: (g, i) => { if (L()) L().cover[g] = i; S.liveSetup.cover[g] = i; },
  /* Someone else answered this moment first: it counts for them (j), not for whoever this phone thought. */
  settle: (id, j) => {
    const tt = T(), x = find(id); if (!x || x.who === j) return null;
    const k = x.kind === "night" ? "nights" : "acts", was = x.who;
    if (was != null && tt.by[was] && tt.by[was][k] > 0) tt.by[was][k]--;
    catCredit(k, j); x.who = j;
    return catMomentWords(x.k).label;
  },
  /* A moment answered on another phone (i: their index, opt: the night's choice, at: when). */
  applyMoment: (id, i, opt, at, uid) => {
    const x = find(id); if (!x) return;
    if (x.st === "due") { catLiveAdvance(Math.min(at, Date.now())); if (x.st === "due") catMomentDone(x, i, opt, at, true); else if (x.st === "missed") late(x, i, at, uid); }
    else if (x.st === "missed") late(x, i, at, uid);
    else if (x.who !== i) { const label = KITTEN_HOST.settle(id, i); if (label != null) catLogLine(t("live.diary.already_done", { label, name: lhName(uid) })); }
  },
  finish: () => { catFinish(); render(); },
  snapshot: () => { const copy = JSON.parse(JSON.stringify(T())); copy.live.rem = null; copy.live.remSeen = []; copy.live.diary = []; copy.pending = null; copy.result = null; return { kitten: copy }; },
  reschedule: () => liveSchedule(),
  dutyNow: () => catDutyNow(),
  label: (k) => catMomentWords(k).label
};
/* This phone had given up on it before their answer arrived: it was done, in time, on their phone. */
function late(x, i, at, uid) {
  x.st = "done"; x.who = i; x.doneAt = at; catCredit(x.kind === "night" ? "nights" : "acts", i);
  catLogLine(t("live.diary.done_late", { label: catMomentWords(x.k).label, name: lhName(uid) }), at);
}

if (catMode && LH_ON) {
  lhHosts.kitten = KITTEN_HOST;
  catExt.actor = (x) => { const i = actor(); return i != null ? i : x && x.g ? catCoverIdx(x.g) : catDutyNow(); };
  catExt.told.push(told);
  catExt.me = kittenLinkedMe;
}
/* For the tests. */
export const kittenShared = () => !!(LH.trial && lhLinked() && isLive());
