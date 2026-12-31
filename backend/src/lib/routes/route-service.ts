import type { RouteConditions } from "@/lib/ai-route/http";
import { rawDb } from "@/lib/db/raw-client";
import { detailColumns, normalizeDifficulty, normalizeGroup, type PracticalDetails } from "./route-details";
import { shareKey, verifyShareKey } from "./share-link";

export interface RouteStop {
  id?: number;
  route_id?: number;
  location_id?: number;
  poi_name?: string;
  order_index: number;
  arrival_time: string;
  duration_minutes: number;
  smart_insight?: string;
  /** Why this stop is here, at this time (trip agents). */
  reason?: string | null;
  /** From the place; for a stop that is not in `locations`, the position saved with it (0035). */
  latitude?: number | null;
  longitude?: number | null;
  /** The user fixed this stop's place, time and length (migration 0035). */
  is_pinned?: boolean;
  main_image?: string | null;
  category?: string | null;
}

/** One end of the day: where, and when the user leaves or gets there. */
export interface DayFramePoint {
  label: string;
  lat: number;
  lng: number;
  time: string;
  drive_minutes?: number;
  distance_km?: number;
}
export interface DayFrame { departure: DayFramePoint | null; arrival: DayFramePoint | null }
/** The same for people who joined the trip: when, never where. */
export interface SharedDayFrame { departure: { time: string } | null; arrival: { time: string } | null }

/** Who planned the day: the AI planner, or the user. null for routes saved before it was recorded. */
export type PlannedBy = "ai" | "manual";

export interface Route extends PracticalDetails {
  id: number;
  name: string;
  description?: string;
  /** How the trip agents built the day. */
  why?: string | null;
  /** Weather and safety for the trip day (trip agents, migration 0024). */
  conditions?: RouteConditions | null;
  /** Where the day starts and ends (migration 0035). Often a home address: see frameFor and forOutsiders. */
  day_frame?: DayFrame | SharedDayFrame | null;
  region_id?: number;
  region?: string;
  user_id?: number;
  /** In a user's list: true when they joined the route rather than own it. */
  is_shared?: boolean;
  /** Link sharing is on (migration 0032); the link also needs the key. */
  link_shared?: boolean;
  /** Part of the share link key; never sent to clients (see withShareKey). */
  share_version?: number;
  /** The share link key, sent only to the route's people. */
  share_key?: string;
  total_distance_km?: number;
  total_duration_hours: number;
  difficulty?: string;
  group_type?: string;
  style?: string;
  is_public?: boolean;
  planned_by?: PlannedBy | null;
  /** A published route waits for an admin's approval, which is what earns credits. It is public meanwhile. */
  review_status?: "pending" | "approved" | "rejected" | null;
  views_count?: number;
  likes_count?: number;
  saves_count?: number;
  stops: RouteStop[];
  created_at: Date;
}

/** `viewerId`: who the list is for, when it isn't only their trips (an admin). */
export async function getRoutes(userId?: number, viewerId: number | undefined = userId): Promise<Route[]> {
  const { rows: routeRows } = userId
    ? await rawDb.query(
        // Own routes plus routes the user joined through an invite link (migration 0015).
        `SELECT r.*, reg.name AS region, (r.user_id IS DISTINCT FROM $1) AS is_shared FROM routes r
         LEFT JOIN regions reg ON r.region_id = reg.id
         WHERE r.user_id = $1
            OR r.id IN (SELECT route_id FROM route_collaborators WHERE user_id = $1)
         ORDER BY r.created_at DESC`,
        [userId]
      )
    : await rawDb.query(
        `SELECT r.*, reg.name AS region FROM routes r
         LEFT JOIN regions reg ON r.region_id = reg.id
         ORDER BY r.created_at DESC`
      );
  if (!routeRows.length) return [];

  const routeIds = routeRows.map(r => r.id);
  const { rows: stopRows } = await rawDb.query(
    // Image / coordinates / category feed the My Trips cards (cover photos, navigate button).
    `SELECT rs.*, l.name AS location_name,
       l.main_image, l.category, l.latitude::float AS latitude, l.longitude::float AS longitude
     FROM route_stops rs
     LEFT JOIN locations l ON rs.location_id = l.id
     WHERE rs.route_id = ANY($1)
     ORDER BY rs.route_id, rs.order_index`,
    [routeIds]
  );

  // Only the routes' people (or an admin) get this list, so each row carries its link key.
  return routeRows.map(route => withShareKey({
    ...frameFor(route as unknown as Route, viewerId),
    total_duration_hours: Number.parseFloat(route.total_duration_hours as string) || 0,
    stops: stopRows
      .filter(s => s.route_id === route.id)
      .map(s => ({ ...withCustomPosition(s), poi_name: (s.poi_name || s.location_name || "") as string })),
  } as Route)) as Route[];
}

