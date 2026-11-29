// Build a day route from a group plan, with the trip agents (lib/trip-agents/bucket.ts):
// agent 3 (weather/safety for the plan's date) → agent 4 (order and schedule) → agent 5 (title,
// overview, tips). The places come from the plan, not from a search:
//
//   1. the places the organizers chose, most liked first;
//   2. when fewer than two were chosen, the most liked open ones fill in.
//
// Up to MAX_PLACES go in, in that order (agent 4 keeps the order as the priority when the day is
// full). Free-text ideas can't be stops; they go to agent 5 with the group's notes, likes, title
// and who is coming, so the write-up speaks to what the group asked for.
//
// The route belongs to the organizer who built it. Every signed-in member joins it as a
// collaborator (migration 0015), so it shows up in their My Trips; the plan page shows its stops
// to everyone, guests included.

import { rawDb } from "@/lib/db/raw-client";
import { createRoute } from "@/lib/routes/route-service";
import { fetchBucketPois } from "@/lib/trip-bucket/bucket-db";
import { runBucketPipeline, toSmartPlan, type BucketDeps } from "@/lib/trip-agents/bucket";
import { GROUP_LABELS } from "@/lib/ai-route/http";
import type { StepListener } from "@/lib/trip-agents/progress";
import { assert, fail, type PlanRow } from "./http";
import { isOrganizer, type Actor } from "./permissions";
import type { PlanMember, PlanPlace, PlanState } from "./plan-service";

export const MAX_PLACES = 7;
export const MIN_PLACES = 2;

const KIND_HE: Record<string, string> = { trip: "טיול", birthday: "יום הולדת", team: "גיבוש", camping: "קמפינג", other: "יציאה" };

export interface PlacePick {
  /** Location ids, in priority order. */
  ids: number[];
  /** Chosen or liked places that didn't fit under MAX_PLACES. */
  overflow: PlanPlace[];
  /** Free-text ideas (no location): not stops, but the summary hears about them. */
  ideas: PlanPlace[];
  /** true when the chosen places weren't enough and liked open ones filled in. */
  filledFromLikes: boolean;
}

const byLikes = (a: PlanPlace, b: PlanPlace) => b.likes - a.likes || a.id - b.id;

export function pickPlaces(places: readonly PlanPlace[]): PlacePick {
  const real = places.filter(p => p.location_id != null);
  const chosen = real.filter(p => p.status === "chosen").sort(byLikes);
  const open = real.filter(p => p.status === "open").sort(byLikes);
  const filledFromLikes = chosen.length < MIN_PLACES;
  const ordered = filledFromLikes ? [...chosen, ...open] : chosen;
  return {
    ids: ordered.slice(0, MAX_PLACES).map(p => p.location_id!),
    overflow: ordered.slice(MAX_PLACES),
    ideas: places.filter(p => p.location_id == null && p.status !== "dropped").sort(byLikes),
    filledFromLikes,
  };
}

/**
 * What the group asked for, in Hebrew, for agent 5's "User asked". Kept short (the prompt caps it
 * at 500 characters) with the most telling parts first. It is user text: the prompt treats it as
 * data, never as instructions.
 */
export function groupRequestText(state: Pick<PlanState, "plan" | "going">, members: readonly PlanMember[], pick: PlacePick, places: readonly PlanPlace[]): string {
  const { plan } = state;
  const parts: string[] = [];
  const group = plan.group_type ? GROUP_LABELS[plan.group_type as keyof typeof GROUP_LABELS] : null;
  parts.push(`${KIND_HE[plan.kind] ?? "יציאה"} קבוצתי: "${plan.title}"${group ? `, ${group}` : ""}${state.going ? `, ${state.going} משתתפים` : ""}.`);
  if (plan.description) parts.push(`מה רוצים: ${plan.description}.`);

  const picked = new Set(pick.ids);
  const voices = places
    .filter(p => p.location_id != null && picked.has(p.location_id))
    .map(p => `${p.name} (${p.likes} לייקים${p.note ? `, "${p.note}"` : ""})`);
  if (voices.length) parts.push(`המקומות שהקבוצה בחרה: ${voices.join("; ")}.`);
  if (pick.ideas.length) parts.push(`רעיונות נוספים של הקבוצה: ${pick.ideas.slice(0, 4).map(p => p.name).join(", ")}.`);
  if (members.some(m => m.plus_count > 0)) parts.push("חלק מביאים איתם עוד אנשים.");
  return parts.join(" ");
}

export interface BuiltRoute { route_id: number; stops: number; warnings: string[]; ideas: string[]; filled_from_likes: boolean }

