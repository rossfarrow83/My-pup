/* Live households: household members on different phones lhShare one live trial (liveHouseholds flag; it also needs
   accounts). See docs/live-households.md.

   The model
   - The server keeps an append-only action log per shared trial (supabase/migrations/0011_live_households.sql). Every
     change goes through live_act(), which applies it once, in order: two people answering the same moment at once are
     counted once, and an action sent twice (the offline queue after a lost answer) is recognised by its client id.
   - Each phone runs the same live trial simulation (features/trial/live.js). Answers to the routine's moments, the
     duty rota and swap requests are shared; the puppy's moods are worked out on each phone from those.
   - This phone answers optimistically and queues the action. The queue is sent in order when there is a connection;
     the server's reply settles who it counts for (already_done: someone else was first).
   - Other members' actions arrive through Supabase Realtime (TRCloud.liveConnect), or by polling live_since() when
     Realtime is not available. A gap in the sequence numbers is filled by catching up.
   - When accounts, Realtime or the household are not available, nothing here runs: the trial stays on this phone
     and the hand-over flow (features/handover.js) works as before.

   Kept on this device under its own key (never in the main save, so the hand-over link and progress sync are
   unchanged): which household and shared trial this phone follows, the members' first names, the last sequence
   number applied, the rota, open swap requests, the queue and the recent timeline. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { hasT, t } from "../../core/i18n.js";
import { onAfterRender, onBoot } from "../../core/registry.js";
import { render, updateTop } from "../../core/router.js";
import { LIVE_DEF, S, save } from "../../core/state.js";
import { cleanTrial } from "../../core/untrusted.js";
import { acct, cloudOn } from "../account.js";
import { isLive } from "../screens.js";
import { liveExt, screenMod, whenScreen } from "../screens-ext.js";
import { COVER, mdef } from "../trial/schedule.js";
import { simPending } from "../simui/load.js";
import { onOtherTab, parseRaw, same, unionById, unionOf } from "../../core/tabs.js";

export const LH_ON = flag("liveHouseholds") === true;
export const LH_KEY = "trialrun.live.v1";
export const LH_GROUPS = ["morning", "day", "evening", "night"];
const RETRY = [2000, 5000, 15000, 30000, 60000];
const CONNECT_TIMEOUT = 10000, POLL = 20000, SNAP_EVERY = 10, SNAP_GAP = 120000, DISCOVER = 30000;

const fresh = () => ({ v: 1, cid: lhId(16), hid: null, trial: null, lid: null, started_by: null, members: [], me: null, seq: 0, cover: {}, swaps: [], queue: [], mine: [], timeline: [], share: true, snapSeq: 0, endSent: false });
export function lhId(n) { let s = ""; const a = "abcdefghijklmnopqrstuvwxyz0123456789"; const r = (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(n)) : Array.from({ length: n }, () => Math.floor(Math.random() * 256)); for (let i = 0; i < n; i++) s += a[r[i] % 36]; return s; }
function loadLH() { try { const d = JSON.parse(localStorage.getItem(LH_KEY) || "null"); if (d && d.v === 1 && typeof d.cid === "string") return Object.assign(fresh(), d); } catch (e) { /* start fresh */ } return fresh(); }
export let LH = fresh();
export function lhKeep() { try { localStorage.setItem(LH_KEY, JSON.stringify(LH)); } catch (e) { /* storage unavailable: carry on in memory */ } }

/* What is happening right now (not kept). status: off | idle | connecting | live | offline | fallback. */
export const RT = { status: "off", online: [], conn: null, server: null, msg: "", busy: false, retry: 0, timer: null, poller: null, lastSnap: 0, pending: null, loadedAt: 0 };

/* Hooks for offline-first households (features/offline/, offlineHouseholds flag). All empty unless that flag is on, and
   then nothing below changes: each is called only when set. send(C, trial, action): sends one queued action instead of
   liveAct; sent(action, reply): the server answered for good (not a network error); flushed(): the queue was sent as far
   as it could be; queued(action): an action was just queued; dropped(actions, why): queued actions are about to be
   cleared without being sent; heard(row): a log row was applied; mine(row, host): a row this phone sent came back;
   batch(rows): seqs of rows whose moment a later row in the same batch replaces; overlay(cover): puts queued rota
   changes over the server's rota; line(row): words for a log row the panel does not know; offline: the rota can be
   changed while offline; flushFirst: on reconnecting, send the queue before catching up. */
