#!/usr/bin/env node
/* npm run provision:stripe: the monthly plan's products and prices in Stripe, and the webhook to the payments Worker,
   over HTTPS only (docs/provision.md). Works with a test key or a live key (a live key also needs --live).
   1. Says which mode the key is in (test or live) from Stripe itself.
   2. Products and prices, each found by its lookup key, made only if missing, never changed or deleted:
        "<brand name> monthly"  lookup key plan_monthly            US$6.99 (699 cents) a month
        "Second person monthly" lookup key second_person_monthly   US$3.00 (300 cents) a month
      The brand's name is read from www/brand.json when a product is made; a product is found again by its metadata
      (provision_product = the lookup key), never by its name, so a rebrand does not make new ones (rename an
      existing product in the dashboard if wanted: Products, the product, Edit).
      The lookup keys and amounts are checked against www/content/en/prices.json first; if they differ it stops. An
      existing price with that lookup key but another amount or interval stops it too (it is never changed).
      Prices include any tax (tax_behavior inclusive), as the Worker's Checkout does.
   3. The webhook endpoint <payments Worker>/webhooks/stripe with the six events docs/payments.md needs. Made once; its
      signing secret goes straight into the Worker's STRIPE_WEBHOOK_SECRET (never shown or saved). An existing endpoint
      gets any missing events added (none removed).
   4. If STRIPE_SECRET_KEY (a real sk_/rk_ key of the same mode) is in the environment and the Worker has none, it goes
      into the Worker too. Otherwise it says how to add it in the Cloudflare dashboard.
   5. Public ids go into deploy/stripe.json (prices, products, webhook id, and STRIPE_PUBLISHABLE_KEY if given), per mode.
     npm run provision:stripe -- --domain trialrun.example --dry-run
     npm run provision:stripe -- --domain trialrun.example                 (test key)
     npm run provision:stripe -- --domain trialrun.example --live          (live key)
   Options: --domain DOMAIN (the zone whose Cloudflare account has the payments Worker; not needed once www/brand.json
   has it), --replace-webhook (delete our endpoint and make it again, when the Worker lost its secret), --root DIR.
   Tokens: STRIPE_API_KEY and CLOUDFLARE_API_TOKEN, or none through the network proxy. */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { pathToFileURL } from "url";
import { STRIPE } from "./endpoints.mjs";
import { Stop, client, defaultDeps, guardBranch, form, readText, realEnv, launchBrand } from "./lib.mjs";
import { putSecret, workerTarget } from "./cloudflare.mjs";
import { main } from "../golive/lib.mjs";

export const EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "customer.subscription.updated",
  "customer.subscription.deleted", "charge.refunded", "charge.dispute.created"];
export const IDS_REL = "deploy/stripe.json";
/* What the owner decided (December 2026): the plan and the second-person seat, monthly, in US dollars. The plan's
   product is named after the brand (www/brand.json) when it is made. */
export const ITEMS = [
  { part: "plan", name: (L) => L.name + " monthly", amount: 699 },
  { part: "seat", name: () => "Second person monthly", amount: 300 }
];
/* The metadata key products and prices are found by, and the start of the idempotency keys: fixed, not the brand's
   name, so they are the same before and after a rebrand. */
export const META = "provision_product";

/* The lookup keys and amounts, checked against prices.json so the two can never disagree. */
export function items(root, L) {
  const p = JSON.parse(readText(root, "www/content/en/prices.json"));
  if (!p.billing || p.billing.interval !== "month" || p.billing.currency !== "USD") throw new Stop("www/content/en/prices.json no longer says monthly in USD; the Stripe prices are not made until this script is updated to match.");
  const uk = (p.items || []).find((m) => m.id === (p.otherPlaces || "uk")) || (p.items || [])[0];
  return ITEMS.map((it) => {
    const lookup = p.products && p.products[it.part];
    if (!lookup) throw new Stop("www/content/en/prices.json has no products." + it.part + ".");
    if (!uk || uk[it.part] !== it.amount) throw new Stop("www/content/en/prices.json says " + it.part + " is " + (uk && uk[it.part]) + " cents, not " + it.amount + ". Prices are the owner's decision: nothing was made.");
    return Object.assign({}, it, { lookup, name: it.name(L) });
  });
}
const fine = (pr, it) => pr.active && pr.unit_amount === it.amount && pr.currency === "usd" && pr.type === "recurring" && pr.recurring && pr.recurring.interval === "month" && (pr.recurring.interval_count || 1) === 1;

