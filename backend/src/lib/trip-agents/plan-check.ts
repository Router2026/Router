// The last check of a finished day, in code, on the plan the user really gets. It always runs: after
// agent 6, instead of it when it failed, and for the backup planners. Everything the day doesn't meet
// is reported in Hebrew: what, why, and what to do instead. Nothing is hidden and nothing is guessed:
// what we have no data for (official closures, most opening hours) is reported as not checked.

import { parseTime } from "@/lib/ai-route/sequence";
import { sanitizeForPrompt } from "@/lib/ai-route/text";
import { MAX_FORECAST_DAYS_AHEAD, type ConditionCode } from "./conditions-agent";
import type { TripIntent } from "./intent-agent";
import { conditionHe } from "./labels";
import type { PipelineAlternative } from "./pipeline";
import { openDuring, type SavedHours } from "./opening-hours";
import { FOOD_CATEGORY } from "./osm-food";
import type { DayPlan } from "./planner-agent";
import { checkPlan, type PlanIssueCode, type ReviewResult } from "./review-agent";
import type { PoiCandidate } from "./types";
import type { PlanCheck, UnmetRequirement } from "./unmet";

/** A traveller's recent report from one of the stops. `danger: false`: an ordinary one (water level, parking). */
export interface PlaceNotice { locationId: number; content: string; date: string; type?: string; danger?: boolean }
export type NoticeFetcher = (locationIds: number[]) => Promise<PlaceNotice[]>;

/** Same as "recent" on the reports page (frontend utils/reportAge.ts). */
export const NOTICE_DAYS = 14;
const READ_TIMEOUT_MS = 3000;

export const fetchPlaceNotices: NoticeFetcher = async (ids) => {
  const { rawDb } = await import("@/lib/db/raw-client"); // only when used: the wizard's pure helpers import this file
  const { rows } = await rawDb.query<{ location_id: number; content: string; created_at: string | Date; report_type?: string; danger?: boolean }>(
    `SELECT location_id, content, created_at, report_type,
            (report_type = 'סכנה' OR content ~ '(סגור|נסגר|חסום|חסומ|זיהום|מזוהמ|מזוהם|ביוב)') AS danger
     FROM community_reports
     WHERE location_id = ANY($1::int[])
       AND created_at > now() - make_interval(days => $2)
     ORDER BY created_at DESC
     LIMIT 60`,
    [ids, NOTICE_DAYS],
  );
  return rows.map((r) => ({ locationId: r.location_id, content: r.content, date: new Date(r.created_at).toISOString().slice(0, 10), type: r.report_type, danger: r.danger }));
};

/** Opening hours saved in our DB, by place id. */
export type HoursFetcher = (locationIds: number[]) => Promise<Map<number, SavedHours>>;

export const fetchSavedHours: HoursFetcher = async (ids) => {
  const { rawDb } = await import("@/lib/db/raw-client");
  const { rows } = await rawDb.query<{ id: number; google_opening_hours: SavedHours }>(
    `SELECT id, google_opening_hours FROM locations WHERE id = ANY($1::int[]) AND google_opening_hours IS NOT NULL`, [ids],
  );
  return new Map(rows.map((r) => [r.id, r.google_opening_hours]));
};

