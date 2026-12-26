# Verified provider directory (draft)

> **Draft. Not checked by a lawyer.** The verification standard, the wording shown to businesses and to the public,
> the accepted membership bodies and every disclaimer below are proposals for the owner and a lawyer to decide
> (legal review P48 to P55 in `docs/legal-review-list.md`). Nothing here is a statement of the law.

A list of local services that asked to be listed and that our staff checked by hand: vets, accredited trainers and
behaviourists, groomers, dog walkers and pet sitters, boarding and day care, and rescues. It shows in **Near you**
(the Local screen) under "How to choose", filtered to the area the person typed.

- Flag: `directory` (`www/js/app/core/flags.js` and `www/config.js`, **off**). Remotely it can only be switched off
  (`REMOTE_POLICY` in `core/remote-flags.js`): switching it on is a release.
- With the flag off the app is unchanged and fetches nothing new (no module, no wording, no listings);
  `provider-apply.html` says applications are not open and sends nothing; the admin console has no Directory tab.
- With the flag on, the listings show only when accounts (Supabase) are configured, the place chosen is in the UK,
  and the app is not running as a file or in the Claude preview. Otherwise nothing new shows.

## Who is never listed

Breeders and anyone who sells puppies or kittens, whatever they pay or offer. This is enforced three times: the
application page and `directory_apply()` refuse wording such as "breeder", "puppies for sale" or "stud dogs"
(`no_breeders`), staff tick "Not a breeder or seller" after checking the website and adverts, and the app drops any
listing that looks like one, whatever the server sends.

## The verification standard, per type

Every type: **Business and contact are real** (the business exists at the town given, the contact is connected to
it, a reply from the contact email) and **Not a breeder or seller**. Then:

