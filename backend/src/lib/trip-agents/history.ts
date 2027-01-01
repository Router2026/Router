// What the user's own saved trips say about the next one: places they have been sent to already, and
// where they usually leave from. Read for that user only.

import { rawDb } from "@/lib/db/raw-client";
import type { DayPoint } from "./day-constraints";

const MAX_SEEN = 400;

/** Catalogue places in the user's own trips. Empty when it can't be read: an old place again is no disaster. */
export async function seenPlaces(userId: number): Promise<number[]> {
  try {
    const { rows } = await rawDb.query<{ location_id: number }>(
      `SELECT DISTINCT s.location_id FROM route_stops s JOIN routes r ON r.id = s.route_id WHERE r.user_id = $1 AND s.location_id IS NOT NULL LIMIT ${MAX_SEEN}`, [userId]);
    return rows.map((r) => r.location_id);
  } catch (err) {
    console.error("[trip-agents] reading earlier trips failed", err);
    return [];
  }
}

export async function lastStart(userId: number): Promise<DayPoint | null> {
  const { rows } = await rawDb.query<{ departure: { lat?: number; lng?: number; label?: string } }>(
    `SELECT day_frame->'departure' AS departure FROM routes
     WHERE user_id = $1 AND jsonb_typeof(day_frame->'departure') = 'object' ORDER BY created_at DESC LIMIT 1`, [userId]);
  const d = rows[0]?.departure;
  // "My location" was true that day, not today.
  return d && typeof d.lat === "number" && typeof d.lng === "number" && d.label && d.label !== "המיקום הנוכחי" ? { lat: d.lat, lng: d.lng, label: d.label } : null;
}
