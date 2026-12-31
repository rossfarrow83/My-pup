# Payments and the free tier

Pawprentice is free to start. **The monthly plan** unlocks the rest: a monthly subscription, cancel any time.

> **Changed in December 2026.** The owner replaced the one-off passes (Learner £15, Household £25; €19.99 / €29.99;
> CHF 19.90 / 29.90) with a monthly subscription in US dollars: **$6.99 a month** for one person, and **+$3 a month to
> add a second person** (the add-on seat; $9.99 a month in all). Selling starts through a Revolut payment link the
> owner makes, outside this app; the app's own payments stay off (`payments` flag) and in Stripe test mode until the
> lawyer and accountant items below are done. What changed and why: the business pack's
> `docs/pricing-change-2026-12-25.md`. Legal items P161 to P166 (`docs/legal-review-list.md`).

Everything here is behind the `payments` flag in `www/config.js`, **off by default**. With it off the app loads none of the payments content, registers no views, locks nothing and stores nothing (`tests/payments.js` checks that every main screen is identical to a copy of the app with the payments code removed).

| Choice (pass id in the code) | Who | Website price (every market, for now) | Product ids |
|---|---|---|---|
| Monthly plan (`learner`) | one person | **$6.99 a month** | Stripe: the `plan_monthly` line; stores: `plan_monthly` |
| Monthly plan + second person (`household`) | the subscriber and one more person in their household | **+$3 a month for a second person** ($9.99 a month in all) | Stripe: the plan line + the `second_person_monthly` line; stores: `plan_monthly_second_person` |

The pass ids `learner` and `household` are kept on purpose: the database, households, partner codes, backers and
the admin console all use them, so nothing else had to change. Only what they mean and cost changed.

