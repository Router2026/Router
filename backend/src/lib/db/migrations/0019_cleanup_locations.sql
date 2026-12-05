-- 0019: remove non-nature, meaningless and duplicate rows from router.locations.
--
-- Groups (from the deletion-candidates review, Dec 2026):
--   1. food        — category 'אוכל', community-added, no user data. (שוק מחנה יהודה and
--                    קפה ארתור are kept on purpose: they carry a favorite / user media.)
--   2. generic     — OSM names that say nothing on their own, with a template description.
--   3. duplicate   — same name, same kind, 290–450 m apart; the row with the better
--                    description is kept.
--   Left for renaming, not deletion: 15139 'מצפור' (has a real description).
--
-- Every row is matched by (id, name), so a row whose id points to something else in another
-- environment is left alone. Deleting cascades to embeddings and other per-location tables;
-- the guard below aborts the whole migration if any row still has user data attached
-- (favorites, ratings, media, images, reviews, route stops, trips, plans, reports).
--
-- Apply manually (same as 0001–0018). Safe to re-run: already-deleted rows are simply absent.
-- Rollback: restore from backup (the rows are listed below with their OSM / community source).

BEGIN;

CREATE TEMP TABLE cleanup_0019 (id int PRIMARY KEY, name text NOT NULL, reason text NOT NULL) ON COMMIT DROP;

INSERT INTO cleanup_0019 (id, name, reason) VALUES
  -- 1. food (community)
  (18537, 'אתנחתא',        'food'),
  (18533, 'חוות התבלינים', 'food'),
  -- 2. generic names (OSM, template description)
  (15348, 'הוטה',  'generic'),   -- osm node 5313126531
  (15695, 'הוטה',  'generic'),   -- osm node 10980067405
  (15595, 'חווה',  'generic'),   -- osm node 9489865002
  (14795, 'נחום',  'generic'),   -- osm node 278477146
  (15669, 'סביל',  'generic'),   -- osm node 10735451213
  -- 3. duplicates (kept row in the comment)
  (15214, 'קולונל',     'duplicate'),  -- keep 15213, 298 m
  (15202, 'הר צניפים',  'duplicate'),  -- keep 15201 (Wikipedia description), 449 m
  (15808, 'חרוטות סלע', 'duplicate');  -- keep 15428 (real description), 290 m
  -- Not deleted: 15424 (556 m from 15423) and 15810 (932 m from 15428) may be separate
  -- rock-art sites rather than duplicates.

-- Only rows that still exist with the expected name are touched.
DELETE FROM cleanup_0019 c
WHERE NOT EXISTS (SELECT 1 FROM router.locations l WHERE l.id = c.id AND l.name = c.name);

-- Guard: never delete a row that carries user data.
DO $$
DECLARE refs int;
BEGIN
  SELECT
      (SELECT count(*) FROM router.favorites         x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_ratings  x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_media    x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_images   x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.reviews           x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.route_stops       x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.community_reports x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.plan_places       x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.route_suggestions x JOIN cleanup_0019 c ON c.id = x.location_id)
    + (SELECT count(*) FROM public.trip_locations    x JOIN cleanup_0019 c ON c.id = x.location_id)
  INTO refs;
  IF refs > 0 THEN
    RAISE EXCEPTION '0019: % user-data reference(s) point at rows marked for deletion; aborting', refs;
  END IF;
END $$;

DELETE FROM router.locations l
USING cleanup_0019 c
WHERE l.id = c.id AND l.name = c.name;

COMMIT;
