# Research data (E9, the `research` flag)

Machinery for sharing an anonymised outcomes dataset with a university research partner, with people's separate
consent. **There is no research partner yet.** Nothing here names a university, a study or an ethics approval, and
nothing is shared until the owner has done the steps in "Before anything is shared" below. Everything marked
**LEGAL P111** to **LEGAL P115** is for the lawyer (`docs/legal-review-list.md`).

**Off by default.** `flags.research` is `false` in `www/js/app/core/flags.js` and `www/config.js`, and the remote
switch (`flags.json`) may only turn it off (`REMOTE_POLICY` in `core/remote-flags.js`). With the flag off the module
is not fetched (`later(...)` in `main.js`), `strings-research.json` is not loaded, nothing is stored on the phone, Me
and the check-in thank-you screen look exactly as before, and the admin console has no "Research data" tab and calls none of
its functions (if it were reached anyway, the export button stays disabled). `tests/research.js` part 1 checks this, including with check-ins on and research off.

| Piece | Where |
|---|---|
| Consent, withdrawal, the research view, de-identification, the export | `supabase/migrations/0038_research.sql` |
| The data dictionary's heading without the product's name (after the rebrand) | `supabase/migrations/0053_research_heading.sql` |
| Database checks (RLS, grants, k-anonymity, the files, withdrawal, deletion) | `supabase/tests/research_check.sql`, `research_heading_check.sql`, `privacy_check.sql` |
| The Me card, the consent screen `#/research`, the offer after a check-in | `www/js/app/features/research/index.js` |
| Wording (en; de and cy drafts) | `www/content/{en,de,cy}/strings-research.json` |
| The admin tab "Research data" | `www/js/admin/research.js` (one `createResearch` block in `console.js`) |
| Privacy notice section (draft, for the lawyer) | `www/privacy.html#c-research` |
| Browser tests | `tests/research.js` |

## 1. Consent

**Separate and specific.** Research use has its own consent: it is not part of usage statistics (`docs/analytics.md`),
check-ins (`docs/outcomes.md`), lifecycle emails or marketing, and none of those turns it on. Saying no, or never
answering, changes nothing else in the app.

**Opt-in, adults, signed in.** The screen `#/research` (from Me, or from the offer after a check-in) explains in plain
words what it is for, that there is no partner yet, what would be shared, what is never shared, how people are
protected, who would receive it and how to stop. To agree, the person ticks "I am 18 or over" (required, a
self-declaration like the meet-ups' 18+ step; no ID is asked for) and may choose an age band ("Prefer not to say" is the
default). It needs an account, so the choice can be seen and stopped from any phone; signed out, the screen says so.

**Versioned and recorded.** The wording has a version (`RESEARCH_VERSION`, now `research-1`, in
`features/research/index.js`). `research_consent(p_version, p_wording, p_adult, p_age_band)` stores the exact text
that was on screen with the version, the time, the age band and the 18+ tick in `research_consents` (append-only), and
keeps one `research_enrolments` row while the person agrees. The database refuses a "yes" without the 18+ tick
(`adult_required`, and a check constraint). When the wording changes, raise the version: people who agreed to an older
version see "The wording has changed since you agreed" in Me and can read and agree again; the export's manifest
counts people per version, so a partner (and the owner) can see which wording each row was given under. Whether
older versions stay valid after a change is **LEGAL P113**.

**Withdraw at any time.** Me has "Stop research use", with an inline confirmation that says plainly: "You will be left
out of every copy made from now on. A copy already shared with a research partner cannot be called back: it has no
names or account details, so nobody can tell which row was yours." `research_withdraw()` deletes the enrolment (so the
person is in no later export), records the withdrawal with the wording shown, and returns how many past exports they
were in, which the confirmation repeats ("You were in 2 copies made before today, which cannot be called back").

**Offered once after a check-in.** When a signed-in person finishes a check-in, the thank-you screen gets one extra card
at the end ("One more thing, if you like"), with "Read more and decide" and "No thanks". It is not a pop-up, does not
block anything and is shown only once per phone (the time is kept in `trialrun.research.v1`); "No thanks" is
remembered and the card never comes back. People who already agreed never see it.

**Under-18s.** Excluded by the required 18+ self-declaration. There is no age check beyond that (**LEGAL P113**).

