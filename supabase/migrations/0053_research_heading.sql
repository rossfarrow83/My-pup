-- 0053: the research data dictionary's heading after the rebrand (docs/rebrand.md, "After merging"). Run after
-- 0038_research.sql.
--
-- admin_research_export() writes data-dictionary.md for the research partner. Its first line named the working name
-- ("# Trial Run research dataset: data dictionary"). The database cannot read www/brand.json, where the product's name
-- lives, so the heading no longer names the product at all: "# Research dataset: data dictionary". A later rename then
-- needs no migration. The data-sharing agreement, which the dictionary quotes by reference, names the product.
--
-- This replaces the function with 0038's body and only that line changed. Nothing else changes: the same arguments,
-- the same files and hashes (worked out from the new text), admins only (require_admin), and the same grants (re-stated
-- below). Exports made before this keep the heading they were made with, and their recorded hashes still match them.
-- The manifest's format name stays trial-run-research-v1, so tools that read earlier exports read these too.

create or replace function public.admin_research_export(p_agreement_ref text, p_aggregate_noise boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
set client_min_messages = 'warning'
as $$
declare
  ref text := btrim(coalesce(p_agreement_ref, ''));
  s public.research_settings%rowtype;
  n integer; allowed integer; sup integer; best_sup integer; best_h integer;
  lc integer; lp integer; la integer; lm integer;
  bc integer; bp integer; ba integer; bm integer;
  kept integer; classes integer; smallest integer;
  eid uuid := gen_random_uuid();
  csv text; agg text; dict text; manifest jsonb; manifest_text text; versions jsonb; gen jsonb; noise boolean := coalesce(p_aggregate_noise, false);
  head text;
begin
  perform public.require_admin('admin', ref);
  if char_length(ref) > 200 or ref ~ '[[:cntrl:]]' then raise exception 'invalid_input'; end if;
  select * into s from public.research_settings where id;

  -- The rows, with a study id made with a key for this export only.
  perform set_config('research.salt', encode(extensions.gen_random_bytes(32), 'hex'), true);
  drop table if exists pg_temp.research_rows;
  create temporary table research_rows on commit drop as select d.* from public.research_dataset d;
  select count(*) into n from pg_temp.research_rows;
  allowed := floor(n * s.max_suppress_pct / 100.0);

  -- The least generalisation (fewest steps up the ladders; then fewest people left out) that leaves at most
  -- `allowed` people in groups smaller than k. With n >= k the top of every ladder always qualifies.
  best_h := null;
  for lc in 0 .. 2 loop for lp in 0 .. 2 loop for la in 0 .. 2 loop for lm in 0 .. 3 loop
    select coalesce(sum(g.c), 0) into sup from (
      select count(*) c from pg_temp.research_rows r
      group by public.research_g_course(r.course, lc), public.research_g_place(r.place, lp), public.research_g_age(r.age_band, la), public.research_g_month(r.start_month, lm)
    ) g where g.c < s.k;
    if sup <= allowed and (best_h is null or lc + lp + la + lm < best_h or (lc + lp + la + lm = best_h and sup < best_sup)) then
      best_h := lc + lp + la + lm; best_sup := sup; bc := lc; bp := lp; ba := la; bm := lm;
    end if;
  end loop; end loop; end loop; end loop;
  if best_h is null then bc := 2; bp := 2; ba := 2; bm := 3; end if;

  alter table pg_temp.research_rows add column g_course text, add column g_place text, add column g_age text, add column g_month text, add column keep boolean;
  update pg_temp.research_rows set g_course = public.research_g_course(course, bc), g_place = public.research_g_place(place, bp),
    g_age = public.research_g_age(age_band, ba), g_month = public.research_g_month(start_month, bm);
  update pg_temp.research_rows r set keep = g.c >= s.k
    from (select x.g_course, x.g_place, x.g_age, x.g_month, count(*) c from pg_temp.research_rows x group by 1, 2, 3, 4) g
    where g.g_course = r.g_course and g.g_place = r.g_place and g.g_age = r.g_age and g.g_month = r.g_month;
  select count(*) filter (where keep) into kept from pg_temp.research_rows;
  if kept = 0 then
    perform set_config('research.salt', '', true);
    raise exception 'too_few_people';
  end if;
  select count(*), min(c) into classes, smallest from (select count(*) c from pg_temp.research_rows where keep group by g_course, g_place, g_age, g_month) z;
  select coalesce(jsonb_object_agg(v, c), '{}'::jsonb) into versions from (select consent_version v, count(*) c from pg_temp.research_rows where keep group by 1) z;
  gen := jsonb_build_object('course', public.research_level_names() -> 'course' ->> bc, 'place', public.research_level_names() -> 'place' ->> bp,
                            'age_band', public.research_level_names() -> 'age_band' ->> ba, 'start_month', public.research_level_names() -> 'start_month' ->> bm);

  -- research-data.csv: kept rows only, in study id order (random).
  select string_agg(public.research_cell(f.name), ',' order by f.pos) into head from public.research_fields() f;
  select head || E'\r\n' || coalesce(string_agg(line, E'\r\n' order by sid), '') || E'\r\n' into csv from (
    select r.study_id sid, concat_ws(',', public.research_cell(r.study_id), public.research_cell(r.g_course), public.research_cell(r.g_place),
      public.research_cell(r.g_age), public.research_cell(r.g_month), public.research_cell(r.test_passed), public.research_cell(r.certificate),
      public.research_cell(r.weeks_to_certificate), public.research_cell(r.stops_done::text), public.research_cell(r.lessons_done::text),
      public.research_cell(r.theory_score_band), public.research_cell(r.theory_passed), public.research_cell(r.hazards_passed),
      public.research_cell(r.reading_passed), public.research_cell(r.practice_trial_done), public.research_cell(r.xp_band),
      public.research_wave_cells(r.w1), public.research_wave_cells(r.w6), public.research_wave_cells(r.w12)) as line
    from pg_temp.research_rows r where r.keep) z;

  -- aggregates.csv: counts per course group from the kept rows. A count from 1 to k-1 is not shown; when that leaves
  -- one hidden cell in a measure, the next smallest is hidden too (so it cannot be worked out from the total).
  -- With noise, every count shown gets a random whole number from -2 to +2 added (never below 0); the manifest says so.
  create temporary table research_agg on commit drop as
  with long as (
    select r.g_course grp, m.measure, m.val from pg_temp.research_rows r,
      lateral (values ('people', 'all'), ('test_passed', r.test_passed), ('certificate', r.certificate),
                      ('weeks_to_certificate', coalesce(r.weeks_to_certificate, 'no_certificate')),
                      ('w1_status', r.w1 ->> 'status'), ('w1_still_have', coalesce(r.w1 ->> 'still_have', 'not_answered')),
                      ('w1_vet_registered', coalesce(r.w1 ->> 'vet_registered', 'not_answered')), ('w1_insured', coalesce(r.w1 ->> 'insured', 'not_answered')),
                      ('w6_status', r.w6 ->> 'status'), ('w6_still_have', coalesce(r.w6 ->> 'still_have', 'not_answered')),
                      ('w6_vet_registered', coalesce(r.w6 ->> 'vet_registered', 'not_answered')), ('w6_insured', coalesce(r.w6 ->> 'insured', 'not_answered')),
                      ('w12_status', r.w12 ->> 'status'), ('w12_still_have', coalesce(r.w12 ->> 'still_have', 'not_answered')),
                      ('w12_vet_registered', coalesce(r.w12 ->> 'vet_registered', 'not_answered')), ('w12_insured', coalesce(r.w12 ->> 'insured', 'not_answered'))) m(measure, val)
    where r.keep
  )
  select grp, measure, val, count(*)::integer as cnt, count(*) between 1 and s.k - 1 as hidden from long group by grp, measure, val;
  update pg_temp.research_agg a set hidden = true
    from (select distinct on (x.grp, x.measure) x.grp, x.measure, x.val from pg_temp.research_agg x
          where not x.hidden and x.measure <> 'people'
            and (select count(*) from pg_temp.research_agg y where y.grp = x.grp and y.measure = x.measure and y.hidden) = 1
          order by x.grp, x.measure, x.cnt, x.val) z
    where a.grp = z.grp and a.measure = z.measure and a.val = z.val;
  select concat_ws(',', public.research_cell('course_group'), public.research_cell('measure'), public.research_cell('value'), public.research_cell('count'), public.research_cell('note'))
      || E'\r\n' || coalesce(string_agg(concat_ws(',', public.research_cell(grp), public.research_cell(measure), public.research_cell(val),
           public.research_cell(case when hidden then '' when noise then greatest(0, cnt + floor(random() * 5)::integer - 2)::text else cnt::text end),
           public.research_cell(case when hidden then 'fewer than ' || s.k || ' (or hidden so a small count cannot be worked out)' when noise then 'noise added' else '' end)),
         E'\r\n' order by grp, measure, val), '') || E'\r\n'
    into agg from pg_temp.research_agg;

  -- data-dictionary.md
  select concat_ws(E'\n',
    '# Research dataset: data dictionary', '',
    'Export ' || eid || ', generated ' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ' (UTC). Data-sharing agreement: ' || ref || '.', '',
    '## Who is in it', '',
    'Only people who gave the separate research consent in the app, confirmed they are 18 or over, were signed in, and had not withdrawn when this export was made. Staff accounts are left out. One row per person. Everything is self-reported or recorded by the app; nothing has been checked against vet, insurance or microchip records.', '',
    '## De-identification', '',
    '- No names, email addresses, account ids, free text, postcodes, or dates finer than a month.',
    '- study_id is random for this export only. It is not the account id and cannot be linked to it or to any other export.',
    '- k-anonymity with k = ' || s.k || ' on the quasi-identifiers course, place, age_band and start_month: every combination of their values in the file is shared by at least ' || s.k || ' people.',
    '- Generalisation used in this export: course as ' || (gen ->> 'course') || '; place as ' || (gen ->> 'place') || '; age_band as ' || (gen ->> 'age_band') || '; start_month as ' || (gen ->> 'start_month') || '.',
    '- People left out (suppressed) because they were in a group smaller than k: ' || (n - kept) || ' of ' || n || '.',
    '- Row-level data has no random noise added. ' || case when noise then 'aggregates.csv has small random noise (a whole number from -2 to +2) on every count shown.' else 'aggregates.csv has no noise.' end,
    '- aggregates.csv hides counts from 1 to ' || (s.k - 1) || ', and one more count in a measure when only one would otherwise be hidden.', '',
    '## Columns of research-data.csv', '',
    '| Column | Meaning | Values |', '|---|---|---|',
    (select string_agg('| ' || f.name || ' | ' || replace(f.about, '|', '/') || ' | ' || replace(f.vals, '|', '/') || ' |', E'\n' order by f.pos) from public.research_fields() f), '',
    '## Columns of aggregates.csv', '',
    '| Column | Meaning |', '|---|---|',
    '| course_group | The course column as generalised in this export. |',
    '| measure | people (everyone in the group), test_passed, certificate, weeks_to_certificate, and per check-in wave the status, still_have, vet_registered and insured answers. |',
    '| value | The answer counted. not_answered means the question was left blank or the check-in not answered. |',
    '| count | How many people. Empty when hidden. |',
    '| note | Why a count is hidden, or that noise was added. |', '',
    '## Reading the data', '',
    '- People who agree to research use, sign in and answer check-ins are likely to differ from those who do not. Report response rates alongside any figure.',
    '- There is no comparison group. These data cannot show that the course caused any outcome.',
    '- Later check-in waves are answered by fewer, different people: do not read differences between waves as change in the same people unless the analysis is limited to people who answered both.')
    into dict;

  insert into public.research_exports (id, actor_email, agreement_ref, k, max_suppress_pct, people, rows_out, suppressed, generalisation,
                                       consent_versions, aggregate_noise, csv_sha256, aggregates_sha256, dictionary_sha256)
    values (eid, (select u.email from auth.users u where u.id = auth.uid()), ref, s.k, s.max_suppress_pct, n, kept, n - kept, gen, versions, noise,
            encode(extensions.digest(convert_to(csv, 'UTF8'), 'sha256'), 'hex'), encode(extensions.digest(convert_to(agg, 'UTF8'), 'sha256'), 'hex'),
            encode(extensions.digest(convert_to(dict, 'UTF8'), 'sha256'), 'hex'));
  insert into public.research_inclusions (export_id, user_id)
    select eid, x.user_id from public.research_source x
    where public.research_study_id(x.user_id) in (select r.study_id from pg_temp.research_rows r where r.keep);
  perform set_config('research.salt', '', true);   -- the key is gone: the study ids can no longer be made again

  manifest := jsonb_build_object(
    'format', 'trial-run-research-v1', 'export_id', eid, 'generated_on', to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
    'data_sharing_agreement', ref, 'k', s.k, 'max_suppression_pct', s.max_suppress_pct,
    'people_consenting', n, 'rows', kept, 'suppressed', n - kept, 'equivalence_classes', classes, 'smallest_class', smallest,
    'quasi_identifiers', jsonb_build_array('course', 'place', 'age_band', 'start_month'), 'generalisation', gen,
    'consent_versions', versions,
    'aggregate_noise', jsonb_build_object('applied', noise, 'method', case when noise then 'uniform whole number from -2 to +2 added to each count shown in aggregates.csv, never below 0' else 'none' end,
                                          'row_level', 'never'),
    'files', jsonb_build_object(
      'research-data.csv', encode(extensions.digest(convert_to(csv, 'UTF8'), 'sha256'), 'hex'),
      'aggregates.csv', encode(extensions.digest(convert_to(agg, 'UTF8'), 'sha256'), 'hex'),
      'data-dictionary.md', encode(extensions.digest(convert_to(dict, 'UTF8'), 'sha256'), 'hex')),
    'hash_algorithm', 'SHA-256 of the UTF-8 bytes of each file',
    'notes', jsonb_build_array(
      'Withdrawals after this date remove people from later exports only. This file cannot be recalled; the recipient must not try to re-identify anyone (see the data-sharing agreement).',
      'Self-reported answers from people who chose to take part: no causal claims.'));
  manifest_text := jsonb_pretty(manifest) || E'\n';
  update public.research_exports set manifest_sha256 = encode(extensions.digest(convert_to(manifest_text, 'UTF8'), 'sha256'), 'hex') where id = eid;
  perform public.admin_log('research_export', 'research_export', eid::text, ref,
    jsonb_build_object('rows', kept, 'suppressed', n - kept, 'k', s.k, 'aggregate_noise', noise,
                       'manifest_sha256', encode(extensions.digest(convert_to(manifest_text, 'UTF8'), 'sha256'), 'hex')));
  drop table if exists pg_temp.research_rows;
  drop table if exists pg_temp.research_agg;
  return jsonb_build_object('export_id', eid,
    'report', jsonb_build_object('people', n, 'rows', kept, 'suppressed', n - kept, 'k', s.k, 'generalisation', gen,
                                 'equivalence_classes', classes, 'smallest_class', smallest, 'consent_versions', versions, 'aggregate_noise', noise),
    'files', jsonb_build_object('research-data.csv', csv, 'aggregates.csv', agg, 'data-dictionary.md', dict, 'manifest.json', manifest_text));
end;
$$;

revoke execute on function public.admin_research_export(text, boolean) from public, anon, authenticated;
grant execute on function public.admin_research_export(text, boolean) to authenticated;
