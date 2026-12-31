# Payments: the Worker

This folder is a small Cloudflare Worker for Pawprentice passes. It does four jobs:

Since December 2026 the consumer price is a **monthly subscription**: $6.99 a month for the plan (pass id `learner`), +$3 a month for an add-on seat for a second person (pass id `household`). See `docs/payments.md`.

1. **Web checkout.** The website (and B2B buyers using it) asks the Worker for a Stripe Checkout page for the monthly plan, with or without the second-person seat (a subscription with one or two monthly lines). Stripe hosts the card form, takes each month's payment and emails the receipts. **Manage subscription** opens Stripe's billing page (`POST /portal`).
2. **Stripe webhook.** When Stripe says a subscription Checkout completed, the Worker writes an `entitlements` row in Supabase (the subscription id as `payment_ref`). When the subscription ends (deleted, or unpaid after retries) the row ends (`revoke_reason = 'ended'`, 0052). A full refund or a chargeback of an older one-off payment still revokes by payment intent.
3. **RevenueCat webhook.** When someone subscribes in the iOS or Android app, RevenueCat tells the Worker, which writes the same kind of row; renewals replace it, expiry or a store refund ends it. So web and app share the plan once people sign in.
4. **Codes and claims.** Checks pilot codes (Stripe promotion codes) and, later, partner codes; attaches passes bought before sign-in to the account.

Every key lives in the Worker as a Cloudflare secret. None is ever in the app, in `www/config.js`, or in this repo. The app never sees the Supabase service role key: only this Worker writes passes, and the database refuses writes from anyone else (`supabase/migrations/0003_entitlements.sql`).

**If you are not a developer:** hand this page to whoever sets it up. It needs a Cloudflare account, a Stripe account, the Supabase project, and (for the apps) a RevenueCat account. See `docs/payments.md` for the whole picture, including the App Store and Google Play steps.

---

## Endpoints

