# Council and examiner portal (draft)

Plan item D7. Two things for public bodies, built behind the `councilPortal` flag (off), on top of the partner portal
(`docs/partner-guide.md`, `docs/partners2.md`):

1. **Council dashboards.** A UK council (or another public body that wants to promote responsible ownership) gives
   people a link. Someone who opens it is told exactly what linking means and chooses; if they link, the council sees
   only **totals for its whole area** of the people who linked: how many linked, finished the 10 stops, passed the
   test and got a certificate, overall and by month, with every count under 5 (none at all too) shown as "fewer than
   5". Never a name, an email address, answers or a row about one person. Stopping, in Me, deletes the link at once.
2. **Examiner hand-off.** Where the rules in Where you live (`places.json`) mention an official knowledge test, the
   Pass screen says plainly that our certificate is **not** that test, and offers a hand-off to an examiner
   organisation from a list Pawprentice's admins keep (empty until an admin lists one). The person chooses the
   organisation and exactly which details to share (first name, email address, course completion date, practice
   scores; nothing ticked to start). The examiner sees only that copy, until the person withdraws (which deletes it)
   or it expires.

Status: draft for the legal review (P123 to P128 in `docs/legal-review-list.md`). No examiner, council, phone number,
address or website is named anywhere in the code or content; the examiner list ships empty.

## Flag

`councilPortal` in `www/config.js` and `core/flags.js` (default `false`). The remote switches can only turn it off
(`core/remote-flags.js`: `{ off: true, on: false }`).

With the flag off nothing changes and nothing new is fetched (`tests/council.js` section 1 checks each):
- the app: `features/council/` is not loaded (main.js `later` lines), `#council=` links are ignored, nothing is stored
  for them, Me and the certificate are as before, and no `council_*`, `handoff_*` or `examiner_*` call is made;
- the partner portal: `partners/council.js` and `strings-council.json` are not fetched; a council organisation has the
  usual five tabs;
- the admin console: no Councils & examiners tab, and `js/admin/council.js` is not fetched.

The database part (0035) can be run before the flag is switched on: with no council organisations set up by an admin,
it changes nothing for existing partners (an existing `council` partner organisation stays where it is, with its
per-person tools, until an admin moves it).

## Where things are

| Part | Files |
|---|---|
| Database | `supabase/migrations/0035_council.sql`, `supabase/tests/council_check.sql` (and one line each in `run.sh`, `privacy_check.sql`, `security_check.sql`) |
| App | `www/js/app/features/council/index.js` (council links, Me, progress while linked), `handoff.js` (the Pass card, the hand-off screen, Me) |
| Portal | `www/partners/council.js` (Area dashboard, Invite links, Hand-offs), `portal.js` (`EXT.tabsFor`, `EXT.lockType`, loading the module) |
| Admin | `www/js/admin/council.js` (Councils & examiners), `console.js` (fetched when the tab is opened) |
| Wording | `www/content/{en,de,cy}/strings-council.json` (`council.*` for the app; `portal.council.*` English only), `www/content/{en,de,cy}/examiners.json` (which places, and the "not the official test" text) |
| Tests | `tests/council.js` (browser), `supabase/tests/council_check.sql` (database) |

## The data model (0035)

It reuses the partner tables (`partner_orgs`, `partner_members`, `partner_staff_invites`, `partner_audit`) and adds:

- `partner_orgs.type` may now be `examiner` (only an admin creates one; no owner can change a type to or from it, or
  the type of an organisation in the council portal).
- `council_orgs`: which organisations are in this portal and as what (`council` or `examiner`). A council in it is
  **aggregate only**: the database refuses per-person invites for it (`council_aggregate_only`), and an admin cannot
  move a council that already invited people one by one (`has_individual_invites`).
- `council_codes`: a council's invite links (`#council=CODE`, a label with no names or contact details, a year by
  default, can be stopped).