export const lhExt = { send: null, sent: null, flushed: null, queued: null, dropped: null, heard: null, mine: null, batch: null, overlay: null, line: null, offline: false, flushFirst: false };
const dropQueue = (why) => { if (LH.queue.length && lhExt.dropped) { try { lhExt.dropped(LH.queue.slice(), why); } catch (e) { /* never block leaving */ } } LH.queue = []; };

export const lhFirstName = (s) => String(s || "").trim().split(/\s+/)[0].slice(0, 20);

/* ---------- The live trial this phone shares ----------
   The hour-by-hour live trial (features/trial/live.js, S.trial.live) by default. The simulation's live trial
   (features/simui/share.js, sim2 flag) plugs in through lhHosts.sim; its here() says when it is the trial on this
   phone. The kitten's live trial (features/cats/share.js, cats flag, with a kitten) plugs in through lhHosts.kitten.
   All answer the same questions, so the server, the queue, the log and the panel are the same for each. */
export const lhHosts = { sim: null, kitten: null };
/* Its own modules (features/trial/live.js, quick.js, reminders.js) are among the course's screens, which may load after
   the first screen: nothing here connects, catches up or sends until they are in (trialWait(); watch and lhConnect wait
   as for the simulation), so the calls below always find them. */
const TL = () => screenMod("trialLive"), TQ = () => screenMod("trialQuick"), TM = () => screenMod("trialReminders");
const trialIn = () => !!(TL() && TQ() && TM());
const trialWait = () => (trialIn() ? Promise.resolve(true) : new Promise((done) => whenScreen("trialQuick", () => done(trialIn()))));
const OLD = {
  kind: "trial",
  lid: () => (isLive(S.trial) ? S.trial.live.id : null),
  running: () => isLive(S.trial) && S.trial.status === "running",
  done: () => S.trial.status === "done",
  /* The set-up screen, with a live trial chosen. */
  setupLive: () => S.trial.status === "idle" && S.liveSetup.mode === "live",
  startedAt: () => S.trial.live.start,
  endedEarly: () => { const L = S.trial.live; return (L.ended || Date.now()) < L.end - 60000; },
  busy: () => !!(S.trial.tr || S.trial.walk),
  log: (text, at) => TQ().logLine(text, at),
  /* What live_start() needs: settings, the moments still to come, and the rota by person on this phone. */
  shareArgs: () => { const L = S.trial.live; return { config: { days: L.days, quiet: L.quiet, breed: S.breed || "", lid: L.id }, moments: L.moments.filter((x) => x.st === "due" && x.at + x.win * 60000 > Date.now() - 3600000), cover: L.cover }; },
  /* The people on this phone became the household (index by name -> index in LH.members): credit follows each name. */
  remap: (to) => {
    const tt = S.trial, oldBy = tt.by;
    tt.by = {}; Object.keys(oldBy).forEach((i) => { const j = to(+i); if (j >= 0) { tt.by[j] = tt.by[j] || { acts: 0, nights: 0, calls: 0 }; for (const k in oldBy[i]) tt.by[j][k] += oldBy[i][k]; } });
    tt.live.moments.forEach((x) => { if (x.who != null) x.who = Math.max(0, to(x.who)); });
  },
  canJoin: (snap) => !snap.sim && !snap.kitten,
  join: (d) => {
    if (isLive(S.trial) && S.trial.status === "running") TM().liveCancel();
    /* Any member can store any snapshot: cleaned before it becomes this phone's trial (core/untrusted.js). */
    const tt = cleanTrial(d.trial.snapshot);
    tt.mode = "live"; tt.live = tt.live || LIVE_DEF(); tt.live.rem = { native: "off", web: "off", inexact: false };
    tt.tr = null; tt.walk = null; tt.away = null; tt.paused = false;
    S.trial = tt; if (d.trial.config && d.trial.config.breed) S.breed = d.trial.config.breed;
    return tt.live.id;
  },
  /* The server's moments are the last word on what was done and by whom. */
  serverMoments: (list) => { const tt = S.trial; list.forEach((sm) => { const x = tt.live.moments.find((y) => y.id === sm.id); if (x && sm.status === "done" && x.st === "due") { x.st = "done"; x.who = Math.max(0, lhIdx(sm.done_by)); x.doneAt = Date.parse(sm.done_at) || Date.now(); } }); },
  resume: () => TL().liveResume(),
  setCover: (g, i) => { S.trial.live.cover[g] = i; S.liveSetup.cover[g] = i; },
  /* Someone else answered this moment first: it counts for them (j), not for whoever this phone thought. */
  settle: (id, j) => {
    const tt = S.trial, x = tt.live.moments.find((y) => y.id === id); if (!x || x.who === j) return null;
    const k = x.kind === "night" ? "nights" : "acts", was = x.who;
    if (was != null && tt.by[was] && tt.by[was][k] > 0) tt.by[was][k]--;
    if (x.kind !== "train" && x.kind !== "walk") TQ().credit(k, j);
    x.who = j;
    return mdef(x).label;
  },
  /* A moment answered on another phone (i: their index, opt: the night choice, at: when). */
  applyMoment: (id, i, opt, at, actor) => {
    const tt = S.trial, x = tt.live.moments.find((y) => y.id === id); if (!x) return;
    if (x.st === "due") { TL().liveEffect(x, i, opt, true); if (x.st === "done") x.doneAt = at; }
    else if (x.st === "missed" && !(x.kind === "night" && opt === 1)) {
      /* This phone had given up on it before their answer arrived: it was done, in time, on their phone. */
      x.st = "done"; x.who = i; x.doneAt = at; TQ().credit(x.kind === "night" ? "nights" : "acts", i);
      TQ().logLine(t("live.diary.done_late", { label: mdef(x).label, name: lhName(actor) }), at);
    } else if (x.st === "done" && x.who !== i) settle(x.id, actor);
  },
  finish: () => TQ().finishTrial(),
  snapshot: () => { const copy = JSON.parse(JSON.stringify(S.trial)); copy.live.rem = { native: "off", web: "off", inexact: false }; copy.tr = null; copy.walk = null; return copy; },
  reschedule: () => { if (TM()) TM().liveSchedule(); },   // a trial ended here: nothing to remind of before they are in
  /* Who is on duty now (an index in S.house.people), for the panel. */
  dutyNow: () => TL().liveWhoNow(),
  label: (k) => mdef({ k }).label
};
/* The host for this phone right now. */
export const lhHost = () => (lhHosts.kitten && lhHosts.kitten.here() ? lhHosts.kitten : lhHosts.sim && lhHosts.sim.here() ? lhHosts.sim : OLD);
export const lhLinked = () => { const id = lhHost().lid(); return !!(LH.trial && id && id === LH.lid); };
export const lhIdx = (uid) => LH.members.findIndex((m) => m.id === uid);
export const lhMe = () => lhIdx(LH.me);
export const lhName = (uid) => { const m = LH.members.find((x) => x.id === uid); return (m && m.name) || t("live.someone"); };
export const lhIsOwner = () => { const m = LH.members.find((x) => x.id === LH.me); return !!(m && m.owner) || LH.started_by === LH.me; };
const online = () => !(navigator && navigator.onLine === false);
const api = () => (window.TRCloud && typeof TRCloud.liveLoad === "function" ? TRCloud : null);
/* The household from the account card (features/account.js), when signed in. */
export const lhHouse = () => (acct.house && acct.house.id ? acct.house : null);
export const lhEligible = () => LH_ON && cloudOn() && !!api() && !!(TRCloud.user && TRCloud.user()) && !!lhHouse();
/* Members as the server will see them before a trial exists: the household, longest-standing first, at most 6. */
export const lhMembers = () => (lhHouse() ? lhHouse().members.slice(0, 6).map((m) => ({ id: m.user_id, name: lhFirstName(m.display_name) || null, owner: m.role === "owner", is_me: !!m.is_me })) : []);

