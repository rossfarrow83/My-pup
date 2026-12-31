/* Entry point: loads every module, wires the shared event listeners and starts the app.
   A new feature is one more import line below (in its own slot, so parallel branches do not touch the same
   lines). Everything else it needs, it registers itself: see core/registry.js and docs/ARCHITECTURE.md.
   A feature behind a flag that is off by default is a later(...) line instead, so it is only fetched when switched on
   (core/lazy.js, and "Lazy loading" in docs/ARCHITECTURE.md). One that draws nothing on the Road or in the first run,
   and does not need to hear the start-up, ends with { after: true }: it loads after the first screen.  Its stylesheet, if any:
   { css: "name" } on one of its lines (core/lazy.js loadCss). */
import { loadContent, prefetchContent } from "./core/content.js";
import { exposeDebug } from "./core/debug.js";
import { installEvents } from "./core/events.js";
import { laterDone, laterLoaded, laterPending, later, loadAfter, loadLater } from "./core/lazy.js";
import { VIEWS, hookMark, runHooks, runHooksSince, runLinkRoute } from "./core/registry.js";
import { go, render } from "./core/router.js";
import { focusView } from "./core/ui.js";
import { S, initState, loadSaved, migrate, putAside, setS } from "./core/state.js";
import "./core/tabs.js";   /* the stores kept by other tabs (features/robust.js), fetched with the rest */
import { cloudOn, cloudStart, joinInvite, loadHouse, setPendingInvite } from "./features/account.js";
import { LOCAL, loadLocal } from "./features/local.js";

/* Every module, loaded in this order, and collected in M for the window.TR debug namespace (core/debug.js).
   One line per module: a new feature adds one line in the slots further down. */
const M = {};
/* When a flag-gated module is wanted (later(when, ...); flags are read once, at start-up). */
const on = (name) => () => flags.flag(name) === true;
const cfg = window.TR_CONFIG || {};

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
import * as circlesState from "./features/circles-state.js"; M.circlesState = circlesState;
import * as daily from "./features/daily.js"; M.daily = daily;
import * as language from "./features/language.js"; M.language = language;
import * as learnLessons from "./features/learn/lessons.js"; M.learnLessons = learnLessons;
import * as learnReview from "./features/learn/review.js"; M.learnReview = learnReview;
import * as local from "./features/local.js"; M.local = local;
import * as match from "./features/match.js"; M.match = match;
import * as onboarding from "./features/onboarding.js"; M.onboarding = onboarding;
import * as places from "./features/places.js"; M.places = places;
import * as progress from "./features/progress.js"; M.progress = progress;
import * as puppyAccessories from "./features/puppy/accessories.js"; M.puppyAccessories = puppyAccessories;
import * as puppyDrawing from "./features/puppy/drawing.js"; M.puppyDrawing = puppyDrawing;
import * as puppyGrowth from "./features/puppy/growth.js"; M.puppyGrowth = puppyGrowth;
import * as road from "./features/road.js"; M.road = road;
import * as robust from "./features/robust.js"; M.robust = robust;
import * as screens from "./features/screens.js"; M.screens = screens;
import * as skills from "./features/skills.js"; M.skills = skills;
import * as testTheory from "./features/test/theory.js"; M.testTheory = testTheory;

/* ---------- The course's screens ----------
   The Puppy tab and the hour-by-hour trial, the Learn tab's lessons and games, the Test, the certificate, Me, the
   household and the hand-over (docs/ARCHITECTURE.md, "Screens after the Road"). Neither the Road nor the first run draws
   them, so they load once the Road is on screen (core/lazy.js): until then their screens show the loading state
   (core/router.js) and a tap on one of their buttons waits for them (core/events.js). They load before the first screen
   instead when this page load needs them there (screensNow(), below), or when a flag-gated module wanted before it
   imports one of them (core/lazy-files.js). What the Road and the rest read from them is in features/screens.js.
   In the order they ran in when main.js imported them, and before every other later(...) line. */
