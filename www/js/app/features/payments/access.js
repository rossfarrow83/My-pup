/* What is free and what needs a pass (content/en/access.json). Only read when the payments flag is on; with it
   off, nothing here is loaded and nothing is ever locked.

   A "gate" is a road item id (match, l1...l12, ad, snack, sit, walk, place, trial, mc, hz, rd, cert) or one of
   live (starting a live trial), practice (practice questions) and test (the Test screen). Safety content is always
   free: anything in the safety list is never locked, even if it is also listed under pass by mistake. */
import { onContent } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { S } from "../../core/state.js";
import { STOPS } from "../road.js";

export const PAY_ACCESS = { free: [], safety: [], pass: [], notes: {} };
if (flag("payments")) onContent("access", (c) => {
  for (const it of c.items) if (PAY_ACCESS[it.id]) { PAY_ACCESS[it.id] = it.gates.slice(); PAY_ACCESS.notes[it.id] = it.note; }
});

export const isSafety = (g) => PAY_ACCESS.safety.includes(g);
/* Does this gate need a pass at all (whether or not the person has one)? */
export function gateNeedsPass(g) {
  if (!g || isSafety(g) || PAY_ACCESS.free.includes(g)) return false;
  if (g === "test") return ["mc", "hz", "rd"].some(gateNeedsPass);
  return PAY_ACCESS.pass.includes(g);
}

/* The gate a button opens, from its data-* attributes (the same attributes the road items use). */
const ACTS = { gamesit: "sit", gamewalk: "walk", pracgo: "practice", mcstart: "mc", hzstart: "hz", rdstart: "rd", acert: "cert" };
export function gateOfClick(d) {
  if (d.lesson) return /^\d+$/.test(d.lesson) ? "l" + d.lesson : d.lesson;
  if (d.go === "test") return "test";
  if (d.go === "pass") return "cert";
  if (d.mode === "live") return "live";
  if (d.act === "tstart") return S.liveSetup.mode === "live" ? "live" : null;
  return ACTS[d.act] || null;
}

/* The gate of what is on screen now (for deep links and anything that reaches a view without a click). */
export function gateOfView() {
  if (S.view === "test") return S.prac.on ? "practice" : "test";
  if (S.view === "pass") return "cert";
  if (S.view === "learn" && S.learn.open != null) { const o = S.learn.open; return typeof o === "number" ? "l" + o : o === "ad" || o === "snack" ? o : null; }
  return null;
}

/* The road stop a gate belongs to (for the paywall's heading and the paywall_shown event). */
export function stopOfGate(g) {
  const fixed = { live: 8, practice: 9, test: 9 };
  if (fixed[g]) return fixed[g];
  const st = STOPS.find((s) => s.items.includes(g));
  return st ? st.id : null;
}
/* Gates on a stop that still need a pass. */
export const lockedOnStop = (st) => st.items.filter(gateNeedsPass);
