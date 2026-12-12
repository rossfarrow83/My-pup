/* Test part 3: reading your dog. Tap at the first warning sign. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { pace } from "../../core/pace.js";
import { RENDER, noteLearning, onAfterRender, registerAction, registerRoadItem } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";

export const CLIPS = [];
onContent("reading-clips", (c) => { CLIPS.push(...c.items.map((x) => { const o = plain(x); delete o.id; return o; })); RD_MAX = CLIPS.length * 5; });
export let RD_MAX = 0;
export const RD_PASS = 10, RD_MS = 2600;
export let rdTimer = null;
export function rdEnd(pick) {
  const rd = S.test.rd, clip = CLIPS[rd.clip]; clearTimeout(rdTimer); rdTimer = null;
  const base = pick == null ? 0 : Math.max(1, 5 - (pick - clip.first));
  rd.picks[rd.clip] = pick; rd.scores[rd.clip] = Math.max(0, base - rd.early); rd.status = "review"; noteLearning("rd:" + rd.clip, rd.scores[rd.clip] >= 4);
  save(); render(); $("#view").scrollTop = 0;
}
export function rdStep() {
  const rd = S.test.rd, clip = CLIPS[rd.clip];
  if (rd.status !== "run") return;
  if (rd.frame < clip.first) { rd.early++; const n = $("#rd-msg"); if (n) n.textContent = t("test.reading.too_early_nothing_has_happened"); save(); return; }
  rdEnd(rd.frame);
}
export function rdTick() {
  const rd = S.test.rd, clip = CLIPS[rd.clip]; rd.frame++;
  if (rd.frame >= clip.frames.length - 1) return rdEnd(null);
  const fr = clip.frames[rd.frame], face = $("#rd-face"), cap = $("#rd-cap");
  if (face) face.innerHTML = puppy(pupDog(), fr.f);
  if (cap) cap.textContent = fr.c;
  save(); syncRd();
}
export function syncRd() {
  clearTimeout(rdTimer); rdTimer = null;
  if (S.view === "test" && S.test.rd.status === "run" && !pace().untimed) rdTimer = setTimeout(rdTick, RD_MS * pace().m);
}
export function rdNext() {
  const rd = S.test.rd;
  if (rd.clip + 1 < CLIPS.length) { rd.clip++; rd.frame = 0; rd.early = 0; rd.status = "run"; return; }
  rd.score = rd.scores.reduce((s, n) => s + n, 0); const was = rd.passed; rd.passed = rd.score >= RD_PASS; rd.status = "done"; track("test_reading_done", { passed: !!rd.passed, score: rd.score });
  addXp(rd.score * 3 + (rd.passed && !was ? 50 : 0));
}
registerAction("rdstart", (d, b, e) => {
  S.test.rd = Object.assign(S.test.rd, { status: "run", clip: 0, frame: 0, early: 0, picks: [], scores: [] }); return RENDER;
}, { top: true });
registerAction("rdstep", (d, b, e) => {
  return rdStep();
});
/* No time limit: the scene moves on only when asked. */
registerAction("rdframe", (d, b, e) => {
  if (S.test.rd.status === "run") rdTick();
});
registerAction("rdnext", (d, b, e) => {
  rdNext(); return RENDER;
}, { top: true });
onAfterRender(syncRd, 32);

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("rd", { done: () => !!S.test.rd.passed, attrs: 'data-go="test"' });