**On the phone.** `trialrun.research.v1` keeps only the state shown in Me (on/off, version, date agreed) and whether
the offer was shown or declined; the database is the record.

## 2. The research view

`research_source` (internal) holds consenting, non-staff accounts. `research_dataset` is built only from it and has
**no account id**: one row per person, with

- `study_id`: the first 16 hex characters of an HMAC-SHA-256 of the account id with a 32-byte random key made for one
  export and never stored. Each export (so each partner and each delivery) gets new ids; they cannot be traced back to
  an account or linked across exports. Outside an export the key does not exist and the view is empty.
- Quasi-identifiers: `course` (puppy, kitten, rescue), `place` (nation level: eng, sco, wal, ni, ie, fr, nl, es, at,
  de, ch, us, nz, other; German states and Swiss cantons become their country), `age_band` (10-year bands from 18, or
  not_given), `start_month` (YYYY-MM).
- Outcomes: test passed (all three parts), certificate held, weeks from start to the first certificate in bands
  (0-1, 2-4, 5-8, 9-12, 13-26, 27-52, 53+), Road stops and lessons done, theory score in bands of 10 percentage points,
  each test part passed, practice trial finished, points in bands.
- Check-ins at 1, 6 and 12 months (`checkin_answers`, 0024): answered/skipped/not answered, still have the animal, why
  not (coded), vet registered, insured, microchip details up to date, behaviour problems (codes, sorted), confidence
  0 to 10.

Never included: names, the pet's name, email, account id, free text (the check-ins have none; nothing typed anywhere in
the app), town or postcode, exact dates (nothing finer than a month), device or usage-statistics data, payments,
households, meet-ups. The full list of columns and their values is in `research_fields()` and in every export's
data dictionary.

Nobody can read the tables or views through the API: only the functions below use them (`research_check.sql` checks
the grants).

## 3. De-identification

**k-anonymity.** In every export, every combination of the quasi-identifiers (course, place, age_band, start_month)
is shared by at least **k** people. k is 10 by default; admins can raise it (10 to 100; the database refuses lower),
with a reason, in the admin tab. Each change is audit-logged.

**Generalisation, then suppression.** Each quasi-identifier has a ladder:

| Field | Level 0 | Level 1 | Level 2 | Level 3 |
|---|---|---|---|---|
| course | puppy, kitten, rescue | dog, cat | removed (`*`) | |
| place | nation | uk, europe, elsewhere | removed | |
| age_band | 10-year band | 18-34, 35-54, 55+ | removed | |
| start_month | month | quarter | year | removed |

The export tries every combination of levels (3 × 3 × 3 × 4 = 108) and takes the one with the fewest steps up the
ladders (then the fewest people left out) that leaves at most `max_suppress_pct` of people (5% by default, 0 to 20)
in a group smaller than k. Those people are then left out of that export (suppressed). The same levels apply to the
whole file (global recoding). If not even the fully generalised file has k people, nothing is exported
(`too_few_people`).

**The report.** The admin tab shows, and the manifest and data dictionary record: people consenting, rows exported,
people left out, the level used for each field, the number of groups and the smallest group, and consent version
counts.

**Aggregates and noise.** `aggregates.csv` has counts per course group (everyone, test passed, certificate, weeks to
certificate, and per check-in wave the status, still have, vet registered and insured answers). Counts from 1 to k-1
are not shown, and when that would leave exactly one hidden count in a measure the next smallest is hidden too, so it
cannot be worked out from the total. **Optional noise:** if the admin ticks "Add small random noise", every count shown
in `aggregates.csv` gets a random whole number from -2 to +2 added (never below 0), and the manifest and data
dictionary say so. **Row-level data never gets noise**: `research-data.csv` is exactly what the view holds after
generalisation and suppression, and the manifest says `"row_level": "never"`.

**Limits (for the DPIA).** k-anonymity does not stop someone learning a fact about a group in which everyone gave the
same answer (no l-diversity or t-closeness check), and the secondary suppression in the aggregates is simple (it does
not consider sums across groups). The check-in answers and outcome columns are not quasi-identifiers in this method; if
a partner could link them to other data about the same people, that must be ruled out in the agreement. Whether the
file is anonymous or pseudonymous data in law is **LEGAL P112**; treat it as personal data until the lawyer says
otherwise.

## 4. The export (admin only)

Admin console, "Research data" tab, before the audit log (admins only, not moderators; the tab exists only with
`flags.research` on):