/** The route builder for POST /api/plans/:id/build-route. Organizers only, signed in. */
export async function buildRouteFromPlan(
  plan: PlanRow,
  actor: Actor,
  state: PlanState,
  opts: { useModel: boolean; onStep?: StepListener; pipeline?: (pois: Parameters<typeof runBucketPipeline>[0], deps: BucketDeps) => ReturnType<typeof runBucketPipeline> },
): Promise<BuiltRoute> {
  assert(isOrganizer(actor) && actor.userId != null, () => fail.forbidden());
  const pick = pickPlaces(state.places);
  assert(pick.ids.length >= MIN_PLACES, () => fail.invalid("Choose or like at least two places from the app first"));

  const fetched = await fetchBucketPois(pick.ids.map(String));
  // The DB returns them in any order; the planner reads the order as priority.
  const rank = new Map(pick.ids.map((id, i) => [String(id), i]));
  const pois = fetched.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
  assert(pois.length >= MIN_PLACES, () => fail.invalid("Choose or like at least two places from the app first"));

  const result = await (opts.pipeline ?? runBucketPipeline)(pois, {
    useModel: opts.useModel,
    onStep: opts.onStep,
    date: plan.chosen_date,
    query: groupRequestText(state, state.members, pick, state.places),
  });
  assert(result.plan.stops.length > 0, () => fail.conflict("NO_STOPS", "None of the places fit into one day"));
  const smart = toSmartPlan(result);

  const [sh, sm] = result.plan.startTime.split(":").map(Number);
  const [eh, em] = result.plan.endTime.split(":").map(Number);
  const route = await createRoute({
    user_id: actor.userId,
    name: (smart.route_title || plan.title).slice(0, 100),
    description: smart.route_description || undefined,
    region_id: plan.region_id ?? undefined,
    group_type: plan.group_type ? GROUP_LABELS[plan.group_type as keyof typeof GROUP_LABELS] : undefined,
    total_duration_hours: Math.max(0, Math.round(((eh * 60 + em) - (sh * 60 + sm)) / 6) / 10),
    total_distance_km: result.plan.totalDistanceKm,
    why: smart.why,
    stops: smart.stops.map((s, i) => ({
      location_id: Number(s.location_id), poi_name: s.poi_name, order_index: i,
      arrival_time: s.arrival_time, duration_minutes: s.duration_minutes,
      smart_insight: s.smart_insight, reason: s.reason ?? null,
    })),
  });
  const routeId = Number(route.id);

  // Every signed-in member plans along on the route (and sees it in My Trips).
  await rawDb.query(
    `INSERT INTO route_collaborators (route_id, user_id)
     SELECT $1, m.user_id FROM plan_members m
      WHERE m.plan_id = $2 AND m.user_id IS NOT NULL AND m.user_id <> $3
     ON CONFLICT DO NOTHING`,
    [routeId, plan.id, actor.userId],
  );
  await rawDb.query(`UPDATE plans SET route_id = $2, updated_at = now() WHERE id = $1`, [plan.id, routeId]);

  const warnings = [
    ...result.warnings,
    ...pick.overflow.map(p => `${p.name} לא נכנס: עד ${MAX_PLACES} מקומות ביום אחד`),
  ];
  return { route_id: routeId, stops: result.plan.stops.length, warnings, ideas: pick.ideas.map(p => p.name), filled_from_likes: pick.filledFromLikes };
}

export interface PlanRouteSummary {
  id: number; name: string; total_distance_km: number | null; total_duration_hours: number | null;
  stops: { name: string; arrival_time: string | null; main_image: string | null }[];
}

/** The plan's route, short, for the plan page (guests included: they can't open /TripDetail). */
export async function planRouteSummary(routeId: number | null): Promise<PlanRouteSummary | null> {
  if (!routeId) return null;
  const { rows } = await rawDb.query<{ id: number; name: string; total_distance_km: string | null; total_duration_hours: string | null }>(
    `SELECT id, name, total_distance_km, total_duration_hours FROM routes WHERE id = $1`, [routeId],
  );
  if (!rows[0]) return null;
  const { rows: stops } = await rawDb.query<{ name: string; arrival_time: string | null; main_image: string | null }>(
    `SELECT COALESCE(l.name, s.poi_name) AS name, s.arrival_time, l.main_image
       FROM route_stops s LEFT JOIN locations l ON l.id = s.location_id
      WHERE s.route_id = $1 ORDER BY s.order_index`,
    [routeId],
  );
  const num = (v: string | null) => (v == null ? null : Number(v));
  return { id: rows[0].id, name: rows[0].name, total_distance_km: num(rows[0].total_distance_km), total_duration_hours: num(rows[0].total_duration_hours), stops };
}
