# Partner portal, second version (draft)

> **Draft. Not checked by a lawyer.** The consent wordings, the lawful basis for the bulk invitation email, the
> webhook's data sharing, the breeder licence check and the retention periods below are proposals for the owner and a
> lawyer to decide (legal review P85 to P89 in `docs/legal-review-list.md`). Nothing here is a statement of the law.

The partner portal (`www/partners/`, 0004; `docs/partner-guide.md`) lets rescues, breeders, breed clubs and councils
invite people to Pawprentice and, with each person's consent, see their progress. This second version adds, for
organisations:

- **Cohort**: counts for the people who joined through the organisation's invites **and** chose to share their
  progress (sharing, started, halfway, all 10 stops, test passed, certificate), a 12-week trend, names only of people
  who separately chose to show theirs to that organisation, and a CSV by opaque member id. Every count from 1 to 4,
  the weekly ones too, is shown as "fewer than 5"; the database returns it as null, so the exact number never reaches
  the browser. With the `referrals` flag on too, a **Partner codes** card lists the codes Pawprentice issued to the
  organisation (`docs/referrals.md`) with how many times each was used, the same "fewer than 5" rule, and never who
  (`partners2_code_counts`, 0039; `docs/followups.md`).
- **Bulk invites**: up to 200 single-use codes at a time, shown once (a CSV download) and kept only as a SHA-256 hash;
  or a CSV of up to 100 email addresses of people who agreed to get one email, each sent once as a **service email**
  through the existing email Worker's outbox, with the reason in the footer.
- **Hand-over packs**: notes and a checklist built only from a fixed list of choices (no free text, so no health
  records can be typed in), which the person sees in the app's companion once their dog is home.
- **Certificates**: the organisation's name and an admin-approved logo on the certificates of people who choose it;
  the public certificate check then says "Issued with <organisation>".
- **Connections**: one signed webhook per organisation (owners only) for "started", "test passed", "certificate
  issued" and "sharing stopped", carrying only the event and an opaque member id; the secret is shown once, can be
  rotated, and every delivery is logged.
- **Admin console**: a Partner tools tab to approve or reject logos, record breeder licence checks and watch the
  connections' health.

**Breeders: licensed breeders only.** Pawprentice's directory never lists breeders or puppy sellers
(`docs/directory.md`), and this does not change that. A breeder organisation can use none of the above until an admin
has recorded a check of its licence on the issuing council's public register (the database refuses every partners2
function until then, and the portal says so). The public check page adds, for a breeder, that Pawprentice does not
check, rate or recommend breeders.

## Flag

- `partners2` (`www/js/app/core/flags.js`, `www/config.js`), **off**. Remotely it can only be switched off
  (`REMOTE_POLICY` in `core/remote-flags.js`). It needs accounts (Supabase) and, for the portal, `partnerPortal`.
- **Off**: nothing changes. The app does not fetch `features/partners2/` or its wording; the portal has its five
  usual tabs and fetches neither `partners2.js` nor `strings-partners2.json`; the certificate check page does not load
  `partners/verify-brand.js` or call anything new; the admin console has no Partner tools tab (`tests/partners2.js`
  section 1). The four lines added to `www/css/partners.css` style nothing with the flag off (and `partners.css` loads only with the partner portal, the second version or the council portal: `core/lazy.js` `loadCss`).
- **On**: `main.js` loads `features/partners2/index.js` with `later(on("partners2"), ...)`; the portal's `start()`
  loads `strings-partners2.json` and `partners2.js`, which adds its tabs through `EXT` in `portal.js`; `js/pages.js`
  adds `partners/verify-brand.js` to `verify.html`; `js/admin/console.js` shows the tab.
- Database: `supabase/migrations/0034_partners2.sql` (after 0001 to 0033). With nobody using it, every existing
  function behaves as before: the wrapped ones (`partner_invite_info`, `accept_partner_invite`, `email_category`,
  `email_claim_due`, `user_data_export`) only add the partners2 cases.

