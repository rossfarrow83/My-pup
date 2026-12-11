-- Test data for the integration suite (tests/integration/README.md). Loaded by the Supabase CLI after every migration,
-- the word filter's terms and the theory answer key. Never run this on a real project: it makes a pilot code and a
-- backer code that anyone could use, and it switches server marking on.
-- The codes here are the ones tests/integration/journeys.mjs types into the app.

-- Server marking is required, as it will be at launch: a certificate needs a theory pass marked by the database.
update public.marking_settings set require_server_marking = true;

-- A pilot group and its invite code (typed as "ITPIL-OTABC" in Me).
with c as (
  insert into public.pilot_cohorts (label) values ('Integration pilot') returning id
)
insert into public.pilot_codes (code, cohort_id, max_uses) select 'ITPILOTABC', c.id, 10 from c;

-- A Kickstarter backer at the founding household tier: the code gives a Household pass and the founding badge.
-- Only its hash is stored, as the admin console's import does.
insert into public.backers (batch, backer_ref, tier, email, code_hash, code_hint)
values ('integration', 'IT-0001', 'founding-household', null,
        public.backer_code_hash('KMNP-QRST-UVWX-YZ23'), right(public.normalise_code('KMNP-QRST-UVWX-YZ23'), 4));

-- Live households: add the action log to the Realtime publication and the channel rules (does nothing without Realtime).
select public.live_enable_realtime();
