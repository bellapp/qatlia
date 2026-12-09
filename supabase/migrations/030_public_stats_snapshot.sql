-- ============================================================
-- 030_public_stats_snapshot.sql
-- The landing page's key figures, read from a stored snapshot.
--
-- Why: public_stats() (026) computed the figures on every call, and the
-- computation reads the whole options_json of every saved plan (53 MB for 760
-- plans on 2026-12-09). Through the API a statement is cancelled after 8 s
-- (statement_timeout of the authenticator role), and the site calls the
-- function from several pages at once: on 2026-12-09 every call was cancelled
-- (57014), so the landing page hid its « Chiffres clés ».
--
-- Now the figures are computed in the database, once a day, and the site
-- reads one row:
--   * public_stats_compute() — the computation of 026, body unchanged. No
--                              API role can call it;
--   * public_stats_snapshot  — one row: the figures last computed;
--   * public_stats_refresh() — computes the figures and stores them. Run by
--                              pg_cron every day at 03:15 UTC, inside the
--                              database, where the API timeout does not apply.
--                              No API role can call it;
--   * public_stats()         — returns the stored figures. Same name, same
--                              JSON, same grants as 026: the app does not
--                              change. « computed_at » in the JSON is the time
--                              of the computation, not of the read.
--
-- The migration fills the snapshot itself, so public_stats() answers as soon
-- as it is applied. If the daily job ever stops, the page keeps the last
-- figures instead of hiding them.
--
-- Enables the pg_cron extension (Supabase Cron) if it is not enabled yet.
--
-- REQUIRES 026 (and so 018, 019).
-- One transaction, safe to re-run: the job is replaced by name.
-- Rollback:
--   SELECT cron.unschedule('public-stats-refresh');
--   then apply 026 again (it puts the computing public_stats() back), and
--   DROP FUNCTION IF EXISTS public.public_stats_refresh();
--   DROP FUNCTION IF EXISTS public.public_stats_compute();
--   DROP TABLE IF EXISTS public.public_stats_snapshot;
-- ============================================================

BEGIN;

-- Supabase Cron, as its install guide enables it from SQL.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;

CREATE TABLE IF NOT EXISTS public.public_stats_snapshot (
  -- One row at most: the key can only be TRUE.
  id           BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  -- What public_stats() returns.
  stats        JSONB NOT NULL,
  refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Read and written by the functions below only (SECURITY DEFINER): RLS is on,
-- there is no policy, and every API role loses its default grants.
ALTER TABLE public.public_stats_snapshot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_stats_snapshot FROM PUBLIC, anon, authenticated, service_role;

-- The computation of 026, moved here without a change.
CREATE OR REPLACE FUNCTION public.public_stats_compute()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH saved AS (
    SELECT
      p.id,
      p.created_at,
      p.options_json -> 'result' AS result,
      CASE
        WHEN jsonb_typeof(p.options_json -> 'pieces') = 'array'
          THEN p.user_id::text || ':' || md5((p.options_json -> 'pieces')::text)
        ELSE p.id::text
      END AS job_key
    FROM public.projects p
  ),
  jobs AS (
    SELECT DISTINCT ON (s.job_key) s.job_key, s.result
    FROM saved s
    ORDER BY s.job_key, s.created_at DESC NULLS LAST, s.id
  ),
  panels AS (
    SELECT e.value AS panel
    FROM jobs j
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(j.result -> 'sheets') = 'array'
         AND COALESCE(j.result ->> 'cutMode', '2d') <> '1d'
          THEN j.result -> 'sheets'
        ELSE '[]'::jsonb
      END
    ) AS e(value)
  ),
  panel_offcuts AS (
    SELECT
      oc.n,
      LEAST(oc.area_cm2, free.cm2) AS area_cm2
    FROM panels pn
    CROSS JOIN LATERAL (
      SELECT GREATEST(0,
        CASE
          WHEN jsonb_typeof(pn.panel -> 'width') = 'number' AND jsonb_typeof(pn.panel -> 'height') = 'number'
            THEN (pn.panel -> 'width')::numeric * (pn.panel -> 'height')::numeric
               - CASE WHEN jsonb_typeof(pn.panel -> 'usedArea') = 'number' THEN (pn.panel -> 'usedArea')::numeric ELSE 0 END
          -- A panel of unknown size gives no area.
          ELSE 0
        END
      ) AS cm2
    ) free
    CROSS JOIN LATERAL (
      SELECT count(*) AS n, COALESCE(sum(d.w * d.h), 0) AS area_cm2
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(pn.panel -> 'offcuts') = 'array' THEN pn.panel -> 'offcuts' ELSE '[]'::jsonb END
      ) AS o(value)
      CROSS JOIN LATERAL (
        SELECT
          CASE WHEN jsonb_typeof(o.value -> 'width') = 'number' THEN (o.value -> 'width')::numeric ELSE 0 END AS w,
          CASE WHEN jsonb_typeof(o.value -> 'height') = 'number' THEN (o.value -> 'height')::numeric ELSE 0 END AS h
      ) d
      WHERE o.value -> 'isReusable' = 'true'::jsonb
        AND d.w > 0
        AND d.h > 0
    ) oc
  )
  SELECT jsonb_build_object(
    'users', (SELECT count(*) FROM auth.users),
    'plans', (SELECT count(*) FROM jobs),
    'plan_saves', (SELECT count(*) FROM saved),
    'sheets_read', (
      (SELECT COALESCE(sum(g.reads_used), 0) FROM public.scan_groups g)
      + (
        SELECT count(*) FROM public.credit_transactions t
        WHERE t.type = 'usage'
          AND t.reason = 'vision'
          -- No scan group yet: every vision read counts.
          AND t.created_at < COALESCE((SELECT min(g.created_at) FROM public.scan_groups g), 'infinity'::timestamptz)
      )
      + (SELECT count(*) FROM public.whatsapp_photo_reads w WHERE w.status = 'ok')
    ),
    'offcuts', (
      SELECT jsonb_build_object(
        'count', COALESCE(sum(po.n), 0),
        'reusable_m2', round(COALESCE(sum(po.area_cm2), 0) / 10000, 2)
      )
      FROM panel_offcuts po
    ),
    'computed_at', now()
  );
$$;

-- Computes the figures and stores them in the single row; returns them.
CREATE OR REPLACE FUNCTION public.public_stats_refresh()
RETURNS JSONB
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.public_stats_snapshot AS s (id, stats, refreshed_at)
  VALUES (TRUE, public.public_stats_compute(), now())
  ON CONFLICT (id) DO UPDATE SET stats = EXCLUDED.stats, refreshed_at = EXCLUDED.refreshed_at
  RETURNING s.stats;
$$;

-- What the landing page calls: the stored figures (NULL before a first refresh).
CREATE OR REPLACE FUNCTION public.public_stats()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.stats FROM public.public_stats_snapshot s WHERE s.id;
$$;

REVOKE ALL ON FUNCTION public.public_stats_compute() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.public_stats_refresh() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.public_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_stats() TO service_role;

-- The first figures, now.
SELECT public.public_stats_refresh();

-- Then every day at 03:15 UTC. The job is replaced when it already exists.
SELECT cron.schedule('public-stats-refresh', '15 3 * * *', 'SELECT public.public_stats_refresh()');

COMMIT;

-- Check after applying:
--   SELECT public.public_stats();
--   SELECT jobname, schedule, active FROM cron.job;
-- The next day:
--   SELECT status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;
