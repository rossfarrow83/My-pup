/* Which pass this person has, kept on the device under its own key (trialrun.pay.v1), apart from the progress
   (trialrun.v1). So "Start again from scratch" keeps a pass, and progress synced to an account never carries one.

   Where a pass can come from:
   - web: a Stripe Checkout payment made on this device, confirmed by the payments Worker (ref = session id);
   - store: the App Store or Google Play, through RevenueCat (store.js), refreshed at start-up and on restore;
   - cloud: the signed-in account's entitlements rows (TRCloud.listEntitlements), and a household pass held by
     someone in their household (TRCloud.householdPass), refreshed at start-up and on sign-in.
   Client-side gating only for now: the server enforces it later (see docs/payments.md). */
import { onOtherTab, parseRaw, same, unionById } from "../../core/tabs.js";

export const PAY_KEY = "trialrun.pay.v1";

const blank = () => ({ v: 1, install: "", web: [], store: null, cloud: { passes: [], household: false }, seen: {} });
let P = null;

function read() {
  if (P) return P;
  try { const d = JSON.parse(localStorage.getItem(PAY_KEY) || "null"); P = d && d.v === 1 ? Object.assign(blank(), d) : blank(); } catch (e) { P = blank(); }
  if (!Array.isArray(P.web)) P.web = [];
  if (!P.cloud || !Array.isArray(P.cloud.passes)) P.cloud = { passes: [], household: false };
  if (!P.seen || typeof P.seen !== "object") P.seen = {};
  return P;
}
/* Another tab or window saved the passes (core/tabs.js): take its copy over, keeping any web payment only this tab
   has (a pass paid for is never dropped), and save that back for the other tab. */
onOtherTab(PAY_KEY, (raw) => {
  if (raw == null) { P = null; return true; }
  const d = parseRaw(raw);
  if (d === undefined || !P) { P = null; return true; }
  const mine = P;
  P = null;
  const th = JSON.parse(JSON.stringify(read()));
  P.web = unionById(P.web, mine.web, { id: "ref" });
  if (!same(P, th)) write();
  return true;
});
function write() { try { localStorage.setItem(PAY_KEY, JSON.stringify(P)); } catch (e) { /* storage unavailable: keep it for this visit */ } }
export function payStore() { return read(); }
/* For tests and "forget this device's passes". */
export function payForget() { P = blank(); try { localStorage.removeItem(PAY_KEY); } catch (e) { /* nothing stored */ } }

/* A random id for this install: used only to pick a price test variant. Never sent with a name or email. */
export function installId() {
  const p = read();
  if (!p.install) {
    let id = "";
    try { id = crypto.randomUUID(); } catch (e) { id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12); }
    p.install = id; write();
  }
  return p.install;
}

const RANK = { learner: 1, household: 2 };
const best = (list) => list.filter((x) => RANK[x]).sort((a, b) => RANK[b] - RANK[a])[0] || null;

/* The best pass that applies here: "household", "learner" or null. viaHousehold: covered by someone else's
   household pass (through the account), not one of their own. */
export function payAccess() {
  const p = read();
  const own = best(p.web.filter((w) => !w.revoked).map((w) => w.pass).concat(p.store ? [p.store.pass] : [], p.cloud.passes.map((c) => c.pass)));
  if (own) return { pass: own, viaHousehold: false, source: p.store && p.store.pass === own ? "store" : p.web.some((w) => !w.revoked && w.pass === own) ? "web" : "account" };
  if (p.cloud.household) return { pass: "household", viaHousehold: true, source: "household" };
  return { pass: null, viaHousehold: false, source: null };
}
export const hasPass = () => !!payAccess().pass;

export function addWebPass(pass, ref, market) {
  const p = read();
  const had = p.web.find((w) => w.ref === ref);
  if (had) { had.pass = pass; had.revoked = false; } else p.web.push({ pass, ref, market: market || "", at: Date.now(), revoked: false });
  write();
}
export function revokeWebPass(ref) { const p = read(), w = p.web.find((x) => x.ref === ref); if (w) { w.revoked = true; write(); } }
export const webRefs = () => read().web.map((w) => w.ref);
export function setStorePass(pass, platform) { const p = read(); p.store = pass ? { pass, platform: platform || "", at: Date.now() } : null; write(); }
export function setCloud(passes, household) { const p = read(); p.cloud = { passes: (passes || []).filter((x) => RANK[x.pass]).map((x) => ({ pass: x.pass, source: x.source })), household: !!household }; write(); }
export function clearCloud() { setCloud([], false); }
/* One-off markers (for example: the price test assignment was recorded). */
export function seenOnce(key) { const p = read(); if (p.seen[key]) return false; p.seen[key] = Date.now(); write(); return true; }
