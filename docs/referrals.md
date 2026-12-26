# Referrals and gifting

Gift a pass, invite a friend, partner codes, and the limits that stop people gaming them. Built and **off** (the
`referrals` flag). Nothing here changes any price. **Since December 2026 gifts are paused**: the consumer price is a
monthly subscription ($6.99 a month, +$3 a month for a second person), and `content/en/prices.json` `gifts.onSale` is
false, so the gift screen says gifts are paused and the Worker's `/gift` refuses. Switched back on, a gift is
`gifts.months` months of the plan (3, an assumption) at the normal monthly price, paid once; gift passes must first
be made to end after those months (`docs/payments.md`).

| Part | Where |
| --- | --- |
| Database: tables, rules, limits, audit log, retention | `supabase/migrations/0033_referrals.sql`, checked by `supabase/tests/referrals_check.sql` |
| App: Me card, Invite a friend, `#ref=` links | `www/js/app/features/referrals/index.js` |
| App: Gift a pass, Your gifts | `www/js/app/features/referrals/gifts.js` |
| App: redeeming gift and partner codes | the backers module's redeem screen, `www/js/app/features/backers.js` (`#redeem=CODE`) |
| Admin console: Codes and referrals tab | `www/js/admin/referrals.js` |
| Payments Worker: gift checkout, refunds, partner codes | `worker/payments/src/index.ts` (`POST /gift`, the webhook), `src/codes.ts` (`databasePartnerCodes`) |
| Wording | `www/content/{en,de,cy}/strings-referrals.json`, new keys in `strings-backers.json` (de and cy are drafts) |
| Browser test | `tests/referrals.js` (stand-in database and Worker; also in `tests/a11y.js`) |

## What it does

**Gift a pass (website only).** A signed-in person chooses a pass, may add a short message (200 characters, no phone
numbers, emails or addresses, through the word filter) and the date they plan to give it, ticks an unticked box (the
code works once; until it is used they can ask for a refund, after which it stops working; LEGAL P81), and pays on
Stripe's page through the payments Worker's `POST /gift`. The Worker charges the market's normal price, never a price
test or a code discount. When Stripe confirms the payment, the webhook marks the gift paid; no pass is granted to the
buyer. In Your gifts the buyer asks for the code, which is made and shown **once** with a link that fills it in
(`#redeem=CODE`); the database keeps only a hash and the last 4 characters. A lost code can be replaced up to 3 times
(behind a confirm step; the old one stops working at once). We never send the code or the message: the date is a
reminder for the buyer. The recipient redeems it on the redeem screen, which shows the buyer's message. A refund or
chargeback before redemption revokes the code; after redemption the pass stays and the gift is flagged for an admin
(LEGAL P82). The buyer cannot redeem their own gift.

**Invite a friend.** Each account gets one random 10-character code; the link is `<site>#ref=CODE` and carries nothing
else. The screen shows counts only (joined, still to finish, thank-yous) and the rule. Following a link stores the
code on that device (`trialrun.referrals.v1`) and shows "A friend invited you"; nothing is linked until the person is
signed in and taps **Link the invite**. A thank-you is given only when the friend reaches the qualifying step (by
default: their certificate is issued), **never for signing up**.

**The reward rule is data and a placeholder.** `referral_rules` ships one row with `placeholder = true`: the reward is
the "Good neighbour" badge (no money, nothing unlocked), the step is the certificate, at most 3 thank-yous a month and
20 in all per person, and invites can be linked by accounts at most 30 days old. The app says "Not final" next to it.
The owner sets the real rule in the admin tab (reward: badge, lesson pack or discount; step: certificate, theory test
or holding a pass; the caps; whether the apps may show invites). A lesson pack or a discount is recorded in
`referral_rewards` but **nothing grants it yet**: that needs building once the owner decides what it is (LEGAL P80).

