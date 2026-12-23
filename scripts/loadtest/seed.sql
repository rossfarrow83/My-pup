-- Load test seed: made-up data at launch scale, for a THROWAWAY local database only (scripts/loadtest/run.mjs makes
-- one). Never run this on a real project: it writes thousands of fake accounts, and it switches off triggers and
-- foreign-key checks while it loads (session_replication_role = replica) so that it can set past dates.
--
-- Every person, address and code is invented. Addresses end in @example.test. Ids are worked out from a number
-- (loadtest.uid(7) is always the same uuid), so the benchmark can pick "a random account" without a lookup.
--
-- The picture it paints: the service is about 36 hours into launch day. A year of beta use came before (a pilot
-- with groups and surveys, a waitlist that grew for two months), then 10,000 accounts were made, most of them in
-- the last 48 hours. Sizes scale with :scale (1 = the numbers in docs/loadtest.md); counts are assumptions, not
-- forecasts. psql variables: scale (default 1), events (analytics events at scale 1, default 3,000,000).
\set ON_ERROR_STOP on
\if :{?scale}
\else
  \set scale 1
\endif
\if :{?events}
\else
  \set events 3000000
\endif

create schema if not exists loadtest;
create or replace function loadtest.uid(i integer) returns uuid language sql immutable as
  $$ select md5('lt-user-' || i)::uuid $$;
create or replace function loadtest.hid(i integer) returns uuid language sql immutable as
  $$ select md5('lt-household-' || i)::uuid $$;
create or replace function loadtest.tid(i integer) returns uuid language sql immutable as
  $$ select md5('lt-trial-' || i)::uuid $$;
create or replace function loadtest.wid(i integer) returns uuid language sql immutable as
  $$ select md5('lt-waitlist-' || i)::uuid $$;
create or replace function loadtest.iid(i integer) returns uuid language sql immutable as
  $$ select md5('lt-install-' || i)::uuid $$;
create or replace function loadtest.cid(i integer) returns uuid language sql immutable as
  $$ select md5('lt-cohort-' || i)::uuid $$;
-- The waitlist "key" a person keeps on their device (launch_status), and the confirmation link's token.
create or replace function loadtest.wkey(i integer) returns text language sql immutable as
  $$ select md5('lt-key-' || i) || md5('lt-key2-' || i) $$;
create or replace function loadtest.wtoken(i integer) returns text language sql immutable as
  $$ select md5('lt-token-' || i) $$;
