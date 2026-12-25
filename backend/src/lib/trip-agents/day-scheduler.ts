// Agent 4 with the user's hard rules (day-constraints.ts): pinned stops stay exactly where they are
// and the other stops are fitted before, between and after them, with the drive from the start point
// and back. Plain search over orders, no model. A place is tried in every gap of the current order
// (cheap); the full search over orders runs once per added stop, and when no gap fits.

import { formatTime, haversineMeters, parseTime, ROAD_FACTOR } from "@/lib/ai-route/sequence";
import type { DistanceMatrix } from "@/lib/trip-bucket/tsp-engine";
import type { AssessedPlace } from "./conditions-agent";
import { byStart, findPinConflicts, PinConflictError, type DayConstraints, type DayPoint } from "./day-constraints";
import type { DayPlan, PlannedStop, PlannerDeps, PlannerInput, Slot } from "./planner-agent";
import {
  AFTER_SUNSET_GRACE, DEFAULT_SUNSET, HIKE_DAYLIGHT_BUFFER, MAX_HARD_HIKES, MAX_HIKING_MINUTES, MAX_LEG_MINUTES,
  MIN_VISIT, SUNSET_ARRIVE_BEFORE, isHike, isViewpoint, travelMatrix, visitMinutes,
} from "./planner-agent";
import type { PoiCandidate } from "./types";

/** The travel matrix has room for this many places (Mapbox's limit is 25), pins and end points included. */
const MAX_NODES = 25;
/** What one place lower in agent 2's ranking is worth, in minutes of driving. */
const RANK_COST = 3;
/** A minute of waiting costs half a minute of driving: gaps are filled before they are accepted. */
const WAIT_COST = 0.5;
/** When no gap fits, how many places to try with a full re-order. */
const REORDER_TRIES = 4;
const HOT_FROM = 11 * 60;
/** How many different first picks to start from. */
const SEEDS = 5;
const HOT_TO = 15 * 60;
const HOT_C = 30;

/** First as the day should be; when that gives too few stops, longer drives and shorter visits. */
const levels = () => [ // a function: planner-agent.ts imports this file, so its constants aren't ready at load
  { leg: MAX_LEG_MINUTES, visit: 1 },
  { leg: 45, visit: 0.75 },
  { leg: 60, visit: 0.6 },
];

export interface CountShortfall {
  min: number;
  max: number;
  actual: number;
  /** Hebrew: why, and what would make it possible. */
  message: string;
}

interface Node {
  a: AssessedPlace;
  /** Row in the travel matrix. */
  k: number;
  minutes: number;
  /** Fixed arrival, for a pinned stop. */
  at: number | null;
  pinKey: string | null;
  rank: number;
}

interface Timed { node: Node; arrival: number; drive: number; wait: number }
interface Timeline { stops: Timed[]; cost: number; returnDrive: number; end: number }

interface Ctx {
  start: number;
  end: number;
  sunset: number;
  leg: number;
  origin: number | null;
  dest: number | null;
  m: DistanceMatrix;
}

/** Cost of having this stop at this hour: hikes early, shade and water in the heat, viewpoints late.
 *  Never negative (10 is neutral), so an order can be given up as soon as it costs more than the best. */
function hourCost(n: Node, arrival: number, sunset: number): number {
  const p = n.a.place;
  const inHeat = arrival < HOT_TO && arrival + n.minutes > HOT_FROM;
  const hot = (n.a.weather?.tempMaxC ?? 0) >= HOT_C;
  if (isHike(p) && !p.hasShade && !p.hasWater && inHeat) return hot ? 50 : 18;
  if (isViewpoint(p) && arrival < sunset - 180) return 16;
  if (hot && inHeat && (p.hasShade || p.hasWater)) return 0;
  return 10;
}

/** One stop after `prev` at time `clock`, or null when it can't be there. */
function place(n: Node, prev: Node | null, clock: number, c: Ctx): Timed | null {
  const from = prev ? prev.k : c.origin;
  const drive = from === null ? 0 : Math.round(c.m[from][n.k]);
  const earliest = clock + drive;
  if (n.at !== null) return earliest <= n.at ? { node: n, arrival: n.at, drive, wait: n.at - earliest } : null;

  // Getting to and from a fixed place may take longer; between free stops the leg limit holds.
  if (prev && prev.at === null && drive > c.leg) return null;
  const p = n.a.place;
  if (isHike(p) && earliest > c.sunset - HIKE_DAYLIGHT_BUFFER) return null;
  const done = earliest + n.minutes;
  if (done > c.end || done > c.sunset + (isViewpoint(p) ? AFTER_SUNSET_GRACE : 0)) return null;
  return { node: n, arrival: earliest, drive, wait: 0 };
}