function refresh() {
  if (["trial", "road", "me"].includes(S.view) && !lhHost().busy()) render(); else updateTop();
}

/* ---------- Connecting ---------- */
/* Each connection attempt has a number. A connection that has been replaced (reconnecting, joining a trial, signing
   out) can still report: Realtime tells a closed channel's handlers "closed" once the server has let it go, which can
   be after the new connection is live, and an earlier attempt's connect timeout can fire while a later attempt is
   still connecting (timers that were held back fire together after a phone sleeps or the clock jumps). Only the
   current attempt may change the status, so a working connection never shows "Live sharing is not available". */
let attempts = 0;
export async function lhConnect() {
  if (simPending() || !trialIn()) return;   // see watch()
  if (!lhEligible() || RT.busy) return;
  const C = api(), h = lhHouse();
  RT.busy = true; clearTimeout(RT.timer);
  if (LH.hid && LH.hid !== h.id) { dropQueue("household"); LH = Object.assign(fresh(), { cid: LH.cid }); lhKeep(); }
  LH.hid = h.id;
  RT.status = "connecting";
  const n = ++attempts, current = () => n === attempts;
  try {
    const r = await C.liveLoad(h.id);
    if (!r.ok) { lost(r.error && r.error.code); return; }
    await loaded(r.data);
    if (RT.conn) { const old = RT.conn; RT.conn = null; try { old.close(); } catch (e) { /* gone */ } }
    const me = LH.members.find((m) => m.id === LH.me);
    const c = await C.liveConnect(h.id, { name: (me && me.name) || lhFirstName(S.name) }, {
      action: (a) => { heard(a); },
      presence: (list) => { if (!current()) return; RT.online = list; lhPaint(); },
      status: (s) => { if (!current()) return; if (s === "live") { RT.status = "live"; RT.retry = 0; stopPolling(); lhFlush().then(lhCatchUp); lhPaint(); } else if (RT.status === "live" || RT.status === "connecting") lost(s === "closed" ? "offline" : "realtime_unavailable"); }
    });
    if (!c.ok) { lost("realtime_unavailable"); return; }
    RT.conn = c;
    setTimeout(() => { if (current() && RT.status === "connecting") lost("realtime_unavailable"); }, CONNECT_TIMEOUT);
  } finally { RT.busy = false; lhPaint(); }
}
/* Realtime or the server could not be reached. A shared trial keeps queuing and polls; otherwise the trial stays on
   this phone (the hand-over flow). Tries again later either way. */
