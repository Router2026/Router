-- 0027: drop the quote marks some imported place names start with ('"מכתש" מסור', '"שער שלמה"').
-- They come from OSM names and show as stray quotes in stops and cards (QA bug 12).
--
-- Only a name that starts with a quote is touched, and only that quote and its closing partner
-- are removed, so Hebrew abbreviations inside a name (עין הנצי"ב, רמב"ם) stay as they are.
-- Both straight (") and Hebrew gershayim (״) quotes.
-- Locally 3 rows: 15405, 15455, 15727.
-- Apply manually (same as 0001–0026). Idempotent: a second run finds nothing to change.
-- Rollback: not kept; the original names are in OSM (locations.source holds the node URL).

UPDATE router.locations
SET    name = btrim(regexp_replace(name, '^["״]([^"״]+)["״]', '\1'))
WHERE  name ~ '^["״][^"״]+["״]';
