-- 0025: separate Google and Router-user ratings on locations.
--
-- Until now locations.average_rating was one number doing two jobs: seeded values (some from
-- Google, some guessed, 4.0 by default) that an older trigger, update_location_average_rating()
-- on location_ratings (created outside these migrations), overwrote with the users' average —
-- so a single user rating of 3 replaced a seeded 4.5, and deleting it reset the place to 4.0.
-- From here on the sources are kept apart and shown apart:
--
--   google_rating / google_rating_count / google_maps_uri / google_website / google_phone /
--   google_opening_hours (regularOpeningHours JSON) / google_synced_at
--     Written only by the admin Google refresh (api/admin/locations/enrich). Google's terms allow
--     keeping place_id indefinitely but not its content, so these are refreshed by hand from the
--     admin page and always shown with Google attribution. NULL = never fetched / no rating.
--     google_synced_at is the last time Google was asked, including when no match was found.
--
--   user_rating_avg / user_rating_count
--     Router users' rating. location_ratings (one row per user per place, the stars on the place
--     page) is the only source; a review with a rating also writes there (review-service).
--     Kept in step by the trigger below. NULL avg = no user ratings yet.
--
--   average_rating is now only a ranking score (seed / admin edit). The old trigger that
--   overwrote it is dropped, and it loses its 4.0 default (a new place is NULL, not "4.0").
--   Existing values are left as they are.
--
-- One review per user per place: unique (user_id, location_id) on reviews. Checked locally before
-- writing: no duplicate pairs. If this fails on another DB, dedupe the reviews first.
--
-- Apply manually (same as 0001–0024). Idempotent; safe to re-run.
-- Rollback:
--   DROP TRIGGER IF EXISTS trg_location_ratings_user_rating ON router.location_ratings;
--   DROP FUNCTION IF EXISTS router.location_ratings_user_rating_trg();
--   DROP FUNCTION IF EXISTS router.refresh_location_user_rating(integer);
--   DROP INDEX IF EXISTS router.uq_reviews_user_location;
--   ALTER TABLE router.locations
--     DROP COLUMN IF EXISTS google_rating, DROP COLUMN IF EXISTS google_rating_count,
--     DROP COLUMN IF EXISTS google_maps_uri, DROP COLUMN IF EXISTS google_synced_at,
--     DROP COLUMN IF EXISTS google_website, DROP COLUMN IF EXISTS google_phone,
--     DROP COLUMN IF EXISTS google_opening_hours,
--     DROP COLUMN IF EXISTS user_rating_avg, DROP COLUMN IF EXISTS user_rating_count;
--   ALTER TABLE router.locations ALTER COLUMN average_rating SET DEFAULT 4.0;
--   -- the old trigger, if it should come back:
--   CREATE TRIGGER trg_update_avg_rating AFTER INSERT OR DELETE OR UPDATE ON router.location_ratings
--     FOR EACH ROW EXECUTE FUNCTION public.update_location_average_rating();
--   (the function public.update_location_average_rating() itself is not dropped here)

BEGIN;

ALTER TABLE router.locations
  ADD COLUMN IF NOT EXISTS google_rating       NUMERIC(2,1) CHECK (google_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS google_rating_count INTEGER      CHECK (google_rating_count >= 0),
  ADD COLUMN IF NOT EXISTS google_maps_uri     TEXT,
  ADD COLUMN IF NOT EXISTS google_website      TEXT,
  ADD COLUMN IF NOT EXISTS google_phone        VARCHAR(50),
  ADD COLUMN IF NOT EXISTS google_opening_hours JSONB,
  ADD COLUMN IF NOT EXISTS google_synced_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS user_rating_avg     NUMERIC(3,2) CHECK (user_rating_avg BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS user_rating_count   INTEGER NOT NULL DEFAULT 0 CHECK (user_rating_count >= 0);

ALTER TABLE router.locations ALTER COLUMN average_rating DROP DEFAULT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_reviews_user_location
  ON router.reviews (user_id, location_id)
  WHERE location_id IS NOT NULL;

-- An earlier draft of this migration put the trigger on reviews; remove it where it was applied.
DROP TRIGGER IF EXISTS trg_reviews_location_rating ON router.reviews;
DROP FUNCTION IF EXISTS router.reviews_location_rating_trg();

-- The old trigger that overwrote average_rating with the users' average.
DROP TRIGGER IF EXISTS trg_update_avg_rating ON router.location_ratings;

-- Recompute one location's user rating from location_ratings.
CREATE OR REPLACE FUNCTION router.refresh_location_user_rating(p_location_id integer)
RETURNS void LANGUAGE sql AS $$
  UPDATE router.locations l
     SET user_rating_avg   = s.avg_rating,
         user_rating_count = s.n
    FROM (SELECT ROUND(AVG(rating)::numeric, 2) AS avg_rating, COUNT(*)::int AS n
            FROM router.location_ratings
           WHERE location_id = p_location_id) s
   WHERE l.id = p_location_id;
$$;

CREATE OR REPLACE FUNCTION router.location_ratings_user_rating_trg()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM router.refresh_location_user_rating(OLD.location_id);
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.location_id IS DISTINCT FROM OLD.location_id) THEN
    PERFORM router.refresh_location_user_rating(NEW.location_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_location_ratings_user_rating ON router.location_ratings;
CREATE TRIGGER trg_location_ratings_user_rating
  AFTER INSERT OR UPDATE OF rating, location_id OR DELETE ON router.location_ratings
  FOR EACH ROW EXECUTE FUNCTION router.location_ratings_user_rating_trg();

-- Ratings given only through a review become location ratings (one per user per place;
-- an existing star rating wins).
INSERT INTO router.location_ratings (location_id, user_id, rating)
SELECT DISTINCT ON (r.location_id, r.user_id) r.location_id, r.user_id, r.rating
  FROM router.reviews r
 WHERE r.location_id IS NOT NULL AND r.rating BETWEEN 1 AND 5
 ORDER BY r.location_id, r.user_id, r.created_at DESC
ON CONFLICT (location_id, user_id) DO NOTHING;

-- Backfill every location: places with no ratings get NULL / 0.
UPDATE router.locations l
   SET user_rating_avg   = s.avg_rating,
       user_rating_count = COALESCE(s.n, 0)
  FROM router.locations l2
  LEFT JOIN (SELECT location_id, ROUND(AVG(rating)::numeric, 2) AS avg_rating, COUNT(*)::int AS n
               FROM router.location_ratings GROUP BY location_id) s ON s.location_id = l2.id
 WHERE l.id = l2.id
   AND (l.user_rating_avg IS DISTINCT FROM s.avg_rating OR l.user_rating_count IS DISTINCT FROM COALESCE(s.n, 0));

COMMIT;
