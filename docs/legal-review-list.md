# Legal review list: privacy notice and terms of use

> **This is a draft for a lawyer, not legal advice.** It was written from the code to help a qualified lawyer
> review `www/privacy.html` and `www/terms.html`. Nothing here, and nothing in those pages, has been checked by a
> lawyer yet. Do not rely on either page, or on this list, as a statement of the law.

Each point below has a number. The same number appears in an HTML comment (`<!-- LEGAL P07: ... -->`) next to the
text it is about, so the lawyer can find it in the source. `tests/pages.js` fails if a page has a `LEGAL` note that is
not listed here. Placeholders the owner or the lawyer must fill in are shown on the pages in yellow
(`<span class="ph">[...]</span>`); the test also fails if a `[bracketed]` placeholder, an email address or a "TODO"
appears outside one.

Company details are deliberately left as placeholders: the company is not formed yet, and nothing here should be
filled in from guesswork (`[Company name]`, `[Company number]`, `[Registered address]`, `[ICO registration number]`,
`[Contact email]`, `[VAT number, if registered]`, EU and Swiss representatives).

Sources the pages were written from: `supabase/migrations/0001` to `0011` `0018` (the pilot kit), `0019` (Kickstarter backers), `0021` (privacy hardening) and `0033` (referrals and gifting), `www/js/cloud.js`, `www/js/telemetry.js`,
`www/config.js`, `worker/ask`, `worker/email`, `worker/payments`, `worker/insurer`, `worker/push`, and
`docs/emails.md`, `docs/insurer-handoff.md`, `docs/payments.md`, `docs/live-households.md`, `docs/store-review.md`,
`docs/moderation-policy.md`, `docs/partner-guide.md`, `docs/partner-data-sharing-outline.md`.

## Privacy notice (`www/privacy.html`)

