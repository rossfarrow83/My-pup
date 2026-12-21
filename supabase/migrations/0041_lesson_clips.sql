-- Trial Run: draft lesson clips (lessonClips flag; docs/lesson-clips.md). Runs after 0014 (usage statistics). Nothing
-- else depends on it.
--
-- The clips themselves are static files in the app (www/video/lessons/); there are no tables here. This adds only the
-- two usage statistics events the app sends about them, so the first-party store accepts them:
--   lesson_clip_play       a draft lesson clip starts playing: the course (puppy or kitten) and the lesson number
--   lesson_clip_complete   it plays to the end: the same two
-- Short codes and a number only: never the clip's words, a time of day or anything about the person. Like every event,
-- only from people who agreed to usage statistics, under the random install id (0014).

-- The events (www/js/app/features/analytics/catalogue.js and docs/analytics.md list them too).
insert into public.analytics_catalogue (event, props) values
  ('lesson_clip_play', '{"course":"id","lesson":"int"}'),
  ('lesson_clip_complete', '{"course":"id","lesson":"int"}')
on conflict (event) do update set props = excluded.props;
