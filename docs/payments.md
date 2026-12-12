# Payments and the free tier

Trial Run is free to start. Two one-off passes unlock the rest: **pay once, no subscription**.

Everything here is behind the `payments` flag in `www/config.js`, **off by default**. With it off the app loads none of the payments content, registers no views, locks nothing and stores nothing (`tests/payments.js` checks that every main screen is identical to a copy of the app with the payments code removed).

| Pass | Who | UK | Germany, Austria | Switzerland |
|---|---|---|---|---|
| Learner pass | one person | £15 | €19.99 | CHF 19.90 |
| Household pass | up to 4 people in a household | £25 | €29.99 | CHF 29.90 |

Prices include VAT and come from `www/content/en/prices.json`, which the app and the payments Worker both read, so they never disagree. In the iOS and Android apps the price shown always comes from the store.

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
- the two passes, priced for where they live (website) or by the store (apps);
- **"Pay once. No subscription."**;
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

- **On the device:** `localStorage` key `trialrun.pay.v1` (separate from progress in `trialrun.v1`): web purchases (the Checkout session id), the store pass from RevenueCat, the passes read from the account, and a random install id for the price test.
- **In the account:** with accounts on (Supabase), the `entitlements` table (`supabase/migrations/0003_entitlements.sql`). People can read only their own rows. **Nobody can write from the app**: rows are written only by the payments Worker with the service role key, from the Stripe and RevenueCat webhooks.
- **Household pass:** covers the holder and up to 3 other members of their household (the first to join), through `household_pass_for_me()` in the database. For now the app does the gating on the device; the server enforces who is covered when people sign in, and full server-side gating comes later.
- **Signing in** attaches passes bought on this device before sign-in to the account (`/claim`), and in the apps logs RevenueCat in with the Supabase user id, so a pass bought in the app also works on the website and the other way round (Apple 3.1.3(b) multiplatform).

## Prices per market

`prices.json` has one entry per **country**, because the App Store and Google Play allow only one price per country:

| Market | Places | Learner | Household | Cancellation wording |
|---|---|---|---|---|
| `uk` (GB) | England, Scotland, Wales, Northern Ireland | £15 | £25 | UK |
| `de` (DE) | Lower Saxony, Bremen, Berlin, North Rhine-Westphalia | €19.99 | €29.99 | EU |
| `at` (AT) | Austria | €19.99 | €29.99 | EU |
| `ch` (CH) | Zurich, Fribourg, Neuchâtel, Basel-Stadt | CHF 19.90 | CHF 29.90 | UK-style (no statutory right; see lawyer) |
| `eu-later` | Ireland, France, Netherlands, Spain | not on sale yet | | |

Everywhere else (United States, New Zealand, somewhere else) uses the UK price (`otherPlaces: "uk"`). Set it to `"none"` to show "not on sale here yet" instead.

**Conflict in the business model: "rest of Germany".** The model has a lower price for the rest of Germany (€14.99 and €24.99 from month 22) next to €19.99 and €29.99 for Lower Saxony and Bremen. A store cannot charge two prices in one country, so the app charges **one German price** everywhere in Germany, Berlin and North Rhine-Westphalia included. Decide before month 22: one national price, or a separate product with different content.

### Web price test

With `flags.priceTest` on (and `payments`), each website install gets one Learner pass price from `priceTest.variants` (£10, £15 or £20 in the UK), picked from a hash of a random install id, so it never changes for that install. The variant is sent with `paywall_shown`, `purchase_started` and once as `price_test_assigned`. The Worker works out the amount from the variant key; the browser never sends an amount. Never in the apps (store prices are fixed per product). The Worker has its own `PRICE_TEST` switch, so both must be on.

## Website purchases (Stripe)

1. The person picks a pass and ticks the box (**not pre-ticked**) agreeing to start straight away and losing the 14-day right to cancel (UK) or withdraw (EU). Without the tick, the button stays disabled, and the Worker refuses too.
2. The Worker creates a Stripe Checkout session and the browser goes to Stripe's page, which repeats the wording next to the Pay button.
3. Stripe sends them back to `?checkout=<session id>#paid`. The app asks the Worker whether that session is paid, then unlocks. The session id is removed from the address bar.
4. Stripe emails the receipt. Its description repeats the consent.
5. Stripe's webhook writes the `entitlements` row (for signed-in people, or later when they sign in). A full refund or a chargeback revokes it; the app drops a refunded pass at its next daily check or on Restore purchases.

Cancelling at Stripe returns them to the paywall: "No payment was taken."

EU customers get a **"Withdraw from contract"** link on the paywall and the "Your pass" card. It opens a placeholder page; the real withdrawal function (required in the EU since 19 June 2026) is still to build.

See `worker/payments/README.md` for the Worker, its endpoints and deployment.

### Pilot and partner codes (website only)

