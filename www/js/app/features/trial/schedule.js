/* The live trial's routine and its wording (content/en/live-schedule.json): the parts of the day a person can cover
   and the moments. Kept out of features/trial/live.js (which re-exports them), one of the course's screens, so that live
   households (features/live/sync.js) can name them before the screens load (docs/code-notes.md). */
import { onContent } from "../../core/content.js";

export const COVER = [];
/* The routine: kind, part of the day, time (from the end of quiet hours Q.to or their start Q.from) and window in minutes.
   The wording of each moment is in content/en/live-schedule.json. */
const MOMENT_RULES = [
  { k: "wake", kind: "toilet", g: "morning", at: (Q) => [Q.to, 0], win: 20 },
  { k: "breakfast", kind: "meal", g: "morning", at: (Q) => [Q.to, 30], win: 30 },
  { k: "afterbreakfast", kind: "toilet", g: "morning", at: (Q) => [Q.to + 1, 0], win: 20 },
  { k: "train1", kind: "train", g: "day", at: () => [10, 30], win: 30 },
  { k: "lunch", kind: "meal", g: "day", at: () => [12, 0], win: 30 },
  { k: "afterlunch", kind: "toilet", g: "day", at: () => [12, 30], win: 20 },
  { k: "walk", kind: "walk", g: "day", at: () => [15, 0], win: 30 },
  { k: "dinner", kind: "meal", g: "evening", at: () => [17, 0], win: 30 },
  { k: "afterdinner", kind: "toilet", g: "evening", at: () => [17, 30], win: 20 },
  { k: "train2", kind: "train", g: "evening", at: () => [19, 0], win: 30 },
  { k: "bed", kind: "toilet", g: "evening", at: (Q) => [(Q.from || 24) - 1, 30], win: 20 },
  { k: "night", kind: "night", g: "night", at: null, win: 20 }
];
export const MOMENTS = [];
onContent("live-schedule", (c) => {
  COVER.push(...c.cover.map((x) => [x.id, x.name, x.what]));
  for (const r of MOMENT_RULES) { const x = c.items.find((w) => w.id === r.k); MOMENTS.push(Object.assign({}, r, { label: x.label, what: x.what, btn: x.button })); }
});
export const mdef = (x) => MOMENTS.find((M) => M.k === x.k) || MOMENTS[0];
