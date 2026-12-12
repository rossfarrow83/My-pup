/* The quick trial with an adult rescue dog (rescue flag, rescue course only). It is the puppy's quick trial
   (features/trial/quick.js and events.js) with an older dog's settings, and no change to the trial engine:
   - an adult dog needs the toilet less often than a puppy, and can usually last the night (RATES);
   - the two night events become a restless first evening and a noise in the night (rescue-trial-events.json);
   - three more decisions are about decompression and space: visitors on day 1, a dog hiding on day 2 and a worried
     dog on the lead on day 3.
   The live trial on the real clock is the puppy's (night toilet trips at set hours), so the rescue course offers the
   quick trial only for now; an adult-dog live trial is left to do (docs/rescue-track.md). */
import { onContent } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { EVENTS } from "../trial/events.js";
import { RATES } from "../trial/quick.js";
import { rescueMode } from "./track.js";

/* An adult dog's toilet need, per hour: awake, napping and at night (a game assumption, for reviewers to check). */
export const ADULT_RATES = { dayToilet: 9, napToilet: 5, nightToilet: 3 };
/* The extra decisions: when they come up and what each option does (wording: rescue-trial-events.json, by id). */
const EXTRA = [
  { id: "visitors", day: 1, hour: 18, opts: [
    { good: true, run: (tt) => { tt.m.rest = Math.min(100, tt.m.rest + 10); } },
    { good: false, run: (tt) => { tt.m.rest = Math.max(0, tt.m.rest - 30); tt.m.food = Math.max(0, tt.m.food - 20); } }] },
  { id: "hide", day: 2, hour: 8, opts: [
    { good: true, run: (tt) => { tt.m.company = Math.min(100, tt.m.company + 15); } },
    { good: false, run: (tt) => { tt.m.company = Math.max(0, tt.m.company - 20); } }] },
  { id: "lunge", day: 3, hour: 13, opts: [
    { good: true, run: () => {} },
    { good: false, run: (tt) => { tt.m.rest = Math.max(0, tt.m.rest - 15); } }] }
];

if (rescueMode) {
  Object.assign(RATES, ADULT_RATES);
  onContent("trial-events", (c) => {
    for (const r of EXTRA) {
      const x = c && c.items.find((w) => w.id === r.id); if (!x || EVENTS.some((e) => e.id === r.id)) continue;
      EVENTS.push({ id: r.id, day: r.day, hour: r.hour, title: x.title, text: () => x.text, opts: r.opts.map((o, i) => ({ label: x.options[i].label, good: o.good, run: o.run, res: x.options[i].result })) });
    }
  });
  /* Quick trial only: a live trial set up in the puppy course is not offered here. */
  onBeforeRender(() => { if (S.view === "trial" && S.trial.status === "idle" && S.liveSetup.mode === "live") S.liveSetup.mode = "quick"; }, 6);
  onAfterRender(() => {
    if (S.view !== "trial" || S.trial.status !== "idle") return;
    const live = document.querySelector('#view button[data-mode="live"]');
    if (live && !document.getElementById("rescue-live-later")) live.insertAdjacentHTML("afterend", `<p class="small" id="rescue-live-later">${t("rescue.trial.live_later")}</p>`);
    if (live) live.remove();
  }, 64);
}
