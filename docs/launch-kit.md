# Launch kit (`launchKit` flag, off)

Tools for a waitlist-then-launch plan: a waitlist people can move up by inviting friends, a picture to share their
place, campaign tags recorded only with consent, a countdown and a "Start now" switch on `join.html`, a status line
for incidents, and a Launch tab in the admin console. It reuses what is there: the waitlist form and table
(`join.html`, `waitlist`, double opt-in from `docs/emails.md`), the email Worker's `/forms/waitlist` route with
Turnstile, the analytics consent and catalogue (`docs/analytics.md`) and the app's share card (`features/share.js`).

Nothing here is a promise of numbers. The referral bonus and cap are **assumptions** (5 places per confirmed friend,
up to 10 friends) until an admin saves them in the Launch tab; the waitlist page says "not final" until then.

## With the flag off (the shipped config)

- `join.html` is exactly as before: `js/pages.js` adds nothing, the form posts the same six fields to the same place,
  nothing is kept in the browser (tests/launch-kit.js section 1, tests/pages.js).
- The app does not fetch `features/launch/` or its wording; the share card carries the site's address.
- The admin console has no Launch tab and never calls the launch functions.
- The email Worker's `/forms/waitlist` ignores `launch: true` unless its `LAUNCH_KIT` variable is `on`.
- `core/remote-flags.js` may only switch the flag **off** remotely.
- Migration 0042 is harmless with the flag off: every waitlist row gets an opaque invite code (one more table, no
  change to what `join.html` sends), and the hourly limit reads its number from `launch_settings` (300, as before).

## What it does with the flag on

**join.html** (`js/launch/join.js`, `js/launch/card.js`, `launch.css`, added by `js/pages.js` only with the flag):

1. **Status line**: `config.js launchStatus`, a line of plain text at the top (`role="status"`), for incidents
   ("Confirmation emails are running late"). Empty: nothing shown.
2. **Countdown**: with `config.js launchAt` in the future, "Pawprentice opens on 3 Mar 2026, 09:00 (UK time)" and
   "Opens in 1 day and 23 hours" (`role="timer"`, updated every 15 seconds; no animation).
3. **Start now**: from `launchAt` on (also while the page is open: the countdown switches it), the heading becomes
   "Start now", the form is put away and a "Start now" button opens the app. A confirmation link from an email still
   works after launch.
4. **Public count**: "At least N people have joined and confirmed" from `launch_public_count()`: confirmed people,
   one per address, rounded down to a multiple of 5; nothing under 5.
5. **A friend's invite**: `join.html?invite=CODE` says so above the form ("Joining with it moves them up the queue.
   It tells them nothing about you"), with "Join without the invite". The code is kept on the device for 30 days
   (disclosed; removable there) and dropped once used.