/** null = it could not be read, which is said to the user. */
async function read<T>(what: string, ids: number[], fetcher: (ids: number[]) => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fetcher(ids),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), READ_TIMEOUT_MS); }),
    ]);
  } catch (err) {
    console.error(`[trip-agents:check] reading ${what} failed`, err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface CheckInput {
  plan: DayPlan;
  intent: TripIntent;
  /**
   * done: agent 6 finished. failed: it (or every agent) couldn't run, so the user is warned.
   * update: a small change to an existing day, which agent 6 doesn't review.
   */
  review: "done" | "failed" | "update";
  result?: Pick<ReviewResult, "unmet" | "unappliedRemovals">;
  /** Stops added after agent 6 finished. */
  addedAfterReview?: number[];
  alternatives?: PipelineAlternative[];
  today: string;
}

const WEATHER_ADVICE: Partial<Record<ConditionCode, string>> = {
  rain: "קחו ביגוד לגשם ונעליים שלא מחליקות, ואל תיכנסו לנחלים.",
  heat: "צאו מוקדם, קחו לפחות 3 ליטר מים לאדם והימנעו מהליכה בצהריים.",
  strong_wind: "התרחקו משפת מצוקים ומעצים, ושקלו להחליף את העצירה.",
  after_dark: "הקדימו את העצירה או קצרו עצירה לפניה.",
};

const quoted = (places: { name: string }[]) => places.map((p) => `"${p.name}"`).join(", ");
const hebrewDate = (iso: string) => iso.split("-").reverse().join(".");

export async function checkFinalPlan(input: CheckInput, deps: { notices?: NoticeFetcher; hours?: HoursFetcher } = {}): Promise<PlanCheck> {
  const { plan, intent } = input;
  const places = plan.stops.map((s) => s.place);
  const byId = new Map(places.map((p) => [p.id, p]));
  const unmet: UnmetRequirement[] = [];
  const add = (kind: UnmetRequirement["kind"], code: string, what: string, why: string, suggestion: string, about: PoiCandidate[] = []) =>
    unmet.push({ kind, code, what, why, suggestion, placeIds: about.map((p) => p.id) });
  /** A real alternative that solves it, else the general advice. */
  const instead = (fits: (p: PoiCandidate) => boolean, otherwise: string, verb = "להחליף עצירה ב") => {
    const alt = (input.alternatives ?? []).find((a) => a.kind === "spare" && !a.codes.length && !byId.has(a.place.id) && fits(a.place));
    return alt ? `אפשר ${verb}"${alt.place.name}".` : otherwise;
  };

  const ids = [...new Set(places.map((p) => p.id).filter((id) => id > 0))];
  const [notices, hours] = ids.length
    ? await Promise.all([read("community reports", ids, deps.notices ?? fetchPlaceNotices), read("opening hours", ids, deps.hours ?? fetchSavedHours)])
    : [[], new Map<number, SavedHours>()];

  // ── Safety ──
  const seen = new Set<number>();
  for (const n of notices ?? []) {
    const place = byId.get(n.locationId);
    if (!place || n.danger === false || seen.has(place.id)) continue; // newest per place
    seen.add(place.id);
    add("safety", "danger_report", `דיווח על סכנה, סגירה או זיהום ב"${place.name}"`,
      `מטייל דיווח ב-${hebrewDate(n.date)}: "${sanitizeForPrompt(n.content, 160)}". הדיווח לא אומת.`,
      `בררו לפני היציאה שהמקום פתוח ובטוח. ${instead(() => true, "אם לא, הורידו את העצירה מהמסלול.")}`, [place]);
  }
  const hoursUnknown: PoiCandidate[] = [];
  for (const s of plan.stops) {
    const r = openDuring(hours?.get(s.place.id), intent.date, parseTime(s.arrivalTime), parseTime(s.departureTime));
    if (!r) { hoursUnknown.push(s.place); continue; }
    if (r.open) continue;
    add("safety", "closed", `"${s.place.name}" לא פתוח בכל זמן הביקור (${s.arrivalTime}–${s.departureTime})`,
      r.hours ? `שעות הפתיחה באותו יום, לפי Google: ${r.hours}.` : "לפי Google, המקום סגור באותו יום.",
      `שנו את השעה או החליפו את העצירה. ${instead(() => true, "")}`.trim(), [s.place]);
  }
  const weather = new Map<ConditionCode, PoiCandidate[]>();
  const noForecast: PoiCandidate[] = [];
  for (const s of plan.stops) {
    for (const c of s.conditions) {
      if (c.code === "no_forecast") noForecast.push(s.place);
      // The season, not the forecast, and the stop's card already says it: nothing to fix.
      else if (c.code === "cold_water") continue;
      // A pinned stop the weather makes dangerous has its own message (pinRisks).
      else if (c.severity === "warning") weather.set(c.code, [...(weather.get(c.code) ?? []), s.place]);
    }
  }
  for (const [code, about] of weather) {
    add("safety", `weather_${code}`, `${conditionHe(code)}: ${quoted(about)}`,
      code === "after_dark" ? "העצירה מסתיימת אחרי השקיעה." : "כך לפי התחזית ליום הטיול.",
      WEATHER_ADVICE[code] ?? "שקלו להחליף את העצירה או לדחות את הטיול.", about);
  }

  // ── What the user asked for ──
  if (input.review === "failed") {
    add("request", "not_reviewed", "סוכן הביקורת לא בדק את התוכנית",
      "הוא לא היה זמין, אז הרצנו רק בדיקות קבועות: מרחקים, שעות, מים, צל, נגישות, רמת קושי ומזג אוויר. דרישות אחרות שכתבתם לא נבדקו.",
      "עברו על העצירות מול מה שביקשתם, או בנו את המסלול שוב מאוחר יותר.");
  }
  const askedDate = intent.asked?.date;
  if (askedDate) {
    add("request", "date_changed", `התאריך שביקשתם (${hebrewDate(askedDate)}) כבר עבר`, `התוכנית נבנתה ל-${hebrewDate(intent.date)}.`, "כתבו תאריך אחר ובנו שוב.");
  }
  if (intent.asked?.moved) {
    add("request", "day_moved", intent.asked.moved, "", "אם התכוונתם ליום או לשעה אחרים, כתבו אותם ובנו שוב.");
  }
  const askedStops = intent.asked?.stops;
  if (askedStops && plan.stops.length < askedStops && !plan.shortfall) {
    add("request", "fewer_stops", `ביקשתם ${askedStops} עצירות, ובמסלול יש ${plan.stops.length}`,
      askedStops > intent.max_stops ? `התוכנית מוגבלת ל-${intent.max_stops} עצירות ביום.` : "לא נמצאו מספיק מקומות מתאימים שנכנסים ביום ובמרחק סביר.",
      instead(() => true, "אפשר להרחיב את האזור, או להתחיל מוקדם יותר.", "להוסיף עצירה: "));
  }

  const issues = checkPlan(plan, intent);
  const about = (code: PlanIssueCode) => issues.filter((i) => i.code === code).flatMap((i) => (i.placeId !== undefined && byId.has(i.placeId) ? [byId.get(i.placeId)!] : []));
  const has = (code: PlanIssueCode) => issues.some((i) => i.code === code);
  if (has("too_few_stops") && !plan.shortfall && !askedStops) {
    add("request", "too_few_stops", "נמצאו מעט מדי עצירות ליום שלם", "לא היו עוד מקומות מתאימים שנכנסים ביום ובמרחק סביר.", instead(() => true, "אפשר להרחיב את האזור או את הסגנון.", "להוסיף עצירה: "));
  }
  if (has("missing_water")) {
    add("request", "missing_water", "ביקשתם מים, ואין במסלול עצירה שידוע שיש בה מים", "אף מקום עם מים מאומתים לא נכנס ליום.",
      instead((p) => p.hasWater, 'אפשר לנסות את הכפתור "יותר מים", או אזור אחר.'));
  }
  const lost = (intent.constraints?.must ?? []).filter((m) => has("missing_required") && !byId.has(m.place.id));
  if (lost.length) {
    add("request", "missing_required", `ביקשתם להיכנס ל: ${quoted(lost.map((m) => m.place))}, והמקום לא במסלול`, "הוא לא נכנס ביום הזה.", "אפשר להוסיף אותו, או לשנות את השעות.");
  }
  // Who is coming: what our data can't confirm is said, never assumed.
  const people = intent.people;
  const food = places.filter((p) => p.category === FOOD_CATEGORY);
  if (people?.dog) {
    add("unchecked", "dog", "לא ידוע אם אפשר להיכנס עם כלב", "אין לנו מידע על כניסת כלבים למקומות במסלול, ובחלק משמורות הטבע היא אסורה.", "בדקו עם כל מקום לפני היציאה, וקחו רצועה ומים.");
  }
  const notKosher = food.filter((p) => !p.description.includes("כשר"));
  if (people?.kosher && (notKosher.length || !food.length)) {
    add("unchecked", "kosher", notKosher.length ? `הכשרות לא ידועה ב: ${quoted(notKosher)}` : "לא מצאנו מקום אוכל שמסומן ככשר", "המידע על כשרות במפה חלקי.", "בדקו תעודה במקום, או קחו אוכל מהבית.", notKosher);
  }
  if (people && (people.budget !== null || people.cheap)) {
    add("unchecked", "prices", `מחירי הכניסה לא ידועים${people.budget !== null ? `, אז לא בדקנו אם היום נכנס ב-${people.budget} ₪` : ""}`, "אין לנו מחירים במאגר.", "בדקו דמי כניסה באתר של כל מקום. בגנים לאומיים ובשמורות יש לרוב תשלום.");
  }
  const noShade = intent.needs_shade ? plan.stops.filter((s) => !s.place.hasShade && !s.pinnedKey && s.place.category !== FOOD_CATEGORY).map((s) => s.place) : [];
  if (noShade.length) {
    add("request", "missing_shade", `ביקשתם צל, ואין לנו מידע שיש צל ב: ${quoted(noShade)}`, "המידע על צל חסר או לא מאומת במקומות האלה.",
      instead((p) => p.hasShade, "תכננו אותם לשעות הבוקר וקחו כובע."), noShade);
  }
  const notAccessible = about("not_accessible");
  if (notAccessible.length) {
    add("request", "not_accessible", `ביקשתם נגישות, ואין לנו מידע שהמקומות האלה נגישים: ${quoted(notAccessible)}`, "המידע על נגישות חסר או לא מאומת.",
      instead((p) => p.accessible, "התקשרו למקום לפני היציאה כדי לוודא נגישות."), notAccessible);
  }
  const tooHard = about("too_hard");
  if (tooHard.length) {
    add("request", "too_hard", `ביקשתם מסלול קל, אבל אלה מאתגרים: ${quoted(tooHard)}`, "לא נמצאה עצירה קלה יותר שמתאימה ליום.",
      instead((p) => p.difficulty === "קל", 'אפשר לנסות את הכפתור "קל יותר", או להוריד את העצירה.'), tooHard);
  }
  if (has("not_hard_enough")) {
    add("request", "not_hard_enough", "ביקשתם מסלול מאתגר, ואין במסלול עצירה שמסומנת כמאתגרת", "לא נמצא מסלול מאתגר שמתאים ליום.",
      instead((p) => p.difficulty === "מאתגר", "אפשר לנסות אזור אחר."));
  }
  const far = about("far_from_anchor");
  if (far.length) {
    add("request", "far_from_anchor", `רחוק מ${intent.anchor?.name ?? "המקום שביקשתם"}: ${far.map((p) => `"${p.name}" (${Math.round(p.distanceKm ?? 0)} ק"מ)`).join(", ")}`,
      "לא נמצאו מספיק מקומות מתאימים קרובים יותר.", 'אפשר להחליף את העצירה, או לנסות את הכפתור "פחות נסיעה".', far);
  }
  const longLeg = about("long_leg");
  if (longLeg.length) {
    add("request", "long_leg", `נסיעה ארוכה עד: ${plan.stops.filter((s) => longLeg.includes(s.place)).map((s) => `"${s.place.name}" (${s.driveMinutesFromPrev} דק')`).join(", ")}`,
      "המקומות המתאימים לא קרובים זה לזה.", 'אפשר להחליף את העצירה, או לנסות את הכפתור "פחות נסיעה".', longLeg);
  }
  if (has("long_drive")) {
    add("request", "long_drive", `${plan.totalDriveMinutes} דקות נסיעה, חלק גדול מהיום`, "המקומות המתאימים לא קרובים זה לזה.", 'אפשר להוריד עצירה, או לנסות את הכפתור "פחות נסיעה".');
  }
  const last = plan.stops.at(-1);
  if (last && intent.end_time && parseTime(last.departureTime) > parseTime(intent.end_time)) {
    add("request", "past_end_time", `המסלול מסתיים ב-${last.departureTime}, אחרי ${intent.end_time} שביקשתם`, "העצירות והנסיעות לא נכנסות בשעות שנקבעו.", "אפשר לקצר או להוריד עצירה.");
  }
  // Agent 6's own findings: what no fixed check can read (e.g. "a place for dogs").
  // Prices have their own "not checked" line.
  const saysPrices = (u: { what: string }) => unmet.some((x) => x.code === "prices") && /תקציב|מחיר|שקל|₪|עלות/.test(u.what);
  for (const u of input.result?.unmet ?? []) if (!saysPrices(u)) add("request", "review", u.what, u.why, u.suggestion);
  const doubted = (input.result?.unappliedRemovals ?? []).flatMap((id) => byId.get(id) ?? []);
  if (doubted.length) {
    add("request", "review_doubt", `ייתכן שלא מתאים לבקשה: ${quoted(doubted)}`, "סוכן הביקורת הציע להחליף, אבל החלופה לא יצרה יום טוב יותר.", "בדקו את העצירה, והחליפו אותה אם היא לא מתאימה.", doubted);
  }

  // ── What nobody checked ──
  if (noForecast.length) {
    const ahead = Math.round((Date.parse(intent.date) - Date.parse(input.today)) / 86_400_000);
    add("unchecked", "no_forecast", noForecast.length === places.length ? "מזג האוויר לא נבדק" : `מזג האוויר לא נבדק ב: ${quoted(noForecast)}`,
      ahead > MAX_FORECAST_DAYS_AHEAD ? "התחזית זמינה רק עד כשבועיים מראש." : "לא הצלחנו לקבל תחזית.",
      "בדקו את התחזית ואזהרות השיטפונות לפני היציאה.", noForecast);
  }
  const unrated = intent.difficulty === "easy" ? places.filter((p) => !p.difficulty && p.category !== FOOD_CATEGORY) : [];
  if (unrated.length) {
    add("unchecked", "difficulty_unknown", `רמת הקושי לא ידועה ב: ${quoted(unrated)}`, "המקומות האלה עוד לא דורגו.", "קראו על המסלול לפני שיוצאים.", unrated);
  }
  const late = (input.addedAfterReview ?? []).flatMap((id) => byId.get(id) ?? []);
  if (late.length) {
    add("unchecked", "added_after_review", `נוספו אחרי הביקורת: ${quoted(late)}`, "הן השלימו את מספר העצירות, ועברו רק את הבדיקות הקבועות.", "ודאו שהן מתאימות למה שביקשתם.", late);
  }
  if (input.review === "update") {
    add("unchecked", "not_reviewed", "העדכון עבר בדיקות קבועות בלבד", "סוכן הביקורת בודק רק תוכנית חדשה.", "ודאו שהעצירות מתאימות למה שביקשתם.");
  }
  add("unchecked", "hours_closures",
    hoursUnknown.length ? `סגירות רשמיות לא נבדקו, וגם לא שעות הפתיחה של: ${quoted(hoursUnknown)}` : "סגירות רשמיות ושינויים בחגים לא נבדקו",
    `אין לנו את המידע הזה${notices ? "" : ", וגם דיווחי המטיילים לא היו זמינים"}.`,
    "בדקו באתר של כל מקום, או במוקד רשות הטבע והגנים *3639.");

  const facts = Object.fromEntries(plan.stops.map((s) => {
    const known = openDuring(hours?.get(s.place.id), intent.date, parseTime(s.arrivalTime), parseTime(s.departureTime));
    return [s.place.id, {
      hours: known ? known.hours || "סגור" : null,
      reports: (notices ?? []).filter((n) => n.locationId === s.place.id).slice(0, 2)
        .map((n) => ({ type: n.type ?? "דיווח", text: sanitizeForPrompt(n.content, 160), date: n.date, danger: n.danger !== false })),
    }];
  }));
  return { reviewed: input.review === "done", unmet, facts };
}
