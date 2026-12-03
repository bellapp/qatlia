-- ============================================================
-- 025_panel_handle_profile_width.sql
-- Pieces without a handle on a J panel (user request, 2026-12-03): the
-- profile of an integrated J handle is not always 3 cm wide, and the carpenter
-- gives the width of his own panel.
--
--   * panel_presets.handle_profile_width — width of each handle profile, in cm
--     (canonical unit, as everywhere). NULL: the default, 3 cm, as before.
--     Only meaningful when has_handle_profile (migration 024) is true.
--
-- Additive only. Same access model as 011/015/024: writes go through
-- /api/panel-presets with the service role and an explicit user_id filter.
-- ============================================================

ALTER TABLE public.panel_presets
  ADD COLUMN IF NOT EXISTS handle_profile_width NUMERIC;

-- Check after applying:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'panel_presets' AND column_name = 'handle_profile_width';   -- one row
--   SELECT count(*) FROM public.panel_presets WHERE handle_profile_width IS NOT NULL;  -- 0