type ViewableRoute = Pick<Route, "id" | "user_id"> & {
  is_public?: boolean | null; link_shared?: boolean | null; share_version?: number | null;
};
type Viewer = { id: number; is_admin?: boolean } | null;

/** The route's people: its owner, members who joined through an invite link, and admins. */
export async function isRoutePerson(route: Pick<Route, "id" | "user_id">, viewer: Viewer): Promise<boolean> {
  if (!viewer) return false;
  if (viewer.is_admin || viewer.id === route.user_id) return true;
  const { rows } = await rawDb.query(
    `SELECT 1 FROM route_collaborators WHERE route_id = $1 AND user_id = $2`,
    [route.id, viewer.id],
  );
  return rows.length > 0;
}

/**
 * Who may read a route by id. Private by default: the route's people (isRoutePerson).
 * Anyone, signed in or not, may read a published route, an ownerless one, or one whose link
 * is shared when they bring that link's key (`shareKey`, the `s` in /TripDetail?id=…&s=…).
 */
export async function canViewRoute(route: ViewableRoute, viewer: Viewer, key?: string | null): Promise<boolean> {
  if (route.user_id == null || route.is_public) return true;
  if (route.link_shared && verifyShareKey(key, route.id, route.share_version ?? 1)) return true;
  return isRoutePerson(route, viewer);
}

/** The link key, for the route's people only: their client builds the share link from it. */
export function withShareKey<T extends { id: number; share_version?: number | null }>(route: T): Omit<T, "share_version"> & { share_key: string } {
  const { share_version, ...rest } = route;
  return { ...rest, share_key: shareKey(route.id, share_version ?? 1) };
}

/**
 * The start and end point are often the owner's home: only the owner gets the place. Everyone else
 * on the route (members, admins) gets the times, so they know when the day starts and ends.
 */
export function frameFor<T extends { user_id?: number | null; day_frame?: Route["day_frame"] }>(route: T, viewerId: number | null | undefined): T {
  const frame = route.day_frame;
  if (!frame || (viewerId != null && viewerId === route.user_id)) return route;
  const time = (p: { time: string } | null) => (p ? { time: p.time } : null);
  return { ...route, day_frame: { departure: time(frame.departure), arrival: time(frame.arrival) } };
}

/** What someone outside the route sees: no version (a key is derived from it), no start and end
 *  point (often the owner's home). */
export function forOutsiders<T extends { share_version?: number | null; day_frame?: unknown }>(route: T): Omit<T, "share_version" | "day_frame"> {
  const rest: T = { ...route };
  delete rest.share_version;
  delete rest.day_frame;
  return rest;
}

/**
 * A stop outside `locations` uses the position saved with it. In code rather than SQL, so reading
 * works before migration 0035 too.
 */
function withCustomPosition<T extends Record<string, unknown>>(row: T): Omit<T, "custom_lat" | "custom_lng"> {
  const { custom_lat, custom_lng, ...rest } = row;
  if (rest.location_id || custom_lat == null || custom_lng == null) return rest;
  // A place that happens to have the same name is not this stop: drop its photo and category.
  return { ...rest, latitude: custom_lat, longitude: custom_lng, main_image: null, category: null } as unknown as typeof rest;
}

