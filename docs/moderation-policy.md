# Moderation policy (DRAFT)

**Status: draft for legal and safeguarding review. Not yet in force.** Everything marked **[Decide]** or
**[Check]** needs a decision or a check before meet-ups are switched on. Phone numbers and addresses must be
checked against the official sources before launch.

This policy covers puppy prep circles (meet-ups), reports about meet-ups and people, the "Report a concern"
form on the website (`support.html`), and the admin console that moderators use (`www/admin/`). It does not
cover the course content (see `docs/content-review.md`).

Meet-ups have their own switch (`meetups` in `www/config.js`). Per the store launch plan, the first store
release ships with meet-ups **off**. They are switched on only when every item in "Before meet-ups go on" at
the end of this document is done.

## 1. What we moderate, and why

Meet-ups put adults who do not know each other in touch, to meet in person, sometimes with puppies. The main
risks are:

- someone being harmed or feeling unsafe at, or on the way to, a meet-up;
- a child at a meet-up, or an adult using meet-ups to contact children;
- meet-ups used to sell puppies or dogs (including unlicensed breeding, third-party sales and banned types);
- harassment, hate or sexual content in meet-up text or between people;
- private details (home addresses, phone numbers) being shared;
- a dog's welfare at risk.

What people can write is deliberately small: a title, the name of a public place, an area (postcode district
or town) and a first name. Contact details, links and home addresses are refused, and the word filter refuses
abusive words. Nobody can send private messages in Pawprentice.

## 2. Roles

| Role | Who | What they do |
|---|---|---|
| **Moderator** | **[Decide]** a named person and a named back-up, both 18+, trained on this policy | Reads the report queue, concerns and the word filter's review queue every day; hides meet-ups; warns, suspends and bans; replies to people who reported; escalates |
| **Admin** | **[Decide]** the founder and at most one other | Everything a moderator does, plus partner verification, account lookups, data requests (access and erasure), passes and certificates, the waitlist and the audit log |
| **Safeguarding lead** | **[Decide]** a named person (can be the founder) with safeguarding training **[Check]** what level | Decides on anything involving a child or an adult at risk, and on whether to tell the police or the council; owns the record of those decisions |
| **Data protection lead** | **[Decide]** | Handles access and erasure requests and data breaches; decides whether a breach is reported to the ICO |

People get a role only through SQL in the Supabase dashboard (`supabase/README.md`, section 10). Review the
list every quarter and remove people who no longer need it the same day they stop.

## 3. Response times

| What | Target | How it is measured |
|---|---|---|
| Report about someone at risk (reason "Something felt unsafe", "Someone may be under 18", "It is at a home, or asks for one", or a "Safeguarding" concern) | Read **as soon as possible and within 24 hours**; act at once where needed | Marked **Priority** in the queue |
| Any other report or concern | Read and acted on **within 24 hours** | The console shows "Due in" or "Overdue by" against 24 hours on each report, oldest first |
| Word filter review queue | Within 24 hours (the meet-up stays listed meanwhile) | The dashboard count |
| Reply to the person who reported (when they gave an email) | Within 24 hours of the decision | The note on the report |
| Appeal | Within 7 days | **[Decide]** |
| General support email | 2 working days | **[Decide]** |

**[Decide]** cover for weekends and holidays (a rota, or switching meet-ups off while nobody is available).
**[Not built yet]** an email alert to the moderator when a report arrives (the store plan asks for one); until
then the moderator checks the console at least twice a day.

## 4. Actions

Every action in the console needs a reason (at least a few words) and is recorded in the audit log with who,
what, when and why. The log cannot be changed or deleted from the console or the app.

| Action | What happens | When to use it |
|---|---|---|
| **Dismiss** | The report is closed; nothing happens to anyone | No rule was broken, or the report is about something else (reply if there is an email) |
| **Hide meet-up** | It disappears from every list except the organiser's; nobody new can join | It breaks the rules (a home, selling, contact details, unsuitable text), or while something is looked into |
| **Warn** | A warning is recorded against the person; nothing else changes. The moderator emails them | A first, minor breach |
| **Suspend for N days** (1 to 365) | They cannot list, set up, join or edit meet-ups until it ends. Their upcoming meet-ups are cancelled and they leave the ones they joined | A repeated or more serious breach, or while a serious report is looked into |
| **Ban** (type BAN to confirm) | As a suspension, with no end date. Also applies if they delete the account and sign up again with the same email | Serious harm or risk: threats, sexual behaviour, anything involving children, selling dogs after a warning, hate |
| **Lift** | Ends a suspension or ban early | After a successful appeal, or a mistake |
| **Note / Record an escalation** | Kept on the report or concern | What was checked, who was contacted, police or council references |
| **Delete account** (admins; type the email) | Deletes the account and its data through the same path as "Delete my account" | An erasure request, or exceptionally after a ban **[Decide]** whether to keep the account instead so the ban and records remain |

Suggested scale (to agree): first minor breach, warn; second, suspend 14 days; third, ban. Anything involving
a child, a threat or sexual behaviour: ban straight away and escalate.