| Piece | Where |
|---|---|
| Consent per scope | `partner_consents.scope` (`progress`, `name`, `certificate`), each with the exact wording and `partner2_version()` |
| Settings and the breeder rule | `partner2_settings`, `partner2_licence_ok()`, `partner2_require()` |
| Cohort counts, trend, names, CSV | `partner2_members` (opaque `ref`, name, certificate choice), `partner2_milestones`, `partners2_cohort()`, `partners2_export()`, `partner2_small()` |
| Bulk invites | `partner2_batches`, `partner2_batch_invites`, `partners2_create_codes()`, `partners2_email_invites()`, `partners2_cancel_batch()`, the wrapped `accept_partner_invite()` |
| Bulk invitation email | template `partner_bulk_invite` (service), the wrapped `email_claim_due()`; `worker/email` (`render.ts`, `index.ts`, `policy.ts`); `content/*/emails/partner_bulk_invite.json` |
| Hand-over packs | `partner2_packs`, `partner2_invite_packs`, `partner2_pack_fields()`, `partners2_save_pack()`, `partners2_my()` |
| Logos and branding | `partner2_logos`, `partners2_upload_logo()`, `partners2_set_branding()`, `partners2_cert_brand()`, `partners2_certificate_brand()` (public key) |
| Webhook | `partner2_webhooks`, `partner2_deliveries`, `partners2_set_webhook()`, `partners2_rotate_secret()`, `partners2_test_webhook()`, `partner2_webhook_claim()`, `partner2_webhook_mark()` (service role) |
| Admin | `admin_partners2_overview()`, `admin_partners2_logo()`, `admin_partners2_licence()`; `www/js/admin/partners2.js` |
| Privacy | `purge_partners2()`, `user_data_export` (section `partner_sharing_choices`), deletion by cascade from the group membership |
| Portal | `www/partners/partners2.js`, `portal.js` (`EXT`, `PORTAL`), `partners.css` |
| App | `features/partners2/index.js`, `css/partners.css`, `strings-partners2.json` (en, de, cy) |
| Certificate check | `www/partners/verify-brand.js`, `js/pages.js`, `pages.css` |
| Tests | `supabase/tests/partners2_check.sql`, `tests/partners2.js`, `worker/email/test/partners2.test.ts` |

## What a partner sees, and never sees

- Counts and the trend: only people who joined through the organisation's invites and share their progress. Not
  sharing, stopped sharing, left the group or deleted the account: not counted, and their milestones are deleted.
- Names: only a name the person typed for that organisation, while they share their progress. The app shows the exact
  sentence that is recorded ("I agree that Happy Paws Rescue can see my progress ... next to the name "Ash" ..."),
  allows letters, spaces, apostrophes, full stops and hyphens only (no digits, addresses or links), and one tap stops
  it. Stopping progress sharing clears the name.
- The CSV: the opaque member id (`m_` and 16 characters, different for each organisation), the name only where
  agreed, when sharing started, stops done, test passed, certificate issued, last change. Never an email address.
- The webhook: a JSON body with `id`, `type`, `created` and `member` (the opaque id; none for a test event) and nothing
  else; only for people sharing progress, plus
  `member.sharing_stopped` so the partner knows to delete what it holds.
- Never: answers, diaries, the household, where someone lives, the companion record, the hand-over pack ticks (they
  stay on the person's phone), or anything about people who do not share.

## Rate limits

5 code batches and 1,000 codes a day per organisation (200 a batch); 100 addresses an upload and 300 a day; 10 hand-over
packs; 5 logo uploads a day; 10 test events an hour and 10 secret rotations a day. Every bulk invite is an ordinary
0004 invite, so it counts towards the plan's invites a year. Since 0039 (`docs/followups.md`) bulk invites no longer
count towards 0004's 30 single invites an hour, so a large batch does not block single invite links; the hourly limit
still applies to single invites, and batches keep their own daily limits above.

## Owner steps

1. **Database**: run `supabase/migrations/0034_partners2.sql` on the project (after 0033). Run
   `bash supabase/tests/run.sh` against a scratch database first (it ends with "partners2: all checks passed").
2. **Retention**: delivery log entries after 30 days and rejected, replaced or withdrawn logos after 90 days (P89)
   are the items `partner2_deliveries` and `partner2_logos` of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10); no separate `trialrun-partners2` job.
