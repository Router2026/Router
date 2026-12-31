// src/lib/public-trips/public-trips-service.ts
//
// OPTIMIZATIONS:
//  1. getPublicTrips fetches routes AND their stops in a SINGLE SQL query
//     using a LEFT JOIN + aggregation (json_agg), eliminating the sequential
//     N+1 "attachStops" round-trip.
//  2. The aggregated stops are ordered and filtered inside SQL — no extra round-trip.
//  3. getPublicTripById similarly uses a single JOIN for the detail view.
//  4. Searching and paging the feed is in route-search.ts.

import { rawDb } from "@/lib/db/raw-client";
import { userImageSql } from "@/lib/users/user-image";
import { PUBLIC_NAME, PUBLIC_USERNAME } from "@/lib/users/public-name";
import { defaultVisitMinutes } from "@/lib/ai-route/categories";
import { estimateDriveMinutes, formatTime, haversineMeters, parseTime, ROAD_FACTOR } from "@/lib/ai-route/sequence";
import { notifyFollowers } from "@/lib/notifications/notification-service";
import { openingHoursLines } from "@/lib/locations/location-service";
import { createRoute, type PlannedBy, type RouteStop } from "@/lib/routes/route-service";
import { detailColumns, normalizeDifficulty, type PracticalDetails } from "@/lib/routes/route-details";

export interface RouteImageRow {
  id: number;
  route_id: number;
  image_url: string;
  caption?: string;
  created_at: Date;
}

export interface PublicTrip {
  id:               number;
  user_id:          number;
  title:            string;
  description:      string | null;
  route_geojson:    object | null;
  is_public:        boolean;
  created_at:       Date;
  /** null when it is an email address. */
  creator_username: string | null;
  /** The name to show; the username is only the account's address. */
  creator_name:     string;
  creator_avatar:   string | null;
  /** 'router' for an official account. */
  creator_badge:    string | null;
  location_count:   number;
  locations:        PublicTripLocation[];
  region?:          string;
  region_slug?:     string;
  /** 'ai' only when the AI planner made the day; undefined when it isn't known. */
  planned_by?:      PlannedBy;
  views_count:      number;
  saves_count:      number;
  /** Said by the creator; missing when not said. */
  best_seasons?:    string[];
  entry_cost?:      "free" | "paid";
  needs_booking?:   boolean;
  /** Said by the creator, or true when the last stop is where the first one is. */
  is_circular?:     boolean;
  /** Counted over the stops whose place is known to have it; missing when none is. */
  accessible?:      "all" | "some";
  /** The newest field report on one of the stops, up to two weeks old. */
  latest_report?:   StopReport;
  /** Only for the owner and admins. */
  review_status?:   string;
  /** Detail view, signed-in viewer. */
  user_saved?:      boolean;
  difficulty?:      string;
  group_type?:      string;
  style?:           string;
  total_duration_hours?: number;
  total_distance_km?:    number;
  user_description?:  string;
  image_url?:         string;
  video_url?:         string;
  points_of_interest?: string;
  recommended_stops?:  string;
  route_images?:       RouteImageRow[];
  likes_count?:    number;
  comments_count?: number;
  average_rating?: number;
  ratings_count?:  number;
}

export interface PublicTripLocation {
  id:           number;
  location_id:  number;
  name:         string;
  category:     string;
  latitude:     number;
  longitude:    number;
  main_image:   string | null;
  order_index:  number;
  region_name?: string;
  difficulty?:  string;
  arrival_time?:      string;
  duration_minutes?:  number;
  smart_insight?:     string;
  has_water?:         boolean;
  has_shade?:         boolean;
  accessible?:        boolean;
  // Detail view only:
  description?:       string;
  opening_hours?:     string[];
  /** From the stop before this one, in a straight line with a road factor: an estimate. */
  drive_minutes?:     number;
  drive_km?:          number;
}

export interface StopReport {
  id:            number;
  location_id:   number;
  location_name: string;
  report_type:   string;
  severity:      string;
  content:       string;
  created_at:    string;
}