Prices include any VAT and come from `www/content/en/prices.json` (`plan`, `seat`, in cents; `billing.interval`
"month"; `products`), which the app and the payments Worker both read, so they never disagree. In the iOS and
Android apps the price shown always comes from the store, in the person's own currency. Every market is in US dollars
for now (the owner's choice); whether to charge pounds, euros and francs on the website is a decision for the owner
and the accountant (Stripe can show local currencies; check its current options).

**What the paywall says** (`strings-payments.json`, drafts for the lawyer, P161 and P162): "$6.99 a month",
"+$3 a month for a second person", "A monthly subscription. Cancel any time.", that it renews every month on the
same date until cancelled, that access lasts to the end of the paid month after cancelling, how to cancel (website:
Me, Your plan, Manage subscription; apps: the store's subscriptions), the 14-day right to cancel or withdraw and how
the tick affects it (website only), and links to the terms and the privacy notice (Apple 3.1.2 asks for both).

## What is free and what needs a pass

`www/content/en/access.json` lists every road item, plus three extra gates (`live`, `practice`, `test`), in exactly one of three lists. `tests/payments.js` fails if a road item is missing or in two lists.

| List | Gates | What it means |
|---|---|---|
| **free** | `match`, `wee`, `l1`, `l2`, `l3`, `trial`, `ctype` | Stop 1 (the breed matcher and lessons 1 and 2), the first toilet trip, lesson 3, and the quick trial; on the kitten course, the home questions |
| **safety** (always free) | `l6`, `l11`, `ad`, `place` | See below |
| **pass** | `l4`, `l5`, `l7`–`l10`, `l12`, `snack`, `sit`, `walk`, `live`, `practice`, `mc`, `hz`, `rd`, `cert`, `cat-litter`, `cat-scratch`, `cat-wand`, `cat-read` | The other lessons, the games (puppy and kitten), the live trial, practice questions, the three-part test and the certificate |

The kitten course (`cats` flag) uses the same gates: its lessons are `l1`–`l12` too, so kitten lessons 6 (what poisons cats) and 11 (when something is wrong) are safety content and always free. A pass is stored apart from progress, so one pass covers the puppy and the kitten course.

### Safety content is never behind the paywall

These stay free for everyone, always:

- **When to phone the vet now** (lesson 11, "When something is wrong") and the emergency signs in it.
- **Foods and medicines that poison dogs, and calling the vet straight away** (lesson 6).
- **The rules where you live**: the law card on the Learn screen and stop 7's law item.
- **Spot the dodgy advert**: how to tell a puppy farm or a scam advert.
- **The handover checklist for your place** ("Before the puppy comes home"). It sits on the Pass screen, which needs a pass, so the paywall in front of the certificate shows the checklist itself, fully usable.
- The Ask box's emergency answer (the Ask box is not gated at all).

The code enforces this as well as the data file: anything in the safety list is never locked, even if someone also adds it to the pass list by mistake (`access.js`, `gateNeedsPass`). A test checks this.

**The certificate always needs a pass.**

## The paywall

The paywall opens only when someone taps something that needs a pass, or follows a link to it (for example `#test`). Locked buttons show a small lock with a screen-reader label "needs a pass". Road stops where everything needs a pass show a lock; partly locked stops say so on the stop screen. Nothing pops up on its own.

It shows:

- which stop they reached and what a pass includes;
- the monthly plan and the second-person add-on, priced for where they live (website) or by the store (apps; the add-on
  shown as the difference between the two store prices);
- how the subscription renews and how to cancel, the 14-day right (website), the terms and privacy links;
- **Restore purchases** (also on the "Your pass" card in Me);
- on the website only, a pilot or partner code box;
- what stays free, safety first.

If someone's place is not on sale yet (Ireland, France, the Netherlands, Spain), it says "not on sale in <place> yet" and shows no price.

### Analytics

No personal data: no names, emails, user ids, session ids or tokens.

| Event | Properties |
|---|---|
| `paywall_shown` | `stop` (road stop id), `gate`, `channel` (web, app_store, play_store), `market` (web), `price_test` and `variant` (web price test) |
| `purchase_started` | `pass`, `channel`, `market`, `variant` |
| `purchase_completed` | `pass`, `channel`, `market` |
| `purchase_restored` | `pass`, `channel` |
| `price_test_assigned` | `test`, `variant` (once per install) |

## Where passes live

- **On the device:** `localStorage` key `trialrun.pay.v1` (separate from progress in `trialrun.v1`): web subscriptions (the Checkout session id, used to check the subscription and to open Stripe's billing page), the store pass from RevenueCat (active entitlements only), the passes read from the account, and a random install id for the price test.
- **In the account:** with accounts on (Supabase), the `entitlements` table (`supabase/migrations/0003_entitlements.sql`). People can read only their own rows. **Nobody can write from the app**: rows are written only by the payments Worker with the service role key, from the Stripe and RevenueCat webhooks.
- **The second person (add-on seat):** a `household` row covers the holder and the **first one** other member of their household to join, through `household_pass_for_me()` (changed from three others to one by `supabase/migrations/0052_subscriptions.sql`). On a shared phone it covers the subscriber and one more person sharing it.
- **Ending:** a subscription that is cancelled and runs out, goes unpaid after Stripe's retries, or expires in the store ends its row (`revoke_reason = 'ended'`, 0052). A newer row for the same subscription (a renewal in the store, or a move between the plan and the plan + second person) ends the older ones, so only one is ever active. For now the app does the gating on the device; the server enforces who is covered when people sign in, and full server-side gating comes later.
- **Signing in** attaches passes bought on this device before sign-in to the account (`/claim`), and in the apps logs RevenueCat in with the Supabase user id, so a pass bought in the app also works on the website and the other way round (Apple 3.1.3(b) multiplatform).

## Prices per market

`prices.json` has one entry per **country**, because the App Store and Google Play allow only one price per country:

| Market | Places | Plan | Second person | Cancellation wording |
|---|---|---|---|---|
| `uk` (GB) | England, Scotland, Wales, Northern Ireland | $6.99 a month | +$3 a month | UK |
| `de` (DE) | Lower Saxony, Bremen, Berlin, North Rhine-Westphalia | $6.99 a month | +$3 a month | EU |
| `at` (AT) | Austria | $6.99 a month | +$3 a month | EU |
| `ch` (CH) | Zurich, Fribourg, Neuchâtel, Basel-Stadt | $6.99 a month | +$3 a month | UK-style (no statutory right; see lawyer) |
| `eu-later` | Ireland, France, Netherlands, Spain | not on sale yet | | |

Everywhere else (United States, New Zealand, somewhere else) uses the UK price (`otherPlaces: "uk"`). Set it to `"none"` to show "not on sale here yet" instead.

A store cannot charge two prices in one country, so the app charges **one price per country** (the old "rest of Germany" lower price no longer applies: one US dollar price everywhere for now).

### Web price test

With `flags.priceTest` on (and `payments`), each website install gets one plan price from `priceTest.variants`, picked from a hash of a random install id, so it never changes for that install. The variant is sent with `paywall_shown`, `purchase_started` and once as `price_test_assigned`. The Worker works out the amount from the variant key; the browser never sends an amount. Never in the apps (store prices are fixed per product). The Worker has its own `PRICE_TEST` switch, so both must be on. **`variants` is empty since the move to the monthly plan** (test `plan-2027a`): the old £10 / £15 / £20 one-off variants no longer apply, and there is no test until the owner chooses monthly prices to test. A variant replaces the plan's price; the add-on seat is never tested.

## Website purchases (Stripe)

1. The person picks the plan (or the plan + second person) and ticks the box (**not pre-ticked**) agreeing to start straight away and losing the 14-day right to cancel (UK) or withdraw (EU), while keeping the right to cancel the subscription at any time. Without the tick, the button stays disabled, and the Worker refuses too.
2. The Worker creates a Stripe Checkout session in **subscription mode**: one line for the plan ($6.99 a month) and, for the second person, a second line for the seat ($3 a month), both `recurring: month`, inline `price_data` (no products need making in the Stripe dashboard). Stripe's page repeats the consent and the renewal terms next to the Pay button.
3. Stripe sends them back to `?checkout=<session id>#paid`. The app asks the Worker whether that session's subscription is live (active, or past due while Stripe retries), then unlocks. The session id is removed from the address bar.
4. Stripe emails a receipt each month. The subscription's description repeats the consent and renewal terms.
5. Stripe's webhook (`checkout.session.completed`) writes the `entitlements` row, with the subscription id as `payment_ref` (for signed-in people, or later when they sign in). `customer.subscription.deleted`, or `customer.subscription.updated` to `canceled`, `unpaid` or `incomplete_expired`, ends it. Cancelling "at the end of the period" changes nothing until the period ends. The app drops an ended plan at its next daily check or on Restore purchases.
6. **Manage subscription** (Me, Your plan) asks the Worker's `POST /portal` for Stripe's billing page for that subscription's customer; people cancel or change their card there and come back to `#me`.

**Owner steps in Stripe (test mode first):** Settings, Billing, Customer portal: allow cancelling, set cancellations to happen **at the end of the billing period** (the paywall promises access until the end of the paid month), allow updating the payment method, do not allow switching plans (the app has no portal products), and add the terms and privacy links. Add `customer.subscription.updated` and `customer.subscription.deleted` to the webhook endpoint's events, next to the existing ones. Refunds: refunding one month's invoice does not end the plan; cancel the subscription in Stripe to end it (the row ends with the `customer.subscription.deleted` event). For a chargeback, cancel the subscription too.

Cancelling at Stripe returns them to the paywall: "No payment was taken."

EU customers get a **"Withdraw from contract here"** link on the paywall and the "Your plan" card. With the `withdrawalButton` flag (off as shipped) it opens the EU withdrawal function: two steps ("Withdraw from contract here", then "Confirm withdrawal here"), no sign-in needed, the statement recorded with the time received (`POST /withdraw`, 0056), the subscription ended where it can be found, and an acknowledgement emailed. See `docs/withdrawal.md` (legal items P173 to P175). With the flag off it still opens the placeholder page.

See `worker/payments/README.md` for the Worker, its endpoints and deployment.

### Payment Links, without the Worker (website only; `paymentLinks` flag, off)

For launching with no Stripe secret key anywhere (`docs/launch-by-hand.md`, section 4). With `flags.payments` **and**
`flags.paymentLinks` on, `features/payments/links.js` replaces the Worker's checkout on the website's paywall: the same
two choices at the plain prices (no price test, no code box), and, for a **signed-in** person, the same waiver tick,
then "Continue to secure payment" opens the Stripe Payment Link from `config.js` (`paymentLinkPlan`, or
`paymentLinkSecondPerson` for the plan with the add-on) with `?client_reference_id=<account id>` added (Stripe's
documented Payment Link parameter, to check; no email or name in the address). Only `https://buy.stripe.com/<id>`
addresses are used; anything else counts as not set. Signed out: "Sign in first". Accounts off: subscribing is not
offered. Never in a store build. A link's "after payment" address of `<site>/?paylink=done#paywall` shows "switched on
by hand". In Me, a plan on the account gets **Manage subscription** to `paymentLinkPortal` (Stripe's customer portal
login link, `https://billing.stripe.com/p/login/<id>`).

**What it cannot do:** no webhook and no secret, so nothing unlocks by itself and nothing ends by itself. An admin
grants the pass in the admin console (Purchases, Grant; `admin_grant_pass`, 0005, recorded with a reason in the audit
log) after each payment, and revokes it when Stripe shows the subscription ended. Until the owner is ready to sell,
the pilot stays free (`payments` off) with invite codes (`docs/pilot.md`, `docs/invite-signup.md`). Legal items
P167 to P169. With `paymentLinks` off (as shipped) nothing here is fetched and the paywall is byte for byte as before
(`tests/paylinks.js`).

### Pilot and partner codes (website only)

- **Pilot codes** are Stripe promotion codes (for example `PILOT50`, 50% off). People enter them in the paywall's code box or on Stripe's page.
- **Partner codes** (for rescues and other partners) go through the `PartnerCodes` interface in `worker/payments/src/codes.ts`. It knows no codes until the partner portal provides them. A partner code is a discount or a free pass for a signed-in account.
- **Gifts and partner codes from the admin console** (the `referrals` flag, `docs/referrals.md`): a gift is bought through the Worker's `POST /gift` at the market's normal price (never a price test or discount; prices are unchanged) and gives a single-use code instead of a pass; a refund before it is used revokes the code. Partner codes issued in the admin tab are free-pass codes kept in the database (`PARTNER_CODES = "on"` lets the Worker's `/code` and `/redeem` read them). Both are website only, and both are off (`GIFTS` and `PARTNER_CODES` in `wrangler.toml`).

## In-app purchases (iOS and Android)

The apps use RevenueCat's Capacitor plugin (`@revenuecat/purchases-capacitor` 15.2, which supports Capacitor 8). It runs only when the `payments` flag is on **and** the app is running natively (`Capacitor.isNativePlatform()`).

**Store builds** (`storeBuild()` in `features/payments/store.js`, true in the native apps) never show web prices, Stripe, the code box, the price test, or any link or call to buy on the web (Apple 3.1.1, Google Payments policy). `tests/payments.js` checks all of this. iOS gets Apple's own offer-code sheet.

Products, the same ids on both stores, both **auto-renewable monthly subscriptions in one subscription group** ("Pawprentice"):

| Product id | Name | Price (base, USD) | RevenueCat entitlements |
|---|---|---|---|
| `plan_monthly` | Monthly plan | $6.99 a month | `learner` |
| `plan_monthly_second_person` | Monthly plan + second person | $9.99 a month (the plan + the $3 seat) | `learner` and `household` |

A store subscription cannot carry an add-on line the way a Stripe subscription can, so in the apps the second person
is the **higher level of the same group**; the stores then handle upgrades (straight away, prorated) and downgrades
(at renewal) and cancelling. The paywall shows the add-on as the difference between the two store prices ("+£2.50 a
month for a second person" in a stand-in). The app reads **active** entitlements only, so access ends when the store
subscription lapses; RevenueCat's `managementURL` opens the store's own subscription page from Me.

The RevenueCat webhook: `INITIAL_PURCHASE`, `RENEWAL`, `UNCANCELLATION` write a row per store transaction with the
original transaction id as `payment_ref` (the newest ends the others); `CANCELLATION` is auto-renew turned off (access
goes on) unless `cancel_reason` is `CUSTOMER_SUPPORT` (a refund: ends it now); `EXPIRATION` ends it.

### App Store Connect

1. Agreements, Tax and Banking: accept the **Paid Apps** agreement, add the bank account and tax forms. Apply for the **Small Business Program** (15%).
2. Your app > Monetization > **Subscriptions**: create a subscription group "Pawprentice", then two auto-renewable subscriptions, duration 1 month: `plan_monthly` ("Monthly plan", level 2) and `plan_monthly_second_person` ("Monthly plan + second person", level 1, the higher one). Product ids are permanent.
3. For each: set the base price in US dollars ($6.99 and $9.99) and let Apple make the other storefronts' prices from it (check the UK, Germany, Austria and Switzerland prices it picks, and change them by hand if the owner wants), add the display name and description in English and German, and a review screenshot of the paywall. Apple's subscription rules (3.1.2): the paywall shows the price per month, that it renews, how to cancel, and links to the terms and the privacy notice; also add the terms (EULA) and privacy links to the App Store listing.
4. **Family Sharing: leave it off** for both. Once switched on it cannot be switched off, and the second person already shares through accounts.
5. Availability: only the launch countries (UK, Germany, Austria, Switzerland).
6. Users and Access > Integrations > **In-App Purchase** key: create one and upload it to RevenueCat. Add the App Store Server Notifications URL RevenueCat gives you.
7. Submit the subscriptions with the first app version that has the `payments` flag on. In the review notes, say that the plan can also be bought on the website and unlocks through the account (3.1.3(b)). Small Business Program: 15% on subscriptions too (check the current rate when applying).

### Google Play Console

1. Set up a payments profile (merchant account).
2. Your app > Monetize > Products > **Subscriptions** > Create subscription: `plan_monthly`, then `plan_monthly_second_person`, each with one auto-renewing base plan billed every month. Set the base price ($6.99 and $9.99) and let Google make the country prices (check UK, DE, AT and CH). Activate both. Google's service fee on subscriptions is 15% (check the current rate).
3. Countries: the launch countries only.
4. Create a service account with access to the Play Developer API, and give its JSON key to RevenueCat. Turn on real-time developer notifications with the Pub/Sub topic RevenueCat gives you.
5. Licence testers: add test accounts under Setup > License testing.

### RevenueCat

1. Create a project with an iOS app (bundle id) and an Android app (package name).
2. Products: import `plan_monthly` and `plan_monthly_second_person` from both stores.
3. Entitlements: `learner` (attach both products) and `household` (attach `plan_monthly_second_person`).
4. API keys: copy the **public** app-specific SDK keys (`appl_...` and `goog_...`) into `www/config.js` as `revenuecatIosKey` and `revenuecatAndroidKey`. They are made to ship in apps. Never use the secret key in the app.
5. Integrations > Webhooks: `https://<payments worker>/webhooks/revenuecat` with the Authorization value from `REVENUECAT_WEBHOOK_AUTH` (see the Worker README).

## Switching it on

1. Run `supabase/migrations/0003_entitlements.sql` (after 0001 and 0002) and, for the monthly plan, `0052_subscriptions.sql`.
2. Deploy the payments Worker and set its secrets (`worker/payments/README.md`).
3. In `www/config.js`: `paymentsUrl` (the Worker's address), the RevenueCat public keys (for the apps), and `flags.payments: true`. Try it on a test copy of the site with Stripe test keys first.
4. Optionally `flags.priceTest: true` (website) with `PRICE_TEST = "on"` in the Worker.
5. For the apps: run `npx cap sync` after changing `config.js`, then build. Products must be approved by Apple before the paywall can sell them.

## Before launch: lawyer and accountant

**Lawyer:**

- The cancellation waiver wording (UK, EU and the German § 356(5) BGB form), in `strings-payments.json` and `worker/payments/src/consent.ts`. Both are marked as drafts. For the subscription: P161 to P166 (renewal and cancelling wording, the 14-day right on renewals, the DMCC Act 2024 subscription rules, deleting an account does not cancel a subscription, gifts and Kickstarter rewards).
- Whether the Swiss checkout should keep UK-style wording (Switzerland has no general withdrawal right for online purchases).
- The EU withdrawal function (`withdrawalButton` flag, off): P173 to P175 in `docs/legal-review-list.md`, `docs/withdrawal.md`.
- Whether partner or rescue codes redeemed on the website and then used in the iOS app are safe under Apple 3.1.1 and 3.1.3(b).
- The terms of sale and the free-versus-paid line, including that safety content stays free.
- The confirmation email: the Stripe receipt repeats the consent in its description; check that this is enough.

**Accountant:**

- Charging in US dollars: whether UK and EU consumers should be charged in their own currency instead (Stripe can; the stores set local prices from the US base price), and how US-dollar income is booked.
- VAT: prices include any VAT; no UK VAT until registration (£90,000). EU consumer sales owe EU VAT from the first sale (non-Union OSS, or a merchant of record such as Stripe Managed Payments or Paddle). Swiss VAT from CHF 100,000 worldwide turnover. Stripe Tax is off until this is decided (`STRIPE_AUTOMATIC_TAX`).
- Whether to sell to the US and others at the UK price, or set `otherPlaces` to `"none"`.
- The price test: charging different prices for the same product needs to be fair and disclosed where required.
- Apple and Google price points for $6.99 and $9.99 in each storefront.
- B2B invoices and reverse charge.

## Gifts and backer rewards under the monthly plan

- **Gifts** (`referrals` flag, off) are **paused**: `prices.json` `gifts.onSale` is false, the gift screen says so, and
  the Worker's `/gift` answers `not_on_sale`. When switched back on, a gift is `gifts.months` months of the plan paid
  once (3 is an assumption, about the old one-off pass's value), at the normal monthly price times the months. Before
  switching on, gift passes must end after those months: the database grants them with no end date today.
- **Kickstarter backer rewards** (`backers`, 0019) still grant a pass with no end date, as promised to backers. The
  business pack lists, for the owner, how the tiers that gave a one-off pass could become months of the plan; the
  app's reward wording (`strings-backers.json`, `www/data/backers.json`) changes only once he approves.
- **Partner codes and licences** for rescues and breeders are unchanged: a partner code still gives the plan free,
  with no end date.
