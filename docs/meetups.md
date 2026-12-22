# Meet-ups, second version (draft, for a moderated pilot)

> **Draft. Not checked by a lawyer or a safeguarding adviser.** The thresholds, the retention period, the wording and
> the procedures below are proposals for the owner, a lawyer and a safeguarding adviser to decide (legal review P64
> to P69 in `docs/legal-review-list.md`; `docs/moderation-policy.md`). Nothing here is a statement of the law.

Puppy prep circles (`features/circles.js`, 0002) let adults set up and join small meet-ups in public places: "Before
your puppy" (no dogs) and "Puppy walks". This second version gets them ready for a **moderated pilot**: the people
who organise are checked a little before their first meet-up, the first meet-up of a new organiser waits for a
moderator, venues are kept to public places in daylight, places are managed with a waiting list, and everyone going is
told in the app when something changes. Moderators have their own queue in the admin console.

- Flag: `meetups` (`www/js/app/core/flags.js`, `www/config.js`), **off**. Remotely it can only be switched off
  (`REMOTE_POLICY` in `core/remote-flags.js`). Meet-ups also need accounts (Supabase) and 18+ confirmed, as before.
- With the flag **off** nothing changes: no prep circles card, the second-version module and its wording are not
  fetched, and the admin console has no Meet-ups tab (`tests/meetups.js` section 1). `css/meetups.css` and the prep
  circles' wording (`strings-circles.json`) are not fetched either: they load with the modules (`core/lazy.js` `loadCss`,
  `addStrings("circles")`).
- With the flag **on**, `main.js` loads `features/meetups/rules.js` and `features/meetups/index.js` with `later(...)`.
  They add to the prep circles card through hooks in `circles.js` (`circlesExt`). With an older `cloud.js` that has
  no second-version calls, nothing extra shows and meet-ups work as in the first version (`tests/local.js`).
- Database: `supabase/migrations/0030_meetups2.sql` (after 0001 to 0029). Every rule the app checks is checked again
  in the database; the app's checks only give a clear message before anything is sent.

| Piece | Where |
|---|---|
| Rules and settings | `meetup_settings` (one row), `meetup_rules()` for the app |
| Organiser step | `meetup_organisers`, `organiser_status()`, `organiser_verify()` |
| Venue checks | `create_meetup()` (replaced), `venue_looks_like_address()`, `has_contact_details()` (0002), the word filter (0005) |
| Waiting list | `meetup_waitlist`, `join_meetup_waitlist()`, `meetup_promote()` |
| Notices (in the app only) | `meetup_notices`, `my_meetup_notices()`, `meetup_notices_seen()` |
| "Did everything go OK?" | `meetup_checkins`, `meetup_checkin()` |
| Your meet-ups | `my_meetups()` |
| Moderation | `admin_meetup_queue()`, `admin_meetup_decision()`, `admin_sanction_user()` (0005), moderator alerts (0010) |
| Privacy | retention item `meetups_past`, `purge_old_meetups()`, `user_data_export` and `delete_user_data` (section `meetup_activity`) |
| App | `features/meetups/index.js`, `features/meetups/rules.js`, `circles.js` hooks (all three loaded only with the flag, after the first screen; `circles-state.js`, always loaded, holds the flag check and state that Near you, accounts and badges share with them), `js/cloud.js`, `strings-meetups.json` (en, de, cy) |
| Admin | `www/js/admin/meetups.js` (Meet-ups tab) |
| Tests | `supabase/tests/meetups2_check.sql`, `tests/meetups.js`, `tests/cloud.test.js` |

## The rules

All of them live in `meetup_settings` and can be changed with SQL, without a release (see "Owner settings"). The
defaults are proposals (P66).

| Rule | Default | What happens |
|---|---|---|
| Organiser step before a first meet-up | on | Account at least **14 days** old; the first **2** Road stops done; the organiser code of conduct accepted. **No ID documents.** Errors: `account_too_new`, `road_stops_required`, `organiser_not_verified` |
| A new organiser's first meet-up is held | on | It is listed only to its organiser ("Waiting for a moderator") until a moderator approves it; the moderator gets an alert (0010). After one approval, later meet-ups go up straight away |
| Kind of public place | required | Café, community hall, park entrance or library (`venue_type`); a town is required too |
| Venue and town text | always | Refused: phone numbers, emails, links, house numbers with a street, "Flat 3", full postcodes, "my house", "Sam's house", "back garden", "No. 12" (`contact_details`, `venue_address`); the word filter refuses abusive words in the title, venue, town and cancellation note |
| Daylight hours | winter 09:00 to 16:00 (October to March), summer 08:00 to 20:00 (April to September), UK time | The whole meet-up must start and end inside the window (`outside_daylight`); either window can be switched off |
| Longest meet-up | 120 minutes | `too_long` |
| Meet-ups set up | at most 3 in 7 days (0002), at most **3 upcoming** at once | `too_many_meetups`, `too_many_upcoming` |
| Cancellations | at most **3** by the organiser in 30 days, then no new meet-ups for now | `too_many_cancellations` |
| Joining | at most 10 upcoming meet-ups and waiting lists at once | `too_many_joins` |
| Waiting list | at most 12 people | `waitlist_full` |
| "Did everything go OK?" | open for **7 days** after a meet-up ends | `checkin_too_early`, `checkin_closed`, `already_checked_in` |
| 18+, first names only, public places | as before (0002) | Kept unchanged |

