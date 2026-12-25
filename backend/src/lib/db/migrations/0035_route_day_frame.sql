-- 0035: what the planner's new day needs to survive saving.
--
-- router.route_stops
--   custom_lat, custom_lng  position of a stop that is not in `locations` (a pinned stop the user
--                           named themselves). NULL for stops with a location_id.
--   is_pinned               the user fixed this stop's place, time and length.
-- router.routes
--   day_frame               JSON { departure, arrival }, each { label, lat, lng, time, ... }: where the
--                           day starts and ends. Often the user's home, so it is sent only to the
--                           route's people, never on shared links or public trips.
--
-- Run before deploying the code that saves these. Without it, trips that don't use the new fields
-- still save and load.
-- Apply manually (same as 0001–0034). Idempotent; safe to re-run.
-- Rollback:
--   ALTER TABLE router.route_stops DROP CONSTRAINT IF EXISTS route_stops_custom_position_check,
--     DROP COLUMN IF EXISTS custom_lat, DROP COLUMN IF EXISTS custom_lng, DROP COLUMN IF EXISTS is_pinned;
--   ALTER TABLE router.routes DROP COLUMN IF EXISTS day_frame;

ALTER TABLE router.route_stops
  ADD COLUMN IF NOT EXISTS custom_lat double precision,
  ADD COLUMN IF NOT EXISTS custom_lng double precision,
  ADD COLUMN IF NOT EXISTS is_pinned  boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  ALTER TABLE router.route_stops ADD CONSTRAINT route_stops_custom_position_check CHECK (
    (custom_lat IS NULL AND custom_lng IS NULL)
    OR (custom_lat IS NOT NULL AND custom_lng IS NOT NULL AND custom_lat BETWEEN -90 AND 90 AND custom_lng BETWEEN -180 AND 180)
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE router.routes ADD COLUMN IF NOT EXISTS day_frame jsonb;