- `council_links`: who linked to which council, with the month each step first happened while linked (finished the
  10 stops, passed the test, got a certificate; the certificate is checked by the database itself). At most 3
  councils at a time. Deleted when the person stops, or with the account.
- `council_consents`: every link, stop, hand-off and withdrawal, with the exact wording shown and its version
  (`2026-12-c1`, `council_version()`). Kept when the link or hand-off is deleted, as for partner consents; deleted
  with the account.
- `examiner_listings`: which verified examiner organisation is listed for which place (`council_examiner_places()`:
  `de-ni`, `de-hb`, `de-nw`, `de-be`, the places whose rules mention an official test; see below). Empty by default.
- `examiner_handoffs`: one per person and examiner, holding only the fields chosen (the database checks each value is
  there if and only if its field was chosen), the status the examiner set, and `expires_at`. At most 3 at a time.

No table is readable with the public key or by a signed-in user directly (row-level security on, no policies, no
grants); everything goes through the functions below, each checking who is calling.

| Function | Who | What |
|---|---|---|
| `council_code_info(code)` | anyone (public key) | A link's council: name, area, colour, approved logo, or why it does not work |
| `council_link`, `council_unlink`, `council_my_links`, `council_progress` | the person | Link with the recorded wording; stop (deletes the link); their links; stops done and test parts passed while linked |
| `examiner_list(place)`, `handoff_preview()`, `handoff_create`, `handoff_mine`, `handoff_withdraw` | the person | The listed examiners; what each field would share (from their own certificate and account); send; their hand-offs; withdraw (deletes the copy) |
| `council_overview`, `council_dashboard`, `council_export`, `council_create_code`, `council_codes`, `council_revoke_code` | council staff | Totals with suppression (null under 5); the CSV of the same totals (logged); links |
| `examiner_handoffs`, `examiner_set_status` | examiner staff | Only the organisation's own hand-offs that have not expired; booked, attended or withdrawn (logged) |
| `admin_council_overview`, `admin_council_create_org`, `admin_council_owner_link`, `admin_council_verify`, `admin_examiner_listing` | admins | Every change with a reason in the admin audit log |
| `purge_council()` | the retention job | Deletes expired hand-offs, and invite links stopped or expired over 12 months ago |

`export_my_data` includes the person's council links, consent records and hand-offs. Deleting the account deletes
all of them.

## What a council sees, and never sees

Sees: its own organisation, its links (with how many linked through each, suppressed), and the totals above for the
last 12 months (UK time), each count under 5 as "fewer than 5", and their CSV. Never: a name, an email address, an
account id, a postcode, answers, scores, a diary, or anything per person. The database has no function that returns
one.

**Secondary suppression (security review #26, `0040_secreview.sql`):** a hidden count can no longer be worked out
by subtracting the months, or the invite links, shown from the total: whenever what is hidden would add up to 1 to 4
people, the smallest month (or link) still shown is hidden too, so the portal labels a hidden cell "fewer than 5 or
hidden". **Still open (P124):** the same table on two days can sometimes show a change of one (someone linked, or
stopped, in between). That reveals how many, never who; rounding or a larger threshold would close it, at the cost of
less useful numbers. Decide with the legal review and the first councils.

## The examiner hand-off: which places, and what we say

Only what the content files already say is used; nothing new about the law is stated. `examiners.json` lists the
places whose rules in `places.json` mention an official test, and for each one which rule to show (with that rule's
own Checked or To check mark):

| Place | Rule shown (`places.json`) | Its mark |
|---|---|---|
| Lower Saxony (`de-ni`) | de-ni-r1: every dog owner must prove their knowledge in a competence test | To check |
| Bremen (`de-hb`) | de-hb-r1: since 1 July 2026, a theory test before getting a dog | Checked |
| North Rhine-Westphalia (`de-nw`) | de-nw-r1: owners of large dogs and listed breeds must prove competence | To check |
| Berlin (`de-be`) | de-be-r1: a voluntary theory test (frees the dog from the general lead rule) | Checked |