**Partner codes.** An admin issues a code to a rescue, breeder, club, council or vet practice (a name of an
organisation, never a person), with the pass it gives, a use limit (1 to 10,000) and a last day (up to 2 years). The
code is shown once. Each account can use it once; uses, limit and expiry are checked in the database, and the pass is
written there too. The partner may only be told counts: with the `partners2` flag on too, the partner portal's Cohort
tab shows each of the organisation's codes with its uses, 1 to 4 as "fewer than 5" and never who
(`partners2_code_counts`, 0039; `docs/followups.md`). 0033's exact `partner_code_counts` is no longer open to
signed-in people.

**Limits (all in 0033, never only in the app).**

- Rate limits: invite codes 5 failed tries in 15 minutes or 20 a day per account, and a pause for everyone after 300
  in 10 minutes; gift and partner codes share the backer codes' limits; at most 10 gifts started a day and 20
  waiting for payment.
- No self-referral: not your own link, not on a device that showed the referrer's link (a SHA-256 hash of the app's
  random install id), not on a device that already linked an invite, and not someone in the referrer's household.
- One thank-you per referred account and per household; caps per person per month and in all; accounts older than
  the rule allows cannot link an invite.
- Admins can revoke a referral (and its reward), switch off someone's link, revoke a gift (and the pass if used), and
  revoke a partner code. Every admin action needs a reason and goes in the admin audit log.
- `referral_audit` is append-only (a trigger refuses updates and deletes, except the 24-month purge).

**Retention** (`purge_referral_data()`; nightly, the same periods are items of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10)): gift messages
30 days after redemption, at cancel or revoke, if the buyer deletes their account first, and after 13 months; invite
attempts after 30 days; device hashes after 12 months; unpaid gifts after 7 days; log lines after 24 months. "Download
my data" includes a `referrals` section. LEGAL P83.

## Flag behaviour

- **Off (the default; `flags.js`, `config.js`; remote flags may only switch it off):** neither referral module is
  fetched, `#ref=` links are ignored and nothing is stored, Me is unchanged, the admin console has no Codes and
  referrals tab, and no referral or gift function is called. `backers.js` loads only with the `backers` flag, as
  before. The database functions exist (once 0033 is run) but nothing calls them; backer codes redeem exactly as
  before. `tests/referrals.js` section 1 checks this.
- **On:** Me gets "Gifts and friends". "Gift a pass" and "Your gifts" appear only with the `payments` flag on, a
  `paymentsUrl`, accounts on and outside the apps. "Invite a friend" needs accounts. "Redeem a code" opens the backers
  module's redeem screen, loaded by either flag; with only `referrals` on it redeems gift, partner and backer codes but
  shows none of the backer rewards (credits, vote, founding badge).
- **iOS and Android apps:** no gift buying at all, no code box (codes are redeemed on the website, as for backer
  codes), and Invite a friend only while the rule's `store_ok` is on. See `docs/store-review.md`, item 10.

## Owner steps

1. Decide the reward rule (LEGAL P80). Until then the placeholder stays, and the app says so.
2. Run `supabase/migrations/0033_referrals.sql` (after 0001 to 0029); its periods run in the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10), not the
   commented line at the end of the file.
3. Payments Worker, in Stripe **test mode** first: `GIFTS = "on"` and, for partner codes in the paywall's code box,
   `PARTNER_CODES = "on"` in `worker/payments/wrangler.toml`; redeploy. The Stripe webhook needs no new events.
4. Have the lawyer go through P80 to P84 (`docs/legal-review-list.md`), including the gift consent sentence and the
   privacy notice section "Gifts, invites and partner codes".
5. Have native speakers review the German and Welsh wording (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`).
6. Turn `referrals` on in `config.js` for the website. For store builds, check `docs/store-review.md` item 10 first.
7. In the admin console, save the reward rule, then issue partner codes as partnerships are agreed.

## What needs review

- Legal: P80 (reward and incentive rules), P81 (gift consent and refunds), P82 (refund after redemption), P83
  (retention and privacy notice), P84 (partner codes and store rules).
- Store rules: our reading of App Store Guidelines 3.1.1 and 3.1.3 and Google Play's payments policy (item 10).
- Not built yet: granting a lesson pack or a discount as a reward; emailing gift codes (deliberately not done: the buyer gives the code).