function lost(code) {
  RT.status = !online() || code === "offline" || code === "network" ? "offline" : "fallback";
  if (RT.conn) { try { RT.conn.close(); } catch (e) { /* gone */ } RT.conn = null; }
  if (lhLinked()) startPolling();
  clearTimeout(RT.timer);
  RT.timer = setTimeout(() => { if (RT.status !== "live") lhConnect(); }, RETRY[Math.min(RT.retry++, RETRY.length - 1)]);
  lhPaint();
}
function startPolling() { if (!RT.poller) RT.poller = setInterval(() => { if (online()) { lhFlush().then(lhCatchUp); } }, POLL); }
function stopPolling() { clearInterval(RT.poller); RT.poller = null; }
export function lhDisconnect() { attempts++; clearTimeout(RT.timer); stopPolling(); if (RT.conn) { try { RT.conn.close(); } catch (e) { /* gone */ } } RT.conn = null; RT.status = "off"; RT.online = []; }

/* The server's view of the household (live_load). */
async function loaded(d) {
  RT.loadedAt = Date.now();
  LH.me = d.me || LH.me;
  RT.server = d.trial ? d : null;
  if (!d.trial) {
    if (LH.trial && lhLinked()) { if (lhExt.dropped) dropQueue("ended"); LH.trial = null; LH.lid = null; lhHost().log(t("live.diary.stopped_sharing")); save(); }
    LH.trial = null; LH.members = lhMembers(); LH.swaps = []; lhKeep(); return;
  }
  LH.members = d.members.map((m) => ({ id: m.id, name: m.name, owner: !!m.owner }));
  LH.started_by = d.trial.started_by;
  if (LH.trial === d.trial.id && lhLinked()) {
    LH.cover = d.trial.cover || {}; LH.swaps = d.swaps || []; lhKeep();
    namesToPeople();
    if (lhExt.flushFirst) await lhFlush();
    await lhCatchUp();
  } else lhKeep();
}

