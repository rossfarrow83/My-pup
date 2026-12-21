/* What the always-loaded modules need from the course's screens, which load after the Road (main.js, the later(...)
   lines marked { screen: true }; docs/ARCHITECTURE.md, "Screens after the Road"): the Road, the top bar, badges and
   the breed matcher read these, so they live here and the screens' modules import them from here (and export them
   again under their old names, for the flag-gated modules and window.TR). Pure reads of the saved progress only. */
import { registerRoadItem, registerViewTab } from "../core/registry.js";
import { S } from "../core/state.js";

/* A trial on the real clock (features/trial/live.js). */
export const isLive = (t) => t.mode === "live" && !!t.live;
/* All three parts of the test passed (features/test/view.js), and with the trial done the P-plate (features/certificate.js). */
export const allPassed = () => S.test.mc.passed && S.test.hz.passed && S.test.rd.passed;
export const certReady = () => allPassed() && S.trial.status === "done";
/* Reps in the sit game (features/games/sit.js; the "Steady sitter" badge counts them). */
export const TR_REPS = 3;

/* The screens' tick-boxes on the road (titles: content/en/road.json roadItems): registered here, because the Road
   builds its stops at boot (features/road.js), before the screens' modules have loaded. */
registerRoadItem("trial", { done: () => !!S.road.trialDone, attrs: 'data-go="trial"' });
registerRoadItem("cert", { done: () => certReady(), attrs: 'data-go="pass"' });
registerRoadItem("hz", { done: () => !!S.test.hz.passed, attrs: 'data-go="test"' });
registerRoadItem("rd", { done: () => !!S.test.rd.passed, attrs: 'data-go="test"' });
registerRoadItem("ad", { done: () => !!S.ad.done, attrs: 'data-lesson="ad"' });
registerRoadItem("snack", { done: () => !!S.snack.done, attrs: 'data-lesson="snack"' });
registerRoadItem("sit", { done: () => S.best.sit >= 0, attrs: 'data-act="gamesit"' });
registerRoadItem("walk", { done: () => S.best.walk >= 0, attrs: 'data-act="gamewalk"' });

/* The tabs of the screens' views, known before they load (the tab bar and the loading state while they do). */
registerViewTab("trial", "trial");
registerViewTab("take", "trial");
registerViewTab("learn", "learn");
registerViewTab("me", "me");
registerViewTab("test", () => (S.prac.on ? "learn" : "road"));
