/* Feature flags: switches for work that is built but not yet launched. Values come from window.TR_CONFIG.flags
   in www/config.js, over the defaults below. A flag set to a value of the wrong type is ignored (with a warning).

   To add a flag:
   1. add it to DEFAULTS with its safe value (almost always false; sim2 is on by default, as a launched feature that can still be switched off) and a one-line comment saying what it switches;
   2. add it, set to the same value, under flags in www/config.js, so deployers can see it;
   3. read it where needed with flag("name"), and keep the "off" path exactly as it was;
   4. if it may be switched remotely, add it to REMOTE_POLICY in core/remote-flags.js (until then it never is).
   Flags are read once at start-up; changing config.js needs a reload. Remote switches (flags.json, config.js
   remoteFlagsUrl) are applied over config.js within REMOTE_POLICY, from the copy fetched at the previous start: see
   docs/release.md. */
import { applyRemote, defaultStorage, readRemoteCache, refreshRemoteFlags } from "./remote-flags.js";

const DEFAULTS = {
  payments: false,       // paid course and checkout
  partnerPortal: false,  // partner portal (www/partners/) and #partner= invite links
  reviewMode: false,     // allow review mode (content status badges, "Comment on this"), switched on per tab with ?review=1
  cats: false,           // the course for people about to get a cat
  locales: ["en"],       // languages people can choose; each needs www/content/<locale>/
  realtime: false,       // live household sync, instead of hand-over links
  insurer: false,        // "Thinking about pet insurance?": neutral guide, then a partner offer only with explicit consent
  priceTest: false,      // web only, with payments: try different Learner pass prices (content/en/prices.json, priceTest)
  withdrawalButton: false, // with payments: the EU withdrawal function (docs/withdrawal.md)
  meetups: false,        // puppy prep circles (meet-ups) in Local help; they also need accounts. Off for store v1 (docs/moderation-policy.md)
  emails: false,         // lifecycle emails: waitlist double opt-in, email preferences in Me, household invites by email
  sim2: true,            // the realistic minute-by-minute puppy simulation for new trials (features/sim, features/simui); on by
                         // default since launch: set sim2: false in config.js to bring back the old hour-by-hour trial
  aiConsent: false,      // store readiness: consent naming Anthropic before the first AI question, and "Report this answer"
  nativeShare: false,    // store readiness: the share card uses the native share sheet in the iOS and Android apps
  appLinks: false,       // store readiness: universal links and Android App Links open partner, invite and certificate links in the app
  reviewerDemo: false,   // store readiness: the App Review demo account can sign in with its fixed code (config.js reviewUrl)
  liveHouseholds: false, // shared live trial across household members' phones, presence, duty rota and server reminders; needs accounts (docs/live-households.md)
  analytics: false,      // first-party usage statistics (Supabase analytics_ingest, 0014) for the pilot; still only with consent (docs/analytics.md)
  serverMarking: false,  // theory questions drawn and marked on the server (0017), so certificates need a server-marked pass; needs accounts (supabase/README.md)
  cspReports: false,     // send cleaned Content-Security-Policy violation reports to the reports Worker (config.js cspReportUrl; docs/security-review.md)
  backers: false,        // Kickstarter rewards: redeem backer codes, founding-backer badge, credits, the backers' vote, supporters.html; needs accounts (0019, docs/backers.md)
  pilot: false,          // closed pilot kit: "Send feedback" everywhere, pilot invite codes (#pilot=CODE) and the admin Pilot tab (docs/pilot.md)
  adaptive: false,       // adaptive learning (docs/adaptive-learning.md)
  companion: false,      // "Puppy's here" companion: the first 16 weeks' plan, checklist, logs, dates and vet summary (docs/companion.md)
  animatedPuppy: false,  // the animated, illustrated puppy rig in the simulation's room and the Puppy tab (features/pupanim, docs/puppy-art-spec.md)
  checkins: false,       // outcome check-ins: opt-in questions 1, 6 and 12 months after the puppy or kitten comes home; on the phone only without accounts (docs/outcomes.md)
  seasons: false,        // weekly challenges and seasonal events (fireworks, Christmas, summer heat) with stickers; draft tips for vet review (docs/seasons.md)
  seasonEvents: ["fireworks", "christmas", "summer"], // with seasons: the seasonal events shown; the remote switches can narrow it to switch one off
  replay: false,         // replay and coaching: after a key day, your choices beside the careful carer's on the same seed (features/replay, docs/replay.md)
  games2: false,         // training games (docs/games2-review.md)
  directory: false,      // verified provider directory in Near you (docs/directory.md)
  rescue: false,         // a third course (docs/rescue-track.md)
  kitSim: false,         // the realistic kitten trial (docs/kitten-sim.md)
  experiments: false,    // A/B tests of the experiment points in features/experiments/points.js (docs/experiments.md)
  nativePush: false,     // notifications (docs/notifications.md)
  offlineHouseholds: false, // with liveHouseholds: each phone keeps working offline in a shared live trial and merges cleanly when back (0032; docs/offline-households.md)
  referrals: false,      // referrals and gifting: gift a pass (web only), invite a friend, partner codes; limits enforced in the database (docs/referrals.md)
  lifecycle: false,      // lifecycle messages: welcome, nudges and a countdown to puppy day as cards; emails only with opt-in through the email Worker (docs/lifecycle.md)
  soundEngine: true,     // sound and haptics: room sounds, puppy noises, captions for them, gentle vibration; all optional, sound still off by default (docs/sound.md)
  partners2: false,      // partner portal (docs/partners2.md)
  podcasts: false,       // Listen: approved podcast episodes and panels with chapters and transcripts in Learn, and the RSS feed with config.js podcastFeed (docs/podcasts.md)
  expertQA: false,       // the expert Q&A board in Learn: pre-moderated questions, answers from verified vets and trainers, an emergency screen; needs 0036 (docs/expert-qa.md)
  ratingPrompt: false,   // the store's own rating prompt in the iOS and Android apps, after a positive moment only, at most once in 120 days (docs/store-polish.md)
  deepLinks: false,      // one router for universal links, App Links and notification taps (with appLinks and nativePush; docs/store-polish.md)
  videoHub: false,       // micro-video hub: approved 20 to 40 second clips on lesson cards (0037, private bucket, signed links); needs accounts (docs/video.md)
  research: false,       // research data (docs/research-data.md)
  usEdition: false,      // US edition (docs/i18n/us-edition.md)
  regionalGerman: false, // Austrian and Swiss German wording overlays on de (docs/i18n/regional-german.md)
  widgets: false,        // home-screen widgets (docs/widgets.md)
  councilPortal: false,  // council and examiner portal; needs accounts (docs/council-portal.md)
  meGroups: true,        // Me in five sections that open and close (docs/me-groups.md)
                         // as shipped since December 2026 (docs/ux-ideas.md idea 2); remotely only off
  art2: true,            // the redrawn puppy and kitten (docs/art2.md)
                         // default since December 2026 (the owner's decision): set art2: false in config.js to bring back the old drawings; remotely only off
  lessonClips: true,    // draft narrated lesson clips (docs/lesson-clips.md)
  statusBanner: false,  // a dismissible service notice at the top of the app with config.js statusText, the same message as status.html; remotely only off (docs/status.md)
  pilotSurveys: false,   // with pilot: entry and exit surveys (docs/pilot-surveys.md)
  guideLinks: false,     // the topic guides (docs/seo.md)
  onboarding2: true,     // the first run and first session (docs/onboarding2.md)
                         // default since December 2026 (the owner's decision); set onboarding2: false in config.js to switch off; remotely only off
  launchKit: false,      // launch kit (docs/launch-kit.md)
  wideLayouts: true,     // every screen size (docs/devices.md)
                         // default since December 2026 (the owner's decision); set wideLayouts: false in config.js to switch off; remotely only off
  lifeEvents: true,      // life events in the puppy simulation (docs/life-events.md)
                         // default since December 2026 (the owner's decision); set lifeEvents: false in config.js to switch off; remotely only off
  lifeEvents2: false,    // 3 more draft life events, with lifeEvents (docs/life-events.md)
  weekendChallenge: false, // docs/weekend-challenge.md
  paymentLinks: false,   // with payments, web only: Stripe Payment Links, plans granted by hand (docs/launch-by-hand.md)
  bigRoom: false,        // with wideLayouts: the game's bigger room from 900 px (docs/bigroom.md)
};

