-- Trial Run: the expert Q&A board (expertQA flag, off; docs/expert-qa.md).
-- Runs after 0001 to 0035. It builds on 0002 (reports, has_contact_details' patterns), 0005 (moderation, the word filter,
-- sanctions, the audit log), 0010 (moderator alerts), 0021 (privacy: retention, download and delete my data) and 0026
-- (the verified provider directory: its accepted membership bodies and approved listings). With the flag off the app
-- calls nothing here.
--
-- What this adds
--   qa_settings        one row: rate limits and the default re-check period. The owner changes it with SQL.
--   qa_experts         people an admin has made experts after checking them by hand: profession (vet, trainer,
--                      behaviourist), the name shown, the register or membership number, an accepted membership body
--                      (trainers and behaviourists: directory_bodies, 0026), what staff checked (evidence), verified on,
--                      re-check by (at most 24 months later), status (active, suspended, revoked), the expert's own
--                      conflicts-of-interest declaration, and optionally their approved directory listing (one link).
--                      Nothing here looks anything up in a register: staff do that and write down what they saw.
--   qa_questions       questions from signed-in adults (18+ self-declared, as meet-ups): title, details, topic, puppy age
--                      band, health ('vet' when the health screen saw a symptom: answers show "not a diagnosis"). Every
--                      question waits for a moderator (pending) before anyone else sees it. Asked anonymously: nobody
--                      but moderators can tell who asked.
--   qa_answers         answers from active experts, public at once; moderators can hide them.
--   qa_votes           "Helpful" from signed-in people. No downvotes.
--   reports            two more columns (qa_question_id, qa_answer_id), kind 'qa' and reason 'harmful_advice': Q&A reports
--                      go in the same queue, with the same 24 hours, alerts and actions as every other report.
--   moderation_actions four more actions and the same two columns.
--
--   qa_health_screen() the emergency and health screen: the AI helper's rules (www/js/app/features/qa/screen.js, shared
--                      with worker/ask), as PostgreSQL patterns. An emergency is refused ('health_emergency'): the app
--                      says "phone your vet now" and nothing is posted.
--   qa_contact_details(), qa_personal_data(), qa_self_promotion()   what text may never hold
--   qa_me(), qa_confirm_adult(), qa_board(), qa_question(), qa_ask(), qa_my_questions(), qa_withdraw(), qa_vote(),
--   qa_report(), qa_expert_declare(), qa_answer_post(), qa_answer_delete()                       the app
--   admin_qa_queue(), admin_qa_decision(), admin_qa_answer_hide(), admin_qa_experts(), admin_qa_expert_grant(),
--   admin_qa_expert_recheck(), admin_qa_expert_status(), admin_qa_expert_link(), admin_qa_audit()  the admin console
--   admin_report_queue(), admin_report_action()   wrapped: the Q&A item beside a report, and 'hide_qa'
--   queue_moderator_alert()                       replaced: also 'qa' (a question waiting, a Q&A report)
--   retention item expert_qa (off until the owner sets a period), user_data_export / delete_user_data wrapped
--
-- No private messages: there is no table or function that lets one person send anything to another. Answers and
-- questions refuse contact details, "message me" and the like, and links (experts get one profile link: their approved
-- directory listing, set by an admin).
--
-- Security model: RLS on, no policies and no grants on the new tables; only the security definer functions below touch
-- them. The public key may read the board (qa_board, qa_question) and nothing else.


-- ---------------------------------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------------------------------
create table public.qa_settings (
  id                     boolean primary key default true check (id),
  questions_per_day      integer not null default 3  check (questions_per_day between 1 and 50),
  questions_per_week     integer not null default 10 check (questions_per_week between 1 and 200),
  pending_max            integer not null default 3  check (pending_max between 1 and 20),    -- waiting for a moderator at once
  answers_per_day        integer not null default 40 check (answers_per_day between 1 and 500),
  votes_per_day          integer not null default 200 check (votes_per_day between 1 and 2000),
  recheck_months_default integer not null default 12 check (recheck_months_default between 1 and 24),
  note                   text check (char_length(note) <= 500),   -- who changed what and when
  updated_at             timestamptz not null default now()
);
insert into public.qa_settings default values;
create trigger qa_settings_updated_at before update on public.qa_settings
  for each row execute function public.set_updated_at();

create or replace function public.qa_topics() returns text[] language sql immutable set search_path = '' as $$
  select array['house_training', 'sleep', 'feeding', 'chewing_biting', 'training', 'socialising', 'behaviour', 'health_care',
               'grooming', 'getting_ready', 'other']
$$;
create or replace function public.qa_age_bands() returns text[] language sql immutable set search_path = '' as $$
  select array['not_home', 'under_12w', '3_6m', '6_12m', 'over_1y']
$$;


