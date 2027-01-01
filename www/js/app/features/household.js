/* The household: who looks after the puppy (or the kitten, features/cats/trial.js), and who did what. */
import { t } from "../core/i18n.js";
import { RENDER, onInput, registerAction, registerClick, registerMeCard } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { esc, meHead } from "../core/ui.js";
import { isLive, logLine } from "./trial/quick.js";
import { shared } from "./screens-ext.js";
export { shared };
registerMeCard("house-card", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const who = (i) => S.house.people[i] || (i === 0 ? t("household.you") : t("household.person", { v1: i + 1 }));
/* True when person i is shown as "You" (the first person, with no name given): sentences about them use "you". */
export const isYou = (i) => who(i) === t("household.you");
/* where: "me" on the Me screen (its card heading follows Me's, core/ui.js meHead); the trial set-up keeps its h3. */
export function houseHtml(where) {
  const P = S.house.people;
  return `<div class="card" id="house-card">${where === "me" ? meHead(t("household.who_will_look_after_the")) : `<h3>${t("household.who_will_look_after_the")}</h3>`}<p class="small">${t("household.add_everyone_who_will_share")}</p>
    <div class="stack">${P.map((n, i) => `<div class="row"><input type="text" class="grow" data-carer="${i}" value="${esc(n)}" placeholder="${i === 0 ? t("household.your_name") : t("household.their_name")}" aria-label="${t("household.name_of_carer", { v1: i + 1 })}" maxlength="20">${P.length > 1 ? `<button class="btn ghost" data-carerdel="${i}" aria-label="${t("household.remove_carer", { v1: i + 1 })}">${t("household.remove")}</button>` : ""}</div>`).join("")}</div>
    ${P.length < 4 ? `<button class="btn ghost" data-act="careradd">${t("household.add_another_person")}</button>` : ""}</div>`;
}
/* Who did what in a finished trial (tt: the puppy's by default; the kitten trial passes its own, and its own note). */
export function sharesHtml(tt = S.trial, note) {
  if (!shared()) return "";
  const rows = S.house.people.map((n, i) => Object.assign({ name: who(i), acts: 0, nights: 0, calls: 0 }, (tt.by || {})[i]));
  rows.forEach((r) => { r.all = r.acts + r.nights + r.calls; });
  const total = rows.reduce((s, r) => s + r.all, 0), top = rows.slice().sort((x, y) => y.all - x.all)[0];
  const share = total ? Math.round(100 * top.all / total) : 0;
  const msg = !total ? "" : share > 100 / rows.length + 20 ? t("household.did_of_the_work_agree", { name: esc(top.name), share }) : t("household.the_work_was_shared_fairly");
  return `<div class="card"><h3>${t("household.who_did_what")}</h3><table><tr><td></td><td class="n">${t("household.care")}</td><td class="n">${t("household.nights")}</td><td class="n">${t("household.decisions")}</td></tr>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="n">${r.acts}</td><td class="n">${r.nights}</td><td class="n">${r.calls}</td></tr>`).join("")}</table><p class="small">${msg}${note != null ? note : isLive(tt) ? t("household.in_a_live_trial_who") : t("household.hand_over_links_pass_the")}</p></div>`;
}
/* Where a change of duty is written when the puppy trial is not running (the kitten trial sets this). */
export const dutyExt = { log: null };
registerClick((d) => d.duty != null, (d, b, e) => {
  const i = +d.duty; if (i !== S.house.duty && S.house.people[i] != null) { S.house.duty = i; const msg = isYou(i) ? t("household.hand_over_you_are_on_duty") : t("household.hand_over_now_on_duty", { i: who(i) }); if (S.trial.status === "running") logLine(msg); else if (dutyExt.log) dutyExt.log(msg); } save(); return render();
}, 240);
registerClick((d) => d.carerdel != null, (d, b, e) => {
  const H = S.house, k = +d.carerdel, C = S.liveSetup.cover; if (H.people.length > 1) { H.people.splice(k, 1); H.duty = 0; for (const g in C) C[g] = C[g] === k ? 0 : C[g] > k ? C[g] - 1 : C[g]; } save(); return render();
}, 250);
registerAction("careradd", (d, b, e) => {
  if (S.house.people.length < 4) S.house.people.push(""); return RENDER;
});
onInput("[data-carer]", (el) => { const i = +el.dataset.carer; S.house.people[i] = el.value; save(); document.querySelectorAll(`select[data-cover] option[value="${i}"], select[data-kcover] option[value="${i}"]`).forEach((o) => { o.textContent = who(i); }); });
