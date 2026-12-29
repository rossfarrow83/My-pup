/* Saved progress: the state object S, its defaults (DEF), saving, and loading older saves (migrate).
   New fields get a default in DEF(); old shapes are handled in migrate(). Other modules replace S with setS(). */
import { JURIS } from "../features/places.js";
import { bestFromTrial } from "../features/progress.js";
import { LOOKS } from "../features/puppy/growth.js";
import { migrateSimState } from "../features/sim/migrate.js";
import { MC_TOTAL } from "../features/test/theory.js";
import { FLAGS } from "./flags.js";
import { LOCALE } from "./i18n.js";
import { PACE } from "./pace.js";

/* ---------- State ---------- */
export const KEY = "trialrun.v1";
/* The choices a saved setting may hold, here because migrate() checks them and their screens load after the Road:
   the live trial's quiet hours (features/trial/live.js) and the audio player's speeds (features/learn/media.js PLAY_SPEEDS). */
export const QUIET_FROM = [21, 22, 23, 0], QUIET_TO = [6, 7, 8];
export const MEDIA_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const newTrial = () => ({ status: "idle", day: 1, hour: 7, paused: false, tr: null, walk: null, mess: null, away: null, petHour: -1, m: { food: 70, toilet: 70, play: 60, company: 80, rest: 80 }, ledger: [], log: [], st: { feeds: 0, toilets: 0, plays: 0, trains: 0, accidents: 0, chews: 0, nightOk: 0, nightBad: 0, hazOk: 0, hazBad: 0, okHours: 0, wakeHours: 0 }, insured: null, pending: null, result: null, fired: [], napUntil: null, lastChew: -99, decision: null, by: {}, mode: "quick", live: null, abs: 0 });
/* A live trial's own state, kept inside S.trial.live. Moments hold only ids, times and outcomes; their wording comes from MOMENTS. */
export const LIVE_DEF = () => ({ id: "", days: 3, start: 0, end: 0, h0: 0, last: 0, quiet: { from: 23, to: 7 }, cover: { morning: 0, day: 0, evening: 0, night: 0 }, moments: [], diary: [], queue: [], seen: [], sums: [], seenSum: 0, ds: {}, rem: { native: "off", web: "off", inexact: false }, ended: null });
export const DEF = () => ({ v: 1, view: "road", name: "", xp: 0, ranking: false, match: { step: 0, a: {}, done: false }, breed: null, trial: newTrial(), learn: { done: {}, open: null, card: 0, qi: 0, picked: null, seen: {}, tr: null, tryOk: {} }, test: { mc: { status: "idle", i: 0, ans: [], passed: false, score: 0, blocks: [], qs: null, total: MC_TOTAL }, hz: { status: "idle", found: [], wrong: [], left: 40, passed: false, score: 0 }, rd: { status: "idle", clip: 0, frame: 0, early: 0, picks: [], scores: [], passed: false, score: 0 } }, code: null,
  nation: "eng", house: { people: [""], duty: 0 }, prac: { on: false, cur: null, o: [], picked: null, right: {}, tried: 0 }, ad: { picked: [], checked: false, done: false }, sco: {}, steps: {}, jsteps: {}, pace: "normal", sound: false, daily: { day: null, q: null, o: null, picked: null, last: null, streak: 0, best: 0, pauses: [] }, snack: { order: null, i: 0, picked: null, right: 0, done: false, best: 0 },
  liveSetup: { mode: "quick", days: 3, from: 23, to: 7, cover: { morning: 0, day: 0, evening: 0, night: 0 }, remNative: "off", remWeb: "off" },
  /* The road to your P-plate (v2 fields). look -1 means "draw the breed's own coat", as before the first run existed. */
  ver: 2, pup: { name: "", look: -1, collar: "red", bandana: false, bed: false }, onboard: { done: false, step: "name", t0: 0, first: 0, wee: false, replay: false, sug: "" },
  road: { done: {}, trialDone: false, place: false, flipSeen: false, seeded: false }, stop: null,
  best: { sit: -1, walk: -1, toilets: 0, feeds: 0, acc: null, nightOk: 0, nightClean: false, nightLive: false },
  qr: {}, review: {}, revCleared: 0, rev: null, skillLv: {}, skillSeeded: false, badges: {}, badgesSeeded: false, share: { withName: false, me: "" },
  media: { cur: null, pos: {}, rate: 1, tx: false },
  /* Local help: the area stays on this phone. vetOpened: opened a vet finder; vet: marked "I've found a vet I'd use"; circle: joined a prep circle. */
  local: { area: "", vetOpened: false, vet: false, circle: false, conduct: "" },
  /* Interface and content language (core/i18n.js): chosen at start-up from the saved choice or the browser. */
  locale: LOCALE.id,
  /* The realistic puppy simulation (flag sim2, features/simui/store.js): null until a sim trial starts. */
  sim: null });