-- ---------------------------------------------------------------------------------------------------
-- What text may hold
-- ---------------------------------------------------------------------------------------------------
-- The emergency and health screen. The SAME patterns as www/js/app/features/qa/screen.js (the AI helper's rules, which
-- worker/ask imports), with \b written \y; tests/expert-qa.js checks the two lists are identical, in order.
-- Returns 'emergency', 'vet' or 'ok'.
create or replace function public.qa_health_screen(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when exists (select 1 from unnest(array[
      -- health-screen:emergency:begin
    $re$\y(?:ate|eaten|swallowed|chewed|licked|got into|has had|had some)\y[^.?!]{0,60}\y(?:chocolate|cocoa|grapes?|raisins?|sultanas?|currants?|xylitol|sugar[- ]free|chewing gum|gum|onions?|garlic|macadamia|cooked bones?|ibuprofen|paracetamol|aspirin|naproxen|tablets?|pills?|medicines?|medication|rat poison|poison|slug pellets?|antifreeze|lil(?:y|ies)|batter(?:y|ies)|cannabis|vape|nicotine|cigarettes?|alcohol|wine|beer|bleach)\y$re$,
    $re$\y(?:chocolate|cocoa|grapes?|raisins?|sultanas?|currants?|xylitol|sugar[- ]free|chewing gum|gum|onions?|garlic|macadamia|cooked bones?|ibuprofen|paracetamol|aspirin|naproxen|tablets?|pills?|medicines?|medication|rat poison|poison|slug pellets?|antifreeze|lil(?:y|ies)|batter(?:y|ies)|cannabis|vape|nicotine|cigarettes?|alcohol|wine|beer|bleach)\y[^.?!]{0,40}\y(?:ate|eaten|swallowed|chewed)\y$re$,
    $re$\ypoisoned\y$re$,
    $re$\ycollaps(?:e|ed|ing)\y$re$,
    $re$\yunconscious\y|\yunresponsive\y|\ywon'?t wake\y$re$,
    $re$\y(?:not|isn'?t|stopped|struggling|trouble|difficulty|hard|can'?t|cannot)\y[^.?!]{0,15}\ybreath(?:e|ing)\y$re$,
    $re$\ychok(?:e|es|ed|ing)\y|\ygasping\y|\yblue (?:gums|tongue)\y$re$,
    $re$\ybloat(?:ed|ing)?\y|\y(?:swollen|hard|tight|distended)\y[^.?!]{0,12}\y(?:belly|stomach|tummy|abdomen)\y|\yretching\y|\ytrying to (?:be sick|vomit)\y$re$,
    $re$\yheat ?stroke\y|\yoverheat(?:ed|ing)\y|\y(?:left|locked) in (?:a|the) (?:hot )?car\y$re$,
    $re$\yseizures?\y|\yconvuls|\y(?:having|had|having a|had a) fits?\y|\yfitting\y$re$,
    $re$\yhit by a (?:car|van|bike|vehicle)\y|\yrun over\y|\yroad (?:accident|traffic accident)\y|\ycar accident\y$re$,
    $re$\ybleeding (?:heavily|a lot|badly)\y|\ywon'?t stop bleeding\y|\ycan'?t stand\y|\yparaly[sz]ed\y$re$
      -- health-screen:emergency:end
    ]) p where coalesce(t, '') ~* p) then 'emergency'
    when exists (select 1 from unnest(array[
      -- health-screen:vet:begin
    $re$\yvomit(?:s|ed|ing)?\y|\ybeing sick\y|\ythrow(?:s|ing|n)? up\y|\ythrew up\y$re$,
    $re$\ydiarrh?o?ea\y|\ydiarrhea\y|\yblood(?:y)? (?:in|poo|stool|urine)\y$re$,
    $re$\ylimp(?:s|ed|ing)?\y|\ylame\y$re$,
    $re$\ylethargic\y|\yno energy\y|\ynot eating\y|\yoff (?:his|her|its|their) food\y|\ywon'?t eat\y$re$,
    $re$\ycough(?:s|ed|ing)?\y|\ysneez(?:e|es|ing)\y$re$,
    $re$\yitch(?:y|ing)?\y|\yscratching (?:a lot|constantly)\y|\yrash\y|\yhair loss\y|\ybald patch$re$,
    $re$\ylump\y|\yswelling\y|\ydischarge\y|\ywound\y|\ycut (?:paw|pad)\y|\yinfection\y|\ysore\y$re$,
    $re$\yworms?\y|\yfleas?\y|\y(?:a|the) ticks?\y|\yticks? (?:on|in)\y$re$,
    $re$\ydose\y|\ydosage\y|\yhow much (?:medicine|medication)\y|\ypainkiller\y|\yantibiotic$re$
      -- health-screen:vet:end
    ]) p where coalesce(t, '') ~* p) then 'vet'
    else 'ok' end;
$$;

-- Contact details in Q&A text: phone numbers, email addresses, links (also bare web addresses such as
-- "example.co.uk"), a street address with a house number, "Flat 3", a full UK postcode. The same as 0002's
-- has_contact_details, without "my house", "my home" or "my garden" (every second puppy question has one), and with
-- bare web addresses. www/js/app/features/qa/rules.js has the same patterns, so the app can say so before sending.
create or replace function public.qa_contact_details(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(t, '') <> '' and (
       t ~ '(\+|\m0)[0-9]([ ().-]?[0-9]){8,}'
    or t ~ '\m\(?[2-9][0-9]{2}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\M'
    or t ~* '[^[:space:]@]+@[^[:space:]@]+\.[a-z]{2,}'
    or t ~* '(https?://|www\.)'
    or t ~* '\m[a-z0-9][a-z0-9-]*\.(com|co\.uk|org\.uk|uk|org|net|io|info|biz|de|wales|cymru|scot|ie|eu)\M'
    or t ~* '\m[0-9]{1,4}[a-z]?,?[[:space:]]+([a-z''-]+[[:space:]]+){0,2}(street|st|road|rd|avenue|ave|lane|ln|close|drive|dr|crescent|court|terrace|gardens|grove|mews|square|strasse|straße|gasse|allee|rue)\M'
    or t ~* '(straße|strasse|gasse|allee|weg)[[:space:]]*[0-9]{1,4}\M'
    or t ~* '\m(flat|apartment|apt|unit)[[:space:]]*[0-9]'
    or t ~* '\m[a-z]{1,2}[0-9][a-z0-9]?[[:space:]]*[0-9][abd-hjlnp-uw-z]{2}\M'
  );
$$;

-- Asking to be contacted, or giving away who you are: "message me", "DM me", "my number", "find me on", "@handle",
-- "my name is". Nobody can send private messages here, so nobody should ask for one.
create or replace function public.qa_personal_data(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(t, '') <> '' and (
       t ~* '\m(dm|pm|message|messages|text|call|ring|phone|email|e-mail|whatsapp|contact|inbox)[[:space:]]+(me|us)\M'
    or t ~* '\m(my|our)[[:space:]]+(number|phone|mobile|email|e-mail|insta|instagram|facebook|snapchat|tiktok|whatsapp|handle|username|surname)\M'
    or t ~* '\m(find|add|follow)[[:space:]]+(me|us)[[:space:]]+on\M'
    or t ~* '\m(private|direct)[[:space:]]+(message|messages|chat)\M'
    or t ~* '\m(get|be|keep)[[:space:]]+in[[:space:]]+touch\M'
    or t ~* '\mmy[[:space:]]+(full[[:space:]]+)?name[[:space:]]+is\M'
    or t ~* '(^|[[:space:](])@[a-z0-9_.]{2,}'
    or t ~* '\m(ruf|schreib)[[:space:]]+(mich|mir)\M|\mmeine[[:space:]]+(nummer|handynummer|e-mail)\M|\mmein[[:space:]]+name[[:space:]]+ist\M'
  );
$$;

-- An expert advertising their own business in an answer. Answers never carry links at all (qa_contact_details); this
-- catches the words. Their one allowed link is their approved directory listing, shown with their badge.
create or replace function public.qa_self_promotion(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(t, '') <> '' and (
       t ~* '\mbook[a-z]*[[:space:]]+(a[[:space:]]+[a-z]+[[:space:]]+)?(in[[:space:]]+)?with[[:space:]]+(me|us)\M'
    or t ~* '\m(visit|see|check[[:space:]]+out|try|join)[[:space:]]+(my|our)[[:space:]]+(website|site|page|shop|store|clinic|practice|business|company|classes|class|courses?|channel)\M'
    or t ~* '\m(discount|promo|promotion|voucher|referral)[[:space:]]+code\M'
    or t ~* '\m(my|our)[[:space:]]+(website|web[[:space:]]+site|online[[:space:]]+shop|youtube|channel)\M'
  );
$$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.qa_experts (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  profession      text not null check (profession in ('vet', 'trainer', 'behaviourist')),
  display_name    text not null check (char_length(btrim(display_name)) between 2 and 60 and not public.qa_contact_details(display_name)),
  register_number text not null check (char_length(btrim(register_number)) between 2 and 40),   -- staff only: RCVS or membership number
  body_id         uuid references public.directory_bodies (id),                                   -- trainers and behaviourists
  evidence        text not null check (char_length(btrim(evidence)) between 10 and 2000),          -- staff only: what was checked, where
  verified_at     date not null,
  recheck_by      date not null,
  status          text not null default 'active' check (status in ('active', 'suspended', 'revoked')),
  status_reason   text check (char_length(status_reason) <= 1000),                               -- staff only
  directory_ref   text check (directory_ref ~ '^D[A-Z0-9]{7}$'),                                 -- their approved listing (0026)
  conflicts_none  boolean,                                                                         -- null: not declared yet
  conflicts       text check (char_length(btrim(conflicts)) between 3 and 300 and not public.qa_contact_details(conflicts)),
  conflicts_at    timestamptz,
  granted_by      uuid,                                                                            -- an admin; no foreign key
  granted_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (recheck_by > verified_at and recheck_by <= verified_at + interval '24 months'),
  check ((profession = 'vet') = (body_id is null)),
  check (conflicts_none is null or (conflicts_none and conflicts is null) or (not conflicts_none and conflicts is not null))
);
create trigger qa_experts_updated_at before update on public.qa_experts
  for each row execute function public.set_updated_at();

create table public.qa_questions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 10 and 120),
  body            text not null check (char_length(btrim(body)) between 20 and 2000),
  topic           text not null check (topic = any (public.qa_topics())),
  age_band        text not null check (age_band = any (public.qa_age_bands())),
  health          text not null default 'none' check (health in ('none', 'vet')),
  status          text not null default 'pending' check (status in ('pending', 'published', 'rejected')),
  hidden          boolean not null default false,
  reject_category text check (reject_category in ('personal_data', 'urgent', 'not_a_question', 'duplicate', 'unsuitable', 'other')),
  review_reason   text check (char_length(review_reason) <= 1000),        -- staff only
  reviewed_at     timestamptz,
  reviewed_by     uuid,
  created_at      timestamptz not null default now(),
  published_at    timestamptz,
  check (not public.qa_contact_details(title) and not public.qa_contact_details(body)),
  check ((status = 'rejected') = (reject_category is not null)),
  check ((status = 'published') = (published_at is not null))
);
create index qa_questions_board_idx on public.qa_questions (published_at desc) where status = 'published' and not hidden;
create index qa_questions_pending_idx on public.qa_questions (created_at) where status = 'pending';
create index qa_questions_user_idx on public.qa_questions (user_id, created_at);

create table public.qa_answers (
  id            uuid primary key default gen_random_uuid(),
  question_id   uuid not null references public.qa_questions (id) on delete cascade,
  expert_id     uuid not null references auth.users (id) on delete cascade,
  body          text not null check (char_length(btrim(body)) between 20 and 3000 and not public.qa_contact_details(body)),
  hidden        boolean not null default false,
  hidden_reason text check (char_length(hidden_reason) <= 1000),          -- staff only
  hidden_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (question_id, expert_id)
);
create index qa_answers_expert_idx on public.qa_answers (expert_id, created_at);

create table public.qa_votes (
  answer_id  uuid not null references public.qa_answers (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);
create index qa_votes_user_idx on public.qa_votes (user_id, created_at);

-- Reports (0002, 0005): Q&A items go in the same queue.
alter table public.reports
  add column qa_question_id uuid references public.qa_questions (id) on delete set null,
  add column qa_answer_id   uuid references public.qa_answers (id) on delete set null;
create index reports_qa_question_idx on public.reports (qa_question_id) where qa_question_id is not null;
create index reports_qa_answer_idx on public.reports (qa_answer_id) where qa_answer_id is not null;
alter table public.reports drop constraint reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('meetup', 'person', 'qa'));
alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in (
  'unsafe', 'home_address', 'contact_details', 'under_18', 'harassment', 'dog_welfare', 'spam', 'other', 'harmful_advice'));

-- moderation_actions (0005, 0030): four more actions, and the Q&A item they were about.
alter table public.moderation_actions
  add column qa_question_id uuid references public.qa_questions (id) on delete set null,
  add column qa_answer_id   uuid references public.qa_answers (id) on delete set null;
alter table public.moderation_actions drop constraint moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'hide_meetup', 'unhide_meetup', 'warn', 'suspend', 'ban', 'lift', 'dismiss', 'concern_reviewed', 'concern_actioned',
  'filter_approved', 'filter_hidden', 'approve_meetup', 'reject_meetup', 'cancel_meetup',
  'approve_qa', 'reject_qa', 'hide_qa', 'unhide_qa'));


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- An expert who may answer now: active, not past the re-check date (UK date), and the declaration made.
create or replace function public.qa_expert_current(e public.qa_experts)
returns boolean
language sql
stable
set search_path = ''
as $$
  select e.user_id is not null and e.status = 'active' and e.recheck_by >= (now() at time zone 'Europe/London')::date;
