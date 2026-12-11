# Insurer hand-off Worker (worker/insurer)

**Off, and not to be switched on before the legal review in [docs/insurer-handoff.md](../../docs/insurer-handoff.md).**
Introducing people to an insurer for a fee may be a regulated activity under FSMA (FCA authorisation, or an
appointed-representative or introducer arrangement with the insurer).

What it does, once an insurer has signed an agreement and is added to `partners_insurers` (ships empty):

- `POST /lead` from the app: checks the insurer is active, that the request carries explicit consent in the
  **exact current wording** (`insurer.consent_wording` in `www/content/en/strings-insurer.json`, filled with the
  insurer's name, version `CONSENT_VERSION`) naming all five fields, then stores the consent (wording, version,
  fields, time; the address only as a hash), stores the lead, passes it on through an adapter and records the
  referral for fee reconciliation. Without consent nothing is stored or sent.
- `POST /withdraw`: records the withdrawal as a new consent row, deletes the lead details, marks the referral
  withdrawn and tells the insurer (retried by the cron until it succeeds). Works even with the feature off.
- `GET /admin/referrals?month=YYYY-MM` with `Authorization: Bearer <ADMIN_TOKEN>`: a CSV of referrals (lead id,
  insurer, dates, fee status) with no personal data, to check the insurer's fee statement against.
- Cron every 15 minutes: retries undelivered leads for 24 hours (only while consent stands), retries withdrawal
  notices, and deletes lead details 30 days after delivery (`purge_old_insurer_leads()`).

Adapters (`src/adapters.ts`): `api` (POST JSON to the insurer's endpoint with a per-insurer key from the
`INSURER_KEYS` secret) and `email` (plain text via Resend to the insurer's leads address). A real insurer's format
goes in a new adapter.

Set-up (only after the legal review): run `supabase/migrations/0007_insurer.sql`, add the insurer row in the
Supabase dashboard (`active = false` until everything is signed), add the same id and name to
`www/data/insurers.json`, set the secrets listed in `wrangler.toml`, `npm run deploy`, set `insurerUrl` in
`www/config.js`, then `INSURER_LEADS = "on"`, `active = true` and `flags.insurer = true`.

Tests: `npm test` (vitest, fake Supabase and a fake insurer, no network) and `npm run typecheck`.