/** The routes of one person, newest first; the community feed is route-search.ts. */
export interface PublicTripsQuery {
  user_id?:    number;
  limit?:      number;
}

// ── helpers ────────────────────────────────────────────────────────────────

function parseStops(raw: unknown): PublicTripLocation[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[])
    .map(r => ({
      id:               (r.rs_id          as number) ?? 0,
      location_id:      (r.location_id    as number) ?? 0,
      name:             (r.name           as string) || "מיקום",
      category:         (r.category       as string) || "טבע",
      // 0,0 = no position known (a stop kept by name only): listed, but not on the map.
      latitude:         Number(r.latitude) || 0,
      longitude:        Number(r.longitude) || 0,
      main_image:       (r.main_image     as string) || null,
      order_index:      (r.order_index    as number) ?? 0,
      region_name:      (r.region_name    as string) || undefined,
      difficulty:       (r.difficulty     as string) || undefined,
      arrival_time:     (r.arrival_time   as string) || undefined,
      duration_minutes: (r.duration_minutes as number) || undefined,
      smart_insight:    (r.smart_insight  as string) || undefined,
      // In the DB `false` means "not known", so only `true` is passed on.
      has_water:        r.has_water  === true || undefined,
      has_shade:        r.has_shade  === true || undefined,
      accessible:       r.accessible === true || undefined,
    }));
}

const hasPosition = (s: PublicTripLocation) => s.latitude !== 0 || s.longitude !== 0;
const metersBetween = (a: PublicTripLocation, b: PublicTripLocation) =>
  haversineMeters({ lat: a.latitude, lng: a.longitude }, { lat: b.latitude, lng: b.longitude });

/** What the stops say about the whole route. */
export function stopFacts(stops: PublicTripLocation[]): { endsAtStart: boolean; accessible?: "all" | "some" } {
  const first = stops[0], last = stops.at(-1);
  const endsAtStart = stops.length >= 3 && !!first && !!last && hasPosition(first) && hasPosition(last) && metersBetween(first, last) <= 500;
  const n = stops.filter(s => s.accessible).length;
  return { endsAtStart, accessible: n === 0 ? undefined : n === stops.length ? "all" : "some" };
}

/** Adds the drive from the stop before. Skipped where a position is missing. */
export function withDrives(stops: PublicTripLocation[]): PublicTripLocation[] {
  return stops.map((s, i) => {
    const prev = stops[i - 1];
    if (!prev || !hasPosition(prev) || !hasPosition(s)) return s;
    const meters = metersBetween(prev, s);
    // Closer than this is a walk between two spots of the same place.
    if (meters < 150) return { ...s, drive_minutes: 0, drive_km: 0 };
    return { ...s, drive_minutes: estimateDriveMinutes(meters), drive_km: Math.round(meters * ROAD_FACTOR / 100) / 10 };
  });
}

