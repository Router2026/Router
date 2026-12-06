-- 0026: per-account UI state, so one-time screens stay dismissed across devices and logins.
--
-- users.ui_state: JSON object of ISO timestamps written by PATCH /api/users/me/ui-state:
--   tour_done_at           the onboarding tour was finished or skipped
--   install_dismissed_at   the "add to home screen" prompt was closed (shown again after 14 days)
-- Unknown keys are rejected by the API. Before this, both lived only in localStorage, so every
-- new browser, device or cleared storage showed them again.
--
-- users lives in public (search_path router,public), unlike most tables in router.
-- Apply manually (same as 0001–0025). Idempotent; safe to re-run.
-- Rollback:
--   ALTER TABLE public.users DROP COLUMN IF EXISTS ui_state;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS ui_state JSONB NOT NULL DEFAULT '{}'::jsonb;