export async function getRouteById(id: number): Promise<Route | null> {
  const { rows } = await rawDb.query(
    `SELECT r.*, reg.name AS region FROM routes r
     LEFT JOIN regions reg ON r.region_id = reg.id
     WHERE r.id = $1`,
    [id]
  );
  if (!rows.length) return null;
  const route = rows[0];

  const { rows: stopRows } = await rawDb.query(
    `SELECT rs.*,
       COALESCE(l.name, rs.poi_name) AS location_name,
       COALESCE(l.latitude, l2.latitude)::float AS latitude,
       COALESCE(l.longitude, l2.longitude)::float AS longitude,
       COALESCE(l.main_image, l2.main_image) AS main_image,
       COALESCE(l.category, l2.category) AS category
     FROM route_stops rs
     LEFT JOIN locations l ON rs.location_id = l.id
     LEFT JOIN locations l2 ON rs.location_id IS NULL AND l2.name = rs.poi_name
     WHERE rs.route_id = $1
     ORDER BY rs.order_index`,
    [id]
  );

  return {
    ...route,
    total_duration_hours: Number.parseFloat(route.total_duration_hours as string) || 0,
    stops: stopRows.map(row => {
      const s = withCustomPosition(row) as typeof row;
      return {
        ...s,
        poi_name: (s.poi_name || s.location_name || "") as string,
        latitude: s.latitude ?? null,
        longitude: s.longitude ?? null,
      };
    }),
  } as Route;
}

export async function deleteRoute(id: number): Promise<void> {
  await rawDb.query("DELETE FROM routes WHERE id = $1", [id]);
}

/** Region id from the body, or looked up by the region name the client sent. */
async function resolveRegionId(data: Partial<Route>): Promise<number | null> {
  if (data.region_id) return data.region_id;
  if (!data.region) return null;
  const { rows } = await rawDb.query(`SELECT id FROM regions WHERE name = $1 OR slug = $1 LIMIT 1`, [data.region]);
  return (rows[0]?.id as number | undefined) ?? null;
}

const clip = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

/**
 * The client sends conditions back when it saves a planned route, so rebuild the object from known
 * fields with length limits instead of storing whatever JSON arrives. Returns a JSON string or null.
 */
export function cleanConditions(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  const date = typeof c.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? c.date : null;
  if (!date) return null;
  const out: RouteConditions = {
    date,
    forecast_available: c.forecast_available === true,
    note: clip(c.note, 500),
    warnings: Array.isArray(c.warnings)
      ? c.warnings.map((w) => clip(w, 300)).filter((w): w is string => w !== null).slice(0, 20)
      : [],
    safety: clip(c.safety, 500) ?? "",
  };
  return JSON.stringify(out);
}

function framePoint(v: unknown): DayFramePoint | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  const label = clip(p.label, 100);
  const pos = position(p.lat, p.lng);
  if (!label || !pos || typeof p.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : undefined);
  const drive = num(p.drive_minutes);
  const km = num(p.distance_km);
  return { label, lat: pos[0], lng: pos[1], time: p.time, ...(drive !== undefined ? { drive_minutes: drive } : {}), ...(km !== undefined ? { distance_km: km } : {}) };
}

/** Like cleanConditions: only known fields are stored. JSON string or null. */
export function cleanDayFrame(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  const f = v as Record<string, unknown>;
  const out: DayFrame = { departure: framePoint(f.departure), arrival: framePoint(f.arrival) };
  return out.departure || out.arrival ? JSON.stringify(out) : null;
}

function position(lat: unknown, lng: unknown): [number, number] | null {
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null; // NaN fails both
}

/** One multi-row INSERT for all stops (avoids a round trip per stop). */
async function insertStops(routeId: number, stops: RouteStop[]): Promise<void> {
  if (stops.length === 0) return;
  // The columns of migration 0035 are named only when a stop uses them, so other trips save without it.
  const own = stops.map((s) => (s.location_id ? null : position(s.latitude, s.longitude)));
  const extended = stops.some((s, i) => s.is_pinned === true || own[i]);
  const COLS = extended ? 11 : 8;
  const values: unknown[] = [];
  const placeholders = stops.map((s, i) => {
    values.push(
      routeId,
      s.location_id || null,
      s.poi_name || null,
      i,
      s.arrival_time || "09:00",
      s.duration_minutes || 60,
      clip(s.smart_insight, 500),
      clip(s.reason, 300),
      ...(extended ? [own[i]?.[0] ?? null, own[i]?.[1] ?? null, s.is_pinned === true] : []),
    );
    return `(${Array.from({ length: COLS }, (_, k) => `$${i * COLS + k + 1}`).join(",")})`;
  });
  await rawDb.query(
    `INSERT INTO route_stops
       (route_id, location_id, poi_name, order_index, arrival_time, duration_minutes, smart_insight, reason${extended ? ", custom_lat, custom_lng, is_pinned" : ""})
     VALUES ${placeholders.join(",")}`,
    values
  );
}

