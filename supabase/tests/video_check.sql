-- Checks the micro-video hub (0037_video.sql) on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, with its small storage schema, then every migration, then
-- this file). Every check raises an error when it fails, so the script stops at the first problem.
--
-- Covers: RLS and grants (nobody reads the tables; the public key runs only video_published and the storage read check);
-- the bucket is private with its size and type limits; roles (admins and editors change clips, vets and behaviourists
-- only review, a moderator or anyone else does nothing); storage policies (upload only into a draft, under the three
-- names; staff read every file; the public reads only an approved clip's files; nobody deletes an approved clip's files);
-- attaching files (they must be in storage, within the limits, and match the stored size and type); submitting (alt
-- description, transcript, consent when people appear, the welfare check); reviews (the roles a clip needs, not the
-- maker, a note for change and reject, approvals count only for the current version, approval replaces the card's
-- earlier clip); withdrawing (gone from the app at once); deleting (never approved, storage first, typed DELETE); the
-- audit log is append-only and outlives the clip; download my data; deleting a staff account.
-- All people are made up (example.test addresses).

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\set ADM '0e100000-0000-0000-0000-000000000001'
\set MOD '0e100000-0000-0000-0000-000000000002'
\set ED  '0e200000-0000-0000-0000-000000000001'
\set VET '0e200000-0000-0000-0000-000000000002'
\set BEH '0e200000-0000-0000-0000-000000000003'
\set ANN '0e200000-0000-0000-0000-000000000004'

create schema test;
grant usage on schema test to anon, authenticated, service_role;
create function test.expect_error(stmt text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm = expected or sqlstate = expected then raise notice 'ok   %', label; return; end if;
    raise exception 'FAIL % : expected "%" but got "%" (%)', label, expected, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL % : expected "%" but it worked', label, expected;
end $$;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
create table test.kv (k text primary key, v text);
grant all on test.kv to anon, authenticated, service_role;
create function test.get(key text) returns text language sql as $$ select v from test.kv where k = key $$;
create function test.put(key text, val text) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
-- The three files of a clip, as the storage service would record them (as the caller, so the policies apply).
create function test.upload(clip text, bytes bigint default 5000000, mime text default 'video/mp4') returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values
    ('lesson-videos', clip || '/clip.' || case when mime = 'video/webm' then 'webm' else 'mp4' end, jsonb_build_object('size', bytes, 'mimetype', mime)),
    ('lesson-videos', clip || '/captions.vtt', '{"size": 900, "mimetype": "text/vtt"}'),
    ('lesson-videos', clip || '/poster.jpg', '{"size": 40000, "mimetype": "image/jpeg"}')
  on conflict (bucket_id, name) do update set metadata = excluded.metadata $$;
-- What the console sends after uploading.
create function test.files(clip text, extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object('video_path', clip || '/clip.mp4', 'captions_path', clip || '/captions.vtt', 'poster_path', clip || '/poster.jpg',
    'mime', 'video/mp4', 'codecs', 'avc1, mp4a', 'duration_s', 32.5, 'bytes', 5000000, 'width', 720, 'height', 1280,
    'transcript', '[Puppy whines] Wait for a quiet moment, then let her out.', 'captions_check', '{"ok": true, "cues": 6, "max_cps": 14.2, "longest_line": 38}'::jsonb) || extra $$;
create function test.details() returns jsonb language sql as $$
  select '{"alt_text": "A puppy in a crate at night settles after a short wait; a hand rests on the crate.", "people_appear": true,
    "people_note": "A trainer (hands only), initials CD", "consent_on_file": true, "consent_ref": "REL-2027-001", "animals_appear": true,
    "welfare_confirmed": true, "welfare_note": "Settled puppy; filmed by her owner at home; no distress shown."}'::jsonb $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test'), (:'ED', 'ed@example.test'),
  (:'VET', 'vera@example.test'), (:'BEH', 'ben@example.test'), (:'ANN', 'ann@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');
