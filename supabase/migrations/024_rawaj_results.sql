-- ============================================================
-- 024_rawaj_results.sql
-- The two figures Rawaj (the agency that runs QatliA's visibility) shows on
-- its client dashboard, so it no longer asks for them every month:
--   * signups      accounts created in the period;
--   * new_clients  accounts whose FIRST payment falls in the period.
--
-- A payment is what admin_kpis counts since 023: a ledger row keyed
-- 'manual:%', 'creem:%' or 'cs:%' that has no 'purchase_refund:' row. Free
-- credits (sign-up, referral rewards, admin gifts) are not payments.
--
-- The period is two calendar days in Casablanca time, both included. Only
-- counts leave the database: no id, no e-mail, no amount.
--
-- Called by /api/rawaj/results with the service role. Additive, safe to re-run.
-- REQUIRES 023 (refunded purchases).
-- ============================================================

CREATE OR REPLACE FUNCTION public.rawaj_results(p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH b AS (
    SELECT
      p_from::timestamp AT TIME ZONE 'Africa/Casablanca'       AS starts_at,
      (p_to + 1)::timestamp AT TIME ZONE 'Africa/Casablanca'   AS ends_at
  ),
  first_payment AS (
    SELECT t.user_id, min(t.created_at) AS paid_at
    FROM public.credit_transactions t
    WHERE (t.stripe_payment_id LIKE 'manual:%'
        OR t.stripe_payment_id LIKE 'creem:%'
        OR t.stripe_payment_id LIKE 'cs:%')
      AND NOT EXISTS (
        SELECT 1 FROM public.credit_transactions r
        WHERE r.stripe_payment_id = 'purchase_refund:' || t.stripe_payment_id
      )
    GROUP BY t.user_id
  )
  SELECT jsonb_build_object(
    'signups', (
      SELECT count(*) FROM auth.users u, b
      WHERE u.created_at >= b.starts_at AND u.created_at < b.ends_at
    ),
    'new_clients', (
      SELECT count(*) FROM first_payment f, b
      WHERE f.paid_at >= b.starts_at AND f.paid_at < b.ends_at
    )
  );
$$;

REVOKE ALL ON FUNCTION public.rawaj_results(DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rawaj_results(DATE, DATE) TO service_role;

-- Check after applying (SQL editor):
--   SELECT public.rawaj_results('2026-10-26', '2026-11-25');
