-- ============================================================
-- 029_admin_indicators_user_credits.sql
-- admin_indicators() of migration 028, with the credits each client used
-- (owner request, 2026-12-09, on the « Débitages par client et par jour »
-- table). Every row of « users » gains:
--
--   * credits      — credits the client used over the 7 days of the table;
--   * credit_days  — the same, one figure per day of « week », oldest first.
--
-- A credit used is a usage row of the ledger, as « credits » per day in 028
-- and « credits_used_d30 » in admin_kpis. The clients listed are still the 25
-- who made the most cutting jobs: a client who only read photos is not added.
--
-- Everything else is migration 028, unchanged.
--
-- Read by src/lib/admin/indicators.ts through the service role. Client roles
-- get nothing. Reads only: no table, no other function is touched.
--
-- REQUIRES 018 (scan_groups) and 019 (whatsapp_photo_reads).
-- One transaction, safe to re-run.
-- Rollback: run 028 again. The page reads both shapes: without the two new
-- figures it shows « — » for the client's credits.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_indicators()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH b AS (
    SELECT
      now() AS now_ts,
      (now() AT TIME ZONE 'Africa/Casablanca')::date AS today
  ),
  days AS (
    SELECT gs::date AS day
    FROM b, generate_series(b.today - 13, b.today, interval '1 day') AS gs
  ),
  accounts AS (
    SELECT
      u.id,
      u.created_at,
      (u.created_at AT TIME ZONE 'Africa/Casablanca')::date AS day,
      COALESCE(NULLIF(lower(btrim(u.raw_user_meta_data ->> 'signup_source')), ''), '') AS source
    FROM auth.users u
  ),
  payments AS (
    SELECT t.user_id, min(t.created_at) AS first_at
    FROM public.credit_transactions t
    WHERE (t.stripe_payment_id LIKE 'manual:%'
       OR t.stripe_payment_id LIKE 'creem:%'
       OR t.stripe_payment_id LIKE 'cs:%')
      AND NOT EXISTS (
        SELECT 1 FROM public.credit_transactions r
        WHERE r.stripe_payment_id = 'purchase_refund:' || t.stripe_payment_id
      )
    GROUP BY t.user_id
  ),
  first_read AS (
    SELECT t.user_id, min(t.created_at) AS first_at
    FROM public.credit_transactions t
    WHERE t.type = 'usage' AND t.reason = 'vision'
    GROUP BY t.user_id
  ),
  first_plan AS (
    SELECT p.user_id, min(p.created_at) AS first_at
    FROM public.projects p
    GROUP BY p.user_id
  ),
  -- One row per account, day and cut list, over the 14 days shown.
  jobs AS (
    SELECT DISTINCT
      p.user_id,
      (p.created_at AT TIME ZONE 'Africa/Casablanca')::date AS day,
      CASE
        WHEN jsonb_typeof(p.options_json -> 'pieces') = 'array'
          THEN md5((p.options_json -> 'pieces')::text)
        ELSE p.id::text
      END AS job_key
    FROM public.projects p, b
    WHERE p.created_at >= b.now_ts - interval '15 days'
  ),
  user_days AS (
    SELECT j.user_id, j.day, count(*) AS jobs
    FROM jobs j
    GROUP BY j.user_id, j.day
  ),
  week AS (
    SELECT gs::date AS day
    FROM b, generate_series(b.today - 6, b.today, interval '1 day') AS gs
  ),
  busiest AS (
    SELECT ud.user_id, sum(ud.jobs) AS total
    FROM user_days ud, b
    WHERE ud.day >= b.today - 6
    GROUP BY ud.user_id
    ORDER BY sum(ud.jobs) DESC, ud.user_id
    LIMIT 25
  ),
  -- Credits used per busiest client and day, over the 7 days of the table.
  user_credit_days AS (
    SELECT t.user_id, (t.created_at AT TIME ZONE 'Africa/Casablanca')::date AS day, -sum(t.amount) AS credits
    FROM public.credit_transactions t, b
    WHERE t.type = 'usage'
      AND t.created_at >= b.now_ts - interval '8 days'
      AND t.user_id IN (SELECT bz.user_id FROM busiest bz)
    GROUP BY t.user_id, (t.created_at AT TIME ZONE 'Africa/Casablanca')::date
  ),
  months AS (
    SELECT
      to_char(gs, 'YYYY-MM') AS month,
      gs AT TIME ZONE 'Africa/Casablanca' AS starts_at,
      (gs + interval '1 month') AT TIME ZONE 'Africa/Casablanca' AS ends_at
    FROM generate_series(
      date_trunc('month', now() AT TIME ZONE 'Africa/Casablanca') - interval '5 months',
      date_trunc('month', now() AT TIME ZONE 'Africa/Casablanca'),
      interval '1 month'
    ) AS gs
  ),
  funnel AS (
    SELECT
      a.id,
      a.created_at,
      a.source,
      fr.first_at AS read_at,
      fp.first_at AS plan_at,
      pay.first_at AS paid_at
    FROM accounts a
    LEFT JOIN first_read fr ON fr.user_id = a.id
    LEFT JOIN first_plan fp ON fp.user_id = a.id
    LEFT JOIN payments pay ON pay.user_id = a.id
  )
  SELECT jsonb_build_object(
    'daily', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'day', to_char(d.day, 'YYYY-MM-DD'),
        'signups', (SELECT count(*) FROM accounts a WHERE a.day = d.day),
        'reads', (
          SELECT count(*) FROM public.credit_transactions t
          WHERE t.type = 'usage' AND t.reason = 'vision'
            AND (t.created_at AT TIME ZONE 'Africa/Casablanca')::date = d.day
        ),
        'images', (
          SELECT COALESCE(sum(g.reads_used), 0) FROM public.scan_groups g
          WHERE (g.created_at AT TIME ZONE 'Africa/Casablanca')::date = d.day
        ) + (
          SELECT count(*) FROM public.credit_transactions t
          WHERE t.type = 'usage' AND t.reason = 'vision'
            AND (t.created_at AT TIME ZONE 'Africa/Casablanca')::date = d.day
            -- No scan group yet: every vision read is one image.
            AND t.created_at < COALESCE((SELECT min(g.created_at) FROM public.scan_groups g), 'infinity'::timestamptz)
        ),
        'wa_images', (
          SELECT count(*) FROM public.whatsapp_photo_reads w
          WHERE w.status = 'ok'
            AND (w.created_at AT TIME ZONE 'Africa/Casablanca')::date = d.day
        ),
        'credits', (
          SELECT COALESCE(-sum(t.amount), 0) FROM public.credit_transactions t
          WHERE t.type = 'usage'
            AND (t.created_at AT TIME ZONE 'Africa/Casablanca')::date = d.day
        ),
        'jobs', (SELECT COALESCE(sum(ud.jobs), 0) FROM user_days ud WHERE ud.day = d.day),
        'cutters', (SELECT count(*) FROM user_days ud WHERE ud.day = d.day)
      ) ORDER BY d.day), '[]'::jsonb)
      FROM days d
    ),
    'users', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'user_id', bz.user_id,
        'email', (SELECT pf.email FROM public.profiles pf WHERE pf.id = bz.user_id),
        'name', (SELECT pf.full_name FROM public.profiles pf WHERE pf.id = bz.user_id),
        'total', bz.total,
        'days', (
          SELECT jsonb_agg(
            COALESCE((SELECT ud.jobs FROM user_days ud WHERE ud.user_id = bz.user_id AND ud.day = w.day), 0)
            ORDER BY w.day
          )
          FROM week w
        ),
        'credits', (
          SELECT COALESCE(sum(uc.credits), 0) FROM user_credit_days uc, b
          WHERE uc.user_id = bz.user_id AND uc.day >= b.today - 6
        ),
        'credit_days', (
          SELECT jsonb_agg(
            COALESCE((SELECT uc.credits FROM user_credit_days uc WHERE uc.user_id = bz.user_id AND uc.day = w.day), 0)
            ORDER BY w.day
          )
          FROM week w
        )
      ) ORDER BY bz.total DESC, bz.user_id), '[]'::jsonb)
      FROM busiest bz
    ),
    'week', (SELECT jsonb_agg(to_char(w.day, 'YYYY-MM-DD') ORDER BY w.day) FROM week w),
    'activation', (
      SELECT jsonb_build_object(
        'signups',   count(*),
        'read_24h',  count(*) FILTER (WHERE f.read_at < f.created_at + interval '24 hours'),
        'read_ever', count(*) FILTER (WHERE f.read_at IS NOT NULL),
        'plan_24h',  count(*) FILTER (WHERE f.plan_at < f.created_at + interval '24 hours'),
        'plan_ever', count(*) FILTER (WHERE f.plan_at IS NOT NULL),
        'paid',      count(*) FILTER (WHERE f.paid_at IS NOT NULL)
      )
      FROM funnel f, b
      WHERE f.created_at >= b.now_ts - interval '30 days'
    ),
    'cohorts', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'month', mo.month,
        'complete', mo.ends_at + interval '30 days' <= now(),
        'signups', (SELECT count(*) FROM funnel f WHERE f.created_at >= mo.starts_at AND f.created_at < mo.ends_at),
        'plan_7d', (
          SELECT count(*) FROM funnel f
          WHERE f.created_at >= mo.starts_at AND f.created_at < mo.ends_at
            AND f.plan_at < f.created_at + interval '7 days'
        ),
        'paid_30d', (
          SELECT count(*) FROM funnel f
          WHERE f.created_at >= mo.starts_at AND f.created_at < mo.ends_at
            AND f.paid_at < f.created_at + interval '30 days'
        )
      ) ORDER BY mo.month), '[]'::jsonb)
      FROM months mo
    ),
    'sources', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'source', s.source,
        'signups_d30', s.signups_d30,
        'plan_d30', s.plan_d30,
        'paid_d30', s.paid_d30,
        'signups_total', s.signups_total,
        'paid_total', s.paid_total
      ) ORDER BY s.signups_d30 DESC, s.signups_total DESC, s.source), '[]'::jsonb)
      FROM (
        SELECT
          f.source,
          count(*) FILTER (WHERE f.created_at >= b.now_ts - interval '30 days') AS signups_d30,
          count(*) FILTER (WHERE f.created_at >= b.now_ts - interval '30 days' AND f.plan_at IS NOT NULL) AS plan_d30,
          count(*) FILTER (WHERE f.created_at >= b.now_ts - interval '30 days' AND f.paid_at IS NOT NULL) AS paid_d30,
          count(*) AS signups_total,
          count(*) FILTER (WHERE f.paid_at IS NOT NULL) AS paid_total
        FROM funnel f, b
        GROUP BY f.source
      ) s
    )
  );
$$;

REVOKE ALL ON FUNCTION public.admin_indicators() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_indicators() TO service_role;

COMMIT;

-- Check after applying:
--   SELECT public.admin_indicators() -> 'users';
