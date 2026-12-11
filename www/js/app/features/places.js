/* Where you live: the 20 places, their rules and handover steps. */
import { onContent } from "../core/content.js";
import { RENDER, onChange, registerAction, registerClick, registerRoadItem } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";

/* Where you live. Rules come from the research notes: "checked" = found on an official or primary source; "to check" = secondary or not yet verified.
   Law questions are UK-based for now; non-UK users see that stated. Ids "eng" and "sco" are kept from earlier saved progress. */
export const JURIS = [];
export const GEN_STEPS = [];
onContent("places", (c) => {
  GEN_STEPS.push(...c.general.map((x) => [x.id, x.text]));
  for (const p of c.items) {
    const j = { id: p.id, name: p.name, region: p.region, uk: p.uk, rules: p.rules.map((r) => [r.text, r.checked]) };
    if (p.steps) j.steps = p.steps.map((s) => [s.id, s.text]);
    if (p.stepsNote) j.stepsNote = p.stepsNote;
    JURIS.push(j);
  }
});
export const jur = () => JURIS.find((j) => j.id === S.nation) || JURIS[0];
export function placeHtml() {
  const J = jur();
  return `<div class="card"><label for="juris"><h3>Where do you live?</h3></label><select id="juris" class="sel">${[...new Set(JURIS.map((j) => j.region))].map((r) => `<optgroup label="${esc(r)}">${JURIS.filter((j) => j.region === r).map((j) => `<option value="${j.id}" ${j.id === S.nation ? "selected" : ""}>${esc(j.name)}</option>`).join("")}</optgroup>`).join("")}</select>
    <p class="small">The rules for ${esc(J.name)} are below and on the Learn tab${J.steps ? ", and its handover steps are on your record" : ""}. ${J.uk ? "" : "Law questions in the test are UK-based for now."}</p>
    ${S.road.place ? "" : `<button class="btn" data-act="place">This is where I live</button>`}
    <ul class="rules">${J.rules.map(([t, ok]) => `<li><span class="chip ${ok ? "good" : ""}">${ok ? "Checked" : "To check"}</span> ${esc(t)}</li>`).join("")}</ul></div>`;
}
registerClick((d) => d.nation, (d, b, e) => {
  if (S.nation !== d.nation) { S.nation = d.nation; if (S.test.mc.status === "run") S.test.mc.status = "idle"; S.prac.cur = null; } save(); return render();
}, 230);
registerAction("place", (d, b, e) => {
  S.road.place = true; return RENDER;
});
onChange("#juris", (tg) => {
  S.nation = tg.value; S.road.place = true; if (S.test.mc.status === "run") S.test.mc.status = "idle"; S.prac.cur = null;
  save(); render(); const el = $("#juris"); if (el) el.focus();
});

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("place", { done: () => !!S.road.place, attrs: 'data-stop="7"' });
