-- Trial Run: the micro-video hub (the videoHub flag; docs/video.md). Run after 0001 to 0033 (it uses the admin roles and
-- audit log of 0005, admin_audit_append_only(), and the privacy function it wraps: user_data_export (0021 and later)).
--
-- Short clips (20 to 40 seconds, up to 60 with a warning) for lesson cards: uploaded by a content editor in the admin
-- console's Videos tab, checked in the browser before upload (docs/video.md), reviewed by a vet and/or a behaviourist,
-- and shown on the lesson card only once approved. Nothing here is used until accounts are switched on (www/config.js)
-- AND the videoHub flag is on. No clip exists yet: the bucket and tables start empty.
--
-- What this creates
--   storage bucket "lesson-videos"   PRIVATE (public = false). 25 MB a file, only video/mp4, video/webm, text/vtt and
--                        image/jpeg. Paths are <clip id>/clip.mp4 (or clip.webm), <clip id>/captions.vtt and
--                        <clip id>/poster.jpg. Row-level security on storage.objects (below):
--                          - read: video staff (editors and reviewers) read every clip's files, to check them; anyone
--                            else (the public key included) reads ONLY the three files of an APPROVED clip;
--                          - write (upload, replace): admins and content editors, and only into a clip still in draft;
--                          - delete: admins and content editors, never the files of an approved clip (withdraw first).
--                        The app reads approved files through SIGNED URLs (1 hour) made with the public key, which the
--                        storage service only signs when the read policy allows it. So a withdrawn clip cannot be signed
--                        again, a draft can never be signed by the public, and a guessed path gives nothing. We chose
--                        this over a public bucket because a public bucket serves every object to anyone with the path,
--                        drafts included, and withdrawing could not stop it (docs/video.md, "Why signed URLs").
--   video_staff          who may work on clips besides admins, and as what: 'editor' (upload, edit, submit, withdraw,
--                        delete) or a reviewer role, 'vet' or 'behaviourist' (review only). Initials only (like the
--                        content review's "AB (vet)"). Rows are added ONLY with SQL in the Supabase dashboard, as for
--                        admin_users (docs/video.md, "Adding editors and reviewers").
--   video_clips          one row per clip: where it goes (course, lesson card, language), its files and what the browser
--                        measured, the transcript (taken from the captions), the alt description, who appears and the
--                        consent reference, the animal welfare confirmation, which reviewers it needs, and its status:
--                          draft -> in_review -> approved   (every reviewer it needs approved this version)
--                                             -> rejected   (a reviewer rejected it; reopen to start again)
--                                             -> draft      (a reviewer asked for changes)
--                          approved -> withdrawn (gone from lessons at once) -> draft (reopen) or deleted
--                        Only approved clips are ever shown in lessons; at most one approved clip per course, card and
--                        language (approving a new one withdraws the old one).
--   video_reviews        each reviewer decision (approve, change, reject) with the reviewer's initials and role, the
--                        version they saw and their note. A change to the files or details makes a new version, and only
--                        approvals of the current version count.
--   video_audit          append-only log of everything done to a clip (also written to admin_audit).
--
-- Security model
--   RLS is on for every table, with no policies: nobody reads or writes them directly through the API. Staff use the
--   video_* functions below (security definer, each checks the caller's role first); the app uses video_published(),
--   which returns approved clips only, without staff ids. The public key runs only video_published() and
--   video_object_public() (the storage read policy calls it).
--
-- Personal data (docs/video.md, "Privacy"; LEGAL P104 to P108)
--   Clips are course content, not anyone's data, except: staff account ids (who made, changed and reviewed a clip, kept
--   in the clip, its reviews and the audit log, like admin_audit; no foreign key on purpose, so the record outlives the
--   account), staff initials and roles, and, for a clip in which people appear, a short "who appears" note (roles or
--   initials, never full names) and a reference to the signed release kept outside this database. The pictures of
--   people in an approved clip are of course personal data: that is what the release covers (P105).
--   Export: user_data_export (below) adds the person's video role and the review decisions they made. Deleting an account
--   removes their video_staff row (foreign key, cascade).
--   Deleting a clip removes its storage objects first (the console deletes them through the Storage API, which is the only
--   way to remove the stored files; video_delete then refuses while any file is left) and then the row and its reviews.
--   Its audit lines stay.


-- ---------------------------------------------------------------------------------------------------
-- The bucket
-- ---------------------------------------------------------------------------------------------------
-- A hosted Supabase project always has the storage schema. The Supabase CLI applies migrations before its Storage
-- service has made its tables (tests/integration), so there the bucket and the policies below are skipped with a
-- notice; nothing in the integration journeys uses videos. Run this file's two storage blocks again if that ever
-- happens on a real project (docs/video.md, owner step 1 checks the bucket exists and is private).
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice '0037: storage.buckets does not exist yet, so the lesson-videos bucket was not made';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('lesson-videos', 'lesson-videos', false, 26214400, array['video/mp4', 'video/webm', 'text/vtt', 'image/jpeg'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
end
$$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.video_staff (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  role     text not null check (role in ('editor', 'vet', 'behaviourist')),
  initials text not null check (initials ~ '^[A-Z]{1,3}$'),
  added_at timestamptz not null default now()
);

create table public.video_clips (
  id                uuid primary key default gen_random_uuid(),
  status            text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'rejected', 'withdrawn')),
  version           integer not null default 1 check (version >= 1),
  title             text not null check (char_length(btrim(title)) between 3 and 120),
  course            text not null default 'puppy' check (course in ('puppy', 'kitten', 'rescue')),
  card_id           text not null check (card_id ~ '^l([1-9]|1[0-2])-(c[1-9]|eyes)$'),
  lang              text not null default 'en' check (lang in ('en', 'de', 'cy')),
  alt_text          text check (char_length(alt_text) <= 500),
  transcript        text check (char_length(transcript) <= 5000),
  people_appear     boolean not null default false,
  people_note       text check (char_length(people_note) <= 200),
  consent_on_file   boolean not null default false,
  consent_ref       text check (consent_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$'),
  animals_appear    boolean not null default true,
  welfare_confirmed boolean not null default false,
  welfare_note      text check (char_length(welfare_note) <= 500),
  reviewers_needed  text[] not null default array['behaviourist'] check (cardinality(reviewers_needed) between 1 and 2 and reviewers_needed <@ array['vet', 'behaviourist']),
  -- the files and what the browser measured (checked again here: the rules in docs/video.md)
  video_path        text,
  captions_path     text,
  poster_path       text,
  mime              text check (mime in ('video/mp4', 'video/webm')),
  codecs            text check (char_length(codecs) <= 60),
  duration_s        numeric(5, 2) check (duration_s between 20 and 60),
  bytes             bigint check (bytes between 1 and 26214400),
  width             integer check (width between 240 and 1920),
  height            integer check (height between 240 and 1920),
  captions_check    jsonb check (octet_length(captions_check::text) <= 2000),
  files_at          timestamptz,
  note              text check (char_length(note) <= 1000),   -- the latest reviewer note, for the editor
  created_by        uuid,   -- no foreign key on purpose: the record outlives the account (as admin_audit)
  created_at        timestamptz not null default now(),
  updated_by        uuid,
  updated_at        timestamptz not null default now(),
  submitted_at      timestamptz,
  approved_at       timestamptz,
  withdrawn_at      timestamptz
);
create unique index video_clips_one_live on public.video_clips (course, card_id, lang) where status = 'approved';
create index video_clips_status_idx on public.video_clips (status, updated_at desc);

create table public.video_reviews (
  id          bigint generated always as identity primary key,
  clip_id     uuid not null references public.video_clips (id) on delete cascade,
  version     integer not null,
  reviewer_id uuid,   -- no foreign key on purpose
  role        text not null check (role in ('vet', 'behaviourist')),
  initials    text not null check (initials ~ '^[A-Z]{1,3}$'),
  decision    text not null check (decision in ('approve', 'change', 'reject')),
  note        text check (char_length(note) <= 1000),
  created_at  timestamptz not null default now()
);
create index video_reviews_clip_idx on public.video_reviews (clip_id, version);

create table public.video_audit (
  id         bigint generated always as identity primary key,
  clip_id    uuid,   -- no foreign key: the line outlives a deleted clip
  actor_id   uuid,
  actor      text check (char_length(actor) <= 40),   -- "admin", "editor" or "AB (vet)"
  action     text not null check (char_length(action) between 1 and 40),
  reason     text check (char_length(reason) <= 1000),
  detail     jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 2000),
  created_at timestamptz not null default now()
);
create index video_audit_clip_idx on public.video_audit (clip_id, created_at desc);
create trigger video_audit_no_update before update or delete on public.video_audit
  for each row execute function public.admin_audit_append_only();
create trigger video_audit_no_truncate before truncate on public.video_audit
  for each statement execute function public.admin_audit_append_only();

alter table public.video_staff   enable row level security;
alter table public.video_clips   enable row level security;
alter table public.video_reviews enable row level security;
alter table public.video_audit   enable row level security;
-- No policies: nobody reads or writes these through the API. The functions below do it.
revoke all on public.video_staff, public.video_clips, public.video_reviews, public.video_audit from public, anon, authenticated;
revoke all on sequence public.video_reviews_id_seq, public.video_audit_id_seq from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------------------
-- Who the caller is
-- ---------------------------------------------------------------------------------------------------
-- Admins (admin_users role 'admin') and content editors may change clips.
create or replace function public.video_can_edit()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.role = 'admin')
    or exists (select 1 from public.video_staff s where s.user_id = auth.uid() and s.role = 'editor'));