- **Pilot codes** are Stripe promotion codes (for example `PILOT50`, 50% off). People enter them in the paywall's code box or on Stripe's page.
- **Partner codes** (for rescues and other partners) go through the `PartnerCodes` interface in `worker/payments/src/codes.ts`. It knows no codes until the partner portal provides them. A partner code is a discount or a free pass for a signed-in account.
- **Gifts and partner codes from the admin console** (the `referrals` flag, `docs/referrals.md`): a gift is bought through the Worker's `POST /gift` at the market's normal price (never a price test or discount; prices are unchanged) and gives a single-use code instead of a pass; a refund before it is used revokes the code. Partner codes issued in the admin tab are free-pass codes kept in the database (`PARTNER_CODES = "on"` lets the Worker's `/code` and `/redeem` read them). Both are website only, and both are off (`GIFTS` and `PARTNER_CODES` in `wrangler.toml`).

## In-app purchases (iOS and Android)

The apps use RevenueCat's Capacitor plugin (`@revenuecat/purchases-capacitor` 15.2, which supports Capacitor 8). It runs only when the `payments` flag is on **and** the app is running natively (`Capacitor.isNativePlatform()`).

**Store builds** (`storeBuild()` in `features/payments/store.js`, true in the native apps) never show web prices, Stripe, the code box, the price test, or any link or call to buy on the web (Apple 3.1.1, Google Payments policy). `tests/payments.js` checks all of this. iOS gets Apple's own offer-code sheet.

Products, the same ids on both stores, both **non-consumable** (one-time):

| Product id | Name | RevenueCat entitlements |
|---|---|---|
| `learner_pass` | Learner pass | `learner` |
| `household_pass` | Household pass | `learner` and `household` |

### App Store Connect

1. Agreements, Tax and Banking: accept the **Paid Apps** agreement, add the bank account and tax forms. Apply for the **Small Business Program** (15%).
2. Your app > Monetization > In-App Purchases > **+** > **Non-Consumable**: reference name "Learner pass", product id `learner_pass`. Then `household_pass`. Product ids are permanent.
3. For each: set the price (UK £15.00 or the nearest point, £14.99; Germany and Austria €19.99 and €29.99, set manually per storefront; Switzerland CHF 19.90 and 29.90, or the nearest point), add the display name and description in English and German, and a review screenshot of the paywall.
4. **Family Sharing: leave it off** for both. Once switched on it cannot be switched off, and the Household pass already shares through accounts.
5. Availability: only the launch countries (UK, Germany, Austria, Switzerland).
6. Users and Access > Integrations > **In-App Purchase** key: create one and upload it to RevenueCat. Add the App Store Server Notifications URL RevenueCat gives you.
7. Submit the products with the first app version that has the `payments` flag on. In the review notes, say that passes can also be bought on the website and unlock through the account (3.1.3(b)).

### Google Play Console

1. Set up a payments profile (merchant account).
2. Your app > Monetize > Products > **In-app products** > Create product: `learner_pass`, then `household_pass`. Set the default price and the country prices (UK £15.00, DE and AT €19.99 / €29.99, CH CHF 19.90 / 29.90). Activate both.
3. Countries: the launch countries only.
4. Create a service account with access to the Play Developer API, and give its JSON key to RevenueCat. Turn on real-time developer notifications with the Pub/Sub topic RevenueCat gives you.
5. Licence testers: add test accounts under Setup > License testing.

### RevenueCat

1. Create a project with an iOS app (bundle id) and an Android app (package name).
2. Products: import `learner_pass` and `household_pass` from both stores.
3. Entitlements: `learner` (attach both products) and `household` (attach `household_pass`).
4. API keys: copy the **public** app-specific SDK keys (`appl_...` and `goog_...`) into `www/config.js` as `revenuecatIosKey` and `revenuecatAndroidKey`. They are made to ship in apps. Never use the secret key in the app.
5. Integrations > Webhooks: `https://<payments worker>/webhooks/revenuecat` with the Authorization value from `REVENUECAT_WEBHOOK_AUTH` (see the Worker README).

## Switching it on

1. Run `supabase/migrations/0003_entitlements.sql` (after 0001 and 0002).
2. Deploy the payments Worker and set its secrets (`worker/payments/README.md`).
3. In `www/config.js`: `paymentsUrl` (the Worker's address), the RevenueCat public keys (for the apps), and `flags.payments: true`. Try it on a test copy of the site with Stripe test keys first.
4. Optionally `flags.priceTest: true` (website) with `PRICE_TEST = "on"` in the Worker.
5. For the apps: run `npx cap sync` after changing `config.js`, then build. Products must be approved by Apple before the paywall can sell them.

## Before launch: lawyer and accountant

**Lawyer:**

- The cancellation waiver wording (UK, EU and the German § 356(5) BGB form), in `strings-payments.json` and `worker/payments/src/consent.ts`. Both are marked as drafts.
- Whether the Swiss checkout should keep UK-style wording (Switzerland has no general withdrawal right for online purchases).
- The EU withdrawal function: the page behind "Withdraw from contract" is a placeholder.
- Whether partner or rescue codes redeemed on the website and then used in the iOS app are safe under Apple 3.1.1 and 3.1.3(b).
- The terms of sale and the free-versus-paid line, including that safety content stays free.
- The confirmation email: the Stripe receipt repeats the consent in its description; check that this is enough.

**Accountant:**

- VAT: UK prices include VAT; no UK VAT until registration (£90,000). EU consumer sales owe EU VAT from the first sale (non-Union OSS, or a merchant of record such as Stripe Managed Payments or Paddle). Swiss VAT from CHF 100,000 worldwide turnover. Stripe Tax is off until this is decided (`STRIPE_AUTOMATIC_TAX`).
- Whether to sell to the US and others at the UK price, or set `otherPlaces` to `"none"`.
- The price test: charging different prices for the same product needs to be fair and disclosed where required.
- Apple and Google price points (£15.00, CHF 19.90).
- B2B invoices and reverse charge.