6. **Campaign tags**: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` are read once and taken out of the
   address bar. They are kept and sent with the sign-up only with consent: the app's usage statistics consent on
   this device (`campaign_consent: "analytics"`) or the optional, unticked box the page adds when there are tags
   ("Also record which link brought me here (only its campaign tag, "insta / week-1")", `"form"`). Without consent
   they are in memory for that page load and then gone.
7. **The queue card** after joining, after confirming and when coming back on the same phone: "You are number 7 of
   1,240 in the queue" (only once confirmed, and only when 5 or more are confirmed), confirmed friends, the rule,
   the invite link with Copy, and **Share my place**: an optional first name, then a 1080 x 1080 PNG drawn in the
   browser (the plate, the brand, "Amy is number 7 in the queue", the tagline, the link) with alt text saying the
   same. Phones with a share sheet that takes pictures get Share; others get Download plus the share sheet for the
   link where there is one, and Copy. Nothing is uploaded to make the picture.

**The queue** (0042 `launch_queue()`): confirmed sign-ups only (double opt-in), each address once (its earliest
confirmed row). Score = join order − bonus × min(confirmed friends, cap); place = order by score, then join order. A
friend counts when they joined with the link, confirmed, and used a different address. The person's place is read
with a **status key** kept on their phone (a secret; only its hash is in the database; up to 3 per sign-up, a new
one at each confirmation). The invite code is public and opaque: 10 characters, no personal data, and it does not
reveal anyone's place. Since 0049 (`docs/security-review-2.md`), `launch_status()` works the queue out once per call
(the answers are exactly as before), and a confirmed sign-up's keys together may ask **30 times a minute**: the next
calls that minute fail with `too_many_requests` and `join.html` shows its "could not check" line until the minute is
over. The count sits on the sign-up's `waitlist_queue` row (`status_calls`, `status_window`) and goes with it. An
unknown, malformed or unconfirmed key is never counted and still answers "pending", so the limit says nothing about
whether a key exists. Add a Cloudflare or Supabase rate limit as well if the list grows large.

**The app** (`features/launch/index.js`, after the first screen): reads the same tags and invite on arrival (kept as
above), sends `campaign_arrived` once (the tags, and whether an invite came; never the code), and while the waitlist
is open and the person joined on this device, the Me share card carries their invite link with a note saying so;
`launch_invite_shared` (how: share, download, link) when it is used. From `launchAt` on, the card is as before.

**Admin console, Launch tab** (admins, `js/admin/launch.js`): sign-ups, different addresses, confirmed, confirmed
through an invite, confirmed with a consented tag; confirmed people by source and by source / campaign (consented
tags only; under 5, or anything that would let one under 5 be worked out, shows "fewer than 5"); the top 20 invite
codes by confirmed friends (codes only); joins and confirmations per day for 30 days (a table); the rule and the
hourly limit, "Assumption" until saved. Changing them takes a reason and goes in the audit log
(`launch_settings`); every view is logged (`launch_viewed`).

## Owner steps

1. **Database**: run `supabase/migrations/0042_launch_kit.sql` after 0041 (`supabase db push`). It backfills a code for
   every existing waitlist row.
2. **Turnstile and the Worker route** (recommended for any campaign): set `config.js turnstileSiteKey` and
   `waitlistUrl` (`https://<your-email-worker>/forms/waitlist`), the Worker's `TURNSTILE_SECRET` and
   `SUPABASE_SERVICE_ROLE_KEY` (worker/email/README.md), and `LAUNCH_KIT = "on"` in `worker/email/wrangler.toml`
   (then `wrangler deploy`). Sign-ups then go Worker → `launch_join()` with the service key after the Turnstile
   check. Once that works, close the public key's way in (owner action 4 in `docs/security-review.md`: drop the
   `"waitlist: anyone can join"` policy and the anon insert grant); from 0048 `launch_join()` then refuses the public
   key too (`not_allowed`), so every sign-up has passed Turnstile (`docs/security-review-2.md` #31).
3. **The public-key limit**: without `waitlistUrl`, sign-ups go straight to `launch_join()` with the public key and
   0012's limit applies: **300 sign-ups an hour across everyone** (then "Too many sign-ups... try again in a few
   minutes"). A 48-hour push will pass that. Either use the Worker route (step 2; not limited by that number) or
   raise it in the Launch tab ("Sign-ups an hour through the public key", 50 to 100,000), with a reason.
   The per-address limit (3 a day, dropped quietly) stays either way.
4. **`launchAt`** in `www/config.js`: an ISO date-time with an offset or `Z`, e.g. `"2026-03-03T09:00:00Z"`. Empty:
   no countdown and no switch. The switch is on the visitor's clock (a wrong phone clock shows it early or late; the
   app itself does not change at `launchAt`).
5. **`launchStatus`** in `www/config.js`: one line of plain text, or `""`. Changing it needs a deploy of the site.
6. **The referral rule**: decide the bonus and cap (LEGAL P131, P132) and save them in the Launch tab; until then
   the page says "not final".
7. **The flag**: `launchKit: true` in `www/config.js` flags (and `core/flags.js` if the app should default to it).
   Remotely it can only be switched off.
8. **Campaign links**: tag links with short codes, e.g.
   `join.html?utm_source=instagram&utm_medium=reel&utm_campaign=week-1`. Codes are lower-cased and cleaned to
   letters, digits and `_ . : -`, 40 characters at most. Never put personal data in a tag.

