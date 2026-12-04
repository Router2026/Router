-- 0018: seed 25 well-known nature sites that were missing from router.locations.
--
-- Selection: popular hiking / spring / lookout sites, weighted toward regions with few rows
-- (Golan, Valleys & Gilboa, Jerusalem). Each was checked against existing rows by name variants
-- and by distance (nothing equivalent within 1.5 km; nearest neighbours noted inline).
--
-- Data sources:
--   latitude/longitude, google_place_id, average_rating — Google Places API (Dec 2026).
--   description — written for Router, based on the Hebrew Wikipedia article in
--                 description_source_url (description_source = 'wikipedia' → the app shows
--                 a Wikipedia attribution link, see 0011).
--   main_image/images/photo_credit — lead image of that article, Wikimedia Commons,
--                 free licence only (CC BY / CC BY-SA / PD). NULL where no image or where the
--                 article image does not show the site itself.
--   difficulty, duration_minutes, has_* flags — editorial estimates, reviewed by the owner.
--
-- Region is resolved by regions.slug, not by hard-coded id.
-- Apply manually (same as 0001–0017). Idempotent: ON CONFLICT (source, source_id) DO NOTHING.
-- Rollback:
--   DELETE FROM router.locations WHERE source = 'manual' AND source_id IN (
--     'majrase','saar-falls','mount-bental','gilabun-falls','daliyot-falls','black-waterfall',
--     'birkat-ram','ein-keshatot','mitzpe-gadot','ein-moda','ein-shokek','givat-hamoreh',
--     'mount-barkan-lookout','sataf','ein-hanya','nahal-ktalav','ein-yael','ein-kobi',
--     'soreq-stalactite-cave','twins-cave','einot-tsukim','muhraka','nahal-havarim',
--     'red-canyon','amram-pillars');

BEGIN;

INSERT INTO router.locations (
  name, description, category, region_id,
  latitude, longitude, geom,
  images, main_image, photo_credit,
  source, source_id, google_place_id,
  difficulty, duration_minutes,
  has_water, water_seasonal, has_shade, accessible,
  average_rating, is_featured, coords_verified,
  description_source, description_source_url
)
SELECT
  v.name, v.description, v.category, r.id,
  v.lat, v.lng, ST_SetSRID(ST_MakePoint(v.lng, v.lat), 4326)::geography,
  CASE WHEN v.image IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(v.image) END,
  v.image, v.photo_credit,
  'manual', v.source_id, v.place_id,
  v.difficulty, v.duration,
  v.has_water, v.water_seasonal, v.has_shade, v.accessible,
  v.rating, v.featured, TRUE,
  'wikipedia', v.wiki_url