$$;

-- The caller's reviewer role ('vet' or 'behaviourist'), or null.
create or replace function public.video_review_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.role from public.video_staff s where s.user_id = auth.uid() and s.role in ('vet', 'behaviourist');
$$;

create or replace function public.video_can_see()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.video_can_edit() or public.video_review_role() is not null;
$$;

-- For the console: what the caller may do here.
create or replace function public.video_my_role()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'can_edit', public.video_can_edit(),
    'review_role', public.video_review_role(),
    'initials', (select s.initials from public.video_staff s where s.user_id = auth.uid()),
    'admin', exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.role = 'admin'));
$$;

create or replace function public.video_require(p_what text, p_reason text default 'n/a')
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if (p_what = 'edit' and not public.video_can_edit())
     or (p_what = 'review' and public.video_review_role() is null)
     or (p_what = 'see' and not public.video_can_see()) then
    raise exception 'video_not_staff';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
end;
$$;

-- One line in video_audit, and the same in admin_audit.
create or replace function public.video_log(p_clip uuid, p_action text, p_reason text, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
begin
  select case when exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.role = 'admin') then 'admin'
              else (select case when s.role = 'editor' then 'editor' else s.initials || ' (' || s.role || ')' end
                    from public.video_staff s where s.user_id = auth.uid()) end into who;
  insert into public.video_audit (clip_id, actor_id, actor, action, reason, detail)
    values (p_clip, auth.uid(), who, p_action, left(btrim(coalesce(p_reason, '')), 1000), coalesce(p_detail, '{}'::jsonb));
  perform public.admin_log('video_' || p_action, 'video_clip', p_clip::text, coalesce(nullif(btrim(coalesce(p_reason, '')), ''), p_action), coalesce(p_detail, '{}'::jsonb));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Storage: who may read, write and delete the bucket's files
