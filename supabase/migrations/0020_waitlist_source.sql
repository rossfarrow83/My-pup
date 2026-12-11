-- 0020: which page a waitlist sign-up came from. back.html's "Tell me when it launches" (the Kickstarter page) sends
-- source 'kickstarter' through the email Worker's /forms/waitlist (worker/email/src/store.ts, WAITLIST_SOURCES), which
-- saves the row with the service role. join.html sends no source, so its rows keep source null, as before.
-- The public insert grant (0001) is not widened: only the Worker sets source. Read it in the Supabase dashboard, for
-- example: select email, first_name, created_at from public.waitlist where source = 'kickstarter';
-- Apply this before deploying a Worker that sends source, or the Kickstarter sign-ups fail (unknown column).
alter table public.waitlist add column if not exists source text
  check (source in ('join', 'kickstarter'));
