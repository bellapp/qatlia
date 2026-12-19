-- ============================================================
-- 032_whatsapp_accounts.sql
-- WhatsApp accounts (spec docs/superpowers/specs/2026-12-19-whatsapp-comptes-design.md):
--   * every number that sends a sheet gets a real QatliA account (auth user,
--     profile, the 20 credits of the profiles.credits default), linked here;
--   * each plan the bot sends uses that account's credits (1 per photo read,
--     the typed lists through cover_plan_list of 031), and becomes a project;
--   * a number may now have many reads: the « one read per number » index of
--     019 goes.
--
-- The bot turns its account mode on when it can read whatsapp_accounts:
-- before this file is applied it keeps the free-read rules of 019.
--
-- The webhook only, with the service role: RLS on, no policy, every client
-- grant revoked (same as 016 and 019).
--
-- REQUIRES 016 (whatsapp_contacts), 019 (whatsapp_photo_reads) and 005
-- (credit_transactions.stripe_payment_id unique index): a LANGUAGE sql body is
-- checked when the function is created.
--
-- Safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_accounts (
  wa_id      TEXT PRIMARY KEY REFERENCES public.whatsapp_contacts(wa_id) ON DELETE CASCADE,
  -- An account deleted by the admin takes its link: the next sheet makes a new one.
  user_id    UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_accounts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.whatsapp_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.whatsapp_accounts TO service_role;

-- The account a read was made for (and charged to), and the project it became.
ALTER TABLE public.whatsapp_photo_reads ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.whatsapp_photo_reads ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL;

-- A number with an account sends as many sheets as its credits pay for, and
-- two photos sent together are read side by side.
DROP INDEX IF EXISTS public.whatsapp_photo_reads_one_per_number;

-- Takes the credit of one read, once: the ledger key is the read, so a read
-- charged again (a webhook delivered twice, a read started again) costs
-- nothing more. Under the profile row lock every credit movement takes.
--   already charged -> success, charged 0, balance
--   no credit       -> INSUFFICIENT_CREDITS, balance
--   else            -> success, charged 1, balance after
CREATE OR REPLACE FUNCTION public.whatsapp_charge_read(
  p_user_id UUID,
  p_read_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key     TEXT := 'whatsapp:' || p_read_id;
  v_current INT;
  v_new     INT;
BEGIN
  SELECT credits INTO v_current
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_current IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'PROFILE_NOT_FOUND');
  END IF;

  IF EXISTS (SELECT 1 FROM public.credit_transactions WHERE stripe_payment_id = v_key) THEN
    RETURN jsonb_build_object('success', true, 'charged', 0, 'balance', v_current);
  END IF;

  IF v_current < 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INSUFFICIENT_CREDITS', 'balance', v_current);
  END IF;

  UPDATE public.profiles
  SET credits = credits - 1,
      updated_at = now()
  WHERE id = p_user_id
  RETURNING credits INTO v_new;

  INSERT INTO public.credit_transactions (user_id, type, amount, balance_after, description, reason, stripe_payment_id)
  VALUES (p_user_id, 'usage', -1, v_new, 'Fiche lue sur WhatsApp', 'whatsapp', v_key);

  RETURN jsonb_build_object('success', true, 'charged', 1, 'balance', v_new);
END;
$$;

-- The account a number already has: the one the bot made for it (its email),
-- else the newest sign-up from one of its plan links (/w/<code>, the code in
-- user_metadata, as 021 finds it). Null when none.
CREATE OR REPLACE FUNCTION public.whatsapp_existing_user(p_wa_id TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id
  FROM auth.users AS u
  WHERE u.email = p_wa_id || '@whatsapp.qatlia.ma'
     OR u.raw_user_meta_data->>'whatsapp_code' IN (
          SELECT r.code
          FROM public.whatsapp_photo_reads AS r
          WHERE r.wa_id = p_wa_id AND r.code IS NOT NULL
        )
  ORDER BY COALESCE(u.email = p_wa_id || '@whatsapp.qatlia.ma', false) DESC, u.created_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_charge_read(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_charge_read(UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.whatsapp_existing_user(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_existing_user(TEXT) TO service_role;