-- ---------------------------------------------------------------------------------------------------
-- A file of an approved clip? (The read policy for everyone; the public key needs it.)
create or replace function public.video_object_public(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.video_clips c
    where c.status = 'approved' and p_name in (c.video_path, c.captions_path, c.poster_path));
$$;

-- The clip a path belongs to (its first folder), when the path is one of the three allowed names.
create or replace function public.video_path_clip(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(clip\.(mp4|webm)|captions\.vtt|poster\.jpg)$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

-- Upload or replace: an editor, into a clip in draft, under one of the three names.
create or replace function public.video_object_writable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.video_can_edit() and exists (select 1 from public.video_clips c where c.id = public.video_path_clip(p_name) and c.status = 'draft');
$$;

-- Delete: an editor, never a file of an approved clip.
create or replace function public.video_object_deletable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.video_can_edit() and not public.video_object_public(p_name);
$$;

do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice '0037: storage.objects does not exist yet, so the lesson-videos policies were not made';
    return;
  end if;
  execute $p$drop policy if exists "lesson videos: staff read" on storage.objects$p$;
  execute $p$drop policy if exists "lesson videos: approved read" on storage.objects$p$;
  execute $p$drop policy if exists "lesson videos: editors upload" on storage.objects$p$;
  execute $p$drop policy if exists "lesson videos: editors replace" on storage.objects$p$;
  execute $p$drop policy if exists "lesson videos: editors delete" on storage.objects$p$;
  execute $p$create policy "lesson videos: staff read" on storage.objects for select to authenticated
  using (bucket_id = 'lesson-videos' and public.video_can_see())$p$;
  execute $p$create policy "lesson videos: approved read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'lesson-videos' and public.video_object_public(name))$p$;
  execute $p$create policy "lesson videos: editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'lesson-videos' and public.video_object_writable(name))$p$;
  execute $p$create policy "lesson videos: editors replace" on storage.objects for update to authenticated
  using (bucket_id = 'lesson-videos' and public.video_object_writable(name))
  with check (bucket_id = 'lesson-videos' and public.video_object_writable(name))$p$;
  execute $p$create policy "lesson videos: editors delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lesson-videos' and public.video_object_deletable(name))$p$;
end
$$;


-- ---------------------------------------------------------------------------------------------------
-- The console's functions (staff only)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.video_clip_json(c public.video_clips)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'status', c.status, 'version', c.version, 'title', c.title, 'course', c.course, 'card_id', c.card_id, 'lang', c.lang,
    'alt_text', c.alt_text, 'transcript', c.transcript, 'people_appear', c.people_appear, 'people_note', c.people_note,
    'consent_on_file', c.consent_on_file, 'consent_ref', c.consent_ref, 'animals_appear', c.animals_appear,
    'welfare_confirmed', c.welfare_confirmed, 'welfare_note', c.welfare_note, 'reviewers_needed', to_jsonb(c.reviewers_needed),
    'video_path', c.video_path, 'captions_path', c.captions_path, 'poster_path', c.poster_path, 'mime', c.mime, 'codecs', c.codecs,
    'duration_s', c.duration_s, 'bytes', c.bytes, 'width', c.width, 'height', c.height, 'captions_check', c.captions_check,
    'files_at', c.files_at, 'note', c.note, 'created_at', c.created_at, 'updated_at', c.updated_at, 'submitted_at', c.submitted_at,
    'approved_at', c.approved_at, 'withdrawn_at', c.withdrawn_at,
    'mine', c.created_by = auth.uid(),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('role', r.role, 'initials', r.initials, 'decision', r.decision, 'note', r.note,
                 'version', r.version, 'current', r.version = c.version, 'at', r.created_at) order by r.created_at)
               from public.video_reviews r where r.clip_id = c.id), '[]'::jsonb),
    'approved_by', coalesce((select jsonb_agg(distinct r.role) from public.video_reviews r
               where r.clip_id = c.id and r.version = c.version and r.decision = 'approve'), '[]'::jsonb));
