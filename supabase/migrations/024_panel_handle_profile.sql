-- ============================================================
-- 024_panel_handle_profile.sql
-- Panel with an integrated J handle (user request, 2026-12-02): a stock
-- panel whose two sides along its height carry a moulded J handle, so the
-- carpenter makes doors without fitting a handle.
--
--   * panel_presets.has_handle_profile — true when the panel has that handle.
--     Default false: every existing panel is a plain panel, as before.
--
-- Additive only. Same access model as 011/015: writes go through
-- /api/panel-presets with the service role and an explicit user_id filter.
-- ============================================================

ALTER TABLE public.panel_presets
  ADD COLUMN IF NOT EXISTS has_handle_profile BOOLEAN NOT NULL DEFAULT false;

-- Check after applying:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'panel_presets' AND column_name = 'has_handle_profile';   -- one row
--   SELECT count(*) FROM public.panel_presets WHERE has_handle_profile;           -- 0
