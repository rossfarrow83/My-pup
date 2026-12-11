/* Badges for understanding milestones, and how rewards work. */
import { S } from "../core/state.js";
import { esc, toast } from "../core/ui.js";
import { cloudOn } from "./account.js";
import { certReady } from "./certificate.js";
import { TR_REPS } from "./games/sit.js";
import { stopsDone } from "./road.js";
import { skillLevel } from "./skills.js";

export const BADGES = [
  { id: "firstwee", t: "First wee", d: "Took your puppy to the garden door.", ok: () => !!S.onboard.wee || S.best.toilets > 0 },
  { id: "nightshift", t: "Night shift", d: "Did the 2am trip in the live trial.", ok: () => !!S.best.nightLive },
  { id: "foodsafe", t: "Food safe", d: "Gold in Feeding.", ok: () => skillLevel("feeding") >= 3 },
  { id: "readsigns", t: "Read the signs", d: "Passed Reading your dog.", ok: () => !!S.test.rd.passed },
  { id: "eagle", t: "Eagle eye", d: "Passed Spot the hazards.", ok: () => !!S.test.hz.passed },
  { id: "notfooled", t: "Not fooled", d: "Found every warning sign in the dodgy advert.", ok: () => !!S.ad.best },
  { id: "timing", t: "Good timing", d: "Caught every sit on time.", ok: () => S.best.sit >= TR_REPS },
  { id: "looselead", t: "Loose lead", d: "Made every right call on a short walk.", ok: () => S.best.walk >= 6 },
  { id: "gardendoor", t: "Garden door", d: "Gold in Toilet.", ok: () => skillLevel("toilet") >= 3 },
  { id: "rules", t: "Knows the rules", d: "Gold in Law.", ok: () => skillLevel("law") >= 3 },
  { id: "remembered", t: "Remembered", d: "Cleared a question you once found hard.", ok: () => S.revCleared > 0 },
  { id: "halfway", t: "Halfway", d: "Five stops done on the road.", ok: () => stopsDone() >= 5 },
  { id: "pplate", t: "P-plate", d: "Finished the trial and passed all three parts of the test.", ok: () => certReady() },
  { id: "localvet", t: "Found my local vet", d: "Opened a vet finder and found a vet you'd use.", ok: () => !!S.local.vet },
  /* Only while meet-ups are switched on (accounts on). */
  { id: "circle", t: "Joined a prep circle", d: "Joined a puppy prep circle near you.", ok: () => cloudOn() && !!S.local.circle, shown: () => cloudOn() }
];
export const shownBadges = () => BADGES.filter((x) => !x.shown || x.shown());
export function badgeSvg(on) {
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3 L29 8 L36 7 L38 14 L44 18 L41 24 L44 30 L38 34 L36 41 L29 40 L24 45 L19 40 L12 41 L10 34 L4 30 L7 24 L4 18 L10 14 L12 7 L19 8 Z" fill="${on ? "#2F6B4F" : "none"}" stroke="${on ? "#2F6B4F" : "currentColor"}" stroke-width="2"/>${on ? `<path d="M15 24 L21 30 L33 17" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : `<circle cx="24" cy="24" r="4" fill="currentColor" opacity=".4"/>`}</svg>`;
}
export function badgeShelfHtml() {
  const B = shownBadges(), got = B.filter((x) => S.badges[x.id]).length;
  return `<div class="card" id="badges"><div class="row"><h3 class="grow">Badges</h3><span class="chip ${got ? "good" : ""}">${got} of ${B.length}</span></div><p class="small">Each badge marks something you understood or did well. None are for time spent.</p>
    <ul class="shelf">${B.map((x) => { const on = !!S.badges[x.id]; return `<li class="${on ? "on" : ""}">${badgeSvg(on)}<b>${esc(x.t)}</b><span class="small">${esc(x.d)}</span><span class="sr">${on ? "Earned" : "Not earned yet"}</span></li>`; }).join("")}</ul></div>`;
}
export function rewardsNoteHtml() {
  return `<div class="card" id="rewards"><details><summary>How rewards work</summary>
    <ul class="small rules-list"><li>Points, skill levels and badges come from understanding: lessons, games, the trial and right answers. Never from time spent in the app.</li>
    <li>There is nothing to buy. You cannot pay to skip a step, and there are no loot boxes or surprise prizes.</li>
    <li>Your puppy’s accessories unlock as you move along the road. They are just for fun.</li>
    <li>Streaks pause instead of breaking. You get one free pause a week. If you miss more, you simply start fresh.</li>
    <li>Rewards never count towards passing. The trial and the three-part test are the real gate to your P-plate.</li></ul></details></div>`;
}
export function badgeCheck(quiet) {
  let changed = false;
  BADGES.forEach((x) => { if (!S.badges[x.id] && x.ok()) { S.badges[x.id] = Date.now(); changed = true; if (!quiet) toast("New badge: " + x.t + "."); } });
  return changed;
}