const course = () => true;
later(course, "gamesAdvert", () => import("./features/games/advert.js"), { screen: true });
later(course, "gamesFood", () => import("./features/games/food.js"), { screen: true });
later(course, "household", () => import("./features/household.js"), { screen: true });
later(course, "testReading", () => import("./features/test/reading.js"), { screen: true });
later(course, "learnPractice", () => import("./features/learn/practice.js"), { screen: true });
later(course, "testHazards", () => import("./features/test/hazards.js"), { screen: true });
later(course, "testView", () => import("./features/test/view.js"), { screen: true });
later(course, "certificate", () => import("./features/certificate.js"), { screen: true });
later(course, "gamesSit", () => import("./features/games/sit.js"), { screen: true });
later(course, "trialEvents", () => import("./features/trial/events.js"), { screen: true });
later(course, "trialLive", () => import("./features/trial/live.js"), { screen: true });
later(course, "trialReminders", () => import("./features/trial/reminders.js"), { screen: true });
later(course, "trialLiveView", () => import("./features/trial/live-view.js"), { screen: true });
later(course, "handover", () => import("./features/handover.js"), { screen: true });
later(course, "trialView", () => import("./features/trial/view.js"), { screen: true });
later(course, "puppyTricks", () => import("./features/puppy/tricks.js"), { screen: true });
later(course, "puppyRoom", () => import("./features/puppy/room.js"), { screen: true });
later(course, "gamesWalk", () => import("./features/games/walk.js"), { screen: true });
later(course, "trialQuick", () => import("./features/trial/quick.js"), { screen: true });
later(course, "learnTry", () => import("./features/learn/try.js"), { screen: true });
later(course, "learnCards", () => import("./features/learn/cards.js"), { screen: true });
later(course, "learnView", () => import("./features/learn/view.js"), { screen: true });
later(course, "learnMedia", () => import("./features/learn/media.js"), { screen: true });
later(course, "share", () => import("./features/share.js"), { screen: true });
later(course, "me", () => import("./features/me.js"), { screen: true });

/* ---------- Slots for upcoming workstreams ----------
   Each workstream adds its own import lines under its own heading, so parallel branches do not edit the same
   lines. Keep a blank line either side of each group. See docs/ARCHITECTURE.md, "Parallel work". */

/* payments */
later(on("payments"), "paymentsAccess", () => import("./features/payments/access.js"), { css: "payments" });
later(on("payments"), "paymentsEntitlements", () => import("./features/payments/entitlements.js"));
later(on("payments"), "paymentsPrices", () => import("./features/payments/prices.js"));
later(on("payments"), "paymentsStore", () => import("./features/payments/store.js"));
later(on("payments"), "paymentsWeb", () => import("./features/payments/web.js"));
later(on("payments"), "paymentsPaywall", () => import("./features/payments/paywall.js"));

/* partner portal: with the flag off, still for someone who joined a group (their Me card lets them stop sharing),
   which only accounts or this browser's saved progress can show */
const partnerJoined = () => [window.claude && window.claude.hot && window.claude.hot.data, loadSaved()].some((d) => !!(d && d.partner && d.partner.joined));
const partners = () => flags.flag("partnerPortal") === true || cloudOn() || partnerJoined();
later(partners, "partnersInvite", () => import("./features/partners/invite.js"), { css: "partners" });
later(partners, "partnersProgress", () => import("./features/partners/progress.js"));

/* content review: review mode (flag), or launch mode's placeholders (config.js launchMode) */
later(() => flags.flag("reviewMode") === true || cfg.launchMode === true, "reviewMode", () => import("./features/review-mode.js"), { css: "review" });

/* locales (German, Welsh), and regional editions: Austrian and Swiss German, US English with the US place's extra rules
   (usEdition and regionalGerman flags; docs/i18n/us-edition.md, docs/i18n/regional-german.md) */
const langsOn = () => flags.flag("usEdition") === true || flags.flag("regionalGerman") === true;
later(langsOn, "langsText", () => import("./features/langs/text.js"));
later(langsOn, "langs", () => import("./features/langs/index.js"));