3. **Email Worker**: deploy `worker/email` with the regenerated `templates.gen.json` (`npm run templates` in
   `worker/email`). The bulk invitation is sent only through the existing outbox, as a service email; it is skipped for
   a suppressed address, an invite that was cancelled or accepted, and an organisation that is no longer verified (or
   is a breeder without a licence check). One email per address; never a reminder.
4. **Webhook sender** (not built; no existing Worker sends to third-party addresses). Run a small scheduled job with
   the **service role** key, every minute or so:
   - `select * from partner2_webhook_claim(25)` returns `id, url, body, headers`. The signature is made in the
     database, so the sender never sees a secret.
   - POST `body` exactly as returned, with `headers`, to `url`, with a 10-second timeout, no redirects followed, and
     refusing addresses that resolve to private, loopback or link-local IP addresses (the database checks the name, not
     where it resolves).
   - `select partner2_webhook_mark(id, <HTTP status or 0>, <short error or null>)`. 2xx: delivered. Otherwise it is
     tried again after 1, 4, 16 and 64 minutes, then about 4 hours, then every 12 hours (8 attempts); a 410 stops at
     once; 10 deliveries in a row that fail for good switch the webhook off. A delivery left "sending" for 10 minutes
     is retried, so several senders can run at once.
   - Until the sender runs, events wait in the log ("Waiting") and nothing leaves Pawprentice.
5. **Admins**: in the console's Partner tools tab, record breeder licence checks (look the number up on the
   council's public register; the note keeps what was checked) and approve or reject logos (compare with the
   organisation's website; a rejection needs a note the organisation sees). Every decision needs a reason, kept in
   the audit log.
6. **Partner agreement**: the webhook and the CSV are data the partner receives about named or identifiable people
   (by the member id); add them to the data sharing agreement (`docs/partner-data-sharing-outline.md`, P88) before
   switching the flag on.
7. **Switch on**: `partners2: true` in `www/config.js` (with `partnerPortal` and accounts), then `npm run sw`.

### Checking a signature (for partners)

`X-TrialRun-Signature: t=<unix seconds>,v1=<hex>` (a second `v1` during the 24 hours after a rotation). Compute
HMAC-SHA256 of `<t>.<raw body>` with the secret, compare in constant time with any `v1`, and refuse a `t` more than 5
minutes old. `X-TrialRun-Delivery` is unique per delivery (a retry keeps it), so it can be used to ignore repeats. The
portal's Connections tab shows the same instructions.

## Hand-over packs

Fields and their allowed values are fixed in `partner2_pack_fields()` (meals a day, food, toilet training, time
alone, crate, lead walking, other animals, children) plus a checklist (register with a vet, microchip details, ID tag,
insurance, quiet first days, same routine, first week plan, contact us first). The wording is in
`strings-partners2.json` (`partners2.pack.*`). The person sees the pack in the companion ("Puppy's here", `companion`
flag) from the day their dog arrived; the pack says it is not veterinary advice. Ticks stay on the phone
(`trialrun.partners2.pack.v1` in local storage) and are never sent. For adopters of adult dogs the pack sits next
to the rescue course (`docs/rescue-track.md`).

## Logos

The portal redraws the uploaded file (PNG, JPEG or WebP) as a PNG of at most 512 px, under 100 KB; the database checks
the PNG again (signature, size 32 to 1,024 px, at most 100 KB) and keeps it as data, so nothing is ever fetched from
the organisation's site. It is used nowhere until an admin approves it.

## Languages

The app's wording (`partners2.*` keys) and the bulk invitation email are in English, German and Welsh; the German and
Welsh are drafts for the native speakers (`docs/i18n/welsh.md`, `docs/i18n/glossary-de.md`). The portal, the public
check page's addition and the admin tab are English only, like the rest of the portal; the Welsh file carries the
portal keys in English so the key check passes.

## Needs review

- P85 to P89 in `docs/legal-review-list.md` (consent wordings for the name and the certificate, the bulk email's basis,
  the webhook and CSV as data sharing, the breeder licence check and logo rights, retention).
- The native speakers: the German and Welsh drafts above.
- The partner guide (`docs/partner-guide.md`) now describes these tabs and partner codes, marked as switched on
  separately; check it against what is switched on before sending it to partners.
