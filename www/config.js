/* Deployment settings for Trial Run.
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
  // Launch mode: true for the public launch. Content that needs a vet, behaviourist or lawyer and is not approved
  // is then replaced by a "being checked" placeholder, and CI fails until it is approved (docs/content-review.md).
  launchMode: false,
  // Feature flags: work that is built but not launched. Defaults and how to add one: www/js/app/core/flags.js.
  flags: {
    payments: false,
    partnerPortal: false,
    reviewMode: false,
    cats: false,
    locales: ["en"],
    realtime: false,
    insurer: false,
    priceTest: false
  }
};