insert into public.video_staff (user_id, role, initials) values (:'ED', 'editor', 'ED'), (:'VET', 'vet', 'VR'), (:'BEH', 'behaviourist', 'BN');

\echo '--- 1. the bucket, the tables and the grants'
select test.ok((select not public and file_size_limit = 26214400 and allowed_mime_types @> array['video/mp4', 'video/webm', 'text/vtt', 'image/jpeg']
                and cardinality(allowed_mime_types) = 4 from storage.buckets where id = 'lesson-videos'), 'the bucket is private, 25 MB a file, four file types');
select test.expect_error($$ insert into public.video_staff values ('0e200000-0000-0000-0000-000000000001', 'vet', 'XX') $$, '23505', 'one video role per person');
select test.expect_error($$ insert into public.video_staff values ('0e100000-0000-0000-0000-000000000002', 'lawyer', 'MO') $$, '23514', 'only editor, vet or behaviourist');
set role anon;
select test.expect_error($$ select * from public.video_clips $$, '42501', 'the public key cannot read clips');
select test.expect_error($$ select * from public.video_staff $$, '42501', 'or who the staff are');
select test.expect_error($$ select public.video_list(null) $$, '42501', 'or list clips');
select test.expect_error($$ select public.video_create('{}'::jsonb, 'reason') $$, '42501', 'or make one');
select test.ok(public.video_published('puppy', 'en') = '[]'::jsonb, 'it can ask for approved clips: none yet');
select test.ok((select count(*) from storage.objects) = 0, 'and sees no files');
reset role;
set role authenticated;
select test.as_user(:'ANN');
select test.expect_error($$ select * from public.video_reviews $$, '42501', 'signed-in people cannot read reviews');
select test.expect_error($$ select * from public.video_audit $$, '42501', 'or the log');
select test.expect_error($$ select public.video_list(null) $$, 'video_not_staff', 'someone without a video role cannot list clips');
select test.expect_error($$ select public.video_create('{"title": "Mine", "card_id": "l1-c1"}', 'just because') $$, 'video_not_staff', 'or make one');
select test.ok((public.video_my_role() ->> 'can_edit')::boolean = false and public.video_my_role() ->> 'review_role' is null, 'their role: nothing');
select test.expect_error($$ insert into storage.objects (bucket_id, name) values ('lesson-videos', '0e900000-0000-0000-0000-000000000001/clip.mp4') $$, '42501', 'or upload a file');
select test.as_user(:'MOD');
select test.expect_error($$ select public.video_list(null) $$, 'video_not_staff', 'a moderator has no video role either');
reset role;

\echo '--- 2. an editor makes a clip; vets and behaviourists cannot'
set role authenticated;
select test.as_user(:'VET');
select test.ok(public.video_my_role() ->> 'review_role' = 'vet' and not (public.video_my_role() ->> 'can_edit')::boolean, 'a vet reviews, does not edit');
select test.expect_error($$ select public.video_create('{"title": "Mine", "card_id": "l1-c1"}', 'just because') $$, 'video_not_staff', 'so a vet cannot make a clip');
select test.as_user(:'ED');
select test.expect_error($$ select public.video_create('{"title": "First night", "card_id": "l5-c2"}', '') $$, 'reason_required', 'a reason is needed');
select test.expect_error($$ select public.video_create('{"title": "First night", "card_id": "lesson five"}', 'New clip') $$, '23514', 'the card must be a lesson card id');
select test.expect_error($$ select public.video_create('{"title": "First night", "card_id": "l5-c2", "lang": "fr"}', 'New clip') $$, '23514', 'and the language one of ours');
select test.expect_error($$ select public.video_create('{"title": "First night", "card_id": "l5-c2", "people_note": "Call 07700900123"}', 'New clip') $$, 'invalid_input', 'no phone numbers, emails or links in the who-appears note');
select test.put('c1', public.video_create('{"title": "The first night", "card_id": "l5-c2", "lang": "en", "reviewers_needed": ["vet", "behaviourist"]}', 'New clip for lesson 5')::text);
select test.ok((select (j ->> 'status') = 'draft' and (j ->> 'version')::int = 1 and (j ->> 'mine')::boolean and j -> 'reviewers_needed' = '["behaviourist", "vet"]'::jsonb
                from (select public.video_get(test.get('c1')::uuid) j) x), 'it starts as a draft, version 1, needing both reviewers');