/* ---------- Starting, joining and leaving ---------- */
/* Shares the live trial running on this phone with the household (live_start). */
export async function lhShare() {
  const C = api(), h = lhHouse(), H = lhHost();
  if (!C || !h || !H.running() || lhLinked() || RT.status !== "live") return false;
  const A = H.shareArgs(), mem = lhMembers(), me = TRCloud.user().id;
  const byName = (i) => { const n = lhFirstName(S.house.people[i]).toLowerCase(); const m = mem.find((x) => x.name && x.name.toLowerCase() === n); return m ? m.id : me; };
  const cover = {}; LH_GROUPS.forEach((g) => { cover[g] = byName(A.cover[g]); });
  const cid = "start-" + lhId(12);
  RT.msg = "";
  const r = await C.liveStart(h.id, A.config, A.moments, cover, LH.cid, cid);
  if (!r.ok) { RT.msg = lhErr(r.error); lhPaint(); if (r.error && r.error.code === "trial_running") lhConnect(); return false; }
  LH.trial = r.trial_id; LH.lid = A.config.lid; LH.seq = 0; LH.snapSeq = 0; LH.mine = [cid]; LH.queue = []; LH.timeline = []; LH.endSent = false;
  LH.members = mem.map((m) => ({ id: m.id, name: m.name, owner: m.owner })); LH.me = me; LH.cover = cover; LH.started_by = me;
  /* The server's list is the one every phone uses, in its order. */
  const got = await C.liveLoad(h.id);
  if (got.ok && got.data.trial && got.data.trial.id === r.trial_id) { LH.members = got.data.members.map((m) => ({ id: m.id, name: m.name, owner: !!m.owner })); LH.cover = got.data.trial.cover || cover; }
  if (!LH.members.some((m) => m.id === me)) LH.members.push({ id: me, name: lhFirstName(S.name) || null, owner: false });
  /* The people on this phone become the household, in the server's order; credit so far follows each name. */
  namesToPeople();
  H.remap((i) => lhIdx(byName(i)));
  H.log(t("live.diary.shared", { names: LH.members.map((m) => m.name || t("live.someone")).join(", ") }));
  lhKeep(); save(); await lhCatchUp(); lhSnapshot(true); render();
  return true;
}
/* Follows the household's running trial on this phone, replacing any trial here. */
export async function lhJoin() {
  const C = api(); if (!C || !lhHouse()) return false;
  const r = await C.liveLoad(lhHouse().id);
  if (!r.ok) { RT.msg = lhErr(r.error); lhPaint(); return false; }
  const d = r.data; if (!d.trial) { RT.server = null; lhPaint(); return false; }
  if (!d.trial.snapshot) { RT.msg = t("live.msg.waiting_for_snapshot", { name: lhName(d.trial.started_by) }); lhPaint(); return false; }
  /* A trial is joined with the same kind of live trial it was started with. */
  const snap = d.trial.snapshot, here = lhHost();
  const H = here.kind === "kitten" ? (here.canJoin(snap) ? here : null) : lhHosts.sim && lhHosts.sim.canJoin(snap) ? lhHosts.sim : OLD.canJoin(snap) ? OLD : null;
  if (!H) { RT.msg = t("live.error.unknown"); lhPaint(); return false; }
  LH.me = d.me; LH.members = d.members.map((m) => ({ id: m.id, name: m.name, owner: !!m.owner })); LH.started_by = d.trial.started_by;
  const lid = H.join(d);
  if (!lid) { RT.msg = t("live.error.unknown"); lhPaint(); return false; }
  dropQueue("replaced");
  LH.trial = d.trial.id; LH.lid = lid; LH.seq = d.trial.snapshot_seq; LH.snapSeq = d.trial.snapshot_seq; LH.queue = []; LH.mine = []; LH.endSent = false;
  LH.timeline = []; LH.cover = d.trial.cover || {}; LH.swaps = d.swaps || [];
  namesToPeople();
  { const skip = lhExt.batch ? lhExt.batch(d.actions) : null; for (const a of d.actions) lhApply(a, !!(skip && skip.has(a.seq))); }
  H.serverMoments(d.moments);
  coverFromServer();
  H.log(t("live.diary.joined", { name: lhName(LH.me) }));
  lhKeep(); H.resume(); save();
  lhConnect();
  return true;
}
/* Stops following the shared trial on this phone. The trial carries on here, on its own. */
export function lhLeave() { dropQueue("ended"); LH.trial = null; LH.lid = null; LH.swaps = []; lhKeep(); lhPaint(); }
let refreshing = null;
function refreshMembers() {
  const C = api(); if (!C || !lhHouse() || refreshing) return;
  refreshing = C.liveLoad(lhHouse().id).then((r) => {
    if (r.ok && r.data.trial && r.data.trial.id === LH.trial) { LH.members = r.data.members.map((m) => ({ id: m.id, name: m.name, owner: !!m.owner })); namesToPeople(); lhKeep(); save(); refresh(); }
  }).finally(() => { refreshing = null; });
}
/* An open app learns of a trial another member has just shared (or ended) without reloading: from that trial's first
   log row over Realtime (heard), or by loading the household again now and then while the Trial screen is in view. */
const lhUid = () => { const u = window.TRCloud && TRCloud.user && TRCloud.user(); return u ? u.id : null; };
let discovering = null;
export function lhDiscover() {
  const C = api(); if (!C || !lhEligible() || lhLinked() || discovering || !online()) return discovering;
  const h = lhHouse();
  discovering = C.liveLoad(h.id).then(async (r) => {
    if (!r.ok || !lhHouse() || lhHouse().id !== h.id || lhLinked()) return;
    const had = RT.server && RT.server.trial && RT.server.trial.id;
    await loaded(r.data);
    if (had !== (RT.server && RT.server.trial && RT.server.trial.id)) refresh(); else lhPaint();
  }).catch(() => {}).finally(() => { discovering = null; });
  return discovering;
}
function namesToPeople() {
  S.house.people = LH.members.map((m) => m.name || t("live.someone"));
  const i = lhMe(); S.house.duty = i >= 0 ? i : 0;
  coverFromServer();
}
function coverFromServer() {
  const H = lhHost(); if (!H.lid()) return;
  if (lhExt.overlay) lhExt.overlay(LH.cover);
  LH_GROUPS.forEach((g) => { const i = lhIdx(LH.cover[g]); if (i >= 0) H.setCover(g, i); });
}