$$;

-- The one link an expert may have: their directory listing's website, only while the listing is approved and in date.
create or replace function public.qa_expert_listing(p_ref text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_ref is null then null else (
    select jsonb_build_object('name', a.business_name, 'url', a.website, 'town', a.town)
    from public.directory_applications a
    where a.reference = p_ref and a.status = 'approved' and a.reverify_by >= (now() at time zone 'Europe/London')::date) end;
$$;

-- An expert as everyone sees them beside an answer: name, profession, "verified on", whether that is still in date,
-- their declaration and their one link. Never the register number, the evidence or the account.
create or replace function public.qa_expert_public(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', e.display_name, 'profession', e.profession, 'verified_on', e.verified_at,
    'current', public.qa_expert_current(e), 'conflicts_none', e.conflicts_none, 'conflicts', e.conflicts,
    'body', (select b.name from public.directory_bodies b where b.id = e.body_id),
    'listing', public.qa_expert_listing(e.directory_ref))
  from public.qa_experts e where e.user_id = p_uid;
$$;

-- The caller, if signed in, has confirmed 18+ and is not suspended or banned (0005's sanctions cover meet-ups and the board).
create or replace function public.qa_require_member()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.adult_confirmed) then raise exception 'adult_required'; end if;
  if public.community_sanctioned(uid) then raise exception 'qa_suspended'; end if;
  return uid;
end;
$$;

-- Checks free text the way every Q&A function does. Errors: contact_details, personal_data, self_promotion (answers),
-- objectionable (the word filter's block list, 0005).
create or replace function public.qa_check_text(t text, p_answer boolean default false)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.qa_contact_details(t) then raise exception 'contact_details'; end if;
  if public.qa_personal_data(t) then raise exception 'personal_data'; end if;
  if p_answer and public.qa_self_promotion(t) then raise exception 'self_promotion'; end if;
  if public.word_filter_blocks(t) then raise exception 'objectionable'; end if;
end;
$$;

-- A question can be seen by everyone when it is published and not hidden.
create or replace function public.qa_visible(q public.qa_questions)
returns boolean language sql stable set search_path = '' as $$ select q.status = 'published' and not q.hidden $$;

-- An answer shows when it is not hidden and its expert is not suspended or revoked (a lapsed re-check still shows,
-- with the date it was verified).
create or replace function public.qa_answer_shows(a public.qa_answers)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not a.hidden and exists (select 1 from public.qa_experts e where e.user_id = a.expert_id and e.status = 'active');
$$;

create or replace function public.qa_answer_json(a public.qa_answers, p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'body', a.body, 'created_at', a.created_at,
    'helpful', (select count(*) from public.qa_votes v where v.answer_id = a.id),
    'voted', p_uid is not null and exists (select 1 from public.qa_votes v where v.answer_id = a.id and v.user_id = p_uid),
    'mine', a.expert_id = p_uid,
    'expert', public.qa_expert_public(a.expert_id));
$$;


-- ---------------------------------------------------------------------------------------------------
-- The app: who I am, the 18+ step
-- ---------------------------------------------------------------------------------------------------
create or replace function public.qa_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e public.qa_experts%rowtype;
  s public.qa_settings%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into s from public.qa_settings;
  select * into e from public.qa_experts x where x.user_id = uid;
  return jsonb_build_object(
    'adult', exists (select 1 from public.profiles p where p.id = uid and p.adult_confirmed),
    'suspended', public.community_sanctioned(uid),
    'questions_per_day', s.questions_per_day, 'pending_max', s.pending_max,
    'pending', (select count(*) from public.qa_questions q where q.user_id = uid and q.status = 'pending'),
    'expert', case when e.user_id is null or e.status = 'revoked' then null else
      public.qa_expert_public(uid) || jsonb_build_object('status', e.status, 'recheck_by', e.recheck_by, 'conflicts_at', e.conflicts_at,
        'can_answer', public.qa_expert_current(e) and e.conflicts_none is not null and not public.community_sanctioned(uid)) end);
end;
$$;

-- "I am 18 or over", for someone with no profile yet or one without the tick. Keeps the rest of the profile.
create or replace function public.qa_confirm_adult()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into public.profiles (id, adult_confirmed) values (auth.uid(), true)
    on conflict (id) do update set adult_confirmed = true;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The board (the public key may read it)
-- ---------------------------------------------------------------------------------------------------
-- Published questions, newest first, 20 at a time (p_before: the published_at of the last one shown). p_topic: one of
-- qa_topics() or null; p_search: 2 to 60 characters, matched in the title and details. Never who asked.
create or replace function public.qa_board(p_topic text default null, p_search text default null, p_before timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  q text := nullif(btrim(regexp_replace(coalesce(p_search, ''), '\s+', ' ', 'g')), '');
  pat text;
  lst jsonb;
  n integer;
begin
  if p_topic is not null and not (p_topic = any (public.qa_topics())) then raise exception 'invalid_input'; end if;
  if q is not null and char_length(q) not between 2 and 60 then raise exception 'invalid_input'; end if;
  pat := case when q is null then null else '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  select coalesce(jsonb_agg(x.j order by x.published_at desc), '[]'::jsonb), count(*) into lst, n from (
    select q2.published_at, jsonb_build_object('id', q2.id, 'title', q2.title, 'excerpt', left(q2.body, 160), 'topic', q2.topic,
      'age_band', q2.age_band, 'health', q2.health, 'published_at', q2.published_at,
      'answers', (select count(*) from public.qa_answers a where a.question_id = q2.id and public.qa_answer_shows(a)),
      'professions', (select coalesce(jsonb_agg(distinct e.profession), '[]'::jsonb) from public.qa_answers a
                      join public.qa_experts e on e.user_id = a.expert_id where a.question_id = q2.id and public.qa_answer_shows(a))) as j
    from public.qa_questions q2
    where public.qa_visible(q2) and (p_topic is null or q2.topic = p_topic)
      and (pat is null or q2.title ilike pat or q2.body ilike pat)
      and (p_before is null or q2.published_at < p_before)
    order by q2.published_at desc limit 21) x;
  return jsonb_build_object('items', (select coalesce(jsonb_agg(e order by o), '[]'::jsonb) from jsonb_array_elements(lst) with ordinality t(e, o) where o <= 20),
                            'more', n > 20);
end;
$$;

-- One question with its answers. Others see it only when published and not hidden; the person who asked sees their own
-- at any stage (with its status). Errors: question_not_found.
create or replace function public.qa_question(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  q public.qa_questions%rowtype;
begin
  select * into q from public.qa_questions x where x.id = p_id;
  if not found or not (public.qa_visible(q) or q.user_id = uid) then raise exception 'question_not_found'; end if;
  return jsonb_build_object('id', q.id, 'title', q.title, 'body', q.body, 'topic', q.topic, 'age_band', q.age_band,
    'health', q.health, 'published_at', q.published_at, 'mine', q.user_id = uid,
    'status', case when q.user_id = uid then case when q.hidden then 'hidden' else q.status end end,
    'reject_category', case when q.user_id = uid then q.reject_category end,
    'answers', (select coalesce(jsonb_agg(public.qa_answer_json(a, uid) order by
                  (select count(*) from public.qa_votes v where v.answer_id = a.id) desc, a.created_at), '[]'::jsonb)
                from public.qa_answers a where a.question_id = q.id and public.qa_answer_shows(a)),
    'answered_by_me', uid is not null and exists (select 1 from public.qa_answers a where a.question_id = q.id and a.expert_id = uid));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Asking
-- ---------------------------------------------------------------------------------------------------
-- Ask a question. It waits for a moderator before anyone else sees it (and the moderator gets an alert). Returns its id.
-- p_health_ack: the person ticked "I understand answers are not a diagnosis" (needed when the screen says 'vet').
-- Errors, in order: not_signed_in, adult_required, qa_suspended, invalid_input, contact_details, personal_data,
-- objectionable, health_emergency, health_ack_required, too_many_pending, too_many_questions.
create or replace function public.qa_ask(p_title text, p_body text, p_topic text, p_age_band text, p_health_ack boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.qa_require_member();
  s public.qa_settings%rowtype;
  title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  body text := btrim(coalesce(p_body, ''));
  screen text;
  qid uuid;
begin
  select * into s from public.qa_settings;
  if char_length(title) not between 10 and 120 or char_length(body) not between 20 and 2000
     or p_topic is null or not (p_topic = any (public.qa_topics())) or p_age_band is null or not (p_age_band = any (public.qa_age_bands())) then
    raise exception 'invalid_input';
  end if;
  perform public.qa_check_text(title);
  perform public.qa_check_text(body);
  screen := public.qa_health_screen(title || ' ' || body);
  if screen = 'emergency' then raise exception 'health_emergency'; end if;
  if screen = 'vet' and p_health_ack is not true then raise exception 'health_ack_required'; end if;
  perform pg_advisory_xact_lock(hashtext('qa_ask:' || uid::text));
  if (select count(*) from public.qa_questions q where q.user_id = uid and q.status = 'pending') >= s.pending_max then
    raise exception 'too_many_pending';
  end if;
  if (select count(*) from public.qa_questions q where q.user_id = uid and q.created_at > now() - interval '1 day') >= s.questions_per_day
     or (select count(*) from public.qa_questions q where q.user_id = uid and q.created_at > now() - interval '7 days') >= s.questions_per_week then
    raise exception 'too_many_questions';
  end if;
  insert into public.qa_questions (user_id, title, body, topic, age_band, health)
    values (uid, title, body, p_topic, p_age_band, case when screen = 'vet' then 'vet' else 'none' end)
    returning id into qid;
  perform public.queue_moderator_alert('qa', qid::text);
  return qid;
end;
$$;

-- My questions, newest first, with where each stands: pending (waiting for a moderator), published, hidden, rejected
-- (with the kind of reason, never the moderator's note).
create or replace function public.qa_my_questions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'topic', q.topic, 'age_band', q.age_band,
      'status', case when q.hidden then 'hidden' else q.status end, 'reject_category', q.reject_category,
      'created_at', q.created_at, 'published_at', q.published_at,
      'answers', (select count(*) from public.qa_answers a where a.question_id = q.id and public.qa_answer_shows(a))) order by q.created_at desc), '[]'::jsonb)
    from public.qa_questions q where q.user_id = uid);
end;
$$;

-- Delete my own question (and its answers). Not while a report about it, or one of its answers, is open: a moderator
-- finishes first. Errors: not_signed_in, question_not_found, under_review.
create or replace function public.qa_withdraw(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.qa_questions q where q.id = p_id and q.user_id = uid) then raise exception 'question_not_found'; end if;
  if exists (select 1 from public.reports r where r.status = 'open'
             and (r.qa_question_id = p_id or r.qa_answer_id in (select a.id from public.qa_answers a where a.question_id = p_id))) then
    raise exception 'under_review';
  end if;
  delete from public.qa_questions q where q.id = p_id and q.user_id = uid;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Helpful votes and reports
-- ---------------------------------------------------------------------------------------------------
-- "Helpful" on (p_helpful true) or off (false). No downvotes. Returns { helpful, voted }.
-- Errors: not_signed_in, adult_required, qa_suspended, answer_not_found, own_answer, too_many_votes.
create or replace function public.qa_vote(p_answer uuid, p_helpful boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.qa_require_member();
  a public.qa_answers%rowtype;
begin
  select * into a from public.qa_answers x where x.id = p_answer;
  if not found or not public.qa_answer_shows(a)
     or not exists (select 1 from public.qa_questions q where q.id = a.question_id and public.qa_visible(q)) then
    raise exception 'answer_not_found';
  end if;
  if a.expert_id = uid then raise exception 'own_answer'; end if;
  if p_helpful is true then
    if not exists (select 1 from public.qa_votes v where v.answer_id = p_answer and v.user_id = uid)
       and (select count(*) from public.qa_votes v where v.user_id = uid and v.created_at > now() - interval '1 day')
           >= (select s.votes_per_day from public.qa_settings s) then
      raise exception 'too_many_votes';
    end if;
    insert into public.qa_votes (answer_id, user_id) values (p_answer, uid) on conflict do nothing;
  else
    delete from public.qa_votes v where v.answer_id = p_answer and v.user_id = uid;
  end if;
  return jsonb_build_object('helpful', (select count(*) from public.qa_votes v where v.answer_id = p_answer),
                            'voted', exists (select 1 from public.qa_votes v where v.answer_id = p_answer and v.user_id = uid));
end;
$$;

-- Report a question (p_answer null) or an answer. Into the same queue as every report (0005), kind 'qa', about the
-- person who wrote it; the moderator gets an alert. Anyone signed in may report, even while suspended (reporting is a
-- safety route). Errors: not_signed_in, question_not_found, answer_not_found, invalid_input, too_many_reports (0002).
create or replace function public.qa_report(p_question uuid, p_answer uuid, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  q public.qa_questions%rowtype;
  a public.qa_answers%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_reason is null or p_reason not in ('unsafe', 'home_address', 'contact_details', 'under_18', 'harassment', 'dog_welfare', 'spam', 'other', 'harmful_advice') then
    raise exception 'invalid_input';
  end if;
  select * into q from public.qa_questions x where x.id = p_question;
  if not found or not (public.qa_visible(q) or q.user_id = uid) then raise exception 'question_not_found'; end if;
  if p_answer is not null then
    select * into a from public.qa_answers x where x.id = p_answer and x.question_id = q.id;
    if not found or not public.qa_answer_shows(a) then raise exception 'answer_not_found'; end if;
  end if;
  insert into public.reports (reporter_id, reported_user_id, reason, note, kind, qa_question_id, qa_answer_id)
    values (uid, case when p_answer is not null then a.expert_id else q.user_id end, p_reason,
            left(nullif(btrim(coalesce(p_note, '')), ''), 500), 'qa', q.id, p_answer);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Experts: the declaration, answering
-- ---------------------------------------------------------------------------------------------------
-- The expert's conflicts of interest: none (p_none true), or what they are (paid work for a food brand, a business they
-- own...; 3 to 300 characters, no contact details). Shown with every answer. Needed before a first answer.
-- Errors: not_signed_in, not_expert, invalid_input, contact_details, personal_data, objectionable.
create or replace function public.qa_expert_declare(p_none boolean, p_conflicts text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c text := nullif(btrim(regexp_replace(coalesce(p_conflicts, ''), '\s+', ' ', 'g')), '');
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.qa_experts e where e.user_id = uid and e.status <> 'revoked') then raise exception 'not_expert'; end if;
  if p_none is null or (p_none and c is not null) or (not p_none and (c is null or char_length(c) not between 3 and 300)) then
    raise exception 'invalid_input';
  end if;
  if c is not null then perform public.qa_check_text(c, true); end if;
  update public.qa_experts e set conflicts_none = p_none, conflicts = case when p_none then null else c end, conflicts_at = now()
    where e.user_id = uid;
  return public.qa_me();
end;
$$;

-- An expert answers a published question: public at once, moderators can hide it. One answer per expert per question.
-- Errors: not_signed_in, adult_required, qa_suspended, not_expert, expert_lapsed, conflicts_required,
-- question_not_found, own_question, already_answered, invalid_input, contact_details, personal_data, self_promotion,
-- objectionable, too_many_answers.
create or replace function public.qa_answer_post(p_question uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.qa_require_member();
  e public.qa_experts%rowtype;
  q public.qa_questions%rowtype;
  body text := btrim(coalesce(p_body, ''));
  aid uuid;
begin
  select * into e from public.qa_experts x where x.user_id = uid;
  if not found or e.status <> 'active' then raise exception 'not_expert'; end if;
  if not public.qa_expert_current(e) then raise exception 'expert_lapsed'; end if;
  if e.conflicts_none is null then raise exception 'conflicts_required'; end if;
  select * into q from public.qa_questions x where x.id = p_question;
  if not found or not public.qa_visible(q) then raise exception 'question_not_found'; end if;
  if q.user_id = uid then raise exception 'own_question'; end if;
  if exists (select 1 from public.qa_answers a where a.question_id = q.id and a.expert_id = uid) then raise exception 'already_answered'; end if;
  if char_length(body) not between 20 and 3000 then raise exception 'invalid_input'; end if;
  perform public.qa_check_text(body, true);
  if (select count(*) from public.qa_answers a where a.expert_id = uid and a.created_at > now() - interval '1 day')
     >= (select s.answers_per_day from public.qa_settings s) then
    raise exception 'too_many_answers';
  end if;
  insert into public.qa_answers (question_id, expert_id, body) values (q.id, uid, body) returning id into aid;
  return aid;
end;
$$;

-- An expert deletes their own answer (not while a report about it is open). Errors: not_signed_in, answer_not_found,
-- under_review.
create or replace function public.qa_answer_delete(p_answer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.qa_answers a where a.id = p_answer and a.expert_id = auth.uid()) then raise exception 'answer_not_found'; end if;
  if exists (select 1 from public.reports r where r.qa_answer_id = p_answer and r.status = 'open') then raise exception 'under_review'; end if;
  delete from public.qa_answers a where a.id = p_answer and a.expert_id = auth.uid();
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Moderator alerts (0010): also 'qa'. The email counts it in the total; the per-kind lines are unchanged.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.queue_moderator_alert(p_kind text, p_ref text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  waiting uuid;
begin
  if p_kind is null or p_kind not in ('meetup', 'person', 'concern', 'ai_answer', 'qa') then return; end if;
  select s.id into waiting from public.scheduled_sends s
    where s.template = 'moderator_alert' and s.status = 'pending' order by s.created_at limit 1 for update;
  if waiting is not null then
    update public.scheduled_sends s
      set vars = s.vars || jsonb_build_object('count', (coalesce((s.vars->>'count')::integer, 1) + 1)::text,
                                              p_kind, (coalesce((s.vars->>p_kind)::integer, 0) + 1)::text)
      where s.id = waiting;
    return;
  end if;
  if (select count(*) from public.scheduled_sends s where s.template = 'moderator_alert' and s.created_at > now() - interval '1 hour') >= 20 then
    return;
  end if;
  insert into public.scheduled_sends (template, ref, vars, dedupe_key, expires_at)
    values ('moderator_alert', left(p_ref, 64), jsonb_build_object('count', '1', p_kind, '1'),
            'moderator_alert:' || p_kind || ':' || left(p_ref, 64), now() + interval '1 day')
    on conflict (dedupe_key) do nothing;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console: the Q&A tab
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_qa_answer_json(a public.qa_answers)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'body', a.body, 'created_at', a.created_at, 'hidden', a.hidden, 'hidden_reason', a.hidden_reason,
    'helpful', (select count(*) from public.qa_votes v where v.answer_id = a.id),
    'open_reports', (select count(*) from public.reports r where r.qa_answer_id = a.id and r.status = 'open'),
    'report_reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from public.reports r where r.qa_answer_id = a.id and r.status = 'open'),
    'oldest_open_report_at', (select min(r.created_at) from public.reports r where r.qa_answer_id = a.id and r.status = 'open'),
    'filter', public.word_filter_hits(a.body),
    'expert', public.qa_expert_public(a.expert_id) || jsonb_build_object('id', a.expert_id,
      'status', (select e.status from public.qa_experts e where e.user_id = a.expert_id)));
$$;

create or replace function public.admin_qa_json(q public.qa_questions)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', q.id, 'title', q.title, 'body', q.body, 'topic', q.topic, 'age_band', q.age_band, 'health', q.health,
    'status', q.status, 'hidden', q.hidden, 'reject_category', q.reject_category, 'review_reason', q.review_reason,
    'reviewed_at', q.reviewed_at, 'created_at', q.created_at, 'published_at', q.published_at,
    'screen', public.qa_health_screen(q.title || ' ' || q.body),
    'filter', jsonb_build_object('title', public.word_filter_hits(q.title), 'body', public.word_filter_hits(q.body)),
    'open_reports', (select count(*) from public.reports r where r.qa_question_id = q.id and r.qa_answer_id is null and r.status = 'open'),
    'report_reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from public.reports r
                       where r.qa_question_id = q.id and r.qa_answer_id is null and r.status = 'open'),
    'oldest_open_report_at', (select min(r.created_at) from public.reports r where r.qa_question_id = q.id and r.status = 'open'),
    'asker', public.admin_person_context(q.user_id) || jsonb_build_object(
      'questions_30_days', (select count(*) from public.qa_questions x where x.user_id = q.user_id and x.created_at > now() - interval '30 days'),
      'rejected_30_days', (select count(*) from public.qa_questions x where x.user_id = q.user_id and x.status = 'rejected'
                           and x.created_at > now() - interval '30 days')),
    'answers', (select coalesce(jsonb_agg(public.admin_qa_answer_json(a) order by a.created_at), '[]'::jsonb)
                from public.qa_answers a where a.question_id = q.id));
$$;

-- p_view: 'pending' (waiting for a moderator, oldest first), 'reported' (an open report on the question or one of its
-- answers, oldest report first), 'published' (newest first, 100), 'hidden' or 'rejected' (the last 30 days, newest first).
create or replace function public.admin_qa_queue(p_view text default 'pending')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  if p_view is null or p_view not in ('pending', 'reported', 'published', 'hidden', 'rejected') then raise exception 'invalid_input'; end if;
  return (select coalesce(jsonb_agg(x.j order by x.k), '[]'::jsonb) from (
    select public.admin_qa_json(q) as j,
      case p_view when 'pending' then extract(epoch from q.created_at)
                  when 'reported' then extract(epoch from (select min(r.created_at) from public.reports r where r.qa_question_id = q.id and r.status = 'open'))
                  when 'published' then -extract(epoch from q.published_at)
                  else -extract(epoch from coalesce(q.reviewed_at, q.created_at)) end as k
    from public.qa_questions q
    where case p_view
      when 'pending' then q.status = 'pending'
      when 'reported' then exists (select 1 from public.reports r where r.qa_question_id = q.id and r.status = 'open')
      when 'published' then q.status = 'published' and not q.hidden
      when 'hidden' then q.hidden and coalesce(q.reviewed_at, q.created_at) > now() - interval '30 days'
      else q.status = 'rejected' and q.reviewed_at > now() - interval '30 days' end
    order by 2 limit 100) x);
end;
$$;

-- p_decision: 'approve' or 'reject' (a pending question; reject needs p_category, which the asker sees), 'hide' or
-- 'unhide' (a published question). Every decision needs a reason (staff only) and goes in moderation_actions and the
-- audit log. Errors: not_signed_in, not_admin, reason_required, invalid_input, question_not_found, already_closed.
create or replace function public.admin_qa_decision(p_question uuid, p_decision text, p_reason text, p_category text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.qa_questions%rowtype;
begin
  perform public.require_admin('moderator', p_reason);
  if p_decision is null or p_decision not in ('approve', 'reject', 'hide', 'unhide')
     or (p_decision = 'reject' and (p_category is null or p_category not in ('personal_data', 'urgent', 'not_a_question', 'duplicate', 'unsuitable', 'other'))) then
    raise exception 'invalid_input';
  end if;
  select * into q from public.qa_questions x where x.id = p_question for update;
  if not found then raise exception 'question_not_found'; end if;
  if (p_decision in ('approve', 'reject') and q.status <> 'pending') or (p_decision in ('hide', 'unhide') and q.status <> 'published') then
    raise exception 'already_closed';
  end if;
  if p_decision = 'approve' then
    update public.qa_questions x set status = 'published', published_at = now(), reviewed_at = now(), reviewed_by = auth.uid(),
      review_reason = btrim(p_reason) where x.id = q.id;
  elsif p_decision = 'reject' then
    update public.qa_questions x set status = 'rejected', reject_category = p_category, reviewed_at = now(), reviewed_by = auth.uid(),
      review_reason = btrim(p_reason) where x.id = q.id;
  else
    update public.qa_questions x set hidden = (p_decision = 'hide'), reviewed_at = now(), reviewed_by = auth.uid(),
      review_reason = btrim(p_reason) where x.id = q.id;
  end if;
  insert into public.moderation_actions (action, qa_question_id, target_user_id, reason, actor_id)
    values (p_decision || '_qa', q.id, q.user_id, btrim(p_reason), auth.uid());
  perform public.admin_log('qa_question_' || case p_decision when 'approve' then 'approved' when 'reject' then 'rejected'
                             when 'hide' then 'hidden' else 'unhidden' end,
                           'qa_question', q.id::text, p_reason, jsonb_build_object('category', p_category, 'title', left(q.title, 120)));
end;
$$;

-- Hide (or show again) an answer. Errors: not_admin, reason_required, invalid_input, answer_not_found.
create or replace function public.admin_qa_answer_hide(p_answer uuid, p_hidden boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.qa_answers%rowtype;
begin
  perform public.require_admin('moderator', p_reason);
  if p_hidden is null then raise exception 'invalid_input'; end if;
  select * into a from public.qa_answers x where x.id = p_answer for update;
  if not found then raise exception 'answer_not_found'; end if;
  update public.qa_answers x set hidden = p_hidden, hidden_reason = case when p_hidden then btrim(p_reason) end,
    hidden_at = case when p_hidden then now() end where x.id = p_answer;
  insert into public.moderation_actions (action, qa_question_id, qa_answer_id, target_user_id, reason, actor_id)
    values (case when p_hidden then 'hide_qa' else 'unhide_qa' end, a.question_id, a.id, a.expert_id, btrim(p_reason), auth.uid());
  perform public.admin_log(case when p_hidden then 'qa_answer_hidden' else 'qa_answer_unhidden' end, 'qa_answer', a.id::text, p_reason,
                           jsonb_build_object('question', a.question_id));
end;
$$;

-- Experts, for admins: everything staff recorded, with where each stands ('active', 'due' within 30 days, 'lapsed'
-- past the re-check date, 'suspended', 'revoked'), their answers and the reports about them.
create or replace function public.admin_qa_experts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
begin
  perform public.require_admin('admin');
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.user_id, 'email', (select u.email from auth.users u where u.id = e.user_id), 'name', e.display_name,
      'profession', e.profession, 'register_number', e.register_number, 'body_id', e.body_id,
      'body', (select b.name from public.directory_bodies b where b.id = e.body_id),
      'body_active', (select b.active from public.directory_bodies b where b.id = e.body_id),
      'evidence', e.evidence, 'verified_at', e.verified_at, 'recheck_by', e.recheck_by, 'status', e.status, 'status_reason', e.status_reason,
      'state', case when e.status <> 'active' then e.status when e.recheck_by < today then 'lapsed'
                    when e.recheck_by <= today + 30 then 'due' else 'active' end,
      'directory_ref', e.directory_ref, 'listing', public.qa_expert_listing(e.directory_ref),
      'conflicts_none', e.conflicts_none, 'conflicts', e.conflicts, 'conflicts_at', e.conflicts_at, 'granted_at', e.granted_at,
      'answers', (select count(*) from public.qa_answers a where a.expert_id = e.user_id),
      'answers_hidden', (select count(*) from public.qa_answers a where a.expert_id = e.user_id and a.hidden),
      'open_reports', (select count(*) from public.reports r where r.reported_user_id = e.user_id and r.kind = 'qa' and r.status = 'open'),
      'suspended', public.community_sanctioned(e.user_id)) order by e.recheck_by, e.display_name), '[]'::jsonb)
    from public.qa_experts e);
