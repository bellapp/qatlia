-- ============================================================
-- 026_public_stats.sql
-- The landing page's key figures (all-time totals), in one call:
--   * users          — accounts in auth.users (as admin_kpis counts sign-ups);
--   * plans          — saved cutting plans, one per job: every optimization
--                      run inserts a new projects row (POST /api/projects
--                      never updates), so a re-run of the same cut list by the
--                      same account is counted once. The key is the account
--                      and the md5 of options_json->'pieces' (jsonb text is
--                      canonical); a row without a pieces array counts alone;
--   * plan_saves     — every saved row, re-runs included;
--   * sheets_read    — cut-list photos read: the reads of every scan group
--                      (018), plus the paid vision reads made before the
--                      first scan group existed, plus the WhatsApp bot's
--                      successful reads (019). image_extractions is never
--                      written and is not read;
--   * offcuts        — reusable offcuts (isReusable) of the latest saved plan
--                      of each job: their count as stored, and their area in
--                      m², per panel never more than the panel area minus its
--                      used area (reusableOffcutM2 in
--                      src/lib/whatsapp/photo-summary.ts). 1D plans (bars) are
--                      left out: their « offcut » is a bar length.
-- Their value in MAD is computed by the app from reusable_m2, with the same
-- average panel price as the WhatsApp bot (AVERAGE_PANEL_PRICE_MAD).
--
-- The JSON walk never raises: a missing key, a null, a string where a number
-- or an array is expected all count as nothing.
--
-- Read by the landing page through the service role (src/lib/stats/
-- public-stats.ts), cached one day. Client roles get nothing.
--
-- REQUIRES 018 (scan_groups) and 019 (whatsapp_photo_reads).
-- One transaction, safe to re-run.
-- Rollback: DROP FUNCTION IF EXISTS public.public_stats();
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.public_stats()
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

REVOKE ALL ON FUNCTION public.public_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_stats() TO service_role;

COMMIT;

-- Check after applying:
--   SELECT public.public_stats();
