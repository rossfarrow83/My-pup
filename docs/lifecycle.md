# Lifecycle messages (E3)

Short, friendly messages that help people through the course and towards the day the puppy comes home. These are
a welcome, nudges when stop 1 or the test is left waiting, "you passed", a countdown to puppy day, and a hand-off to
the companion after the puppy arrives. They appear as cards in the app, and people can also choose to get them by email
or as reminders on the phone. Everything is behind the **`lifecycle` flag (off by default)**. All wording is a
**draft for review** and gives no veterinary advice.

## Where things are

| Piece | Where |
|---|---|
| The plan (data: steps, timing, stop conditions, caps, wording) | `www/content/en/lifecycle.json` (de and cy carry the wording only) |
| The rules (pure: which card, caps, ignored nudges, phone reminder times) | `www/js/app/features/lifecycle/plan.js` |
| Cards, Messages settings in Me, phone reminders, the email opt-in | `www/js/app/features/lifecycle/index.js` |
| Wording | `www/content/{en,de,cy}/strings-lifecycle.json`, `lifecycle.json` |
| Emails | `www/content/{en,de,cy}/emails/lifecycle_*.json` (5 templates) and `footer_lifecycle` / `unsubscribe_lifecycle` in `layout.json` |
| Server | `supabase/migrations/0031_lifecycle.sql` |
| Email Worker | `worker/email/src/render.ts`, `policy.ts`, `index.ts` (category `lifecycle`), `wrangler.toml` `LIFECYCLE_EMAILS` |
| Phone reminders | the `lifecycle` category in `features/notify` (`policy.js`, `index.js`, ids 46000 to 46009) |
| Admin | `www/js/admin/lifecycle.js`, in the Insights tab of the admin console |
| Tests | `tests/lifecycle.js`, `supabase/tests/lifecycle_check.sql`, `worker/email/test/lifecycle.test.ts` |

## The plan

| Step | Kind | Card starts | Stops when | Button | Email | Phone |
|---|---|---|---|---|---|---|
| `welcome` | info | at the first start, shown for 7 days | stop 1 done | stop 1 | the existing `welcome` email (unchanged) | - |
| `first_stop` | nudge | 3 days after the first start, for 30 days | stop 1 done, or certificate | stop 1 | `lifecycle_first_stop` (service) | - |
| `test_ready` | nudge | when the test is ready, for 30 days | test passed, or certificate | Test | `lifecycle_test_ready` (service) | - |
| `certificate` | info | when the certificate is earned, for 30 days | a puppy day date set, or the puppy has arrived | Messages (to set the date) | the existing `certificate` email (unchanged) | - |
| `countdown` | countdown | from 60 days before puppy day to the day itself | the puppy has arrived | Pass | `lifecycle_week` (7 days before), `lifecycle_tomorrow` (the day before), both service | 09:00 seven days before, the day before and on the day |
| `arrived` | hand-off | the day after puppy day, for 14 days | the companion is started | Companion (Learn) | `lifecycle_arrival` (**marketing**) | - |

Rules (`rules` in the plan, and the same numbers in `lifecycle_email_plan()` in 0031, which the SQL check compares):

- One card at a time, chosen by priority. Each card can be dismissed, and once dismissed it stays away. The countdown is
  the exception: it comes back once at each new stage (a week to go, tomorrow, today).
- At most **one nudge a week** (`nudgeGapDays` 7). The emails count the existing "carry on" reminders
  (`stalled_1` to `stalled_3`) as nudges too.
- **None after 3 ignored** (`stopAfterIgnored`). A nudge counts as ignored when nothing was done in the 7 days after it
  (`ignoredAfterDays`). That means no dismiss and no button pressed in the app; for emails, nothing saved in the app.
- Emails: at most **2 lifecycle emails in any 7 days** (`maxEmailsPerWeek`), and each one at most once per person (the
  countdown emails once per arrival date).
- Translations carry only wording. Timings and rules always come from the English file.

## What the person sees and chooses

- **Cards** sit under the Road heading and at the top of Me. Each is a plain `section` named by its heading, never a
  dialog. It takes no focus, its dismiss button is labelled with what it dismisses, and after dismissing, focus moves to
  the screen heading and a short message says where messages are chosen. A new card fades in briefly, and only when reduced
  motion is not asked for. It works at 320 px and in light and dark.
- **Me, "Messages"** (`#/lifecycle`):
  - a switch per step;
  - the puppy day date (optional; kept on this phone);
  - phone reminders for the countdown (only in the apps with `nativePush` on);
  - emails (only signed in, with the `emails` flag), with their own consent sentence;
  - "keep my puppy day date with my account" (only with emails on);
  - **Turn all off**, which hides every card, cancels the phone reminders and turns the emails off.