**Open questions (not built, P127):** Austria (a theory and practical course), Zurich, Fribourg, Neuchâtel and Basel
(courses with licensed providers or a check) are courses, not examiner tests, in `places.json`; whether any of them has
examiners a hand-off would suit is for the legal review. Who may hold the Lower Saxony, Bremen and NRW tests, and
whether Berlin's voluntary test has examiners, is not in our content: the card tells people to check with their local
authority, and admins list an examiner only after checking (owner step 4).

The card on the Pass screen (`examiners.json`, `general`): "This certificate shows that you finished {brand}'s course
and passed its practice test. It is not an official test: no authority sets, runs or recognises it, and it does not
replace a proof of knowledge that the law requires." Then that only a recognised examiner can hold the official test
(check with your local authority), the rule above, a note, and the offer of a hand-off.

The hand-off screen: the listed examiners (radio buttons; when none: "No examiner organisations are listed for {place}
yet."), the four fields as tick boxes showing exactly what each would share (from the person's certificate and account
on the server, nothing typed), and the consent sentence, which updates as they choose: "I agree that {brand} gives
{org} my {fields}, so that {org} can contact me about the official test. {org} sees only these details, and they are
deleted on {date} at the latest. I can withdraw at any time, which deletes their copy." Nothing is sent without the
box. The examiner can mark a hand-off booked, attended or withdrawn; the person sees that status in Me.

**Retention: a placeholder.** `council_handoff_retention()` is **90 days**, marked PLACEHOLDER in 0035: an assumption
for the pilot, not a legal decision (P126). Change it there (one line) once decided; the app reads it from the server
for the consent sentence's date.

## Owner steps

1. **Database**: run `supabase/migrations/0035_council.sql` on the project (after 0034). Run
   `bash supabase/tests/run.sh` against a scratch database first (it ends with "council: all checks passed").
2. **Retention**: the council periods are the items `council_handoffs` and `council_codes` of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10); no
   separate `trialrun-council` job. Until deleting is switched on, expired hand-offs are hidden from examiners but
   stay in the table.
3. **Legal review first**: P123 to P128 below, including the retention period (change it in 0035 if needed) and the
   agreements in step 6. The German and Welsh wording are drafts for native speakers (`docs/i18n/`).
4. **Examiners**: in the admin console, Councils & examiners, set up each examiner organisation (kind "Examiner
   organisation") only after confirming with the responsible authority that it is recognised to hold the official
   test in that place; send the one-time owner link to the person it named, through a contact you have checked;
   verify it; then add it to the place's list. Remove it from the list as soon as that changes. Every step needs a
   reason, kept in the audit log.
5. **Councils**: set up each council the same way (kind "Council or public body"), or verify a council that signed up
   itself in the partner portal (this moves it to the council portal; refused if it already invited people one by
   one). Its staff then make invite links (Invite links tab) for posters, leaflets and their website.
6. **Agreements**: before a council or examiner goes live, the agreement in P128 (a data sharing agreement for the
   examiner, who receives personal data; terms for the council, which receives only aggregates; public-sector
   procurement where the council pays).
7. **Switch on**: `councilPortal: true` in `www/config.js` (with `partnerPortal` and accounts), then `npm run sw`.
   For German or Welsh users, the locales as usual.

## Languages

The app's wording (`council.*`) is in English, German and Welsh; German and Welsh are **drafts** for the native
reviewers (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`). The portal and admin are English only, like the rest of
the portal: the `portal.council.*` keys are left out of the German file and kept in English in the Welsh file, as for
partners2. `examiners.json` is in all three, every item `draft`, in the content review plan under law (legal).

## Analytics

None: no event is added, and nothing about links or hand-offs reaches analytics.

## Needs review

- Legal: P123 to P128 (`docs/legal-review-list.md`).
- German: the consent sentences and the "not the official test" text, with the Sachkundenachweis wording
  (`glossary-de.md`).
- Welsh: the consent sentences ("gyda {org}" is used to avoid the â/ag mutation before a name).
- The differencing-over-time question above (P124).