/** The cheapest order of these stops that keeps every rule, or null. Pins keep their time order. */
function bestOrder(free: Node[], pins: Node[], c: Ctx): Timeline | null {
  let best: Timeline | null = null;
  const path: Timed[] = [];
  const used = new Set<Node>();

  const step = (prev: Node | null, clock: number, nextPin: number, cost: number) => {
    if (best && cost >= best.cost) return;
    // The next pin must still be reachable from here.
    if (nextPin < pins.length && clock > pins[nextPin].at!) return;
    if (path.length === free.length + pins.length) {
      const returnDrive = c.dest !== null && prev ? Math.round(c.m[prev.k][c.dest]) : 0;
      const end = clock + returnDrive;
      const total = cost + returnDrive;
      if (end <= c.end && (!best || total < best.cost)) best = { stops: [...path], cost: total, returnDrive, end };
      return;
    }
    const options = [...free.filter((n) => !used.has(n)), ...(nextPin < pins.length ? [pins[nextPin]] : [])];
    for (const n of options) {
      const t = place(n, prev, clock, c);
      if (!t) continue;
      path.push(t);
      used.add(n);
      const isPin = n.at !== null;
      step(n, t.arrival + n.minutes, nextPin + (isPin ? 1 : 0),
        cost + t.drive + t.wait * WAIT_COST + (isPin ? 0 : hourCost(n, t.arrival, c.sunset)));
      path.pop();
      used.delete(n);
    }
  };
  step(null, c.start, 0, 0);
  return best;
}

/** This exact order as a timeline, or null when it breaks a rule. */
function timeline(order: Node[], c: Ctx): Timeline | null {
  const stops: Timed[] = [];
  let prev: Node | null = null;
  let clock = c.start;
  let cost = 0;
  for (const n of order) {
    const t = place(n, prev, clock, c);
    if (!t) return null;
    stops.push(t);
    cost += t.drive + t.wait * WAIT_COST + (n.at !== null ? 0 : hourCost(n, t.arrival, c.sunset));
    clock = t.arrival + n.minutes;
    prev = n;
  }
  const returnDrive = c.dest !== null && prev ? Math.round(c.m[prev.k][c.dest]) : 0;
  const end = clock + returnDrive;
  return end <= c.end ? { stops, cost: cost + returnDrive, returnDrive, end } : null;
}

/** The best gap for one more stop in the current order. */
function insert(line: Timeline, n: Node, c: Ctx): Timeline | null {
  const order = line.stops.map((t) => t.node);
  let best: Timeline | null = null;
  for (let i = 0; i <= order.length; i++) {
    const l = timeline([...order.slice(0, i), n, ...order.slice(i)], c);
    if (l && (!best || l.cost < best.cost)) best = l;
  }
  return best;
}

/** One hard hike and a sane amount of walking among the stops we choose (pins are the user's call). */
function withinHiking(nodes: Node[]): boolean {
  const hikes = nodes.filter((n) => isHike(n.a.place));
  return hikes.filter((n) => n.a.place.difficulty === "מאתגר").length <= MAX_HARD_HIKES
    && hikes.reduce((t, n) => t + n.minutes, 0) <= MAX_HIKING_MINUTES;
}

/** Adds places one at a time: each round takes the one that costs the day least for its rank. */
function fill(pool: Node[], pins: Node[], target: number, c: Ctx, seed: Node | null): { free: Node[]; line: Timeline } | null {
  let free: Node[] = seed ? [seed] : [];
  let line = bestOrder(free, pins, c);
  if (!line) return null;
  while (free.length + pins.length < target) {
    const options = pool.filter((n) => !free.includes(n) && withinHiking([...free, n]));
    const pickBy = (fit: (n: Node) => Timeline | null, from: Node[]) => {
      let pick: { n: Node; line: Timeline; score: number } | null = null;
      for (const n of from) {
        const l = fit(n);
        const score = l ? l.cost + n.rank * RANK_COST : Infinity;
        if (l && (!pick || score < pick.score)) pick = { n, line: l, score };
      }
      return pick;
    };
    const current = line;
    const inGap = pickBy((n) => insert(current, n, c), options);
    // No gap: a different order may still make room. Only for the shortest visits, the likeliest to fit.
    const pick = inGap ?? pickBy((n) => bestOrder([...free, n], pins, c), [...options].sort((a, b) => a.minutes - b.minutes || a.rank - b.rank).slice(0, REORDER_TRIES));
    if (!pick) break;
    free = [...free, pick.n];
    line = (inGap && bestOrder(free, pins, c)) || pick.line;
  }
  return { free, line };
}