1. **Who is taking part:** the number of people with research consent (shown as "fewer than k" when below k), by
   wording version.
2. **Settings:** k and the largest share left out, with a reason (audit-logged).
3. **Make an export:** a required "Data-sharing agreement reference" (free text, 3 to 200 characters) and the noise
   tick. The button **"Make the export" is disabled until a reference is entered and `flags.research` is on.**
   `admin_research_export(p_agreement_ref, p_aggregate_noise)` builds four files, which the browser downloads:
   - `research-data.csv`: one row per person, the columns of the data dictionary.
   - `aggregates.csv`: counts per course group, with small counts hidden (and noise if chosen).
   - `data-dictionary.md`, headed "Research dataset: data dictionary" (no product name, since 0053: the database cannot
     read `www/brand.json`, and the agreement names the product): who is in it, the de-identification used in this export, every column and its values, and
     how (not) to read the data (self-selected, self-reported, no comparison group, no causal claims).
   - `manifest.json`: format `trial-run-research-v1`, export id, date generated (day, UTC), the agreement reference,
     k, the largest share left out, people consenting, rows, suppressed, groups and smallest group, the
     quasi-identifiers and their levels, consent version counts, the noise method, and the SHA-256 of each of the
     other three files. The manifest's own SHA-256 is in the audit log and the export record.
4. **Past exports:** when, by whom, the agreement reference, rows, left out, k, noise, manifest SHA-256.

Every export writes `research_exports` (no account link for the admin, their email as text), `research_inclusions`
(which accounts were in which export, never which row: the study ids are not kept), and an audit log entry whose reason
is the agreement reference. The database cannot know the app's flag, so the flag gate is in the console; the database
gate is the admin role and the required reference.

**Download my data** (`export_my_data`, and the admin's data export) gets a `research` section: the person's
enrolment, every consent and withdrawal with the wording shown, and the date and agreement reference of each export
they were in. Deleting the
account deletes all of it (`on delete cascade`); a copy already handed over cannot be changed (**LEGAL P114**).

## 5. What a partner would receive

The four files above, for one export, and nothing else: no access to the database, the app or the console, and no way
to ask for a particular person. A later export is a new file with new study ids; rows cannot be followed from one
export to the next. If a partner needs longitudinal data across exports, that is a change to this design and needs the
lawyer (**LEGAL P112**, **P115**).

## 6. Before anything is shared (owner steps)

None of these is done. In order:

1. **Lawyer** reviews P111 to P115, the consent wording in `strings-research.json`, and the privacy notice section
   `www/privacy.html#c-research` (a draft, marked with a LEGAL comment).
2. **DPIA** (data protection impact assessment) for research sharing, using sections 2 and 3 above, including the
   limits listed under "Limits". Decide k and the largest share left out there; raise k if the DPIA says so.
3. **Find a partner** and agree the study. The partner's **ethics approval is held by the partner** (their university's
   research ethics committee): ask for the approval reference and keep it with the agreement. We do not run or approve
   the study.
4. **Data-sharing agreement** signed with the partner (purpose, no re-identification, no onward sharing, security,
   retention and deletion, publication of only aggregate results with small-number rules, international transfer if
   any, audit). Its reference is what the admin enters for each export.
5. **Privacy notice:** name the partner and the purpose before the first export (**LEGAL P115**), and have the de and
   cy wording reviewed by native speakers (`docs/i18n/`).
6. **Switch on** `flags.research` in `www/config.js` (the app's consent screens and the admin export). Consent can be
   collected before a partner is found, but only with wording the lawyer has approved.
7. **Each export:** check the report (rows, left out, levels), send the four files by a secure route agreed in the
   data-sharing agreement, and keep the manifest. Never edit the files after making them (the hashes would not match).

**Changing the wording:** edit `strings-research.json` (en, de, cy), raise `RESEARCH_VERSION`, and get the lawyer's
sign-off. People who agreed to an older version keep being included unless the lawyer says otherwise (**LEGAL P113**);
to exclude them, change the export's source filter in a new migration.

## 7. What needs review

- **Lawyer:** P111 to P115 (`docs/legal-review-list.md`) and the privacy notice section.
- **Native speakers:** `strings-research.json` in de and cy are drafts (`docs/i18n/`).
- **A statistician or the partner:** the ladders, the bands, k and the suppression limit, and the aggregate noise.