select test.ok((select count(*) from jsonb_array_elements(public.video_list(null))) = 1, 'and is listed');
reset role;

\echo '--- 3. storage: uploads only into a draft, under the three names'
set role authenticated;
select test.as_user(:'ED');
select test.expect_error(format($$ insert into storage.objects (bucket_id, name) values ('lesson-videos', '%s/other.mp4') $$, test.get('c1')), '42501', 'not under another name');
select test.expect_error($$ insert into storage.objects (bucket_id, name) values ('lesson-videos', '0e900000-0000-0000-0000-000000000001/clip.mp4') $$, '42501', 'not for a clip that does not exist');
select test.expect_error(format($$ insert into storage.objects (bucket_id, name) values ('lesson-videos', 'loose/%s/clip.mp4') $$, test.get('c1')), '42501', 'not in another folder');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_missing', 'files must be in storage before they are attached');
select test.upload(test.get('c1'));
select test.ok((select count(*) from storage.objects where name like test.get('c1') || '/%') = 3, 'the editor uploaded three files and can see them');
select test.as_user(:'VET');
select test.ok((select count(*) from storage.objects where name like test.get('c1') || '/%') = 3, 'a reviewer can see them too, to check them');
create temporary table gone (n int);
grant all on gone to authenticated;
with d as (delete from storage.objects where name = test.get('c1') || '/poster.jpg' returning 1) insert into gone select count(*) from d;
select test.ok((select n from gone) = 0, 'but cannot delete them');
select test.as_user(:'ANN');
select test.ok((select count(*) from storage.objects) = 0, 'someone else sees no draft files');
reset role;
set role anon;
select test.ok((select count(*) from storage.objects) = 0, 'nor does the public key');
reset role;

\echo '--- 4. attaching the files: the limits are checked again'
set role authenticated;
select test.as_user(:'ED');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"duration_s": 19.5}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'shorter than 20 seconds is refused');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"duration_s": 61}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'longer than 60 seconds is refused');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"bytes": 26214401}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'over 25 MB is refused');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"width": 3840, "height": 2160}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'larger than 1920 pixels is refused');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"width": 320, "height": 240}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'smaller than 360 pixels is refused');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"mime": "video/quicktime"}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'only MP4 or WebM');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"captions_check": {"ok": false}}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'captions that failed the check are refused');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"transcript": ""}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'a transcript is needed');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"bytes": 4000000}'), 'Files uploaded') $$, test.get('c1'), test.get('c1')), 'video_files_invalid', 'the size must match the stored file');
select test.expect_error(format($$ select public.video_attach('%s', test.files('%s', '{"video_path": "%s/clip.webm"}'), 'Files uploaded') $$, test.get('c1'), test.get('c1'), test.get('c1')), 'video_files_invalid', 'and the path its type');
select test.ok((select (j ->> 'version')::int = 2 and (j ->> 'duration_s')::numeric = 32.5 and j ->> 'transcript' like '[Puppy whines]%'
                from (select public.video_attach(test.get('c1')::uuid, test.files(test.get('c1')), 'Files uploaded') j) x), 'the files are attached: version 2');

