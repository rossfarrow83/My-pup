/* Deployment settings for Pawprentice.
   Everything here is public (it ships to the browser), so never put a secret key in this file.
   Leave a value empty to switch that feature off: the app then works fully offline, as before. */
window.TR_CONFIG = {
  // Supabase project (accounts, progress sync, households, certificates, waitlist).
  // The anon key is designed to be public; row-level security in supabase/migrations protects the data.
  supabaseUrl: "",
  supabaseAnonKey: "",
  // Cloudflare Worker that answers "Ask about your puppy" (worker/ask). The Anthropic key lives in the Worker, not here.
  askUrl: "",
  // Cloudflare Turnstile site key for the waitlist form (spam protection).
  turnstileSiteKey: "",
  // Product analytics (PostHog, EU hosting) and error reporting (Sentry). Off when empty.
  posthogKey: "",
  posthogHost: "https://eu.i.posthog.com",
  sentryDsn: "",
  // Public address of the site, used in certificate QR codes and invite links.
  siteUrl: "https://rossfarrow83.github.io/My-pup/",
  // Payments (only used when flags.payments is on). Every secret key lives in the payments Worker (worker/payments).
  // paymentsUrl: the Worker's address. The RevenueCat keys are its public app-specific SDK keys, made to ship in apps.
  paymentsUrl: "",
  revenuecatIosKey: "",
  revenuecatAndroidKey: "",
  // With flags.paymentLinks: Stripe Payment Links instead of paymentsUrl (docs/launch-by-hand.md).
  paymentLinkPlan: "",
  paymentLinkSecondPerson: "",
  paymentLinkPortal: "",
  // Published contact (Apple 1.2): shown on support.html and delete-account.html. A placeholder until the support inbox is live.
  supportEmail: "support@trialrun.example",
  // Optional: a Worker or Edge Function that checks the Cloudflare Turnstile token on support.html's "Report a concern" form
  // and then saves the report. Turnstile shows on that form only when both this and turnstileSiteKey are set.
  concernUrl: "",
  // Optional, with flags.directory: the email Worker's /forms/directory address. provider-apply.html then shows the Turnstile
  // check (with turnstileSiteKey) and posts there; the Worker checks the token, then saves the application (docs/directory.md).
  directoryApplyUrl: "",
  // Emails (only used when flags.emails is on): the email Worker's address (worker/email), for the email preferences
  // page and the Me screen. Provider keys live in the Worker.
  emailUrl: "",
  // Insurer hand-off (only used when flags.insurer is on): the insurer Worker's address (worker/insurer).
  // Keep it off until the legal review in docs/insurer-handoff.md is done.
  insurerUrl: "",
  // Store readiness (docs/store-review.md). reviewUrl: the email Worker's /review/sign-in address, used only with
  // flags.reviewerDemo for the App Review demo sign-in. waitlistUrl: the email Worker's /forms/waitlist address, used
  // by join.html only when turnstileSiteKey is also set, so the Turnstile token is checked on the server before the
  // waitlist row is saved. appLinkHosts: extra hosts (a custom domain) whose links the app opens with flags.appLinks.
  reviewUrl: "",
  waitlistUrl: "",
  appLinkHosts: [],
  // Live households (only used when flags.liveHouseholds is on): the VAPID public key for Web Push reminders (worker/push).
  // It is public by design; the private key is a secret in the push Worker. Empty: browsers get no server reminders.
  vapidPublicKey: "",
  // Content-Security-Policy violation reports (only used when flags.cspReports is on): the reports Worker's /csp address
  // (worker/reports). The app sends a cleaned summary of each violation, never page addresses' queries or fragments.
  cspReportUrl: "",
  // The push Worker's address (worker/push). Used only by the admin console's Service health screen (its /health);
  // the app never calls it. Empty: shown as "Not set up".
  pushUrl: "",
  // Notifications (only used when flags.nativePush is on; docs/notifications.md): true once the iOS and Android apps are
  // set up for remote push (APNs key, Firebase project, android/app/google-services.json). Until then the apps never
  // register for push (on Android that would stop the app). scripts/native-config.mjs sets it for each release build:
  // Android when the Firebase file is there, iOS when App.entitlements has aps-environment (fastlane turns it off again if
  // the profile lacks Push). With nativePush, the app's Me card can also ask pushUrl's /native/test for a test push.
  nativePushReady: false,
  // Launch kit (only used when flags.launchKit is on; docs/launch-kit.md). launchAt: the public launch as an ISO date and
  // time with its offset, such as "2027-03-01T09:00:00+00:00"; before it join.html shows a countdown, from it join.html
  // says "Start now" instead of "Join the waitlist". Empty: no countdown, join.html stays a waitlist. launchStatus: one
  // short line shown at the top of join.html (for example during an incident); empty shows nothing.
  launchAt: "",
  launchStatus: "",
  // Pilot surveys (only used when flags.pilot and flags.pilotSurveys are on; docs/pilot-surveys.md): the pilot day the
  // exit survey is offered from (day 1 is the day the person's pilot code was used). It is also offered as soon as they
  // finish the course. A whole number from 1 to 365; anything else means 26.
  pilotExitDay: 26,
  // Kickstarter page (back.html, not linked from the app yet). kickstarterUrl: the campaign's address; set, the page
  // shows a plain "Back us on Kickstarter" link instead of the "Tell me when it launches" sign-up. kickstarterLaunch:
  // the launch date as an ISO date such as "2027-03-01"; shown when set. The goal and reward tiers: www/data/backers.json.
  kickstarterUrl: "",
  kickstarterLaunch: "",
  // Podcasts (docs/podcasts.md): true publishes the RSS feed (www/podcast/feed.xml, written by npm run podcast:feed from
  // approved episodes only) and shows "Subscribe" in Listen. Needs flags.podcasts too; with either off there is no feed.
  podcastFeed: false,
  // The feed's owner email (itunes:owner), which Apple Podcasts asks for when you submit the feed. Public in the feed.
  podcastOwnerEmail: "",
  // Remote switches (docs/release.md): a small JSON file read at start-up that can switch some flags on or off without a
  // release, within the rules in js/app/core/remote-flags.js (anything unsafe is refused). A relative address is the
  // copy deployed with this site; the iOS and Android builds point at the live site's copy (the release workflow sets
  // it). Empty: nothing is fetched. remoteFlagsTimeout: how long start-up waits for it, in milliseconds (default 1500).
  remoteFlagsUrl: "flags.json",
  // Launch mode: true for the public launch. Content that needs a vet, behaviourist or lawyer and is not approved
  // is then replaced by a "being checked" placeholder, and CI fails until it is approved (docs/content-review.md).
  launchMode: false,
  // Search engines (scripts/seo-pages.mjs, site-pages.mjs; docs/seo.md, docs/launch.md). Not read by the app. publish:
  // false keeps every page noindex and out of sitemaps; true indexes pages whose content is all approved (includeDrafts:
  // drafts too, not advised; siteDrafts: www/site/ only). Refused on a GitHub Pages or non-root address. npm run
  // launch sets it all (and launched: true). combos: places with breed-and-place pages. After a change: npm run seo.
  seo: { publish: false, includeDrafts: false, combos: ["eng", "sco", "wal", "ni"] },
  // The demo (docs/demo.md): npm run demo builds dist/demo/, the app with every feature flag on, sample data and no real
  // services, for showing to investors, partners and reviewers. Not read by the app. publish: true also publishes it at
  // /demo/ on GitHub Pages (.github/workflows/pages.yml); false (the default) keeps it off the site.
  demo: { publish: false },
  // Service status (docs/status.md): a notice about an incident or planned work, shown on status.html and, with
  // flags.statusBanner on, as a dismissible banner in the app. Plain text, one string ("The AI helper is down; we're on
  // it.") or one per language ({ en: "...", de: "...", cy: "..." }; missing languages show the English). Empty: no notice.
  statusText: "",
  signupMode: "open", // "invite": new accounts need a pilot code (docs/invite-signup.md)
  // Feature flags: work that is built but not launched. Defaults and how to add one: www/js/app/core/flags.js.
  flags: {
    payments: false,
    partnerPortal: false,
    reviewMode: false,
    cats: false,
    locales: ["en"],
    realtime: false,
    insurer: false,
    priceTest: false,
    withdrawalButton: false,
    meetups: false,
    emails: false,
    sim2: true,
    aiConsent: false,
    nativeShare: false,
    appLinks: false,
    reviewerDemo: false,
    liveHouseholds: false,
    analytics: false,
    serverMarking: false,
    cspReports: false,
    backers: false,
    pilot: false,
    adaptive: false,
    companion: false,
    animatedPuppy: false,
    checkins: false,
    seasons: false,
    seasonEvents: ["fireworks", "christmas", "summer"],
    replay: false,
    games2: false,
    directory: false,
    rescue: false,
    kitSim: false,
    experiments: false,
    nativePush: false,
    offlineHouseholds: false,
    referrals: false,
    lifecycle: false,
    soundEngine: true,
    partners2: false,
    podcasts: false,
    expertQA: false,
    ratingPrompt: false,
    deepLinks: false,
    videoHub: false,
    research: false,
    usEdition: false,
    regionalGerman: false,
    widgets: false,
    councilPortal: false,
    meGroups: true,
    art2: true,
    statusBanner: false,
    launchKit: false,
    pilotSurveys: false,
    lessonClips: true,
    guideLinks: false,
    onboarding2: true,
    lifeEvents: true,
    wideLayouts: true,
    lifeEvents2: false,
    weekendChallenge: false,
    paymentLinks: false,
    bigRoom: false,
    siteLangs: false,  // the website's German and Welsh pages public: hreflang, footer links (docs/sitelangs.md); then npm run site
    lifeEvents3: false,
    // with accounts: an open device takes in progress made on another, and never uploads over it (docs/device-sync.md)
    deviceSync: false,
    screenFirst: false
  }
};