/* cats */
import * as catsSpecies from "./features/cats/species.js"; M.catsSpecies = catsSpecies;
/* the kitten's drawings: with the cats flag, before the first screen (the first run's species choice shows a kitten) */
later(on("cats"), "catsDrawing", () => import("./features/cats/drawing.js"), { css: "cats" });
/* the kitten's content and wording on a kitten page load, and the choice of species (first run, Me): with the cats flag */
later(on("cats"), "catsCourse", () => import("./features/cats/course.js"));
/* the rest of the kitten course: only on a kitten page load (species.js, which always loads, decides) */
later(() => catsSpecies.catMode, "catsTrial", () => import("./features/cats/trial.js"));
later(() => catsSpecies.catMode, "catsRoom", () => import("./features/cats/room.js"));
later(() => catsSpecies.catMode, "catsGames", () => import("./features/cats/games.js"));
later(() => catsSpecies.catMode, "catsCert", () => import("./features/cats/cert.js"));
later(() => catsSpecies.catMode, "catsReminders", () => import("./features/cats/reminders.js"));
/* the realistic kitten trial (kitSim flag): the simulation engine with the kitten's data, kitten course only (docs/kitten-sim.md) */
later(() => flags.flag("kitSim") === true && catsSpecies.catMode, "kitsimLoad", () => import("./features/kitsim/load.js"));

/* realtime households: sync.js before the first screen with the flag (it hooks into the live trial that start()
   resumes). With the flag off it does nothing, but the simulation and the kitten course's live trial import it:
   it then comes with them (simui/load.js SIM_ALSO; core/lazy-files.js lists it with cats/reminders.js) */
later(on("liveHouseholds"), "liveSync", () => import("./features/live/sync.js"));
later(on("liveHouseholds"), "livePush", () => import("./features/live/push.js"), { after: true });
later(on("liveHouseholds"), "livePanel", () => import("./features/live/panel.js"), { after: true });

/* moderation and admin */
/* puppy prep circles (meetups flag): the card in Near you; the always-loaded modules share circles-state.js with it */
later(on("meetups"), "circles", () => import("./features/circles.js"), { after: true });
/* meet-ups, second version (docs/meetups.md): waitlists, the organiser step, venue safety, check-ins, notices */
later(on("meetups"), "meetupsRules", () => import("./features/meetups/rules.js"), { after: true });
later(on("meetups"), "meetups", () => import("./features/meetups/index.js"), { after: true, css: "meetups" });

/* analytics (usage statistics with consent; docs/analytics.md): the flag, or PostHog's key in config.js */
const analyticsOn = () => flags.flag("analytics") === true || !!cfg.posthogKey;
later(analyticsOn, "analyticsCatalogue", () => import("./features/analytics/catalogue.js"));
later(analyticsOn, "analytics", () => import("./features/analytics/index.js"));

/* insurer hand-off */
later(on("insurer"), "insurer", () => import("./features/insurer.js"), { after: true, css: "engage" });

/* realistic simulation (sim2): loaded only with the flag on for a puppy, and after the first screen (features/simui/load.js,
   then simui/all.js) */
import * as simuiLoad from "./features/simui/load.js"; M.simuiLoad = simuiLoad;

/* emails */
later(on("emails"), "emails", () => import("./features/emails.js"), { after: true, css: "engage" });

/* accessibility */
import * as a11y from "./features/a11y.js"; M.a11y = a11y;

/* server-side marking of the theory questions (serverMarking flag; supabase/migrations/0017_server_marking.sql): what the
   Test screen and the certificate draw always loads (empty with the flag off); starting and marking online with the flag */
import * as testMarking from "./features/test/marking.js"; M.testMarking = testMarking;
later(on("serverMarking"), "testMarkingOnline", () => import("./features/test/marking-online.js"));

/* store readiness (native.js also in every native app build: Android reminders are always inexact) */
const nativeApp = () => { try { const C = window.Capacitor; return !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform()); } catch (e) { return false; } };
later(on("aiConsent"), "storeAi", () => import("./features/store/ai.js"), { css: "store" });
later(on("reviewerDemo"), "storeReview", () => import("./features/store/review.js"));
later(() => flags.flag("nativeShare") === true || nativeApp(), "storeNative", () => import("./features/store/native.js"));
/* the share sheet (nativeShare): after the first screen, with the share card it replaces the action of (share.js, one of the course's screens) */
later(on("nativeShare"), "storeNativeShare", () => import("./features/store/native-share.js"), { after: true });
later(on("appLinks"), "storeLinks", () => import("./features/store/links.js"));

/* backer rewards (Kickstarter; docs/backers.md). The referrals flag also loads it, for its redeem screen (gift and
   partner codes; docs/referrals.md); the backer rewards themselves still need the backers flag. */
