# Kickstarter backer rewards

The in-app side of the Kickstarter rewards: backer codes, redeeming them, the founding-backer badge, the credits,
`www/supporters.html` and the founding backers' vote. Everything is behind the `backers` flag (off by default) and
needs accounts (Supabase in `www/config.js`). The campaign page itself is `www/back.html`; the tiers, names and
prices are in `www/data/backers.json`.
The page's pictures (`www/media/puppy-game-loop.gif`, `puppy-game-still.webp` and `back-road`, `back-training`,
`back-certificate.webp`) are taken from the app by `NODE_PATH=$(npm root -g) node scripts/back-media.mjs` (Playwright
and ffmpeg, on your own computer): rerun it after a rebrand or a change of look, then check the pictures' alt text in
`back.html` still describes them.

| Tier (`data/backers.json` id) | Pledge | What redeeming the code does |
|---|---|---|
| `thank-you` | £5 | A name on the supporters page, if the backer gives one and an admin approves it |
| `early-learner`, `learner` | £12, £15 | A Learner pass on the account |
| `early-household`, `household` | £20, £25 | A Household pass on the account |
| `founding-household` | £45 | A Household pass, the founding-backer badge, a name in the credits, the vote. Early access to test versions is sent by email (the codes CSV marks who gets it) |
| `founding-licence` | £99 | A year of the rescue or breeder partner plan on an organisation the backer owns in the partner portal, the badge, credits and the vote |
| `sponsor-rescue` | £250 | The badge, a name on the supporters page with the rescue, the vote. An admin puts a year of the rescue plan on the rescue the backer chose, once it has a partner account |

**Pricing change (December 2026), waiting for Ross:** with the monthly plan, the business pack proposes that the
£12 and £15 tiers give 3 months of the plan, the £20 and £25 tiers 3 months of the plan + second person, and the £45
tier 6 months (`trial-run-business/docs/pricing-change-2026-12-25.md`). Not built: redeeming a code still puts a
Learner or Household pass on the account with no end date. If Ross approves, backer passes need an end date
(legal list P165).

Code: `supabase/migrations/0019_backers.sql` (tables, the grant, retention), `www/js/app/features/backers.js` (the
app), `www/js/admin/backers.js` (the console's Backers tab), `www/supporters.html` and `www/js/supporters.js`.
Tests: `supabase/tests/backers_check.sql` and `tests/backers.js`. If a tier changes, change `data/backers.json`
and the `backer_tiers` rows in a new migration together (`tests/backers.js` checks they agree).

## After the campaign: importing backers and sending codes

Running the campaign and fulfilling rewards (the campaign dashboard, the import-only mode, emailing codes through the
email Worker, the launch list, campaign updates, the timeline and retention) is in `docs/kickstarter-operations.md`
(0028, the console's Campaign tab). The steps below are the 0019 way: codes made at import, for a mail-merge.

1. Run `0019_backers.sql` (after 0001 to 0005 and 0014) and switch on `backers` in `www/config.js` (accounts must be on).
2. On Kickstarter, open the Backer report and choose "Export all" (CSV). If the reward survey asked for a credit name,
   a rescue to sponsor or household emails, those answers are columns in the same file.
3. In the admin console (`/admin/`, an admin account), open **Backers** and choose the CSV. Check the column mapping
   the console guessed: backer number (or UID) and email are required; reward title, pledge amount, pledge status,
   credit name, rescue and household emails are optional. Leave "Only pledges with status collected" ticked.
4. Check each reward title's tier. Titles the console cannot match use the pledge amount; set anything that is not a
   reward (add-ons, merchandise) to "Skip". The preview lists how many codes each tier gets and why rows are left out.
5. Give a batch label (for example "Kickstarter 2027") and press **Make codes**, with a reason for the audit log.
   Importing the same file again skips backers already imported.
6. **Download the codes CSV straight away.** The codes are shown only this once: the database keeps a hash. The file
   has the backer number, email, tier, code, a redeem link (`<siteUrl>#redeem=CODE`), household emails from the
   survey and whether they get early access. Mail-merge it from your email tool, then delete the file.
7. Once every code is sent, press **Delete all backer emails** (type DELETE). Otherwise they are deleted on the
   timetable below.

The same redeem screen (`#redeem=CODE`, `backer_redeem`) also takes gift codes and partner codes when the `referrals`
flag is on (`docs/referrals.md`; 0033 wraps `backer_redeem`, and a code that is neither goes to this flow unchanged).
With only `referrals` on, the screen redeems codes but shows none of the backer rewards.

Support: find a backer by number, email or the last 4 characters of their code. **New code** replaces a lost code
(the old one stops working); **Revoke** (type REVOKE) is for a refunded pledge and also revokes the pass it gave.
For a sponsored rescue, **Give the licence** once the rescue has signed up in the partner portal (verify it in
Partners first). Names wait under **Names waiting for a decision**: approve, edit and approve, or reject. The word
filter's hits are only a hint. **The founding backers' vote**: create a poll (2 to 10 options) as a draft, open it,
close it; you see counts, voters see percentages after voting.

## For backers

Redeem in the app: Me, then **Redeem a backer code** (also on the paywall), or open the link from the email. The
code is 16 letters and numbers; case, spaces and dashes do not matter. Redeeming needs an account and the app being
signed in; signed out, the app keeps the code in the tab while they sign in. Store builds have no code box (the same
rule as partner codes): backers redeem on the website and the pass reaches the app through the account. A licence
code asks which organisation to use, or says to set one up in the partner portal first.

## Security

Codes are made on the server (`random_code(16)`: 80 bits from a 32-letter alphabet without 0/O or 1/I) and only their
SHA-256 hash is stored. Nobody can read the tables through the API; only the functions in 0019 can, and every admin
function needs the admin role and a reason (recorded in `admin_audit`). Redeeming is rate limited: 5 failed attempts
in 15 minutes or 20 a day per account, and a pause for everyone after 300 failed attempts in 10 minutes. The public
key can read only `backer_supporters`: approved names, their group and, for sponsors, the rescue.

## Personal data and retention

See `www/privacy.html` (sections 3, 4 and 7; LEGAL P33 to P35) and `docs/legal-review-list.md`.

- Imported: backer number, tier, email, and the survey's credit name and rescue. Nothing else in the CSV leaves the
  admin's browser; household emails are used only in the codes CSV and are never stored.
- Emails: deleted 30 days after the code is redeemed, 18 months after import if never redeemed, or all at once by an
  admin. Redemption attempts: 30 days. `purge_backer_data()` does this; nightly, the same periods are items of
  the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10) (not the commented pg_cron line at the end of 0019).
- If a backer deletes their account, the reward record stays (tier, that it was used) without the account, name or
  email; their vote stays counted without the account.
- Analytics (with consent only): `backer_code_redeemed` (the tier) and `backer_vote_cast`, never the code or option.
