# Retention on a schedule (decision D10)

How long Pawprentice keeps personal data in its database, and the one nightly job that deletes it. Built in
`supabase/migrations/0045_retention_schedule.sql`; checked in `supabase/tests/retention_schedule_check.sql`; seen and
switched in the admin console's **Retention** tab (`www/js/admin/retention.js`, admins only).

**Deleting is OFF.** Until the owner agrees the periods (decision D10, legal-review list P151 and P152), the nightly job
only counts what it would delete (a dry run) and records the counts. Nothing is deleted by it.

## What it does

- **One inventory.** `retention_inventory` lists every table in the database (and `auth.users`) with its rule:
  - `period`: deleted (or a field cleared) by one or more retention items below, or "goes with" a table that is
    (`on delete cascade`);
  - `account`: kept while the account exists, deleted with it;
  - `unset`: personal data with no period decided yet (listed below, for D10);
  - `none`: no personal data (settings, lists, counts).
  The database check fails if a table is missing, so a new migration that adds a table must add its row.
- **One list of periods.** `retention_settings` has one row per item: the period (empty = to be confirmed, nothing
  deleted), what it covers, where the period comes from (`source`) and whether it is an assumption (`assumption`).
  0021's items keep their empty periods. 0045 adds the older fixed-period purges (0004 to 0043) as items, with the
  periods the privacy notice states.