\echo '--- 5. submitting needs every detail'
select test.expect_error(format($$ select public.video_submit('%s', 'Ready for review') $$, test.get('c1')), 'video_details_missing', 'no alt description yet');
select public.video_update(test.get('c1')::uuid, test.details() || '{"consent_on_file": false}', 'Details added');
select test.expect_error(format($$ select public.video_submit('%s', 'Ready for review') $$, test.get('c1')), 'video_details_missing', 'people appear: the release must be on file');
select public.video_update(test.get('c1')::uuid, '{"consent_on_file": true, "welfare_confirmed": false}', 'Release on file');
select test.expect_error(format($$ select public.video_submit('%s', 'Ready for review') $$, test.get('c1')), 'video_details_missing', 'animals appear: the welfare check must be confirmed');
select test.ok((select (public.video_update(test.get('c1')::uuid, '{"welfare_confirmed": true}', 'Welfare confirmed') ->> 'version')::int) = 5, 'each change is a new version');
select test.ok((select public.video_submit(test.get('c1')::uuid, 'Ready for review') ->> 'status') = 'in_review', 'submitted: in review');
select test.expect_error(format($$ select public.video_update('%s', '{"title": "Changed"}', 'Edit') $$, test.get('c1')), 'video_wrong_state', 'no changes while in review');
select test.expect_error(format($$ insert into storage.objects (bucket_id, name) values ('lesson-videos', '%s/clip.webm') $$, test.get('c1')), '42501', 'and no uploads');
select test.expect_error(format($$ select public.video_review('%s', 'approve', null) $$, test.get('c1')), 'video_not_staff', 'an editor cannot review');
reset role;
set role anon;
select test.ok(public.video_published('puppy', 'en') = '[]'::jsonb and (select count(*) from storage.objects) = 0, 'in review: still nothing for the public');
reset role;

\echo '--- 6. reviews'
set role authenticated;
select test.as_user(:'BEH');
select test.expect_error(format($$ select public.video_review('%s', 'change', '') $$, test.get('c1')), 'video_note_required', 'asking for changes needs a note');
select test.expect_error(format($$ select public.video_review('%s', 'maybe', 'Hmm') $$, test.get('c1')), 'invalid_input', 'only approve, change or reject');
select test.ok((select public.video_review(test.get('c1')::uuid, 'change', 'Cut the last two seconds: the puppy yawns repeatedly.') ->> 'status') = 'draft', 'changes asked: back to draft');
select test.ok((select (j ->> 'note') like 'Cut the last%' from (select public.video_get(test.get('c1')::uuid) j) x), 'with the note for the editor');
select test.as_user(:'ED');
select test.upload(test.get('c1'), 4800000);
select test.ok((select (public.video_attach(test.get('c1')::uuid, test.files(test.get('c1'), '{"bytes": 4800000, "duration_s": 30}'), 'Cut as asked') ->> 'version')::int) = 6, 'a new cut: version 6');
select public.video_submit(test.get('c1')::uuid, 'Ready again');
select test.as_user(:'BEH');
select test.ok((select public.video_review(test.get('c1')::uuid, 'approve', null) ->> 'status') = 'in_review', 'the behaviourist approves: still waiting for the vet');
reset role;
set role anon;
select test.ok(public.video_published('puppy', 'en') = '[]'::jsonb, 'one of two approvals: not published');
reset role;
-- The vet has not approved this version; an approval of an older version would not count either.
insert into public.video_reviews (clip_id, version, reviewer_id, role, initials, decision) values (test.get('c1')::uuid, 5, :'VET', 'vet', 'VR', 'approve');
set role anon;
select test.ok(public.video_published('puppy', 'en') = '[]'::jsonb, 'an approval of an earlier version does not count');
reset role;
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format($$ select public.video_review('%s', 'approve', null) $$, test.get('c1')), 'video_not_staff', 'an admin is not a reviewer');
select test.as_user(:'VET');
select test.ok((select public.video_review(test.get('c1')::uuid, 'approve', 'Fine for lesson 5.') ->> 'status') = 'approved', 'the vet approves this version: approved');
select test.ok((select j -> 'approved_by' = '["behaviourist", "vet"]'::jsonb from (select public.video_get(test.get('c1')::uuid) j) x), 'approved by both roles it needs');
reset role;