| Path | Who calls it | What it does |
|---|---|---|
| `POST /checkout` | the website | `{pass, market, variant?, code?, consent: true, requestId}`. Works out the price from `www/content/en/prices.json` (never from the browser), refuses without the consent tick, and returns `{url}` of a Stripe Checkout page. `requestId` is the Stripe idempotency key, so a double tap makes one session |
| `GET /session?id=cs_...` | the website, after Stripe sends people back, and once a day | `{paid, refunded, ended, renews, pass, market}` from the session's subscription: `paid` while it is active (or past due while Stripe retries), `ended` (and `refunded`, for older app versions) once it is cancelled and run out, unpaid or expired. No email or card details |
| `POST /portal` | the website, Me, Manage subscription | `{ref: cs_...}`: Stripe's billing page for that subscription's customer (cancel, change card), coming back to `#me`. Like `/session`, whoever holds the session id (kept on the buyer's device) can use it |
| `POST /code` | the website | `{code}` → `{ok, kind, percentOff?, amountOff?}` for a pilot (Stripe promotion) code or a partner code |
| `POST /redeem` | the website, signed in | partner free-pass codes (none exist until the partner portal does) |
| `POST /gift` | the website, signed in (only with `GIFTS = "on"`) | `{gift, market, consent: true, requestId}`: a Stripe Checkout page for a gift the buyer started in the database (`gift_create`, 0033). The pass comes from the database, the price from `prices.json` (never a price test or a code). The message and send date never reach Stripe. See `docs/referrals.md` |
| `POST /withdraw` | the website, signed in or not (only with `WITHDRAWAL = "on"`) | The EU withdrawal function (`docs/withdrawal.md`, `src/withdrawal.ts`, `supabase/migrations/0056_withdrawal.sql`): `{name, email, pass, ref?, locale?, requestId}`. Records the statement first (the database stamps the time and queues the acknowledgement email), then ends the subscription bought on that device (`ref`, a Checkout session id) or the signed-in account's own plan: at once within 14 days of it starting, otherwise at the end of the month paid for. An email address alone never ends a subscription. Refunds only as `WITHDRAWAL_REFUND` says (off as shipped). Returns `{ok, reference, receivedAt, outcome, refund}`. `requestId` makes a double tap one statement |
| `POST /claim` | the website and the apps, signed in | `{refs: [...]}`: Checkout session ids or RevenueCat anonymous ids held on the device. Attaches those passes to the account if they have no account yet |
| `POST /webhooks/stripe` | Stripe | signature checked with `STRIPE_WEBHOOK_SECRET` (HMAC-SHA256, 5-minute tolerance) |
| `POST /webhooks/revenuecat` | RevenueCat | `Authorization` header checked against `REVENUECAT_WEBHOOK_AUTH` |

"Signed in" means the app sends `Authorization: Bearer <Supabase access token>`; the Worker asks Supabase who it belongs to.

**Idempotency.** Each webhook event id is recorded in `payment_events` after it is handled; a repeat is answered with `{duplicate: true}` and changes nothing. Grants are one row per Checkout session or store transaction, and a repeated or late "paid" event never brings back a refunded pass. If the database is down the webhook answers 500, so Stripe and RevenueCat retry.

**Ending and refunds.** Stripe: `customer.subscription.deleted`, or `customer.subscription.updated` to `canceled`, `unpaid` or `incomplete_expired`, ends the plan; a cancellation for the end of the period changes nothing until then. Refunding a month does not end the plan: cancel the subscription in Stripe to end it (also after a chargeback). `charge.refunded` (full) and `charge.dispute.created` still revoke rows found by payment intent (older one-off passes). RevenueCat: `EXPIRATION` ends the plan; `CANCELLATION` only when it is a refund (`cancel_reason` `CUSTOMER_SUPPORT`), otherwise it means auto-renew was turned off and access goes on to the end of the period.

**Logs.** One JSON line per checkout, webhook and claim: event type, pass, market, outcome. Never names, emails, card details, IP addresses or tokens.

## Set it up

You need Node.js 22 or later. All commands run in this folder (`worker/payments`).

1. **Install and log in to Cloudflare**

   ```
   npm install
   npx wrangler login
   ```

2. **Run the database migration.** In the Supabase SQL editor, run `supabase/migrations/0003_entitlements.sql` (after 0001). See `supabase/README.md`.

3. **Settings in `wrangler.toml`** (`[vars]`, not secret): `SUPABASE_URL` (your project address), `SITE_URL` (the app's public address, ending in `/`), `ALLOWED_ORIGINS` (the site's origin; add `capacitor://localhost,https://localhost` once the apps use accounts, for `/claim`). Leave `PRICE_TEST`, `STRIPE_AUTOMATIC_TAX` and `STRIPE_TERMS_CONSENT` as `"off"` until you need them.

4. **Secrets.** Each command asks you to paste the value. Use Stripe **test** keys (`sk_test_...`) first.

   ```
   npx wrangler secret put STRIPE_SECRET_KEY            # Stripe dashboard > Developers > API keys > Secret key
   npx wrangler secret put STRIPE_WEBHOOK_SECRET        # from step 6
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY    # Supabase > Project Settings > API > service_role (secret)
   npx wrangler secret put REVENUECAT_WEBHOOK_AUTH      # a long random string you also paste into RevenueCat (step 7)
   ```

   **Never** commit these, put them in `www/config.js`, paste them in chat, or put them in a GitHub issue. If one leaks, roll it in the Stripe, Supabase or RevenueCat dashboard and run `wrangler secret put` again.

5. **Deploy**

   ```
   npx wrangler deploy
   ```

   It prints the address, for example `https://trial-run-payments.<you>.workers.dev`. Put that in `www/config.js` as `paymentsUrl`.

6. **Stripe webhook.** Stripe dashboard > Developers > Webhooks > Add endpoint: `https://<worker>/webhooks/stripe`, with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded` and `charge.dispute.created`. Copy its signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`. Do this once in test mode and again in live mode (each has its own secret).

7. **RevenueCat webhook** (only for the apps). RevenueCat > Project > Integrations > Webhooks: URL `https://<worker>/webhooks/revenuecat`, Authorization header value = the same string as `REVENUECAT_WEBHOOK_AUTH`. Send a test event: the Worker answers 200 and ignores it.

8. **Stripe settings.**
   - **Receipts:** Settings > Customer emails > "Successful payments" on. Stripe then emails a receipt for every Checkout payment. Add the business name, address and support email under Settings > Public details (the receipt shows them).
   - **Refunds:** Settings > Customer emails > "Refunds" on.
   - **Subscriptions:** Settings > Billing > Customer portal: allow cancelling **at the end of the billing period**, allow updating the payment method, no plan switching; add the terms and privacy links. Settings > Billing > Subscriptions and emails: turn on emails for successful payments and failed payments, and Stripe's retries for failed payments.
   - **Pilot codes:** Products > Coupons > New (for example 50% off, once), then add a customer-facing promotion code such as `PILOT50`, with an expiry and a usage limit. The website's code box and Checkout's own "Add promotion code" link both accept it. These are web-only: the apps never show a code box.
   - **Terms tick on Checkout (optional):** add the terms URL under Settings > Public details, then set `STRIPE_TERMS_CONSENT = "on"`.
   - **VAT:** see `docs/payments.md`. Prices include VAT (`tax_behavior: inclusive`). Turn on Stripe Tax and set `STRIPE_AUTOMATIC_TAX = "on"` only after the accountant has said how VAT is registered.

9. **Try it in test mode.** With `paymentsUrl` set and the `payments` flag on in a test copy of the site, subscribe with Stripe's test card `4242 4242 4242 4242`, any future date and any CVC. You land back on the app with the plan. In Supabase, Table Editor > entitlements shows a row with `sandbox = true` and the `sub_...` id as `payment_ref`. Open Me, Your plan, Manage subscription and cancel: nothing changes until the period ends. Cancel it "immediately" in the Stripe dashboard instead: the row gets `revoked_at` and `revoke_reason = 'ended'`, and the app drops the plan at its next check. Stripe's test clocks can run a subscription through renewals.

## Test

```
npm install
npx vitest run
npx tsc --noEmit
```

Stripe and Supabase are replaced by one fake `fetch` with an in-memory entitlements table: no network and no keys. The tests cover the monthly prices per market and the price test (stand-in variants), the subscription Checkout (one or two monthly lines), `/session` from the subscription, `/portal`, subscription endings, the consent rule, idempotent checkout, pilot and partner codes, signature checks (missing, wrong, tampered, stale), grants, repeats, refunds, chargebacks, claims, and the RevenueCat events. `test/withdrawal.test.ts` covers `/withdraw`: off unless switched on, the field checks, matching only by device or account, within and after 14 days, already ended, Stripe or the database failing, repeats, the refund settings and the logs.

## Gifts and partner codes from the admin console (referrals flag)

Both are off until you set them in `wrangler.toml` and have run `supabase/migrations/0033_referrals.sql`:

- `GIFTS = "on"`: `POST /gift`, and in the Stripe webhook a paid gift session calls `gift_mark_paid` (it grants no
  pass: the recipient gets one when they redeem the code), and a full refund or chargeback that matches no pass calls
  `gift_refunded` (an unredeemed gift's code stops working; a redeemed one is flagged for an admin). Try it in Stripe
  test mode first.
- `PARTNER_CODES = "on"`: the `PartnerCodes` provider becomes `databasePartnerCodes` (`src/codes.ts`), so codes an admin
  issued in the console's "Codes and referrals" tab also work in the website's code box. The database checks the
  limit, the expiry and once per account, and writes the pass itself.

## The EU withdrawal function (withdrawalButton flag)

Off until you set `WITHDRAWAL = "on"` in `wrangler.toml` and have run `supabase/migrations/0056_withdrawal.sql`. The
acknowledgement email goes through the email Worker (`worker/email`), so it is only sent once that Worker's `SENDING` is
on. `WITHDRAWAL_REFUND` stays `"off"` until the lawyer has answered P174: a withdrawal in time is then marked `review`
and a person decides about the refund in Stripe. `"full"` refunds the latest paid invoice in full through Stripe's
invoice payments; check that call against Stripe's current API in test mode before using it. Statements the Worker could
not finish (`outcome` `not_found` or `cancel_failed`, or `refund` `review` or `refund_failed`) are for a person: Supabase,
Table Editor, `withdrawal_requests`, then set `handled_at` and `handled_note`. See `docs/withdrawal.md`.

## Partner codes (later)

`src/codes.ts` defines `PartnerCodes`, with `find(code)` and `redeem(code, userId)`. Until the partner portal exists, the Worker uses `NO_PARTNER_CODES`, which knows no codes. The partner portal workstream replaces it with a provider that reads its own table; a partner code is either a discount (a Stripe coupon id applied at checkout) or a free pass granted to a signed-in account.