**Blocks are honoured everywhere.** Someone you blocked, or who blocked you, cannot join a meet-up you are going to,
does not get a waiting-list place there, and their meet-ups do not show to you; in attendee lists their first name is
left out. Blocking an organiser also takes you off their waiting lists.

**Who sees what.** The public (anon key) sees nothing. A signed-in adult sees meet-ups in their area that are
approved, open and not hidden, with a count of people going and waiting; never names. Only people going see the first
names of the others going. The organiser of a held meet-up is the only one who sees it. Moderators see meet-ups and
their organiser (first name, account age, the organiser step, sanctions, report counts) but never attendees' names.

**Map links.** "Find it on a map" opens an OpenStreetMap search for the venue's name and town, as if the person had
typed them (P69). Nobody's position is asked for or stored, and meet-ups have no coordinates.

## Flows

**Organiser.** Set up a meet-up → the organiser step (once: the account age and Road stops are shown with "Done" or
"Not yet", the code of conduct is ticked) → the form (title, kind, time, length, venue name, kind of public place,
town, area, most people) → for a new organiser: "A moderator checks first meet-ups", shown only to them → approved
(a notice) or rejected (a notice; it is cancelled). To cancel: "Cancel meet-up" asks for an optional note (no contact
details); everyone going or waiting gets a notice with the note.

**Attendee.** Join, or "Join the waiting list" when it is full (their place number shows). When someone leaves, the
first person on the list who can still go gets the place and a notice. "Your meet-ups" lists what they are going to,
waiting for or organising, with "Add to my calendar" (a calendar file with an alarm the day before).

**Reminders.** On a phone that already allows notifications (the trial's or the companion's reminders asked),
the app schedules a local reminder the day before each meet-up someone is going to (ids 45000 to 45049). It never
asks for the permission itself. With the `nativePush` flag on, these go through the notifications module
(`docs/notifications.md`) in their own **Meet-ups** category: the person can switch it off in Me, Notifications, and
quiet hours and the daily cap apply; tapping one opens Near you. With `nativePush` off, meet-ups schedules them itself,
as before. A cancelled meet-up's reminder is cancelled at the next load. A cancellation reaches the people going and
waiting as an in-app notice (0030's trigger), never as a push; there is no separate "Remind me the day before" opt-in
(`docs/followups.md`).

**Email.** None. There is no email Worker path for meet-ups, so cancellations and the rest are in-app notices only
(shown at the top of the prep circles card until "OK, got it").

**After a meet-up.** "Did everything go OK at ...?" shows in "Your meet-ups" for 7 days. "Yes, all fine" is recorded.
"No, something was wrong" opens a short report (reason and note) with "If anyone is in danger now, call 999"; it
files a report about the meet-up at once (the same report queue and alerts as any report), and the organiser is not
told who sent it.

**Reports and blocks** work as in the first version (`circles.js`), from the meet-up and from each person's name.

## Moderator procedures

The **Meet-ups** tab in the admin console (moderators and admins; only with the flag on):

- **Waiting for approval** (oldest first) shows each held meet-up with "Due in" or "Overdue by" against the same 24
  hours as Reports. Check: a public place of the kind given (search the map link), in daylight, a sensible title, no
  contact details, nothing that looks like selling puppies. Then **Approve** or **Reject** with a reason. Approving
  lets the organiser's next meet-ups go up without waiting. Rejecting cancels it and tells the organiser in the app.
- **Reported** (oldest open report first, Priority for "unsafe", "under 18" and "home address") shows counts and
  reasons, "Did everything go OK?" answers and word filter hits. Read the reports themselves in **Reports** and act on
  them there; here, **Hide** (it disappears for everyone but the organiser, nobody new can join, people going are told
  it was taken down), **Cancel** (everyone going and waiting is told), **Warn** or **Suspend** the organiser (0005:
  a suspension also cancels their upcoming meet-ups and takes them off the ones they joined).
- **Recently cancelled** (30 days) and **Upcoming** are for checking patterns (many cancellations, a venue reported
  more than once).
- Every action needs a reason and goes in the audit log (`moderation_actions` and `admin_audit`), as in Reports.
- Moderator alerts: a held meet-up and a "No" check-in queue an alert through 0010 (`queue_moderator_alert`), like a
  new report. The 0010 email path must be set up for these to reach anyone.

Escalation, appeals and telling people follow `docs/moderation-policy.md`.

## What is not checked

Be honest with organisers, attendees and the lawyer about these:

- **Road stops are counted by the app** and sent with the organiser step; someone could change their own copy.
- **Account age** is the age of the account, not of the person. **18+ is a self-declaration.** There is no ID check.
- **The kind of public place is not verified**: a moderator looks at a new organiser's first meet-up only.
- **The town is not checked** against the area or a real place; the map link only searches for the words.
- **The address patterns are a filter, not a guarantee**: a home can be given a public-sounding name.
- **Daylight hours are fixed clock times per season**, not sunrise and sunset.
- **Nothing is checked at the meet-up itself.** Nobody from us is there; check-ins are after the event.
- **Attendance is not recorded**: "going" means joined, not turned up.

## Safeguarding notes

- Children: meet-ups are for adults (18+, self-declared); "Someone may be under 18" is a Priority report reason.
  A meet-up where a child seems to be at risk goes to the safeguarding lead at once (moderation policy, section 5).
- Lone meetings: a meet-up with one other person is possible (at least 2 places). **[Decide]** whether to raise the
  minimum, or to suggest bringing someone (P68).
- Walks: a park entrance is a meeting point; the walk then moves. The walk rules in the card (lead on, ask before
  greeting) still apply.
- Check-ins are a prompt, not a safety system: someone in danger needs 999 (112 in the German wording), and the card
  says so.
- A suspended or banned person cannot join, organise or get a waiting-list place.
- Moderators must not contact attendees outside the app's existing paths (Reports' email to a reporter who gave one).

