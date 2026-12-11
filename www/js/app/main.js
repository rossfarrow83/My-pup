/* Entry point: loads every module, wires the shared event listeners and starts the app.
   A new feature is one more import line below (in its own slot, so parallel branches do not touch the same
   lines). Everything else it needs, it registers itself: see core/registry.js and docs/ARCHITECTURE.md. */
import { loadContent } from "./core/content.js";
import { exposeDebug } from "./core/debug.js";
import { installEvents } from "./core/events.js";
import { VIEWS, runHooks, runLinkRoute } from "./core/registry.js";
import { go, render } from "./core/router.js";
import { S, initState, loadSaved, migrate, setS } from "./core/state.js";
import { cloudOn, cloudStart, joinInvite, loadHouse, setPendingInvite } from "./features/account.js";
import { setIncoming, unpackHand, validHand } from "./features/handover.js";
import { loadMedia } from "./features/learn/media.js";
import { LOCAL, loadLocal } from "./features/local.js";
import { liveResume } from "./features/trial/live.js";

/* Every module, loaded in this order, and collected in M for the window.TR debug namespace (core/debug.js).
   One line per module: a new feature adds one line in the slots further down. */
const M = {};

import * as brand from "./core/brand.js"; M.brand = brand;
import * as content from "./core/content.js"; M.content = content;
import * as debug from "./core/debug.js"; M.debug = debug;
import * as events from "./core/events.js"; M.events = events;
import * as flags from "./core/flags.js"; M.flags = flags;
import * as format from "./core/format.js"; M.format = format;
import * as i18n from "./core/i18n.js"; M.i18n = i18n;
import * as mark from "./core/mark.js"; M.mark = mark;
import * as pace from "./core/pace.js"; M.pace = pace;
import * as registry from "./core/registry.js"; M.registry = registry;
import * as router from "./core/router.js"; M.router = router;
import * as site from "./core/site.js"; M.site = site;
import * as state from "./core/state.js"; M.state = state;
import * as ui from "./core/ui.js"; M.ui = ui;
import * as util from "./core/util.js"; M.util = util;

import * as account from "./features/account.js"; M.account = account;
import * as badges from "./features/badges.js"; M.badges = badges;
import * as certificate from "./features/certificate.js"; M.certificate = certificate;
import * as circles from "./features/circles.js"; M.circles = circles;
import * as daily from "./features/daily.js"; M.daily = daily;
import * as gamesAdvert from "./features/games/advert.js"; M.gamesAdvert = gamesAdvert;
import * as gamesFood from "./features/games/food.js"; M.gamesFood = gamesFood;
import * as gamesSit from "./features/games/sit.js"; M.gamesSit = gamesSit;
import * as gamesWalk from "./features/games/walk.js"; M.gamesWalk = gamesWalk;
import * as handover from "./features/handover.js"; M.handover = handover;
import * as language from "./features/language.js"; M.language = language;
import * as household from "./features/household.js"; M.household = household;
import * as learnCards from "./features/learn/cards.js"; M.learnCards = learnCards;
import * as learnLessons from "./features/learn/lessons.js"; M.learnLessons = learnLessons;
import * as learnMedia from "./features/learn/media.js"; M.learnMedia = learnMedia;
import * as learnPractice from "./features/learn/practice.js"; M.learnPractice = learnPractice;
import * as learnReview from "./features/learn/review.js"; M.learnReview = learnReview;
import * as learnTry from "./features/learn/try.js"; M.learnTry = learnTry;
import * as local from "./features/local.js"; M.local = local;
import * as match from "./features/match.js"; M.match = match;
import * as me from "./features/me.js"; M.me = me;
import * as onboarding from "./features/onboarding.js"; M.onboarding = onboarding;
import * as places from "./features/places.js"; M.places = places;
import * as progress from "./features/progress.js"; M.progress = progress;
import * as puppyAccessories from "./features/puppy/accessories.js"; M.puppyAccessories = puppyAccessories;
import * as puppyDrawing from "./features/puppy/drawing.js"; M.puppyDrawing = puppyDrawing;
import * as puppyGrowth from "./features/puppy/growth.js"; M.puppyGrowth = puppyGrowth;
import * as puppyRoom from "./features/puppy/room.js"; M.puppyRoom = puppyRoom;
import * as puppyTricks from "./features/puppy/tricks.js"; M.puppyTricks = puppyTricks;
import * as road from "./features/road.js"; M.road = road;
import * as share from "./features/share.js"; M.share = share;
import * as skills from "./features/skills.js"; M.skills = skills;
import * as testHazards from "./features/test/hazards.js"; M.testHazards = testHazards;
import * as testReading from "./features/test/reading.js"; M.testReading = testReading;
import * as testTheory from "./features/test/theory.js"; M.testTheory = testTheory;
import * as testView from "./features/test/view.js"; M.testView = testView;
import * as trialEvents from "./features/trial/events.js"; M.trialEvents = trialEvents;
import * as trialLiveView from "./features/trial/live-view.js"; M.trialLiveView = trialLiveView;
import * as trialLive from "./features/trial/live.js"; M.trialLive = trialLive;
import * as trialQuick from "./features/trial/quick.js"; M.trialQuick = trialQuick;
import * as trialReminders from "./features/trial/reminders.js"; M.trialReminders = trialReminders;
import * as trialView from "./features/trial/view.js"; M.trialView = trialView;

/* ---------- Slots for upcoming workstreams ----------
   Each workstream adds its own import lines under its own heading, so parallel branches do not edit the same
   lines. Keep a blank line either side of each group. See docs/ARCHITECTURE.md, "Parallel work". */

