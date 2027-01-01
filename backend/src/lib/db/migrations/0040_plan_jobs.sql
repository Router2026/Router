-- 0040: planning in the background. One row per AI planning request: what was asked, how far the agents
-- got, and the day that came out, so the user can leave the page and come back to it.
--
-- router.plan_jobs
--   request      the body the plan is built from (answers or what was approved, with the pinned stops);
--                enough to run it again
--   asked        the request in words, for the history
--   view         what the page needs to show the request again for editing; written and read by the client only
--   steps        the agents' progress lines, each with the time it happened
--   draft        the first day that holds together, shown while the rest is checked
--   result       the finished day; for a request that needs the user's decision, the question
--   notify_email the user asked for an email when it is ready; the next request starts with the same choice
--   watched_at   last time the user had the progress on screen (nobody watching gets no email)
-- router.notifications.plan_job_id   the plan a "ready" or "failed" notification opens
--
-- At most one running request per user (plan_jobs_one_running).
-- It holds where the user leaves from, like a saved route. Rows older than 180 days are deleted by the app.
--
-- Run BEFORE deploying: the planner pages don't work without this table. The older code ignores it.
-- Apply manually. Idempotent; safe to re-run.
-- Rollback:
--   ALTER TABLE router.notifications DROP COLUMN IF EXISTS plan_job_id;
--   DROP TABLE IF EXISTS router.plan_jobs;

CREATE TABLE IF NOT EXISTS router.plan_jobs (
  id            uuid PRIMARY KEY,
  user_id       integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind          varchar(10) NOT NULL CHECK (kind IN ('form', 'text')),
  status        varchar(10) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ready', 'failed', 'canceled')),
  title         varchar(200) NOT NULL DEFAULT '',
  asked         varchar(500) NOT NULL DEFAULT '',
  request       jsonb NOT NULL,
  view          jsonb,
  steps         jsonb NOT NULL DEFAULT '[]'::jsonb,
  draft         jsonb,
  result        jsonb,
  error_code    varchar(40),
  error_message varchar(500),
  run_id        uuid,
  route_id      integer REFERENCES router.routes(id) ON DELETE SET NULL,
  notify_email  boolean NOT NULL DEFAULT false,
  watched_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS plan_jobs_one_running ON router.plan_jobs (user_id) WHERE status = 'running';
CREATE INDEX IF NOT EXISTS plan_jobs_user_idx ON router.plan_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS plan_jobs_route_idx ON router.plan_jobs (route_id) WHERE route_id IS NOT NULL;

ALTER TABLE router.notifications
  ADD COLUMN IF NOT EXISTS plan_job_id uuid REFERENCES router.plan_jobs(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS notifications_plan_job_idx ON router.notifications (plan_job_id) WHERE plan_job_id IS NOT NULL;

ALTER TABLE router.plan_jobs ENABLE ROW LEVEL SECURITY;