/**
 * `plannedBy` is an argument and not part of `data`, which comes from the client: only a run id that
 * belongs to the user makes a route "planned by AI" (lib/ai-credits/plans.ts isOwnAiPlan).
 */
export async function createRoute(data: Partial<Route> & { user_id?: number }, plannedBy: PlannedBy | null = "manual"): Promise<Route> {
  const frame = cleanDayFrame(data.day_frame);
  const extra: [string, unknown][] = [["planned_by", plannedBy], ...detailColumns(data), ...(frame ? [["day_frame", frame] as [string, unknown]] : [])];
  const { rows } = await rawDb.query(
    `INSERT INTO routes (name, description, region_id, total_duration_hours, difficulty, group_type, style, user_id, total_distance_km, why, conditions, ${extra.map(([c]) => c).join(", ")})
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, ${extra.map((_, i) => `$${12 + i}`).join(", ")}) RETURNING *`,
    [
      data.name || "מסלול חדש",
      data.description || null,
      await resolveRegionId(data),
      data.total_duration_hours || 0,
      // Not said stays not said: a default here was shown to people as the creator's word.
      normalizeDifficulty(data.difficulty),
      normalizeGroup(data.group_type),
      clip(data.style, 100),
      data.user_id || null,
      // Set by the AI planner; numeric(6,2) column, so clamp to its range.
      typeof data.total_distance_km === "number" && Number.isFinite(data.total_distance_km)
        ? Math.min(9999.99, Math.max(0, data.total_distance_km))
        : null,
      clip(data.why, 1000),
      cleanConditions(data.conditions),
      ...extra.map(([, v]) => v),
    ]
  );
  const routeId = rows[0].id as number;
  await insertStops(routeId, data.stops || []);

  const result = await getRouteById(routeId);
  if (!result) throw new Error("Failed to retrieve created route");
  return result;
}

export async function updateRoute(
  id: number,
  data: Partial<Route> & { user_id?: number }
): Promise<Route> {
  // Only update columns that were actually provided
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (data.name !== undefined)                 { fields.push(`name = $${idx++}`);                   values.push(data.name); }
  if (data.description !== undefined)          { fields.push(`description = $${idx++}`);            values.push(data.description); }
  if (data.total_duration_hours !== undefined) { fields.push(`total_duration_hours = $${idx++}`);   values.push(data.total_duration_hours); }
  if (data.difficulty !== undefined)           { fields.push(`difficulty = $${idx++}`);             values.push(normalizeDifficulty(data.difficulty)); }
  if (data.group_type !== undefined)           { fields.push(`group_type = $${idx++}`);             values.push(normalizeGroup(data.group_type)); }
  if (data.style !== undefined)                { fields.push(`style = $${idx++}`);                  values.push(data.style); }
  if (data.total_distance_km !== undefined)    { fields.push(`total_distance_km = $${idx++}`);      values.push(data.total_distance_km); }
  if (data.why !== undefined)                  { fields.push(`why = $${idx++}`);                    values.push(clip(data.why, 1000)); }
  if (data.day_frame !== undefined)            { fields.push(`day_frame = $${idx++}`);              values.push(cleanDayFrame(data.day_frame)); }
  for (const [column, value] of detailColumns(data)) { fields.push(`${column} = $${idx++}`); values.push(value); }

  if (fields.length > 0) {
    values.push(id);
    await rawDb.query(
      `UPDATE routes SET ${fields.join(", ")} WHERE id = $${idx}`,
      values
    );
  }

  // Replace stops if provided — delete old ones then bulk-insert new ones
  if (data.stops) {
    await rawDb.query("DELETE FROM route_stops WHERE route_id = $1", [id]);

    await insertStops(id, data.stops);
  }

  const result = await getRouteById(id);
  if (!result) throw new Error("Route not found after update");
  return result;
}

/** A private copy for the same owner to change: details and stops, without the likes, views or link. */
export async function duplicateRoute(route: Route, userId: number): Promise<Route> {
  return createRoute({ ...route, name: `${route.name.slice(0, 90)} (עותק)`, user_id: userId }, route.planned_by ?? null);
}