/* Saved progress from earlier versions keeps loading: same key, new fields filled from defaults. */
export function merge(def, src) {
  if (src == null) return def;
  const o = Object.assign({}, def);
  for (const k in src) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;   /* never a prototype from saved data */
    o[k] = def[k] && typeof def[k] === "object" && !Array.isArray(def[k]) ? merge(def[k], src[k]) : src[k];
  }
  return o;
}
export function migrate(d) {
  const o = merge(DEF(), d), mc = o.test.mc;
  if (!mc.qs) { if (mc.status === "run") { mc.status = "idle"; mc.i = 0; mc.ans = []; } else if (mc.status === "done") mc.total = 12; }
  if (!Array.isArray(o.house.people) || !o.house.people.length) o.house.people = [""];
  if (o.house.duty >= o.house.people.length) o.house.duty = 0;
  if (o.test.rd.status === "run") o.test.rd = DEF().test.rd;
  /* Lists a damaged save left out are empty lists, so the Test screen and the record can still be drawn. */
  for (const k of ["found", "wrong"]) if (!Array.isArray(o.test.hz[k])) o.test.hz[k] = [];
  if (!JURIS.some((j) => j.id === o.nation)) o.nation = "eng";
  if (!PACE[o.pace]) o.pace = "normal";
  o.trial.tr = null; if (o.trial.walk && o.trial.walk.phase === "run") { o.trial.walk.phase = "ready"; o.trial.walk.i = 0; o.trial.walk.res = []; o.trial.walk.answered = null; }
  for (const k in o.sco) if (o.sco[k] && o.jsteps["sco:" + k] == null) o.jsteps["sco:" + k] = true;
  /* Live trial: settings from before it existed come from defaults; a damaged live trial is cleared rather than half-loaded. */
  const LS = o.liveSetup;
  if (!["quick", "live"].includes(LS.mode)) LS.mode = "quick";
  if (![3, 7].includes(LS.days)) LS.days = 3;
  if (!QUIET_FROM.includes(LS.from)) LS.from = 23;
  if (!QUIET_TO.includes(LS.to)) LS.to = 7;
  for (const g in LS.cover) if (!(Number.isInteger(LS.cover[g]) && LS.cover[g] >= 0 && LS.cover[g] < o.house.people.length)) LS.cover[g] = 0;
  if (o.trial.mode !== "live") o.trial.mode = "quick";
  else if (!o.trial.live || !Array.isArray(o.trial.live.moments) || !(o.trial.live.end > 0) || !o.trial.live.quiet) o.trial = newTrial();
  else o.trial.live = merge(LIVE_DEF(), o.trial.live);
  /* The road (v2): people who saved before the first run existed never see it; Home is now the Road. */
  if (!d || !d.onboard) { o.onboard.done = true; o.onboard.step = "done"; }
  if (o.view === "home") o.view = "road";
  if (o.view === "intro" && o.onboard.done && !o.onboard.replay) o.view = "road";
  if (o.trial.status === "done") { o.road.trialDone = true; bestFromTrial(o.best, o.trial); }
  if (!(Number.isInteger(o.pup.look) && o.pup.look >= -1 && o.pup.look < LOOKS.length)) o.pup.look = -1;
  if (typeof o.pup.name !== "string") o.pup.name = ""; o.pup.name = o.pup.name.slice(0, 20);
  if (!o.road.done || typeof o.road.done !== "object") o.road.done = {};
  if (!["red", "green", "blue", ""].includes(o.pup.collar)) o.pup.collar = "red";
  if (!Array.isArray(o.daily.pauses)) o.daily.pauses = [];
  if (!o.badges || typeof o.badges !== "object") o.badges = {};
  if (!MEDIA_RATES.includes(o.media.rate)) o.media.rate = 1;
  if (!o.media.pos || typeof o.media.pos !== "object") o.media.pos = {};
  /* Lessons are now cards: an old save that was part-way through a lesson starts it again from the first card. */
  if (!o.learn.tr || o.learn.tr.n !== o.learn.open) { o.learn.tr = null; if (typeof o.learn.open === "number") { o.learn.card = 0; o.learn.picked = null; } }
  if (o.learn.open === "review" && !(o.rev && Array.isArray(o.rev.ids))) o.learn.open = null;
  for (const id in o.review) { const it = o.review[id]; if (!it || typeof it.due !== "string") delete o.review[id]; }
  { const L = o.local; if (typeof L.area !== "string") L.area = ""; L.area = L.area.slice(0, 40); for (const k of ["vetOpened", "vet", "circle"]) L[k] = L[k] === true; if (L.vet && !L.vetOpened) L.vetOpened = true; if (typeof L.conduct !== "string") L.conduct = ""; }
  if (typeof o.locale !== "string" || !FLAGS.locales.includes(o.locale)) o.locale = LOCALE.id;
  /* A sim trial is kept only if its save can be read. If not, it goes back to the save from the start of that day,
     and failing that the sim trial is dropped (its settings stay) and the old trial (S.trial) carries on untouched. */
  if (o.sim != null && (typeof o.sim !== "object" || Array.isArray(o.sim))) o.sim = null;
  if (o.sim && o.sim.save != null) {
    const ok = (sv) => { try { if (!sv || sv.format !== "trialrun-sim") return false; migrateSimState(sv.state); return true; } catch (e) { return false; } };
    if (!ok(o.sim.save)) { if (ok(o.sim.dayStart)) { o.sim.save = JSON.parse(JSON.stringify(o.sim.dayStart)); o.sim.restored = true; } else { o.sim.save = null; o.sim.dayStart = null; o.sim.phase = "idle"; } }
  }
  o.ver = 2;
  return o;
}
export let S = null; /* set by initState() at start-up */
export function initState() { S = DEF(); }
/* Storage trouble on this visit, told to the person by features/robust.js: saveFailed, the last save was refused
   (private browsing, storage switched off or full); unreadable, the progress saved on this device could not be read
   at start-up, so it was put aside under UNREADABLE_KEY (with ".last" for a second one) instead of being overwritten
   by the fresh start. Download my data (features/privacy.js) includes the copy. */