function rowToTrip(r: Record<string, unknown>): PublicTrip {
  const stops = parseStops(r.stops);
  const facts = stopFacts(stops);
  return {
    id:               r.id          as number,
    user_id:          r.user_id     as number,
    title:            (r.name       as string) || "מסלול",
    description:      (r.description as string) || null,
    route_geojson:    null,
    is_public:        true,
    created_at:       r.created_at  as Date,
    creator_username: (r.creator_username as string) || null,
    creator_name:     (r.creator_name as string) || "מטייל",
    creator_avatar:   (r.creator_avatar  as string) || null,
    creator_badge:    (r.creator_badge as string) || null,
    planned_by:       (r.planned_by as PlannedBy) || undefined,
    views_count:      Number(r.views_count) || 0,
    saves_count:      Number(r.saves_count) || 0,
    best_seasons:     (r.best_seasons as string[] | null) ?? undefined,
    entry_cost:       (r.entry_cost as "free" | "paid" | null) ?? undefined,
    needs_booking:    (r.needs_booking as boolean | null) ?? undefined,
    is_circular:      (r.is_circular as boolean | null) ?? (facts.endsAtStart || undefined),
    accessible:       facts.accessible,
    latest_report:    (r.latest_report as StopReport | null) ?? undefined,
    region_slug:      (r.region_slug as string) || undefined,
    location_count:   stops.length,
    locations:        stops,
    region:           (r.region     as string) || undefined,
    difficulty:       normalizeDifficulty(r.difficulty) ?? undefined,
    group_type:       (r.group_type as string) || undefined,
    style:            (r.style      as string) || undefined,
    total_duration_hours: Number.parseFloat(r.total_duration_hours as string) || undefined,
    total_distance_km:    Number.parseFloat(r.total_distance_km    as string) || undefined,
    user_description:     (r.user_description  as string) || undefined,
    image_url:            (r.image_url          as string) || undefined,
    video_url:            (r.video_url          as string) || undefined,
    points_of_interest:   (r.points_of_interest as string) || undefined,
    recommended_stops:    (r.recommended_stops  as string) || undefined,
    likes_count:          Number.parseInt(r.likes_count    as string, 10) || 0,
    comments_count:       Number.parseInt(r.comments_count as string, 10) || 0,
    average_rating:       Number.parseFloat(r.average_rating as string) || 0,
    ratings_count:        Number.parseInt(r.ratings_count  as string, 10) || 0,
  };
}

// ── Single-query fetch with aggregated stops ───────────────────────────────
// OPTIMIZATION: one round-trip instead of two (routes query + stops query).
// json_agg collects all stops per route inside Postgres so the app server
// receives a single result set.

const STOPS_SUBQUERY = `
  (
    SELECT COALESCE(
      json_agg(
        json_build_object(
          'rs_id',            rs.id,
          'location_id',      COALESCE(l.id, 0),
          'name',             COALESCE(l.name, rs.poi_name, ''),
          'category',         COALESCE(l.category, 'טבע'),
          'latitude',         COALESCE(l.latitude::float, rs.custom_lat, 0),
          'longitude',        COALESCE(l.longitude::float, rs.custom_lng, 0),
          'main_image',       l.main_image,
          'order_index',      rs.order_index,
          'region_name',      reg2.name,
          'difficulty',       CASE WHEN l.difficulty_verified THEN l.difficulty END,
          'has_water',        (l.has_water AND NOT l.water_seasonal),
          'has_shade',        l.has_shade,
          'accessible',       l.accessible,
          'arrival_time',     rs.arrival_time,
          'duration_minutes', rs.duration_minutes,
          'smart_insight',    rs.smart_insight
        )
        ORDER BY rs.order_index
      ),
      '[]'::json
    )
    FROM  route_stops rs
    LEFT  JOIN locations l   ON l.id  = rs.location_id
    LEFT  JOIN regions   reg2 ON reg2.id = l.region_id
    WHERE rs.route_id = r.id
  ) AS stops
`;

/** A recommendation isn't a state of the place, so it doesn't count here. */
const LATEST_REPORT = `
  (
    SELECT json_build_object('id', cr.id, 'location_id', cr.location_id, 'location_name', l3.name, 'report_type', cr.report_type,
                             'severity', cr.severity, 'content', LEFT(cr.content, 300), 'created_at', cr.created_at)
    FROM  route_stops rs3
    JOIN  community_reports cr ON cr.location_id = rs3.location_id
    JOIN  locations l3 ON l3.id = cr.location_id
    WHERE rs3.route_id = r.id AND cr.created_at > now() - interval '14 days' AND cr.report_type <> 'המלצה'
    ORDER BY cr.created_at DESC LIMIT 1
  ) AS latest_report
`;

