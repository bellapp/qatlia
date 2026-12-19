-- ============================================================
-- 033_whatsapp_link.sql
-- Linking a site account and WhatsApp numbers
-- (spec docs/superpowers/specs/2026-12-19-whatsapp-connexion-design.md §3):
--   * an account may hold several numbers (owner, 19/12: a workshop's phones
--     share its credits and projects);
--   * a signed-in account makes a one-time code, the number sends « ربط CODE »
--     to the bot and confirms with ✅; the link is then `confirmed` and the
--     bot's login link may open that account (src/lib/whatsapp/login-link.ts);
--   * a number that already had a bot account brings it into the site account
--     (option C, owner 19/12): its projects and history move, only the credits
--     it bought follow, the gift is lost; the bot account is kept, marked and
--     blocked.
--
-- The bot and the site turn linking on when they can read
-- whatsapp_link_codes: before this file is applied nothing changes.
--
-- The service role only: RLS on, no policy, every client grant revoked.
-- REQUIRES 032 (whatsapp_accounts). Safe to re-run.
-- ============================================================

ALTER TABLE public.whatsapp_accounts DROP CONSTRAINT IF EXISTS whatsapp_accounts_user_id_key;

ALTER TABLE public.whatsapp_accounts ADD COLUMN IF NOT EXISTS confirmed BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS whatsapp_accounts_user_id_idx ON public.whatsapp_accounts (user_id);

CREATE TABLE IF NOT EXISTS public.whatsapp_link_codes (
  code       TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The number that sent « ربط CODE » and was asked ✅ / ❌.
  wa_id      TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_link_codes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.whatsapp_link_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.whatsapp_link_codes TO service_role;

-- Links the number to the code's account, once ✅ came from that number.
--   code missing, used, expired, or asked from another number -> CODE_INVALID
--   no account yet                    -> linked
--   already that account              -> already
--   an account that is not the bot's  -> OTHER_ACCOUNT (a real email, or Google)
--   a bot account                     -> merged into the code's account
CREATE OR REPLACE FUNCTION public.whatsapp_link_number(
  p_wa_id TEXT,
  p_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code      public.whatsapp_link_codes%ROWTYPE;
  v_target    UUID;
  v_bot       UUID;
  v_email     TEXT;
  v_bot_left  INT;
  v_bought    INT;
  v_moved     INT;
  v_projects  INT;
  v_new       INT;
BEGIN
  SELECT * INTO v_code FROM public.whatsapp_link_codes WHERE code = p_code FOR UPDATE;
  IF NOT FOUND OR v_code.used_at IS NOT NULL OR v_code.expires_at < now() OR v_code.wa_id IS DISTINCT FROM p_wa_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'CODE_INVALID');
  END IF;
  v_target := v_code.user_id;

  SELECT user_id INTO v_bot FROM public.whatsapp_accounts WHERE wa_id = p_wa_id FOR UPDATE;

  IF v_bot IS NULL THEN
    INSERT INTO public.whatsapp_accounts (wa_id, user_id, confirmed) VALUES (p_wa_id, v_target, true);
    UPDATE public.whatsapp_link_codes SET used_at = now() WHERE code = p_code;
    RETURN jsonb_build_object('ok', true, 'result', 'linked');
  END IF;

  IF v_bot = v_target THEN
    UPDATE public.whatsapp_accounts SET confirmed = true WHERE wa_id = p_wa_id;
    UPDATE public.whatsapp_link_codes SET used_at = now() WHERE code = p_code;
    RETURN jsonb_build_object('ok', true, 'result', 'already');
  END IF;

  -- Only an account the bot made is brought in: one opened on the site (a real
  -- email) or with Google of its own belongs to someone who logs in there.
  SELECT email INTO v_email FROM auth.users WHERE id = v_bot;
  IF v_email IS NULL
     OR lower(v_email) NOT LIKE '%@whatsapp.qatlia.ma'
     OR EXISTS (SELECT 1 FROM auth.identities WHERE user_id = v_bot AND provider <> 'email') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'OTHER_ACCOUNT');
  END IF;

  -- Both balances under the lock every credit movement takes.
  PERFORM 1 FROM public.profiles WHERE id = v_target FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PROFILE_NOT_FOUND');
  END IF;
  SELECT GREATEST(COALESCE(credits, 0), 0) INTO v_bot_left FROM public.profiles WHERE id = v_bot FOR UPDATE;

  -- Option C: what was bought follows, never the gift (usage takes the gift first).
  SELECT GREATEST(0, COALESCE(SUM(amount), 0)) INTO v_bought
  FROM public.credit_transactions
  WHERE user_id = v_bot
    AND ((type = 'purchase' AND COALESCE(reason, '') <> 'refund') OR type = 'adjustment');
  v_moved := LEAST(COALESCE(v_bot_left, 0), v_bought);

  SELECT count(*) INTO v_projects FROM public.projects WHERE user_id = v_bot;

  UPDATE public.projects SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.credit_transactions SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.image_extractions SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.manual_payments SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.panel_presets SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.scan_groups SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.plan_lists SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.whatsapp_photo_reads SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.referral_rewards SET user_id = v_target WHERE user_id = v_bot;
  -- One price per edge band: the site account's own price wins.
  DELETE FROM public.edge_band_prices AS b
  WHERE b.user_id = v_bot
    AND EXISTS (SELECT 1 FROM public.edge_band_prices AS g WHERE g.user_id = v_target AND g.edge_id = b.edge_id);
  UPDATE public.edge_band_prices SET user_id = v_target WHERE user_id = v_bot;
  UPDATE public.referrals SET referrer_id = v_target WHERE referrer_id = v_bot AND referee_id <> v_target;
  -- One-row tables (profiles, typed_list_allowances, ateliers, referral_codes,
  -- admin_client_notes, referrals as referee): the site account keeps its own.

  IF v_moved > 0 THEN
    UPDATE public.profiles SET credits = credits + v_moved, updated_at = now() WHERE id = v_target RETURNING credits INTO v_new;
    INSERT INTO public.credit_transactions (user_id, type, amount, balance_after, description, reason, stripe_payment_id)
    VALUES (v_target, 'adjustment', v_moved, v_new, 'Crédits repris du compte WhatsApp', 'whatsapp_merge', 'merge:' || v_bot);
  END IF;
  UPDATE public.profiles SET credits = 0, updated_at = now() WHERE id = v_bot;

  -- All of the bot account's numbers come along.
  UPDATE public.whatsapp_accounts SET user_id = v_target, confirmed = true WHERE user_id = v_bot;

  -- Kept for the record, never usable again: nobody lands on an empty account.
  UPDATE auth.users
  SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('merged_into', v_target),
      banned_until = 'infinity'
  WHERE id = v_bot;
  DELETE FROM auth.sessions WHERE user_id = v_bot;

  UPDATE public.whatsapp_link_codes SET used_at = now() WHERE code = p_code;
  RETURN jsonb_build_object('ok', true, 'result', 'merged', 'projects', v_projects, 'credits', v_moved);
END;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_link_number(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_link_number(TEXT, TEXT) TO service_role;