FROM (VALUES
  -- ── Golan (golan_hermon) ────────────────────────────────────────────────────────────────
  ('נחל מג''רסה', 'majrase', 'golan_hermon', 'נחל',
   'המג''רסה היא החלק התחתון של נחל דליות בבקעת הבטיחה, סמוך לשפך הנחל לכנרת, בתחום שמורת מג''רסה (בית ציידה). המסלול עובר בתוך מי הנחל הרדודים בין צמחייה סבוכה, והוא אחד ממסלולי המים האהובים על משפחות עם ילדים. העונה המומלצת היא הקיץ; יש להגיע בנעליים המתאימות להליכה במים. השמורה בתשלום, ובחורף המסלול עשוי להיסגר בגלל זרימה חזקה.',
   32.8858410, 35.6409930, 'ChIJxWcjgE0aHBURiSt3UGe-Ij4', 4.6,
   'קל', 120, TRUE, FALSE, TRUE, FALSE, TRUE,
   NULL, NULL,  -- article image shows Jordan Park, not the site
   'https://he.wikipedia.org/wiki/%D7%A9%D7%9E%D7%95%D7%A8%D7%AA_%D7%9E%D7%92%27%D7%A8%D7%A1%D7%94'),

  ('מפל סער', 'saar-falls', 'golan_hermon', 'נחל',
   'מפל סער נמצא בנחל סער, הזורם בין צפון רמת הגולן לרכס החרמון, סמוך לכביש 99. המפל נגיש בהליכה קצרה מהחניה שבצד הכביש, והוא מרשים במיוחד בחורף ובאביב לאחר הגשמים; בקיץ הזרימה דלה. הירידה אל הבריכה שלמרגלות המפל תלולה וחלקלקה, ויש להיזהר.',
   33.2399064, 35.7035225, 'ChIJpUFfA8u5HhURhT-0K1QAoWo', 4.6,
   'קל', 30, TRUE, TRUE, FALSE, FALSE, FALSE,
   'https://upload.wikimedia.org/wikipedia/commons/2/2c/Saar_River_Waterfall_Golan_Heights.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
   'אורנה לוטן · CC BY 2.5 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A0%D7%97%D7%9C_%D7%A1%D7%A2%D7%A8'),

  ('הר בנטל', 'mount-bental', 'golan_hermon', 'מצפה',
   'הר בנטל הוא הר געש רדום בצפון-מזרח רמת הגולן, המתנשא לגובה 1,171 מטר מעל קיבוץ מרום גולן. בפסגה מוצב צה"לי לשעבר עם תעלות ובונקרים הפתוחים למבקרים, ותצפית רחבה אל קוניטרה, עמק הבכא, מורדות החרמון ושאר רמת הגולן. ההר הוא חלק משמורת הר אביטל–הר בנטל, ובפסגה פועל בית קפה. מתאים לביקור בכל עונות השנה.',
   33.1284113, 35.7857128, 'ChIJ06-dnmyvHhURwWI58wEvPas', 4.7,
   'קל', 60, FALSE, FALSE, FALSE, FALSE, TRUE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5a/Bental_mountain.JPG/1280px-Bental_mountain.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Onn Lahav · Attribution · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%94%D7%A8_%D7%91%D7%A0%D7%98%D7%9C'),

  ('מפל גילבון', 'gilabun-falls', 'golan_hermon', 'נחל',
   'נחל גילבון זורם במרכז רמת הגולן, ולאורכו שני מפלים גדולים: מפל דבורה, ומפל גילבון הנופל מגובה של כ-40 מטר אל בריכה עמוקה. המסלול יורד אל הקניון הבזלתי ומשלב הליכה בין סלעים. השמורה נמצאת כ-4 ק"מ מצפון-מזרח לקיבוץ גדות. מומלץ בחורף ובאביב, כשהזרימה בשיאה.',
   33.0397610, 35.6617440, 'ChIJGxXeHjenHhUR6fhXc53dPa0', 4.7,
   'בינוני', 150, TRUE, TRUE, FALSE, FALSE, FALSE,
   'https://upload.wikimedia.org/wikipedia/commons/7/78/JilabunFalls.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
   'Ynhockey · CC BY-SA 3.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A0%D7%97%D7%9C_%D7%92%D7%99%D7%9C%D7%91%D7%95%D7%9F'),

  ('מפל דליות', 'daliyot-falls', 'golan_hermon', 'נחל',
   'מפל דליות נמצא בקניון העמוק של נחל דליות, הנחל הגדול העובר מדרום לגמלא העתיקה, סמוך לחניון דליות. מהחניון יורדים מסלולים אל הנחל, למפל ולבריכות שלאורכו, ובקרבת מקום מצטרף אליו נחל בזלת. הזרימה חזקה בעיקר בחורף ובאביב, והמסלול כולל ירידות בזלתיות תלולות שדורשות כושר בסיסי.',
   32.8976570, 35.7700980, 'ChIJUZU5eJwEHBUR5l2BV-z7QxE', 4.6,
   'בינוני', 180, TRUE, TRUE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/13/Daliyot.jpg/1280px-Daliyot.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Almog · Public domain · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A0%D7%97%D7%9C_%D7%93%D7%9C%D7%99%D7%95%D7%AA'),

  -- ~1.6 km upstream of the existing "המפל הלבן נחל אל על"
  ('המפל השחור (נחל אל על)', 'black-waterfall', 'golan_hermon', 'נחל',
   'המפל השחור נמצא בשמורת אל על בדרום רמת הגולן, סמוך למושב אבני איתן. המים נופלים על קיר של סלעי בזלת כהים, ומכאן שמו. מסלול לאורך הנחל מחבר בינו לבין המפל הלבן שבמורד ועובר ליד בריכות טבעיות. עוצמת המפל משתנה מאוד בין העונות, והוא מרשים בעיקר בחורף ובאביב.',
   32.8303710, 35.7611320, 'ChIJHWlxQF4FHBURT-VA84Y1JfY', 4.7,
   'בינוני', 150, TRUE, TRUE, FALSE, FALSE, FALSE,
   NULL, NULL,  -- article image is a general view of the stream
   'https://he.wikipedia.org/wiki/%D7%A0%D7%97%D7%9C_%D7%90%D7%9C_%D7%A2%D7%9C'),

  ('ברכת רם', 'birkat-ram', 'golan_hermon', 'שמורת טבע',
   'ברכת רם היא אגם טבעי עגול בצפון-מזרח רמת הגולן, בין הכפרים מסעדה ומג''דל שמס, ומעליה נשקף החרמון. מימיה מתוקים ובהירים, וכיום היא משמשת מאגר מים להשקיית המטעים באזור. באגם נמצאה צלמית "ונוס מברכת רם", הנחשבת לאחד הייצוגים העתיקים ביותר של דמות אנושית. מתאים לעצירה קצרה בכל עונה, ויפה במיוחד בחורף כשהחרמון מושלג.',
   33.2325000, 35.7661111, 'ChIJs-r9zD63HhURzzEBqIYUCr0', 4.3,
   'קל', 30, TRUE, FALSE, FALSE, FALSE, FALSE,
   'https://upload.wikimedia.org/wikipedia/commons/3/3e/Brechat_ram_mt_hermon.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
   'R. Ertov · CC BY-SA 3.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%91%D7%A8%D7%99%D7%9B%D7%AA_%D7%A8%D7%9D'),

  ('עין קשתות (אום אל-קנאטיר)', 'ein-keshatot', 'golan_hermon', 'מעיין',
   'עין קשתות הוא כפר יהודי קדום מתקופת המשנה והתלמוד על הגדה המזרחית של נחל סמך, כשני ק"מ מדרום-מערב לנטור. במרכז האתר שרידי בית כנסת מפואר שעבר שחזור, ומעיין הנובע תחת קשת אבן עתיקה; השם הערבי אום אל-קנאטיר פירושו "אם הקשתות". מתאים לביקור קצר בכל עונות השנה.',
   32.8496085, 35.7398508, 'ChIJawt9h7QaHBURej5ZUU2Rezw', 4.7,
   'קל', 60, TRUE, FALSE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d1/%D7%90%D7%95%D7%9D_%D7%90%D7%9C_%D7%A7%D7%A0%D7%90%D7%98%D7%99%D7%A8_2.jpg/1280px-%D7%90%D7%95%D7%9D_%D7%90%D7%9C_%D7%A7%D7%A0%D7%90%D7%98%D7%99%D7%A8_2.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Yaelsh23 · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%9F_%D7%A7%D7%A9%D7%AA%D7%95%D7%AA'),

  ('מצפה גדות', 'mitzpe-gadot', 'golan_hermon', 'מצפה',
   'מצפה גדות הוא מוצב סורי מבוצר לשעבר בשולי רמת הגולן, הצופה מערבה אל עמק החולה, מעל הדרך העולה לגולן מגשר בנות יעקב. התצפית ממחישה את היתרון האסטרטגי שהיה לסורים על יישובי העמק לפני מלחמת ששת הימים, ובפסגה אנדרטת זיכרון לחללי צה"ל. המקום מתאים לעצירה קצרה בכל עונה.',
   33.0132790, 35.6414750, 'ChIJb4OpCRAeHBURANtOuOEqE-s', 4.5,
   'קל', 30, FALSE, FALSE, FALSE, TRUE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/81/PikiWiki_Israel_45204_Gadot_Lookout.JPG/1280px-PikiWiki_Israel_45204_Gadot_Lookout.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Dr. Avishai Teicher · CC BY 2.5 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%9E%D7%A6%D7%A4%D7%94_%D7%92%D7%93%D7%95%D7%AA'),

  -- ── Valleys & Gilboa (emek) ─────────────────────────────────────────────────────────────
  ('עין מודע', 'ein-moda', 'emek', 'מעיין',
   'עין מודע הוא אחד המעיינות של עמק בית שאן. המעיין נובע אל בריכה שנבנתה עוד בתקופת השלטון העות''מאני, ושמו נגזר מהשם הערבי "עין אל-מודוע". המים זורמים כל השנה, והבריכה פופולרית לטבילה ולפיקניק, בעיקר בקיץ ובסתיו.',
   32.4813889, 35.4505556, 'ChIJL5mL0-5YHBURdAnCTKyeZAU', 4.5,
   'קל', 60, TRUE, FALSE, TRUE, FALSE, FALSE,
   NULL, NULL,
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%9F_%D7%9E%D7%95%D7%93%D7%A2'),

  -- ~1.1 km from the existing "גן השלושה (הסחנה)"
  ('עין שוקק', 'ein-shokek', 'emek', 'מעיין',
   'עין שוקק הוא אחד המעיינות הגדולים בעמק בית שאן, הנובע אל בריכה רחבה הנעימה לטבילה. המעיין נמצא באזור עמק המעיינות, לא הרחק מגן השלושה (הסחנה), והגישה אליו נוחה. מומלץ בעיקר בקיץ ובסתיו; בסופי שבוע ובחגים המקום עמוס.',
   32.4963889, 35.4450000, 'ChIJ9SDcrQJZHBURChm6UW-yl9A', 4.7,
   'קל', 60, TRUE, FALSE, TRUE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Ein_Shokek_spring%2C_Israel_%2829627108655%29.jpg/1280px-Ein_Shokek_spring%2C_Israel_%2829627108655%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Yair Aronshtam · CC BY-SA 2.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%9F_%D7%A9%D7%95%D7%A7%D7%A7'),

  ('גבעת המורה', 'givat-hamoreh', 'emek', 'שמורת טבע',
   'גבעת המורה היא הר בגובה 515 מטר מצפון-מזרח לעפולה, המתנשא מעל עמק יזרעאל. החלקים הלא מיושבים של ההר יוערו על ידי קק"ל, ובראשו מגדל תצפית מאבני בזלת עם נוף רחב לעמק יזרעאל, להר תבור ולגלבוע. באביב ההר מתכסה בפריחה, ושבילי היער מתאימים להליכה ולרכיבה על אופניים.',
   32.6220990, 35.3624470, 'ChIJodOIsDhQHBURtS0qYoOvFt8', 4.4,
   'בינוני', 120, FALSE, FALSE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3c/Givatamore.jpg/1280px-Givatamore.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Almog · Public domain · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%92%D7%91%D7%A2%D7%AA_%D7%94%D7%9E%D7%95%D7%A8%D7%94'),

  -- ~0.9 km from the existing "שמורת הגלבוע"
  ('מצפה הר ברקן', 'mount-barkan-lookout', 'emek', 'מצפה',
   'תצפית על הר ברקן שברכס הגלבוע (497 מטר), כשני ק"מ מדרום-מערב לקיבוץ חפצי-בה, בתחום שמורת הגלבוע. מהתצפית נשקף נוף רחב על עמק המעיינות, בקעת הירדן ועמק יזרעאל, ובימים בהירים גם החרמון. בסוף החורף ובתחילת האביב פורח באזור אירוס הגלבוע הנדיר.',
   32.5102778, 35.4083275, 'ChIJjTsooMtZHBURVtwaMAmh6qQ', 4.6,
   'קל', 45, FALSE, FALSE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e0/PikiWiki_Israel_12737_mount_barkan_lookout.jpg/1280px-PikiWiki_Israel_12737_mount_barkan_lookout.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Dr. Avishai Teicher · CC BY 2.5 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%94%D7%A8_%D7%91%D7%A8%D7%A7%D7%9F'),

  -- ── Jerusalem (jerusalem_gates) ─────────────────────────────────────────────────────────
  ('סטף', 'sataf', 'jerusalem_gates', 'מסלול',
   'סטף שוכן בהרי ירושלים, כעשרה ק"מ מערבית לעיר, ומשמר ומשחזר חקלאות הר מסורתית על טרסות עתיקות. במקום שני מעיינות, עין סטף ועין ביכורה, ומהם יוצאים מסלולי הליכה בין הבוסתנים והטרסות ואל נחל שורק. מתאים לכל עונות השנה, ונעים במיוחד באביב.',
   31.7717420, 35.1276556, 'ChIJefuuHcrQAhUR6cnZOlsN1TQ', 4.5,
   'בינוני', 150, TRUE, FALSE, TRUE, FALSE, TRUE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d7/SatafNov062022_04.jpg/1280px-SatafNov062022_04.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Hagai Agmon-Snir · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A1%D7%98%D7%A3'),

  -- ~475 m from the existing "עין לבן" (a different spring in the same valley)
  ('עין חניה', 'ein-hanya', 'jerusalem_gates', 'מעיין',
   'עין חניה הוא מעיין שכבה בעמק נחל רפאים שבדרום-מערב ירושלים, ובריכתו מהגדולות בהרי יהודה. האתר שוקם ונפתח לציבור כחלק מפארק עמק רפאים, עם שבילים נגישים ושרידים ארכאולוגיים סביב המעיין. הוא נמצא על שביל המעיינות היוצא מאזור קניון מלחה, ומתאים לטיול משפחתי בכל עונות השנה.',
   31.7451671, 35.1574838, 'ChIJJ20CxvrZAhURWqYV5f1wXs0', 4.5,
   'קל', 60, TRUE, FALSE, TRUE, TRUE, FALSE,
   NULL, NULL,
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%9F_%D7%97%D7%A0%D7%99%D7%94'),

  ('נחל קטלב', 'nahal-ktalav', 'jerusalem_gates', 'נחל',
   'נחל קטלב הוא נחל אכזב בפרוזדור ירושלים, בחלק המזרחי של שמורת נחל שורק, וקרוי על שם עצי הקטלב המצוי הנפוצים בו. המסלול יורד בתלילות מאזור בר גיורא ועין גיורא אל נחל שורק, דרך חורש ים-תיכוני ולצד המעיינות עין קטלב ועין דיר א-שיח'' שבמערה. מומלץ בחורף ובאביב.',
   31.7349533, 35.0725052, 'ChIJFdjHcQHbAhURRuxr_9wZEYs', 4.6,
   'בינוני', 180, FALSE, FALSE, TRUE, FALSE, FALSE,
   'https://upload.wikimedia.org/wikipedia/commons/d/d6/NahalKtalav02_ST_06.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
   'Ester Inbar · Attribution · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A0%D7%97%D7%9C_%D7%A7%D7%98%D7%9C%D7%91'),

  ('עין יעל', 'ein-yael', 'jerusalem_gates', 'מעיין',
   'עין יעל הוא מעיין בנחל רפאים בדרום-מערב ירושלים, סמוך לגן החיות התנ"כי. באתר פועל מוזיאון חי לחקלאות ולמלאכות עתיקות, ובו שרידי וילה רומית מפוארת, טרסות ובריכות מעיין. מתאים במיוחד למשפחות עם ילדים, ובסופי שבוע ובחגים מתקיימות בו פעילויות.',
   31.7434250, 35.1781710, 'ChIJ5-azL5DXAhURcTQLUcyjjK0', 4.4,
   'קל', 120, TRUE, FALSE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/45/EinYaloFeb112023_02.jpg/1280px-EinYaloFeb112023_02.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Hagai Agmon-Snir · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%9F_%D7%99%D7%A2%D7%9C'),

  ('עין קובי', 'ein-kobi', 'jerusalem_gates', 'מעיין',
   'עין קובי (עין קבו) הוא מעיין שכבה בפארק בגין שבהרי ירושלים, סמוך ליישוב מבוא ביתר. מי המעיין נקווים לבריכה מוצלת, ומהמקום יוצאים מסלולי הליכה בפארק בגין ולכיוון נחל שורק. מתאים לטבילה קצרה ולפיקניק בכל עונות השנה.',
   31.7261111, 35.1155556, 'ChIJrdB4Wc3bAhURjvSlHfrlRPI', 4.4,
   'קל', 90, TRUE, FALSE, TRUE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/AlQabuJan222023_03.jpg/1280px-AlQabuJan222023_03.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Hagai Agmon-Snir · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%9F_%D7%A7%D7%95%D7%91%D7%99'),

  -- ── Shephelah (shfela) ──────────────────────────────────────────────────────────────────
  ('מערת הנטיפים (אבשלום)', 'soreq-stalactite-cave', 'shfela', 'גיאולוגיה',
   'מערת הנטיפים שורק, הידועה גם כ"מערת אבשלום", נמצאת בשמורת טבע במורדות המערביים של הרי יהודה, כשלושה ק"מ ממזרח לבית שמש. המערה עשירה במגוון רחב של נטיפים וזקיפים, וחלקם בני יותר מ-300,000 שנה. הביקור נעשה בשביל מוסדר ומואר בתוך המערה, והגישה מהחניה במדרגות. הכניסה בתשלום, והמערה מתאימה לביקור בכל עונות השנה.',
   31.7558050, 35.0238397, 'ChIJu_eTgtjEAhURsSKEkFPTDfw', 4.7,
   'קל', 60, FALSE, FALSE, TRUE, FALSE, TRUE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ad/Soreq_Cave.jpg/1280px-Soreq_Cave.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Relly.hendel · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%9E%D7%A2%D7%A8%D7%AA_%D7%94%D7%A0%D7%98%D7%99%D7%A4%D7%99%D7%9D_(%D7%A9%D7%95%D7%A8%D7%A7)'),

  ('מערת התאומים', 'twins-cave', 'shfela', 'גיאולוגיה',
   'מערת התאומים היא מערה קרסטית בגדה הצפונית של נחל המערה, בשוליים המערביים של הרי ירושלים, כשני ק"מ ממזרח למושב זנוח. במערה חיה מושבת עטלפים, ולכן היא סגורה למבקרים מ-1 בנובמבר עד 31 במרץ, בתקופת תרדמת החורף שלהם. מומלץ להצטייד בפנס ולשלב את הביקור עם מסלול בנחל המערה.',
   31.7260785, 35.0207089, 'ChIJhYPuYrTEAhURoPJGOLANBeo', 4.5,
   'קל', 60, FALSE, FALSE, TRUE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/35/Entrance_of_the_%22Twins_cave%22_%2C_Israel.jpg/1280px-Entrance_of_the_%22Twins_cave%22_%2C_Israel.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Yuvalr · CC BY-SA 3.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%9E%D7%A2%D7%A8%D7%AA_%D7%94%D7%AA%D7%90%D7%95%D7%9E%D7%99%D7%9D'),

  -- ── Judean Desert (judean_desert) ───────────────────────────────────────────────────────
  ('עינות צוקים (עין פשחה)', 'einot-tsukim', 'judean_desert', 'שמורת טבע',
   'שמורת עינות צוקים משתרעת לאורך החוף הצפון-מערבי של ים המלח, דרומית לקיבוץ קלי"ה, ולפי רשות הטבע והגנים היא השמורה היבשתית הנמוכה בעולם. בחלק המרכזי, הפתוח לקהל, יש בריכות שכשוך במי מעיינות, צמחייה עשירה ומקומות מוצלים; החלק הדרומי ("השמורה החבויה") פתוח רק בסיורים מודרכים. מומלץ בחורף, באביב ובסתיו, כי בקיץ חם מאוד.',
   31.7164967, 35.4519666, 'ChIJsSqvaxQxAxURdv3mxe6pO-0', 4.5,
   'קל', 120, TRUE, FALSE, TRUE, TRUE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d4/Einot-tzukim-reserve-badeteich.JPG/1280px-Einot-tzukim-reserve-badeteich.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Mboesch · CC BY-SA 3.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A2%D7%99%D7%A0%D7%95%D7%AA_%D7%A6%D7%95%D7%A7%D7%99%D7%9D'),

  -- ── Carmel (carmel_emek) ────────────────────────────────────────────────────────────────
  ('המחרקה (קרן הכרמל)', 'muhraka', 'carmel_emek', 'מצפה',
   'קרן הכרמל, הידועה בשמה הערבי המחרקה, היא פסגה בצידו הדרום-מזרחי של רכס הכרמל (474 מטר), כארבעה ק"מ מדרום-מזרח לדאלית אל-כרמל. לפי המסורת, כאן התמודד אליהו הנביא עם נביאי הבעל. במקום פועל מנזר כרמליתי משנת 1867, ומגג התצפית שלו נשקף נוף רחב על עמק יזרעאל, הגלבוע, התבור והגליל. מתאים לביקור בכל עונות השנה.',
   32.6726875, 35.0883125, 'ChIJYze-MeGuHRURGYzuvHEjM-Q', 4.6,
   'קל', 45, FALSE, FALSE, TRUE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d8/Holy_Land_2022_%281%29_P512_Keren_HaCarmel_Monastery.jpg/1280px-Holy_Land_2022_%281%29_P512_Keren_HaCarmel_Monastery.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Fallaner · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A7%D7%A8%D7%9F_%D7%94%D7%9B%D7%A8%D7%9E%D7%9C'),

  -- ── Negev (negev) ── ~1.2 km from the existing "מצפור חווארים" (a lookout, not the trail)
  ('נחל חוורים', 'nahal-havarim', 'negev', 'נחל',
   'נחל חווארים הוא נחל אכזב בנגב המרכזי, דרומית למדרשת בן-גוריון, שמתחבר עם נחל עבדת ויוצר את נחל צין. המסלול הקצר עובר בערוץ בין קירות של סלע חוואר לבן ורך, ובדרך יש בורות מים ומערות שנחצבו בסלע. מתאים למשפחות בחורף ובאביב; בקיץ מומלץ להגיע בשעות הבוקר המוקדמות.',
   30.8420200, 34.7640320, 'ChIJ05AcvfobAhUR0tej233d0f8', 4.6,
   'קל', 90, FALSE, FALSE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d2/NahalHavarimNov212022_03.jpg/1280px-NahalHavarimNov212022_03.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Hagai Agmon-Snir · CC BY-SA 4.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A0%D7%97%D7%9C_%D7%97%D7%95%D7%95%D7%90%D7%A8%D7%99%D7%9D'),

  -- ── Eilat (paran_eilat) ─────────────────────────────────────────────────────────────────
  ('הקניון האדום', 'red-canyon', 'paran_eilat', 'גיאולוגיה',
   'הקניון האדום (גיא שני) הוא קניון צר בנחל שני שבהרי אילת, כ-20 ק"מ צפונית לאילת וממערב לכביש 12. אורכו כ-200 מטר ועומקו כ-30 מטר, וקירות אבן החול שלו בגוונים של אדום, ורוד וסגול. המעבר בקניון נעזר במדרגות ובאחיזות ברזל, והמסלול מתאים למשפחות. מומלץ מאוקטובר עד אפריל, כי בקיץ חם מאוד ואין צל.',
   29.6809150, 34.8830850, 'ChIJBSDKjEFrABURajuTCkIC7_E', 4.8,
   'בינוני', 90, FALSE, FALSE, FALSE, FALSE, TRUE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/03/Israel_Red_Canyon_5.jpg/1280px-Israel_Red_Canyon_5.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'Tiia Monto · CC BY-SA 3.0 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%94%D7%A7%D7%A0%D7%99%D7%95%D7%9F_%D7%94%D7%90%D7%93%D7%95%D7%9D'),

  -- ~375 m from the existing "שמורת נחל שלמה" (a reserve centroid, not this site)
  ('עמודי עמרם', 'amram-pillars', 'paran_eilat', 'גיאולוגיה',
   'עמודי עמרם הם חמישה עמודים טבעיים של אבן חול נובית בגוון ורוד, המתנשאים לגובה של כ-15 מטר על מצוק בתחילת נחל עמרם שבהרי אילת. העמודים נוצרו כשמי גשמים שחקו את הסלע לאורך סדקים במצוק. ניתן להגיע ברכב לחניון סמוך ולהמשיך משם במסלול בנחל עמרם. מומלץ מאוקטובר עד אפריל.',
   29.6527460, 34.9322710, 'ChIJKTZjsfVrABURyZjeNxo4Qdc', 4.8,
   'קל', 60, FALSE, FALSE, FALSE, FALSE, FALSE,
   'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bc/PikiWiki_Israel_37101_Vacation_Experience.jpg/1280px-PikiWiki_Israel_37101_Vacation_Experience.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
   'galya mayer · CC BY 2.5 · Wikimedia Commons',
   'https://he.wikipedia.org/wiki/%D7%A2%D7%9E%D7%95%D7%93%D7%99_%D7%A2%D7%9E%D7%A8%D7%9D')
) AS v(name, source_id, region_slug, category,
       description,
       lat, lng, place_id, rating,
       difficulty, duration, has_water, water_seasonal, has_shade, accessible, featured,
       image, photo_credit,
       wiki_url)
JOIN router.regions r ON r.slug = v.region_slug
ON CONFLICT (source, source_id) DO NOTHING;

-- Guard: every seeded row must exist (a missing region slug would silently drop a row).
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM router.locations
  WHERE source = 'manual' AND source_id IN (
    'majrase','saar-falls','mount-bental','gilabun-falls','daliyot-falls','black-waterfall',
    'birkat-ram','ein-keshatot','mitzpe-gadot','ein-moda','ein-shokek','givat-hamoreh',
    'mount-barkan-lookout','sataf','ein-hanya','nahal-ktalav','ein-yael','ein-kobi',
    'soreq-stalactite-cave','twins-cave','einot-tsukim','muhraka','nahal-havarim',
    'red-canyon','amram-pillars');
  IF n <> 25 THEN
    RAISE EXCEPTION '0018: expected 25 seeded locations, found %', n;
  END IF;
END $$;

COMMIT;