const BASE_SELECT = `
  r.id, r.user_id, r.name, r.description,
  r.total_duration_hours, r.total_distance_km,
  r.difficulty, r.group_type, r.style,
  r.created_at,
  r.user_description, r.image_url, r.video_url,
  r.points_of_interest, r.recommended_stops,
  COALESCE(r.likes_count, 0)    AS likes_count,
  COALESCE(r.comments_count, 0) AS comments_count,
  COALESCE(r.average_rating, 0) AS average_rating,
  COALESCE(r.ratings_count, 0)  AS ratings_count,
  r.planned_by, r.views_count, r.saves_count, r.best_seasons, r.entry_cost, r.needs_booking, r.is_circular,
  reg.name AS region, reg.slug AS region_slug,
  u.badge_type AS creator_badge,
  ${PUBLIC_USERNAME} AS creator_username,
  ${PUBLIC_NAME} AS creator_name,
  ${userImageSql("avatar")} AS creator_avatar,
  ${LATEST_REPORT},
  ${STOPS_SUBQUERY}
`;

/** The search reads every public route into memory (cached); past this many, the oldest drop out. */
export const MAX_PUBLIC_ROUTES = 2000;

// ── public API ─────────────────────────────────────────────────────────────

export async function getPublicTrips(query: PublicTripsQuery = {}): Promise<PublicTrip[]> {
  const params: unknown[] = [Math.min(query.limit || 50, MAX_PUBLIC_ROUTES)];
  if (query.user_id) params.push(query.user_id);
  const { rows } = await rawDb.query(
    `SELECT ${BASE_SELECT}
     FROM   routes r
     JOIN   users u ON u.id = r.user_id
     LEFT   JOIN regions reg ON reg.id = r.region_id
     WHERE  r.is_public = TRUE ${query.user_id ? "AND r.user_id = $2" : ""}
     ORDER  BY r.created_at DESC, r.id DESC
     LIMIT  $1`,
    params
  );
  return rows.map(rowToTrip);
}

export type TripViewer = { id: number; is_admin?: boolean } | null;

/**
 * A public route, or the viewer's own private one (admins see all). Anyone else gets null, as if it
 * didn't exist. (It used to return every route by id, private ones too.)
 */
export async function getPublicTripById(tripId: number, viewer: TripViewer): Promise<PublicTrip | null> {
  const { rows } = await rawDb.query(
    `SELECT ${BASE_SELECT}, r.is_public, r.review_status,
            EXISTS (SELECT 1 FROM route_saves sv WHERE sv.route_id = r.id AND sv.user_id = $2) AS user_saved
     FROM   routes r
     JOIN   users u ON u.id = r.user_id
     LEFT   JOIN regions reg ON reg.id = r.region_id
     WHERE  r.id = $1`,
    [tripId, viewer?.id ?? null]
  );
  const row = rows[0];
  const mine = !!row && !!viewer && (viewer.id === row.user_id || viewer.is_admin === true);
  if (!row || (row.is_public !== true && !mine)) return null;

  const trip = rowToTrip(row);
  trip.is_public = row.is_public === true;
  if (viewer) trip.user_saved = row.user_saved === true;
  if (mine) trip.review_status = (row.review_status as string) || undefined;

  // The detail view only: too heavy for the feed.
  const [{ rows: places }, { rows: imgRows }] = await Promise.all([
    rawDb.query(
      `SELECT id, description, google_opening_hours FROM locations WHERE id = ANY($1)`,
      [trip.locations.map(s => s.location_id).filter(id => id > 0)]
    ),
    rawDb.query(
      `SELECT id, route_id, image_url, caption, created_at
       FROM route_images WHERE route_id = $1 ORDER BY created_at ASC`,
      [tripId]
    ),
  ]);
  const byId = new Map(places.map(p => [p.id as number, p]));
  trip.locations = withDrives(trip.locations).map(s => {
    const place = byId.get(s.location_id);
    return place ? {
      ...s,
      description: (place.description as string | null)?.trim() || undefined,
      opening_hours: openingHoursLines(place.google_opening_hours),
    } : s;
  });
  trip.route_images = imgRows.map(r => ({
    id: r.id as number,
    route_id: r.route_id as number,
    image_url: r.image_url as string,
    caption: (r.caption as string) || undefined,
    created_at: r.created_at as Date,
  }));

  return trip;
}