const given = (window.TR_CONFIG && window.TR_CONFIG.flags) || {};
const merged = Object.assign({}, DEFAULTS);
for (const k of Object.keys(given)) {
  const ok = k in DEFAULTS && (Array.isArray(DEFAULTS[k]) ? Array.isArray(given[k]) : typeof given[k] === typeof DEFAULTS[k]);
  if (ok) merged[k] = given[k];
  else console.warn("Pawprentice: ignoring feature flag " + k + " (unknown, or the wrong type)");
}
if (!merged.locales.includes("en")) merged.locales = ["en"].concat(merged.locales);

/* Remote switches: the copy fetched last time is applied now (no waiting), and a fresh copy is fetched in the
   background for the next start. A relative address starts from www/. scripts/build-single.mjs drops the refresh line
   (the single file never fetches). */
const REMOTE = readRemoteCache(defaultStorage());
const remote = applyRemote(merged, REMOTE && REMOTE.data.flags, window.TR_CONFIG || {});
for (const r of remote.refused) console.info("Pawprentice: remote switch for " + r.flag + " not applied (" + r.why + (r.missing ? ": " + r.missing.join(", ") : "") + ")");
export const REMOTE_REFRESH = refreshRemoteFlags(window.TR_CONFIG || {}, new URL("../../../", import.meta.url).href);

export const FLAGS = Object.freeze(remote.flags);
/* What the remote switches did at this start, for the console and the tests: { source: "cache" | "none", applied, refused }. */
export const REMOTE_FLAGS = Object.freeze({ source: REMOTE ? REMOTE.source : "none", applied: remote.applied, refused: remote.refused });
export const flag = (name) => FLAGS[name];
