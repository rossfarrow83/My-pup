/* Choose your dog: the breed matcher, costs and the shortlist. */
import { onContent, plain } from "../core/content.js";
import { money, pounds } from "../core/format.js";
import { t, whenStrings } from "../core/i18n.js";
import { RENDER, registerAction, registerClick, registerRoadItem, registerView, screenPart } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { S, addXp, newTrial, save } from "../core/state.js";
import { esc, focusQuestion } from "../core/ui.js";
import { puppy } from "./puppy/drawing.js";
import { isLive } from "./screens.js";

/* ---------- Data (prototype content: draft, not yet vet-reviewed; costs illustrative) ---------- */
export const BREEDS = [];
onContent("breeds", (c) => { BREEDS.push(...c.items.map(plain)); });
export const QUESTIONS = [];
onContent("matcher", (c) => { QUESTIONS.push(...c.items.map(plain)); });
export const breed = () => BREEDS.find((b) => b.id === S.breed) || null;

/* ---------- Costs and matching (illustrative model) ---------- */
export function monthly(b) {
  const food = { S: 25, M: 40, L: 60 }[b.size];
  const insurance = 20 + b.health * 8;
  const grooming = b.groom >= 4 ? 25 : 5;
  return { food, insurance, grooming, routine: 20, total: food + insurance + grooming + 20 };
}
export function matchBreed(b, a) {
  const reasons = []; let p = 0;
  const exCap = [2, 3, 4, 5][a.ex], groomCap = [5, 3, 1][a.groom], budgetCap = [80, 150, 9999][a.budget];
  if (b.ex > exCap) { p += (b.ex - exCap) * 2; reasons.push(t("match.needs_more_exercise_than_you")); }
  if (b.groom > groomCap) { p += (b.groom - groomCap); reasons.push(t("match.needs_more_grooming_than_you")); }
  const cost = monthly(b).total;
  if (cost > budgetCap) { p += cost > budgetCap * 1.3 ? 3 : 1.5; reasons.push(t("match.likely_to_cost_more_than", { cost: money(cost) })); }
  if (b.size === "L" && a.home === 0) { p += 1.5; reasons.push(t("match.a_large_dog_in_a")); }
  if (a.exp === 0 && b.ex === 5) { p += 1; reasons.push(t("match.a_demanding_choice_for_a")); }
  const tier = p <= 1 ? 0 : p <= 3 ? 1 : 2;
  return { b, p, tier, reasons, cost };
}
export const lifeYears = (b) => (b.id === "frenchie" ? 4.5 : 11.2);
export const lifetime = (b) => Math.round(monthly(b).total * 12 * lifeYears(b) / 100) * 100;
export function lifetimeHtml(b) {
  return `<p class="small"><b>${t("match.over_a_lifetime_about", { v1: pounds(lifetime(b)) })}</b> ${t("match.that_is_this_monthly_figure", { v1: b.id === "frenchie" ? t("match.4_5_years_the_breeds") : t("match.11_2_years_the_average") })}</p>`;
}
export const TIERS = [];
whenStrings(() => { TIERS.length = 0; TIERS.push(t("match.good_fit_on_needs"), t("match.workable_with_effort"), t("match.hard_to_meet_its_needs")); });
export function vMatch() {
  const M = S.match;
  if (!M.done) {
    const q = QUESTIONS[M.step];
    return `<h1 class="h2">${t("match.choose_a_breed")}</h1><div class="progress" aria-hidden="true"><i style="width:${Math.round(100 * M.step / QUESTIONS.length)}%"></i></div>
      <p class="small" id="q-count">${t("match.question_of", { v1: M.step + 1, length: QUESTIONS.length })}</p><div class="card"><h3 id="q-now" aria-describedby="q-count">${q.q}</h3><div class="stack">${q.opts.map((o, i) => `<button class="btn opt" data-ans="${i}">${o}</button>`).join("")}</div></div>
      ${M.step ? `<button class="btn ghost" data-act="mback">${t("match.back")}</button>` : ""}`;
  }
  const a = M.a, res = BREEDS.map((b) => matchBreed(b, a)).sort((x, y) => x.p - y.p);
  let notYet = "";
  if (a.alone >= 2) notYet = `<div class="alert"><h3>${t("match.not_yet_might_be_the")}</h3><p>${t("match.a_dog_should_not_routinely")}</p></div>`;
  const kids = a.kids === 0 ? `<p class="note">${t("match.with_children_under_10_at")}</p>` : "";
  return `<h1 class="h2">${t("match.your_shortlist")}</h1><p class="lede">${t("match.ranked_by_how_well_you")}</p>${S.breed ? "" : `<p class="small" id="match-pick-hint"><b>${t("match.pick_one_to_try")}</b></p>`}${notYet}
    <p class="note">${t("match.breed_tells_you_about_size")}</p>${kids}
    <div class="stack">${res.map((r) => `<div class="card"><div class="row"><div class="puppy" style="width:64px">${puppy(r.b, "happy")}</div><div class="grow"><h3>${esc(r.b.name)}</h3><span class="chip ${r.tier === 0 ? "good" : r.tier === 2 ? "warn" : ""}">${TIERS[r.tier]}</span> ${r.b.health >= 4 ? `<span class="chip warn">${t("match.higher_health_risk")}</span>` : ""}</div></div>
      <p class="small">${esc(r.b.note)}</p>${r.reasons.length ? `<p class="small"><b>${t("match.watch_out")}</b> ${r.reasons.map(esc).join(". ")}.</p>` : ""}
      <p class="small">${t("match.illustrative_running_cost_about_a", { cost: pounds(Math.round(r.cost)) })}</p>
      <button class="btn ${S.breed === r.b.id ? "ghost" : ""}" data-pick="${r.b.id}">${S.breed === r.b.id ? t("match.chosen") : t("match.try_this_breed")}</button></div>`).join("")}</div>
    <button class="btn ghost" data-act="mredo">${t("match.answer_the_questions_again")}</button>`;
}
registerClick((d) => d.ans != null, (d, b, e) => {
  const M = S.match; M.a[QUESTIONS[M.step].id] = +d.ans; M.step++; if (M.step >= QUESTIONS.length) { if (!M.done) addXp(20); M.done = true; M.step = 0; } save(); render();
  if (!M.done) focusQuestion();   /* the next question, read out (the shortlist: its heading, router.js) */
}, 110);
registerClick((d) => d.pick, (d, b, e) => {
  const changed = S.breed !== d.pick; S.breed = d.pick; if (changed) { if (isLive(S.trial) && S.trial.status === "running") screenPart("liveCancel"); S.trial = newTrial(); } save(); return go("trial");
}, 120);
registerAction("mback", (d, b, e) => {
  S.match.step = Math.max(0, S.match.step - 1); return RENDER;
});
registerAction("mredo", (d, b, e) => {
  S.match.done = false; S.match.step = 0; return RENDER;
});
registerView("match", vMatch);

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("match", { done: () => S.match.done && !!S.breed, attrs: 'data-go="match"' });
