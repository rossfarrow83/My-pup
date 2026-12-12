# "Puppy's here" companion (C4)

For the first weeks after a puppy or kitten comes home: a plan to 16 weeks old, a socialisation checklist, simple
logs, the dates the owner wants reminding about, and a summary to show the vet. **Records only, never medical
advice.** Behind the `companion` flag, **off** by default. Everything in the plan and checklist is a **draft** waiting
for a vet and a behaviourist (the review list is at the end).

## Where it is

| Piece | Where |
|---|---|
| Screens | `www/js/app/features/companion/` (seven modules, lazy-loaded from `main.js` with `later(on("companion"), ...)`): `store.js` (the record on the device), `words.js` (wording helpers, the plan and checklist content), `sync.js` (the account's copy), `logs.js` (quick logging, patterns, weight chart and table, "Worried?"), `dates.js` (dates, reminders, .ics), `summary.js` (the vet summary), `view.js` (set-up, today, plan, checklist, the Me and certificate cards) |
| Wording | `www/content/<locale>/strings-companion.json` (English; German and Welsh drafts) |
| Plan and checklist | `www/content/<locale>/companion.json`: `plan-dog`, `plan-cat` (weeks 8 to 16), `social-dog`, `social-cat` (six groups of four). Every item `draft`. Review area `companion` in `features/review-plan.js` (vet and behaviourist) |
| Style | `www/css/companion.css` (including the print layout of the vet summary) |
| Database | `supabase/migrations/0023_companion.sql`; checks in `supabase/tests/companion_check.sql` and `privacy_check.sql` |
| Account calls | `TRCloud.companionSavePet`, `companionPush`, `companionPull`, `companionDeletePet` in `www/js/cloud.js` |
| Tests | `tests/companion.js` (browser, in the app job), the two SQL checks above (`supabase/tests/run.sh`) |
| Flag | `companion` in `core/flags.js` (off), `www/config.js` (off); remote flags may only switch it **off** (`core/remote-flags.js`) until the vet review is done |

## What it does

- **"My puppy has arrived"** (Me, and the certificate once it is earned): name, puppy or kitten, the day they came
  home (up to 60 days ahead, for "coming home on ..."), and a date of birth or, if unknown, an estimated age in weeks
  on arrival. Details can be changed later. One record per phone.
- **Today**: age and days at home, one-tap logging, recent entries, this week of the plan, dates coming up, "Worried
  about Biscuit?", and the record's settings (account, sharing, change, delete).
- **Plan**: weeks 8 to 16, one small focus a week and two short things to try, the current week marked. After 16
  weeks the plan stays to look back on.
- **Checklist**: sights, sounds, surfaces, people, handling, other animals (four each, kitten versions for a kitten).
  Each item is a checkbox; a ticked item can have a note. Framing is positive only: "met it calmly and happily", go
  slower if unsure.
- **Logs**: toilet (wee or poo; outside or inside for a puppy, in or outside the tray for a kitten; the last of each
  is an accident), sleep (fell asleep / woke up, which makes a nap or a night sleep by the hour it started; night
  wakings), meals (ate it all, some, none), weight (kg). Each is one tap at "now", or at a time typed first. An optional
  note goes with any of them. Entries can be removed.
- **Patterns** (Logs, for today, 7 or 28 days): counts only, as plain facts: toilet trips and accidents, how many came
  within 30 minutes of waking or of a meal, accidents by time of day, naps, night sleeps, night wakings, the longest
  sleep, meals by how much was eaten. "Most toilet trips came soon after waking up" appears only when more than half
  did (and there were at least four). Nothing is judged, compared with a norm or explained.
- **Weight**: a small line chart (one series, no legend, a marker and a tooltip per weight) that is one labelled image
  for screen readers, with **a table of every weight under it** as its text alternative. No growth curve, target or
  "healthy" range.
- **Worried?**: a button on Today and Logs that says "Contact your vet", "if it is an emergency, call your vet or the
  nearest emergency vet straight away", and links to Local help.
- **Dates**: the owner types what their vet, breeder or insurer gave them: vaccination, worming, flea treatment, vet
  appointment, microchip details registered, insurance renewal or other, with optional details, time and note. Each
  can remind on the day (08:00), the day before and on the day, or not at all. The app never suggests a date, a
  schedule or a dose.
- **Reminders** follow the live trial's (`features/trial/reminders.js`): in the iOS and Android apps, local
  notifications (ids 43000 to 43099, at most 20 at a time; the live trial uses 41000 to 41999; Android alarms are the
  ordinary inexact kind, and the screen says they may come a little late), refreshed whenever a date changes or the
  app comes back to the front; in a browser, a notification while a tab is open, and an **.ics calendar file** with an
  alarm for each reminder (the dependable way on the web). Dates without a time are all-day events.
- **Vet summary**: choose a period; the record's details, the dates entered (in the period and everything still to
  come), weights (chart and table), the logs week by week, notes, and how much of the checklist is ticked, with
  **"Records entered by the owner; not medical advice."** at the top and the bottom. Print it (or "Save as PDF" in
  the print window: the print layout shows only the summary), copy it as text, or share it (the phone's share sheet
  where there is one).
- **Kitten**: on a kitten course (cats flag), or when "Kitten" is chosen at set-up, the wording, toilet buttons, plan
  and checklist are the kitten versions. Kitten content is a draft like the puppy's.

## What it never does

- Give medical or behavioural advice, a diagnosis, or an opinion on whether something is normal.
- Suggest vaccination, worming or flea schedules, doses, products or dates. The only dates are the ones the owner
  types.