Suspensions and bans are enforced by the database, not by the app: the meet-up functions refuse a suspended
person (`meetups_suspended`). A banned person can still use the course; only meet-ups are affected.

## 5. Escalation

The console shows this list beside every report. **[Check]** every number before launch.

- **Someone in danger now or a crime happening:** police on 999 (UK) or 112. Tell the person who reported to
  call 999 themselves. Hide and suspend while it is looked into. Record the police reference.
- **A crime, nobody in danger now:** the person can report on 101 or online. Keep everything (hide and suspend,
  do not delete). Give personal data to the police only on a written request, and record it.
- **A child may be at risk:** 999 if in immediate danger; otherwise the local council's children's social care,
  or the NSPCC helpline 0808 800 5000; online sexual contact with a child: CEOP (ceop.police.uk). Do not
  investigate or contact the adult. Ban, keep the records, tell the safeguarding lead.
- **An adult may be at risk:** 999 if in danger; otherwise the local council's adult safeguarding team.
  Someone at risk of suicide: Samaritans, 116 123.
- **A dog being hurt or neglected:** England and Wales: RSPCA, 0300 1234 999. Scotland: Scottish SPCA,
  03000 999 999. Northern Ireland: the local council's animal welfare service (nidirect), the USPCA, or the
  PSNI on 101. A dog in immediate danger: 999.
- **Puppy selling and banned types:** hide and warn or suspend. Unlicensed breeding or third-party sales
  (Lucy's Law): the council's licensing team. Scams: Citizens Advice consumer service (passes to Trading
  Standards). XL Bully type dogs may not be sold, given away or rehomed in England, Wales or Scotland
  **[Check]** Northern Ireland: the police on 101.
- **Personal data exposed:** hide it at once, tell the person, tell the data protection lead the same day. A
  breach that risks people's rights is reported to the ICO within 72 hours.

## 6. Telling people

- **The person who reported:** if they gave an email (the support form) or we can reach them, reply within 24
  hours of the decision with what we did, in general terms. Never tell anyone who reported them.
- **The person actioned:** for a warning, suspension or ban, email them with what happened, which rule, how
  long, and how to appeal. The console shows their email only after a reason is given, and that is audited.
  **[Decide]** standard wording for each email; **[Decide]** whether to tell them before or after in serious
  cases (safeguarding lead decides when telling them could put someone at risk).
- **Statement of reasons:** **[Check]** whether the EU Digital Services Act applies and requires a formal
  statement of reasons for each restriction.

## 7. Appeals

Anyone who is warned, suspended or banned, or whose meet-up is hidden, can appeal by replying to our email or
writing to the support address within **[Decide] 30 days**. Someone who was not involved in the decision looks
at it again within 7 days, using the report, notes and audit log. If the appeal succeeds, the moderator lifts
the sanction (with the reason "Appeal upheld" and the reference) and, where possible, tells the person who
reported. People who report can also ask us to look again at a dismissed report.

## 8. Record keeping

What the system keeps (see `supabase/README.md` for the tables):

| Record | Kept for | Notes |
|---|---|---|
| Reports | **[Decide]** (proposed: 2 years after closing) | A report is deleted if the reporter deletes their account (0002); it loses its link if the person reported deletes theirs. **[Decide]** whether that is right |
| Concerns from the support form | **[Decide]** (proposed: 2 years) | Includes an email only if the person gave one |
| Moderation notes and actions | **[Decide]** (proposed: 6 years for anything escalated to police or council, 2 years otherwise) | |
| Sanctions | While in force, then **[Decide]** | A ban keeps a one-way sha256 hash of the email so it applies to a new sign-up. **[Check]** with the lawyer: lawful basis (legitimate interests, preventing harm), retention, and the privacy notice wording |
| Audit log | **[Decide]** (proposed: 6 years) | Append-only. It holds the admin's email and the reasons they typed; ask admins not to type personal details in reasons |
| Data exports for access requests | Not kept by us | Send securely, then delete the file |

No automatic deletion of these is built yet; **[Decide]** the periods and add them to the nightly job in
`supabase/README.md`.

Data requests: access requests are answered within one month with the console's JSON export (reports made
about the person are included without the reporter's identity or note). Erasure requests use the console's
"Delete account". Record the request reference as the reason.

## 9. The word filter

`supabase/word-filter.json` holds three lists: **block** (profanity, sexual, hate, threats, drugs: the meet-up
text or first name is refused), **review** (words that are often fine but can signal a problem: dog words like
"bitch", puppy trade like "pups for sale" or "deposit", meeting alone, money: the meet-up is listed but goes in
the review queue) and **allow** (fine words that contain a blocked word). It runs in the database on meet-up
titles, places and areas, and on first names, after the existing checks for phone numbers, emails, links and
home addresses. Report notes are not filtered (only moderators read them) but the console highlights any hits.

Limits: no filter catches everything (for example letters split by symbols, misspellings, other languages), and
review hits will include innocent uses. Moderators should add terms they see in practice; changes go through a
pull request so they are recorded.

## 10. UK Online Safety Act notes (for the lawyer)

**[Check] all of this with the lawyer.** Our current understanding:

- Meet-ups make Pawprentice a **user-to-user service**: users can share content (meet-up listings, first names)
  that other users see. The Act applies to user-to-user services with links to the UK regardless of size.
- **Illegal content risk assessment:** needed before meet-ups go on, and kept up to date. Relevant priority
  offences may include threats, harassment and stalking, child sexual exploitation and abuse (grooming), fraud,
  and the sale of banned dogs. The assessment should record the small attack surface (no messaging, no images,
  first names only, text filters, adults only, public places) and the measures above.
- **Children's access assessment:** the service is for adults and meet-ups are 18+, but the age check is a
  self-declaration. A cartoon puppy may appeal to children. Record whether children are likely to use the
  service and why, and **[Check]** whether "highly effective age assurance" is needed for meet-ups.
- **Duties we try to meet:** easy reporting (in the app and on `support.html`, without an account), a complaints
  and appeals process (section 7), timely action on illegal content (section 3), terms that say how we protect
  users (**[Decide]** terms wording), record keeping (section 8), and a named person responsible.
- **Ofcom's codes of practice** set out recommended measures for small, low-risk services; **[Check]** which apply.
- **Other law:** UK GDPR and the Data Protection Act 2018 (moderation data, the ban hash, the audit log),
  the Children's code, the EU Digital Services Act if meet-ups are offered in the EU (notice and action,
  statement of reasons, possibly an EU legal representative), and Apple guideline 1.2 and Google Play's
  user-generated content policy (filter, report, block, timely response, published contact).

