/* Test part 2: spot the hazards in a room, against the clock. */
import { pace } from "../../core/pace.js";
import { RENDER, onAfterRender, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { fx } from "../../core/ui.js";
import { track } from "../../core/util.js";

export const OBJECTS = [
  { id: "lead", label: "Lead on a hook", hz: false, x: 3, y: 4, why: "Out of reach and ready to use." },
  { id: "pills", label: "Painkillers, low shelf", hz: true, x: 35.5, y: 6, why: "Human painkillers can poison a dog." },
  { id: "door", label: "Front door open", hz: true, x: 68, y: 4, why: "A puppy can be on the road in seconds." },
  { id: "choc", label: "Chocolate bar", hz: true, x: 3, y: 29, why: "Chocolate is toxic to dogs." },
  { id: "carrot", label: "Carrot sticks", hz: false, x: 35.5, y: 31, why: "A safe snack." },
  { id: "grapes", label: "Bowl of grapes", hz: true, x: 68, y: 29, why: "Grapes and raisins are toxic to dogs." },
  { id: "cable", label: "Charger cable on floor", hz: true, x: 3, y: 54, why: "Chewing a live cable can burn or shock." },
  { id: "bed", label: "Dog bed", hz: false, x: 35.5, y: 56, why: "A place to settle." },
  { id: "gum", label: "Sugar-free gum, bag open", hz: true, x: 68, y: 54, why: "It may contain xylitol, which is toxic to dogs." },
  { id: "water", label: "Water bowl", hz: false, x: 3, y: 80, why: "Fresh water should always be down." },
  { id: "toy", label: "Chew toy", hz: false, x: 35.5, y: 80, why: "Something the puppy is allowed to chew." }
];
export let hzTimer = null;
export function endHz() {
  const hz = S.test.hz; clearInterval(hzTimer); hzTimer = null;
  hz.score = hz.found.length - hz.wrong.length; const was = hz.passed; hz.passed = hz.score >= 5; hz.status = "done"; track("test_hazard_done", { passed: !!hz.passed, score: hz.score });
  addXp(hz.found.length * 4 + (hz.passed && !was ? 50 : 0) + (hz.passed ? Math.round(Math.min(hz.left, 40) / 4) : 0));
  save(); render();
}
export function syncHz() {
  clearInterval(hzTimer); hzTimer = null;
  if (S.view === "test" && S.test.hz.status === "run") hzTimer = setInterval(() => { const hz = S.test.hz; hz.left--; const n = document.getElementById("hz-time"); if (n) n.textContent = hz.left + "s"; if (hz.left <= 0) endHz(); }, 1000);
}
registerClick((d) => d.obj, (d, b, e) => {
  const hz = S.test.hz, o = OBJECTS.find((x) => x.id === d.obj); if (hz.found.includes(o.id) || hz.wrong.includes(o.id)) return; (o.hz ? hz.found : hz.wrong).push(o.id); fx(o.hz ? "good" : "bad"); if (hz.found.length === 6) return endHz(); save(); return render();
}, 330);
registerAction("hzstart", (d, b, e) => {
  S.test.hz = Object.assign(S.test.hz, { status: "run", found: [], wrong: [], left: pace().hz }); return RENDER;
});
registerAction("hzend", (d, b, e) => {
  return endHz();
});
onAfterRender(syncHz, 31);