export const STORE = { saveFailed: false, unreadable: false };
export const UNREADABLE_KEY = KEY + ".unreadable";
export function putAside(raw) {
  STORE.unreadable = true;
  try {
    const a = localStorage.getItem(UNREADABLE_KEY), b = localStorage.getItem(UNREADABLE_KEY + ".last");
    if (a !== raw && b !== raw) localStorage.setItem(a == null ? UNREADABLE_KEY : UNREADABLE_KEY + ".last", raw);
  } catch (e) { /* storage refused: nothing more can be kept */ }
}
/* Keep the progress on this phone only, without sending it to the account: for bookkeeping that is not a change made
   by the person (such as when they were last in). save() would upload this phone's copy, and an older phone put in
   the background would then overwrite newer progress made on another one. */
export function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(S)); STORE.saveFailed = false; } catch (e) { STORE.saveFailed = true; } }
export function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); STORE.saveFailed = false; } catch (e) { STORE.saveFailed = true; /* carry on in memory; features/robust.js says so */ } if (window.TRCloud && TRCloud.enabled && TRCloud.user()) TRCloud.pushProgress(S); }
/* The saved progress, or null when there is none. A save that is there but cannot be read is put aside, not dropped. */
export function loadSaved() {
  let r = null;
  try { r = localStorage.getItem(KEY); } catch (e) { return null; }
  if (!r) return null;
  let d = null;
  try { d = JSON.parse(r); } catch (e) { d = null; }
  if (d && typeof d === "object" && !Array.isArray(d) && d.v === 1) return d;
  putAside(r);
  return null;
}
export function addXp(n) { S.xp += n; }
/* Other modules cannot assign to an imported binding, so they call these. */
export function setS(v) { S = v; }
