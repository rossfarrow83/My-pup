# Follow-ups to merged features

Small items that recently merged features left open. There is **no new feature flag**: each item sits behind the flag
of the feature it extends, so with every flag off nothing changes in the app. The database changes are in
`supabase/migrations/0039_followups.sql` (run after 0034).

| Item | Behind | Where |
|---|---|---|
| Partner code counts in the partner portal | `referrals` and `partners2` (with `partnerPortal`) | `0039` (`partners2_code_counts`), `www/partners/partners2.js`, `portal.p2.pcodes*` in `strings-partners2.json` |
| Bulk invites left out of the hourly single-invite limit | `partners2` (nothing else makes bulk invites) | `0039` (`create_partner_invite`), `portal.p2.limits` |
| Meet-up reminders through notifications | `meetups` and `nativePush` | `features/meetups/index.js`, `features/notify/policy.js`, `features/notify/index.js`, `strings-notify.json` |
| Partner guide for the second portal version and partner codes | documentation only | `docs/partner-guide.md` |
| In-app notice when a meet-up is cancelled | already built (0030's trigger tells everyone going and waiting) | nothing changed |

## What each does

**Partner codes in the portal.** `docs/referrals.md` said partner code use counts existed but the portal did not show
them. With both `referrals` and `partners2` on, the portal's Cohort tab ends with a **Partner codes** card: for each code
Pawprentice issued to the organisation, its name, last 4 characters, the pass it gives, how many times it was used, its
most uses, its last day and whether it still works (active, expired or withdrawn). Uses from 1 to 4 show as "fewer than
5", as in the cohort counts. The numbers come from `partners2_code_counts(p_org)`, a SECURITY DEFINER function that
applies every partners2 rule (`partner2_require`: staff of that organisation, not rejected, verified, a breeder only
after the licence check), returns only the organisation's own codes, returns `null` for 1 to 4 so the exact number
never reaches the browser, and has no total across codes (a total beside per-code numbers would give a suppressed one
away). It never says who used a code or when. 0033's `partner_code_counts`, which returned exact counts and was called by
nothing, is no longer open to signed-in people. With `referrals` off the card is not drawn and the function is not
called.

**Bulk invites and the hourly limit.** 0004 allows 30 invites an hour per organisation. It counted bulk invites (0034),
so a batch of 30 or more blocked single invite links for an hour. `create_partner_invite` now counts only invites that
are not part of a bulk batch. Bulk batches keep their own limits (5 code batches and 1,000 codes a day; 300 emails a
day) and every invite still counts towards the plan's invites a year. With no bulk batches (the `partners2` flag off,
or never used), the count is exactly as before. The portal's limits line now says batches do not count towards it.

**Meet-up reminders.** The meet-ups module schedules a reminder 24 hours before each meet-up the person is going to
(ids 45000 to 45049), only where the phone already allows notifications. With `nativePush` on, it now hands them to
the notifications module (`notifyExt.submit("meetups", ...)`), which schedules them with every other reminder: a new
**Meet-ups** category (on by default, as reminders were before; shown in Me, Notifications, only with `meetups` on),
quiet hours (a reminder still useful for 12 hours moves to when they end), the daily cap (meet-ups rank after care dates
and before check-ins) and a tap that opens Near you. With `nativePush` off, meet-ups schedules them itself exactly as
before. Neither path asks for the permission.

**Cancellation notice.** Checked: `meetups_v2_after_update` (0030) already writes an in-app notice for everyone going
and everyone waiting when a meet-up is cancelled (by the organiser or a moderator), shown at the top of the prep circles
card with the organiser's note. No push is sent. Nothing was changed.

## Flag behaviour

- All flags off: nothing new is fetched or drawn; the app and portal are as before (`tests/partners2.js` section 1,
  `tests/meetups.js` section 1, `tests/notifications.js` section 1).
- `partners2` on, `referrals` off: the Cohort tab as before, and `partners2_code_counts` is not called
  (`tests/partners2.js`).
- `meetups` on, `nativePush` off: reminders scheduled by meet-ups as before (`tests/meetups.js` section 5b).
- `nativePush` on, `meetups` off: no Meet-ups category in Me (`tests/meetups.js`, `tests/notifications.js`).
- The database: 0039 changes how existing functions answer only for organisations using bulk invites, and closes the
  unused exact-count function. Remote flags cannot switch anything on (no new flag).

## Owner steps

1. Run `supabase/migrations/0039_followups.sql` after 0034 (`bash supabase/tests/run.sh` on a scratch database first;
   it ends with "followups: all checks passed").
2. Read `docs/partner-guide.md` before sending it to partners: it describes the second portal version and partner
   codes, and says they are switched on separately. Remove the parts that are not switched on for that partner.
3. Nothing else: no Worker, no new setting.

## What needs review

- The partner guide's wording (plain English for partner staff) against what is switched on.
- German and Welsh drafts of the two new notification strings (`notify.cat.meetups`, `notify.cat_hint.meetups`) need
  native review, as the rest of `strings-notify.json` (`docs/i18n/`). The portal wording is English only, as the rest
  of the portal (the Welsh file carries it in English).
- No new legal item: partner code counts were already covered by P84 (counts only), now with stronger suppression;
  meet-up reminders stay on the phone.