later(() => flags.flag("backers") === true || flags.flag("referrals") === true, "backers", () => import("./features/backers.js"), { css: "backers" });
/* pilot kit (feedback, pilot invite codes; docs/pilot.md) */
later(on("pilot"), "pilotStore", () => import("./features/pilot/store.js"), { css: "pilot" });
later(on("pilot"), "pilotFeedback", () => import("./features/pilot/feedback.js"));
later(on("pilot"), "pilotCohort", () => import("./features/pilot/cohort.js"));
/* privacy: download my data; names kept out of error reports (docs/security-review.md) */
import * as privacy from "./features/privacy.js"; M.privacy = privacy;
/* security: cleaned Content-Security-Policy violation reports (cspReports flag, config.js cspReportUrl; docs/security-review.md) */
later(on("cspReports"), "cspReports", () => import("./features/security/csp-reports.js"));

/* adaptive learning (docs/adaptive-learning.md) */
later(on("adaptive"), "adaptiveModel", () => import("./features/adaptive/model.js"), { css: "adaptive" });
later(on("adaptive"), "adaptiveMap", () => import("./features/adaptive/map.js"));
later(on("adaptive"), "adaptive", () => import("./features/adaptive/index.js"));
later(on("adaptive"), "adaptiveView", () => import("./features/adaptive/view.js"));
/* "Puppy's here" companion (docs/companion.md): the first 16 weeks' plan, checklist, logs, dates and vet summary */
later(on("companion"), "companionStore", () => import("./features/companion/store.js"), { after: true, css: "companion" });
later(on("companion"), "companionWords", () => import("./features/companion/words.js"), { after: true });
later(on("companion"), "companionSync", () => import("./features/companion/sync.js"), { after: true });
later(on("companion"), "companionLogs", () => import("./features/companion/logs.js"), { after: true });
later(on("companion"), "companionDates", () => import("./features/companion/dates.js"), { after: true });
later(on("companion"), "companionSummary", () => import("./features/companion/summary.js"), { after: true });
later(on("companion"), "companionView", () => import("./features/companion/view.js"), { after: true });
/* animated puppy (animatedPuppy flag; features/pupanim/, docs/puppy-art-spec.md): never on a kitten page load */
later(() => flags.flag("animatedPuppy") === true && !catsSpecies.catMode, "pupanim", () => import("./features/pupanim/index.js"), { after: true });
/* replay and coaching (replay flag; features/replay/, docs/replay.md): the day beside the careful carer's */
later(on("replay"), "replay", () => import("./features/replay/index.js"), { after: true });

/* outcome check-ins at 1, 6 and 12 months, with consent (docs/outcomes.md) */
later(on("checkins"), "checkinsModel", () => import("./features/checkins/model.js"), { css: "checkins" });
later(on("checkins"), "checkins", () => import("./features/checkins/index.js"));

/* seasons and weekly challenges (docs/seasons.md): the "This week" card, seasonal events, challenge stickers */
later(on("seasons"), "seasonsCalendar", () => import("./features/seasons/calendar.js"), { css: "seasons" });
later(on("seasons"), "seasons", () => import("./features/seasons/index.js"));
later(on("seasons"), "seasonsView", () => import("./features/seasons/view.js"));

/* training games, second set (docs/games2-review.md): the puppy course only */
const games2On = () => flags.flag("games2") === true && !catsSpecies.catMode;
later(games2On, "games2", () => import("./features/games2/games.js"), { css: "games2" });
later(games2On, "games2Spot", () => import("./features/games2/spot.js"));

/* verified provider directory in Near you (docs/directory.md): shows only with accounts configured too */
later(on("directory"), "directory", () => import("./features/directory.js"), { after: true });

/* adult rescue dog course (rescue flag; features/rescue/, docs/rescue-track.md): a third course beside puppy and kitten.
   track.js also loads for a save left in the rescue course with the flag off, to put the puppy course back. */
const rescueSaved = () => (loadSaved() || {}).track === "rescue";
later(() => flags.flag("rescue") === true || rescueSaved(), "rescueTrack", () => import("./features/rescue/track.js"));
/* week.js and trial.js do nothing outside the rescue course (track.js's rescueMode), so a puppy or kitten page load
   skips them; switching course reloads the page. */
