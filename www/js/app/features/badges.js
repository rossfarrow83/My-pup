/* Badges for understanding milestones, and how rewards work. */
import { onContent } from "../core/content.js";
import { t } from "../core/i18n.js";
import { BADGE_RULES, onBoot, registerBadge, registerMeCard } from "../core/registry.js";
import { S } from "../core/state.js";
import { ICON_LOCK, esc, meHead, toast } from "../core/ui.js";
import { cloudOn } from "./account.js";
import { certReady } from "./certificate.js";
import { meetupsOn } from "./circles-state.js";
import { TR_REPS } from "./games/sit.js";
import { stopsDone } from "./road.js";
import { skillLevel } from "./skills.js";
registerMeCard("badges", "progress");
registerMeCard("rewards", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* Badges in shelf order (content/en/badges.json), each with the rule registered for its id. Other features add
   theirs with registerBadge(id, { ok, shown }) from their own module, plus an entry in badges.json (or with
   title() and description() in the rule for wording kept in their own strings file). */
const rule = (id, ok, shown) => registerBadge(id, shown ? { ok, shown } : { ok });
rule("firstwee", () => !!S.onboard.wee || S.best.toilets > 0);
rule("nightshift", () => !!S.best.nightLive);
rule("foodsafe", () => skillLevel("feeding") >= 3);
rule("readsigns", () => !!S.test.rd.passed);
rule("eagle", () => !!S.test.hz.passed);
rule("notfooled", () => !!S.ad.best);
rule("timing", () => S.best.sit >= TR_REPS);
rule("looselead", () => S.best.walk >= 6);
rule("gardendoor", () => skillLevel("toilet") >= 3);
rule("rules", () => skillLevel("law") >= 3);
rule("remembered", () => S.revCleared > 0);
rule("halfway", () => stopsDone() >= 5);
rule("pplate", () => certReady());
rule("localvet", () => !!S.local.vet);
/* Only while meet-ups are switched on (the meetups flag, and accounts on). */
rule("circle", () => meetupsOn() && cloudOn() && !!S.local.circle, () => meetupsOn() && cloudOn());
let BADGE_WORDS = [];
onContent("badges", (c) => { BADGE_WORDS = c.items; });
export const BADGES = [];
onBoot(() => {
  for (const x of BADGE_WORDS) { const r = BADGE_RULES[x.id]; if (!r) continue; const b = { id: x.id, t: x.title, d: x.description, ok: r.ok }; if (r.shown) b.shown = r.shown; BADGES.push(b); }
  /* Badges that bring their own words (registerBadge(id, { ok, title, description })), after the others. */
  for (const [id, r] of Object.entries(BADGE_RULES)) {
    if (!r.title || BADGE_WORDS.some((x) => x.id === id)) continue;
    const b = { id, t: r.title(), d: r.description(), ok: r.ok }; if (r.shown) b.shown = r.shown; BADGES.push(b);
  }
}, 5);
export const shownBadges = () => BADGES.filter((x) => !x.shown || x.shown());
export function badgeSvg(on) {
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3 L29 8 L36 7 L38 14 L44 18 L41 24 L44 30 L38 34 L36 41 L29 40 L24 45 L19 40 L12 41 L10 34 L4 30 L7 24 L4 18 L10 14 L12 7 L19 8 Z" fill="${on ? "#2F6B4F" : "none"}" stroke="${on ? "#2F6B4F" : "currentColor"}" stroke-width="2"/>${on ? `<path d="M15 24 L21 30 L33 17" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : `<circle cx="24" cy="24" r="4" fill="currentColor" opacity=".4"/>`}</svg>`;
}
/* Not by fading alone (WCAG 1.4.1): a badge not earned yet has a dashed border and says so, with a lock. */
export function badgeShelfHtml() {
  const B = shownBadges(), got = B.filter((x) => S.badges[x.id]).length;
  return `<div class="card" id="badges"><div class="row">${meHead(t("badges.badges"), "grow")}<span class="chip ${got ? "good" : ""}">${t("badges.of", { got, length: B.length })}</span></div><p class="small">${t("badges.each_badge_marks_something_you")}</p>
    <ul class="shelf">${B.map((x) => { const on = !!S.badges[x.id]; return `<li class="${on ? "on" : ""}">${badgeSvg(on)}<b>${esc(x.t)}</b><span class="small">${esc(x.d)}</span>${on ? `<span class="sr">${t("badges.earned")}</span>` : `<span class="b-state">${ICON_LOCK}${t("badges.not_earned_yet")}</span>`}</li>`; }).join("")}</ul></div>`;
}
export function rewardsNoteHtml() {
  return `<div class="card" id="rewards"><details><summary>${t("badges.how_rewards_work")}</summary>
    <ul class="small rules-list"><li>${t("badges.points_skill_levels_and_badges")}</li>
    <li>${t("badges.there_is_nothing_to_buy")}</li>
    <li>${t("badges.your_puppys_accessories_unlock_as")}</li>
    <li>${t("badges.streaks_pause_instead_of_breaking")}</li>
    <li>${t("badges.rewards_never_count_towards_passing")}</li></ul></details></div>`;
}
export function badgeCheck(quiet) {
  let changed = false;
  BADGES.forEach((x) => { if (!S.badges[x.id] && x.ok()) { S.badges[x.id] = Date.now(); changed = true; if (!quiet) toast(t("badges.new_badge", { t: x.t })); } });
  return changed;
}
