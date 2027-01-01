// "Tweak the plan" buttons under a result: the same request again, with one change on top of what
// agent 1 understood from the text. Each run counts as a plan (it runs every agent again).

import { z } from "zod";
import { MIN_STOPS, validAnchor, type TripIntent } from "./intent-agent";

export const TWEAKS = ["less_driving", "easier", "more_water", "shorter"] as const;
export type Tweak = (typeof TWEAKS)[number];

export const TweakSchema = z.enum(TWEAKS);
/** The middle of the previous plan's stops, for "less driving". */
export const NearSchema = z.object({ lat: z.number(), lng: z.number() });

/** Name for the search agent's prompt ("prefer places near ..."). */
export const PREVIOUS_AREA = "the area of the previous plan";

export function applyTweak(intent: TripIntent, tweak: Tweak | undefined, near?: { lat: number; lng: number } | null): TripIntent {
  switch (tweak) {
    case "easier":
      return { ...intent, difficulty: "easy" };
    case "more_water":
      return { ...intent, needs_water: true, styles: intent.styles.includes("water") ? intent.styles : [...intent.styles, "water"] };
    case "shorter": {
      const c = intent.constraints;
      const max = Math.max(MIN_STOPS, (c?.pinned.length ?? 0) + (c?.must?.length ?? 0), intent.max_stops - 1);
      const asked = intent.asked && { ...intent.asked, stops: undefined }; // fewer stops is the point
      return { ...intent, max_stops: max, ...(asked ? { asked } : {}), ...(c ? { constraints: { ...c, maxStops: max, minStops: Math.min(c.minStops, max) } } : {}) };
    }
    case "less_driving": {
      // Keep the day in one small area: around the last plan's middle, unless the text named a place.
      const anchor = intent.anchor ?? validAnchor(near ? { name: PREVIOUS_AREA, ...near } : null);
      return { ...intent, anchor };
    }
    default:
      return intent;
  }
}
