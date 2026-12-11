/* The household: who looks after the puppy, and who did what. */
import { RENDER, onInput, registerAction, registerClick } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { esc } from "../core/ui.js";
import { isLive, logLine } from "./trial/quick.js";

export const who = (i) => S.house.people[i] || (i === 0 ? "You" : "Person " + (i + 1));
export const shared = () => S.house.people.length > 1;
export function houseHtml() {
  const P = S.house.people;
  return `<div class="card"><h3>Who will look after the puppy?</h3><p class="small">Add everyone who will share the care. Whoever is on duty gets the credit, and the 3am wakings.</p>
    <div class="stack">${P.map((n, i) => `<div class="row"><input type="text" class="grow" data-carer="${i}" value="${esc(n)}" placeholder="${i === 0 ? "Your name" : "Their name"}" aria-label="Name of carer ${i + 1}" maxlength="20">${P.length > 1 ? `<button class="btn ghost" data-carerdel="${i}" aria-label="Remove carer ${i + 1}">Remove</button>` : ""}</div>`).join("")}</div>
    ${P.length < 4 ? `<button class="btn ghost" data-act="careradd">Add another person</button>` : ""}</div>`;
}
export function sharesHtml() {
  const t = S.trial; if (!shared()) return "";
  const rows = S.house.people.map((n, i) => Object.assign({ name: who(i) }, t.by[i] || { acts: 0, nights: 0, calls: 0 }));
  rows.forEach((r) => { r.all = r.acts + r.nights + r.calls; });
  const total = rows.reduce((s, r) => s + r.all, 0), top = rows.slice().sort((x, y) => y.all - x.all)[0];
  const share = total ? Math.round(100 * top.all / total) : 0;
  const msg = !total ? "" : share > 100 / rows.length + 20 ? esc(top.name) + " did " + share + "% of the work. Agree how you will share it before a real puppy arrives. " : "The work was shared fairly evenly. ";
  return `<div class="card"><h3>Who did what</h3><table><tr><td></td><td class="n">Care</td><td class="n">Nights</td><td class="n">Decisions</td></tr>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="n">${r.acts}</td><td class="n">${r.nights}</td><td class="n">${r.calls}</td></tr>`).join("")}</table><p class="small">${msg}${isLive(t) ? "In a live trial, “Who covers what” decides whose turn each moment is." : "Hand-over links pass the puppy between phones. The full version will sync live."}</p></div>`;
}
registerClick((d) => d.duty != null, (d, b, e) => {
  const i = +d.duty; if (i !== S.house.duty && S.house.people[i] != null) { S.house.duty = i; if (S.trial.status === "running") logLine("Hand-over. " + who(i) + (who(i) === "You" ? " are" : " is") + " now on duty."); } save(); return render();
}, 240);
registerClick((d) => d.carerdel != null, (d, b, e) => {
  const H = S.house, k = +d.carerdel, C = S.liveSetup.cover; if (H.people.length > 1) { H.people.splice(k, 1); H.duty = 0; for (const g in C) C[g] = C[g] === k ? 0 : C[g] > k ? C[g] - 1 : C[g]; } save(); return render();
}, 250);
registerAction("careradd", (d, b, e) => {
  if (S.house.people.length < 4) S.house.people.push(""); return RENDER;
});
onInput("[data-carer]", (el) => { const i = +el.dataset.carer; S.house.people[i] = el.value; save(); document.querySelectorAll(`select[data-cover] option[value="${i}"]`).forEach((o) => { o.textContent = who(i); }); });