const rescuePage = () => flags.flag("rescue") === true && !catsSpecies.catMode && rescueSaved();
later(rescuePage, "rescueWeek", () => import("./features/rescue/week.js"));
later(rescuePage, "rescueTrial", () => import("./features/rescue/trial.js"));
/* experiments (A/B tests; docs/experiments.md): the points always load (every one shows its control unless the
   engine is on, a running experiment names it and the person agreed to usage statistics); the engine with the flag */
import * as experimentCore from "./core/experiment-points.js"; M.experimentCore = experimentCore;
import * as experimentPoints from "./features/experiments/points.js"; M.experimentPoints = experimentPoints;
later(on("experiments"), "experimentsModel", () => import("./features/experiments/model.js"));
later(on("experiments"), "experiments", () => import("./features/experiments/index.js"));
/* notifications: one flow for every reminder, and remote push in the apps (nativePush flag; docs/notifications.md) */
later(on("nativePush"), "notifyPolicy", () => import("./features/notify/policy.js"));
later(on("nativePush"), "notify", () => import("./features/notify/index.js"));
later(on("nativePush"), "notifyPush", () => import("./features/notify/push.js"));
/* lifecycle messages: welcome, nudges and a countdown to puppy day, cards and opt-in emails (lifecycle flag;
   docs/lifecycle.md). After notify, so the countdown's phone reminders can go through it when nativePush is on. */
later(on("lifecycle"), "lifecyclePlan", () => import("./features/lifecycle/plan.js"));
later(on("lifecycle"), "lifecycle", () => import("./features/lifecycle/index.js"));

/* offline-first households: the offline queue replayed with the phone's clock, merge rules, the offline banner (offlineHouseholds flag, with liveHouseholds; docs/offline-households.md) */
later(() => flags.flag("offlineHouseholds") === true && flags.flag("liveHouseholds") === true, "offlineHouseholds", () => import("./features/offline/index.js"));
/* referrals and gifting: invite a friend, gift a pass (web only), partner codes (referrals flag; docs/referrals.md) */
later(on("referrals"), "referrals", () => import("./features/referrals/index.js"));
later(on("referrals"), "referralsGifts", () => import("./features/referrals/gifts.js"), { after: true });
/* the expert Q&A board: pre-moderated questions, answers from verified experts, the emergency screen (expertQA flag;
   docs/expert-qa.md). screen.js holds the health rules the AI helper (worker/ask) uses too. */
later(on("expertQA"), "qaScreen", () => import("./features/qa/screen.js"), { after: true });
later(on("expertQA"), "qaRules", () => import("./features/qa/rules.js"), { after: true });
later(on("expertQA"), "qa", () => import("./features/qa/index.js"), { after: true });

/* sound and haptics (soundEngine flag, on as shipped; docs/sound.md): interface sounds and musical moments, room sounds, puppy and
   kitten noises with captions, gentle vibration; all optional, off until the person turns them on; after the Road */
later(on("soundEngine"), "soundCues", () => import("./features/sound/cues.js"), { after: true });
later(on("soundEngine"), "soundSynth", () => import("./features/sound/synth.js"), { after: true });
later(on("soundEngine"), "soundMix", () => import("./features/sound/engine.js"), { after: true });
later(on("soundEngine"), "sound", () => import("./features/sound/index.js"), { after: true });
/* partner portal, second version (partners2 flag; docs/partners2.md): name and certificate choices in Me, "Issued with"
   on the certificate, and the organisation's hand-over pack in the companion; only for people in a partner's group */
later(on("partners2"), "partners2", () => import("./features/partners2/index.js"), { after: true, css: "partners" });

/* podcasts and panels: Listen in Learn with chapters, transcripts and the player (podcasts flag; docs/podcasts.md) */
later(on("podcasts"), "podcasts", () => import("./features/podcasts/index.js"), { after: true });

/* store polish (docs/store-polish.md): the stores' rating prompt (ratingPrompt) and one router for links and
   notification taps (deepLinks). */
later(on("ratingPrompt"), "ratingRules", () => import("./features/polish/rating-rules.js"));
later(on("ratingPrompt"), "rating", () => import("./features/polish/rating.js"));
later(on("deepLinks"), "linkMap", () => import("./features/polish/linkmap.js"));
later(on("deepLinks"), "deepLinks", () => import("./features/polish/deeplinks.js"));
/* micro-video hub: approved lesson clips from the private bucket, through signed links (videoHub flag; docs/video.md) */
later(on("videoHub"), "videoHub", () => import("./features/video/index.js"), { after: true });