| Type | Evidence asked for on the form | What staff check | Register |
| --- | --- | --- | --- |
| Vet (practice or individual vet) | Whether the number is the practice's or a vet's; the RCVS number | The practice or vet is on the RCVS register with that number, name and town | [RCVS Find a Vet](https://findavet.rcvs.org.uk/find-a-vet-practice/) (practices). Individual vets: *[link to the RCVS register of veterinary surgeons, for the owner to add]* |
| Trainer, behaviourist | The membership body's name (typed, not chosen from a list), membership number, insurer; reward-based methods and insurance declarations | The body is on our **accepted list**; the membership is confirmed on the body's register or with the body; an in-date insurance certificate; nothing aversive on their website or materials | The body's register, from the accepted list (its address is entered with the body); otherwise *[placeholder]* |
| Groomer | Whether they need a council licence (and if so the council and number), insurer | The licence with the issuing council, or "not needed" with the reason; an in-date insurance certificate | [GOV.UK: find your local council](https://www.gov.uk/find-local-council), [mygov.scot: find your local council](https://www.mygov.scot/find-your-local-council) |
| Dog walker or pet sitter | As groomers, plus the reward-based methods declaration | As groomers, plus methods | As groomers |
| Boarding or day care | Council, licence number and expiry date (not past), insurer; methods declaration | The licence with the issuing council (number, name, address, activity, expiry); insurance; methods. An expired licence cannot be approved (`licence_expired`) | As groomers |
| Rescue | Charity or company number, regulator | The number, name and status on the regulator's register | [Charity Commission (England and Wales)](https://register-of-charities.charitycommission.gov.uk/), [OSCR](https://www.oscr.org.uk/search-charity-register/), [Charity Commission for Northern Ireland](https://www.charitycommissionni.org.uk/charity-search/) |

Only registers whose addresses already appear in this repository are linked (`www/data/local-links.json` and these
docs). Anything else is a placeholder in *[brackets]* for the owner to fill in after checking it.

**Licensing (legal check needed, P50).** In England, boarding for dogs or cats (including home boarding) and dog day
care need a licence under the Animal Welfare (Licensing of Activities Involving Animals) (England) Regulations 2018.
Whether grooming, dog walking or pet sitting needs any licence, and the rules in Scotland, Wales and Northern Ireland,
are not set out here: the form asks groomers and walkers whether they need one, and staff may mark the licence check
"not needed" for those two types only, with the reason. A lawyer should confirm the position for each nation before
launch.

### Accepted membership bodies (trainers and behaviourists)

The table `directory_bodies` is **seeded empty on purpose**. Which bodies to accept is a decision for the owner and a
lawyer (P49), not something written into the code. Until a body is added and active, no trainer or behaviourist can
be approved: the "Body on the accepted list" check cannot be ticked (`body_not_accepted`).

Admins add, change and switch off bodies in the console (Directory tab, "Accepted membership bodies"); bodies are
never deleted, so the audit log keeps making sense. The name must be written the way applicants write it (matching
ignores case and extra spaces). The body's name is shown on approved listings ("Their membership of ... is confirmed");
adding one is not otherwise presented as an endorsement.

## The procedure

1. **Apply.** The business fills in `provider-apply.html`: business details (public once approved), the areas they
   serve as **postcode districts only** ("ZZ1", never a full postcode), the evidence for their type, a staff-only
   contact, and the declarations; they read the data-use notice and the directory terms (drafts) and tick that they
   accept them. The exact wording they saw and ticked is saved with the terms version (`directory-draft-1`). The
   application is saved as **Waiting** (`pending`) and they get a reference (D and seven characters). **Nothing is
   ever approved by itself.**
2. **Review (moderators and admins).** In the console's Directory tab, a reviewer moves it to **In review**, checks each
   item on the checklist against the public register or a document they saw, and ticks it with what they checked
   (kept with the check, with who and when, and in the audit log). Internal notes are for staff only. A reviewer can
   put it back to Waiting while they wait for an answer.
3. **Decide (admins).** Approve only when every check is ticked (or, for a groomer's or walker's licence, marked not
   needed). Approving sets "verified on" to today and **re-verify by** to 12 months ahead by default (at most 24).
   Or reject, with the reason. Tell the business from the shared support inbox, never a personal address.
4. **Listed.** The listing shows in Near you to people whose area it serves, with "Verified by us on <date>: what we
   checked" listing each check that was ticked.
5. **Re-verification.** "Due for re-verification" in the console lists approved listings due within 30 days and lapsed
   ones. After the date passes the listing stops showing at once (the public call never returns it) and becomes
   **Lapsed**: nightly with pg_cron if installed (`trialrun-directory-expire`, 03:41 UTC), and each time staff open the
   queue. Re-verify by checking again and approving again, which sets new dates.
6. **Problems.** Each listing has "Report a problem with this listing", which opens the support page with "Something
   else" chosen and the listing's reference filled in; it arrives with the other concerns. Each application in the
   console shows how many open reports quote its reference. An admin can **suspend** a listing (it disappears at
   once; it can be reinstated by approving again) or **remove it for good** (typing the reference to confirm; the
   audit log keeps only the reference, type and status).

Roles: moderators review (queue, checklist, notes, in review, back to waiting); admins also approve, reject, suspend,
reinstate, set the paid and referral labels, download a business's record (for an access request), remove listings
and edit the accepted bodies. The database checks the role on every call (`require_admin`) and every call writes the
audit log with the reason.

## What we do not check (shown on every listing)

- The quality of their work, their prices, their availability or how they will treat an animal.
- Their premises (we do not visit).
- Day-to-day use of reward-based methods: they signed a promise, and we check their website and materials, but we
  cannot watch every session.
- Anything after the "verified on" date, until we check again.

Draft disclaimer (P48): "Listings are businesses that asked to be listed and that we checked against the evidence
above on the date shown. A listing is not a recommendation or a guarantee. Ask your own questions (see How to
choose)."

## Money: paid partnerships and referral links

Listing is free and nobody can pay to be listed or to appear higher. Listings are in **alphabetical order** (the database sorts them by name and the
app keeps that order); payment never changes the order or who is listed. If there is a paid
partnership or a referral link with a business, an admin sets the label and the listing carries the same labels as
partners in Near you ("Paid partnership", "Referral link — we may earn a fee"), and its website link gets
`rel="sponsored"` (P53).

## Privacy

**The area typed stays on the phone (P55).** Near you never sends the district, postcode or town the person typed.
When it is a postcode district such as "ZZ1", the app sends only the postcode **area letters** ("ZZ", a region of many
districts) to `directory_listings`, and works out on the phone which listings serve the district. For a town, nothing
about it is sent: every approved listing is fetched (there will be few at first) and matched on the phone by town.
We chose the area letters rather than "all listings, always" so the download stays small as the directory grows, and
rather than the district because the letters cover a wide region. The call uses the public key, never the person's
session, so who looked is not linked to an account. Nothing is cached on the device: the list lives in memory until the
app closes. (Signed-in sync already uploads the saved area; that is P03 and unchanged here.)

**Businesses' data (P51, P52).** Businesses do not need an account. The contact name, email and phone are for staff
only; the public fields (name, description, website, phone, email, town, nation, districts, the membership body for
trainers and behaviourists) show only once approved. The tables have row level security with no policies and no
grants; only the functions in `0026_directory.sql` read or write them.

- Access: an admin downloads a business's record from the console (`admin_directory_export`, audited). If the
  contact also has a Pawprentice account with the same email, Download my data includes their applications
  (`export_my_data`, `admin_export_user`).
- Deletion: deleting that account deletes applications that never became a listing (waiting, in review, rejected).
  A listing that was approved (approved, suspended, lapsed) is the business's record and stays until the business
  asks staff to remove it (P52).
- Retention: **no period set** for applications, rejected applications or listings (P52; the notice on the form has
  a placeholder).

**Bot protection and limits.** `directory_apply()` allows 3 applications a day per contact email and 40 an hour in all
(`too_many_requests`), one waiting, in review or approved application per business, type and email (`already_applied`), and checks every field
again. With `directoryApplyUrl` and `turnstileSiteKey` set in `config.js`, the page shows a Cloudflare Turnstile check
and posts to the email Worker's `POST /forms/directory`, which checks the token (action "directory") before calling
`directory_apply()` with the public key (`worker/email/src/store.ts`). The page also stops repeated sends from one tab.

## Owner actions before switching it on

1. Run `supabase/migrations/0026_directory.sql` (after 0025). Check pg_cron scheduled `trialrun-directory-expire`.
2. Decide, with a lawyer, the verification standard above and **which membership bodies to accept** (P48, P49); add
   them in the console.
3. Have the lawyer confirm the licensing position for each nation (P50), the data-use notice, lawful basis, retention
   and the directory terms on `provider-apply.html` (P51, P52), the disclaimer (P48), and the labels (P53).
4. Fill in the placeholders: the RCVS register of individual vets, retention periods, the terms.
5. Set up Turnstile and the email Worker route (`directoryApplyUrl`, `turnstileSiteKey`) so applications are
   bot-protected.
6. Agree who reviews, how fast, and the reply templates; staff reply from the shared support inbox.
7. Switch `directory: true` in `www/config.js` in a release.

## Files

- `supabase/migrations/0026_directory.sql`: tables, checks, functions, permissions, expiry, export and deletion.
- `supabase/tests/directory_check.sql`: RLS, only approved and unexpired listings visible, validation, rate limits,
  role checks, approval rules, accepted bodies, audit, expiry, export and deletion.
- `www/provider-apply.html`, `www/js/provider-apply.js`: the application page.
- `www/js/app/features/directory.js`, `www/content/{en,de,cy}/strings-directory.json`: Near you (German and Welsh
  are drafts for review).
- `www/js/admin/directory.js`: the console's Directory tab (English only).
- `worker/email/src/store.ts`: `POST /forms/directory`.
- `tests/directory.js`: the browser tests.
