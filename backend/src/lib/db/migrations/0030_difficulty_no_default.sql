-- 0030: a place's difficulty has no default. NULL means nobody rated it; the old default
-- 'בינוני' labelled every unrated new place "medium".
--
-- Only new rows change. Existing values stay as they are (admins fix them in bulk in the
-- places admin screen), because an old 'בינוני' cannot be told apart from a real one.
--
-- Apply manually (same as 0001–0029). Idempotent.
-- Rollback: ALTER TABLE ... ALTER COLUMN difficulty SET DEFAULT 'בינוני'; on both tables.

ALTER TABLE router.locations      ALTER COLUMN difficulty DROP DEFAULT;
ALTER TABLE router.community_pois ALTER COLUMN difficulty DROP DEFAULT;