## 11. Before meet-ups go on

- [ ] Named moderator, back-up and safeguarding lead; trained on this policy
- [ ] This policy reviewed by the lawyer and a safeguarding adviser; open items decided
- [ ] Illegal content risk assessment and children's access assessment done and recorded
- [ ] Terms of use cover meet-ups, the code of conduct and these actions; people accept them before joining or organising
- [ ] Privacy notice covers reports, sanctions (including the ban email hash), the audit log and concerns
- [ ] Support inbox live and `supportEmail` in `www/config.js` set to it
- [ ] Escalation numbers and addresses checked
- [ ] Email alert to the moderator for each new report (not built yet)
- [ ] Retention periods decided and added to the nightly job
- [ ] Insurance checked for meet-ups
- [ ] A test run on a test project with two accounts and a moderator, end to end

## 12. Meet-ups, second version

`docs/meetups.md` (0030, behind the same `meetups` flag) adds a moderated pilot layer: an organiser step before a first
meet-up (account age, the first Road stops, the code of conduct; no ID), a new organiser's first meet-up held until a
moderator approves it, public venue types and daylight hours, waiting lists, in-app notices, and "Did everything go
OK?" after each meet-up (a "No" is a report like any other, and Priority rules apply).

- **Queue:** the admin console's **Meet-ups** tab: waiting for approval, reported, recently cancelled, upcoming.
- **Response times:** first meet-ups approved or rejected within **24 hours** of being set up, shown as "Due in" or
  "Overdue by" as in Reports (section 3). Reported meet-ups use the oldest open report's time.
- **Actions:** approve, reject, cancel, hide or show again, warn or suspend the organiser, each with a reason in the
  audit log (section 4). Act on the reports themselves in Reports.
- **Alerts:** a held meet-up and a "No" check-in queue a moderator alert (0010), like a new report.
- **What is not checked** (Road stops are counted by the app, the venue type and town are not verified, 18+ is
  self-declared): `docs/meetups.md`. Moderators should not treat an approved organiser as vetted.
- **Before the pilot:** the checklist at the end of `docs/meetups.md`, on top of section 11.

## 13. Expert Q&A board

`docs/expert-qa.md` (0036, behind the `expertQA` flag) adds a question board answered by experts an admin has checked
by hand. There are no private messages; personal and contact details are refused in questions, answers and
declarations.

- **Queue:** the admin console's **Q&A** tab. Every question is pre-moderated: nobody else sees it until a moderator
  approves it. Rejections carry a category the asker sees; the moderator's reason is staff only.
- **Response times:** questions approved or rejected, and reported items acted on, within **24 hours** (section 3).
  A report with the reason "The advice could harm a puppy" (`harmful_advice`) is treated as Priority.
- **Experts' answers** publish at once (post-moderation). Hide an answer that is unsafe, advertises or invites contact;
  suspend or revoke an expert (admins) when their registration or membership no longer checks out.
- **Actions:** approve, reject, hide or show again, warn or suspend the asker, hide from Reports; each with a reason in
  `moderation_actions` and the audit log (section 4).
- **Alerts:** a waiting question and a Q&A report queue a moderator alert (0010), like a new report.
- **What is not checked:** 18+ is self-declared; the emergency screen is a keyword list (the AI helper's), not a
  diagnosis; register and membership checks are manual and only as good as the evidence recorded.