/* ---------- Sending: the queue ---------- */
export function lhEnqueue(kind, moment, payload) {
  const cid = kind.slice(0, 6) + "-" + lhId(14);
  const item = { cid, kind, moment: moment || null, payload: payload || {}, at: Date.now() };
  LH.queue.push(item);
  if (kind === "moment") { LH.mine.push(cid); if (LH.mine.length > 300) LH.mine.splice(0, LH.mine.length - 300); }
  if (lhExt.queued) lhExt.queued(item);
  lhKeep(); lhPaint();
  lhFlush();
  return cid;
}
let flushing = null;
export function lhFlush() {
  if (flushing) return flushing;
  flushing = (async () => {
    if (!trialIn()) await trialWait();
    const C = trialIn() ? api() : null;
    while (C && LH.trial && LH.queue.length && online()) {
      const a = LH.queue[0];
      const req = { kind: a.kind, moment: a.moment, payload: a.payload, client_id: LH.cid, cid: a.cid, at: a.at };
      const r = await (lhExt.send ? lhExt.send(C, LH.trial, req) : C.liveAct(LH.trial, req));
      if (!r.ok) {
        const code = r.error && r.error.code;
        if (["offline", "network", "server", "session_expired", "too_many_requests", "unknown"].includes(code)) { if (code === "offline" || code === "network") RT.status = RT.status === "live" ? "offline" : RT.status; break; }
        LH.queue.shift();
        if (lhExt.sent) lhExt.sent(a, r);
        RT.msg = a.kind === "moment" && code === "window_closed" ? t("live.msg.not_counted_late") : lhErr(r.error);
        if (a.kind === "cover") { coverFromServer(); refresh(); }
        if (code === "trial_ended" || code === "trial_not_found") { lhLeave(); break; }
        continue;
      }
      LH.queue.shift();
      const res = r.result || {};
      if (res.status === "already_done" && a.moment) settle(a.moment, res.done_by, res.name);
      if (lhExt.sent) lhExt.sent(a, r);
    }
    if (lhExt.flushed) lhExt.flushed();
    lhKeep(); lhPaint();
  })().finally(() => { flushing = null; });
  return flushing;
}
/* Someone else answered this moment first: it counts for them, not for whoever this phone thought. */
function settle(id, uid, name) {
  const H = lhHost(); if (!H.lid()) return;
  const j = lhIdx(uid); if (j < 0) return;
  const label = H.settle(id, j);
  if (label == null) return;
  H.log(t("live.diary.already_done", { label, name: name || lhName(uid) }));
  RT.msg = t("live.msg.already_done", { label, name: name || lhName(uid) });
  save();
}

/* ---------- Receiving ---------- */
function heard(a) {
  /* Not following a trial: someone else starting (or ending) one is news for the Join card. */
  if (!LH.trial) { if (a && (a.kind === "start" || a.kind === "end") && a.actor !== lhUid()) lhDiscover(); return; }
  if (!a || a.seq <= LH.seq) return;
  if (a.seq !== LH.seq + 1) { lhCatchUp(); return; }
  lhApply(a); lhKeep(); save(); lhSnapshot(false); refresh();
}
export async function lhCatchUp() {
  if (!trialIn() && !(await trialWait())) return;
  const C = api(); if (!C || !LH.trial || !online()) return;
  for (let guard = 0; guard < 20; guard++) {
    const r = await C.liveSince(LH.trial, LH.seq);
    if (!r.ok) { if (r.error && (r.error.code === "trial_not_found" || r.error.code === "not_household_member")) lhLeave(); return; }
    const d = r.data; let n = 0;
    const skip = lhExt.batch ? lhExt.batch(d.actions) : null;
    for (const a of d.actions) if (a.seq === LH.seq + 1) { lhApply(a, !!(skip && skip.has(a.seq))); n++; }
    LH.cover = d.cover || LH.cover; LH.swaps = d.swaps || []; coverFromServer();
    lhKeep();
    if (n) { save(); lhSnapshot(false); }
    if (d.status === "ended") { RT.server = null; if (lhLinked() && lhHost().running()) { lhHost().finish(); lhLeave(); return; } }
    if (!n || d.actions.length < 500) break;
  }
  refresh();
}
/* One log row, in order. Answers this phone already applied (its own) only move the sequence on, as do answers a later
   row in the same batch replaces (quiet; offlineHouseholds only). */
