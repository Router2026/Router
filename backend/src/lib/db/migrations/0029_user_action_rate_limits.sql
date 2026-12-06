-- 0029: per-user hourly limits for actions that cost money (first: Google Maps link lookups
-- in the add-a-place form, which may call Google Places).
--
-- Same fixed-window design as ai_route_rate_limits (0008), with an action column so later
-- actions share the table. Old windows are pruned by the application.
--
-- Apply manually (same as 0001–0028). Idempotent.
-- Rollback: DROP TABLE router.user_action_rate_limits;

CREATE TABLE IF NOT EXISTS router.user_action_rate_limits (
  user_id       INTEGER     NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action        VARCHAR(40) NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL,
  request_count INTEGER     NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, action, window_start)
);

CREATE INDEX IF NOT EXISTS user_action_rate_limits_window_idx
  ON router.user_action_rate_limits (window_start);

-- The backend connects as the table owner (bypasses RLS); RLS with no policies blocks the
-- public REST API (anon key).
ALTER TABLE router.user_action_rate_limits ENABLE ROW LEVEL SECURITY;