- Only the puppy course: the kitten and rescue courses show nothing (the wording is about a puppy).
- The puppy's name, if the companion has one, is used in the cards on the phone. It is **never** sent to the
  server and never used in emails.

## Privacy and consent

- **Cards**: everything stays on the phone (`trialrun.lifecycle.v1`): the date, what was dismissed and when nudges
  showed.
- **Usage statistics** (only with analytics consent): `lifecycle_message {step, action}`, where action is `shown`
  (once per step and install), `opened` or `dismissed`. It carries no date, name or free text. It is listed in the
  catalogue, `docs/analytics.md` and 0031.
- **Emails** are opt-in, with their own consent wording and version (`lc-1`), recorded in `lifecycle_settings` when
  the person turns them on. `lifecycle_arrival` is marketing in kind: it also needs recorded marketing consent
  (`email_preferences.marketing`), and it goes out from the marketing sender and stream.
  - Turning emails off deletes the row. This happens in the app, through the one-click "Stop these emails" link
    (`c=lifecycle`, which calls `lifecycle_emails_off`), or with "all" or "never" on the email preferences page.
  - The arrival date goes to the server only if the person ticks "keep it with my account". Unticking it removes the
    date.
  - The app reports only the dates of milestones the plan stops on (stop 1 done, test ready, certificate, puppy home,
    companion started). This lets the emails stop once the thing is done.
- The server checks everything when an email is queued (`lifecycle_queue_due`) **and again at sending**
  (`email_claim_due`): the step is on, the thing is not done, the caps, the date and consent. The Worker still needs
  its **SENDING** switch and checks the suppression list as for every email.
- Phone reminders go through `features/notify`, which brings its consent flow, quiet hours and daily cap. The
  `lifecycle` category is listed in Me's Notifications (on by default once notifications are allowed).
- Export and deletion: `export_my_data()` and the admin export get a `lifecycle` section. Deleting the account
  deletes the row (on delete cascade).

## Flag behaviour

- **Off (default)**: nothing loads. No module is fetched, no wording is fetched, no style is added and no card is
  shown. The notify category is hidden, the Messages screen does not exist, and the app behaves exactly as before
  (`tests/lifecycle.js` section 1). The server half does nothing until someone turns the emails on, and that can only
  be done from the app.
- **On**: cards as above, and the Messages settings. Emails also need the `emails` flag, a signed-in account and the
  person's opt-in. Phone reminders also need `nativePush`.
- Remotely (`flags.json`), the flag can only be switched **off** (`REMOTE_POLICY`).

## Owner steps

1. Have the wording (en, de, cy, cards and emails) reviewed. Every item in `lifecycle.json` has
   `status/reviewer/reviewedAt`. Get the legal answers to P70 to P74 in `docs/legal-review-list.md`.
2. Apply `supabase/migrations/0031_lifecycle.sql` after 0030. 0031 wraps `email_category`, `email_claim_due` and
   `user_data_export` the way 0024 and 0028 did. **If 0030 also wraps one of them, apply 0030 first and check that
   the chain still works** (each wrapper renames the previous one; see the wrapper comments in 0031).
3. Choose one way to queue the emails, once a day:
   - set `LIFECYCLE_EMAILS = "on"` in `worker/email/wrangler.toml` (the Worker's daily cron then calls
     `lifecycle_queue_due`); or
   - enable the commented pg_cron job at the end of 0031.
   Sending still needs the Worker's `SENDING` switch, as before.
4. Set the `emails` flag, and `nativePush` if wanted, then turn `lifecycle` on in `www/config.js`.
5. After the wording changes, run `npm run sw`.

## Admin

The admin console's Insights tab has a read-only **Lifecycle** section (`www/js/admin/lifecycle.js`, through
`admin_lifecycle_stats`, admins only). It shows counts only, never rows or addresses:
- the people with lifecycle emails on, and how many synced a date;
- the steps turned off (opt-outs);
- the emails per step: waiting, sent, skipped, expired, cancelled and failed, with the reasons.

Cards are not counted on the server. Their usage statistics (with consent) are in the analytics dashboard.

## What needs review

- All wording, in all three languages (de and cy are drafts that need a native reviewer: `docs/i18n/`). It must not
  read as veterinary advice. The countdown email says plainly that it is not.
- Whether the four "service" emails are lawful as service messages. They are sent only to people who opted in, with
  their own consent wording (P71).
- The marketing email `lifecycle_arrival` (P72).
- Storing the arrival date with the account (P73), and the caps and the "ignored" rule (P74).
- The countdown's phone reminders at 09:00 (quiet hours and the daily cap apply).
