-- 0039: how the trip planner is used: what was asked, what was understood, what was built, and what
-- the user corrected afterwards. Read by the admin's AI page, to learn what the planner gets wrong.
--
-- The app works without this table (an event that can't be saved is skipped), so the order of
-- deploying and applying it doesn't matter. Where the user leaves from is never stored here.
-- Rows older than 180 days are deleted by the app.
--
-- Apply manually. Idempotent; safe to re-run.
-- Rollback: DROP TABLE IF EXISTS router.planner_events;

CREATE TABLE IF NOT EXISTS router.planner_events (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id UUID NOT NULL,
  user_id         INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
  kind            VARCHAR(20) NOT NULL CHECK (kind IN ('understood', 'planned', 'failed', 'corrected')),
  data            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS planner_events_created_idx ON router.planner_events (created_at DESC);
CREATE INDEX IF NOT EXISTS planner_events_conversation_idx ON router.planner_events (conversation_id, created_at);

ALTER TABLE router.planner_events ENABLE ROW LEVEL SECURITY;
