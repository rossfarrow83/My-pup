/* Entry point: loads every module, wires the shared event listeners and starts the app.
   A new feature is one more import line below (in its own slot, so parallel branches do not touch the same
   lines). Everything else it needs, it registers itself: see core/registry.js and docs/ARCHITECTURE.md. */
import { exposeDebug } from "./core/debug.js";
import { installEvents } from "./core/events.js";
import { VIEWS, runHooks } from "./core/registry.js";
import { go, render } from "./core/router.js";
import { S, initState, loadSaved, migrate, setS } from "./core/state.js";
import { cloudOn, cloudStart, joinInvite, loadHouse, setPendingInvite } from "./features/account.js";
import { setIncoming, unpackHand, validHand } from "./features/handover.js";
import { loadMedia } from "./features/learn/media.js";
import { LOCAL, loadLocal } from "./features/local.js";
import { liveResume } from "./features/trial/live.js";

import * as debug from "./core/debug.js";
import * as events from "./core/events.js";
import * as format from "./core/format.js";
import * as mark from "./core/mark.js";
import * as pace from "./core/pace.js";
import * as registry from "./core/registry.js";
import * as router from "./core/router.js";
import * as site from "./core/site.js";
import * as state from "./core/state.js";
import * as ui from "./core/ui.js";
import * as util from "./core/util.js";
import * as account from "./features/account.js";
import * as badges from "./features/badges.js";
import * as certificate from "./features/certificate.js";
import * as circles from "./features/circles.js";
import * as daily from "./features/daily.js";
import * as gamesAdvert from "./features/games/advert.js";
import * as gamesFood from "./features/games/food.js";
import * as gamesSit from "./features/games/sit.js";
import * as gamesWalk from "./features/games/walk.js";
import * as handover from "./features/handover.js";
import * as household from "./features/household.js";
import * as learnCards from "./features/learn/cards.js";
import * as learnLessons from "./features/learn/lessons.js";
import * as learnMedia from "./features/learn/media.js";
import * as learnPractice from "./features/learn/practice.js";
import * as learnReview from "./features/learn/review.js";
import * as learnTry from "./features/learn/try.js";
import * as local from "./features/local.js";
import * as match from "./features/match.js";
import * as me from "./features/me.js";
import * as onboarding from "./features/onboarding.js";
import * as places from "./features/places.js";
import * as progress from "./features/progress.js";
import * as puppyAccessories from "./features/puppy/accessories.js";
import * as puppyDrawing from "./features/puppy/drawing.js";
import * as puppyGrowth from "./features/puppy/growth.js";
import * as puppyRoom from "./features/puppy/room.js";
import * as puppyTricks from "./features/puppy/tricks.js";
import * as road from "./features/road.js";
import * as share from "./features/share.js";
import * as skills from "./features/skills.js";
import * as testHazards from "./features/test/hazards.js";
import * as testReading from "./features/test/reading.js";
import * as testTheory from "./features/test/theory.js";
import * as testView from "./features/test/view.js";
import * as trialEvents from "./features/trial/events.js";
import * as trialLiveView from "./features/trial/live-view.js";
import * as trialLive from "./features/trial/live.js";
import * as trialQuick from "./features/trial/quick.js";
import * as trialReminders from "./features/trial/reminders.js";
import * as trialView from "./features/trial/view.js";

function start(data) {
  const saved = data && data.v === 1 ? data : loadSaved();
  if (saved) setS(migrate(saved));
  let v = location.hash.slice(1); if (v === "home") v = "road";
  cloudStart();
  if (LOCAL === undefined) loadLocal();
  if (v.startsWith("invite=")) {
    setPendingInvite(decodeURIComponent(v.slice(7)).slice(0, 40)); S.view = cloudOn() ? "me" : "road";
    try { history.replaceState(null, "", "#" + S.view); } catch (e) { /* ignore */ }
    if (!cloudOn()) setPendingInvite("");
    else if (TRCloud.user()) joinInvite().then(loadHouse).then(render);
    render(); return;
  }
  if (v.startsWith("take=")) {
    S.view = "take"; setIncoming(undefined); render();
    unpackHand(v.slice(5)).then((d) => { setIncoming(validHand(d) ? d : null); }, () => { setIncoming(null); }).then(() => { if (S.view === "take") render(); });
    return;
  }
  /* New people (nothing saved) start with the first run, unless a link sent them somewhere else. */
  if (VIEWS[v] && v !== "take" && v !== "intro") S.view = v;
  else if (!saved && !S.onboard.done) S.view = "intro";
  if (S.view === "take") S.view = "road";
  liveResume();
  render();
  loadMedia();
}

/* Hosted web build only: install metadata and offline cache. Skipped in the Claude artifact preview (which blocks these files) and in the native app wrapper (which ships them locally). */
function installPwa() {
  const web = /^https?:$/.test(location.protocol) && !window.claude && !window.Capacitor && !/claude/i.test(location.hostname);
  if (!web) return;
  const link = (rel, href, extra) => { const l = document.createElement("link"); l.rel = rel; l.href = href; Object.assign(l, extra || {}); document.head.appendChild(l); };
  link("manifest", "manifest.webmanifest");
  link("apple-touch-icon", "icons/apple-touch-icon.png");
  link("icon", "icons/favicon-32.png", { type: "image/png" });
  if ("serviceWorker" in navigator) window.addEventListener("load", () => { navigator.serviceWorker.register("sw.js").catch(() => { /* offline cache is optional */ }); });
}

exposeDebug({ debug, events, format, mark, pace, registry, router, site, state, ui, util, account, badges, certificate, circles, daily, gamesAdvert, gamesFood, gamesSit, gamesWalk, handover, household, learnCards, learnLessons, learnMedia, learnPractice, learnReview, learnTry, local, match, me, onboarding, places, progress, puppyAccessories, puppyDrawing, puppyGrowth, puppyRoom, puppyTricks, road, share, skills, testHazards, testReading, testTheory, testView, trialEvents, trialLiveView, trialLive, trialQuick, trialReminders, trialView });
initState();
installEvents();
runHooks("boot");
window.addEventListener("hashchange", () => { let v = location.hash.slice(1); if (v.startsWith("take=")) return start(S); if (v.startsWith("invite=")) return start(S); if (v === "home") v = "road"; if (VIEWS[v] && v !== "take" && v !== "intro" && v !== S.view) go(v); });
installPwa();
if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => S);
if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start((window.claude && window.claude.hot && window.claude.hot.data) || {});
