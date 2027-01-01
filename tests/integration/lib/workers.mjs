/* The payments, ask, email and push Workers in Miniflare (workerd, the same runtime as Cloudflare), each on its own port.
   Bundled from worker/<name>/src/index.ts with esbuild (as wrangler does), configured like their wrangler.toml with
   test values, and with every outgoing request sent to stubs.outbound (lib/stubs.mjs). */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import fs from "node:fs";
import { TEST_KEYS } from "./stubs.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..", "..");
const require = createRequire(import.meta.url);
/* esbuild comes from the app's own devDependencies (npm ci at the root). */
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));

async function bundle(name) {
  /* Only the default export (the handler), as wrangler does: workerd treats every other named export of the entry
     module (constants, helpers exported for the unit tests) as an entry point and refuses to start. */
  const entry = path.join(ROOT, "worker", name, "src", "index.ts");
  const out = await esbuild.build({
    stdin: { contents: `import worker from ${JSON.stringify(entry)};\nexport default worker;\n`, resolveDir: path.dirname(entry), loader: "js" },
    bundle: true, write: false, format: "esm", target: "es2022", platform: "browser",
    conditions: ["workerd", "worker", "browser"], mainFields: ["browser", "module", "main"],
    external: ["node:*", "cloudflare:*"],
    /* The ask Worker's Anthropic SDK: from worker/ask/node_modules when installed, else from this suite's own. */
    nodePaths: [path.join(ROOT, "worker", name, "node_modules"), path.join(HERE, "..", "node_modules")],
    logLevel: "silent"
  });
  return out.outputFiles[0].text;
}

/* Starts the four Workers. urls: { supabase, site, origin }. push: the push Worker's keys (stubs.pushTestKeys()).
   Returns { payments, ask, email, push, close, mf, cron }. */
export async function startWorkers({ ports, urls, supabase, stubs, push }) {
  const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "brand.json"), "utf8"));
  const common = { compatibilityDate: "2026-12-01", outboundService: stubs.outbound };
  const defs = {
    payments: {
      port: ports.payments,
      bindings: {
        ALLOWED_ORIGINS: urls.origin, SITE_URL: urls.site, SUPABASE_URL: supabase.url, PRICE_TEST: "off",
        STRIPE_AUTOMATIC_TAX: "off", STRIPE_TERMS_CONSENT: "off",
        STRIPE_SECRET_KEY: TEST_KEYS.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: TEST_KEYS.STRIPE_WEBHOOK_SECRET,
        REVENUECAT_WEBHOOK_AUTH: TEST_KEYS.REVENUECAT_WEBHOOK_AUTH, SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey
      }
    },
    ask: {
      port: ports.ask, compatibilityFlags: ["nodejs_compat"], kvNamespaces: ["RATE_LIMIT"],
      bindings: { ALLOWED_ORIGINS: urls.origin, RATE_LIMIT_PER_HOUR: "100", EFFORT: "low", ANTHROPIC_API_KEY: TEST_KEYS.ANTHROPIC_API_KEY }
    },
    email: {
      port: ports.email,
      bindings: {
        SENDING: "on", EMAIL_PROVIDER: "resend", EMAIL_FROM: "Pawprentice <hello@trialrun.test>", EMAIL_FROM_MARKETING: "Pawprentice <news@trialrun.test>",
        REPLY_TO: "support@trialrun.test", COMPANY_NAME: "Pawprentice Test Ltd", COMPANY_ADDRESS: "1 Test Street, Testville, TE1 1ST",
        SITE_URL: urls.site, WORKER_URL: `http://127.0.0.1:${ports.email}/`, ALLOWED_ORIGINS: urls.origin,
        SUPABASE_URL: supabase.url, SUPABASE_ANON_KEY: supabase.anonKey, SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
        REMINDERS_NEED_CONSENT: "off", PASS_RECEIPTS: "off", POSTMARK_STREAM: "outbound", POSTMARK_BROADCAST_STREAM: "broadcast",
        MODERATOR_EMAIL: "", REVIEW_DEMO: "off", TURNSTILE_HOSTNAMES: "",
        RESEND_API_KEY: TEST_KEYS.RESEND_API_KEY, UNSUBSCRIBE_SECRET: TEST_KEYS.UNSUBSCRIBE_SECRET
      }
    },
    /* Reminders for shared live trials (docs/live-households.md, docs/notifications.md): sending on, with all three
       adapters set up with this run's made-up keys, and Apple's sandbox (a development build's tokens). */
    push: {
      port: ports.push,
      bindings: {
        PUSH_SENDING: "on", SUPABASE_URL: supabase.url, SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
        VAPID_PUBLIC_KEY: push.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: push.VAPID_PRIVATE_KEY, VAPID_SUBJECT: "mailto:push@pawprentice-integration.example.test",
        ESCALATE_AFTER_MIN: "10", MAX_SENDS: "40",
        APNS_KEY: push.APNS_KEY, APNS_KEY_ID: "ITKEY00001", APNS_TEAM_ID: "ITTEAM0001", APNS_TOPIC: brand.appId, APNS_ENV: "sandbox",
        FCM_PROJECT_ID: "pawprentice-integration", FCM_SERVICE_ACCOUNT: push.FCM_SERVICE_ACCOUNT
      }
    }
  };
  const running = {};
  try {
    for (const [name, d] of Object.entries(defs)) {
      const script = await bundle(name);
      const { port, ...worker } = d;
      /* Miniflare 5 still takes the familiar (v4) options through its converter. */
      const mf = new Miniflare(convertV4MiniflareOptions({
        host: "127.0.0.1", port, verbose: !!process.env.IT_VERBOSE,
        ...common, ...worker, name, modules: true, script
      }));
      const url = await mf.ready;
      running[name] = { mf, url: String(url).replace(/\/$/, "") };
    }
  } catch (e) {
    await Promise.all(Object.values(running).map((r) => r.mf.dispose().catch(() => {})));
    throw e;
  }
  return {
    ...Object.fromEntries(Object.entries(running).map(([k, v]) => [k, v.url])),
    mf: Object.fromEntries(Object.entries(running).map(([k, v]) => [k, v.mf])),
    /* Runs a Worker's cron handler now, as Cloudflare would on schedule. */
    async cron(name, cron) {
      const w = await running[name].mf.getWorker();
      return w.scheduled({ cron, scheduledTime: new Date() });
    },
    close: () => Promise.all(Object.values(running).map((r) => r.mf.dispose().catch(() => {})))
  };
}
