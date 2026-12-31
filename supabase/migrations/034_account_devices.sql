-- ============================================================
-- 034_account_devices.sql
-- Accounts opened on the same device (owner, 31/12/2026): an artisan who used
-- up the free credits may open a second account with another Gmail address.
-- This records which accounts are opened in the same browser, and the back
-- office shows it. It changes no credit and blocks nobody: the owner watches
-- first, and decides later whether the gift should change.
--
--   * account_devices: one row per (browser, account). device_id is a random
--     id kept in a cookie (src/lib/device.ts), set once an account is open: no
--     fingerprint of the machine, no IP address;
--   * record_account_device: called by POST /api/device for the session's
--     account. It also deletes the rows not seen for 13 months, the time the
--     privacy policy gives;
--   * admin_shared_devices: for some accounts, the other accounts seen on the
--     same devices. An account merged into another one (033, merged_into) is
--     left out: that person linked their WhatsApp and Google accounts, as asked.
--
-- A shared device is a hint, not a proof: a workshop's computer may serve
-- several people.
--
-- Before this file is applied, the route answers 503 without setting a cookie
-- and the back office shows nothing. The service role only: RLS on, no policy,
-- every client grant revoked. Additive. Safe to re-run.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.account_devices (
  device_id     UUID NOT NULL,
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, user_id)
);

CREATE INDEX IF NOT EXISTS account_devices_user_id_idx ON public.account_devices (user_id);
CREATE INDEX IF NOT EXISTS account_devices_last_seen_at_idx ON public.account_devices (last_seen_at);

ALTER TABLE public.account_devices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.account_devices FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_devices TO service_role;

CREATE OR REPLACE FUNCTION public.record_account_device(p_user_id UUID, p_device_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.account_devices WHERE last_seen_at < now() - interval '13 months';
  INSERT INTO public.account_devices (device_id, user_id)
  VALUES (p_device_id, p_user_id)
  ON CONFLICT (device_id, user_id) DO UPDATE SET last_seen_at = now();
$$;

CREATE OR REPLACE FUNCTION public.admin_shared_devices(p_user_ids UUID[])
RETURNS TABLE (
  user_id            UUID,
  other_id           UUID,
  other_email        TEXT,
  other_name         TEXT,
  other_signed_up_at TIMESTAMPTZ,
  -- When the other account was last open on a device of this one.
  other_seen_at      TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    mine.user_id,
    u.id,
    u.email::TEXT,
    COALESCE(pf.full_name, u.raw_user_meta_data->>'full_name'),
    u.created_at,
    max(other.last_seen_at)
  FROM public.account_devices mine
  JOIN public.account_devices other ON other.device_id = mine.device_id AND other.user_id <> mine.user_id
  JOIN auth.users u ON u.id = other.user_id
  LEFT JOIN public.profiles pf ON pf.id = u.id
  WHERE mine.user_id = ANY (p_user_ids)
    AND NOT (COALESCE(u.raw_user_meta_data, '{}'::jsonb) ? 'merged_into')
  GROUP BY mine.user_id, u.id, u.email, pf.full_name, u.raw_user_meta_data, u.created_at
  ORDER BY mine.user_id, u.created_at, u.id;
$$;

REVOKE ALL ON FUNCTION public.record_account_device(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_account_device(UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.admin_shared_devices(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_shared_devices(UUID[]) TO service_role;

COMMIT;

-- Check after applying (SQL editor):
--   SELECT count(*) FROM public.account_devices;   -- grows as clients open the site
