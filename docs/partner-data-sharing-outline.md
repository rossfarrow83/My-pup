# Partner data-sharing agreement: outline for legal review

**Status: draft outline for a lawyer. Not legal advice and not ready to sign.** Every point marked
**[Legal]** needs a decision or wording from a qualified lawyer (UK GDPR and the Data Protection Act 2018;
check the position in Scotland and Northern Ireland for councils and charities there).

It describes what the partner portal does today (`supabase/migrations/0004_partners.sql`,
`www/partners/`, `www/js/app/features/partners/`), so the agreement matches the product.

## 1. Parties and roles

- **Pawprentice** (the company running the app; working name) and **the partner** (a rescue, rehoming centre,
  breeder, breed club or council).
- Proposed position: **separate (independent) controllers**, each for its own purposes.
  - Pawprentice is controller for the person's account, course progress and certificate (it decides why and how
    they are processed, under its own privacy notice).
  - The partner is controller for its own adopter or buyer records, including the reference it types, any
    email it saves, and the shared progress once it receives or downloads it.
  - The person's choice to share is what moves data from Pawprentice to the partner.
- **[Legal]** Confirm separate controllers rather than joint controllers (Article 26) or Pawprentice as the
  partner's processor. Points to weigh: Pawprentice designs the sharing screen and decides which fields can be
  shared; the partner decides whom to invite and what it does with the result. If joint, an Article 26
  arrangement and a summary for people are needed.
- **[Legal]** For the parts Pawprentice does on the partner's behalf (storing the reference and optional email,
  showing the dashboard, the audit log), decide whether Pawprentice is a processor for those, and if so add
  Article 28 terms (instructions, confidentiality, security, sub-processors, deletion, audits).

## 2. Data involved

