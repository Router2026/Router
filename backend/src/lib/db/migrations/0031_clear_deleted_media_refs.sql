-- 0031: clear references to media files that were deleted on purpose.
--
-- An admin removed these photos in a local dev editor. The local backend deleted the files
-- from the shared R2 bucket, but the production rows still point at them (fixed in code:
-- file deletes now run only in production). This applies the same removal to the rows:
--   locations 15454 ('המנהרה'): main_image and all five gallery photos -> cleared
--                               (cards fall back to the default image)
--   location_media 23 (location 15887)                                  -> row deleted
--
-- Rows are matched by id AND object key, so an id that points at something else in another
-- environment is left alone. A gallery URL not in the list below is kept. Idempotent: a
-- second run changes nothing. No storage files are touched (they are already gone).

BEGIN;

DO $$
DECLARE
  gone CONSTANT text[] := ARRAY[
    'locations/15454/1788289993401-4771b91fb51b.jpg',
    'locations/15454/1788289993409-5ecb14551c23.jpg',
    'locations/15454/1788289993423-222c54b10eb0.jpg',
    'locations/15454/1788289993437-2c4b847dafcb.jpg',
    'locations/15454/1788289993445-d9206bd15450.jpg'
  ];
  place_updated bigint;
  media_deleted bigint;
  remaining bigint;
BEGIN
  -- Drop the deleted photos from the gallery; clear main_image if it is one of them.
  UPDATE router.locations l
  SET images = (
        SELECT coalesce(jsonb_agg(e ORDER BY ord), '[]'::jsonb)
        FROM jsonb_array_elements(l.images) WITH ORDINALITY AS a(e, ord)
        WHERE NOT (jsonb_typeof(e) = 'string'
                   AND EXISTS (SELECT 1 FROM unnest(gone) g WHERE e #>> '{}' LIKE '%/' || g))
      ),
      main_image = CASE
        WHEN EXISTS (SELECT 1 FROM unnest(gone) g WHERE l.main_image LIKE '%/' || g) THEN NULL
        ELSE l.main_image END
  WHERE l.id = 15454
    AND jsonb_typeof(l.images) = 'array'
    AND EXISTS (
      SELECT 1 FROM unnest(gone) g
      WHERE l.main_image LIKE '%/' || g OR l.images::text LIKE '%/' || g || '"%'
    );
  GET DIAGNOSTICS place_updated = ROW_COUNT;

  DELETE FROM router.location_media
  WHERE id = 23
    AND media_url LIKE '%/pending/103/1781037881404-e5453714cf8440a9.jpg';
  GET DIAGNOSTICS media_deleted = ROW_COUNT;

  SELECT
      (SELECT count(*) FROM router.locations l, unnest(gone) g
        WHERE l.id = 15454 AND (l.main_image LIKE '%/' || g OR l.images::text LIKE '%/' || g || '"%'))
    + (SELECT count(*) FROM router.location_media
        WHERE id = 23 AND media_url LIKE '%/pending/103/1781037881404-e5453714cf8440a9.jpg')
  INTO remaining;

  RAISE NOTICE 'locations updated: %, location_media deleted: %', place_updated, media_deleted;

  IF remaining > 0 THEN
    RAISE EXCEPTION '% references remain; aborting', remaining;
  END IF;
END $$;

COMMIT;
