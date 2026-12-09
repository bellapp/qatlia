-- Owner alerts (2026-12-09): the time each kind of alert last went to the
-- owner on WhatsApp (src/lib/alerts/owner-alert.ts), so every server instance
-- holds the same alert back for 6 hours, and asks OpenRouter for the key's
-- balance at most once an hour (kind 'openrouter_balance_check').
--
-- Only the server uses it, with the service role. Client roles get nothing:
-- RLS is on, there is no policy, and every client grant is revoked (same as 019).

CREATE TABLE IF NOT EXISTS public.owner_alerts (
  kind    TEXT PRIMARY KEY,
  last_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.owner_alerts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.owner_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.owner_alerts TO service_role;