interface Search { pool: AssessedPlace[]; rows: number[]; pins: Node[]; min: number; max: number; ctx: Omit<Ctx, "leg">;
  /** Only asks whether the minimum can be reached (for suggestions): stops at the first yes. */
  onlyCount?: boolean }

function search(s: Search): { free: Node[]; line: Timeline; level: number } | null {
  let best: { free: Node[]; line: Timeline; level: number; score: number } | null = null;
  for (const [level, l] of levels().entries()) {
    const ctx: Ctx = { ...s.ctx, leg: l.leg };
    const pool: Node[] = s.pool.map((a, i) => {
      const full = visitMinutes(a.place);
      const minutes = l.visit === 1 ? full : Math.min(full, Math.max(MIN_VISIT, Math.round((full * l.visit) / 5) * 5));
      return { a, k: s.rows[i], minutes, at: null, pinKey: null, rank: i };
    });
    // The first level fills the day up to the maximum; the looser ones only rescue the minimum.
    const target = level === 0 && !s.onlyCount ? s.max : s.min;
    // Different first picks: greedy filling can start in a corner that fits few stops.
    for (const seed of [null, ...pool.slice(0, SEEDS)]) {
      if (s.onlyCount && best && best.free.length + s.pins.length >= s.min) break;
      const r = fill(pool, s.pins, target, ctx, seed);
      if (!r) continue;
      const score = r.line.cost + r.free.reduce((t, n) => t + n.rank * RANK_COST, 0);
      const more = best ? r.free.length - best.free.length : 1;
      if (more > 0 || (more === 0 && best!.level === level && score < best!.score)) best = { ...r, level, score };
    }
    if (best && best.free.length + s.pins.length >= s.min) break;
  }
  return best;
}

function slotAt(t: Timed, sunset: number): Slot {
  if (isViewpoint(t.node.a.place) && t.arrival + t.node.minutes >= sunset - SUNSET_ARRIVE_BEFORE) return "sunset";
  if (t.arrival < 11 * 60) return "morning";
  return t.arrival < 14 * 60 ? "midday" : "afternoon";
}

const asPlace = (p: { lat: number; lng: number }, id: number): PoiCandidate => ({
  id, name: "", category: "", regionName: null, lat: p.lat, lng: p.lng, durationMinutes: null, difficulty: null,
  hasWater: false, hasShade: false, accessible: false, rating: null, description: "", mainImage: null, sources: [],
});

const km = (meters: number) => Math.round((meters * ROAD_FACTOR) / 100) / 10;

