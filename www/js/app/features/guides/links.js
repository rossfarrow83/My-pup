/* Links from the topic guides into a lesson (guideLinks flag, off by default; docs/seo.md, "Topic guides").
   The guides in www/guides/ (scripts/seo-pages.mjs) are static pages: with the flag on in config.js they link to
   #lesson=N (a lesson, 1 to 12) or #lesson=ad / #lesson=snack (the two exercises), and this opens it, exactly as the
   lesson's Start button on the Learn screen does; with the flag off they link to #learn and this is never fetched.
   Anything else after #lesson= opens the Learn screen. A lesson behind the pass still shows the paywall
   (features/payments reads what is on screen, gateOfView, as for any deep link). No statistics, nothing stored. */
import { registerLinkRoute } from "../../core/registry.js";
import { setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";

/* "5" -> 5, "ad" and "snack" as they are, anything else -> null (the Learn screen's list). */
export function lessonOf(v) {
  const s = String(v == null ? "" : v).trim();
  if (/^(?:[1-9]|1[0-2])$/.test(s)) return +s;
  return s === "ad" || s === "snack" ? s : null;
}

registerLinkRoute("lesson", (v) => {
  const open = lessonOf(v);
  if (open === "snack") S.snack.order = null;
  S.learn = Object.assign(S.learn, { open, card: 0, qi: 0, picked: null });
  S.prac.on = false; S.view = "learn";
  save(); setHash("learn");
});
