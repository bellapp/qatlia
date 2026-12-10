-- Plan lists (2026-12-10): what a credit covers once it is spent.
--
-- Until now a paid analysis opened 24 hours of free runs on ANY list (the
-- stateless analysis pass), so a workshop that types its lists paid one credit
-- a day whatever it computed. Owner decision 2026-12-10:
--   * a photographed cut list costs 1 credit, as before: the scan, its sheets
--     (scan groups, migration 018) and the re-runs of that list for 24 hours;
--   * lists typed by hand: 1 credit pays for 5 of them, each with its re-runs
--     for 24 hours. The lists left on a credit do not expire.
-- TYPED_LISTS_PER_CREDIT and ANALYSIS_WINDOW_HOURS in src/lib/billing/policy.ts
-- state the same 5 and 24 h; a test keeps them in step with this file.
--
-- A list is known by its piece sizes (`piece_keys`, built in
-- src/lib/billing/plan-list.ts). A run is a re-run of an open list when at
-- least half of the sizes of the longer of the two are in both; the open list
-- then follows the run, so a list that is corrected or grows stays itself.
--
-- Only /api/optimize and /api/vision touch these tables, with the service
-- role: RLS is on, there is no policy, and every client grant is revoked. The
-- routes treat any error of these functions as "not available" and fall back
-- to the analysis pass, so the code can run before this migration is applied.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS public.plan_lists (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- What paid for the list: a photo read, a credit, or one of the typed lists
  -- an earlier credit left.
  paid_with  TEXT NOT NULL CHECK (paid_with IN ('photo', 'credit', 'allowance')),
  -- The photo project's scan group, so its later sheets add their pieces here.
  scan_group UUID,
  piece_keys TEXT[] NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS plan_lists_user_id_created_at_idx
  ON public.plan_lists (user_id, created_at DESC);

-- Typed lists an account can still compute on the last credit it spent on one.
CREATE TABLE IF NOT EXISTS public.typed_list_allowances (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  lists_left INT NOT NULL DEFAULT 0 CHECK (lists_left BETWEEN 0 AND 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.plan_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.typed_list_allowances ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.plan_lists FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.plan_lists TO service_role;

REVOKE ALL ON public.typed_list_allowances FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.typed_list_allowances TO service_role;

-- The sizes of a list, each once, in a fixed order.
CREATE OR REPLACE FUNCTION public.plan_list_keys(p_keys TEXT[])
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(array_agg(DISTINCT k ORDER BY k), ARRAY[]::TEXT[])
  FROM unnest(COALESCE(p_keys, ARRAY[]::TEXT[])) AS k
  WHERE k IS NOT NULL AND k <> '';
$$;

-- Whether a run is a re-run of an open list: at least half of the sizes of the
-- longer of the two are in both. Both arrays hold each size once.
CREATE OR REPLACE FUNCTION public.plan_list_is_same(p_open TEXT[], p_run TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT cardinality(p_open) > 0
    AND cardinality(p_run) > 0
    AND (SELECT count(*) FROM unnest(p_open) AS k WHERE k = ANY (p_run)) * 2
        >= GREATEST(cardinality(p_open), cardinality(p_run));
$$;

-- Decides what a run costs, and takes it. One call, under the profile row
-- lock every credit movement takes, so two runs of one account are decided one
-- after the other. Answers:
--   a re-run of an open list  -> success, charged 0, same_list true
--   p_only_if_covered, new    -> NOT_COVERED, nothing taken
--   a typed list left         -> success, charged 0, lists_left after it
--   none left                 -> consume_credit; success, charged 1, lists_left 4, balance
--   no credit                 -> consume_credit's INSUFFICIENT_CREDITS answer
CREATE OR REPLACE FUNCTION public.cover_plan_list(
  p_user_id         UUID,
  p_keys            TEXT[],
  p_only_if_covered BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_keys    TEXT[];
  v_credits INT;
  v_list    UUID;
  v_left    INT;
  v_debit   JSONB;
BEGIN
  v_keys := public.plan_list_keys(p_keys);
  IF cardinality(v_keys) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_LIST');
  END IF;

  SELECT credits INTO v_credits
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_credits IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'PROFILE_NOT_FOUND');
  END IF;

  -- A list past its window covers nothing any more.
  DELETE FROM public.plan_lists
  WHERE user_id = p_user_id AND created_at <= now() - interval '24 hours';

  SELECT id INTO v_list
  FROM public.plan_lists
  WHERE user_id = p_user_id AND public.plan_list_is_same(piece_keys, v_keys)
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_list IS NOT NULL THEN
    -- The open list follows its last run; its window does not move.
    UPDATE public.plan_lists SET piece_keys = v_keys WHERE id = v_list;
    RETURN jsonb_build_object('success', true, 'charged', 0, 'same_list', true);
  END IF;

  IF p_only_if_covered THEN
    RETURN jsonb_build_object('success', false, 'error', 'NOT_COVERED');
  END IF;

  UPDATE public.typed_list_allowances
  SET lists_left = lists_left - 1, updated_at = now()
  WHERE user_id = p_user_id AND lists_left > 0
  RETURNING lists_left INTO v_left;

  IF FOUND THEN
    INSERT INTO public.plan_lists (user_id, paid_with, piece_keys)
    VALUES (p_user_id, 'allowance', v_keys)
    RETURNING id INTO v_list;
    RETURN jsonb_build_object('success', true, 'charged', 0, 'list_id', v_list, 'lists_left', v_left);
  END IF;

  v_debit := public.consume_credit(p_user_id, 1, 'optimize');
  IF (v_debit->>'success') IS DISTINCT FROM 'true' THEN
    RETURN v_debit;
  END IF;

  -- The credit pays for this list and 4 more.
  INSERT INTO public.typed_list_allowances (user_id, lists_left)
  VALUES (p_user_id, 4)
  ON CONFLICT (user_id) DO UPDATE SET lists_left = 4, updated_at = now();

  INSERT INTO public.plan_lists (user_id, paid_with, piece_keys)
  VALUES (p_user_id, 'credit', v_keys)
  RETURNING id INTO v_list;

  RETURN jsonb_build_object(
    'success', true,
    'charged', 1,
    'list_id', v_list,
    'lists_left', 4,
    'balance', v_debit->'balance'
  );
END;
$$;

-- The list a photo read paid for. A later sheet of the same project (same
-- scan group) adds its pieces to the project's open list.
CREATE OR REPLACE FUNCTION public.note_photo_list(
  p_user_id    UUID,
  p_scan_group UUID,
  p_keys       TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_keys TEXT[];
  v_list UUID;
BEGIN
  v_keys := public.plan_list_keys(p_keys);
  IF cardinality(v_keys) = 0 THEN
    RETURN;
  END IF;

  IF p_scan_group IS NOT NULL THEN
    SELECT id INTO v_list
    FROM public.plan_lists
    WHERE user_id = p_user_id
      AND scan_group = p_scan_group
      AND created_at > now() - interval '24 hours'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_list IS NOT NULL THEN
    UPDATE public.plan_lists
    SET piece_keys = public.plan_list_keys(piece_keys || v_keys)
    WHERE id = v_list;
  ELSE
    INSERT INTO public.plan_lists (user_id, paid_with, scan_group, piece_keys)
    VALUES (p_user_id, 'photo', p_scan_group, v_keys);
  END IF;
END;
$$;

-- Takes back a list whose plan could not be computed. Returns what had paid
-- for it, or NULL when there was nothing to take back. A credit taken for it
-- is given back by the caller, with add_credits.
CREATE OR REPLACE FUNCTION public.release_plan_list(p_user_id UUID, p_list_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_paid TEXT;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;

  DELETE FROM public.plan_lists
  WHERE id = p_list_id AND user_id = p_user_id AND paid_with <> 'photo'
  RETURNING paid_with INTO v_paid;

  IF v_paid = 'allowance' THEN
    UPDATE public.typed_list_allowances
    SET lists_left = LEAST(lists_left + 1, 4), updated_at = now()
    WHERE user_id = p_user_id;
  ELSIF v_paid = 'credit' THEN
    UPDATE public.typed_list_allowances
    SET lists_left = 0, updated_at = now()
    WHERE user_id = p_user_id;
  END IF;

  RETURN v_paid;
END;
$$;

REVOKE ALL ON FUNCTION public.plan_list_keys(TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_list_keys(TEXT[]) TO service_role;

REVOKE ALL ON FUNCTION public.plan_list_is_same(TEXT[], TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_list_is_same(TEXT[], TEXT[]) TO service_role;

REVOKE ALL ON FUNCTION public.cover_plan_list(UUID, TEXT[], BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cover_plan_list(UUID, TEXT[], BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.note_photo_list(UUID, UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.note_photo_list(UUID, UUID, TEXT[]) TO service_role;

REVOKE ALL ON FUNCTION public.release_plan_list(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_plan_list(UUID, UUID) TO service_role;