## Privacy

- **Retention:** retention item `meetups_past` (meet-ups with their attendee lists, waiting lists, check-ins and
  notices), counted from when the meet-up ended, skipping any with an open report. **Off until the owner sets a
  period** (suggested 90 days, an owner and lawyer decision, P64). 0045 set the period to 90 days (the privacy notice's period; it
  counts from the start there: `docs/retention.md`, P153); the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10) runs it. `purge_old_meetups()` (0002's clean-up) is
  no longer scheduled.
- **Download my data** (`export_my_data`) and the admin export (`admin_export_user`) include a section
  `meetup_activity`: waiting lists, the organiser step, check-ins and notices.
- **Deleting an account** removes those rows (and, as before, the person's meet-ups and attendances).
- No location data, no contact details, no coordinates are stored. Notices hold the meet-up id and the kind only.

## Owner settings

Run in the Supabase SQL editor (as the database owner). Always fill in `note`.

```sql
-- Switch the organiser step or the first-meet-up hold off (not recommended for a pilot):
update public.meetup_settings set require_verification = false, note = 'Why, who, when';
update public.meetup_settings set new_organiser_approval = false, note = '...';
-- Thresholds:
update public.meetup_settings set min_account_days = 7, min_road_stops = 3, note = '...';
-- Daylight hours (UK time); null both ends to remove a window:
update public.meetup_settings set winter_from = '09:30', winter_to = '15:30', note = '...';
update public.meetup_settings set summer_from = null, summer_to = null, note = '...';
-- Longest meet-up, rate limits, waiting list, check-in window:
update public.meetup_settings set max_duration_minutes = 90, max_upcoming_organised = 2,
  max_cancellations_30_days = 2, waitlist_max = 8, checkin_days = 5, note = '...';
-- Retention: 90 days since 0045; the nightly job deletes once the retention switch is on (docs/retention.md):
update public.retention_settings set period = interval '90 days' where item = 'meetups_past';
```

## Before the pilot

On top of "Before meet-ups go on" in `docs/moderation-policy.md`:

- [ ] Migration 0030 run on the project; `supabase/tests/meetups2_check.sql` passes there
- [ ] Thresholds, daylight hours and the retention period decided (P64 to P66) and set
- [ ] The 0010 moderator alert email set up and tested with a held meet-up
- [ ] Moderators trained on this page; the Meet-ups tab checked with a test organiser
- [ ] Wording in de and cy reviewed by a native speaker (they are drafts)
- [ ] The notifications workstream's reminder opt-in, if wanted before the pilot