$$;

-- Clips, newest change first; p_status null for all.
create or replace function public.video_list(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.video_require('see');
  return coalesce((select jsonb_agg(public.video_clip_json(c) order by c.updated_at desc)
    from public.video_clips c where p_status is null or c.status = p_status), '[]'::jsonb);
end;
$$;

-- One clip with its audit lines.
create or replace function public.video_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('see');
  select * into c from public.video_clips where id = p_id;
  if not found then raise exception 'not_found'; end if;
  return public.video_clip_json(c) || jsonb_build_object('audit', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'actor', a.actor,
    'action', a.action, 'reason', a.reason, 'detail', a.detail) order by a.created_at desc) from public.video_audit a where a.clip_id = p_id), '[]'::jsonb));
end;
$$;

-- The details an editor sets (draft only). Fields left out of p are kept.
create or replace function public.video_set_details(c public.video_clips, p jsonb)
returns public.video_clips
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p ? 'title' then c.title := btrim(p ->> 'title'); end if;
  if p ? 'course' then c.course := p ->> 'course'; end if;
  if p ? 'card_id' then c.card_id := p ->> 'card_id'; end if;
  if p ? 'lang' then c.lang := p ->> 'lang'; end if;
  if p ? 'alt_text' then c.alt_text := nullif(btrim(p ->> 'alt_text'), ''); end if;
  if p ? 'people_appear' then c.people_appear := coalesce((p ->> 'people_appear')::boolean, false); end if;
  if p ? 'people_note' then c.people_note := nullif(btrim(p ->> 'people_note'), ''); end if;
  if p ? 'consent_on_file' then c.consent_on_file := coalesce((p ->> 'consent_on_file')::boolean, false); end if;
  if p ? 'consent_ref' then c.consent_ref := nullif(btrim(p ->> 'consent_ref'), ''); end if;
  if p ? 'animals_appear' then c.animals_appear := coalesce((p ->> 'animals_appear')::boolean, true); end if;
  if p ? 'welfare_confirmed' then c.welfare_confirmed := coalesce((p ->> 'welfare_confirmed')::boolean, false); end if;
  if p ? 'welfare_note' then c.welfare_note := nullif(btrim(p ->> 'welfare_note'), ''); end if;
  if p ? 'reviewers_needed' then
    c.reviewers_needed := array(select distinct x from jsonb_array_elements_text(p -> 'reviewers_needed') x order by 1);
  end if;
  -- Names, emails, phone numbers or links have no place in the "who appears" note or the consent reference.
  if c.people_note ~* '(@|https?://|www\.|[0-9]{6,})' then raise exception 'invalid_input'; end if;
  return c;