/* research data (research flag; docs/research-data.md): a separate opt-in research consent in Me and once after a check-in; withdrawal */
later(on("research"), "research", () => import("./features/research/index.js"), { after: true });
/* home-screen widgets and the night-shift Live Activity, in the iOS and Android apps only (widgets flag; docs/widgets.md) */
later(on("widgets"), "widgets", () => import("./features/widgets/index.js"), { after: true });
/* council and examiner portal (councilPortal flag; docs/council-portal.md): consented council links (area totals
   only) and, after passing where the rules mention an official test, a consented hand-off to a listed examiner */
later(on("councilPortal"), "council", () => import("./features/council/index.js"), { after: true, css: "partners" });
later(on("councilPortal"), "councilHandoff", () => import("./features/council/handoff.js"), { after: true });

/* Me in sections (meGroups flag; docs/me-groups.md): five sections that open and close, a contents list, the tallest cards shortened.
   After the Road: only Me uses it, and Me (one of the course's screens) is drawn once the modules after the first screen
   are in (core/router.js waitsForLater), so the Road does not wait for it. */
later(on("meGroups"), "meGroups", () => import("./features/me-groups/index.js"), { after: true });

/* the redrawn puppy and kitten (art2 flag; features/art2/, docs/art2.md): the puppy's brings the animated rig with it */
later(() => flags.flag("art2") === true && !catsSpecies.catMode, "art2Puppy", () => import("./features/art2/puppy.js"), { after: true });
later(() => flags.flag("art2") === true && catsSpecies.catMode, "art2Kitten", () => import("./features/art2/kitten.js"), { after: true });
/* the adult dog (art2 with the rescue flag; docs/adult-dog-art.md): the rescue course's dog, and the course choice's picture */
later(() => flags.flag("art2") === true && flags.flag("rescue") === true && !catsSpecies.catMode, "art2Adult", () => import("./features/art2/adult.js"), { after: true });

/* draft lesson clips: one narrated clip per lesson on its first card, marked as a draft until reviewed, from the static
   files in www/video/lessons/ (lessonClips flag; docs/lesson-clips.md). After the Road; nothing fetched until a lesson opens. */
later(on("lessonClips"), "lessonClips", () => import("./features/lessonclips/index.js"), { after: true });
/* The launch kit (launchKit flag; docs/launch-kit.md): campaign tags and waitlist invites on arrival, the invite link on
   the share card. join.html has its own part (js/launch/join.js, added by js/pages.js). */
later(on("launchKit"), "launchKit", () => import("./features/launch/index.js"), { after: true });
/* Links from the topic guides into one lesson (guideLinks flag; docs/seo.md): the #lesson=N link route. Never needed for
   the first screen; a #lesson= address loads every module first (main.js linkFirst), so the route is there in time. */
later(on("guideLinks"), "guideLinks", () => import("./features/guides/links.js"), { after: true });
/* The pilot surveys (pilotSurveys flag, with the pilot flag; docs/pilot-surveys.md): the entry and exit surveys for pilot
   participants, offered on the Road and kept in Me. After the Road; nothing fetched unless both flags are on. */
later(() => flags.flag("pilotSurveys") === true && flags.flag("pilot") === true, "pilotSurveys", () => import("./features/pilotsurveys/index.js"), { after: true });

/* service status: a dismissible notice at the top of the app, the same message as status.html (statusBanner flag, and only
   when config.js statusText holds a message; docs/status.md). After the Road; nothing fetched otherwise. */
later(() => flags.flag("statusBanner") === true && !!window.TR_CONFIG && !!window.TR_CONFIG.statusText, "statusBanner", () => import("./features/status/index.js"), { after: true });

/* the first run and first session, second version (onboarding2 flag; features/onboarding2, docs/onboarding2.md): the puppy
   first, three skippable steps, the Road's next-step card, celebrations, first-visit tab cards. Before the first screen:
   it draws the first run and the Road. Nothing fetched with the flag off. */
later(on("onboarding2"), "onboarding2", () => import("./features/onboarding2/index.js"), { css: "onboarding2" });
later(on("onboarding2"), "onboarding2Home", () => import("./features/onboarding2/home.js"));

