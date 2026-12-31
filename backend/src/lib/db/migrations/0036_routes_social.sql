-- 0036: official badge, following, in-site notifications, and what the routes area needs.
--
-- public.users
--   badge_type            'router' = the official Router badge, given by an admin. NULL = none.
-- router.routes
--   planned_by            'ai' when the AI planner made the route (set by the server from its own record
--                         of the run, never from the client), 'manual' when the user built it.
--                         NULL = saved before this migration: unknown, so nothing is claimed.
--   views_count           people who opened the published route (one per person per day, not the owner)
--   saves_count           people who saved it (route_saves)
--   best_seasons, entry_cost, needs_booking, is_circular
--                         what the creator says about the route. NULL = not said, so not shown.
-- router.route_saves, router.route_views, router.user_follows, router.notifications, router.route_search_topics
-- router.report_confirmations
--                         who confirmed a field report. Until now a confirmation was an anonymous counter
--                         anyone could raise; community_reports.upvotes keeps the old total and
--                         goes up or down by one with each row here.
--
-- Also: difficulty 'קל - משפחות' becomes 'קל' (who the route suits is group_type, so a couple's route was
-- labelled as a family one), and the planner's English group names become the Hebrew ones.
--
-- Run before deploying. Apply manually (same as 0001–0035). Idempotent; safe to re-run.
-- Rollback:
--   DROP TABLE IF EXISTS router.route_search_topics, router.report_confirmations,
--     router.notifications, router.user_follows,
--     router.route_views, router.route_saves;
--   ALTER TABLE router.routes DROP COLUMN IF EXISTS planned_by, DROP COLUMN IF EXISTS views_count,
--     DROP COLUMN IF EXISTS saves_count, DROP COLUMN IF EXISTS best_seasons, DROP COLUMN IF EXISTS entry_cost,
--     DROP COLUMN IF EXISTS needs_booking, DROP COLUMN IF EXISTS is_circular;
--   ALTER TABLE public.users DROP COLUMN IF EXISTS badge_type;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS badge_type varchar(20);
DO $$ BEGIN
  ALTER TABLE public.users ADD CONSTRAINT users_badge_type_check CHECK (badge_type IN ('router'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- הסייר, the official updates account.
UPDATE public.users SET badge_type = 'router' WHERE lower(username) = 'hasayir' AND badge_type IS NULL;

ALTER TABLE router.routes
  ADD COLUMN IF NOT EXISTS planned_by    varchar(10),
  ADD COLUMN IF NOT EXISTS views_count   integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS saves_count   integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_seasons  text[],
  ADD COLUMN IF NOT EXISTS entry_cost    varchar(10),
  ADD COLUMN IF NOT EXISTS needs_booking boolean,
  ADD COLUMN IF NOT EXISTS is_circular   boolean;
DO $$ BEGIN
  ALTER TABLE router.routes ADD CONSTRAINT routes_planned_by_check CHECK (planned_by IN ('ai', 'manual'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE router.routes ADD CONSTRAINT routes_entry_cost_check CHECK (entry_cost IN ('free', 'paid'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE router.routes ADD CONSTRAINT routes_best_seasons_check
    CHECK (best_seasons <@ ARRAY['אביב', 'קיץ', 'סתיו', 'חורף']::text[]);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

UPDATE router.routes SET difficulty = 'קל' WHERE difficulty = 'קל - משפחות';
UPDATE router.routes SET group_type = CASE group_type
    WHEN 'couple' THEN 'זוג' WHEN 'family' THEN 'משפחה' WHEN 'friends' THEN 'חברים' WHEN 'solo' THEN 'יחיד' END
 WHERE group_type IN ('couple', 'family', 'friends', 'solo');

CREATE TABLE IF NOT EXISTS router.route_saves (
  user_id    integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  route_id   integer NOT NULL REFERENCES router.routes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, route_id)
);
CREATE INDEX IF NOT EXISTS route_saves_route_idx ON router.route_saves (route_id);

-- viewer: a hash (signed in: of the user id; otherwise of the address and browser), kept a few days only
-- to avoid counting the same person twice in a day.
CREATE TABLE IF NOT EXISTS router.route_views (
  route_id integer NOT NULL REFERENCES router.routes(id) ON DELETE CASCADE,
  viewer   char(32) NOT NULL,
  day      date NOT NULL,
  PRIMARY KEY (route_id, viewer, day)
);
CREATE INDEX IF NOT EXISTS route_views_day_idx ON router.route_views (day);

CREATE TABLE IF NOT EXISTS router.user_follows (
  follower_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  followed_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);
CREATE INDEX IF NOT EXISTS user_follows_followed_idx ON router.user_follows (followed_id);

CREATE TABLE IF NOT EXISTS router.notifications (
  id         bigserial PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type       varchar(30) NOT NULL,
  actor_id   integer REFERENCES public.users(id) ON DELETE CASCADE,
  route_id   integer REFERENCES router.routes(id) ON DELETE CASCADE,
  report_id  integer REFERENCES router.community_reports(id) ON DELETE CASCADE,
  -- Text for messages that are not about a route or a report (credits, the AI spend alert).
  body       varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON router.notifications (user_id, id DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON router.notifications (user_id) WHERE read_at IS NULL;
-- Publishing again (or a retry) does not notify the same person twice about the same thing.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_route_once ON router.notifications (user_id, type, route_id) WHERE route_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notifications_report_once ON router.notifications (user_id, type, report_id) WHERE report_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS router.report_confirmations (
  report_id  integer NOT NULL REFERENCES router.community_reports(id) ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id, user_id)
);
CREATE INDEX IF NOT EXISTS report_confirmations_user_idx ON router.report_confirmations (user_id);

-- What people search the community routes for, for "popular searches". Only topics the search knows
-- ("זוג", "מים", a region's name), never the text that was typed, and not who searched.
CREATE TABLE IF NOT EXISTS router.route_search_topics (
  topic    varchar(40) PRIMARY KEY,
  searches integer NOT NULL DEFAULT 0
);

-- Only the server reads and writes these; RLS on with no policies blocks the anon key.
ALTER TABLE router.route_search_topics  ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.route_saves          ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.route_views          ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.user_follows         ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.notifications        ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.report_confirmations ENABLE ROW LEVEL SECURITY;