- **One function.** `run_retention(p_dry_run boolean default null)` runs every item, in order, under a lock, and returns
  `{ run_id, dry_run, enabled, items: {item: rows | "off"}, tables: {table: rows}, rows: [{item, table, action, rows}] }`.
  `action` is `delete` or `clear` (an email address, a gift message, a picture or a confirmation code is cleared
  and its row kept). Every call writes a row to `retention_runs` (counts only, no personal data; kept 2 years).
  Running it twice deletes nothing more the second time.
  - `null` (the schedule's call): a real run if the switch is on, otherwise a dry run.
  - `true`: always a dry run (allowed whatever the switch says).
  - `false`: a real run; refused with `retention_disabled` while the switch is off.
- **One switch.** `retention_control.retention_enabled`, default **false**. Changed only by
  `retention_switch(on, reason)` (the database owner, in the SQL editor) or `admin_retention_switch` (an admin in the
  console, with the typed word ENABLE and a reason). Both write to the audit log (`admin_audit`) with the reason, who,
  and the periods in force at that moment.
- **The schedule.** If pg_cron is installed (Supabase: Database, Extensions), 0045 schedules the job
  `trialrun-retention` at 03:23 UTC every night: `select public.run_retention(null);` (0021 had scheduled the same
  job name with `run_retention()`; 0045 replaces its command). Without pg_cron nothing is scheduled; see the owner
  steps.

Who may call what: `run_retention` is executable by the service role (a Worker's daily cron) and the database owner,
not by the public key or signed-in people. `retention_switch` and the functions behind the run are the database
owner's only. The console's `admin_retention_status`, `admin_retention_dry_run` and `admin_retention_switch` check
`admin_users` (role admin; moderators are refused). The new tables have RLS on and no policies. Since 0049 the
service role may not insert, update, delete or truncate `retention_control`, `retention_settings`, `retention_runs`
or `retention_inventory` either (it bypasses RLS and holds Supabase's default grants), so the switch and the periods
change only through these functions or the owner's SQL; `run_retention()` writes its log as the function's owner.

## Flag behaviour

No app feature flag: nothing in the app changes. The database switch above is the only control, and it starts off.

## What the switch does not stop

The older purge functions still run where they ran before 0045, whatever the switch says. 0045 did not change them, so
as not to stop deletions the privacy notice already promises:

| Function | Called by | Deletes |
| --- | --- | --- |
| `purge_old_email_data()` | the email Worker's cron (`worker/email`) | outbox 90 days, email events 24 months, waitlist codes |
| `purge_old_insurer_leads()` | the insurer Worker's cron | insurer leads 30 / 7 days |
| `purge_old_live_data()` | the push Worker's cron | live trials 30 days, failing or unused devices |
| `analytics_purge()` | each usage statistics upload | events after 13 months |
| `pilot_purge()` | each pilot feedback sent | wrong codes 2 days, pictures 90 days, feedback 12 months |
| `pilot_survey_purge()` | each pilot survey answer sent | answers after 12 months |

The others (`purge_old_partner_invites`, `purge_old_test_attempts`, `purge_backer_data`, `purge_referral_data`,
`purge_partners2`, `purge_council`, `purge_old_meetups`) run only if someone calls them; nothing does after 0045
(the old commented-out pg_cron lines were never switched on). Their periods are items of `run_retention` now, so the
nightly job covers them once it is on. To make the switch govern everything, the Workers' calls would have to change
to `run_retention(null)`: a decision for D10 (P152).

## The periods

Generated from the database (`retention_settings`). "Assumption" = not stated in the privacy notice, or a document
calls it a placeholder or a proposal. Empty periods are "to be confirmed": nothing is deleted for them, dry run or not.

| Item | Period | Assumption | Where the period comes from | Tables |
| --- | --- | --- | --- | --- |
| `analytics_events` | 13 months |  | privacy.html 7 "Usage statistics in our own database: 13 months"; 0014 analytics_purge() | `public.analytics_events` |
| `backer_attempts` | 30 days |  | privacy.html 7 "Attempts to redeem a backer code: 30 days"; 0019 purge_backer_data() | `public.backer_attempts` |
| `backer_emails_redeemed` | 30 days |  | privacy.html 7 "Deleted 30 days after the code is redeemed"; 0019 purge_backer_data() | `public.backers` |
| `backer_emails_unredeemed` | 18 months |  | privacy.html 7 "for codes nobody redeems, 18 months after we import them"; 0019 purge_backer_data() | `public.backers` |
| `council_codes` | 12 months | **yes** | docs/council-portal.md; 0035 purge_council(); legal-review list P123 to P128 (not in privacy.html 7) | `public.council_codes` |
| `council_handoffs` | 1 day | **yes** | docs/council-portal.md; 0035 council_handoff_retention() and purge_council(); legal-review list P126 (a placeholder) | `public.examiner_handoffs` |
| `email_events` | 24 months |  | privacy.html 7 "Email history: 24 months"; 0006 purge_old_email_data() | `public.email_events` |
| `email_outbox` | 90 days |  | privacy.html 7 "Email queue: 90 days after the email is sent or dropped"; 0006 purge_old_email_data() counts from when it was queued | `public.scheduled_sends` |
| `gift_messages_unused` | 13 months |  | privacy.html 3 "and in any case after 13 months"; 0033 purge_referral_data() | `public.gifts` |
| `gift_messages_used` | 30 days |  | privacy.html 3 "we delete it 30 days after the code is used, when the gift is cancelled"; 0033 purge_referral_data() | `public.gifts` |
| `gifts_unpaid` | 7 days | **yes** | docs/referrals.md; 0033 purge_referral_data() (not in privacy.html) | `public.gifts` |
| `insurer_leads_sent` | 30 days |  | privacy.html 7 "Deleted 30 days after the insurer receives them"; 0007 purge_old_insurer_leads() | `public.insurer_leads` |
| `insurer_leads_unsent` | 7 days |  | privacy.html 7 "7 days if they could not be delivered"; 0007 purge_old_insurer_leads() | `public.insurer_leads` |
| `live_trials` | 30 days |  | privacy.html 7 "Shared live trial: 30 days after the trial ends"; 0011 purge_old_live_data() | `public.live_trials` |
| `meetups_past` | 90 days |  | privacy.html 7 "Meet-ups and who joined them: 90 days after the meet-up started"; 0002 and 0030 purge_old_meetups() | `public.meetups` |
| `partner2_deliveries` | 30 days | **yes** | docs/partners2.md (a proposal); 0034 purge_partners2(); legal-review list P89 (not in privacy.html) | `public.partner2_deliveries` |
| `partner2_logos` | 90 days | **yes** | docs/partners2.md (a proposal); 0034 purge_partners2(); legal-review list P89 (not in privacy.html) | `public.partner2_logos` |
| `partner_invites_unused` | 12 months |  | privacy.html 7 "Partner invitations nobody used: 12 months after they ran out or were cancelled"; 0004 purge_old_partner_invites() | `public.partner_invites` |
| `pilot_code_tries` | 2 days |  | privacy.html 7 "Wrong pilot codes typed: 2 days"; 0018 pilot_purge() | `public.pilot_code_tries` |
| `pilot_feedback` | 12 months |  | privacy.html 7 "Pilot feedback: 12 months"; 0018 pilot_purge() | `public.pilot_feedback` |
| `pilot_feedback_images` | 90 days |  | privacy.html 7 "a picture 90 days"; 0018 pilot_purge() | `public.pilot_feedback` |
| `pilot_snapshots` | 24 months | **yes** | docs/pilot-trends.md; legal-review list P158 (an ASSUMPTION: the pilot and 24 months after, as for retention_runs); added by 0046 | `public.pilot_report_snapshots` |
| `pilot_surveys` | 12 months | **yes** | privacy.html 4 "We keep survey answers for 12 months"; 0043 pilot_survey_purge(); legal-review list P140 (an ASSUMPTION) | `public.pilot_survey_responses` |
| `push_subscriptions` | 6 months |  | privacy.html 7 "10 failed attempts in a row, 6 months with nothing delivered"; 0011 purge_old_live_data() | `public.push_subscriptions` |
| `referral_attempts` | 30 days |  | privacy.html 3 "Attempts to link invites are kept for 30 days"; 0033 purge_referral_data() | `public.referral_attempts` |
| `referral_audit` | 24 months |  | privacy.html 3 "is kept for 24 months"; 0033 purge_referral_data() | `public.referral_audit` |
| `referral_devices` | 12 months |  | privacy.html 3 "for 12 months"; 0033 purge_referral_data() | `public.referral_devices` |
| `test_attempts` | 24 months |  | privacy.html 7 "Theory question tries marked online: 24 months"; 0017 purge_old_test_attempts() | `public.test_attempts` |
| `waitlist_confirm_tokens` | 1 day |  | privacy.html 7 "Unused confirmation codes are deleted a day after they run out"; 0006 purge_old_email_data() | `public.waitlist` |
| `account_deletions` | to be confirmed (off) | **yes** | privacy.html 7: "to be confirmed, at least as long as we keep backups" (D10, P38) | `public.account_deletions` |
| `ai_answer_reports` | to be confirmed (off) | **yes** | privacy.html 7: "after a period that is to be confirmed, counted from when the report is closed" (D10, P36) | `public.ai_answer_reports` |
| `checkin_answers` | to be confirmed (off) | **yes** | docs/outcomes.md; legal-review list OC08 (not in privacy.html 7) | `public.checkin_answers` |
| `consent_history` | to be confirmed (off) | **yes** | privacy.html 7: "kept for a period that is to be confirmed" (D10, P36) | `public.consents` |
| `expert_qa` | to be confirmed (off) | **yes** | docs/expert-qa.md; legal-review list P101 (not in privacy.html 7) | `public.qa_questions` |
| `household_invites` | to be confirmed (off) | **yes** | privacy.html 7: "Old codes are deleted after a period that is to be confirmed" (D10, P36) | `public.household_invites` |
| `moderation_reports` | to be confirmed (off) | **yes** | privacy.html 7: "after a period that is to be confirmed, counted from when the report is closed" (D10, P36) | `public.concern_reports`, `public.reports` |
| `moderation_reports_escalated` | to be confirmed (off) | **yes** | privacy.html 7: "may be kept longer" (D10, P36) | `public.concern_reports`, `public.reports` |
| `partner_staff_invites` | to be confirmed (off) | **yes** | privacy.html 7: "Old codes are deleted after a period that is to be confirmed" (D10, P36) | `public.partner_staff_invites` |
| `pilot_codes` | to be confirmed (off) | **yes** | privacy.html 7: "Old codes are deleted after a period that is to be confirmed" (D10, P36) | `public.pilot_codes` |
| `waitlist_unconfirmed` | to be confirmed (off) | **yes** | privacy.html 7: "after a period that is to be confirmed" (D10, P36) | `public.waitlist` |

## The tables

Generated from `retention_inventory`.

### Deleted on a period (or with a table that is)

| Table | Items, or the table it goes with | Note |
| --- | --- | --- |
| `public.account_deletions` | `account_deletions` | Account id and when, to delete again after restoring a backup. Period to be confirmed (at least as long as backups). |
| `public.ai_answer_reports` | `ai_answer_reports` | Closed reports about AI answers. Period to be confirmed; kept without the account after deletion until then. |
| `public.analytics_events` | `analytics_events` | Usage statistics, never linked to an account. 13 months, or at once when turned off. |
| `public.backer_attempts` | `backer_attempts` | Attempts to redeem a backer code. 30 days. |
| `public.backers` | `backer_emails_redeemed`, `backer_emails_unredeemed` | Email addresses cleared on their timetable; the reward record itself has no period set (P34). |
| `public.checkin_answers` | `checkin_answers` | Outcome check-in answers. Period to be confirmed (OC08); deleted with the account or on stopping. |
| `public.concern_reports` | `moderation_reports`, `moderation_reports_escalated` | Concerns from the support page. Closed ones after a period to be confirmed. |
| `public.consents` | `consent_history` | Consent answers. Replaced answers after a period to be confirmed; the latest while the account exists. |
| `public.council_codes` | `council_codes` | Council invite links. 12 months after they stopped or expired. |
| `public.email_events` | `email_events` | Email delivery events, address hashed. 24 months. |
| `public.examiner_handoffs` | `council_handoffs` | Hand-offs to an examiner. Deleted at expiry (90 days, a placeholder: P126). |
| `public.filter_reviews` | goes with `public.meetups` | Meet-ups that hit a word filter review term. Go with the meet-up. |
| `public.gifts` | `gift_messages_used`, `gift_messages_unused`, `gifts_unpaid` | Gift messages cleared on their timetable; unpaid gifts after 7 days; the gift record itself has no period set. |
| `public.household_invites` | `household_invites` | Household invite codes. Old codes after a period to be confirmed. |
| `public.insurer_leads` | `insurer_leads_sent`, `insurer_leads_unsent` | Details for an insurer. 30 days after delivery, 7 days if undelivered, at once on withdrawal. |
| `public.launch_queue_places` | goes with `public.waitlist` | Each confirmed address's launch queue entry (join time, count of confirmed friends), kept up to date from the waitlist (0051). Goes with the sign-up. |
| `public.live_actions` | goes with `public.live_trials` | Actions in a shared trial. Go with the trial. |
| `public.live_moments` | goes with `public.live_trials` | Moments of a shared trial. Go with the trial. |
| `public.live_pings` | goes with `public.live_trials` | Reminders sent in a shared trial. Go with the trial. |
| `public.live_swaps` | goes with `public.live_trials` | Swaps in a shared trial. Go with the trial. |
| `public.live_trials` | `live_trials` | Shared live trials. 30 days after they end. |
| `public.meetup_attendees` | goes with `public.meetups` | Who joined a meet-up. Go with the meet-up. |
| `public.meetup_checkins` | goes with `public.meetups` | After-meet-up check-ins. Go with the meet-up. |
| `public.meetup_notices` | goes with `public.meetups` | Meet-up notices. Go with the meet-up. |
| `public.meetup_waitlist` | goes with `public.meetups` | Meet-up waiting lists. Go with the meet-up. |
| `public.meetups` | `meetups_past` | Meet-ups. 90 days after they ended; not while a report is open. |
| `public.moderation_notes` | goes with `public.reports` | Notes on reports and concerns. Go with the report or concern. |
| `public.partner2_batch_invites` | goes with `public.partner_invites` | Bulk invite codes (hashes). Go with the invitation. |
| `public.partner2_deliveries` | `partner2_deliveries` | Partner webhook delivery log. 30 days (a proposal: P89). |
| `public.partner2_invite_packs` | goes with `public.partner_invites` | Which hand-over pack goes with an invitation. Go with the invitation. |
| `public.partner2_logos` | `partner2_logos` | Partner logos. Rejected, replaced or withdrawn ones after 90 days (a proposal: P89). |
| `public.partner_invites` | `partner_invites_unused` | Partner invitations. Unused ones 12 months after they ran out or were cancelled. |
| `public.partner_staff_invites` | `partner_staff_invites` | Partner colleague links. Old links after a period to be confirmed. |
| `public.pilot_code_tries` | `pilot_code_tries` | Wrong pilot codes typed. 2 days. |
| `public.pilot_codes` | `pilot_codes` | Pilot invite codes. Old codes after a period to be confirmed. |
| `public.pilot_feedback` | `pilot_feedback`, `pilot_feedback_images` | Pilot feedback. 12 months, the picture 90 days. |
| `public.pilot_report_snapshots` | `pilot_snapshots` | Weekly counts of the pilot report per pilot group: numbers only, no accounts or free text. 24 months (an assumption: P158). Added by 0046. |
| `public.pilot_survey_responses` | `pilot_surveys` | Pilot survey answers. 12 months (an assumption: P140). |
| `public.push_subscriptions` | `push_subscriptions` | Devices for reminders. 6 months unused or 10 failures. |
| `public.qa_answers` | goes with `public.qa_questions` | Expert answers. Go with the question. |
| `public.qa_questions` | `expert_qa` | Expert Q&A questions. Period to be confirmed (P101). |
| `public.qa_votes` | goes with `public.qa_answers` | Helpful votes. Go with the answer. |
| `public.referral_attempts` | `referral_attempts` | Attempts to link an invite. 30 days. |
| `public.referral_audit` | `referral_audit` | Gift, invite and partner code log. 24 months. |
| `public.referral_devices` | `referral_devices` | Device hashes for invites. 12 months. |
| `public.reports` | `moderation_reports`, `moderation_reports_escalated` | Reports about meet-ups and people. Closed ones after a period to be confirmed. |
| `public.scheduled_sends` | `email_outbox` | The email outbox. 90 days. |
| `public.test_attempts` | `test_attempts` | Theory tries marked online. 24 months, except a try with a certificate. |
| `public.waitlist` | `waitlist_unconfirmed`, `waitlist_confirm_tokens` | Waitlist sign-ups. Unconfirmed ones after a period to be confirmed; confirmed ones: no period set. |
| `public.waitlist_queue` | goes with `public.waitlist` | Launch queue places and campaign tags. Go with the sign-up. |

### Kept while the account exists, deleted with it

| Table | | Note |
| --- | --- | --- |
| `auth.users` |  | The account. Until the person deletes it; no deletion after inactivity is built (privacy.html 7 "Not set yet"). |
| `public.admin_users` |  | Staff roles. Until removed with SQL, or the account is deleted. |
| `public.blocks` |  | People someone blocked. Deleted with either account. |
| `public.certificates` |  | Pass certificates. Until the account is deleted. |
| `public.checkin_consents` |  | Check-in consent wording and changes. Until the account is deleted (OC08). |
| `public.checkin_enrolments` |  | Who takes part in check-ins. Until stopped or the account is deleted. |
| `public.cohort_memberships` |  | Partner group membership and shared progress. Sharing ends at once when stopped; the rest with the account. |
| `public.companion_entries` | goes with `public.companion_pets` | Companion entries. Go with their record (on delete cascade). |
| `public.companion_pets` |  | Companion records. Until the owner deletes them or the account (P41). |
| `public.council_consents` |  | Council sharing consents. Kept when a link goes; deleted with the account. |
| `public.council_links` |  | A person's consented link to a council. Until stopped or the account is deleted. |
| `public.email_preferences` |  | Email choices. Until the account is deleted; for people with no account, no period set. |
| `public.household_members` |  | Who is in a household. Until they leave or delete the account. |
| `public.households` |  | Households. Until nobody is left in them. |
| `public.lifecycle_settings` |  | Lifecycle message choices. Until the account is deleted. |
| `public.meetup_organisers` |  | Organiser verification. Until the account is deleted. |
| `public.partner2_members` | goes with `public.cohort_memberships` | What a member shares with a partner. Goes with the membership. |
| `public.partner2_milestones` | goes with `public.cohort_memberships` | Milestones a member reached. Go with the membership. |
| `public.partner_consents` |  | Partner sharing choices. Deleted with the account. |
| `public.partner_members` |  | Partner staff. Until removed or the account is deleted. |
| `public.pilot_members` |  | Pilot group membership. Until they leave or delete the account. |
| `public.profiles` |  | Profile. Until the account is deleted. |
| `public.progress` |  | Progress saved online. Until the account is deleted. |
| `public.push_prefs` |  | Reminder choices. Until the account is deleted. |
| `public.qa_experts` |  | Verified experts. Until revoked or the account is deleted. |
| `public.referral_links` |  | A person's invite link. Until the account is deleted. |
| `public.referral_rewards` |  | Thank-yous earned. Deleted with the referrer's account. |
| `public.research_consents` |  | Research consent wording and changes. Until the account is deleted. |
| `public.research_enrolments` |  | Who agreed to research use. Until stopped or the account is deleted. |
| `public.research_inclusions` |  | Which exports an account was in (not which row). Until the account is deleted. |
| `public.video_staff` |  | Video editors and reviewers. Until removed or the account is deleted. |

### Personal data with no period yet (for D10)

| Table | | Note |
| --- | --- | --- |
| `public.admin_audit` |  | What staff did. Append-only; no period set (legal-review list: 6 years proposed). |
| `public.backer_sends` |  | Which outbox email carried which backer's code. Goes with the backer record; no period set (P60). |
| `public.backer_votes` |  | Founding backers' votes: kept counted, without the account, after deletion; no period set (P34). |
| `public.community_sanctions` |  | Warnings, suspensions and bans, with the ban email hash. Kept without the account; no period set (P14). |
| `public.directory_applications` |  | Provider directory applications, with contact details. No period set (P52). |
| `public.directory_history` | goes with `public.directory_applications` | Status changes of an application, with staff ids and reasons. Go with the application; no period set (P52). |
| `public.directory_notes` | goes with `public.directory_applications` | Staff notes on an application. Go with the application; no period set (P52). |
| `public.email_suppression` |  | Hashed addresses never to email. Kept after deletion; no period set. |
| `public.entitlements` |  | Pass purchase records. Kept for tax without the account; no period set (the delete page says up to 6 years). |
| `public.insurer_consents` |  | Insurer consent and withdrawal records. Kept as evidence without the account; no period set. |
| `public.moderation_actions` |  | Moderation actions. No period set. |
| `public.partner2_batches` |  | Bulk invite batches made by partner staff. No period set. |
| `public.partner2_packs` |  | Partner hand-over packs, with the staff account that made them. No period set. |
| `public.partner_audit` |  | Partner organisation activity log. No period set. |
| `public.partner_code_uses` |  | Which account used which partner code. Kept without the account; no period set. |
| `public.partner_orgs` |  | Partner organisations. No period set. |
| `public.payment_events` |  | Ids of payment webhook events already handled. No period set. |
| `public.referrals` |  | Who invited whom. Kept without the accounts after deletion; no period set. |
| `public.research_exports` |  | Research export manifests, with the admin's email. No period set. |
| `public.support_items` |  | Support inbox items. Go with their feedback or concern; otherwise no period set (P44). |
| `public.support_notes` | goes with `public.support_items` | Staff notes on support items. Go with the item; no period set (P44). |
| `public.video_audit` |  | Video hub log. No period set (P107). |
| `public.video_clips` |  | Video clips with release references. No period set (P107). |
| `public.video_reviews` | goes with `public.video_clips` | Reviews of a clip, with staff initials. Go with the clip; no period set (P107). |

### No personal data

| Table | | Note |
| --- | --- | --- |
| `public.analytics_catalogue` |  | The list of allowed usage statistics events. |
| `public.analytics_hourly` |  | Counts per hour (up to 16 rows an hour) for the rate limit (analytics_purge deletes them after 2 days). |
| `public.backer_poll_options` |  | Poll answers to choose from. |
| `public.backer_polls` |  | Backer poll questions. |
| `public.backer_tiers` |  | Kickstarter reward tiers. |
| `public.council_orgs` |  | Which partner organisations are councils. |
| `public.directory_bodies` |  | Accepted membership bodies. |
| `public.examiner_listings` |  | Places an examiner organisation is listed for. |
| `public.insurer_referrals` |  | One row per lead sent, for fees. No personal data. |
| `public.kickops_campaign` |  | Campaign totals and checklist. |
| `public.launch_queue_hours` |  | How many launch queue entries joined in each hour (counts only). |
| `public.launch_queue_totals` |  | How many confirmed addresses are in the launch queue (one row of counts). |
| `public.launch_settings` |  | Launch kit settings. |
| `public.marking_settings` |  | Whether server marking is required. |
| `public.meetup_settings` |  | Meet-up rules. |
| `public.partner2_settings` |  | Partner organisation settings. |
| `public.partner2_webhooks` |  | Partner webhook addresses and secrets. |
| `public.partner_codes` |  | Partner codes (hashes). |
| `public.partner_plans` |  | Partner price list. |
| `public.partners_insurers` |  | Insurers with an agreement (business details). |
| `public.pilot_cohorts` |  | Pilot group labels. |
| `public.qa_settings` |  | Q&A limits. |
| `public.referral_rules` |  | Referral rules. |
| `public.research_settings` |  | Research de-identification settings. |
| `public.retention_control` |  | The retention switch. |
| `public.retention_inventory` |  | This list. |
| `public.retention_runs` |  | Counts of each retention run. 2 years. |
| `public.retention_settings` |  | Retention periods. |
| `public.test_answer_key` |  | The answer key. |
| `public.word_filter_terms` |  | Word filter terms. |

## Where the database and the privacy notice differ (P153)

Listed, not silently resolved. The database keeps the period the code already used; the owner decides which to change.

1. **Email queue.** The privacy notice says "90 days after the email is sent or dropped". The code (0006 and the item
   `email_outbox`) counts 90 days from when the email was **queued** (`created_at`). For an email sent at once the
   difference is minutes; for one scheduled weeks ahead, the row can go sooner than the notice says.
2. **Meet-ups.** The privacy notice says "90 days after the meet-up **started**". The item `meetups_past` (0030)
   counts from when it **ended** (start plus duration), and skips a meet-up while a report about it is open. The
   older `purge_old_meetups()` in 0002 counted from the start.
3. **Kickstarter backers' email addresses.** The code also clears an address at once when a reward is revoked; the
   notice does not say so (it is shorter, so not a breach, but the notice is incomplete).
4. **Examiner hand-offs** (`council_handoffs`): 90 days is a placeholder (P126) and the period is not in the privacy
   notice. The item deletes a hand-off when it expires (nominal period 1 day).
5. **Periods in the database but not in the privacy notice:** unpaid gifts (7 days), partner webhook deliveries (30
   days) and logos (90 days, P89 proposals), council invite links (12 months). All flagged as assumptions.
6. **Periods to be confirmed in both** (nothing deleted): unconfirmed waitlist sign-ups, invite codes (household,
   partner staff, pilot), replaced consent answers, account deletion notes, AI answer reports, moderation reports and
   concerns (and escalated ones), check-in answers (OC08), expert Q&A (P101).
7. **Pilot feedback.** The notice says "12 months ... (A shorter period may be set once it is confirmed.)"; the
   database has 12 months. **Pilot surveys**: the notice and the database both say 12 months, but it is an assumption
   (P140).
8. **Not set in either** (the notice says "Not set yet", the inventory says `unset`): accounts nobody uses (no
   deletion after inactivity is built), confirmed waitlist sign-ups after launch, email preferences of people with no
   account, the "do not email" list, pass purchase records (the delete-account page says up to 6 years), sanctions,
   moderation actions, the staff audit log (6 years proposed), partner organisations and their activity log, insurer
   consent records, Kickstarter reward records, and the other `unset` tables above (directory, support, video,
   referrals, research exports, partner batches and packs).
9. **What the switch does not stop** (above): the notice promises some periods that the Workers' crons and the
   purge-on-insert functions already apply. Turning the switch off does not stop those, so "off" is not "nothing is
   ever deleted".

## Owner steps

1. **Run 0045** on the project (SQL editor or `supabase db push`), after 0044.
2. **pg_cron** (recommended): Supabase, Database, Extensions, enable `pg_cron`, then in the SQL editor:
   `select public.retention_schedule();` (0045 does this itself if pg_cron is already on). Check it:
   `select jobname, schedule, command from cron.job;`. Without pg_cron, add
   `POST /rest/v1/rpc/run_retention` with `{"p_dry_run": null}` to a Worker's daily cron (service key).
3. **Look at the dry runs** for a few nights: admin console, Retention tab (counts per item and per table), or
   `select * from public.retention_runs order by id desc limit 5;`.
4. **Decide D10**: agree each period (fill the empty ones, or leave them off), align the privacy notice (the list
   above), and have the lawyer review P151 to P153. Change a period with
   `update public.retention_settings set period = interval '12 months', assumption = false, source = '...' where item = '...';`
5. **Turn deleting on**, one line in the SQL editor:
   `select public.retention_switch(true, 'D10 agreed on <date> by <who>');`
   or the console: Retention, Turn on, type ENABLE and the reason. The next nightly run deletes.
6. To turn it off again: `select public.retention_switch(false, '<why>');` or Turn off in the console. To stop the
   job altogether: `select cron.unschedule('trialrun-retention');`.

## Tests

- `supabase/tests/retention_schedule_check.sql` (end of `supabase/tests/run.sh`): every table is in the inventory;
  "goes with" tables cascade; the periods match the privacy notice where it states one; off by default, the dry run
  counts exactly the rows past each period and deletes nothing, and is recorded; a real run is refused while off;
  the pg_cron job (a stand-in schema); anon, signed-in people and moderators cannot run, read or switch it, the service
  role can run but not switch; an admin needs ENABLE and a reason, written to the audit log; switched on, exactly the
  past rows go (fields cleared where that is the rule), rows inside the period and the accounts stay; a second run
  deletes nothing; deleting an account takes its rows; the owner's one line.
- `supabase/tests/retention_check.sql`, `expert_qa_check.sql` and `meetups2_check.sql` read the new output shape.
- `tests/retention.js` (browser, stand-in database): the Retention tab, admins only; status, items, per-table counts,
  dry run with a reason, Turn on with ENABLE and a reason, Turn off; keyboard; 320 px dark. Also in `tests/a11y.js`.

## Needs review

- P151: every period, especially those flagged as assumptions (pilot surveys P140, council hand-offs P126, partner
  deliveries and logos P89, council links, unpaid gifts) and the 11 still to be confirmed.
- P152: the decision to turn deleting on, and whether the Workers' purges should follow the same switch.
- P153: the privacy notice against this page (the differences above).
- A table added after 0045 (for example by 0044) needs a `retention_inventory` row in its own migration, or the
  database check fails.