\echo '--- 7. the public sees an approved clip, and only its files'
set role anon;
select test.ok((select jsonb_array_length(j) = 1 and j -> 0 ->> 'card_id' = 'l5-c2' and j -> 0 ->> 'transcript' like '[Puppy whines]%'
                and j -> 0 ->> 'alt_text' like 'A puppy%' and not (j -> 0 ? 'created_by') and not (j::text like '%' || :'ED' || '%')
                and not (j -> 0 ? 'consent_ref') and not (j -> 0 ? 'people_note')
                from (select public.video_published('puppy', 'en') j) x), 'the app gets the approved clip: card, transcript, alt text; no staff ids, release or who appears');
select test.ok(jsonb_array_length(public.video_published('puppy', 'de')) = 1, 'German lessons get the English clip too (the app prefers its own language)');
select test.ok(public.video_published('kitten', 'en') = '[]'::jsonb, 'but not the kitten course');
select test.ok((select count(*) from storage.objects where bucket_id = 'lesson-videos') = 3, 'the public key can read its three files (so they can be signed)');
reset role;
insert into storage.objects (bucket_id, name) values ('lesson-videos', 'stray/file.mp4');
set role anon;
select test.ok((select count(*) from storage.objects) = 3, 'and nothing else in the bucket');
reset role;
delete from storage.objects where name = 'stray/file.mp4';
set role authenticated;
select test.as_user(:'ED');
with d as (delete from storage.objects where name like test.get('c1') || '/%' returning 1) insert into gone select count(*) from d;
select test.ok((select sum(n) from gone) = 0, 'an editor cannot delete an approved clip''s files');
select test.expect_error(format($$ select public.video_delete('%s', 'Not needed', 'DELETE') $$, test.get('c1')), 'video_wrong_state', 'or the clip: withdraw it first');
select test.expect_error(format($$ select public.video_reopen('%s', 'Edit') $$, test.get('c1')), 'video_wrong_state', 'an approved clip cannot go straight back to draft');

\echo '--- 8. a newer clip for the same card replaces it'
select test.put('c2', public.video_create('{"title": "The first night, shorter", "card_id": "l5-c2", "lang": "en"}', 'A shorter cut')::text);
select test.upload(test.get('c2'));
select public.video_attach(test.get('c2')::uuid, test.files(test.get('c2')), 'Files uploaded');
select public.video_update(test.get('c2')::uuid, test.details() || '{"people_appear": false, "people_note": null, "consent_on_file": false, "consent_ref": null}', 'Details');
select public.video_submit(test.get('c2')::uuid, 'Ready');
select test.as_user(:'VET');
select test.expect_error(format($$ select public.video_review('%s', 'approve', null) $$, test.get('c2')), 'video_not_your_review', 'a vet cannot approve a clip that needs only a behaviourist');
select test.as_user(:'BEH');
select test.ok((select public.video_review(test.get('c2')::uuid, 'approve', null) ->> 'status') = 'approved', 'the behaviourist approves the new one');
select test.ok((select public.video_get(test.get('c1')::uuid) ->> 'status') = 'withdrawn', 'the earlier clip on that card is withdrawn');
reset role;
set role anon;
select test.ok((select jsonb_array_length(j) = 1 and j -> 0 ->> 'id' = test.get('c2') from (select public.video_published('puppy', 'en') j) x), 'the app gets only the new one');
select test.ok((select count(*) from storage.objects where name like test.get('c1') || '/%') = 0, 'and the old one''s files can no longer be read');
reset role;