- Compare the animal's weight, sleep or toilet habits with a norm, a breed or a target.
- Send anything anywhere unless accounts are on and the person is signed in (then only to the account, below).
- Name sources it does not have: the plan and checklist carry no sources until the reviewers add them.

## Data and privacy

- **On the device by default**: `localStorage` key `trialrun.companion.v1` (`store.js`): the record (species, name,
  date of birth or estimated age, arrival date), its entries (kind, time, data, a note), what still has to go to the
  account, and reminder settings. It is separate from the course save (`trialrun.v1`), so it is not uploaded with the
  course progress. "Download my data" includes it (it takes every `trialrun.*` key on the device). Deleting the
  record (Today, "Delete this record") removes it from the device and, for the owner, from the account.
- **With accounts on and signed in**: a copy in `companion_pets` and `companion_entries` (0023), so it survives a new
  phone. The later change of each entry wins. Up to 5 records per account and 20,000 entries per record; entry data
  is checked against a list of fields per kind (no free-form fields), notes up to 300 characters. Row-level security:
  only the owner, and household members when shared, can read a record; nobody writes to the tables, only through
  the four functions. Covered by `export_my_data` (a `companion` section) and `delete_user_data` (0021, wrapped in
  0023); `supabase/tests/privacy_check.sql` checks both.
- **Household** (when the account belongs to a household, `docs/live-households.md`): the owner can share one record
  with the household; every member can then read it and add entries, change its details, and remove it from their own
  phone. Only the owner shares, stops sharing or deletes. A member's phone with no record of its own takes the shared
  one. Entries show only "added by someone in your household", never a name or an account id. If the owner deletes
  the record or stops sharing it, a member's phone says so and offers "Keep a copy as my own" (a new record with new
  ids on their account). Kept simple on purpose: one active record per phone, one household per record.
- **When an account is deleted**: a record shared with a household that has other members passes to the member who
  joined it first (as the household itself does, legal list P40); the person's other records are deleted with their
  entries; entries they made in records that stay with the household are kept without saying who made them. See P41
  and P42 in `docs/legal-review-list.md`.
- **Error reports**: the pet's name, notes and date labels are added to the values the error reports scrub
  (`TRTelemetry.configure({ sensitive })`, as `features/privacy.js` does).
- **Retention**: until the owner deletes the record or their account (see "Retention gaps" in the legal list). A
  removed entry keeps an empty row (no data) so other phones learn it was removed; it goes with the record.
- **Launch mode** (`docs/content-review.md`): unapproved checklist items show the "being checked" placeholder, and
  unapproved plan weeks are held back the same way (`words.js`), until the review is done.

## Known limits

- A dog record opened on a kitten page load (cats flag, kitten course) is worded with "kitten" in English, because
  the kitten course rewrites "puppy" in every string (`cats/species.js`); the species-specific wording
  (`companion.s.*_dog` and `_cat`) and the lists still follow the record.
- Browser notifications only come while a tab is open; the .ics file is the dependable reminder on the web.
- Days are counted by the phone's local calendar; a phone that changes time zone sees reminders at 08:00 local time
  of the new zone (native) or as the calendar app decides (.ics, floating times for timed dates).
- One record per phone: a second animal needs a second phone or deleting the first record (the account keeps up to
  five, and a phone without a record takes the first).

## Review list for the vet (and behaviourist)

Please check, and set `status`, `reviewer` and `reviewedAt` in `www/content/en/companion.json` (and the review log,
`node scripts/content-review.mjs`):

1. **Plan, puppy (`plan-dog`, weeks 8 to 16)**: each week's focus and the two things to try. In particular week 11
   ("ask your vet when your puppy can walk in public places"), week 13 (short times apart) and week 15 (grooming,
   standing on a scale). Are the ages right, is anything missing that matters more, is anything unsafe before
   vaccinations are complete?
2. **Plan, kitten (`plan-cat`)**: the same; week 8 (one room first), week 10 (handling), week 14 (the carrier), week
   15 (scratching). Are the weeks right for kittens that usually come home at 8 to 9 weeks or later?
3. **Checklist, puppy (`social-dog`)** and **kitten (`social-cat`)**: the 24 items each; in particular recordings of
   fireworks or thunder, meeting other dogs and cats, farm animals, and handling for vet visits. Wording that should
   be safer ("from a distance", "with an adult watching")?
4. **Framing**: the checklist's "tick when they have met it calmly and happily; if unsure, go slower" and the plan's
   "go at your puppy's pace". Anything that could push owners to flood or force exposure?
5. **The "Worried?" message**: "Contact your vet", the emergency line, and its place on Today and Logs. Should it name
   any signs that mean "call now"? (We have kept it generic so the app gives no medical advice.)
6. **Logs and patterns**: the facts shown (toilet trips within 30 minutes of waking or a meal; accidents by time of
   day; naps and night wakings; meals by how much was eaten). Is any of them likely to be read as advice, or worry
   owners without reason? Should any be removed?
7. **Weight**: shown as entered, with no curve or range. Is that right, or should it say more plainly "ask your vet
   about your puppy's weight"?
8. **Date types**: vaccination, worming, flea treatment, vet appointment, microchip details registered, insurance
   renewal, other. Missing ones (for example neutering, a second vaccination)? The reminder choices (08:00 on the day,
   or the day before too).
9. **Vet summary**: is the layout useful in a consultation; is "Records entered by the owner; not medical advice."
   the right note; anything a vet would want that is missing (for example the microchip number, which we do not ask
   for on purpose)?
10. **Kitten wording** (`companion.s.*_cat`, the tray toilet buttons): drafts like the puppy's.
11. **German and Welsh**: every companion string and the plan and checklist are drafts for a native speaker
    (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`).

For the lawyer: P41 and P42 and T16 in `docs/legal-review-list.md`.
