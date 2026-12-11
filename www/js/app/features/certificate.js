/* Your prepared buyer record (the Pass screen) and the handover checklist. */
import { money } from "../core/format.js";
import { onInput, registerAction, registerClick, registerRoadItem, registerView } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { certOnline } from "./account.js";
import { shared, who } from "./household.js";
import { lessonsDone } from "./learn/lessons.js";
import { QUESTIONS, breed } from "./match.js";
import { GEN_STEPS, jur } from "./places.js";
import { RD_MAX } from "./test/reading.js";
import { allPassed } from "./test/view.js";
import { isLive, trialTotals } from "./trial/quick.js";

export const certReady = () => allPassed() && S.trial.status === "done";
export function vPass() {
  const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd, t = S.trial, a = S.match.a, b = breed(), J = jur();
  const ready = allPassed() && t.status === "done";
  const need = [["Choose a breed", !!b, "match"], ["Finish the trial", t.status === "done", "trial"], ["Pass the theory questions", mc.passed, "test"], ["Pass spot the hazards", hz.passed, "test"], ["Pass reading your dog", rd.passed, "test"]];
  if (ready && !S.code) { S.code = "TR-" + Math.random().toString(36).slice(2, 6).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(); S.passDate = Date.now(); save(); }
  const { spent, care } = trialTotals();
  const prof = S.match.done ? `<dt>Alone on weekdays</dt><dd>${QUESTIONS[0].opts[a.alone]}</dd><dt>Daily exercise</dt><dd>${QUESTIONS[1].opts[a.ex]}</dd><dt>Home</dt><dd>${QUESTIONS[2].opts[a.home]}</dd><dt>Monthly budget</dt><dd>${QUESTIONS[4].opts[a.budget]}</dd><dt>Experience</dt><dd>${a.exp ? "Has had a dog before" : "First dog"}</dd>` : `<dt>Buyer profile</dt><dd>Answer the breed questions to fill this in</dd>`;
  const date = new Date(S.passDate || Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const allSteps = GEN_STEPS.map(([k, l]) => ["g:" + k, l]).concat((J.steps || []).map(([k, l]) => [J.id + ":" + k, l]));
  const ticks = allSteps.filter(([k]) => S.jsteps[k]).length;
  const stepBtn = ([k, l]) => `<button class="btn opt ${S.jsteps[k] ? "sel" : ""}" data-jstep="${k}" role="checkbox" aria-checked="${!!S.jsteps[k]}">${S.jsteps[k] ? "✓ " : ""}${esc(l)}</button>`;
  const stepsCard = `<div class="card"><h3>Before the puppy comes home</h3><p class="small">Tick these off as you go. They appear on your record.</p><div class="stack">${GEN_STEPS.map(([k, l]) => stepBtn(["g:" + k, l])).join("")}</div>${J.steps ? `<h3>${esc(J.name)} steps</h3><p class="small">${esc(J.stepsNote || "")}</p><div class="stack">${J.steps.map(([k, l]) => stepBtn([J.id + ":" + k, l])).join("")}</div>` : ""}</div>`;
  return `<h2>${ready ? "You passed" : "Your certificate"}</h2>
    ${ready ? "" : `<div class="card"><h3>Still to do</h3><div class="stack">${need.map((n) => `<div class="row"><span class="grow">${n[0]}</span>${n[1] ? `<span class="chip good">Done</span>` : `<button class="btn ghost" data-go="${n[2]}">Go</button>`}</div>`).join("")}</div></div>`}
    <div><label for="owner-name">Name on the certificate</label><input type="text" id="owner-name" value="${esc(S.name)}" placeholder="Your name" autocomplete="name" maxlength="40"></div>
    <div class="cert">${ready ? "" : `<span class="sample">SAMPLE</span>`}<div class="row"><div class="plate big ${ready ? "p" : ""}">${ready ? "P" : "L"}</div><div class="grow"><h2>Prepared buyer record</h2><p class="small">Trial Run, prototype syllabus v0.3, ${esc(J.name)}${J.region !== J.name && J.region !== "Other" ? ", " + esc(J.region) : ""}</p></div></div>
      <p><b id="cert-name">${esc(S.name || "Your name")}</b> passed the Trial Run knowledge test on ${date}.</p>
      <dl><dt>Breed studied</dt><dd>${b ? esc(b.name) : "Not chosen"}</dd><dt>Theory questions</dt><dd>${mc.status === "done" ? mc.score + " of " + mc.total : "Not taken"}</dd><dt>Spot the hazards</dt><dd>${hz.status === "done" ? hz.found.length + " of 6 found" : "Not taken"}</dd><dt>Reading your dog</dt><dd>${rd.status === "done" ? rd.score + " of " + RD_MAX : "Not taken"}</dd><dt>Lessons completed</dt><dd>${lessonsDone()} of 12</dd><dt>Puppy trial</dt><dd>${t.status === "done" ? "Needs met " + care + "% of waking hours; " + money(spent) + " simulated spend" + (isLive(t) ? "; live trial over " + t.live.days + " real days, " + t.live.moments.filter((x) => x.st === "done").length + " of " + t.live.moments.filter((x) => x.st !== "due").length + " moments on time" : "") : "Not finished"}</dd>${shared() ? `<dt>Household</dt><dd>${S.house.people.map((n, i) => esc(who(i))).join(", ")}</dd>` : ""}${prof}<dt>Handover steps</dt><dd>${ticks} of ${allSteps.length} ticked</dd><dt>Check code</dt><dd>${ready ? S.code : "Issued when you pass"}</dd></dl>
      <p class="small">This records knowledge and completed preparation. It is not proof of suitability and not an official licence. The buyer profile is self-declared.</p></div>
    ${ready ? `<button class="btn" data-act="copy">Copy a message for a breeder or rescue</button><p class="small" id="copy-status" aria-live="polite"></p>` : ""}${certOnline(ready)}${stepsCard}`;
}
registerClick((d) => d.jstep, (d, b, e) => {
  S.jsteps[d.jstep] = !S.jsteps[d.jstep]; save(); return render();
}, 220);
registerAction("copy", (d, b, e) => {
  {
      const b2 = breed(), msg = "I am preparing to get a " + (b2 ? b2.name : "dog") + ". I have passed the Trial Run knowledge test, finished " + lessonsDone() + " of its 12 lessons and run a " + (isLive(S.trial) ? (S.trial.live.days === 7 ? "seven" : "three") + "-day live" : "three-day") + " puppy trial (check code " + S.code + "). Happy to share my buyer profile and answer any questions.";
      const st = $("#copy-status");
      try { navigator.clipboard.writeText(msg).then(() => { st.textContent = "Copied. Paste it into your first message to the seller."; }, () => { st.textContent = msg; }); } catch (err) { st.textContent = msg; }
      return;
    }
});
registerView("pass", vPass);
onInput("#owner-name", (el) => { S.name = el.value; const n = $("#cert-name"); if (n) n.textContent = S.name || "Your name"; save(); });

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("cert", { done: () => certReady(), attrs: 'data-go="pass"' });