export interface CreatePublicTripInput extends PracticalDetails {
  title:          string;
  description?:   string;
  is_public?:     boolean;
  /** Legacy: bare stop ids, scheduled 09:00 / 60 min. Ignored when `stops` is given. */
  location_ids?:  number[];
  /** Full stops with the planned schedule (arrival, duration, tip, reason). */
  stops?:         RouteStop[];
  region?:        string;
  difficulty?:    string;
  group_type?:    string;
  style?:         string;
  total_duration_hours?: number;
  total_distance_km?:    number;
  why?:           string | null;
  user_description?:   string;
  points_of_interest?: string;
  recommended_stops?:  string;
}

const clipText = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

export async function createTrip(
  userId: number,
  data: CreatePublicTripInput,
  plannedBy: PlannedBy,
): Promise<PublicTrip> {
  const isPublic = data.is_public ?? false;

  const stops: RouteStop[] = data.stops?.length
    ? data.stops.map((s, i) => ({ ...s, order_index: i }))
    : (data.location_ids ?? []).map((id, i) => ({
        location_id: id, order_index: i, arrival_time: "09:00", duration_minutes: 60,
      }));

  // Same insert path as a saved route, so region, details and schedule are kept.
  const route = await createRoute({
    name:                 data.title,
    description:          data.description,
    region:               data.region,
    difficulty:           data.difficulty,
    group_type:           data.group_type,
    style:                data.style,
    total_duration_hours: data.total_duration_hours ?? 0,
    total_distance_km:    data.total_distance_km,
    why:                  data.why ?? null,
    user_id:              userId,
    best_seasons:         data.best_seasons,
    entry_cost:           data.entry_cost,
    needs_booking:        data.needs_booking,
    is_circular:          data.is_circular,
    stops,
  }, plannedBy);
  const routeId = route.id;

  await rawDb.query(
    `UPDATE routes
        SET is_public = $2,
            review_status = CASE WHEN $2 THEN 'pending' END,
            user_description   = COALESCE($3, user_description),
            points_of_interest = COALESCE($4, points_of_interest),
            recommended_stops  = COALESCE($5, recommended_stops)
      WHERE id = $1`,
    [
      routeId, isPublic,
      clipText(data.user_description, 5000),
      clipText(data.points_of_interest, 5000),
      clipText(data.recommended_stops, 5000),
    ]
  );

  const trip = await getPublicTripById(routeId, { id: userId });
  if (!trip) throw new Error("Failed to fetch created trip");
  if (isPublic) await notifyFollowers(userId, { route: routeId });
  return trip;
}

/** What the publish dialog can send along: the public title and the texts. */
export interface PublishExtras extends PracticalDetails {
  title?: string;
  user_description?: string;
  points_of_interest?: string;
  recommended_stops?: string;
}

export const PUBLISH_TITLE_MAX = 100;

/**
 * One UPDATE flips the route public and writes the dialog's title and texts; the
 * re-read and the followers' notification then run side by side. (It used to be nine queries one after another, ~10 s on the
 * cloud DB.)
 */
export async function publishRoute(
  routeId: number,
  userId: number,
  extras: PublishExtras = {},
): Promise<PublicTrip> {
  // Public at once; an admin's approval (review_status) is what earns the credits.
  const sets = ["is_public = TRUE", "review_status = 'pending'"];
  const params: unknown[] = [routeId, userId];
  const title = extras.title?.trim().slice(0, PUBLISH_TITLE_MAX);
  if (title) {
    params.push(title);
    sets.push(`name = $${params.length}`);
  }
  for (const field of ["user_description", "points_of_interest", "recommended_stops"] as const) {
    if (extras[field] === undefined) continue;
    params.push(extras[field]);
    sets.push(`${field} = $${params.length}`);
  }
  for (const [column, value] of detailColumns(extras)) {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  }
  const { rows } = await rawDb.query(
    `UPDATE routes SET ${sets.join(", ")} WHERE id = $1 AND user_id = $2 AND is_public = FALSE RETURNING id`,
    params
  );
  if (!rows.length) throw Object.assign(new Error("Route not found or already public"), { code: "NOT_FOUND" });

  const [trip] = await Promise.all([
    getPublicTripById(routeId, { id: userId }),
    notifyFollowers(userId, { route: routeId }),
  ]);
  if (!trip) throw new Error("Failed to fetch route");
  return trip;
}