async function allProducts(st) {
  const outList = [];
  let after;
  for (let i = 0; i < 20; i++) {
    const page = await st.get(STRIPE.products(), { query: Object.assign({ limit: "100" }, after ? { starting_after: after } : {}) });
    outList.push(...(page.data || []));
    if (!page.has_more || !page.data.length) break;
    after = page.data[page.data.length - 1].id;
  }
  return outList;
}

export const NEEDS = {
  token: "STRIPE_API_KEY (the secret key, test first) and the Cloudflare token - or nothing, through the network proxy; STRIPE_SECRET_KEY only if the Worker's key is to be set from here",
  makes: ["2 products and 2 monthly prices", "the webhook to the payments Worker", "deploy/stripe.json"]
};

export async function provisionStripe(opts = {}, depsIn = {}) {
  const deps = defaultDeps(depsIn);
  const { out, root, env, secrets } = deps;
  const dry = !!opts.dry;
  const L = launchBrand(root, opts, deps);
  const its = items(root, L);
  out(L.name + ": Stripe (prices and the webhook)" + (dry ? " - DRY RUN: nothing is contacted or changed" : ""));
  if (dry) {
    out.step("1. Mode");
    out.plan("ask Stripe whether the key is test or live (a live key also needs --live)");
    out.step("2. Products and prices (found by lookup key; never changed or deleted)");
    for (const it of its) out.plan("\"" + it.name + "\": lookup key " + it.lookup + ", " + it.amount + " US cents a month, tax inclusive");
    out.step("3. Webhook");
    out.plan("<payments Worker>/webhooks/stripe with " + EVENTS.join(", ") + "; its signing secret straight into the Worker's STRIPE_WEBHOOK_SECRET");
    out.step("4. The Worker's Stripe key");
    out.plan("STRIPE_SECRET_KEY into the Worker only if it is in the environment (a real key) and the Worker has none; otherwise how to add it by hand");
    out.step("5. Public ids");
    out.plan("price, product and webhook ids (and STRIPE_PUBLISHABLE_KEY if given) into " + IDS_REL + ", under test or live");
    out("\nNeeds: " + NEEDS.token);
    return { dry: true };
  }

  guardBranch(root);
  const st = client("stripe", deps);
  const post = (p, body, key) => st.post(p, { body: form(body), contentType: "application/x-www-form-urlencoded", idempotencyKey: key });

  /* 1. Mode. */
  out.step("1. Mode");
  const bal = await st.get(STRIPE.balance());
  const mode = bal && bal.livemode ? "live" : "test";
  if (mode === "live" && !opts.live) throw new Stop("This is a LIVE Stripe key: real money. Run again with --live when you mean it (start with the test key). Nothing was changed.");
  out.ok("Stripe " + mode.toUpperCase() + " mode");
  const sk = realEnv(env, "STRIPE_SECRET_KEY", /^(sk|rk)_(test|live)_/);
  if (sk && !sk.includes("_" + mode + "_")) throw new Stop("STRIPE_SECRET_KEY in the environment is a " + (mode === "live" ? "test" : "live") + " key, but this run is in " + mode + " mode. Use keys from the same mode. Nothing was changed.");
  const pk = realEnv(env, "STRIPE_PUBLISHABLE_KEY", /^pk_(test|live)_/);
  if (pk && !pk.startsWith("pk_" + mode + "_")) throw new Stop("STRIPE_PUBLISHABLE_KEY is not a " + mode + " key. Nothing was changed.");

  /* 2. Products and prices. */
  out.step("2. Products and prices");
  const q = its.map((it) => "lookup_keys[]=" + encodeURIComponent(it.lookup)).join("&") + "&limit=10";
  const found = ((await st.get(STRIPE.prices(), { query: q })) || {}).data || [];
  const ids = { prices: {}, products: {} };
  let products = null;
  for (const it of its) {
    const pr = found.find((x) => x.lookup_key === it.lookup);
    if (pr) {
      if (!fine(pr, it)) throw new Stop("Stripe already has a price with the lookup key " + it.lookup + " (" + pr.id + ") but it is " + (pr.active ? "" : "archived, ") + pr.unit_amount + " " + pr.currency + (pr.recurring ? " every " + pr.recurring.interval : " once") + ", not " + it.amount + " usd a month. This never changes or deletes a price: look at it in the dashboard. Nothing more was changed.");
      out.ok(it.name + ": " + pr.id + " (" + it.amount + " cents a month)");
      ids.prices[it.lookup] = pr.id; ids.products[it.lookup] = typeof pr.product === "string" ? pr.product : pr.product.id;
      continue;
    }
    products = products || await allProducts(st);
    let prod = products.find((p) => p.active && p.metadata && p.metadata[META] === it.lookup);
    if (prod) out.ok("product \"" + prod.name + "\" " + prod.id);
    else {
      prod = await post(STRIPE.products(), { name: it.name, metadata: { [META]: it.lookup } }, "provision-product-" + it.lookup + "-" + mode);
      out.made("product \"" + it.name + "\" " + prod.id);
    }
    const price = await post(STRIPE.prices(), { product: prod.id, unit_amount: it.amount, currency: "usd", recurring: { interval: "month" }, lookup_key: it.lookup, tax_behavior: "inclusive", metadata: { [META]: it.lookup } },
      "provision-price-" + it.lookup + "-" + it.amount + "-" + mode);
    if (!fine(price, it)) throw new Stop("Stripe made the price " + price.id + " but it does not read back as " + it.amount + " usd a month. Look at it in the dashboard.");
    out.made(it.name + ": " + price.id + " (" + it.amount + " cents a month, lookup key " + it.lookup + ")");
    ids.prices[it.lookup] = price.id; ids.products[it.lookup] = prod.id;
  }

  /* 3. Webhook. */
  out.step("3. Webhook to the payments Worker");
  const cf = client("cloudflare", deps);
  const target = await workerTarget(cf, root, "payments", out, { domain: L.domain });
  const url = target.url + "/webhooks/stripe";
  const hooks = ((await st.get(STRIPE.webhookEndpoints(), { query: { limit: "100" } })) || {}).data || [];
  let hook = hooks.find((h) => h.url === url);
  let secretState = "still missing (see above)";
  const hasSecret = target.secrets.includes("STRIPE_WEBHOOK_SECRET");
  if (hook && !hasSecret && opts.replaceWebhook) {
    await st.del(STRIPE.webhookEndpoint(hook.id));
    out.change("deleted the old endpoint " + hook.id + " (--replace-webhook)");
    hook = null;
  }
  if (hook) {
    const missing = EVENTS.filter((e) => !(hook.enabled_events || []).includes(e) && !(hook.enabled_events || []).includes("*"));
    if (missing.length) {
      await post(STRIPE.webhookEndpoint(hook.id), { enabled_events: (hook.enabled_events || []).concat(missing) });
      out.change("endpoint " + hook.id + ": events added: " + missing.join(", "));
    } else out.ok("endpoint " + hook.id + " -> " + url);
    if (hook.status === "disabled") out.warn("the endpoint is disabled in Stripe: turn it back on (Developers, Webhooks).");
    if (hasSecret) { secretState = "set"; out.ok("STRIPE_WEBHOOK_SECRET is set on " + target.script); }
    else out.warn("the Worker has no STRIPE_WEBHOOK_SECRET, and Stripe shows an endpoint's secret only when it is made. Run again with --replace-webhook, or copy the signing secret from Stripe (Developers, Webhooks, the endpoint, Reveal) into the Worker by hand.");
  } else {
    const made = await post(STRIPE.webhookEndpoints(), { url, enabled_events: EVENTS, description: L.name + " payments Worker", metadata: { provision: "payments-worker" } });
    if (!made.secret) throw new Stop("Stripe made the endpoint " + made.id + " but returned no signing secret. Delete it in Stripe and run again.");
    secrets.add(made.secret);
    try { await putSecret(cf, target.acct, target.script, "STRIPE_WEBHOOK_SECRET", made.secret); }
    catch (e) { await st.del(STRIPE.webhookEndpoint(made.id)).catch(() => {}); throw e; }
    hook = made;
    secretState = "set now";
    out.made("endpoint " + made.id + " -> " + url + " (" + EVENTS.length + " events); its signing secret put straight into " + target.script + " (not shown or saved)");
  }

  /* 4. The Worker's own Stripe key. */
  out.step("4. The Worker's Stripe key");
  if (target.secrets.includes("STRIPE_SECRET_KEY")) out.ok("STRIPE_SECRET_KEY is set on " + target.script + " (make sure it is the " + mode + " key)");
  else if (sk) { secrets.add(sk); await putSecret(cf, target.acct, target.script, "STRIPE_SECRET_KEY", sk); out.made("STRIPE_SECRET_KEY set on " + target.script + " from the environment (not shown or saved)"); }
  else {
    out.todo("put the Stripe " + mode + " secret key into the Worker: Cloudflare dashboard, Workers & Pages, " + target.script + ", Settings,");
    out("          Variables and Secrets, Add, type Secret, name STRIPE_SECRET_KEY, paste the key from Stripe (Developers, API keys), Deploy.");
  }

  /* 5. Public ids. */
  const file = path.join(root, IDS_REL);
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { saved = {}; }
  const before = JSON.stringify(saved);
  saved.about = "Public Stripe ids made by npm run provision:stripe (docs/provision.md), per mode. Not secret. The payments Worker builds its Checkout lines from www/content/en/prices.json and does not read these: they are for the dashboard, reports and checking.";
  saved[mode] = Object.assign({}, saved[mode] || {}, { prices: ids.prices, products: ids.products, webhookEndpoint: hook.id, webhookUrl: url, events: EVENTS }, pk ? { publishableKey: pk } : {});
  if (JSON.stringify(saved) !== before) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(saved, null, 2) + "\n"); out.change(IDS_REL + " (" + mode + "): price, product and webhook ids" + (pk ? " and the publishable key" : "")); }
  else out.ok(IDS_REL + " already up to date");
  out("\nWhat goes where:");
  out("  price ids      " + Object.entries(ids.prices).map(([k, v]) => k + "=" + v).join(", ") + "  -> saved in " + IDS_REL + "; nothing else needs them today");
  out("                 (the Worker charges from prices.json with Checkout price_data, so the amounts match by design)");
  out("  webhook        " + hook.id + " -> " + url);
  out("  Worker secrets STRIPE_WEBHOOK_SECRET " + secretState + "; STRIPE_SECRET_KEY " + (target.secrets.includes("STRIPE_SECRET_KEY") || sk ? "set" : "still for you (above)"));
  out("Left for a person (Stripe dashboard): Settings, Billing, Customer portal - cancel at the end of the period, update payment method on, no plan switching, terms and privacy links (docs/payments.md).");
  return { mode, ids, webhook: hook.id };
}

export const OPTIONS = { domain: { type: "string" }, live: { type: "boolean" }, "replace-webhook": { type: "boolean" }, "dry-run": { type: "boolean" }, root: { type: "string" }, help: { type: "boolean", short: "h" } };
export function optsFrom(v) { return { dry: !!v["dry-run"], domain: v.domain, live: !!v.live, replaceWebhook: !!v["replace-webhook"] }; }

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: OPTIONS }).values; } catch (e) { console.error(e.message + "\nSee: npm run provision:stripe -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    await provisionStripe(optsFrom(v), v.root ? { root: path.resolve(v.root) } : {});
    return 0;
  });
}