export async function planConstrainedDay(input: PlannerInput, constraints: DayConstraints, deps: PlannerDeps = {}): Promise<DayPlan> {
  const { intent } = input;
  const origin = intent.origin ?? null;
  const dest: DayPoint | null = constraints.destination;
  const pinned = [...constraints.pinned].sort(byStart);
  const assessed = new Map((input.pinned ?? []).map((a) => [a.place.id, a]));
  const pinIds = new Set(pinned.map((p) => p.place.id));

  const room = MAX_NODES - pinned.length - (origin ? 1 : 0) - (dest ? 1 : 0);
  const pool = [...input.places, ...(input.spares ?? [])].filter((a) => !pinIds.has(a.place.id)).slice(0, room);

  // One matrix for everything: places, pins, start, end.
  const nodes = [...pool.map((a) => a.place), ...pinned.map((p) => p.place)];
  const originRow = origin ? nodes.push(asPlace(origin, -1001)) - 1 : null;
  const destRow = dest ? nodes.push(asPlace(dest, -1002)) - 1 : null;
  const { matrix, source } = nodes.length ? await (deps.matrix ?? travelMatrix)(nodes) : { matrix: [], source: "estimate" as const };

  const dayEnd = intent.end_time ?? "23:59";
  const points = new Map<object, number>(nodes.map((n, i) => [n, i]));
  if (origin && originRow !== null) points.set(origin, originRow);
  if (dest && destRow !== null) points.set(dest, destRow);
  // Checked again with the real drive times: an estimate may have let an impossible pair through.
  const conflicts = findPinConflicts(constraints, { dayStart: intent.start_time, dayEnd, origin },
    (a, b) => Math.round(matrix[points.get(a)!][points.get(b)!]));
  if (conflicts.length) throw new PinConflictError(conflicts);

  const sunset = input.sunset ?? DEFAULT_SUNSET;
  const base: Search = {
    pool,
    rows: pool.map((_, i) => i),
    pins: pinned.map((p, i): Node => ({
      a: assessed.get(p.place.id) ?? { place: p.place, weather: null, notes: [], rejected: false },
      k: pool.length + i, minutes: p.minutes, at: parseTime(p.start), pinKey: p.key, rank: 0,
    })),
    min: constraints.minStops,
    max: constraints.maxStops,
    ctx: { start: parseTime(intent.start_time), end: parseTime(dayEnd), sunset: parseTime(sunset), origin: originRow, dest: destRow, m: matrix },
  };
  const found = search(base);
  const line = found?.line ?? { stops: [], cost: 0, returnDrive: 0, end: base.ctx.start };

  let meters = 0;
  const stops: PlannedStop[] = line.stops.map((t, i) => {
    const prev = i > 0 ? line.stops[i - 1].node.a.place : origin;
    const d = prev ? haversineMeters(prev, t.node.a.place) : 0;
    meters += d;
    return {
      place: t.node.a.place,
      slot: slotAt(t, base.ctx.sunset),
      visitMinutes: t.node.minutes,
      arrivalTime: formatTime(t.arrival),
      departureTime: formatTime(t.arrival + t.node.minutes),
      driveMinutesFromPrev: t.drive,
      distanceFromPrevKm: km(d),
      waitMinutes: t.wait,
      conditions: t.node.a.notes,
      ...(t.node.pinKey !== null ? { pinnedKey: t.node.pinKey } : {}),
    };
  });
  const last = stops.at(-1);
  const backMeters = dest && last ? haversineMeters(last.place, dest) : 0;
  meters += backMeters;

  const inDay = new Set(stops.map((s) => s.place.id));
  const full = stops.length >= constraints.maxStops;
  return {
    stops,
    dropped: input.places
      .filter((a) => !inDay.has(a.place.id) && !pinIds.has(a.place.id))
      .map((a) => ({ place: a.place, reason: full ? "too_many_stops" as const : "past_end_time" as const })),
    startTime: intent.start_time,
    endTime: formatTime(line.end),
    sunset,
    totalDriveMinutes: line.stops.reduce((t, s) => t + s.drive, 0) + line.returnDrive,
    totalDistanceKm: km(meters),
    totalHikingMinutes: stops.filter((s) => isHike(s.place)).reduce((t, s) => t + s.visitMinutes, 0),
    travelSource: source,
    orderStrategy: "constrained",
    ...(origin ? { departure: { lat: origin.lat, lng: origin.lng, label: constraints.originLabel ?? "נקודת היציאה", time: intent.start_time } } : {}),
    ...(dest && last ? { arrivalHome: { ...dest, time: formatTime(line.end), driveMinutes: line.returnDrive, distanceKm: km(backMeters) } } : {}),
    ...(found && found.level > 0 && stops.length >= constraints.minStops
      ? { adjusted: "כדי להגיע לכמות העצירות שביקשת קיצרתי חלק מהביקורים או אפשרתי נסיעות ארוכות יותר." } : {}),
    ...(stops.length < constraints.minStops ? { shortfall: explainShortfall(base, stops.length) } : {}),
  };
}

/** Why the day has fewer stops than asked. Each suggestion is tried first, so it is known to work. */
function explainShortfall(s: Search, actual: number): CountShortfall {
  const { min, max } = s;
  const asked = min === max ? `${min} עצירות` : `${min}–${max} עצירות`;
  const got = actual === 0 ? "לא הצלחתי להכניס אף עצירה" : actual === 1 ? "נכנסת רק עצירה אחת" : `נכנסות רק ${actual}`;
  const count = (ctx: Partial<Ctx>) => {
    const r = search({ ...s, onlyCount: true, ctx: { ...s.ctx, ...ctx } });
    return r ? r.free.length + s.pins.length : 0;
  };
  const tips: string[] = [];
  if (s.pool.length + s.pins.length < min) {
    tips.push("אין מספיק מקומות שמתאימים לבחירות ולמזג האוויר באזור; אפשר להוסיף סגנונות או לבחור אזור אחר");
  } else {
    for (const extra of [60, 120, 180]) {
      if (s.ctx.end + extra < 24 * 60 && count({ end: s.ctx.end + extra }) >= min) { tips.push(`לסיים ב-${formatTime(s.ctx.end + extra)}`); break; }
    }
    for (const extra of [60, 120]) {
      if (s.ctx.start - extra >= 5 * 60 && count({ start: s.ctx.start - extra }) >= min) { tips.push(`לצאת ב-${formatTime(s.ctx.start - extra)}`); break; }
    }
    if (!tips.length) tips.push("לבחור אזור קרוב יותר לנקודת היציאה, או לשנות עצירה נעוצה");
  }
  if (actual >= 2) tips.push(`להסתפק ב-${actual} עצירות`);
  return { min, max, actual, message: `ביקשת ${asked}, אבל בגלל הזמן והמרחקים ${got}. אפשר: ${tips.join("; או ")}.` };
}