| Data | Who provides it | Stored where | Who sees it |
|---|---|---|---|
| Organisation details (name, type, area, website, registration number), staff emails and first names | Partner | Pawprentice (Supabase, London) | The partner's staff; Pawprentice admins |
| Invite reference (first name or the partner's own reference) | Partner | Pawprentice | The partner's staff |
| Invitee email (optional, only with the person's agreement) | Partner | Pawprentice | The partner's staff |
| That the person joined the partner's group | The person | Pawprentice | Pawprentice only, unless the person shares |
| Shared progress: road stops done (0 to 10), test parts passed, certificate code | The person, only while sharing | Pawprentice; and the partner's own copy if downloaded | The partner's staff, only while sharing |
| The person's consents and withdrawals, with exact wording, version and time | The person | Pawprentice (append-only) | The person; Pawprentice admins |
| Audit log (invites made, CSV downloads, colleague changes) | Generated | Pawprentice | Owners see staff actions; Pawprentice admins see all |

Never shared with partners: quiz answers, diary or notes, household names, location, the puppy's name.
Totals (invites, starts, completions) include people not sharing, but under 5 they show as "fewer than 5".

- **[Legal]** Whether totals that include non-sharing people need their own lawful basis or notice
  (completions are worked out from Pawprentice's certificate records). The small-number rule is meant to keep
  them anonymous; confirm the threshold of 5 is enough.

With the `partners2` flag (`docs/partners2.md`, not switched on), the partner may also receive, only about people who
share their progress: a name the person chose to share with that partner; a cohort CSV by opaque member id (when sharing started, stops done, test passed,
certificate issued, last change); and webhook events (started, test passed, certificate issued, sharing stopped) with that
id, sent to an address the partner chooses. The partner's logo and the person's choice to show the partner on their
certificate are kept by Pawprentice, and the public certificate check shows the partner's name to anyone with the code.
Hand-over pack ticks stay on the person's phone and are never shared. Cohort counts in that version include only
people who share, and any count from 1 to 4 shows as "fewer than 5".

- **[Legal]** Clauses the partner must accept before using the CSV or a webhook (security of the receiving system,
  deleting what it holds after "sharing stopped", no attempt to re-identify beyond its own invites): legal review P87.

## 3. Lawful bases (proposed)

- Pawprentice sharing progress with the partner: the person's **consent** (Article 6(1)(a)), freely given,
  specific, recorded with the exact wording, and as easy to withdraw as to give. Withdrawal deletes the shared
  copy in Pawprentice at once.
- The partner storing a reference or email with an invite: the partner's own basis (likely **legitimate
  interests** or steps before a contract), which the partner must document. **[Legal]**
- The partner's use of downloaded progress: the partner's own basis and notice. **[Legal]** Whether the
  partner may keep a CSV after the person withdraws, and for how long.
- **[Legal]** Whether consent can be "freely given" when a rescue or breeder is deciding whether to rehome or
  sell to the person. Proposed rule in the agreement: the partner must not make rehoming or sale depend on
  the person sharing progress (it may recommend the course).

## 4. Partner obligations (draft list)

1. Invite only people it is already in contact with about a dog, and tell them it uses Pawprentice.
2. Save an email only with the person's agreement (the portal asks the partner to confirm this each time).
3. Not type sensitive or extra personal data into references or welcome messages (the system blocks obvious
   contact details, but cannot catch everything).
4. Not make adoption or sale conditional on sharing.
5. Keep CSV downloads secure, use them only for following up with the person about their dog, and delete them
   when no longer needed (suggest: 12 months after the adoption or sale). **[Legal]** retention period.
6. Keep staff access current: remove leavers promptly; owners are responsible for colleague links.
7. Tell Pawprentice without delay about any breach involving shared data, and help with requests from people.
8. Not use Pawprentice's certificate as a qualification, licence or guarantee in its own marketing.

## 5. Pawprentice obligations (draft list)

1. Show the person exactly what is shared before they choose, keep the wording and time, and let them stop at
   any time (in the app, under Me).
2. Share only the three progress fields, only while sharing is on; never answers, diary, household or location.
3. Verify each organisation by hand before its invite links work, and re-verify on a change of name or type.
4. Host the data in the UK (Supabase, London region), with row-level security and an audit log.
5. Delete: shared progress on withdrawal; memberships, consents and shared progress when the person deletes
   their account; unused invites 12 months after they expire or are cancelled (optional nightly job).
6. Help the partner with requests and breaches that involve the portal.

**[Legal]** Whether the consent records should outlive account deletion (today they are deleted with the
account, consistent with `delete_my_account`), as evidence that sharing was agreed.

## 6. People's rights

- The person can see and withdraw their sharing in the app at any time, leave a partner's group, or delete
  their account (which removes everything Pawprentice holds about them, including shared progress).
- Requests about what the partner holds (its CSVs, its own records) go to the partner. Requests about the
  account go to Pawprentice. Each forwards misdirected requests within an agreed time. **[Legal]** time limit.

## 7. Commercial terms that touch data

- Plans (pilot, rescue, breeder, club, council) are sold on the web only, by invoice or card (Stripe), never
  inside the store apps. Plan changes are made by Pawprentice, not the partner.
- **[Legal]** The store plan's open question: whether a pass that a partner pays for, redeemed on the website
  and used in the iOS app, is allowed under Apple's rules 3.1.1 and 3.1.3(b). The app never sells, unlocks or
  takes a code itself; a `#partner=` link only joins a group.
- **[Legal]** Use of "plan" rather than "licence" in the product, and that the certificate is not described as
  "certified" or "official".
- Breeders and breed clubs: Pawprentice does not check, rate or recommend breeders; the app says so on the
  invite screen, and partners are never listed in the app's "Partners and perks". **[Legal]** Confirm the
  agreement's wording on endorsement, and whether breeder partners need a licence number before verification.

## 8. Other clauses to include

Term and termination (and what happens to invites, groups and shared data at the end); liability caps;
confidentiality; changes to the sharing wording (bump `partner_share_version()`, and decide whether people who
shared under an older wording must be asked again **[Legal]**); governing law; notices; a schedule listing
the fields shared and the security measures.
