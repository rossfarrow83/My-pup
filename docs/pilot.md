# The pilot kit

For the closed pilot (30 to 50 households, 6 to 8 weeks). Three parts, all behind the `pilot` flag in
`www/config.js` (off by default; off means nothing shows, `#pilot=` links are ignored and nothing is sent):

1. **Send feedback** in the app, from any screen.
2. **Pilot invite codes**: admins make codes for a pilot group; a person's account joins the group with one.
3. **The weekly pilot report**: the admin console's Pilot tab.
4. **Entry and exit surveys** in the app, behind their own `pilotSurveys` flag (also off): see `docs/pilot-surveys.md`.

Code: `www/js/app/features/pilot/` (app), `www/js/admin/pilot.js` (console), the pilot section of `www/js/cloud.js`,
`supabase/migrations/0018_pilot.sql` (tables, rules and functions). Tests: `tests/pilot.js` (browser, stand-in
service) and `supabase/tests/pilot_check.sql` (database rules, run by `supabase/tests/run.sh`).

## Switching it on

1. Run `supabase/migrations/0018_pilot.sql` on the Supabase project (after 0014; it does not need 0017). Its
   nightly purge is the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10) (sending feedback runs the purge anyway); leave the
   commented `cron.schedule` line alone.
2. Accounts must be on (`supabaseUrl` and `supabaseAnonKey` in `config.js`) for codes and for feedback to reach
   the database. Without accounts, feedback can still be copied or emailed to `supportEmail`, and waits on the phone.
3. Set `pilot: true` under `flags` in `www/config.js` and deploy. Set `supportEmail` to the real inbox.
4. Make sure `siteUrl` in `config.js` is the address people open: the console builds invite links from it.
5. Get the lawyer's answers to P31 and P32 in `docs/legal-review-list.md` and update `www/privacy.html`.

## Invite codes

In the admin console (admins only), Pilot tab, **Make invite codes**: pick a group or name a new one ("Edinburgh
rescue cohort"), how many codes (1 to 200), how many accounts each code can add (usually 1; empty for no limit,
for one code shared by a whole group) and an optional last day. A reason is required; the audit log records the
number of codes, never the codes. The new codes are shown once with their links (`<siteUrl>#pilot=ABCDE12345`);
they stay listed under **Invite codes**, where a code can be cancelled (people who joined stay in the group).

What the person sees: the link opens "Join the Pawprentice pilot" with what joining means. Signed in, they press
Join. Not signed in, they press "Sign in to join": the code is kept on the phone and used as soon as they sign in. On a phone
that has not done the first run yet (the usual case: the invite email opened on a new phone), joining goes straight on
to the first run, starting with "Which course?" when the kitten or rescue course is on, with a short "You are in the
pilot group ..." message; otherwise they land on the pilot card in Me.
They can also type the code in Me (any case, with or without the dash). One group per account; they can leave in Me.

Codes are 10 characters (50 bits), readable only by admins through the console functions. Every wrong, used-up,
cancelled or expired code gets the same answer, and an account can try 10 wrong codes an hour (300 an hour across
everyone), so codes cannot be listed or guessed.

## Feedback

The Feedback button sits in the top bar on every screen except the first run (icon only on narrow phones) and in the
pilot card in Me. It opens a dialog over the current screen, so a lesson, test or game is left as it was:

- what happened (free text, up to 4,000 characters), how it felt (1 to 5), an optional picture the person picks
  (for example a screenshot; shrunk on the phone to at most 1,024 pixels, re-encoded, which drops location and other
  hidden details) and a ticked box for the screen and device details;
- **Check what will be sent** shows every field exactly as it will be stored, including each detail: screen name,
  app version, system, kind of device, browser and main version, screen size, language, installed or not, and the
  flags that are on (never the full user-agent string, the account, the place or anything else);
- **Send**: signed in, it goes to `pilot_feedback` with the account and its group. Not signed in, or with accounts
  off, it waits on the phone (`trialrun.pilot.v1`, at most 10) and is sent after sign-in; Me shows it, with "Send
  now" and "Delete from this phone". **Copy the text** and **Email us** (to `supportEmail`, without the picture)
  work in every case.

Nothing is sent before Send is pressed. The text, picture and details never go to usage statistics: the only events
are `pilot_feedback_opened` (`from`), `pilot_feedback_sent` (`rating`, `picture`, `queued`), `pilot_joined` (`via`)
and `pilot_left` (see `docs/analytics.md`).

Kept for 12 months, pictures for 90 days, deleted with the account; included in the admin data export
(`admin_export_user`, under `pilot`). Only admins can read feedback (in the console, without the sender), and opening
the list is recorded in the audit log. People can read and delete their own rows through the database rules.

## The weekly report

Pilot tab, per group: joined (and this week), progress saved to the account, started and finished the trial (any course's: the puppy's, the realistic
puppy and kitten trials, the kitten's hour-by-hour and live trials; a running kitten trial counts from 0044), finished
a lesson and all lessons (12 or more), passed all three test parts, has an online certificate, feedback count and
average rating, open codes; where people stopped (the last Road stop finished, 0 to 10, as a table and a chart); the
last 8 weeks (joined, feedback, average rating); the latest 50 feedback texts with their details (pictures load on
request), filterable by group; and pilot-wide usage statistics for the last 7 days (from people who agreed to them;
not split by group, because usage statistics are never linked to accounts). `tests/pilot-dryrun.js` plays a stand-in
cohort through 28 days and checks these numbers; what it found is in `docs/pilot-dryrun.md`.

The numbers come from what members' accounts already hold (`progress.state`, `certificates`, `pilot_feedback`),
worked out in `admin_pilot_report()`, which only admins can call. Members who never sign in after joining have no
saved progress yet, which "Progress saved" shows. **Download CSV (counts only)** gives the same counts (section,
measure, group, value): no feedback text, codes or emails; cells are spreadsheet-safe; each download is recorded in
the audit log.

**Trends, week by week** (0046; `docs/pilot-trends.md`): the database keeps one row of these counts per group per ISO
week (taken on Sunday nights by pg_cron where it is installed, or with **Take snapshot now**, which needs a reason and
is in the audit log). The tab shows each group's weeks with the change from the week before and "Now" against last
week, line charts, the pilot-wide day-1 and day-7 return, and its own **Download trends CSV**. The report's CSV then
also has last week's counts and this week's change (`last_week`, `change_vs_last_week`), so nobody has to download it
on the same day each week.

With the `pilotSurveys` flag on, the tab also has a **Surveys** section (counts, completion, confidence before and
after, the price questions, its own CSV and quotes with consent), and the report and its CSV add each group's survey
counts (`surveys`). See `docs/pilot-surveys.md`.

## Without accounts

With the flag on and accounts off: the Feedback button and the Me card work; feedback waits on the phone (with copy
and email offered); a `#pilot=` link shows the code and says joining needs an account, and keeps the code on the
phone. Nothing is sent anywhere. The console's Pilot tab needs accounts like the rest of the console.