## Before launch, check

- [ ] 0042 is run; `select public.launch_public_count();` answers (null under 5).
- [ ] A test sign-up through the live `join.html` with an `@example.test`-style address you control: the
      confirmation email arrives, the link confirms, the queue card shows; then delete it in the admin console.
- [ ] The Worker route is on (step 2) or the hourly limit is raised (step 3); the Turnstile widget shows.
- [ ] `launchAt` is right in UTC; the countdown on `join.html` matches.
- [ ] The rule is saved (no "not final"), the wording of P131-P136 is reviewed, the privacy notice covers the queue,
      the invite code and campaign tags (P134).
- [ ] `launchStatus` is empty, or says what you mean.
- [ ] Analytics: the store ingests at most **20,000 events an hour in all** and 500 a day per install
      (`docs/analytics.md`). The launch kit adds at most one `campaign_arrived` per page load and one
      `launch_invite_shared` per share, and only with consent; join.html sends no events at all. The app's other
      events at a 10,000-person launch hour could reach the cap: watch the Insights tab; dropped events do not
      affect anyone's use of the app.
- [ ] After launch: set `launchStatus` for any incident; switch the flag off to put everything away.

## Why a separate table (not the waitlist's `source` column)

`waitlist.source` (0001) allows `join` and `kickstarter` and is written through a column grant for the public key.
The queue needs things that must never be writable through that grant: the code, who invited whom, and the hashed
status keys. So 0042 adds `waitlist_queue` (one row per waitlist row, deleted with it, RLS on with no policies, no
grants) filled by a trigger and by `launch_join()`. The `source` column is unchanged; the campaign source is in
`waitlist_queue.utm_source`, only with consent.

## Data and privacy

| What | Where | Why, how long |
|---|---|---|
| Invite code (opaque) | `waitlist_queue.code`, in links | Counting referrals; deleted with the sign-up |
| Who invited whom | `waitlist_queue.referred_by` | The queue; set to null if the inviter is deleted |
| Status keys | hashes in `waitlist_queue.key_hashes`; the key on the phone (`trialrun.launch.v1`) | Showing the place without an account |
| Campaign tags | `waitlist_queue.utm_*` and `campaign_consent` | Only with consent; with the sign-up |
| A friend's invite code | the phone, 30 days | What the person came to do; disclosed and removable |
| Campaign tags on the phone | `trialrun.launch.v1`, 30 days | Only with usage statistics consent |

`user_data_export()` includes the `waitlist_queue` rows for the person's address.

## Files

`supabase/migrations/0042_launch_kit.sql`, `supabase/tests/launch_kit_check.sql`, `worker/email/src/store.ts`
(`launchJoin`), `worker/email/test/launch.test.ts`, `www/js/launch/join.js`, `www/js/launch/card.js`,
`www/launch.css`, `www/js/pages.js` (the loader), `www/join.html` (four hooks, new CSP hash),
`www/js/app/features/launch/` (`index.js`, `campaign.js`), `www/js/app/features/share.js` (`SHARE_LINK`),
`www/js/admin/launch.js`, `www/content/{en,de,cy}/strings-launch.json`, `tests/launch-kit.js`.

## Needs review

- The rule and its wording (P131, P132), the count and place wording (P133), consent for tags (P134), the share
  picture (P135), launch-day statements (P136): `docs/legal-review-list.md`.
- German and Welsh wording is a draft (`docs/i18n/translation-gaps.md`); `join.html` itself is English, like before.
- Performance: since 0051 (`docs/loadtest.md`) the queue is kept in order in `launch_queue_places`, brought up to
  date by triggers at the end of each statement that changes the waitlist or a confirmed sign-up's queue row, so a
  place is up to date at once, as before. `launch_status()` counts one person's place from it (about 1 ms at 42,600
  confirmed, was 176 ms) and `launch_public_count()` reads one row of counts. The answers are exactly 0042's
  (`supabase/tests/launch_queue_check.sql`). After restoring waitlist rows with triggers off, run
  `select public.launch_queue_rebuild();` and check with `select public.launch_queue_verify();`.
