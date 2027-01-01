// What the final check reports (plan-check.ts), and how it is saved with the trip.

export interface UnmetRequirement {
  code: string;
  /** safety: weather and danger reports. request: something the user asked for. unchecked: no data to check it. */
  kind: "safety" | "request" | "unchecked";
  what: string;
  why: string;
  suggestion: string;
  /** The stops it is about; empty = the whole day. */
  placeIds: number[];
}

export interface PlanCheck {
  /** Agent 6 finished its review. false: only the fixed checks ran. */
  reviewed: boolean;
  unmet: UnmetRequirement[];
  /** What is known about each stop on the day, by place id (moved onto the stops for the client). */
  facts?: Record<number, { hours: string | null; reports: { type: string; text: string; date: string; danger: boolean }[] }>;
}

/** One line per problem, for the trip that gets saved. The plan page builds the same line (frontend utils/planLabels.ts). */
export const unmetLine = (u: UnmetRequirement) => [`${u.what}.`, u.why, u.suggestion].filter(Boolean).join(" ");

/** Problems to save with the trip. Weather lines are already there (routeConditions). */
export const unmetWarnings = (check: PlanCheck | undefined) =>
  (check?.unmet ?? []).filter((u) => u.kind !== "unchecked" && !u.code.startsWith("weather_")).map(unmetLine);