/* payments */
import * as paymentsAccess from "./features/payments/access.js"; M.paymentsAccess = paymentsAccess;
import * as paymentsEntitlements from "./features/payments/entitlements.js"; M.paymentsEntitlements = paymentsEntitlements;
import * as paymentsPrices from "./features/payments/prices.js"; M.paymentsPrices = paymentsPrices;
import * as paymentsStore from "./features/payments/store.js"; M.paymentsStore = paymentsStore;
import * as paymentsWeb from "./features/payments/web.js"; M.paymentsWeb = paymentsWeb;
import * as paymentsPaywall from "./features/payments/paywall.js"; M.paymentsPaywall = paymentsPaywall;

/* partner portal */
import * as partnersInvite from "./features/partners/invite.js"; M.partnersInvite = partnersInvite;
import * as partnersProgress from "./features/partners/progress.js"; M.partnersProgress = partnersProgress;

/* content review */
import * as reviewMode from "./features/review-mode.js"; M.reviewMode = reviewMode;

/* locales (German, Welsh) */

/* cats */
import * as catsSpecies from "./features/cats/species.js"; M.catsSpecies = catsSpecies;
import * as catsDrawing from "./features/cats/drawing.js"; M.catsDrawing = catsDrawing;
import * as catsTrial from "./features/cats/trial.js"; M.catsTrial = catsTrial;
import * as catsRoom from "./features/cats/room.js"; M.catsRoom = catsRoom;
import * as catsGames from "./features/cats/games.js"; M.catsGames = catsGames;
import * as catsCert from "./features/cats/cert.js"; M.catsCert = catsCert;
import * as catsReminders from "./features/cats/reminders.js"; M.catsReminders = catsReminders;

/* realtime households */
import * as liveSync from "./features/live/sync.js"; M.liveSync = liveSync;
import * as livePush from "./features/live/push.js"; M.livePush = livePush;
import * as livePanel from "./features/live/panel.js"; M.livePanel = livePanel;

/* moderation and admin */

/* analytics (usage statistics with consent; docs/analytics.md) */
import * as analyticsCatalogue from "./features/analytics/catalogue.js"; M.analyticsCatalogue = analyticsCatalogue;
import * as analytics from "./features/analytics/index.js"; M.analytics = analytics;

/* insurer hand-off */
import * as insurer from "./features/insurer.js"; M.insurer = insurer;

/* realistic simulation (sim2): loaded only with the flag on for a puppy (features/simui/load.js, then simui/all.js) */
import * as simuiLoad from "./features/simui/load.js"; M.simuiLoad = simuiLoad;

/* emails */
import * as emails from "./features/emails.js"; M.emails = emails;

/* accessibility */
import * as a11y from "./features/a11y.js"; M.a11y = a11y;

/* server-side marking of the theory questions (serverMarking flag; supabase/migrations/0017_server_marking.sql) */
import * as testMarking from "./features/test/marking.js"; M.testMarking = testMarking;

/* store readiness */
import * as storeAi from "./features/store/ai.js"; M.storeAi = storeAi;
import * as storeReview from "./features/store/review.js"; M.storeReview = storeReview;
import * as storeNative from "./features/store/native.js"; M.storeNative = storeNative;
import * as storeLinks from "./features/store/links.js"; M.storeLinks = storeLinks;

/* backer rewards (Kickstarter; docs/backers.md) */
import * as backers from "./features/backers.js"; M.backers = backers;
/* pilot kit (feedback, pilot invite codes; docs/pilot.md) */
import * as pilotStore from "./features/pilot/store.js"; M.pilotStore = pilotStore;
import * as pilotFeedback from "./features/pilot/feedback.js"; M.pilotFeedback = pilotFeedback;
import * as pilotCohort from "./features/pilot/cohort.js"; M.pilotCohort = pilotCohort;
/* privacy: download my data; names kept out of error reports (docs/security-review.md) */
import * as privacy from "./features/privacy.js"; M.privacy = privacy;


function start(data) {
  const saved = data && data.v === 1 ? data : loadSaved();
  if (saved) setS(migrate(saved));
  let v = location.hash.slice(1); if (v === "home") v = "road";
  cloudStart();
  if (LOCAL === undefined) loadLocal();
  if (runLinkRoute(v)) { liveResume(); render(); loadMedia(); return; }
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

exposeDebug(M);
/* Start-up: content first (core/content.js), then state, events and every feature's boot hook, then the first
   render. window.TR.ready turns true once the app is on screen (the browser tests wait for it). */
function boot() {
  initState();
  installEvents();
  runHooks("boot");
  window.addEventListener("hashchange", () => { let v = location.hash.slice(1); if (runLinkRoute(v)) return render(); if (v.startsWith("take=")) return start(S); if (v.startsWith("invite=")) return start(S); if (v === "home") v = "road"; if (VIEWS[v] && v !== "take" && v !== "intro" && v !== S.view) go(v); });
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => S);
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start((window.claude && window.claude.hot && window.claude.hot.data) || {});
  window.TR.ready = true;
}

/* If the content files cannot be loaded (offline before the first visit was cached, or a broken deploy). This
   wording is fixed here because the wording file may be what failed to load. */
function loadFailed(err) {
  console.error(err);
  const v = document.getElementById("view");
  v.innerHTML = '<div class="card"><h2>Could not load the course</h2><p>Check your connection and try again.</p><button class="btn" data-retry>Try again</button></div>';
  v.querySelector("[data-retry]").addEventListener("click", () => location.reload());
  window.TR.ready = "failed";
}

installPwa();
Promise.all([loadContent(), simuiLoad.simLoaded]).then(boot, loadFailed);