-- A code of n characters from an alphabet, unique for each i (base-32 digits of i, then filler from a hash).
create or replace function loadtest.code(i integer, n integer, alphabet text default 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
returns text language plpgsql immutable as $$
declare
  out text := '';
  v bigint := i;
  b integer := char_length(alphabet);
  h text := md5('lt-code-' || i || '-' || n);
begin
  for k in 1 .. 6 loop
    out := substr(alphabet, (v % b)::integer + 1, 1) || out;
    v := v / b;
  end loop;
  for k in 1 .. n - 6 loop
    out := out || substr(alphabet, (('x' || substr(h, k * 2 - 1, 2))::bit(8)::integer % b) + 1, 1);
  end loop;
  return out;
end $$;
-- A number in [0, 1) from a text, the same every run (setseed() is not enough: the order of rows can differ).
create or replace function loadtest.r(t text) returns double precision language sql immutable as
  $$ select ('x' || substr(md5(t), 1, 8))::bit(32)::bigint / 4294967296.0 $$;

-- The sizes, from :scale.
create table loadtest.sizes as select
  round(10000 * :scale)::integer as users,
  round(50000 * :scale)::integer as waitlist,
  round(2000 * :scale)::integer as households,
  round(600 * :scale)::integer as trials_running,
  round(800 * :scale)::integer as trials_ended,
  round(3000 * :scale)::integer as certificates,
  greatest(2, round(12 * sqrt(:scale)))::integer as cohorts,
  round(2000 * :scale)::integer as pilot_members,
  round(400 * :scale)::integer as meetups,
  round(:events * :scale)::bigint as events,
  now() - interval '36 hours' as launch_at;

set session_replication_role = replica;   -- no triggers, no foreign-key checks: this script writes consistent rows itself

-- ---------- Accounts: 10,000; 70% made in the 48 hours since launch, the rest over the year before ----------
insert into auth.users (id, email, created_at, last_sign_in_at)
select loadtest.uid(i), 'person' || i || '@example.test',
       case when loadtest.r('u' || i) < 0.7 then s.launch_at - interval '12 hours' + (loadtest.r('ut' || i) * interval '48 hours')
            else s.launch_at - interval '365 days' + (loadtest.r('ut' || i) * interval '364 days') end,
       now() - loadtest.r('us' || i) * interval '36 hours'
from loadtest.sizes s, generate_series(1, s.users) i;
update auth.users set created_at = least(created_at, now() - interval '1 minute');
insert into public.admin_users (user_id, role, note) values (loadtest.uid(1), 'admin', 'load test admin');

insert into public.profiles (id, first_name, nation, plans_when, adult_confirmed, created_at)
select u.id, 'Person' || i, (array['england', 'scotland', 'wales', 'ni'])[1 + i % 4], (array['soon', 'months', 'year', null])[1 + i % 4], true, u.created_at
from loadtest.sizes s, generate_series(1, s.users) i join auth.users u on u.id = loadtest.uid(i);

insert into public.consents (user_id, kind, granted, wording, created_at)
select u.id, k.kind, true, 'Load test wording (' || k.kind || ')', u.created_at
from loadtest.sizes s, generate_series(1, s.users) i join auth.users u on u.id = loadtest.uid(i)
cross join (values ('terms'), ('privacy')) k(kind);
insert into public.consents (user_id, kind, granted, wording, created_at)
select u.id, 'marketing', true, 'Load test wording (marketing)', u.created_at
from loadtest.sizes s, generate_series(1, s.users) i join auth.users u on u.id = loadtest.uid(i) where i % 5 < 2;
insert into public.email_preferences (email_hash, user_id, reminders, marketing, marketing_wording, marketing_source, marketing_at)
select public.email_hash(u.email), u.id, true, i % 5 < 2, case when i % 5 < 2 then 'Load test wording' end,
       case when i % 5 < 2 then 'app' end, case when i % 5 < 2 then u.created_at end
from loadtest.sizes s, generate_series(1, s.users) i join auth.users u on u.id = loadtest.uid(i) where i % 3 <> 0;

-- ---------- Progress saves: 90% of accounts, a realistic shape (the Pilot report reads these paths) and ~5 KB ----------
insert into public.progress (user_id, state, client_version, updated_at)
select u.id,
  jsonb_build_object(
    'v', 3, 'species', case when i % 7 = 0 then 'cat' else 'dog' end, 'locale', (array['en', 'en', 'en', 'de', 'cy'])[1 + i % 5],
    'learn', jsonb_build_object('done', (select coalesce(jsonb_object_agg(l::text, true), '{}'::jsonb) from generate_series(1, (i * 7) % 13) l)),
    'road', jsonb_build_object('trialDone', i % 6 = 0,
      'done', (select coalesce(jsonb_object_agg('s' || l, true), '{}'::jsonb) from generate_series(1, (i * 3) % 11) l)),
    'test', jsonb_build_object('mc', jsonb_build_object('passed', i % 4 = 0), 'hz', jsonb_build_object('passed', i % 4 = 0),
                               'rd', jsonb_build_object('passed', i % 4 = 0)),
    'trial', jsonb_build_object('status', (array['idle', 'running', 'done', 'idle'])[1 + i % 4]),
    'sim', jsonb_build_object('phase', (array['idle', 'play', 'idle'])[1 + i % 3]),
    'log', (select jsonb_agg(jsonb_build_object('t', 1700000000 + l * 60, 'k', 'stop', 'n', l, 'note', repeat('x', 20))) from generate_series(1, 60) l)),
  3,
  greatest(u.created_at, now() - loadtest.r('pu' || i) * interval '30 days')
from loadtest.sizes s, generate_series(1, s.users) i join auth.users u on u.id = loadtest.uid(i)
where i % 10 <> 0;

-- ---------- Households: 2,000 of three people (accounts 1 to 6,000), one invite each ----------
insert into public.households (id, name, created_by, created_at)
select loadtest.hid(h), 'Household ' || h, loadtest.uid(3 * h - 2), now() - loadtest.r('h' || h) * interval '60 days'
from loadtest.sizes s, generate_series(1, s.households) h;
insert into public.household_members (household_id, user_id, role, display_name, joined_at)
select loadtest.hid(h), loadtest.uid(3 * h - 3 + k), case when k = 1 then 'owner' else 'member' end, 'Member' || (3 * h - 3 + k),
       now() - loadtest.r('h' || h) * interval '60 days' + k * interval '1 hour'
from loadtest.sizes s, generate_series(1, s.households) h, generate_series(1, 3) k;
insert into public.household_invites (code, household_id, created_by, created_at, expires_at, used_by, used_at)
select loadtest.code(h, 10), loadtest.hid(h), loadtest.uid(3 * h - 2), now() - interval '2 days', now() + interval '5 days',
       case when h % 2 = 0 then loadtest.uid(3 * h - 1) end, case when h % 2 = 0 then now() - interval '1 day' end
from loadtest.sizes s, generate_series(1, s.households) h;

-- ---------- Live trials: 600 running (day 4 of 7), 800 ended in the last 60 days; 10 moments a day, actions ----------
insert into public.live_trials (id, household_id, started_by, status, config, members, cover, seq, starts_at, ends_at, created_at, updated_at, ended_at)
select loadtest.tid(t), loadtest.hid(t), loadtest.uid(3 * t - 2),
       case when t <= s.trials_running then 'running' else 'ended' end,
       '{"species": "dog", "days": 7}'::jsonb, array[loadtest.uid(3 * t - 2), loadtest.uid(3 * t - 1), loadtest.uid(3 * t)],
       jsonb_build_object('morning', loadtest.uid(3 * t - 2)::text, 'night', loadtest.uid(3 * t - 1)::text), 0,
       st, st + interval '7 days', st, now(), case when t > s.trials_running then st + interval '7 days' end
from loadtest.sizes s, generate_series(1, s.trials_running + s.trials_ended) t,
     lateral (select case when t <= s.trials_running then date_trunc('hour', now()) - interval '3 days' - (t % 5) * interval '1 hour'
                          else now() - interval '8 days' - loadtest.r('t' || t) * interval '52 days' end as st) x
where t <= s.households;
insert into public.live_moments (trial_id, moment_id, kind, grp, at, win_min, status, done_by, done_at, action_seq)
select lt.id, to_char(lt.starts_at + d * interval '1 day', 'YYYY-MM-DD') || '-' || m.kind || m.n, m.kind, m.grp,
       lt.starts_at + d * interval '1 day' + m.off, 30,
       case when lt.starts_at + d * interval '1 day' + m.off < now() - interval '40 minutes' then 'done' else 'due' end,
       case when lt.starts_at + d * interval '1 day' + m.off < now() - interval '40 minutes' then lt.members[1 + (d + m.n) % 3] end,
       case when lt.starts_at + d * interval '1 day' + m.off < now() - interval '40 minutes' then lt.starts_at + d * interval '1 day' + m.off + interval '5 minutes' end,
       null
from public.live_trials lt, generate_series(0, 6) d,
     (values (1, 'meal', 'morning', interval '0 minutes'), (2, 'toilet', 'morning', interval '20 minutes'), (3, 'train', 'day', interval '3 hours'),
             (4, 'walk', 'day', interval '5 hours'), (5, 'meal', 'day', interval '6 hours'), (6, 'toilet', 'day', interval '8 hours'),
             (7, 'play', 'evening', interval '10 hours'), (8, 'meal', 'evening', interval '11 hours'), (9, 'bedtime', 'evening', interval '14 hours'),
             (10, 'night', 'night', interval '18 hours')) m(n, kind, grp, off);
-- Some moments due right now in every running trial (the push Worker's every-minute query finds them).
update public.live_moments m set at = date_trunc('minute', now()) - interval '10 minutes', status = 'due', done_by = null, done_at = null
from public.live_trials t where t.id = m.trial_id and t.status = 'running' and m.moment_id like to_char(t.starts_at + interval '3 days', 'YYYY-MM-DD') || '-%' and m.kind in ('train', 'walk');
insert into public.live_actions (trial_id, seq, household_id, actor, client_id, client_action_id, kind, moment_id, payload, occurred_at, created_at)
select m.trial_id, row_number() over (partition by m.trial_id order by m.done_at, m.moment_id), t.household_id, m.done_by,
       'ltdevice' || substr(m.done_by::text, 1, 8), 'ltaction-' || md5(m.trial_id::text || m.moment_id), 'moment', m.moment_id,
       '{"opt": 1}'::jsonb, m.done_at, m.done_at
from public.live_moments m join public.live_trials t on t.id = m.trial_id where m.status = 'done';
update public.live_moments m set action_seq = a.seq from public.live_actions a where a.trial_id = m.trial_id and a.moment_id = m.moment_id;
update public.live_trials t set seq = x.n from (select trial_id, max(seq) as n from public.live_actions group by 1) x where x.trial_id = t.id;

-- Notifications: half of the people in a household have a web push subscription, most have preferences.
insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth, created_at, last_ok_at)
select loadtest.uid(i), 'web', 'https://fcm.googleapis.com/fcm/send/lt' || i, repeat('B', 87), repeat('a', 22),
       now() - loadtest.r('ps' || i) * interval '200 days', case when i % 4 <> 0 then now() - interval '1 day' end
from loadtest.sizes s, generate_series(1, 3 * s.households) i where i % 2 = 0;
insert into public.push_prefs (user_id, live_reminders, tz)
select loadtest.uid(i), true, 'Europe/London' from loadtest.sizes s, generate_series(1, 3 * s.households) i where i % 3 <> 0;

-- ---------- Test attempts and certificates: 4,000 people sat the test, 3,000 passed and have a certificate ----------
insert into public.test_attempts (id, user_id, bank, question_ids, started_at, expires_at, closed_at, outcome, score, passed)
select md5('lt-attempt-' || i)::uuid, loadtest.uid(i), 'dog', array['q1', 'q2', 'q3'], st, st + interval '1 hour', st + interval '20 minutes', 'submitted',
       case when i <= s.certificates then 30 else 18 end, i <= s.certificates
from loadtest.sizes s, generate_series(1, round(s.certificates * 4 / 3.0)::integer) i,
     lateral (select now() - loadtest.r('ta' || i) * interval '200 days' as st) x;
insert into public.certificates (code, user_id, first_name, nation, parts, issued_at, attempt_id, server_marked)
select loadtest.code(i, 12), loadtest.uid(i), 'Person' || i, 'england', '{"mc": 30, "mc_total": 34}'::jsonb,
       a.closed_at + interval '1 minute', a.id, true
from loadtest.sizes s, generate_series(1, s.certificates) i join public.test_attempts a on a.id = md5('lt-attempt-' || i)::uuid;

-- Passes: 1,500 bought ones, and a household pass for 300 household owners.
insert into public.entitlements (user_id, pass, source, source_ref, payment_ref, market, granted_at)
select loadtest.uid(i * 6 + 1), case when i <= 300 then 'household' else 'learner' end, 'stripe', 'lt_' || i, 'pi_lt_' || i, 'GB',
       now() - loadtest.r('e' || i) * interval '120 days'
from loadtest.sizes s, generate_series(1, round(s.users * 0.15)::integer) i;

-- ---------- The pilot: groups, codes, 2,000 members over 12 weeks, feedback, entry and exit surveys ----------
insert into public.pilot_cohorts (id, label, created_by, created_at)
select loadtest.cid(c), 'Load test group ' || c, loadtest.uid(1), now() - interval '84 days' + c * interval '2 days'
from loadtest.sizes s, generate_series(1, s.cohorts) c;
insert into public.pilot_codes (code, cohort_id, max_uses, uses, expires_at, created_by, created_at)
select loadtest.code(c * 10 + k, 10, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'), loadtest.cid(c), 500, 0,
       case when k = 5 then now() - interval '1 day' else now() + interval '60 days' end, loadtest.uid(1), now() - interval '80 days'
from loadtest.sizes s, generate_series(1, s.cohorts) c, generate_series(1, 5) k;
insert into public.pilot_members (user_id, cohort_id, code, joined_at)
select loadtest.uid(round(s.users * 0.4)::integer + m), loadtest.cid(1 + m % s.cohorts),
       loadtest.code((1 + m % s.cohorts) * 10 + 1 + m % 4, 10, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'),
       now() - loadtest.r('pm' || m) * interval '80 days'
from loadtest.sizes s, generate_series(1, s.pilot_members) m;
update public.pilot_codes c set uses = x.n from (select code, count(*) as n from public.pilot_members group by 1) x where x.code = c.code;
insert into public.pilot_feedback (user_id, client_id, cohort_id, what, rating, context, created_at)
select m.user_id, md5('lt-fb-' || m.user_id || k)::uuid, m.cohort_id,
       case when k % 2 = 0 then 'Made-up feedback number ' || k end, case when k % 2 = 1 or k = 2 then 1 + (k + ascii(m.user_id::text)) % 5 end,
       '{"screen": "road"}'::jsonb, m.joined_at + (now() - m.joined_at) * loadtest.r('fb' || m.user_id || k)
from public.pilot_members m, generate_series(1, 3) k;
insert into public.pilot_survey_responses (user_id, cohort_id, survey, answers, free_text, locale, completed_at, created_at)
select m.user_id, m.cohort_id, 'entry', '{"S1": "puppy", "S2": "no", "S6": {"toilet": 3, "nights": 2}}'::jsonb, '{}'::jsonb, 'en',
       m.joined_at + interval '10 minutes', m.joined_at + interval '10 minutes'
from public.pilot_members m where ascii(substr(m.user_id::text, 1, 1)) % 10 <> 0;
insert into public.pilot_survey_responses (user_id, cohort_id, survey, answers, free_text, quote_consent, locale, completed_at, created_at)
select m.user_id, m.cohort_id, 'exit', '{"E1": "puppy", "E2": "most", "E5": "probably", "E4": {"lessons": 4, "sim": 5}}'::jsonb,
       '{"E7": "Made-up answer"}'::jsonb, 'no', 'en', least(now(), m.joined_at + interval '21 days'), least(now(), m.joined_at + interval '21 days')
from public.pilot_members m where m.joined_at < now() - interval '21 days' and ascii(substr(m.user_id::text, 2, 1)) % 3 <> 0;

-- ---------- The waitlist: 50,000 sign-ups over 60 days (a third of them since launch), 85% confirmed ----------
-- About 4% are a second sign-up with an address already on the list (the queue counts each address once).
create temporary table lt_wl as
select i, loadtest.wid(i) as id,
       'wait' || case when i % 25 = 0 and i > 100 then i - 50 else i end || '@example.test' as email,
       case when loadtest.r('w' || i) < 0.33 then s.launch_at - interval '12 hours' + loadtest.r('wt' || i) * interval '48 hours'
            else s.launch_at - interval '60 days' + loadtest.r('wt' || i) * interval '59 days' end as created_at,
       loadtest.r('wc' || i) < 0.85 as confirmed
from loadtest.sizes s, generate_series(1, s.waitlist) i;
update lt_wl set created_at = least(created_at, now() - interval '1 minute');
insert into public.waitlist (id, email, first_name, nation, plans_when, marketing_consent, consent_wording, created_at, confirmed_at,
                             confirm_token_hash, confirm_expires_at, source)
select w.id, w.email, 'Waiter' || w.i, 'england', 'soon', w.i % 2 = 0, 'Load test wording', w.created_at,
       case when w.confirmed then w.created_at + interval '20 minutes' end,
       encode(extensions.digest(loadtest.wtoken(w.i), 'sha256'), 'hex'),
       case when w.confirmed then w.created_at + interval '2 days' else greatest(w.created_at + interval '2 days', now() + interval '1 day') end,
       'join'
from lt_wl w;
update public.waitlist w set confirmed_at = least(confirmed_at, now()) where confirmed_at > now();
insert into public.waitlist_queue (waitlist_id, code, referred_by, key_hashes, utm_source, utm_medium, utm_campaign, campaign_consent, created_at)
select w.id, loadtest.code(w.i, 10),
       case when w.i > 200 and loadtest.r('wr' || w.i) < 0.3 then loadtest.wid(1 + floor(loadtest.r('wrr' || w.i) * (w.i - 1))::integer) end,
       array[public.launch_key_hash(loadtest.wkey(w.i))],
       case when loadtest.r('wu' || w.i) < 0.4 then (array['instagram', 'tiktok', 'facebook', 'newsletter', 'podcast'])[1 + w.i % 5] end,
       case when loadtest.r('wu' || w.i) < 0.4 then 'social' end,
       case when loadtest.r('wu' || w.i) < 0.4 then (array['launch', 'prelaunch', 'teaser'])[1 + w.i % 3] end,
       case when loadtest.r('wu' || w.i) < 0.4 then 'analytics' end,
       w.created_at
from lt_wl w;
-- Each sign-up queued a confirmation email; all but the last few hundred have been sent.
insert into public.scheduled_sends (template, waitlist_id, dedupe_key, due_at, expires_at, status, attempts, sent_at, created_at)
select 'waitlist_confirm', w.id, 'waitlist_confirm:' || public.email_hash(w.email) || ':' || to_char(w.created_at at time zone 'utc', 'YYYY-MM-DD') || ':' || w.i,
       w.created_at, w.created_at + interval '2 days',
       case when w.created_at > now() - interval '3 minutes' or w.i % 200 = 0 then 'pending' else 'sent' end, 1,
       case when not (w.created_at > now() - interval '3 minutes' or w.i % 200 = 0) then w.created_at + interval '1 minute' end, w.created_at
from lt_wl w;
update public.scheduled_sends set due_at = now() - interval '1 minute', expires_at = now() + interval '2 days' where status = 'pending';
-- Account emails: a welcome for every account, a certificate email for each certificate.
insert into public.scheduled_sends (template, user_id, locale, dedupe_key, due_at, status, attempts, sent_at, created_at, created_by)
select 'welcome', u.id, 'en', 'welcome:' || u.id, u.created_at, 'sent', 1, u.created_at + interval '1 minute', u.created_at, u.id
from auth.users u;
insert into public.scheduled_sends (template, user_id, ref, locale, dedupe_key, due_at, status, attempts, sent_at, created_at, created_by)
select 'certificate', c.user_id, c.code, 'en', 'certificate:' || c.code, c.issued_at, 'sent', 1, c.issued_at + interval '1 minute', c.issued_at, c.user_id
from public.certificates c;
insert into public.email_events (send_id, email_hash, template, category, event, provider, detail, created_at)
select s.id, md5(s.id::text) || md5(s.dedupe_key), s.template, 'service', e.ev, 'resend', '{}'::jsonb, s.sent_at + e.off
from public.scheduled_sends s, (values ('sent', interval '0'), ('delivered', interval '30 seconds')) e(ev, off) where s.status = 'sent';

-- ---------- Referrals in the app: 1,500 links, 1,200 people referred ----------
insert into public.referral_links (user_id, code, created_at)
select loadtest.uid(i), loadtest.code(i, 10, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'), now() - interval '20 days'
from loadtest.sizes s, generate_series(1, round(s.users * 0.15)::integer) i;
insert into public.referrals (referrer, referred, device_hash, status, created_at, decided_at)
select loadtest.uid(1 + i % round(s.users * 0.15)::integer), loadtest.uid(s.users - i), encode(extensions.digest('lt-device-' || i, 'sha256'), 'hex'),
       case when i % 3 = 0 then 'rewarded' else 'pending' end, now() - interval '1 day', case when i % 3 = 0 then now() - interval '2 hours' end
from loadtest.sizes s, generate_series(1, round(s.users * 0.12)::integer) i;
insert into public.referral_attempts (user_id, ok, at)
select loadtest.uid(1 + i % s.users), i % 4 <> 0, now() - loadtest.r('ra' || i) * interval '20 days'
from loadtest.sizes s, generate_series(1, round(s.users * 0.5)::integer) i;

-- ---------- Meet-ups: 400 in 60 areas, the last 90 days and the next 30, 3 to 8 people each ----------
insert into public.meetups (id, organiser_id, title, format, starts_at, duration_minutes, venue, area, max_people, status, conduct_version,
                            created_at, venue_type, town, approval)
select md5('lt-meetup-' || k)::uuid, loadtest.uid(100 + k), 'Puppy walk number ' || k, case when k % 2 = 0 then 'walk' else 'before' end,
       date_trunc('hour', now()) - interval '90 days' + loadtest.r('m' || k) * interval '120 days', 60,
       'Park gate ' || k, 'Area ' || (k % 60), 8, 'open', 'v1', now() - interval '100 days', 'park_entrance', 'Town ' || (k % 60), 'approved'
from loadtest.sizes s, generate_series(1, s.meetups) k;
insert into public.meetup_attendees (meetup_id, user_id, first_name, joined_at)
select md5('lt-meetup-' || k)::uuid, loadtest.uid(100 + k + j * 37), 'Person' || (100 + k + j * 37), now() - interval '20 days'
from loadtest.sizes s, generate_series(1, s.meetups) k, generate_series(0, 7) j where j < 3 + k % 6;

-- ---------- Usage statistics: a year of events ----------
-- Installs: beta installs spread over the year (fewer, longer-lived), and launch installs in the last 48 hours (more
-- than accounts: not everyone signs up). Each install opens the app on some days and sends a handful of events per
-- open. Sized so the total comes to about :events at scale 1. All assumptions; see docs/loadtest.md.
create temporary table lt_installs as
select n, loadtest.iid(n) as install_id,
       case when beta then (now() at time zone 'utc')::date - 365 + floor(loadtest.r('if' || n) * 330)::integer
            else (now() at time zone 'utc')::date - floor(loadtest.r('if' || n) * 2)::integer end as first_day,
       case when beta then 1 + floor(-ln(1 - loadtest.r('ia' || n) * 0.999) * 18)::integer else 1 + (n % 2) end as active_days,
       case when beta then 26 else 38 end as per_day,
       beta,
       case when n % 7 = 0 then 'cat' else 'dog' end as species,
       (array['eng', 'eng', 'eng', 'sco', 'wal', 'ni', 'ie', 'us', 'de-nw', 'other'])[1 + n % 10] as place,
       (array['en', 'en', 'en', 'en', 'de', 'cy'])[1 + n % 6] as locale
from (select n, n <= s.events * 0.70 / (18 * 26) as beta from loadtest.sizes s,
      generate_series(1, (s.events * 0.70 / (18 * 26) + s.events * 0.30 / (1.5 * 38))::integer) n) x;
create temporary table lt_days as
select i.*, k, least((now() at time zone 'utc')::date, i.first_day + case when k = 0 then 0 when k = 1 then 1 else (k * k) / 3 + k end) as day
from lt_installs i, generate_series(0, 200) k where k < i.active_days;
insert into public.analytics_events (install_id, day, event, props, species, place, locale)
select d.install_id, d.day, ev.event,
  case ev.event
    when 'app_opened' then jsonb_build_object('days', d.day - d.first_day)
    when 'onboarding_first_action' then jsonb_build_object('seconds', 5 + j * 3)
    when 'onboarding_done' then '{"saved": true, "replay": false, "skipped": false}'::jsonb
    when 'lesson_completed' then jsonb_build_object('lesson', 1 + (d.k + j) % 12)
    when 'lesson_card_completed' then jsonb_build_object('lesson', 1 + (d.k + j) % 12, 'card', j % 9, 'kind', 'read')
    when 'stop_completed' then jsonb_build_object('stop', 1 + d.k % 10)
    when 'sim_decision' then jsonb_build_object('id', 'd' || j, 'grade', (array['good', 'ok', 'poor'])[1 + j % 3], 'seconds', j, 'expired', false)
    when 'sim_mark' then jsonb_build_object('result', (array['hit', 'late', 'hit'])[1 + j % 3], 'timingAssist', false)
    when 'sim_hint' then jsonb_build_object('level', 1, 'trigger', 'idle', 'resolved', j % 2 = 0)
    when 'sim_accident' then jsonb_build_object('cause', 'late', 'signalled', j % 2 = 0, 'punished', false, 'hidden', false, 'ageWeeks', 9, 'minutesSinceTrip', 40)
    when 'sim_session_start' then jsonb_build_object('mode', 'free', 'session', d.k, 'ageWeeks', 9)
    when 'sim_session_end' then jsonb_build_object('reason', 'quit', 'realSeconds', 300 + j * 7, 'simMinutes', 120)
    when 'sim_scene_summary' then jsonb_build_object('meals', 3, 'trips', 5, 'accidents', j % 3, 'minutes', 200)
    when 'sim_perf' then jsonb_build_object('device', (array['high', 'mid', 'low'])[1 + d.n % 3], 'fpsMedian', 55 - d.n % 20, 'fpsP5', 30)
    when 'game_finished' then jsonb_build_object('game', 'sniff', 'score', j * 10)
    when 'test_theory_done' then jsonb_build_object('score', 28, 'passed', d.n % 3 <> 0)
    when 'test_hazard_done' then jsonb_build_object('score', 40, 'passed', d.n % 3 <> 0)
    when 'test_reading_done' then jsonb_build_object('score', 9, 'passed', d.n % 3 <> 0)
    when 'paywall_shown' then jsonb_build_object('gate', 'stop', 'stop', 3, 'market', 'GB', 'channel', 'web')
    when 'purchase_started' then '{"pass": "learner", "market": "GB", "channel": "web"}'::jsonb
    when 'purchase_completed' then '{"pass": "learner", "market": "GB", "channel": "web"}'::jsonb
    when 'ai_question' then jsonb_build_object('turn', 1, 'result', (array['answered', 'answered', 'error'])[1 + j % 3], 'safety', 'none')
    when 'trial_started' then '{"days": 7, "mode": "solo", "species": "dog"}'::jsonb
    when 'trial_finished' then '{"day": 7, "mode": "solo", "species": "dog", "household": 0}'::jsonb
    when 'pilot_feedback_opened' then '{"from": "menu"}'::jsonb
    when 'pilot_joined' then '{"via": "link"}'::jsonb
    else '{}'::jsonb end,
  d.species, d.place, d.locale
from lt_days d, generate_series(1, 60) j,
     lateral (select case
       when j = 1 then 'app_opened'
       when d.k = 0 and j = 2 then 'onboarding_start'
       when d.k = 0 and j = 3 then 'onboarding_first_action'
       when d.k = 0 and j = 4 then 'onboarding_done'
       when j = 5 then 'sim_session_start'
       when j = 6 then 'sim_session_end'
       when j = 7 and d.k in (1, 2) then 'stop_completed'
       when j = 8 and d.k = 3 then 'test_theory_done'
       when j = 9 and d.k = 3 then 'test_hazard_done'
       when j = 10 and d.k = 3 then 'test_reading_done'
       when j = 11 and d.k = 3 and d.n % 3 <> 0 then 'test_passed'
       when j = 12 and d.k = 2 then 'paywall_shown'
       when j = 13 and d.k = 2 and d.n % 4 = 0 then 'purchase_started'
       when j = 14 and d.k = 2 and d.n % 8 = 0 then 'purchase_completed'
       when j = 15 and d.k = 5 and d.n % 2 = 0 then 'trial_started'
       when j = 16 and d.k = 12 and d.n % 2 = 0 then 'trial_finished'
       when j = 17 and d.k = 14 and d.n % 2 = 0 then 'certificate_earned'
       when j = 18 and d.k = 4 then 'sim_perf'
       when j = 19 and d.n % 40 = 0 then 'pilot_feedback_opened'
       when j = 20 and d.k = 0 and d.n % 30 = 0 then 'pilot_joined'
       when j = 21 and d.k % 4 = 1 then 'ai_question'
       when j = 22 then 'lesson_completed'
       else (array['sim_decision', 'sim_mark', 'sim_hint', 'lesson_card_completed', 'sim_decision', 'sim_mark', 'game_finished',
                   'sim_scene_summary', 'sim_accident', 'lesson_card_completed'])[1 + (j + d.k) % 10] end as event) ev
where j <= d.per_day + (d.n % 7) - 3 or j <= 22;
-- The hourly counter the ingest keeps: the last two days.
insert into public.analytics_hourly (hour, events)
select h, 15000 from generate_series(date_trunc('hour', now()) - interval '47 hours', date_trunc('hour', now()) - interval '1 hour', interval '1 hour') h;

-- Past weekly pilot snapshots: 12 weeks of every group (counts copied from a plausible shape).
insert into public.pilot_report_snapshots (week, cohort_id, taken_at, via, counts)
select (date_trunc('week', now()) - w * interval '1 week')::date, c, now() - w * interval '1 week', 'database',
       jsonb_build_object('joined', 150, 'with_progress', 120, 'trial_started', 60, 'trial_finished', 30, 'lesson_any', 100,
                          'lessons_all', 20, 'test_passed', 15, 'certificate', 10, 'feedback', 300, 'rated', 200,
                          'survey_entry', 140, 'survey_exit', 60, 'survey_both', 50)
from generate_series(1, 12) w, (select loadtest.cid(c) as c from loadtest.sizes s, generate_series(1, s.cohorts) c union all select null) k;

set session_replication_role = origin;
-- With triggers off, 0051's launch queue table (launch_queue_places) did not follow the waitlist rows written above:
-- rebuild it, as the owner would after restoring data without triggers (docs/loadtest.md). Before 0051 there is none.
do $$ begin
  if to_regprocedure('public.launch_queue_rebuild()') is not null then perform public.launch_queue_rebuild(); end if;
end $$;

-- Limits that would stop the benchmark itself (it signs up and saves far faster than one person can). The real
-- values are kept in loadtest.saved_settings; run.mjs reports with these raised, and says so.
create table loadtest.saved_settings as select (select anon_hourly_limit from public.launch_settings where id) as anon_hourly_limit;
update public.launch_settings set anon_hourly_limit = 100000 where id;
