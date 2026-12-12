/* Test part 2: spot the hazards in a room, against the clock. */
import { onContent, plain } from "../../core/content.js";
import { pace } from "../../core/pace.js";
import { RENDER, noteLearning, onAfterRender, registerAction, registerClick, registerRoadItem } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { t } from "../../core/i18n.js";
import { announce, fx } from "../../core/ui.js";
import { track } from "../../core/util.js";

export const OBJECTS = [];
onContent("hazards", (c) => { OBJECTS.push(...c.items.map(plain)); });
export let hzTimer = null;
export function endHz() {
  const hz = S.test.hz; clearInterval(hzTimer); hzTimer = null;
  for (const o of OBJECTS) if (hz.found.includes(o.id) || hz.wrong.includes(o.id) || o.hz) noteLearning("hz:" + o.id, hz.found.includes(o.id));
  hz.score = hz.found.length - hz.wrong.length; const was = hz.passed; hz.passed = hz.score >= 5; hz.status = "done"; track("test_hazard_done", { passed: !!hz.passed, score: hz.score });
  addXp(hz.found.length * 4 + (hz.passed && !was ? 50 : 0) + (hz.passed ? Math.round(Math.min(hz.left, 40) / 4) : 0));
  save(); render();
}
export function syncHz() {
  clearInterval(hzTimer); hzTimer = null;
  /* No time limit (left 0 from the start): no clock. Otherwise a screen reader hears the time at 30 and 10 seconds left. */
  if (S.view === "test" && S.test.hz.status === "run" && !S.test.hz.untimed) hzTimer = setInterval(() => { const hz = S.test.hz; hz.left--; const n = document.getElementById("hz-time"); if (n) n.textContent = hz.left + "s"; if (hz.left === 30 || hz.left === 10) announce(t("a11y.seconds_left", { count: hz.left })); if (hz.left <= 0) endHz(); }, 1000);
}
registerClick((d) => d.obj, (d, b, e) => {
  const hz = S.test.hz, o = OBJECTS.find((x) => x.id === d.obj); if (hz.found.includes(o.id) || hz.wrong.includes(o.id)) return; (o.hz ? hz.found : hz.wrong).push(o.id); fx(o.hz ? "good" : "bad"); if (hz.found.length === 6) return endHz(); save(); return render();
}, 330);
registerAction("hzstart", (d, b, e) => {
  S.test.hz = Object.assign(S.test.hz, { status: "run", found: [], wrong: [], left: pace().hz, untimed: !!pace().untimed }); return RENDER;
});
registerAction("hzend", (d, b, e) => {
  return endHz();
});
onAfterRender(syncHz, 31);

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("hz", { done: () => !!S.test.hz.passed, attrs: 'data-go="test"' });