export function lhApply(a, quiet) {
  LH.seq = Math.max(LH.seq, a.seq);
  LH.timeline.unshift({ seq: a.seq, at: Date.parse(a.occurred_at) || Date.now(), actor: a.actor, kind: a.kind, moment: a.moment_id, payload: a.payload || {} });
  if (LH.timeline.length > 60) LH.timeline.length = 60;
  const H = lhHost(); if (!H.lid() || H.lid() !== LH.lid) return;
  /* Someone who joined the household after the trial started: add them now, and fetch their name. */
  if (a.actor && lhIdx(a.actor) < 0 && LH.members.length < 6) { LH.members.push({ id: a.actor, name: null, owner: false }); namesToPeople(); refreshMembers(); }
  const p = a.payload || {}, i = Math.max(0, lhIdx(a.actor));
  if (lhExt.heard) lhExt.heard(a);
  if (a.kind === "moment") {
    if (LH.mine.includes(a.client_action_id)) { if (lhExt.mine && !quiet) lhExt.mine(a, H); return; }
    if (quiet) return;
    H.applyMoment(a.moment_id, i, +p.opt || 0, Date.parse(a.occurred_at) || Date.now(), a.actor);
  } else if (a.kind === "cover" || (a.kind === "swap_answer" && p.accept)) {
    const g = p.grp, to = a.kind === "cover" ? p.to : a.actor;
    if (LH_GROUPS.includes(g)) { LH.cover[g] = to; coverFromServer(); H.log(t("live.diary.covers", { name: lhName(to), part: lhPart(g) })); H.reschedule(); }
    LH.swaps = LH.swaps.filter((s) => s.id !== p.swap && s.grp !== g);
  } else if (a.kind === "swap_request") {
    LH.swaps = LH.swaps.filter((s) => s.id !== p.swap).concat([{ id: p.swap, grp: p.grp, from: a.actor, to: p.to || null }]);
  } else if (a.kind === "swap_answer" || a.kind === "swap_cancel") {
    LH.swaps = LH.swaps.filter((s) => s.id !== p.swap);
  } else if (a.kind === "end") {
    RT.server = null;
    if (H.running()) { H.log(t("live.diary.ended_by", { name: lhName(a.actor) })); H.finish(); }
    dropQueue("ended");
    LH.trial = null; LH.lid = null;
  }
}
export const lhPart = (g) => { const c = COVER.find((x) => x[0] === g); return c ? c[1] : g; };
export const lhErr = (e) => { const code = e && e.code; return code && hasT("live.error." + code) ? t("live.error." + code) : (e && e.message) || t("live.error.unknown"); };

/* ---------- Snapshots: the next phone to load starts here ---------- */
export function lhSnapshot(force) {
  const C = api(); if (!C || !lhLinked() || !online()) return;
  if (!force && (LH.seq - LH.snapSeq < SNAP_EVERY && Date.now() - RT.lastSnap < SNAP_GAP)) return;
  if (LH.seq <= LH.snapSeq) return;
  RT.lastSnap = Date.now();
  const seq = LH.seq, copy = lhHost().snapshot();
  C.liveSnapshot(LH.trial, seq, copy).then((r) => { if (r.ok && r.stored) { LH.snapSeq = seq; lhKeep(); } });
}

/* ---------- What this phone does ---------- */
function told(x, i, opt) { if (lhLinked()) lhEnqueue("moment", x.id, { opt: +opt || 0 }); }
/* Duty actions from the household panel. They are not applied here until the server has (they come back in the log). */
/* The rota as the server last said, with any queued changes over it, applied on this phone (offlineHouseholds). */
export function lhCoverApply() { coverFromServer(); const H = lhHost(); if (H.lid()) H.reschedule(); }
export const lhSetCover = (g, uid) => lhEnqueue("cover", null, { grp: g, to: uid });
export const lhAskSwap = (g, uid) => lhEnqueue("swap_request", null, { grp: g, to: uid || null });
export const lhAnswerSwap = (id, yes) => lhEnqueue("swap_answer", null, { swap: id, accept: !!yes });
export const lhCancelSwap = (id) => lhEnqueue("swap_cancel", null, { swap: id });

