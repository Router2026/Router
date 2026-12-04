-- 0021: point stored media URLs at Cloudflare R2 instead of Supabase Storage.
--
-- Rewrites the prefix
--   https://nyqoooqwuummjabmtrir.supabase.co/storage/v1/object/public/location-media/
-- to
--   https://media.routeril.com/
-- The object key after the prefix is unchanged (locations/{id}/..., pending/{userId}/...),
-- matching what scripts/migrate-media-to-r2.ts copied.
--
-- Run only AFTER the copy script has finished with zero failures (and again after the
-- upload switch MEDIA_STORAGE=r2), otherwise rewritten URLs would point at missing objects.
-- The old Supabase objects are not touched, so rollback is the same rewrite in reverse.
--
-- Columns (every column that holds, or can be sent, an uploaded media URL):
--   locations.main_image, locations.images (jsonb array), community_pois.photos (jsonb array),
--   routes.image_url, routes.video_url, location_media.media_url, location_media.thumbnail_url,
--   location_images.image_url, route_images.image_url, route_community_media.url
-- Not rewritten on purpose: router.locations_backup_pre_0006 (frozen backup).
--
-- Idempotent: rows are selected by the old prefix, so a second run updates nothing.
-- Tables missing in an environment are skipped. The updated_at triggers on locations and
-- community_pois bump updated_at on rewritten rows; nothing orders or syncs by it.
-- jsonb arrays are rewritten via their text form: the prefix contains no characters that
-- JSON escapes, so a plain text replace keeps the documents valid.

BEGIN;

DO $$
DECLARE
  old_prefix CONSTANT text := 'https://nyqoooqwuummjabmtrir.supabase.co/storage/v1/object/public/location-media/';
  new_prefix CONSTANT text := 'https://media.routeril.com/';
  target record;
  updated bigint;
  remaining bigint;
BEGIN
  FOR target IN
    SELECT * FROM (VALUES
      ('locations',             'main_image',    'text'),
      ('locations',             'images',        'jsonb'),
      ('community_pois',        'photos',        'jsonb'),
      ('routes',                'image_url',     'text'),
      ('routes',                'video_url',     'text'),
      ('location_media',        'media_url',     'text'),
      ('location_media',        'thumbnail_url', 'text'),
      ('location_images',       'image_url',     'text'),
      ('route_images',          'image_url',     'text'),
      ('route_community_media', 'url',           'text')
    ) AS t(tbl, col, kind)
  LOOP
    IF to_regclass(format('router.%I', target.tbl)) IS NULL THEN
      RAISE NOTICE 'skip router.% (table not found)', target.tbl;
      CONTINUE;
    END IF;

    IF target.kind = 'jsonb' THEN
      -- The prefix is a full origin + path, so it can only occur at the start of an element.
      EXECUTE format(
        'UPDATE router.%1$I SET %2$I = replace(%2$I::text, $1, $2)::jsonb
          WHERE %2$I::text LIKE ''%%'' || $1 || ''%%''',
        target.tbl, target.col)
        USING old_prefix, new_prefix;
    ELSE
      EXECUTE format(
        'UPDATE router.%1$I SET %2$I = $2 || substr(%2$I, length($1) + 1)
          WHERE starts_with(%2$I, $1)',
        target.tbl, target.col)
        USING old_prefix, new_prefix;
    END IF;
    GET DIAGNOSTICS updated = ROW_COUNT;

    EXECUTE format(
      'SELECT count(*) FROM router.%1$I WHERE %2$I::text LIKE ''%%'' || $1 || ''%%''',
      target.tbl, target.col)
      INTO remaining
      USING old_prefix;

    RAISE NOTICE 'router.%.%: % rows rewritten, % still on old prefix',
      target.tbl, target.col, updated, remaining;

    IF remaining > 0 THEN
      RAISE EXCEPTION 'router.%.% still has % rows with the old prefix; aborting',
        target.tbl, target.col, remaining;
    END IF;
  END LOOP;
END $$;

COMMIT;