| No. | Question for the lawyer |
|---|---|
| P01 | Controller identity (company not formed). Is an EU representative needed (Art. 27, for the Germany and Austria pilots) and a Swiss representative (FADP Art. 14, for the Zurich pilot)? Is a data protection officer required or advisable? |
| P02 | The notice describes features that are built but switched off (meet-ups, partner portal, insurer hand-off, shared live trials, payments, emails, analytics, the pilot kit). Describe them now, or only once they are on? |
| P03 | Signing in uploads the whole saved state (`progress.state`): household first names, the puppy's name, diary entries and the area typed for local help (`state.local.area`). The code comment in `www/js/app/core/state.js` and `features/local.js` says the area "stays on this phone", which is not true once signed in. Minimise what is synced, or keep the notice's wording? |
| P04 | Reports and concerns can contain special category data (Art. 9) and criminal offence data (Art. 10), for example safeguarding concerns about a child. Which DPA 2018 Schedule 1 conditions apply, and is an appropriate policy document needed? |
| P05 | Waitlist: consent (it has double opt-in) or legitimate interests? |
| P06 | Are the three "carry on" reminder emails service messages or direct marketing under PECR reg. 22? (`REMINDERS_NEED_CONSENT` in `worker/email/wrangler.toml` switches them to consent-only.) Can pass buyers be emailed under the soft opt-in (not built)? For Germany and Austria: UWG § 7 and the double opt-in. |
| P07 | Lawful basis and PECR position for invitation emails to people who are not users: household invites (an owner types the address) and partner invites (the partner ticks that the person agreed). |
| P08 | AI helper: consent (collected under the `aiConsent` flag) or contract as the basis; Anthropic's role and current terms (retention period, no training); free-text questions may contain personal or health data. The consent screen (`store.ai_log`) says "a log of questions and answers"; the Worker logs the question only. Align. |
| P09 | AI answer reports (`ai_answer_reports`): retention, and they are not in the admin subject access export yet. |
| P10 | Usage statistics are now opt-in for everyone (consent), with a random install id kept on the device while on, an optional first-party store (13 months, deleted on withdrawal) and PostHog (EU) if used. Review the decisions in `docs/analytics.md` ("Decisions for legal review"). Confirm "Discard client IP data" if PostHog is used. |
| P11 | The web price test stores a random install id in `trialrun.pay.v1`. Is that "strictly necessary" under PECR reg. 6? Consumer law on tested or personalised prices (DMCC Act 2024; EU CRD Art. 6(1)(ea)). |
| P12 | Roles of providers: Stripe (processor, or independent controller for fraud and its legal duties?), Apple and Google (independent controllers for store purchases), RevenueCat (processor). DPAs with each. |
| P13 | Meet-ups: Online Safety Act 2023 (user-to-user service); is "legal obligation" the right basis for moderation? EU Digital Services Act if meet-ups are offered in the EU. |
| P14 | The hashed email of banned people (`community_sanctions.email_hash`) is kept after account deletion: basis and retention. |
| P15 | Partner portal: separate controllers vs joint controllers vs processor; freely given consent when a rescue or breeder decides whether to rehome or sell; whether partner consent records should outlive account deletion as evidence; the "fewer than 5" rule for totals. See `docs/partner-data-sharing-outline.md`. |
| P16 | Insurer hand-off: consent wording, controller-to-controller agreement, DPIA before any lead, FCA question (see T09), retention of `insurer_consents` (kept without the account id after deletion). See `docs/insurer-handoff.md`. |
| P17 | International transfers: mechanism per provider (UK, EU and Swiss), the Supabase region (planned London), transfer risk assessments. |
| P18 | Retention: see "Retention gaps" below. Several purge jobs only run if pg_cron is switched on. |
| P19 | Rights: self-service export now exists (Me, "Download my data", `export_my_data` in 0021) and the admin export (`admin_export_user`) now covers every table, including shared live trial data and AI answer reports (see P37). Identity checks and response times. |
| P20 | Minimum age for using the course without an account; whether the ICO Children's code applies (a cartoon puppy may appeal to children); the store listing's 18+ target audience; Online Safety Act children's access assessment. |
| P21 | Automated steps (test marking, word filter refusals, suspension enforcement, partner totals): confirm none is an Art. 22 decision. |
| P22 | Cloudflare Turnstile: what it processes and stores on the device, and PECR reg. 6. |
| P23 | Push reminders: tokens and Web Push endpoints stored against the account; APNs and FCM can read payloads (first names and the moment), Web Push is encrypted. |
| P24 | The admin audit log keeps staff email addresses and the reasons they type: staff need their own privacy information. |
| P25 | Partner staff and organisation details: basis and retention (none set). |
| P26 | Data (Use and Access) Act 2025: the duty to run a data protection complaints process and other changes; check commencement dates. |
| P27 | Hosting: GitHub Pages today; confirm the launch host (app links need a custom domain), its logs, and the transfer mechanism. |
| P28 | The public certificate check shows first initial, place and issue date to anyone with the code. Proportionate? Should withdrawn certificates keep a minimal record after account deletion ("withdrawn" rather than "not found")? |
| P29 | Breach notification wording (UK, EU, Swiss). |
| P30 | Basis for what is kept after account deletion: sales records, moderation records, ban hash, suppression list, insurer consents, admin audit log. |
| P31 | Closed pilot groups (`0018_pilot.sql`, `docs/pilot.md`): basis for using synced progress to make weekly per-group totals (legitimate interests, or consent when joining); whether small groups need a minimum size before totals are shown (the admin report has none; partner totals use fewer-than-5); whether pilot participants need their own information sheet or agreement; the 2-day record of wrong codes (account and time, not the code) for the rate limit. |
| P32 | Pilot feedback: free text and pictures may hold special category or third parties' data; device details (screen, app version, system, device kind, browser and main version, screen size, language, installed, flags) are read only when the person presses Send, with a box to leave them out: is that enough under PECR reg. 6?; retention 12 months, pictures 90 days (see "Retention gaps"); "Email us" sends to the support inbox, which has no retention set. |
| P33 | Kickstarter backer data (`0019_backers.sql`, `docs/backers.md`): Kickstarter is a separate controller and gives us the backer report; the Art. 14 information backers need (privacy notice section 3, and the email with the code); basis for emailing the code (contract); minimisation (only backer number, reward, email and survey answers are imported; the rest of the CSV never leaves the admin's browser); household emails from the survey are used only in the codes CSV for the mailing and never stored: is emailing them a code a household invitation under P07? (P31 and P32 are used by the pilot kit branch.) |
| P34 | Backer retention (`purge_backer_data`): emails 30 days after redemption and 18 months after import if never redeemed; redemption attempts 30 days; the reward record kept after account deletion without the account, name or email (no end date yet); votes kept without the account. Is 18 months right for unredeemed codes, and is keeping the reward record as evidence of fulfilment justified? |
| P35 | Public credit names and `supporters.html` (the `backer_supporters` view): consent from the survey or the app, admin approval before showing (the word filter is a hint only), removal in the app at once; naming the rescue a sponsor chose (does the rescue need to agree to be named?); the sponsored licence is put on the rescue's account by an admin and nothing about the sponsor is shared with the rescue. Any issue with publishing backers' names on a service children may use (P20)? |
| P36 | Retention periods (owner decision D10, still open). The clean-ups are built and **off** (`run_retention` in 0021; one row per item in `retention_settings`, period empty = off): waitlist sign-ups never confirmed; household invite codes, partner staff invitation links and pilot codes after use, expiry or cancellation; pilot feedback (0018 already deletes it at 12 months); AI answer reports after closing; consent answers replaced by a later one; deleted-account notes (`account_deletions`); closed reports and concerns with their notes, and escalated ones (police, council, welfare body) as a separate item. The privacy notice says "to be confirmed" for each. Decide each period and the basis for it; the database refuses less than a day or more than 20 years, and less than 8 days for unconfirmed sign-ups (the confirmation link lasts 7). |
| P37 | Self-service download (`export_my_data`, 0021): one JSON file with every table that holds the person's data, and what the app keeps on the device (the sign-in session left out). It leaves out reports other people made about them (`reports_about_them`, which the admin export keeps) and who they blocked is given as a count only; household members' names appear only as the household they share. Is withholding reports about the person justified (Art. 15(4), rights of others), and is the format enough for portability (Art. 20)? Identity is the signed-in session. |
| P38 | Deletion (`delete_user_data`, 0021 wrapping 0005): also clears the email typed on support-page concerns and partner invitations sent to the person, and writes a note (`account_deletions`: the random account id, when, and whether by the person or an admin) so a restored backup can be cleaned again. Kept after deletion without the account: the text of AI answer reports and concerns they wrote, and their actions in a shared live trial (shown as "Someone"). Is the note justified (and for how long, P36), and is keeping the report and concern text without the account enough? |
| P39 | Error reports (Sentry, if switched on): sent without consent under legitimate interests, outside the usage-statistics consent (P10). Each report is rebuilt on the device from an allow-list (error type, message, stack, page address without the query or #fragment, browser) and emails, codes, tokens, names the app knows and anything typed are replaced; no IP address (`infer_ip` "never"), user, cookies or headers. Note: Sentry's SDK 11 ignores `sendDefaultPii` and by default asks Sentry to infer the IP address and sends query strings; that is now switched off. Is a balancing test needed, and should the notice name the Sentry data region? |
| P40 | Household on deletion: a household the person set up passes to the member who joined first; if its name includes the deleted person's first or display name it is renamed "Our household"; a household with nobody else is deleted. Is this the right balance between the deleted person's erasure and the other members' interest in keeping their shared progress? |
| P41 | "Puppy's here" companion (`companion` flag, off; `docs/companion.md`, 0023): the owner's records about their puppy or kitten (toilet, sleep, meals, weight, socialisation ticks, and dates such as vaccinations, worming, vet appointments, microchip registration and insurance renewal, with free-text notes up to 300 characters). Kept on the phone by default; with accounts on, also kept with the account and shareable with the household. Not special category data about the person, but notes are free text and may mention other people or health worries. Does the privacy notice need its own section (purpose, basis: contract?, retention: until the owner deletes it, recipients: household members they chose)? It is in Download my data (`companion` section; the device copy via the `trialrun.*` keys) and in delete my data. |
| P42 | Companion record on deletion: a record the deleted person shared with their household passes to the member who joined first (as P40), with its name and every entry, including the deleted person's own entries, kept without saying who made them; their other records are deleted. When a member deletes their account, entries they added to someone else's shared record stay in it, without their account. Is this the right balance (erasure against the household's interest in a shared record), and should the privacy notice say so? |
| P43 | Incidents and personal data breaches (`docs/operations.md` sections 8 and 9): contain, keep a breach log for every breach, report to the ICO within 72 hours of becoming aware unless unlikely to result in a risk (Art. 33), tell the people affected without undue delay when the risk is high (Art. 34), processors to tell us of theirs. Is the procedure right, who decides whether to report (the "Data protection lead" in `docs/moderation-policy.md` is still to be decided), must authorities in Germany, Austria or Switzerland also be told for the pilots there (P01), and does the draft message to people affected say what Art. 34(2) requires? |
| P44 | Support inbox (`support_items`, `support_notes`, 0025): the triage status, kind, who is assigned, internal staff notes, and for items logged by hand the subject, what the person asked and their email. Lawful basis (legitimate interests, or contract?) and retention (**none set**). When an account is deleted, its link, a matching contact email and the assignee are cleared, but the item text and staff notes stay without the account; an item goes when its pilot feedback or concern is deleted. Staff notes are included in the admin data export (`support` section of `admin_export_user`) but not in the self-service download (`export_my_data`). Is that right for access requests (Art. 15), and should the privacy notice mention support records? |
| P45 | Data requests (`docs/operations.md` section 5): logged in the support inbox with the day they arrived; the due date is that day plus one calendar month (PostgreSQL `interval '1 month'`, so 31 January is due 28 or 29 February); only admins see them. Is the deadline calculated as the ICO expects (Art. 12(3)), when may it be extended by two months, what identity check is proportionate, and how long should the record of a request (kept after it is closed) be kept? |
| P46 | Draft wording for people (`www/js/admin/ops-lib.js` `TEMPLATES`, copied by staff and sent from the support inbox, never by the console; the incident and breach messages in `docs/operations.md`): the data request acknowledgement and completion (with the right to complain to the ICO), the sign-in, pass ("If you would rather have a refund, reply to this email") and closing replies. Are they accurate and enough, and is the refund offer consistent with the terms and consumer law (T05)? |
| P47 | Backups (`docs/operations.md` section 10): Supabase's own backups depend on the plan; the owner also keeps independent encrypted dumps (`pg_dump`). Dumps hold deleted people's data until they are destroyed; after any restore, accounts deleted since the backup are deleted again from the `account_deletions` notes (`scripts/restore-drill.sh` lists them). How long may dumps be kept, is re-deleting after a restore enough for erasure (Art. 17), and should the privacy notice say backups are kept for a set time? |
| P48 | Verified provider directory (`directory` flag, off; `docs/directory.md`, 0026): the per-type verification standard, calling listings "verified" and showing "Verified by us on <date>: what we checked" with the list of checks, and the disclaimer (we do not check quality, prices, premises or day-to-day methods; not a recommendation or guarantee). Is the wording accurate and not misleading (consumer protection, DMCC Act 2024), what is our liability if a listed business harms an animal or a person, and what should the directory terms with businesses say (`provider-apply.html`, draft version `directory-draft-1`)? |
| P49 | Accepted membership bodies for trainers and behaviourists (`directory_bodies`, seeded **empty**): which bodies to accept, on what criteria, and whether naming the body on a listing ("Their membership of ... is confirmed") implies an endorsement of the body. No body is written into the code; admins add them in the console only after this decision. |
| P50 | Licensing (`provider-apply.html`, `docs/directory.md`): the page says that in England boarding (including home boarding) and dog day care need a licence under the Animal Welfare (Licensing of Activities Involving Animals) (England) Regulations 2018, marked "Legal check needed". Confirm that, whether grooming, dog walking or pet sitting need any licence, and the rules in Scotland, Wales and Northern Ireland; staff may mark the licence "not needed" for groomers and walkers only. |
| P51 | Businesses' data (0026, `provider-apply.html` data-use notice, a draft with a placeholder for the lawful basis): sole traders' contact details and public phone and email are personal data. Lawful basis for checking and listing, the notice wording, what happens when a business withdraws, staff checking third-party registers, and Cloudflare Turnstile on the form (with `directoryApplyUrl`). The exact wording ticked is saved with the application. |
| P52 | Directory retention and deletion: **no period set** for applications, rejected applications or listings (the notice has a placeholder). Deleting an account whose email matches an application's contact email deletes applications that never became listings; approved, suspended and lapsed listings stay as the business's record until it asks staff to remove them. Download my data includes applications by matching that email. Is matching by email enough, and is keeping listings after account deletion acceptable? Removal keeps only the reference, type and status in the audit log. |
| P53 | Paid partnerships and referral links in the directory: labelled exactly like partners ("Paid partnership", "Referral link — we may earn a fee", `rel="sponsored"`); listings are alphabetical and payment never changes the order or who is listed; the page tells businesses listing is free and nobody can pay to appear higher. Is that labelling enough (ASA CAP Code, DMCC Act 2024), and is "cannot pay to be listed" consistent with a paid partnership? |
| P54 | Reports about listings: "Report a problem with this listing" opens the support page with the category "Something else" and the listing's reference; it is a concern like any other (0005). Staff may suspend or remove a listing after a report. Should the business be told, can it answer, and how should reports that may be defamatory be handled? |
| P55 | The area typed in Near you and the directory: the app sends only the postcode area letters ("ZZ" for "ZZ1"), or nothing for a town, with the public key and not the session, and matches districts on the phone; Supabase's request logs will hold the letters and the IP address. Is the description on the listing card ("Your area stays on this phone...") accurate, given P03 (signed-in sync uploads the saved area)? |
| P56 | Experiments (A/B tests; `experiments` flag, off; `docs/experiments.md`, 0029): only people who agreed to usage statistics take part; they may see one of two shipped versions of a screen (wording, order or layout; never the test, certificate, safety or health content, consent wording or prices charged), and the app sends `experiment_exposure` (experiment and version, no other details). Is the existing usage-statistics consent enough, or does the consent question or the privacy notice need to say that people may be shown different versions to compare them? Proposed notice wording to approve: "If you agree to usage statistics, we may sometimes show you one of two versions of a screen, such as a headline, to see which is clearer. We never test the theory test, the certificate, safety or health advice, or prices." Also: is a test of presentation on the paywall acceptable under consumer law (CMA guidance on online choice architecture)? |
| P57 | Kickstarter backer data, privacy notice (`docs/kickstarter-operations.md`, 0028): besides 0019's backer number, tier, email, credit name and rescue, we now store each backer's pledge amount and currency, where the record came from (the report, a late pledge, added by hand), when their code was emailed and a bounced or failed flag. The backer report holds more (Kickstarter name, address, country, other survey answers); none of it leaves the admin's browser. Which lawful basis (contract with the backer, through Kickstarter?), is Kickstarter a separate controller and does our notice need to say we receive the report from it, and do sections 3, 4 and 7 of `www/privacy.html` need the pledge amount, the emails we send backers and the CSV downloads that admins make? |
| P58 | Backer code emails (`backer_code`, category service, 0028): sent only by an admin action, to the email in the backer report, with no promotional content and no unsubscribe link (a suppressed address is never emailed). Is a reward code a service message outside PECR regulation 22, and is the wording (en; cy and de drafts) right? |
| P59 | "We are live" email (`campaign_live`, category marketing) to people who used "Tell me when it launches" on back.html: sent once per address, only if they confirmed the address through the double opt-in link, are not suppressed and have not unsubscribed since; consent checked again at the moment of sending; one-click unsubscribe. The form says "We will email you when the campaign launches whether or not you tick this" (the news-and-tips tick is optional and separate). Is asking to be told, plus the confirmed address, valid consent for this one email under PECR regulation 22, or does it need its own tick, and may we keep the address after the launch for anything else? |
| P60 | Retention for the campaign (placeholders in `docs/kickstarter-operations.md`): "Tell me when it launches" sign-ups (placeholder: 3 months after the campaign ends unless they agreed to news), pledge amounts and stages kept with the reward record (no end date, see P34), CSV downloads on admins' computers and mailing tools (placeholder: delete within 30 days, a process, not enforced by code). Are these periods right, and how do we evidence that downloaded files were deleted? |
| P61 | Unredeemed codes and refunds: codes do not expire; backer emails are deleted 18 months after import if never redeemed (P34); refunds are handled by Kickstarter and we revoke the reward when Kickstarter shows a refund. Do the campaign page and the reward terms need to say how long rewards can be redeemed, what happens to an unredeemed reward, and that refunds are through Kickstarter (consumer contracts and digital content rules, T05)? |
| P62 | Notifications (`nativePush` flag, off; `docs/notifications.md`): one explain-first consent flow before the device's own prompt, never on first launch, "Not now" respected for 7 days; per-category choices (training moments, night wakings, household hand-overs, check-ins, seasonal tips, care dates), quiet hours and a daily cap, kept on the device (`trialrun.notify.v1`). In the apps, remote reminders store the phone's push token (`push_subscriptions`) and the chosen kinds (`push_prefs.categories`, 0027) against the account; signing out, turning it off or deleting the account removes the token. Is the device's permission prompt, after our card, enough consent for reminders the person asked for (PECR reg. 6 for the device access, and are push reminders "electronic mail" under reg. 22, cf. P06)? Is the privacy notice wording (`www/privacy.html`, shared live trials and reminders) and the store privacy label (Device ID, linked to the user, App Functionality) accurate? |
| P63 | Check-in nudge and night wakings: with `nativePush` and `checkins` on, a check-in the person agreed to (OC01 onwards) gets one notification at 10:00 on the day it is due, through the same categories; night-waking reminders may come in quiet hours only after the person ticks them. Is a nudge for a research check-in a service message within the check-in consent, or does it need its own consent wording, and does the night-waking wording make clear what will happen at night? |
| P75 | Offline-first households (`offlineHouseholds` flag, off; `docs/offline-households.md`): actions taken offline in a shared live trial wait on the phone (`trialrun.live.v1`) and are sent when it is back online; every one is then kept in the household's log, including answers that did not count ("also done") and rota changes that did not stand ("superseded"), shown to the other members by first name with the time. Does the privacy notice's wording on shared live trials (P62, `www/privacy.html`) cover that members see each other's offline actions, at the time they were done, after the fact, and that these records go with the trial (30 days after it ends, as 0011)? |
| P76 | The phone's clock: to settle conflicts, each queued action is sent with the phone's clock at sending (`p_sent_at`), used once to move the action's time onto the server's and not stored. The notes on the phone (`trialrun.offline.v1`: first names, parts of the day, times) stay until the person dismisses them. Is a mention needed in the privacy notice's device storage section (PECR reg. 6, strictly necessary for the service asked for)? |
| P80 | Referral rewards (`referrals` flag, off; `docs/referrals.md`, 0033): the reward is data in `referral_rules`, shipped as a **placeholder** (a "Good neighbour" badge, no money) until the owner decides; it is given only after the invited friend reaches a qualifying step (default: their certificate is issued), never for sign-up alone, once per household, at most 3 a month and 20 in all per person (placeholders). If the owner later chooses a lesson pack or a discount: are these "incentives" that need terms (eligibility, caps, withdrawal, tax treatment), and do the CAP Code rules on promotions and the DMCC Act 2024 / Consumer Protection from Unfair Trading rules on referral schemes apply? Must people who share their link be told to say they are rewarded (endorsement disclosure)? |
| P81 | Gift consent and refund wording (`referrals.gift_consent` in `strings-referrals.json`; `giftConsentText` and `GIFT_CONSENT_VERSION` "2026-12-gift-draft" in `worker/payments/src/consent.ts`): the buyer ticks an unticked box saying the code works once and that until it is used they can ask for a refund, after which the code stops working. There is no waiver of the 14-day right to cancel, because the buyer does not start the digital content. Is this the right approach for a gift of digital content (the digital content rules in the Consumer Contracts Regulations 2013 and the EU Consumer Rights Directive), who holds the right to cancel (buyer or recipient), and does the Stripe receipt need to carry the same text? |
| P82 | A refund after the gift was used: the payments Worker's refund and dispute webhooks revoke an unused gift code (`gift_refunded`), but a gift already redeemed keeps the recipient's pass and is only flagged for an admin (`refund_after_redeem`, shown in the admin tab). Is it fair and lawful to keep the recipient's pass after the buyer's refund or chargeback, or to take it away; what should the terms say; and should admins be able to revoke it (they can, with a reason, in the admin tab)? |
| P83 | Retention and privacy notice for referrals and gifting (`www/privacy.html`, "Gifts, invites and partner codes", and `trialrun.referrals.v1` in the storage table): gift messages deleted 30 days after redemption, at cancel, revoke or account deletion, and at 13 months; a SHA-256 hash of a random per-install id kept 12 months to stop self-referral on the same device; invite attempts 30 days; unpaid gifts 7 days; the append-only referral audit log 24 months (`purge_referral_data`). Lawful basis (legitimate interests, fraud prevention) and whether the device id is strictly necessary under PECR reg. 6; whether a message about the recipient needs telling them (Art. 14). Included in "Download my data" (`user_data_export`, a `referrals` section). Are the periods right? |
| P84 | Partner codes and store rules: codes issued to rescues, breeders, clubs, councils and vets in the admin console (limit per code, expiry, once per account); the partner sees only counts (`partner_code_counts`). Codes are redeemed on the website only, as backer codes (`docs/store-review.md`, item 10); gift buying is hidden in the iOS and Android apps. Does a partner code that unlocks a pass, used on the web and then honoured in the apps, meet App Store Guideline 3.1.1 / 3.1.3 and Google Play's payments policy; does the partner arrangement need a written agreement (data sharing outline: counts only); and should invites be shown in the apps (`store_ok` in the rule, on by default because the default reward is a badge)? |

## Terms of use (`www/terms.html`)

| No. | Question for the lawyer |
|---|---|
| T01 | Trader identity and pre-contract information (Consumer Contracts Regulations 2013 Sch. 2; Electronic Commerce Regulations 2002; EU CRD Art. 6; German and Austrian imprint rules). |
| T02 | Certificate statements: not a licence, not a statutory Sachkundenachweis (the German wording in `docs/i18n/glossary-de.md`), Swiss cantonal courses, Austria; whether "certificate" is an acceptable word in each market. |
| T03 | "Not veterinary advice" wording, and whether any lesson content counts as advice (vet review is still pending, `docs/content-review.md`). |
| T04 | AI helper limits and liability; AI transparency duties (EU AI Act Art. 50, check timing) and app store AI policies. |
| T05 | Passes: cancellation and withdrawal wording (CCR 2013 regs. 36 and 37; EU CRD Art. 16(m); German BGB § 356(5) form); the EU online withdrawal function required since 19 June 2026 (the "Withdraw from contract" page is a placeholder); Switzerland; app store refunds; the web price test; VAT statements. The waiver wording is in `www/content/en/strings-payments.json` and `worker/payments/src/consent.ts`. |
| T06 | Household pass: what happens when the holder or a covered member leaves the household or deletes their account. |
| T07 | Meet-ups: the code of conduct is still a draft (`www/content/en/local.json`, status "draft"); liability for in-person meetings; Online Safety Act terms-of-service duties; DSA statement of reasons; appeals (`docs/moderation-policy.md`). |
| T08 | "Partners and perks" and partner invitations: advertising disclosure (CAP Code 2.1, DMCC Act 2024, German and Austrian labelling rules); no endorsement of breeders. Partner terms are still to be written. |
| T09 | Insurer offers: regulated activity under FSMA 2000 (exclusion, introducer appointed representative or appointed representative), financial promotions, fee disclosure. Not to be switched on before this is answered in writing. |
| T10 | Governing law and courts for consumers in each market (Rome I Art. 6, Brussels Ia, Swiss law), and any ADR or ODR information we must give. |
| T11 | Age limits and capacity to contract. |
| T12 | Liability wording for consumers in each market, and any cap. |
| T13 | Effect of account deletion and suspension on paid passes; notice before suspending. |
| T14 | Acceptable use and the Online Safety Act's requirements for terms of service. |
| T15 | Changing the terms and changing or withdrawing paid digital content. |
| T16 | "Puppy's here" companion: "Records entered by the owner; not medical advice" on the vet summary and in the calendar file, and "the app never suggests dates, schedules or doses". Is that wording enough (with T03)? Reminders are best effort (phone notifications can be late or not come, browser ones only while a tab is open): should the terms or the screen say the owner stays responsible for their vet's dates? |

## Outcome check-ins (`checkins` flag, off; `docs/outcomes.md`)

Consented questions 1, 6 and 12 months after the puppy or kitten comes home (or after the certificate). Built and
switched off; the flag can only be switched on by a release (`REMOTE_POLICY`), after this review. The wording below is
the English as the app shows it (`www/content/en/strings-checkins.json`; German and Welsh drafts beside it); the version
recorded with each consent is `2026-12` (`CONSENT_VERSION` in `features/checkins/model.js`). The exact text shown is
stored with each yes, change and withdrawal (`checkin_consents.wording`, 0024).

**The consent screen, signed in** (answers are sent):

> **Check-ins after your puppy comes home**
>
> **Why we ask** We want to find out whether Trial Run helps people give a dog a good, lasting home: do dogs stay with the people who take them on, are they registered with a vet and insured, and how confident do owners feel? Your answers help us improve the course and show charities, partners and funders what difference it makes.
>
> **What we ask** 1, 6 and 12 months after your puppy comes home (or after your certificate, if you do not give a date), we ask whether you still have your dog (and if not, what happened), whether they are registered with a vet, insured and have up-to-date microchip details, whether you have had any behaviour problems, and how confident you feel, from 0 to 10. Every question is optional and each check-in takes under 2 minutes. We remind you with a card in the app, and by email only if you ask for it below. We do not send phone notifications about check-ins.
>
> **Who sees your answers** Your answers are kept with your account. Our team sees only totals for groups of at least 10 people, never your answers on their own. We may publish or share these totals in reports, never anything that identifies you. We never sell your answers. If you share your progress with a rescue, breeder or club through Trial Run, they can see the same kind of totals for their own group only (at least 10 people), and only while you share. They never see your answers.
>
> **Changing your mind** You can stop at any time in Me. Stopping deletes your answers. You can also download or delete everything we hold about you in Me.
>
> This is separate from usage statistics and from marketing emails: saying yes or no here changes neither.
>
> When did your puppy come home? (optional) [date] · Leave it empty if they are not home yet: we will count from your certificate date ({date}) instead. You can change it later in Me.
>
> [ ] Email me when a check-in is ready (3 emails at most, each with a link to stop them) (only with accounts and the `emails` flag)
>
> [Yes, check in with me] [No thanks]

**Without an account** (answers stay on the phone), the "Who sees your answers" and "Changing your mind" paragraphs are:

> You are not signed in, so your answers stay on this phone and are not sent anywhere. Nobody else sees them, and they are not counted in our reports.
>
> You can stop at any time in Me. Stopping deletes your answers from this phone.

**The offer** (under the certificate, on the Road when the companion says the puppy is home): "Can we check in with you later?
Three short, optional check-ins, 1, 6 and 12 months after your puppy comes home, help us find out whether the course makes a difference for dogs and the people who take them on." with "Your answers are counted with everyone else's. Nobody sees your answers on their own." or "Your answers stay on this phone and are not sent anywhere.".

**Stopping** (Me): "Stop check-ins and delete your answers? Your answers are deleted from this phone and from our records, and we will not ask or email you again. We keep a note that you agreed and then stopped, as a record of your choice." (signed in) or "Your answers are deleted from this phone and we will not ask you again.".

**The questions** (every one optional; "Skip this check-in" records only a skip):

1. Do you still have your dog? Yes / No. If no: What happened? (optional) I found them a new home / They went back to the breeder or a rescue / They died / Something else; then "Thank you for telling us. We know this can be hard to talk about, whatever happened, and there is no judgement here. Your answer helps us make the course better for others." and links to Blue Cross pet bereavement support and Dogs Trust (Cats Protection for a cat). Questions 2 to 5 are not asked.
2. Is your dog registered with a vet? Yes / Not yet / No
3. Is your dog insured? Yes / No / Not sure
4. Are your dog's microchip details up to date (your address and phone number)? Yes / No / Not sure
5. Have you had any of these with your dog? Tick any that apply. Toilet accidents indoors, Chewing or destroying things, Upset when left alone, Pulling on the lead, Jumping up at people, Mouthing or nipping, Barking a lot, Barking or lunging at other dogs or people, Guarding food, toys or places, Fearful or anxious, Not coming back when called, Something else; None of these. (Kitten: Toileting outside the litter tray, Scratching furniture, Biting or scratching people, Fearful or hiding a lot, Very active or noisy at night, Fighting with other pets, Spraying indoors, Upset when left alone, Something else.) Ticking a problem shows "A qualified trainer or behaviourist can help with most of these, and the sooner the better." and "Find help near you".
6. How confident do you feel looking after your dog right now? 0 to 10 (0: not at all; 10: completely).

**The email** (`www/content/en/emails/checkin_due.json`, category `checkins`), only for people who ticked the box: subject
"Your {wave}-month check-in is ready", a link to the app, its own one-click "Stop check-in emails" link.

| # | Question for the lawyer |
|---|---|
| OC01 | Lawful basis. We propose consent (UK GDPR art. 6(1)(a)) for the answers, separate from usage statistics and marketing, withdrawable in Me. Is consent right, or legitimate interests with an opt-out? Is the consent screen (above) specific, informed and unambiguous enough, and is "Yes, check in with me" a clear affirmative act? |
| OC02 | Special category data. "Behaviour problems", the animal's death and whether the person gave the animal up are about the animal, not the person, but could reveal something about the person's circumstances (health, housing, money). Is any of this special category data (art. 9) or otherwise high-risk, and is a DPIA needed before launch? |
| OC03 | "Only aggregated and anonymised in reports": groups of fewer than 10 answers show no numbers, and the species split is hidden when it would let a small group be worked out by subtraction (`checkin_outcomes_for`). Are totals at this threshold anonymous for publication to partners, investors and funders, or still personal data? Is 10 the right minimum? |
| OC04 | Partners: a rescue, breeder or club sees the same totals for its own group, counting only people who share their progress with it (`cohort_memberships.sharing`), with the same minimum. The person agreed to share *progress* (0004 wording), not check-in answers. Is a mention in the check-in consent ("If you share your progress...") enough, or do partners need a separate tick? |
| OC05 | Support links shown to someone whose animal died or was given up (Blue Cross pet bereavement, Dogs Trust, Cats Protection): are we allowed to name and link these charities, and are the links right? Should Scotland, Wales and Northern Ireland have their own? |
| OC06 | Email reminders (PECR). They go only to people who ticked "Email me when a check-in is ready", each with a one-click unsubscribe, and stop when they answer, skip or stop check-ins. Is this a service message or direct marketing? Is the tick box enough consent? |
| OC07 | Without an account the answers stay on the phone and are never sent (the wording says so). If the person signs in later, nothing is sent until they agree again with the signed-in wording. Is that right, or must device-only answers never be uploaded at all? |
| OC08 | Retention. Answers are kept while the account exists and the person takes part; a clean-up item `checkin_answers` is built and **off** (D10). Withdrawing deletes the answers but keeps the consent records (yes, changes, stop, with the wording) as proof. What periods should apply to answers and to consent records? |
| OC09 | The privacy notice (`www/privacy.html`) does not mention check-ins yet. Add a section (what, why, basis, who sees totals, partners, retention, withdrawal) before the flag is switched on. |
| OC10 | Claims. Reports from these answers describe people who chose to answer (`docs/outcomes.md`): any public or investor statement built on them must not claim the course caused an outcome. Should the wording ("show charities, partners and funders what difference it makes") be softened? |

## Security pages (`www/security.html`, `www/security-policy.html`, `www/.well-known/security.txt`)

A page for reporting security problems and a vulnerability disclosure policy, for the pen test and launch
(`docs/pentest-prep.md`, `docs/security-review.md`). The policy page carries the "Draft — to be reviewed by a solicitor
before launch" banner; its `LEGAL Snn` notes are listed here (`tests/security-smoke.js` checks). The security contact
address (`security@trialrun.example`) is a placeholder on both pages and in `security.txt` until the owner sets up a
monitored inbox.

**The safe harbour, as drafted** (`security-policy.html`, "Our promise to you"):

> If you make a good-faith effort to follow this policy:
> - we will treat your research as authorised by us, and we will not take legal action against you or report you to the police for it;
> - if someone else takes legal action against you for research you did under this policy, we will make it known that you acted with our permission;
> - we will work with you to understand and fix the problem, and keep you informed.
>
> This promise covers only Trial Run's own systems. We cannot give permission for the companies listed above, and this policy cannot change the law. If you are not sure whether something is allowed, ask us first.

**The rules for testers** (summarised): only your own accounts; stop and report on reaching anyone else's data and
do not keep it; a few requests a second at most, no automated sign-ups, emails or invitations, only email addresses you
own; few AI questions; no payment fraud; no harm, extortion or going further than needed; follow the law. **Out of
scope:** the providers (Supabase, Cloudflare, GitHub, Stripe, Apple, Google, RevenueCat, Anthropic, the email provider,
PostHog, Sentry), other people's data, denial of service, social engineering, physical attacks, scanner output without
harm, and the headers GitHub Pages cannot set. **Disclosure:** 90 days or until fixed, whichever is sooner, agreed with
the reporter. **No rewards**; thanks by name on request. **Response targets:** acknowledge in 3 working days, assessment
in 10, updates every 2 weeks, serious fixes in 30 days, others in 90.

| No. | Question for the lawyer |
|---|---|
| S01 | Scope: which systems Trial Run can authorise testing of. We cannot authorise testing of providers' systems; is naming them as out of scope enough, and does the scope need the legal entity's name (not formed yet, T01)? |
| S02 | Whether to say more about the legal limits on testing (Computer Misuse Act 1990; the German StGB §§ 202a-202c, Austrian StGB § 118a, Swiss StGB Art. 143bis for the pilots), and about age (should under-18s be told not to test, or to involve a parent?). |
| S03 | The safe harbour above: can a published policy authorise access for the purposes of the Computer Misuse Act 1990 s.1 and s.3, is the wording enforceable and appropriate (also for testers abroad), and should we promise not to report a good-faith tester to the police? Does it need carve-outs (for example data protection duties, or a court order)? |
| S04 | The response targets are meant as a statement of intent, not a contractual promise. Does the wording create obligations, and what if they are missed? |
| S05 | A reported weakness that exposed personal data can trigger breach duties (UK GDPR Art. 33 and 34). Is the sentence on the policy page right? Should the policy say how a tester's own report and contact details are kept (privacy notice section)? |
| S06 | `security.txt` and both pages name a placeholder address; the real one must be a monitored role address (not a person's), on the company's domain. Is anything else needed for the contact (for example a PGP key, or a postal address)? |

## Retention gaps

What the code deletes automatically, and where nothing is set. "Job" says what runs the deletion.

The clean-ups added in `0021_privacy.sql` all run from one function, `run_retention()`, scheduled daily by pg_cron
when it is installed (or a Worker's daily job). Each is **off** until its period is set in `retention_settings`
(decision D10, P36); `supabase/README.md` section 15 shows how to preview and switch one on.

| Data | Set in code | Job |
|---|---|---|
| Meet-ups and attendees | 90 days after the start (`purge_old_meetups`) | **pg_cron only, commented out** in 0002: nothing runs it today |
| Unused partner invites | 12 months after expiry or cancellation (`purge_old_partner_invites`) | **pg_cron only, commented out** in 0004 |
| Email outbox; email events; waitlist confirmation tokens | 90 days after handled; 24 months; 1 day after expiry (`purge_old_email_data`) | Email Worker daily cron, or pg_cron |
| Insurer lead details | 30 days after delivery, 7 days if undelivered, at once on withdrawal (`purge_old_insurer_leads`) | Insurer Worker cron, or pg_cron |
| Shared live trials; push devices | 30 days after the trial ends; 10 failures or 6 months unused (`purge_old_live_data`) | Push Worker daily cron, or pg_cron |
| Household and partner staff invite codes | Expire after 7 days | Clean-up built, **off until D10** (`household_invites`, `partner_staff_invites` in `retention_settings`, 0021) |
| Waitlist sign-ups | Deleted only when the same email creates an account and deletes it, or by hand | **No period set** for confirmed sign-ups; never-confirmed ones: clean-up built, **off until D10** (`waitlist_unconfirmed`) |
| Accounts, profiles, progress, certificates, consents | Until the account is deleted | **No inactivity deletion** (the old draft promised one after 24 months; it is not built). Consent answers replaced by a later one: clean-up built, **off until D10** (`consent_history`) |
| Email preferences for people without an account; suppression list (hashes) | None | **No period set** |
| Reports about meet-ups and people | Deleted with the reporter's account | Clean-up of closed reports built, **off until D10** (`moderation_reports`; escalated ones `moderation_reports_escalated`) |
| Concerns (support form, may hold an email address) | None; the email is cleared when the person's account is deleted (0021) | Clean-up of closed concerns built, **off until D10** (same items as reports) |
| Moderation notes and actions | Notes go with their report or concern | Other actions: **No period set** |
| Sanctions, including the ban email hash | None | **No period set** |
| Admin audit log | None (append-only) | **No period set** (proposed 6 years) |
| AI answer reports | None | Clean-up of closed reports built, **off until D10** (`ai_answer_reports`) |
| AI question log | Cloudflare Workers logs ("a few days"); optional Analytics Engine | Set by Cloudflare: **confirm** |
| Pass records (`entitlements`, `payment_events`) | None; kept without the account after deletion | **No period set** (delete-account.html says "up to 6 years") |
| Insurer consents and referrals | None (referrals hold no personal data) | **No period set** |
| Partner organisations, staff, partner audit log | None | **No period set** |
| PostHog and Sentry data | Set in their dashboards | **Confirm** |
| Pilot feedback; feedback pictures; wrong pilot codes | 12 months; 90 days (picture removed, feedback kept); 2 days (`pilot_purge` in 0018) | Runs each time someone sends feedback; the **pg_cron line is commented out** in 0018, so with no feedback nothing is purged. A daily clean-up with its own period is built, **off until D10** (`pilot_feedback`) |
| Pilot group membership | Until the person leaves the group or deletes their account | Deleted with the account |
| Pilot cohorts and invite codes | None | Codes: clean-up built, **off until D10** (`pilot_codes`); cohorts: **No period set** |
| Kickstarter backer emails; redemption attempts | 30 days after redemption, 18 months after import if never redeemed; 30 days (`purge_backer_data`, 0019) | **pg_cron only, commented out** in 0019 (or a Worker's daily job); admins can delete every email sooner in the console |
| Deleted-account notes (`account_deletions`, 0021: account id and when) | None | Clean-up built, **off until D10**; keep at least as long as backups (P38) |
| Hand-over links (`#take=`) | Never stored: the trial is inside the link | Nothing to delete |
| Kickstarter reward records, credit names, votes | Reward record kept after account deletion without the account; names until removed in the app or the account is deleted; votes kept without the account | **No period set** for the reward record (P34) |
| Companion records and entries (`companion_pets`, `companion_entries`, 0023) | Until the owner deletes the record or their account; a shared record passes to a household member (P42); a removed entry keeps an empty row until the record goes | **No period set** (P41). The copy on the phone stays until the record is deleted there |
| Outcome check-in answers (`checkin_answers`, 0024) | Until the person stops check-ins or deletes the account; consent records (`checkin_consents`) until the account is deleted | Clean-up of answers built, **off until D10** (`checkin_answers`); consent records: **No period set** (OC08) |
| Support inbox items and staff notes (`support_items`, `support_notes`, 0025) | None; when an account is deleted its link, a matching contact email and the assignee are cleared; an item goes with its pilot feedback or concern | **No period set** (P44) |
| Our own database dumps (`docs/operations.md` section 10) | Set by the owner | **No period set** (P47); Supabase's own backups: per the plan |
| Directory applications, checks, notes and history (`directory_*`, 0026) | Until staff remove them; an account's deletion removes applications with its email that never became listings | **No period set** (P52). Listings past their re-verification date stop showing and become lapsed, but are kept |
| Kickstarter operations (0028): pledge amounts, stages and flags on `backers`; `backer_sends`; launch sign-ups (`waitlist` source `kickstarter`); CSV downloads | Pledges and stages kept with the reward record; outbox rows as the email outbox (the code wiped when handled); sign-ups as the waitlist; CSVs on admins' computers, outside the database | **No period set** (P60); placeholders in `docs/kickstarter-operations.md` |

## Things found in the code while writing (not changed here)

- `state.local.area` is described as staying on the phone, but signed-in sync uploads it (P03).
- The AI consent screen says questions **and answers** are logged; only questions are (P08).
- `admin_export_user` did not include `live_export_for` or `ai_answer_reports` (P09, P19): fixed in 0021, which also adds
  every other table that holds a person's data (P37).
- Sentry SDK 11 ignores `sendDefaultPii: false`; its defaults (`dataCollection.userInfo`) asked Sentry to infer the IP
  address and sent query strings (invite and sign-in codes). Fixed in `www/js/telemetry.js` (P39).
- Deleting an account left the email typed on support-page concerns and on partner invitations sent to that person,
  and a household named after the person kept the name: fixed in 0021 (P38, P40).
- `purge_old_meetups()` and `purge_old_partner_invites()` have no scheduler unless pg_cron is switched on (P18).
- The admin Pilot report (`admin_pilot_report`, 0018) shows exact counts per pilot group, however small; partner
  totals hide anything under 5 (P31).
- `www/config.js` `supportEmail` and `support.html` / `delete-account.html` use `support@trialrun.example` as a
  placeholder address; the legal pages use `[Contact email]` instead.
- The store listing answers in the business repository (`docs/store-listing.md`) were checked against this notice;
  see the commit there.

## Meet-ups, second version (`docs/meetups.md`, 0030)

Built behind the `meetups` flag (off). Sources: `supabase/migrations/0030_meetups2.sql`, `www/js/app/features/meetups/`,
`www/js/admin/meetups.js`, `www/content/*/strings-meetups.json`. The retention row "Meet-ups and attendees" above now
reads: retention item `meetups_past`, **off until the owner sets a period** (P64); `purge_old_meetups()` uses that
period, or 90 days while none is set, and still runs only if pg_cron is switched on (P18).

| No. | Question for the lawyer |
|---|---|
| P64 | Retention of past meet-ups (`meetups_past`): meet-ups with their attendee lists, waiting lists, "Did everything go OK?" answers and in-app notices, counted from when the meet-up ended, skipping any with an open report. **No period set**; the suggestion is 90 days after the event. An owner and lawyer decision: is 90 days right, and should check-in answers that became reports follow the reports' period instead? |
| P65 | The organiser step before a first meet-up: account at least 14 days old, the first 2 Road stops done (counted by the app, so self-reported), the code of conduct accepted; no ID documents. Is this proportionate for the Online Safety Act risk assessment, and is it described honestly to people ("We never ask for ID documents"; the page does not call anyone "verified")? |
| P66 | Thresholds: daylight hours (09:00 to 16:00 October to March, 08:00 to 20:00 April to September, UK time), at most 120 minutes, at most 3 upcoming meet-ups, at most 3 cancellations in 30 days, waiting lists of 12, check-ins open 7 days. Age stays an 18+ self-declaration: is that enough age assurance for in-person meet-ups under the Online Safety Act and Ofcom's guidance? |
| P67 | Pre-moderation and moderation records: a new organiser's first meet-up is held until a moderator approves it (target 24 hours, as for Reports). A rejection tells the organiser only "A moderator could not list it ... check the code of conduct": is that a sufficient statement of reasons (DSA Art. 17 if offered in the EU), and should rejections be appealable? Approvals, rejections, cancellations, hides, warnings and suspensions are kept in `moderation_actions` and the audit log with the moderator's reason, and warnings appear in the person's downloaded data: how long to keep them, and must the organiser be told of a warning (`docs/moderation-policy.md` sections 6 to 8)? |
| P68 | In-person safety, liability and check-ins: a meet-up may have only 2 people (one-to-one with a stranger); the app says "If anyone is in danger now, call 999" (112 in German, 999 in Welsh). Should the minimum be raised, and what wording limits our liability for what happens at a meet-up (with T07)? "Did everything go OK?": a "No" becomes a report about the meet-up, and the app says "The organiser and other people are not told who sent it." Lawful basis for keeping "Yes" answers, and can that confidentiality promise be kept (a police request, an access request by the organiser)? |
| P69 | Privacy of the new features: (a) "Find it on a map" opens an OpenStreetMap search for the venue name and town only; when tapped, OpenStreetMap receives those words and the IP address; no location is asked for or stored. Should the privacy notice name OpenStreetMap? (b) In-app notices show the organiser's cancellation note (word-filtered, contact details refused) to everyone going or waiting; is there a duty to tell people by another channel (email or push) when a meet-up is cancelled or taken down for safety reasons? (c) Download my data and the admin export include a `meetup_activity` section (waiting lists, the organiser step, check-ins, notices), never others' first names; deleting an account deletes those rows, and an organiser's meet-ups go with their account (as in 0002) without the people going being told. Acceptable, or should they get a "cancelled" notice first? |