end;
$$;

create or replace function public.video_create(p jsonb, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('edit', p_reason);
  c.id := gen_random_uuid(); c.status := 'draft'; c.version := 1; c.course := 'puppy'; c.lang := 'en';
  c.people_appear := false; c.consent_on_file := false; c.animals_appear := true; c.welfare_confirmed := false;
  c.reviewers_needed := array['behaviourist'];
  c := public.video_set_details(c, coalesce(p, '{}'::jsonb));
  c.created_by := auth.uid(); c.updated_by := auth.uid(); c.created_at := now(); c.updated_at := now();
  insert into public.video_clips select c.*;
  perform public.video_log(c.id, 'created', p_reason, jsonb_build_object('card', c.card_id, 'course', c.course, 'lang', c.lang));
  return c.id;
end;
$$;

-- Change the details of a draft. A new version: earlier approvals no longer count.
create or replace function public.video_update(p_id uuid, p jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('edit', p_reason);
  select * into c from public.video_clips where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'draft' then raise exception 'video_wrong_state'; end if;
  c := public.video_set_details(c, coalesce(p, '{}'::jsonb));
  update public.video_clips set title = c.title, course = c.course, card_id = c.card_id, lang = c.lang, alt_text = c.alt_text,
    people_appear = c.people_appear, people_note = c.people_note, consent_on_file = c.consent_on_file, consent_ref = c.consent_ref,
    animals_appear = c.animals_appear, welfare_confirmed = c.welfare_confirmed, welfare_note = c.welfare_note,
    reviewers_needed = c.reviewers_needed, version = version + 1, updated_by = auth.uid(), updated_at = now()
    where id = p_id returning * into c;
  perform public.video_log(p_id, 'details_changed', p_reason, jsonb_build_object('version', c.version));
  return public.video_clip_json(c);
end;
$$;

-- After the console has uploaded the three files: record them with what the browser measured. The same limits are
-- checked again here (and by the bucket's size and type limits), and the files must be in storage under this clip.
create or replace function public.video_attach(p_id uuid, p jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
  vp text := p ->> 'video_path';
  cp text := p ->> 'captions_path';
  pp text := p ->> 'poster_path';
  v_mime text := p ->> 'mime';
  dur numeric;
  n_bytes bigint;
  w integer;
  h integer;
  meta jsonb;
  want_vp text := p_id::text || '/clip.' || (case when p ->> 'mime' = 'video/webm' then 'webm' else 'mp4' end);
begin
  perform public.video_require('edit', p_reason);
  select * into c from public.video_clips where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'draft' then raise exception 'video_wrong_state'; end if;
  begin
    dur := (p ->> 'duration_s')::numeric; n_bytes := (p ->> 'bytes')::bigint; w := (p ->> 'width')::integer; h := (p ->> 'height')::integer;
  exception when others then raise exception 'video_files_invalid';
  end;
  if v_mime is null or v_mime not in ('video/mp4', 'video/webm')
     or vp is distinct from want_vp
     or cp is distinct from p_id::text || '/captions.vtt' or pp is distinct from p_id::text || '/poster.jpg'
     or dur is null or dur < 20 or dur > 60 or n_bytes is null or n_bytes < 1 or n_bytes > 26214400
     or w is null or h is null or greatest(w, h) > 1920 or least(w, h) < 360
     or char_length(coalesce(p ->> 'transcript', '')) not between 1 and 5000
     or coalesce((p -> 'captions_check' ->> 'ok')::boolean, false) is not true then
    raise exception 'video_files_invalid';
  end if;
  if (select count(*) from storage.objects o where o.bucket_id = 'lesson-videos' and o.name in (vp, cp, pp)) <> 3 then
    raise exception 'video_files_missing';
  end if;
  -- The storage service records each file's size and type: they must match what the browser checked.
  select o.metadata into meta from storage.objects o where o.bucket_id = 'lesson-videos' and o.name = vp;
  if meta ? 'size' and (meta ->> 'size')::bigint <> n_bytes then raise exception 'video_files_invalid'; end if;
  if meta ? 'mimetype' and meta ->> 'mimetype' <> v_mime then raise exception 'video_files_invalid'; end if;
  update public.video_clips set video_path = vp, captions_path = cp, poster_path = pp, mime = v_mime,
    codecs = left(p ->> 'codecs', 60), duration_s = round(dur, 2), bytes = n_bytes, width = w, height = h,
    transcript = btrim(p ->> 'transcript'), captions_check = p -> 'captions_check', files_at = now(),
    version = version + 1, updated_by = auth.uid(), updated_at = now()
    where id = p_id returning * into c;
  perform public.video_log(p_id, 'files_attached', p_reason, jsonb_build_object('version', c.version, 'duration_s', c.duration_s, 'bytes', c.bytes, 'mime', c.mime));
  return public.video_clip_json(c);
end;
$$;

-- Send a draft to its reviewers. Everything a lesson needs must be there first.
create or replace function public.video_submit(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('edit', p_reason);
  select * into c from public.video_clips where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'draft' then raise exception 'video_wrong_state'; end if;
  if c.video_path is null or c.captions_path is null or c.poster_path is null or c.files_at is null then raise exception 'video_files_missing'; end if;
  if (select count(*) from storage.objects o where o.bucket_id = 'lesson-videos' and o.name in (c.video_path, c.captions_path, c.poster_path)) <> 3 then
    raise exception 'video_files_missing';
  end if;
  if char_length(coalesce(c.alt_text, '')) < 10 or char_length(coalesce(c.transcript, '')) < 1
     or (c.people_appear and (not c.consent_on_file or c.consent_ref is null or c.people_note is null))
     or (c.animals_appear and not c.welfare_confirmed) then
    raise exception 'video_details_missing';
  end if;
  update public.video_clips set status = 'in_review', submitted_at = now(), note = null, updated_by = auth.uid(), updated_at = now()
    where id = p_id returning * into c;
  perform public.video_log(p_id, 'submitted', p_reason, jsonb_build_object('version', c.version, 'reviewers', to_jsonb(c.reviewers_needed)));
  return public.video_clip_json(c);
end;
$$;

-- A reviewer's decision on the current version. Approved once every reviewer it needs has approved this version; then it
-- replaces any approved clip on the same card (withdrawn). "change" sends it back to draft; "reject" ends it.
create or replace function public.video_review(p_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
  my_role text;
  my_initials text;
  old uuid;
begin
  perform public.video_require('review');
  if p_decision not in ('approve', 'change', 'reject') then raise exception 'invalid_input'; end if;
  if p_decision <> 'approve' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'video_note_required'; end if;
  select s.role, s.initials into my_role, my_initials from public.video_staff s where s.user_id = auth.uid();
  select * into c from public.video_clips where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'in_review' then raise exception 'video_wrong_state'; end if;
  if not (my_role = any (c.reviewers_needed)) or c.created_by = auth.uid() then raise exception 'video_not_your_review'; end if;
  insert into public.video_reviews (clip_id, version, reviewer_id, role, initials, decision, note)
    values (p_id, c.version, auth.uid(), my_role, my_initials, p_decision, nullif(left(btrim(coalesce(p_note, '')), 1000), ''));
  if p_decision = 'reject' then
    update public.video_clips set status = 'rejected', note = left(btrim(p_note), 1000), updated_at = now() where id = p_id returning * into c;
  elsif p_decision = 'change' then
    update public.video_clips set status = 'draft', note = left(btrim(p_note), 1000), updated_at = now() where id = p_id returning * into c;
  elsif not exists (select 1 from unnest(c.reviewers_needed) need
                    where not exists (select 1 from public.video_reviews r where r.clip_id = p_id and r.version = c.version
                                      and r.role = need and r.decision = 'approve')) then
    select id into old from public.video_clips where course = c.course and card_id = c.card_id and lang = c.lang and status = 'approved' for update;
    if old is not null then
      update public.video_clips set status = 'withdrawn', withdrawn_at = now(), updated_at = now() where id = old;
      perform public.video_log(old, 'withdrawn', 'Replaced by a newly approved clip', jsonb_build_object('replaced_by', p_id));
    end if;
    update public.video_clips set status = 'approved', approved_at = now(), withdrawn_at = null,
      note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), updated_at = now() where id = p_id returning * into c;
  end if;
  perform public.video_log(p_id, 'review_' || p_decision, coalesce(nullif(btrim(coalesce(p_note, '')), ''), p_decision),
    jsonb_build_object('version', c.version, 'role', my_role, 'status', c.status));
  return public.video_clip_json(c);
end;
$$;

-- Take an approved clip out of the lessons at once.
create or replace function public.video_withdraw(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('edit', p_reason);
  update public.video_clips set status = 'withdrawn', withdrawn_at = now(), updated_by = auth.uid(), updated_at = now()
    where id = p_id and status = 'approved' returning * into c;
  if not found then
    if exists (select 1 from public.video_clips where id = p_id) then raise exception 'video_wrong_state'; end if;
    raise exception 'not_found';
  end if;
  perform public.video_log(p_id, 'withdrawn', p_reason);
  return public.video_clip_json(c);
end;
$$;

-- Back to draft (from rejected, withdrawn, or in review before anyone decided), as a new version.
create or replace function public.video_reopen(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('edit', p_reason);
  update public.video_clips set status = 'draft', version = version + 1, updated_by = auth.uid(), updated_at = now()
    where id = p_id and status in ('rejected', 'withdrawn', 'in_review') returning * into c;
  if not found then
    if exists (select 1 from public.video_clips where id = p_id) then raise exception 'video_wrong_state'; end if;
    raise exception 'not_found';
  end if;
  perform public.video_log(p_id, 'reopened', p_reason, jsonb_build_object('version', c.version));
  return public.video_clip_json(c);
end;
$$;

-- Delete a clip that is not approved, after its files have been deleted from storage (the console does that first,
-- through the Storage API). Typed confirmation: DELETE.
create or replace function public.video_delete(p_id uuid, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.video_clips;
begin
  perform public.video_require('edit', p_reason);
  if p_confirm is distinct from 'DELETE' then raise exception 'confirm_required'; end if;
  select * into c from public.video_clips where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if c.status = 'approved' then raise exception 'video_wrong_state'; end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'lesson-videos' and o.name like p_id::text || '/%') then
    raise exception 'video_storage_not_empty';
  end if;
  delete from public.video_clips where id = p_id;
  perform public.video_log(p_id, 'deleted', p_reason, jsonb_build_object('title', c.title, 'card', c.card_id, 'status', c.status));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The app: approved clips only, no staff ids
-- ---------------------------------------------------------------------------------------------------
-- Approved clips for a course in this language and in English (the app prefers its own language per card). The app
-- then asks the storage service to sign the paths (1 hour), which works only for approved clips.
create or replace function public.video_published(p_course text default 'puppy', p_lang text default 'en')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'version', c.version, 'title', c.title, 'course', c.course, 'card_id', c.card_id,
      'lang', c.lang, 'alt_text', c.alt_text, 'transcript', c.transcript, 'duration_s', c.duration_s, 'bytes', c.bytes,
      'width', c.width, 'height', c.height, 'mime', c.mime, 'video_path', c.video_path, 'captions_path', c.captions_path,
      'poster_path', c.poster_path) order by c.card_id, c.lang), '[]'::jsonb)
  from public.video_clips c
  where c.status = 'approved' and c.course = p_course and c.lang in (p_lang, 'en');
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data: the person's video role and the review decisions they made
-- ---------------------------------------------------------------------------------------------------
alter function public.user_data_export(uuid) rename to user_data_export_before_video;
revoke execute on function public.user_data_export_before_video(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  j jsonb := public.user_data_export_before_video(p_uid);
  v jsonb;
begin
  select jsonb_build_object('role', s.role, 'initials', s.initials, 'added_at', s.added_at,
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('clip', r.clip_id, 'decision', r.decision, 'note', r.note, 'at', r.created_at) order by r.created_at)
                         from public.video_reviews r where r.reviewer_id = p_uid), '[]'::jsonb))
    into v from public.video_staff s where s.user_id = p_uid;
  return j || jsonb_build_object('staff', coalesce(j -> 'staff', '{}'::jsonb) || jsonb_build_object('video', v));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Who can run what
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.video_can_edit(), public.video_review_role(), public.video_can_see(), public.video_my_role(),
  public.video_require(text, text), public.video_log(uuid, text, text, jsonb), public.video_object_public(text), public.video_path_clip(text),
  public.video_object_writable(text), public.video_object_deletable(text), public.video_clip_json(public.video_clips),
  public.video_list(text), public.video_get(uuid), public.video_set_details(public.video_clips, jsonb), public.video_create(jsonb, text),
  public.video_update(uuid, jsonb, text), public.video_attach(uuid, jsonb, text), public.video_submit(uuid, text),
  public.video_review(uuid, text, text), public.video_withdraw(uuid, text), public.video_reopen(uuid, text),
  public.video_delete(uuid, text, text), public.video_published(text, text), public.user_data_export(uuid)
  from public, anon, authenticated;
-- The storage policies run as the caller, so the checks they call must be callable: the public key only the approved-file
-- check; signed-in people the staff checks too (each answers false for anyone who is not staff).
grant execute on function public.video_object_public(text) to anon, authenticated;
grant execute on function public.video_can_see(), public.video_object_writable(text), public.video_object_deletable(text) to authenticated;
-- The console (each function checks the caller's video role itself).
grant execute on function public.video_my_role(), public.video_list(text), public.video_get(uuid), public.video_create(jsonb, text),
  public.video_update(uuid, jsonb, text), public.video_attach(uuid, jsonb, text), public.video_submit(uuid, text),
  public.video_review(uuid, text, text), public.video_withdraw(uuid, text), public.video_reopen(uuid, text),
  public.video_delete(uuid, text, text) to authenticated;
-- The app, signed in or not.
grant execute on function public.video_published(text, text) to anon, authenticated;
