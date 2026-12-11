-- 0016: the follow-up 0012's security review asked for. 0014 (usage statistics) came after 0012, so its sequence kept
-- Supabase's default grants. Events are only written by analytics_ingest() (security definer, as the owner), so nobody
-- else needs the sequence. Run after 0014.
revoke all on sequence public.analytics_events_id_seq from anon, authenticated;