/* Run on every render: notice a trial that ended or was replaced on this phone, and lhShare or lhConnect when due. */
function watch() {
  /* The simulation's live trial plugs in (lhHosts.sim) only once the simulation has loaded, after the first screen
     (simui/load.js): until then this phone would look as if it followed no trial, and forget the shared one. The
     hour-by-hour trial's modules likewise (above). */
  if (simPending() || !trialIn()) return;
  if (!lhEligible()) { if (RT.status !== "off" && !cloudOn()) lhDisconnect(); return; }
  if (RT.status === "off") { RT.status = "idle"; lhConnect(); return; }
  /* "Run the trial again" or a hand-over replaced the shared trial on this phone: stop following it. */
  if (LH.trial && !lhLinked()) { dropQueue("replaced"); LH.trial = null; LH.lid = null; lhKeep(); }
  const H = lhHost();
  if (lhLinked() && H.done() && !LH.endSent) {
    LH.endSent = true; lhKeep();
    if (H.endedEarly()) {
      if (lhIsOwner()) lhEnqueue("end", null, {});
      else { RT.msg = t("live.msg.ended_here_only", { name: lhName(LH.started_by) }); lhLeave(); }
    }
  }
  /* A live trial just started on this phone, with sharing on: lhShare it. */
  if (LH.share && RT.status === "live" && !RT.server && H.running() && !lhLinked()
      && Date.now() - H.startedAt() < 10 * 60000 && RT.pending !== H.lid()) {
    RT.pending = H.lid(); lhShare();
  }
}
/* The household panel redraws itself in place when presence or the queue changes (features/live/panel.js sets this). */
export let lhPaint = () => {};
export function setLhPaint(fn) { lhPaint = fn; }
export function setLhShare(v) { LH.share = !!v; lhKeep(); }

if (LH_ON) {
  addStrings("live");
  LH = loadLH();
  /* Another tab or window of the app saved the household's trial (core/tabs.js): take its copy over. For the same
     trial, actions still waiting to be sent from this tab stay waiting (by their id; one the other tab has sent already
     is a duplicate the server ignores), and this tab's own moments stay its own. Saved back when that adds anything. */
  onOtherTab(LH_KEY, (raw) => {
    const d = parseRaw(raw);
    if (d === undefined || (d && !(d.v === 1 && typeof d.cid === "string"))) return false;
    const mine = LH, th = d ? Object.assign(fresh(), d) : fresh();
    LH = Object.assign(fresh(), JSON.parse(JSON.stringify(th)));
    if (d && th.trial && th.trial === mine.trial) {
      LH.queue = unionById(th.queue, mine.queue, { id: "cid" });
      LH.mine = unionOf(th.mine, mine.mine).slice(-300);
      if (!same(LH, th)) lhKeep();
    }
    try { lhPaint(); } catch (e) { /* the panel draws itself on the next render */ }
    return true;
  });
  liveExt.actor = (x) => (lhLinked() && lhMe() >= 0 ? lhMe() : TL().coverOf(x));
  liveExt.told.push(told);
  onBoot(() => {
    /* the hour-by-hour trial's modules loading after the first screen: look as soon as they are in */
    if (!trialIn()) trialWait().then((ok) => { if (ok) watch(); });
    window.addEventListener("online", () => { if (lhEligible()) { if (RT.status !== "live") lhConnect(); else lhFlush().then(lhCatchUp); } });
    window.addEventListener("offline", () => { if (RT.status === "live" || RT.status === "connecting") { RT.status = "offline"; if (lhLinked()) startPolling(); lhPaint(); } });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && lhEligible()) { if (LH.trial) lhFlush().then(lhCatchUp); else if (RT.status !== "off") lhDiscover(); } });
    if (window.TRCloud && typeof TRCloud.onChange === "function") TRCloud.onChange((u) => { if (!u) { lhDisconnect(); RT.server = null; } });
    /* The household loads after sign-in without always re-rendering this screen: look again every few seconds. */
    setInterval(() => { if (RT.status === "off" && lhEligible()) watch(); }, 3000);
    /* A shared trial's first row can be missed (Realtime reconnecting, the phone asleep): while the Trial screen is in
       view and this phone follows no trial, load the household again every DISCOVER ms. */
    setInterval(() => {
      if (S.view === "trial" && document.visibilityState !== "hidden" && RT.status !== "off" && !RT.busy && !LH.trial
          && lhEligible() && Date.now() - RT.loadedAt > DISCOVER) lhDiscover();
    }, 5000);
  });
  onAfterRender(watch, 520);
}