/* life events in the puppy simulation (lifeEvents flag): a work day, a family party, a thunderstorm night, something it
   should not have eaten and a weekend away, as life scenarios on the simulation's own cards and scoring. This small module
   registers them with the simulation, which fetches the rest with itself, after the first screen (docs/life-events.md). */
later(on("lifeEvents"), "lifeEvents", () => import("./features/lifeevents/load.js"));

/* every screen size (wideLayouts flag; features/devices, docs/devices.md): tablet and desktop layouts, landscape phones,
   hover and focus, the game's keyboard shortcuts. Before the first screen on a wide or landscape window (it lays out the
   Road); a phone in portrait fetches none of it before the Road, only the watcher after it, which brings it in once the
   window turns wide or landscape (a rotation, a fold opened). */
later(on("wideLayouts"), "devices", () => import("./features/devices/index.js"), { css: "devices", media: "(min-width: 37.5em), (orientation: landscape)" });
later(on("wideLayouts"), "devicesWatch", () => import("./features/devices/watch.js"), { after: true });
/* docs/invite-signup.md */
later(() => cfg.signupMode === "invite" && cloudOn(), "signup", () => import("./features/signup/index.js"), { after: true });
/* docs/life-events.md (three more, with lifeEvents), docs/weekend-challenge.md */
later(() => on("lifeEvents2")() && on("lifeEvents")(), "lifeEvents2", () => import("./features/lifeevents/more.js"), { after: true });
later(on("weekendChallenge"), "weekendChallenge", () => import("./features/challenge/index.js"), { after: true });

/* the EU withdrawal function (withdrawalButton flag, with payments; docs/withdrawal.md): the two steps behind "Withdraw from
   contract here" instead of the placeholder, and the link on the paywall and in Me for EU markets. Before the first screen
   (a #withdraw link opens it). Nothing fetched unless both flags are on. */
later(() => flags.flag("withdrawalButton") === true && flags.flag("payments") === true, "withdrawal", () => import("./features/withdrawal/index.js"), { css: "withdrawal" });

/* docs/launch-by-hand.md */
later(() => flags.flag("payments") === true && flags.flag("paymentLinks") === true, "paymentLinks", () => import("./features/payments/links.js"));

/* docs/bigroom.md: the game's bigger room, with wideLayouts, from 900 px only; the watcher for a window widened later */
later(() => on("bigRoom")() && on("wideLayouts")(), "bigRoom", () => import("./features/bigroom/index.js"), { after: true, css: "bigroom", media: "(min-width: 56.25em)" });
later(() => on("bigRoom")() && on("wideLayouts")(), "bigRoomWatch", () => import("./features/bigroom/watch.js"), { after: true, media: "not all and (min-width: 56.25em)" });

/* fetch hints: modules imported only further down the tree, listed here so they are fetched with main.js's own
   imports instead of a round trip later (tests/structure.js checks that nothing the first screen needs is left out).
   Last, so the order modules run in is unchanged. */
import "./core/remote-flags.js";
import "./core/lazy-files.js";
import "./features/sim/migrate.js";

/* What start() needs from the course's screens, which may still be loading (above): a live trial resumes only when one
   is under way, and then they loaded before the first screen (screensNow); the lessons' videos and episodes, and a
   hand-over link (#take=), wait for them. */
const screensIn = () => !!M.handover;
const whenScreens = (fn) => (screensIn() ? fn() : laterLoaded.then(fn, () => { /* reported by main.js loadFailed */ }));
const liveResume = () => { if (screensIn()) M.trialLive.liveResume(); };
const loadMedia = () => whenScreens(() => M.learnMedia.loadMedia());

