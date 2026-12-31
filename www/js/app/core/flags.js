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
  withdrawalButton: false, // with payments, website: the EU withdrawal function, "Withdraw from contract here" then "Confirm withdrawal here" and an emailed acknowledgement (worker/payments /withdraw, 0056; docs/withdrawal.md); remotely only off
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
  adaptive: false,       // adaptive learning: a learner model per skill, practice and the daily question near your level, "Why?" links to the card, Your learning in Me (docs/adaptive-learning.md)
  companion: false,      // "Puppy's here" companion: the first 16 weeks' plan, checklist, logs, dates and vet summary (docs/companion.md)
  animatedPuppy: false,  // the animated, illustrated puppy rig in the simulation's room and the Puppy tab (features/pupanim, docs/puppy-art-spec.md)
  checkins: false,       // outcome check-ins: opt-in questions 1, 6 and 12 months after the puppy or kitten comes home; on the phone only without accounts (docs/outcomes.md)
  seasons: false,        // weekly challenges and seasonal events (fireworks, Christmas, summer heat) with stickers; draft tips for vet review (docs/seasons.md)
  seasonEvents: ["fireworks", "christmas", "summer"], // with seasons: the seasonal events shown; the remote switches can narrow it to switch one off
  replay: false,         // replay and coaching: after a key day, your choices beside the careful carer's on the same seed (features/replay, docs/replay.md)
  games2: false,         // training games, second set: recall, loose lead 2.0, settle, leave it, handling with consent, Spot the signals; draft, needs behaviourist review (docs/games2-review.md)
  directory: false,      // verified provider directory in Near you (vets, trainers, groomers, walkers, boarding, rescues checked by staff); needs accounts; draft, needs legal review (docs/directory.md)
  rescue: false,         // a third course, adopting an adult rescue dog: road, lessons, test, First week plan game, adult-dog quick trial; draft for vet, behaviourist and legal review (docs/rescue-track.md)
  kitSim: false,         // the realistic kitten trial: the simulation engine with the kitten's data, in the kitten course; draft, needs vet and behaviourist review (docs/kitten-sim.md)
  experiments: false,    // A/B tests of the experiment points in features/experiments/points.js, defined in flags.json, only for people who agreed to usage statistics (docs/experiments.md)
  nativePush: false,     // notifications, one flow for every reminder (explain first, categories, quiet hours, a daily cap, deep links) and remote push in the apps (docs/notifications.md)
  offlineHouseholds: false, // with liveHouseholds: each phone keeps working offline in a shared live trial and merges cleanly when back (0032; docs/offline-households.md)
  referrals: false,      // referrals and gifting: gift a pass (web only), invite a friend, partner codes; limits enforced in the database (docs/referrals.md)
  lifecycle: false,      // lifecycle messages: welcome, nudges and a countdown to puppy day as cards; emails only with opt-in through the email Worker (docs/lifecycle.md)
  soundEngine: true,     // sound and haptics: room sounds, puppy noises, captions for them, gentle vibration; all optional, sound still off by default (docs/sound.md)
  partners2: false,      // partner portal, second version: cohort counts, branded certificates, bulk invites, hand-over packs, webhooks; needs accounts and partnerPortal (docs/partners2.md)
  podcasts: false,       // Listen: approved podcast episodes and panels with chapters and transcripts in Learn, and the RSS feed with config.js podcastFeed (docs/podcasts.md)
  expertQA: false,       // the expert Q&A board in Learn: pre-moderated questions, answers from verified vets and trainers, an emergency screen; needs 0036 (docs/expert-qa.md)
  ratingPrompt: false,   // the store's own rating prompt in the iOS and Android apps, after a positive moment only, at most once in 120 days (docs/store-polish.md)
  deepLinks: false,      // one router for universal links, App Links and notification taps (with appLinks and nativePush; docs/store-polish.md)
  videoHub: false,       // micro-video hub: approved 20 to 40 second clips on lesson cards (0037, private bucket, signed links); needs accounts (docs/video.md)
  research: false,       // research data: a separate opt-in consent (18+, accounts only) to an anonymised outcomes dataset for a future university partner; admin export (docs/research-data.md)
  usEdition: false,      // US edition: US spelling, US units beside metric and M/D dates for English in the United States, the US place's extra rules (to check, with sources), USD prices only (docs/i18n/us-edition.md)
  regionalGerman: false, // Austrian and Swiss German wording overlays on de, picked by the place (Swiss ss for ß, Swiss quotes, Jänner); draft for native speakers (docs/i18n/regional-german.md)
  widgets: false,        // home-screen widgets (iOS and Android) and the night-shift Live Activity (iOS): puppy name, mood, next task; in the apps only, needs the native set-up in docs/widgets.md
  councilPortal: false,  // council and examiner portal: aggregate-only area dashboards for councils people chose to link to, and a consented hand-off to a listed examiner where the rules mention an official test; needs accounts (the portal also partnerPortal) (docs/council-portal.md)
  meGroups: true,        // Me in five sections that open and close, with a contents list at the top; the tallest cards shortened (More options, badges as a compact grid) (docs/me-groups.md); on
                         // as shipped since December 2026 (docs/ux-ideas.md idea 2); remotely only off
  art2: true,            // the redrawn puppy and kitten: new art, expressive faces, body-language poses and smooth pose changes, and a polished game room; brings the animated puppy rig with it (features/art2, docs/art2.md); on by
                         // default since December 2026 (the owner's decision): set art2: false in config.js to bring back the old drawings; remotely only off
  lessonClips: true,    // draft narrated lesson clips (static files in www/video/lessons/, clearly marked as drafts) on each lesson's first card, until a vet or behaviourist approves them (docs/lesson-clips.md)
  statusBanner: false,  // a dismissible service notice at the top of the app with config.js statusText, the same message as status.html; remotely only off (docs/status.md)
  pilotSurveys: false,   // with pilot: the closed pilot's entry and exit surveys in the app (offered to pilot participants, answers to pilot_survey_responses, 0043), the admin Pilot tab's Surveys section (docs/pilot-surveys.md); remotely only off
  guideLinks: false,     // the topic guides (www/guides/, scripts/seo-pages.mjs) link straight into a lesson (#lesson=N) instead of the Learn screen (#learn): features/guides/links.js; npm run seo after a change (docs/seo.md)
  onboarding2: true,     // the first run and first session, second version: meet the puppy first (it reacts to a tap or stroke), 3 skippable steps with a progress line, "About you" choices that tailor the Road's suggestions, the Road's next-step card with time estimates, stop celebrations, a welcome-back card, first-visit tab cards, one opt-in reminder (with nativePush) (docs/onboarding2.md); on by
                         // default since December 2026 (the owner's decision); set onboarding2: false in config.js to switch off; remotely only off
  launchKit: false,      // launch kit: the waitlist queue with invite links ("move up the queue"), share cards, campaign tags only with consent, launchAt countdown and "Start now" on join.html, the admin Launch tab (docs/launch-kit.md)
  wideLayouts: true,     // every screen size: tablet and desktop layouts (a side navigation rail, the Road beside its next stop, Learn's lessons beside the lesson, Me in two columns, the game's room beside its panel), landscape phones, hover and focus, the game's shortcut list (docs/devices.md); on by
                         // default since December 2026 (the owner's decision); set wideLayouts: false in config.js to switch off; remotely only off
  lifeEvents: true,      // life events in the puppy simulation (work day, family party, thunderstorm night, something it ate, weekend away) on the later key days and in the practice room; wording still a draft for the vet and behaviourist review (docs/life-events.md); on by
                         // default since December 2026 (the owner's decision); set lifeEvents: false in config.js to switch off; remotely only off
  lifeEvents2: false,    // 3 more draft life events, with lifeEvents (docs/life-events.md)
  weekendChallenge: false, // docs/weekend-challenge.md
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