export async function updateRouteStops(
  routeId: number,
  userId: number,
  locationIds: number[]
): Promise<void> {
  const { rows: ownerRows } = await rawDb.query(
    `SELECT id FROM routes WHERE id = $1 AND user_id = $2`,
    [routeId, userId]
  );
  if (!ownerRows.length) throw Object.assign(new Error("Not authorized"), { code: "NOT_FOUND" });

  const ids = [...new Set(locationIds)];
  const client = await rawDb.getClient();
  try {
    await client.query("BEGIN");
    const { rows: before } = await client.query(
      `SELECT location_id, arrival_time FROM route_stops WHERE route_id = $1 ORDER BY order_index`, [routeId]);
    // Keep each stop's row (its length, tip and reason); only what was added is new.
    await client.query(`DELETE FROM route_stops WHERE route_id = $1 AND NOT (location_id = ANY($2::int[]))`, [routeId, ids]);
    await client.query(
      `UPDATE route_stops rs SET order_index = o.i - 1
       FROM unnest($2::int[]) WITH ORDINALITY AS o(id, i) WHERE rs.route_id = $1 AND rs.location_id = o.id`, [routeId, ids]);
    await client.query(
      `INSERT INTO route_stops (route_id, location_id, order_index, duration_minutes)
       SELECT $1, l.id, o.i - 1, NULL FROM unnest($2::int[]) WITH ORDINALITY AS o(id, i) JOIN locations l ON l.id = o.id
       WHERE NOT EXISTS (SELECT 1 FROM route_stops rs WHERE rs.route_id = $1 AND rs.location_id = o.id)`, [routeId, ids]);

    const changed = before.map(s => s.location_id).join() !== ids.join();
    const start = before.map(s => s.arrival_time as string | null).filter((t): t is string => /^([01]\d|2[0-3]):[0-5]\d$/.test(t ?? "")).sort()[0];
    if (changed && start) {
      // The old times belong to the old order: the day keeps its start, and the rest follows from it.
      const { rows: stops } = await client.query(
        `SELECT rs.id, rs.duration_minutes, COALESCE(l.category, '') AS category,
                COALESCE(l.latitude::float, rs.custom_lat, 0) AS latitude, COALESCE(l.longitude::float, rs.custom_lng, 0) AS longitude
         FROM route_stops rs LEFT JOIN locations l ON l.id = rs.location_id WHERE rs.route_id = $1 ORDER BY rs.order_index, rs.id`, [routeId]);
      const times = rescheduleFrom(start, stops as unknown as Reschedulable[]);
      await client.query(
        `UPDATE route_stops rs SET arrival_time = t.arrival, duration_minutes = t.minutes
         FROM unnest($1::int[], $2::text[], $3::int[]) AS t(id, arrival, minutes) WHERE rs.id = t.id`,
        [times.map(t => t.id), times.map(t => t.arrival), times.map(t => t.minutes)]);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

type Reschedulable = { id: number; duration_minutes: number | null; category: string; latitude: number; longitude: number };

/** Arrival times for stops in a new order, from the first arrival, the length of each stop and the drive between them. */
export function rescheduleFrom(start: string, stops: Reschedulable[]): { id: number; arrival: string; minutes: number }[] {
  let clock = parseTime(start);
  return stops.map((s, i) => {
    const prev = stops[i - 1];
    if (prev && (prev.latitude || prev.longitude) && (s.latitude || s.longitude)) {
      clock += estimateDriveMinutes(haversineMeters({ lat: prev.latitude, lng: prev.longitude }, { lat: s.latitude, lng: s.longitude }));
    }
    const minutes = s.duration_minutes ?? defaultVisitMinutes(s.category);
    const arrival = formatTime(clock % (24 * 60));
    clock += minutes;
    return { id: s.id, arrival, minutes };
  });
}
