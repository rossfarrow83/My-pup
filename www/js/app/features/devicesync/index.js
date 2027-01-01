/* Progress follows a person between phone, tablet and computer while each is open (deviceSync flag, off by default;
   docs/device-sync.md). Without it, a device takes in the account's copy only when the app starts or someone signs in
   (features/account.js, TRCloud.mergeOnFirstSignIn), and an upload replaces the account's copy whole, so a device left
   open with older progress can put it back over newer progress made on another device. With it, and signed in:
   - catching up: when the app comes back into view, the window gets focus or the connection comes back, the account's
     copy is read; if another device saved since this one last had it, this device takes it in (anything finished
     only here is added, features/devicesync/merge.js), keeping its own screen, lesson and game under way, and says so;
   - before every upload (TRCloud.setSyncHooks): if another device saved since this one last had the account's copy,
     the two are put together first (this device's copy, plus anything finished on the other), so nothing finished on
     either is lost; this device then shows the result too.
   "Last had" is the account copy's time (the server's clock, not this device's), kept in trialrun.v1.syncedAt with the
   account it belongs to and when, on this device's clock, that was (so a change made here since, still waiting to be
   uploaded, is known: it then wins over the other device's settings when catching up). Nothing else is stored or sent: the same progress row as before (public.progress). */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onBoot } from "../../core/registry.js";
import { S, save, saveLocal } from "../../core/state.js";
import { toast } from "../../core/ui.js";
import { takeOver } from "../robust.js";
import { mergeProgress, progressKey } from "./merge.js";

addStrings("devicesync");

export const SEEN_KEY = "trialrun.v1.syncedAt";
const cloud = () => (window.TRCloud && window.TRCloud.enabled && window.TRCloud.user() ? window.TRCloud : null);
const uid = () => { const c = cloud(); return c ? c.user().id : ""; };
const copy = (v) => JSON.parse(JSON.stringify(v));

/* The account copy's time this device last had, for the account signed in now ("" when none). */
export function seen() {
  try { const d = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"); return d && d.u === uid() && typeof d.at === "string" ? d.at : ""; } catch (e) { return ""; }
}
function setSeen(at) {
  const u = uid();
  if (!u || typeof at !== "string" || isNaN(Date.parse(at))) return;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify({ u, at, local: Date.now() })); } catch (e) { /* storage refused: the next check starts afresh */ }
}
/* A change made on this device since it last had the account's copy, not uploaded yet (both times on this device's
   clock: trialrun.v1.changedAt is written by TRCloud.pushProgress at each save). */
function dirty() {
  try {
    const d = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"), ch = Date.parse(localStorage.getItem("trialrun.v1.changedAt") || "");
    return !!d && !isNaN(ch) && typeof d.local === "number" && ch > d.local;
  } catch (e) { return false; }
}
/* Another device saved since this one last had the account's copy. */
const moved = (at, was) => !!was && typeof at === "string" && Date.parse(at) > Date.parse(was);

/* Shows next here: this device's screen, lesson and game under way stay (features/robust.js takeOver), the local-help
   area stays on this phone (it is never uploaded), and a test part under way here is not replaced. */
function adopt(next) {
  const area = S.local && S.local.area, running = {};
  for (const p of ["mc", "hz", "rd"]) if (S.test && S.test[p] && S.test[p].status === "run") running[p] = copy(S.test[p]);
  if (!takeOver(JSON.stringify(next), { quiet: true })) return false;
  if (area && S.local) S.local.area = area;
  Object.assign(S.test, running);
  saveLocal();
  return true;
}

let busy = null;
/* Catching up: reads the account's copy and takes in another device's newer one. Resolves to what happened:
   "none" | "first" (the time noted, nothing taken in) | "same" | "took" (taken in) | "merged" (taken in, plus what only
   this device had, uploaded). */
export function catchUp() {
  if (busy) return busy;
  busy = (async () => {
    const c = cloud();
    if (!c) return "none";
    const r = await c.pullProgress();
    if (!r || !r.ok || !r.state || !r.updated_at) return "none";
    const was = seen();
    /* the first check on this device for this account: the sign-in merge has just settled which copy to use */
    if (!was) { setSeen(r.updated_at); return "first"; }
    if (!moved(r.updated_at, was)) return "same";
    /* the other device's copy, plus what only this device finished; this device's own if it changed since and has not
       uploaded yet (that upload then carries both) */
    const mine = copy(S), local = dirty(), next = local ? mergeProgress(mine, r.state) : mergeProgress(r.state, mine);
    setSeen(r.updated_at);
    const added = local || progressKey(next) !== progressKey(r.state);
    if (progressKey(next) === progressKey(mine) && next.name === mine.name && JSON.stringify(next.pup) === JSON.stringify(mine.pup)) {
      adopt(next); if (added) save(); return "same";
    }
    if (!adopt(next)) return "none";
    toast(t("devicesync.took_in"));
    /* this device had finished something the other had not: the account gets the two together */
    if (added) save();
    return added ? "merged" : "took";
  })().catch(() => "none").finally(() => { busy = null; });
  return busy;
}

/* Before each upload: this device's newest copy (S, which can be newer than the one handed over), put together with
   another device's if that one saved since this device last had the account's copy. */
export async function guard() {
  const mine = copy(S);
  const c = cloud();
  if (!c) return mine;
  const was = seen();
  const r = await c.pullProgress();
  if (!r || !r.ok || !r.state || !moved(r.updated_at, was)) return mine;
  const next = mergeProgress(mine, r.state);
  setSeen(r.updated_at);
  if (progressKey(next) !== progressKey(mine) && adopt(next)) toast(t("devicesync.merged"));
  return next;
}

let last = 0;
function soon() {
  if (document.hidden || Date.now() - last < 2000) return;
  last = Date.now();
  catchUp();
}
onBoot(() => {
  if (!window.TRCloud || !window.TRCloud.enabled) return;
  window.TRCloud.setSyncHooks(guard, setSeen);
  window.TRCloud.onChange((u) => { if (u) setTimeout(catchUp, 1500); });
  if (window.TRCloud.user()) setTimeout(catchUp, 1500);
  document.addEventListener("visibilitychange", soon);
  window.addEventListener("focus", soon);
  window.addEventListener("online", soon);
});