function start(data) {
  const saved = data && data.v === 1 ? data : loadSaved();
  /* a save migrate() cannot read is put aside (features/robust.js says so) and the course starts afresh */
  if (saved) { try { setS(migrate(saved)); } catch (e) { console.warn("Pawprentice: the saved progress could not be read", e); try { putAside(JSON.stringify(saved)); } catch (e2) { /* nothing to keep */ } } }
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
    if (!screensIn()) return void whenScreens(() => start(S));
    const { setIncoming, unpackHand, validHand } = M.handover;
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
   render. window.TR.interactive turns true once the app is on screen and answers taps (tests/perf.js times it);
   window.TR.ready once everything this page load wants has loaded too, the simulation included, which comes after
   the first screen (features/simui/load.js). The browser tests wait for TR.ready. */
function boot() {
  initState();
  installEvents();
  runHooks("boot");
  window.addEventListener("hashchange", function follow() {
    let v = location.hash.slice(1); if (runLinkRoute(v)) return render(); if (v.startsWith("take=")) return start(S); if (v.startsWith("invite=")) return start(S); if (v === "home") v = "road"; if (VIEWS[v] && v !== "take" && v !== "intro" && v !== S.view) return go(v);
    /* A link or screen of a module still loading after the first screen: followed once it is in. */
    if (v && !VIEWS[v] && laterPending()) laterLoaded.then(() => { if (location.hash.slice(1) === v) follow(); });
  });
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => S);
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start((window.claude && window.claude.hot && window.claude.hot.data) || {});
  window.TR.interactive = true;
  afterFirstScreen();
  Promise.all([simuiLoad.simLoaded, laterLoaded]).then(() => { if (window.TR.ready !== "failed") window.TR.ready = true; });
}

/* After the first screen: the flag-gated modules marked { after: true } (core/lazy.js) run, in order; then the content
   and wording they asked for load, and their boot hooks run (core/registry.js runHooksSince), as the simulation's do.
   Then the screen catches up: one that waited for them (core/router.js, the loading state) is drawn again, with focus
   moved to its heading if it was on that screen; the Road or the first run is not redrawn under the person,
   only their after-render hooks run once on it. If some cannot be loaded, the app carries on without them. */
function afterFirstScreen() {
  if (!laterPending()) return;
  const mark = hookMark();
  loadAfter(M, { prefetch: prefetchContent }).then(() => loadContent()).catch((e) => console.error("Pawprentice: some features could not be loaded", e))
    .then(() => { runHooksSince("boot", mark); }).catch((e) => console.error(e))
    .then(() => {
      /* focus on the screen being replaced (or lost already) goes to the new heading */
      const waiting = document.getElementById("later-loading"), view = document.getElementById("view"), at = document.activeElement;
      const focused = !!waiting && (!at || at === document.body || (!!view && view.contains(at)));
      laterDone();
      if (waiting) { render(); if (focused) focusView(); } else runHooksSince("after", mark);
    }).catch((e) => console.error(e));
}

/* If the content files cannot be loaded (offline before the first visit was cached, or a broken deploy). This
   wording is fixed here because the wording file may be what failed to load. */
function loadFailed(err) {
  console.error(err);
  const v = document.getElementById("view");
  v.innerHTML = '<div class="card"><h1 class="h2">Could not load the course</h1><p>Check your connection and try again.</p><button class="btn" data-retry>Try again</button></div>';
  v.querySelector("[data-retry]").addEventListener("click", () => location.reload());
  window.TR.ready = "failed";
}

installPwa();
/* The flag-gated modules that are switched on and needed for the first screen run first (core/lazy.js): they ask for
   content and wording as they load (fetched with them, core/lazy-files.js; those the modules loaded up front asked
   for meanwhile). Then the
   content, and the simulation's skills evidence (which waits for them too);
   the rest of the simulation, and the flag-gated modules marked { after: true }, load after the first screen. Opening
   on a link (#name=value) or on a screen none of the modules so far has, they all run first: the link or screen may be
   one of theirs. */
const linkFirst = () => { const v = location.hash.slice(1); return /^[a-z][\w-]*=/.test(v) || (!!v && v !== "home" && !VIEWS[v]); };
/* The course's screens before the first screen: when a live trial is under way (start() resumes it, and the Road shows
   it), or the page opens on a screen other than the Road and the first run that it last showed (a link to one is
   linkFirst's). Read from the progress start() will use. */
const screensNow = () => {
  const hot = window.claude && window.claude.hot && window.claude.hot.data, d = (hot && hot.v === 1 ? hot : loadSaved()) || {}, t = d.trial || {};
  return (t.mode === "live" && !!t.live && t.status === "running") || (!location.hash.slice(1) && typeof d.view === "string" && !["road", "home", "intro", "take"].includes(d.view));
};
prefetchContent();
Promise.all([loadLater(M, { now: linkFirst, screensNow, prefetch: prefetchContent }).then(() => loadContent()), simuiLoad.simBoot]).then(boot, loadFailed);