\echo '--- 9. withdrawing, rejecting, reopening'
set role authenticated;
select test.as_user(:'VET');
select test.expect_error(format($$ select public.video_withdraw('%s', 'Out of date') $$, test.get('c2')), 'video_not_staff', 'a reviewer cannot withdraw');
select test.as_user(:'ED');
select test.expect_error(format($$ select public.video_withdraw('%s', '') $$, test.get('c2')), 'reason_required', 'withdrawing needs a reason');
select test.ok((select public.video_withdraw(test.get('c2')::uuid, 'Advice changed') ->> 'status') = 'withdrawn', 'an editor withdraws it');
reset role;
set role anon;
select test.ok(public.video_published('puppy', 'en') = '[]'::jsonb and (select count(*) from storage.objects) = 0, 'gone from the app and unreadable at once');
reset role;
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select (j ->> 'status') = 'draft' and (j ->> 'version')::int > 2 from (select public.video_reopen(test.get('c2')::uuid, 'Re-edit') j) x), 'an admin can edit too: reopened as a new version');
select test.ok((select (j -> 'approved_by') = '[]'::jsonb from (select public.video_get(test.get('c2')::uuid) j) x), 'earlier approvals no longer count');
select public.video_submit(test.get('c2')::uuid, 'Ready');
select test.as_user(:'BEH');
select test.expect_error(format($$ select public.video_review('%s', 'reject', null) $$, test.get('c2')), 'video_note_required', 'rejecting needs a note');
select test.ok((select public.video_review(test.get('c2')::uuid, 'reject', 'The puppy looks stressed at 0:12.') ->> 'status') = 'rejected', 'rejected with a note');

\echo '--- 10. deleting: storage first, typed DELETE; the log stays'
select test.as_user(:'ED');
select test.expect_error(format($$ select public.video_delete('%s', 'Rejected clip', 'DELETE') $$, test.get('c2')), 'video_storage_not_empty', 'not while its files are in storage');
with d as (delete from storage.objects where name like test.get('c2') || '/%' returning 1) insert into gone select count(*) from d;
select test.ok((select max(n) from gone) = 3, 'an editor deletes its three files (the console does this through the Storage API)');
select test.expect_error(format($$ select public.video_delete('%s', 'Rejected clip', 'delete') $$, test.get('c2')), 'confirm_required', 'the confirmation must be DELETE');
select public.video_delete(test.get('c2')::uuid, 'Rejected clip', 'DELETE');
select test.expect_error(format($$ select public.video_get('%s') $$, test.get('c2')), 'not_found', 'the clip is gone');
reset role;
select test.ok((select count(*) from public.video_reviews where clip_id = test.get('c2')::uuid) = 0, 'with its reviews');
select test.ok((select count(*) from public.video_audit where clip_id = test.get('c2')::uuid and action = 'deleted') = 1, 'its log lines stay');
select test.ok((select count(*) from public.admin_audit where target_id = test.get('c2') and action = 'video_deleted') = 1, 'and are in the admin audit log too');
select test.expect_error($$ update public.video_audit set action = 'changed' $$, 'audit_append_only', 'the log cannot be changed');
select test.expect_error($$ delete from public.video_audit $$, 'audit_append_only', 'or emptied');

\echo '--- 11. download my data; deleting a staff account'
set role authenticated;
select test.as_user(:'BEH');
create temporary table mine as select public.export_my_data() as j;
reset role;
select test.ok((select j -> 'staff' -> 'video' ->> 'role' = 'behaviourist' and jsonb_array_length(j -> 'staff' -> 'video' -> 'reviews') = 2 from mine), 'a reviewer''s download has their role and decisions');
select test.ok((select position(:'ED' in j::text) = 0 from mine), 'and nothing about the editor');
set role authenticated;
select test.as_user(:'ANN');
create temporary table theirs as select public.export_my_data() as j;
reset role;
select test.ok((select (j -> 'staff') ? 'video' and j -> 'staff' -> 'video' = 'null'::jsonb from theirs), 'someone with no video role: an empty entry');
delete from auth.users where id = :'VET';
select test.ok((select count(*) from public.video_staff where user_id = :'VET') = 0, 'deleting an account removes its video role');
select test.ok((select count(*) from public.video_reviews where reviewer_id = :'VET') >= 1, 'its decisions stay on the clips, with initials and role only');

\echo 'All video hub checks passed.'