end;
$$;

-- Checks shared by granting and re-checking: the body (trainers and behaviourists, an active accepted body from the
-- directory's list for that type), the dates (verified on: today or earlier; re-check by: after it, at most 24 months).
create or replace function public.qa_expert_dates(p_verified date, p_recheck date)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
  v date := coalesce(p_verified, today);
  r date := coalesce(p_recheck, (coalesce(p_verified, today) + make_interval(months => (select s.recheck_months_default from public.qa_settings s)))::date);
begin
  if v > today or v < today - 90 or r <= today or r > (v + interval '24 months')::date then raise exception 'invalid_input'; end if;
  return r;
end;
$$;

-- Make someone an expert (admins), after checking them by hand: p_email is their Trial Run account. p_evidence says what
-- was checked, where and when ("RCVS register, number ..., name and practice town match, checked 2026-12-01"). Granting
-- a revoked expert again replaces the old record. Errors: not_admin, reason_required, invalid_input, user_not_found,
-- already_expert, body_not_accepted, listing_not_found, contact_details, personal_data, objectionable.
create or replace function public.admin_qa_expert_grant(p_email text, p_profession text, p_display_name text, p_register_number text,
                                                        p_body uuid, p_evidence text, p_verified_on date, p_recheck_by date,
                                                        p_directory_ref text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  nm text := btrim(regexp_replace(coalesce(p_display_name, ''), '\s+', ' ', 'g'));
  ref text := nullif(upper(btrim(coalesce(p_directory_ref, ''))), '');
  r date;
begin
  perform public.require_admin('admin', p_reason);
  if p_profession is null or p_profession not in ('vet', 'trainer', 'behaviourist') or char_length(nm) not between 2 and 60
     or char_length(btrim(coalesce(p_register_number, ''))) not between 2 and 40 or char_length(btrim(coalesce(p_evidence, ''))) not between 10 and 2000
     or (p_profession = 'vet' and p_body is not null) or (p_profession <> 'vet' and p_body is null) then
    raise exception 'invalid_input';
  end if;
  r := public.qa_expert_dates(p_verified_on, p_recheck_by);
  select u.id into uid from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if uid is null then raise exception 'user_not_found'; end if;
  if exists (select 1 from public.qa_experts e where e.user_id = uid and e.status <> 'revoked') then raise exception 'already_expert'; end if;
  if p_body is not null and not exists (select 1 from public.directory_bodies b where b.id = p_body and b.active and p_profession = any (b.types)) then
    raise exception 'body_not_accepted';
  end if;
  if ref is not null and public.qa_expert_listing(ref) is null then raise exception 'listing_not_found'; end if;
  perform public.qa_check_text(nm);
  delete from public.qa_experts e where e.user_id = uid;
  insert into public.qa_experts (user_id, profession, display_name, register_number, body_id, evidence, verified_at, recheck_by,
                                 directory_ref, granted_by)
    values (uid, p_profession, nm, btrim(p_register_number), p_body, btrim(p_evidence), coalesce(p_verified_on, (now() at time zone 'Europe/London')::date), r,
            ref, auth.uid());
  perform public.admin_log('qa_expert_granted', 'qa_expert', uid::text, p_reason,
    jsonb_build_object('profession', p_profession, 'name', nm, 'body', p_body, 'verified_on', coalesce(p_verified_on, (now() at time zone 'Europe/London')::date),
                       'recheck_by', r, 'directory_ref', ref, 'evidence', left(btrim(p_evidence), 2000)));
  return uid;
end;
$$;

-- Checked again: new evidence, "verified on" today (or the date given), a new re-check date. Only an active expert
-- (lapsed included). Errors: not_admin, reason_required, invalid_input, expert_not_found, body_not_accepted.
create or replace function public.admin_qa_expert_recheck(p_user uuid, p_evidence text, p_verified_on date, p_recheck_by date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.qa_experts%rowtype;
  r date;
begin
  perform public.require_admin('admin', p_reason);
  if char_length(btrim(coalesce(p_evidence, ''))) not between 10 and 2000 then raise exception 'invalid_input'; end if;
  r := public.qa_expert_dates(p_verified_on, p_recheck_by);
  select * into e from public.qa_experts x where x.user_id = p_user for update;
  if not found or e.status <> 'active' then raise exception 'expert_not_found'; end if;
  if e.body_id is not null and not exists (select 1 from public.directory_bodies b where b.id = e.body_id and b.active and e.profession = any (b.types)) then
    raise exception 'body_not_accepted';
  end if;
  update public.qa_experts x set evidence = btrim(p_evidence), verified_at = coalesce(p_verified_on, (now() at time zone 'Europe/London')::date),
    recheck_by = r where x.user_id = p_user;
  perform public.admin_log('qa_expert_rechecked', 'qa_expert', p_user::text, p_reason,
    jsonb_build_object('verified_on', coalesce(p_verified_on, (now() at time zone 'Europe/London')::date), 'recheck_by', r, 'evidence', left(btrim(p_evidence), 2000)));
end;
$$;

-- Suspend (answers hidden from the board while suspended), reinstate ('active') or revoke (p_confirm 'REVOKE': the role
-- ends; their answers stay hidden; granting again starts a new record). Errors: not_admin, reason_required,
-- invalid_input, confirm_required, expert_not_found.
create or replace function public.admin_qa_expert_status(p_user uuid, p_status text, p_reason text, p_confirm text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.qa_experts%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if p_status is null or p_status not in ('active', 'suspended', 'revoked') then raise exception 'invalid_input'; end if;
  if p_status = 'revoked' and coalesce(p_confirm, '') <> 'REVOKE' then raise exception 'confirm_required'; end if;
  select * into e from public.qa_experts x where x.user_id = p_user for update;
  if not found or e.status = 'revoked' then raise exception 'expert_not_found'; end if;
  update public.qa_experts x set status = p_status, status_reason = btrim(p_reason) where x.user_id = p_user;
  perform public.admin_log('qa_expert_' || case p_status when 'active' then 'reinstated' else p_status end, 'qa_expert', p_user::text, p_reason,
                           jsonb_build_object('from', e.status));
end;
$$;

-- Set or clear the expert's one profile link: their directory listing's reference (approved and in date).
-- Errors: not_admin, reason_required, expert_not_found, listing_not_found.
create or replace function public.admin_qa_expert_link(p_user uuid, p_directory_ref text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ref text := nullif(upper(btrim(coalesce(p_directory_ref, ''))), '');
begin
  perform public.require_admin('admin', p_reason);
  if not exists (select 1 from public.qa_experts e where e.user_id = p_user and e.status <> 'revoked') then raise exception 'expert_not_found'; end if;
  if ref is not null and (ref !~ '^D[A-Z0-9]{7}$' or public.qa_expert_listing(ref) is null) then raise exception 'listing_not_found'; end if;
  update public.qa_experts e set directory_ref = ref where e.user_id = p_user;
  perform public.admin_log('qa_expert_link', 'qa_expert', p_user::text, p_reason, jsonb_build_object('directory_ref', ref));
end;
$$;

-- The audit log's Q&A lines (admins): questions, answers and experts.
create or replace function public.admin_qa_audit(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]'::jsonb) from (
    select a.id, a.actor_email, a.actor_role, a.action, a.target_type, a.target_id, a.reason, a.created_at
    from public.admin_audit a where a.target_type in ('qa_question', 'qa_answer', 'qa_expert')
       or (a.target_type = 'report' and a.action = 'report_hidden_qa')
    order by a.id desc limit greatest(1, least(coalesce(p_limit, 100), 500))) x);
end;
$$;

-- Reports (0005): the queue shows the Q&A item beside a Q&A report...
create or replace function public.qa_report_context(p_report uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'question', (select jsonb_build_object('id', q.id, 'title', q.title, 'body', left(q.body, 600), 'status', q.status, 'hidden', q.hidden, 'health', q.health)
                 from public.qa_questions q where q.id = r.qa_question_id),
    'answer', (select jsonb_build_object('id', a.id, 'body', a.body, 'hidden', a.hidden, 'expert', public.qa_expert_public(a.expert_id))
               from public.qa_answers a where a.id = r.qa_answer_id))
  from public.reports r where r.id = p_report;
$$;

alter function public.admin_report_queue(text, integer) rename to admin_report_queue_before_qa;
revoke execute on function public.admin_report_queue_before_qa(text, integer) from public, anon, authenticated;
create or replace function public.admin_report_queue(p_status text default 'open', p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  base jsonb := public.admin_report_queue_before_qa(p_status, p_limit);   -- checks the moderator role
begin
  return (select coalesce(jsonb_agg(case when r.kind = 'qa' then x.e || jsonb_build_object('qa', public.qa_report_context(r.id)) else x.e end
                                    order by x.o), '[]'::jsonb)
          from jsonb_array_elements(base) with ordinality x(e, o)
          left join public.reports r on r.id = (x.e ->> 'id')::uuid);
end;
$$;

-- ...and 'hide_qa' hides the answer (or the question) a report is about and closes the report as hidden.
alter function public.admin_report_action(uuid, text, text, integer, text) rename to admin_report_action_before_qa;
revoke execute on function public.admin_report_action_before_qa(uuid, text, text, integer, text) from public, anon, authenticated;
create or replace function public.admin_report_action(p_report uuid, p_action text, p_reason text, p_days integer default null, p_confirm text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reports%rowtype;
begin
  if p_action is distinct from 'hide_qa' then
    perform public.admin_report_action_before_qa(p_report, p_action, p_reason, p_days, p_confirm);
    return;
  end if;
  perform public.require_admin('moderator', p_reason);
  select * into r from public.reports x where x.id = p_report for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'open' then raise exception 'already_closed'; end if;
  if r.qa_answer_id is not null then
    perform public.admin_qa_answer_hide(r.qa_answer_id, true, p_reason);
  elsif r.qa_question_id is not null then
    if exists (select 1 from public.qa_questions q where q.id = r.qa_question_id and q.status = 'published' and not q.hidden) then
      perform public.admin_qa_decision(r.qa_question_id, 'hide', p_reason);
    end if;
  else
    raise exception 'question_not_found';
  end if;
  update public.reports x set status = 'actioned', resolution = 'hidden', resolved_at = now(), resolved_by = auth.uid() where x.id = p_report;
  perform public.admin_log('report_hidden_qa', 'report', p_report::text, p_reason, jsonb_build_object('question', r.qa_question_id, 'answer', r.qa_answer_id));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention (off until the owner sets a period: legal-review list P101)
-- ---------------------------------------------------------------------------------------------------
insert into public.retention_settings (item, what) values
  ('expert_qa', 'Expert Q&A questions with their answers and helpful votes, counted from the last answer (or from when a moderator decided, for questions never published). Not those waiting for a moderator or with an open report. Suggested: an owner and lawyer decision (legal-review list).');

alter function public.retention_targets() rename to retention_targets_before_qa;
revoke execute on function public.retention_targets_before_qa() from public, anon, authenticated;
create or replace function public.retention_targets()
returns table (item text, tbl text, pred text)
language sql
immutable
set search_path = ''
as $$
  select * from public.retention_targets_before_qa()
  union all values ('expert_qa', 'public.qa_questions',
    't.status <> ''pending'' and greatest(coalesce(t.reviewed_at, t.created_at), coalesce((select max(a.created_at) from public.qa_answers a where a.question_id = t.id), t.created_at)) < $1'
    || ' and not exists (select 1 from public.reports r where r.status = ''open'' and (r.qa_question_id = t.id or r.qa_answer_id in (select a.id from public.qa_answers a where a.question_id = t.id)))');
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download and delete my data
-- ---------------------------------------------------------------------------------------------------
create or replace function public.qa_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('title', q.title, 'body', q.body, 'topic', q.topic, 'age_band', q.age_band,
                    'health', q.health, 'status', q.status, 'hidden', q.hidden, 'reject_category', q.reject_category,
                    'created_at', q.created_at, 'published_at', q.published_at) order by q.created_at), '[]'::jsonb)
                  from public.qa_questions q where q.user_id = p_uid),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('question', q.title, 'body', a.body, 'hidden', a.hidden, 'created_at', a.created_at,
                  'helpful', (select count(*) from public.qa_votes v where v.answer_id = a.id)) order by a.created_at), '[]'::jsonb)
                from public.qa_answers a join public.qa_questions q on q.id = a.question_id where a.expert_id = p_uid),
    'helpful_votes', (select coalesce(jsonb_agg(jsonb_build_object('question', q.title, 'voted_at', v.created_at) order by v.created_at), '[]'::jsonb)
                      from public.qa_votes v join public.qa_answers a on a.id = v.answer_id join public.qa_questions q on q.id = a.question_id
                      where v.user_id = p_uid),
    'expert', (select jsonb_build_object('profession', e.profession, 'display_name', e.display_name, 'register_number', e.register_number,
                 'body', (select b.name from public.directory_bodies b where b.id = e.body_id), 'evidence', e.evidence,
                 'verified_at', e.verified_at, 'recheck_by', e.recheck_by, 'status', e.status, 'status_reason', e.status_reason,
                 'directory_ref', e.directory_ref, 'conflicts_none', e.conflicts_none, 'conflicts', e.conflicts,
                 'conflicts_at', e.conflicts_at, 'granted_at', e.granted_at)
               from public.qa_experts e where e.user_id = p_uid));
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_qa;
revoke execute on function public.user_data_export_before_qa(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_qa(p_uid) || jsonb_build_object('expert_qa', public.qa_export_for(p_uid));
end;
$$;

alter function public.delete_user_data(uuid) rename to delete_user_data_before_qa;
revoke execute on function public.delete_user_data_before_qa(uuid) from public, anon, authenticated;
create or replace function public.delete_user_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_uid is null then raise exception 'not_signed_in'; end if;
  delete from public.qa_votes v where v.user_id = p_uid;
  delete from public.qa_answers a where a.expert_id = p_uid;
  delete from public.qa_questions q where q.user_id = p_uid;
  delete from public.qa_experts e where e.user_id = p_uid;
  perform public.delete_user_data_before_qa(p_uid);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Usage statistics (0014): two events, no free text (docs/analytics.md)
-- ---------------------------------------------------------------------------------------------------
insert into public.analytics_catalogue (event, props) values
  ('qa_question_sent', '{"topic":"id","health":"bool"}'),
  ('qa_screen_shown', '{"level":"id"}');


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.qa_settings  enable row level security;
alter table public.qa_experts   enable row level security;
alter table public.qa_questions enable row level security;
alter table public.qa_answers   enable row level security;
alter table public.qa_votes     enable row level security;
-- No policies: only the functions above read or write these. The owner changes qa_settings with SQL.
revoke all on public.qa_settings, public.qa_experts, public.qa_questions, public.qa_answers, public.qa_votes from public, anon, authenticated;

revoke execute on function public.qa_topics(), public.qa_age_bands(), public.qa_health_screen(text), public.qa_contact_details(text),
  public.qa_personal_data(text), public.qa_self_promotion(text), public.qa_expert_current(public.qa_experts), public.qa_expert_listing(text),
  public.qa_expert_public(uuid), public.qa_require_member(), public.qa_check_text(text, boolean), public.qa_visible(public.qa_questions),
  public.qa_answer_shows(public.qa_answers), public.qa_answer_json(public.qa_answers, uuid), public.qa_me(), public.qa_confirm_adult(),
  public.qa_board(text, text, timestamptz), public.qa_question(uuid), public.qa_ask(text, text, text, text, boolean), public.qa_my_questions(),
  public.qa_withdraw(uuid), public.qa_vote(uuid, boolean), public.qa_report(uuid, uuid, text, text), public.qa_expert_declare(boolean, text),
  public.qa_answer_post(uuid, text), public.qa_answer_delete(uuid), public.queue_moderator_alert(text, text),
  public.admin_qa_answer_json(public.qa_answers), public.admin_qa_json(public.qa_questions), public.admin_qa_queue(text),
  public.admin_qa_decision(uuid, text, text, text), public.admin_qa_answer_hide(uuid, boolean, text), public.admin_qa_experts(),
  public.qa_expert_dates(date, date), public.admin_qa_expert_grant(text, text, text, text, uuid, text, date, date, text, text),
  public.admin_qa_expert_recheck(uuid, text, date, date, text), public.admin_qa_expert_status(uuid, text, text, text),
  public.admin_qa_expert_link(uuid, text, text), public.admin_qa_audit(integer), public.qa_report_context(uuid),
  public.admin_report_queue(text, integer), public.admin_report_action(uuid, text, text, integer, text), public.retention_targets(),
  public.qa_export_for(uuid), public.user_data_export(uuid), public.delete_user_data(uuid)
  from public, anon, authenticated;

-- The board, for everyone (the public key included): published questions and their visible answers only.
grant execute on function public.qa_board(text, text, timestamptz) to anon, authenticated;
grant execute on function public.qa_question(uuid)                  to anon, authenticated;
-- Signed in.
grant execute on function public.qa_me()                                   to authenticated;
grant execute on function public.qa_confirm_adult()                        to authenticated;
grant execute on function public.qa_ask(text, text, text, text, boolean)   to authenticated;
grant execute on function public.qa_my_questions()                         to authenticated;
grant execute on function public.qa_withdraw(uuid)                         to authenticated;
grant execute on function public.qa_vote(uuid, boolean)                    to authenticated;
grant execute on function public.qa_report(uuid, uuid, text, text)         to authenticated;
grant execute on function public.qa_expert_declare(boolean, text)          to authenticated;
grant execute on function public.qa_answer_post(uuid, text)                to authenticated;
grant execute on function public.qa_answer_delete(uuid)                    to authenticated;
-- The admin console (each checks the role itself).
grant execute on function public.admin_qa_queue(text)                       to authenticated;
grant execute on function public.admin_qa_decision(uuid, text, text, text)  to authenticated;
grant execute on function public.admin_qa_answer_hide(uuid, boolean, text)  to authenticated;
grant execute on function public.admin_qa_experts()                         to authenticated;
grant execute on function public.admin_qa_expert_grant(text, text, text, text, uuid, text, date, date, text, text) to authenticated;
grant execute on function public.admin_qa_expert_recheck(uuid, text, date, date, text) to authenticated;
grant execute on function public.admin_qa_expert_status(uuid, text, text, text) to authenticated;
grant execute on function public.admin_qa_expert_link(uuid, text, text)     to authenticated;
grant execute on function public.admin_qa_audit(integer)                    to authenticated;
grant execute on function public.admin_report_queue(text, integer)          to authenticated;
grant execute on function public.admin_report_action(uuid, text, text, integer, text) to authenticated;
-- retention_targets, user_data_export, delete_user_data: as before, nobody through the API (export_my_data,
-- delete_my_account and admin_export_user call them).
