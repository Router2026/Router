// Agent 4 with the user's hard rules (day-constraints.ts): pinned stops stay exactly where they are
// and the other stops are fitted before, between and after them, with the drive from the start point
// and back. Plain search over orders, no model. A place is tried in every gap of the current order
// (cheap); the full search over orders runs once per added stop, and when no gap fits.

import { formatTime, haversineMeters, parseTime, ROAD_FACTOR } from "@/lib/ai-route/sequence";
import type { DistanceMatrix } from "@/lib/trip-bucket/tsp-engine";
import type { AssessedPlace } from "./conditions-agent";
import { byStart, DayConflictError, findPinConflicts, PinConflictError, type DayConstraints, type DayOption, type DayPoint } from "./day-constraints";
import type { DayPlan, PlannedStop, PlannerDeps, PlannerInput, Slot } from "./planner-agent";
import {
  AFTER_SUNSET_GRACE, BREAK_DAY_MINUTES, BREAK_FROM, BREAK_MINUTES, DEFAULT_SUNSET, HIKE_DAYLIGHT_BUFFER, MAX_HARD_HIKES, MAX_HIKING_MINUTES, MAX_LEG_MINUTES,
  MIN_VISIT, SUNSET_ARRIVE_BEFORE, isHike, isViewpoint, minStay, travelMatrix, visitMinutes,
} from "./planner-agent";
import { FOOD_CATEGORY } from "./osm-food";
import { samePlace } from "./people";
import { realisticStops } from "./trip-day";
import type { PoiCandidate } from "./types";

/** The travel matrix has room for this many places (Mapbox's limit is 25), pins and end points included. */
const MAX_NODES = 25;
/** What one place lower in agent 2's ranking is worth, in minutes of driving. */
const RANK_COST = 3;
/** A minute of waiting costs half a minute of driving: gaps are filled before they are accepted. */
const WAIT_COST = 0.5;
/** A second place of a kind that is already in the day, in minutes of driving: a mixed day comes first. */
const SAME_KIND_COST = 12;
/** When no gap fits, how many places to try with a full re-order. */
const REORDER_TRIES = 4;
const HOT_FROM = 11 * 60;
/** How many different first picks to start from. */
const SEEDS = 5;
const HOT_TO = 15 * 60;
const HOT_C = 30;

/** First as the day should be; when that gives too few stops, longer drives and shorter visits (never under minStay). */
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
  /** A place the user asked for by name: in the day whatever it costs, at the best hour. */
  mustKey?: string;
  /** Already in the user's day (a revision): drives between such stops were accepted. */
  kept?: boolean;
  /** The user's own edit: stays even after dark, with a warning. */
  locked?: boolean;
  exact?: boolean;
  /** Place in the user's order; such stops keep their order among themselves. */
  seq?: number;
}

interface Timed { node: Node; arrival: number; drive: number; wait: number }
interface Timeline { stops: Timed[]; cost: number; returnDrive: number; end: number }

interface Ctx {
  start: number;
  end: number;
  sunset: number;
  leg: number;
  /** Required places may end after sunset (with a warning), when the day can't hold them otherwise. */
  dark?: boolean;
  origin: number | null;
  dest: number | null;
  m: DistanceMatrix;
}

/** Cost of having this stop at this hour: hikes early, shade and water in the heat, viewpoints late.
 *  Never negative (10 is neutral), so an order can be given up as soon as it costs more than the best. */
function hourCost(n: Node, arrival: number, sunset: number): number {
  const p = n.a.place;
  // A meal is at noon; coffee is good most of the day, so it goes where it is on the way.
  if (p.category === FOOD_CATEGORY) {
    const coffee = /קפה|cafe|café|coffee/i.test(`${p.name} ${p.description}`);
    return arrival >= (coffee ? 9 * 60 + 30 : 11 * 60 + 30) && arrival <= (coffee ? 17 * 60 : 14 * 60 + 30) ? 0 : 30;
  }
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
  if (prev && prev.at === null && !prev.mustKey && !n.mustKey && drive > c.leg && !(prev.kept && n.kept)) return null;
  const p = n.a.place;
  if (n.locked || (n.mustKey && c.dark)) return earliest + n.minutes <= c.end ? { node: n, arrival: earliest, drive, wait: 0 } : null;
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
    // A stop with a place in the user's order waits for the ones before it.
    const nextSeq = Math.min(...options.map((n) => n.seq ?? Infinity));
    for (const n of options) {
      if (n.seq !== undefined && n.seq > nextSeq) continue;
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
    // Everything already placed keeps its order, so only the new stop's own place in it can clash.
    if (n.seq !== undefined && (order.slice(0, i).some((x) => (x.seq ?? -1) > n.seq!) || order.slice(i).some((x) => (x.seq ?? Infinity) < n.seq!))) continue;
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

type Kind = "view" | "water" | "walk" | "history" | "food";
function kindOf(p: PoiCandidate): Kind {
  if (p.category === FOOD_CATEGORY) return "food";
  if (p.category === "מצפה" || p.category === "נוף") return "view";
  if (["מעיין", "מים", "נחל", "חוף"].includes(p.category)) return "water";
  return p.category === "אתר היסטורי" || p.category === "היסטוריה" ? "history" : "walk";
}

/** Three lookouts one after the other is a dull day, unless the user put them there. */
function dull(line: Timeline): boolean {
  const view = (t: Timed | undefined) => !!t && kindOf(t.node.a.place) === "view";
  const own = (t: Timed) => t.node.at !== null || !!t.node.mustKey || !!t.node.kept;
  return line.stops.some((t, i) => view(t) && view(line.stops[i + 1]) && view(line.stops[i + 2]) && ![t, line.stops[i + 1], line.stops[i + 2]].every(own));
}

/** Adds places one at a time: each round takes the one that costs the day least for its rank. */
function fill(pool: Node[], pins: Node[], target: number, c: Ctx, first: Node[]): { free: Node[]; line: Timeline } | null {
  let free: Node[] = first;
  let line = bestOrder(free, pins, c);
  if (!line) return null;
  while (free.length + pins.length < target) {
    const options = pool.filter((n) => !free.includes(n) && (!isHike(n.a.place) || withinHiking([...free, n])));
    const pickBy = (fit: (n: Node) => Timeline | null, from: Node[]) => {
      let pick: { n: Node; line: Timeline; score: number } | null = null;
      for (const n of from) {
        const l = fit(n);
        const again = [...free, ...pins].filter((x) => kindOf(x.a.place) === kindOf(n.a.place)).length;
        const score = l ? l.cost + n.rank * RANK_COST + again * SAME_KIND_COST : Infinity;
        if (l && !dull(l) && (!pick || score < pick.score)) pick = { n, line: l, score };
      }
      return pick;
    };
    const current = line;
    const inGap = pickBy((n) => insert(current, n, c), options);
    // No gap: a different order may still make room. Only for the shortest visits, the likeliest to fit.
    const pick = inGap ?? pickBy((n) => bestOrder([...free, n], pins, c), [...options].sort((a, b) => a.minutes - b.minutes || a.rank - b.rank).slice(0, REORDER_TRIES));
    if (!pick) break;
    free = [...free, pick.n];
    const reordered = inGap && bestOrder(free, pins, c);
    line = reordered && !dull(reordered) ? reordered : pick.line;
  }
  return { free, line };
}

/**
 * The day with one break from noon on, before the first stop that allows it. A day that already has
 * a gap that long, or no room for one, stays as it is.
 */
function withBreak(line: Timeline, c: Ctx): Timeline {
  if (c.end - c.start < BREAK_DAY_MINUTES || line.stops.some((t, i) => i > 0 && t.wait >= BREAK_MINUTES)) return line;
  for (let at = 1; at < line.stops.length; at++) {
    if (line.stops[at].arrival < BREAK_FROM) continue;
    const stops: Timed[] = [];
    let clock = c.start;
    for (const [i, { node }] of line.stops.entries()) {
      const pause = i === at ? BREAK_MINUTES : 0;
      const t = place(node, stops.at(-1)?.node ?? null, clock + pause, { ...c, leg: Infinity }); // the drives were accepted already
      if (!t) break;
      stops.push({ ...t, wait: t.wait + pause });
      clock = t.arrival + node.minutes;
    }
    const end = clock + line.returnDrive;
    if (stops.length === line.stops.length && end <= c.end) return { ...line, stops, end };
  }
  return line;
}

/** The stops, start and end of a planned timeline in the shape everyone downstream reads. */
function describe(line: Timeline, intent: PlannerInput["intent"], constraints: DayConstraints, sunset: string): Omit<DayPlan, "dropped" | "travelSource"> {
  const origin = intent.origin ?? null;
  const dest = constraints.destination;
  const sunsetMin = parseTime(sunset);
  let meters = 0;
  const stops: PlannedStop[] = line.stops.map((t, i) => {
    const prev = i > 0 ? line.stops[i - 1].node.a.place : origin;
    const d = prev ? haversineMeters(prev, t.node.a.place) : 0;
    meters += d;
    const until = t.arrival + t.node.minutes;
    // Only the user can put a walk in the dark (a pin or an edit); it stays, and they are told.
    const dark = isHike(t.node.a.place) && until > sunsetMin;
    return {
      place: t.node.a.place,
      slot: slotAt(t, sunsetMin),
      visitMinutes: t.node.minutes,
      arrivalTime: formatTime(t.arrival),
      departureTime: formatTime(until),
      driveMinutesFromPrev: t.drive,
      distanceFromPrevKm: km(d),
      waitMinutes: t.wait,
      conditions: dark ? [...t.node.a.notes, { code: "after_dark", severity: "warning", detail: `walk ends after sunset (${sunset})` }] : t.node.a.notes,
      ...(t.node.pinKey !== null ? { pinnedKey: t.node.pinKey } : {}),
      ...(t.node.mustKey ? { mustKey: t.node.mustKey } : {}),
    };
  });
  const last = stops.at(-1);
  const backMeters = dest && last ? haversineMeters(last.place, dest) : 0;
  return {
    stops,
    startTime: intent.start_time,
    endTime: formatTime(line.end),
    sunset,
    totalDriveMinutes: line.stops.reduce((t, s) => t + s.drive, 0) + line.returnDrive,
    totalDistanceKm: km(meters + backMeters),
    totalHikingMinutes: stops.filter((s) => isHike(s.place)).reduce((t, s) => t + s.visitMinutes, 0),
    orderStrategy: "constrained",
    ...(origin ? { departure: { lat: origin.lat, lng: origin.lng, label: constraints.originLabel ?? "נקודת היציאה", time: intent.start_time } } : {}),
    ...(dest && last ? { arrivalHome: { ...dest, time: formatTime(line.end), driveMinutes: line.returnDrive, distanceKm: km(backMeters) } } : {}),
  };
}

interface Search { pool: AssessedPlace[]; rows: number[]; pins: Node[]; must: Node[]; countAsked: boolean; min: number; max: number; ctx: Omit<Ctx, "leg">;
  /** Only asks whether the minimum can be reached (for suggestions): stops at the first yes. */
  onlyCount?: boolean }

function search(s: Search): { free: Node[]; line: Timeline; level: number } | null {
  let best: { free: Node[]; line: Timeline; level: number; score: number } | null = null;
  // More than the user's minimum only as far as the hours hold without rushing.
  const max = Math.max(s.min, Math.min(s.max, realisticStops(s.ctx.end - s.ctx.start)));
  // Time kept for the break, unless the pinned stops need it.
  const rest = s.ctx.end - s.ctx.start >= BREAK_DAY_MINUTES && bestOrder(s.must, s.pins, { ...s.ctx, leg: Infinity, end: s.ctx.end - BREAK_MINUTES }) ? BREAK_MINUTES : 0;
  for (const [level, l] of levels().entries()) {
    const ctx: Ctx = { ...s.ctx, leg: l.leg, end: s.ctx.end - rest };
    const pool: Node[] = s.pool.map((a, i) => {
      const full = visitMinutes(a.place);
      const minutes = l.visit === 1 ? full : Math.min(full, Math.max(minStay(a.place), Math.round((full * l.visit) / 5) * 5));
      return { a, k: s.rows[i], minutes, at: null, pinKey: null, rank: i };
    });
    // The first level fills the day up to the maximum; the looser ones only rescue the minimum.
    const target = level === 0 && !s.onlyCount ? max : s.min;
    // Different first picks: greedy filling can start in a corner that fits few stops.
    for (const seed of [null, ...pool.slice(0, SEEDS)]) {
      if (s.onlyCount && best && best.free.length + s.pins.length >= s.min) break;
      const r = fill(pool, s.pins, target, ctx, seed ? [...s.must, seed] : s.must);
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

  const must = constraints.must ?? [];
  const own = [...pinned, ...must].map((p) => p.place);

  const room = MAX_NODES - own.length - (origin ? 1 : 0) - (dest ? 1 : 0);
  const pool = [...input.places, ...(input.spares ?? [])].filter((a) => !own.some((p) => samePlace(p, a.place))).slice(0, room);

  // One matrix for everything: places, pins, start, end.
  const nodes = [...pool.map((a) => a.place), ...own];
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
    must: must.map((m, i): Node => ({
      a: assessed.get(m.place.id) ?? { place: m.place, weather: null, notes: [], rejected: false },
      k: pool.length + pinned.length + i, minutes: m.minutes ?? visitMinutes(m.place), at: null, pinKey: null, mustKey: m.key, rank: 0,
    })),
    countAsked: constraints.countAsked !== false,
    min: constraints.minStops,
    max: constraints.maxStops,
    ctx: { start: parseTime(intent.start_time), end: parseTime(dayEnd), sunset: parseTime(sunset), origin: originRow, dest: destRow, m: matrix },
  };
  const conflict = mustConflict(base.must, base.pins, base.ctx);
  if (conflict) throw conflict;
  if (base.must.length && !bestOrder(base.must, base.pins, { ...base.ctx, leg: Infinity })) base.ctx.dark = true;
  const found = search(base);
  const line = found ? withBreak(found.line, { ...base.ctx, leg: Infinity }) : { stops: [], cost: 0, returnDrive: 0, end: base.ctx.start };

  const day = describe(line, intent, constraints, sunset);
  const { stops } = day;
  const inDay = new Set(stops.map((s) => s.place.id));
  const full = stops.length >= Math.min(constraints.maxStops, Math.max(constraints.minStops, realisticStops(base.ctx.end - base.ctx.start)));
  return {
    ...day,
    dropped: input.places
      .filter((a) => !inDay.has(a.place.id) && !own.some((p) => samePlace(p, a.place)))
      .map((a) => ({ place: a.place, reason: full ? "too_many_stops" as const : "past_end_time" as const })),
    travelSource: source,
    ...(found && found.level > 0 && stops.length >= constraints.minStops
      ? { adjusted: "כדי להגיע לכמות העצירות שביקשת קיצרתי חלק מהביקורים או אפשרתי נסיעות ארוכות יותר." } : {}),
    ...(stops.length < constraints.minStops ? { shortfall: explainShortfall(base, stops.length) } : {}),
  };
}

/**
 * null when the required places fit in the hours (after dark too, if they must). Otherwise what can
 * give: a shorter visit, a later return, or one place less. Each is tried first, so it is known to work.
 */
function mustConflict(must: Node[], pins: Node[], base: Omit<Ctx, "leg">): DayConflictError | null {
  if (!must.length) return null;
  const ctx: Ctx = { ...base, leg: Infinity, dark: true };
  const fits = (nodes: Node[], end = ctx.end) => bestOrder(nodes, pins, { ...ctx, end }) !== null;
  if (fits(must)) return null;
  const options: DayOption[] = [];
  const name = (n: Node) => n.a.place.name;
  shorter: for (const n of [...must].sort((a, b) => b.minutes - a.minutes)) {
    for (let minutes = Math.floor((n.minutes - 1) / 15) * 15; minutes >= MIN_VISIT; minutes -= 15) {
      if (fits(must.map((x) => (x === n ? { ...x, minutes } : x)))) { options.push({ kind: "minutes", key: n.mustKey!, name: name(n), minutes }); break shorter; }
    }
  }
  for (let end = Math.floor(ctx.end / 15) * 15 + 15; end < 24 * 60; end += 15) {
    if (fits(must, end)) { options.push({ kind: "end", time: formatTime(end) }); break; }
  }
  if (must.length + pins.length > 1) {
    const out = must.find((n) => fits(must.filter((x) => x !== n)));
    if (out) options.push({ kind: "drop", key: out.mustKey!, name: name(out) });
  }
  const names = must.map((n) => `"${name(n)}"`).join(", ");
  return new DayConflictError(
    `${names} לא נכנס${must.length > 1 ? "ים" : ""} בין ${formatTime(ctx.start)} ל-${formatTime(ctx.end)}${ctx.dest !== null ? ", כולל הנסיעה חזרה" : ""}.`, options);
}

/** The same question before planning: do the places and the hours the user gave go together? */
export async function checkMustFits(intent: PlannerInput["intent"], constraints: DayConstraints, sunset: string, deps: PlannerDeps = {}): Promise<DayConflictError | null> {
  const must = constraints.must ?? [];
  if (!must.length) return null;
  const pinned = [...constraints.pinned].sort(byStart);
  const origin = intent.origin ?? null;
  const dest = constraints.destination;
  const nodes = [...must, ...pinned].map((p) => p.place);
  const originRow = origin ? nodes.push(asPlace(origin, -1001)) - 1 : null;
  const destRow = dest ? nodes.push(asPlace(dest, -1002)) - 1 : null;
  const { matrix } = await (deps.matrix ?? travelMatrix)(nodes);
  const node = (place: PoiCandidate, k: number, over: Partial<Node>): Node =>
    ({ a: { place, weather: null, notes: [], rejected: false }, k, minutes: visitMinutes(place), at: null, pinKey: null, rank: 0, ...over });
  return mustConflict(
    must.map((m, i) => node(m.place, i, { mustKey: m.key, ...(m.minutes !== null ? { minutes: m.minutes } : {}) })),
    pinned.map((p, i) => node(p.place, must.length + i, { minutes: p.minutes, at: parseTime(p.start), pinKey: p.key })),
    { start: parseTime(intent.start_time), end: parseTime(intent.end_time ?? "23:59"), sunset: parseTime(sunset), origin: originRow, dest: destRow, m: matrix },
  );
}

/** Why the day has fewer stops than asked. Each suggestion is tried first, so it is known to work. */
function explainShortfall(s: Search, actual: number): CountShortfall {
  const { min, max } = s;
  const asked = min === max ? `${min} עצירות` : `${min}–${max} עצירות`;
  const got = actual === 0 ? "לא הצלחתי להכניס אף עצירה" : actual === 1 ? "נכנסת רק עצירה אחת" : `נכנסות רק ${actual}`;
  const count = (ctx: Partial<Ctx>) => {
    const r = search({ ...s, onlyCount: true, ctx: { ...s.ctx, ...ctx } });
    return r ? r.free.length + s.pins.length : 0; // required stops are among the free ones
  };
  const tips: string[] = [];
  if (s.pool.length + s.pins.length + s.must.length < min) {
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
  return { min, max, actual, message: `${s.countAsked ? `ביקשת ${asked}, אבל ב` : "ב"}גלל הזמן והמרחקים ${got}. אפשר: ${tips.join("; או ")}.` };
}

// ── Revising a day the user already has ───────────────────────────────────────

export interface CurrentStop {
  a: AssessedPlace;
  minutes: number;
  /** Fixed arrival: a pinned stop, or one whose time the user set. */
  at: string | null;
  pinKey: string | null;
  /** The user added, replaced, moved or timed it: it stays. */
  locked: boolean;
  /** A place the user asked for by name (its key). Locked too. */
  mustKey?: string | null;
  /** The user set how long to stay: never shortened. */
  exact?: boolean;
  /** Its place in the day before anything was taken out (default: its place in this list). */
  seq?: number;
}

export interface ReviseInput {
  intent: PlannerInput["intent"];
  constraints: DayConstraints;
  /** The day as it is now, in the user's order, without what the agent takes out. */
  current: CurrentStop[];
  /** What the agent wants to add, best first. */
  adds: AssessedPlace[];
  /** An added place that replaces a stop goes where that stop was: place id → the stop's `seq`. */
  inPlaceOf?: ReadonlyMap<number, number>;
  /** Used only to get back up to the minimum number of stops. */
  spares: AssessedPlace[];
  /** Keep the current order (false only when the user asked for a new one). */
  keepOrder: boolean;
  sunset: string | null;
  /** The user asked for a shorter day: visits are shortened before a stop is given up. */
  shorten?: boolean;
}

export interface Revised {
  plan: DayPlan;
  /** Unlocked stops that no longer fit after the edits. */
  pushedOut: PoiCandidate[];
}

/** The user's own edits can't all fit; they decide what gives. */
export class EditConflictError extends Error {
  constructor(message: string) { super(message); this.name = "EditConflictError"; }
}

/**
 * The same day with the changes applied, not a new one: current stops stay in their order with their
 * lengths, fixed ones at their times. What doesn't fit goes out only if the user didn't touch it.
 */
export async function reviseDay(input: ReviseInput, deps: PlannerDeps = {}): Promise<Revised> {
  const { intent, constraints } = input;
  const origin = intent.origin ?? null;
  const dest = constraints.destination;
  const room = MAX_NODES - input.current.length - 2;
  const inDay = new Set(input.current.map((s) => s.a.place.id));
  const seen = new Set<number>();
  const extra = [...input.adds, ...input.spares].filter((a) => !inDay.has(a.place.id) && !seen.has(a.place.id) && !!seen.add(a.place.id)).slice(0, room);
  const addIds = new Set(input.adds.map((a) => a.place.id));

  const nodes = [...input.current.map((s) => s.a.place), ...extra.map((a) => a.place)];
  const originRow = origin ? nodes.push(asPlace(origin, -1001)) - 1 : null;
  const destRow = dest ? nodes.push(asPlace(dest, -1002)) - 1 : null;
  const { matrix, source } = await (deps.matrix ?? travelMatrix)(nodes);
  const sunset = input.sunset ?? DEFAULT_SUNSET;
  const dayEnd = intent.end_time ?? "23:59";
  const ctx: Ctx = {
    start: parseTime(intent.start_time), end: parseTime(dayEnd), sunset: parseTime(sunset),
    origin: originRow, dest: destRow, m: matrix, leg: MAX_LEG_MINUTES,
  };

  const current: Node[] = input.current.map((s, i) => ({
    a: s.a, k: i, minutes: s.minutes, at: s.at ? parseTime(s.at) : null, pinKey: s.pinKey, rank: 0,
    kept: true, locked: s.locked, exact: s.exact, ...(s.mustKey ? { mustKey: s.mustKey } : {}), ...(input.keepOrder ? { seq: s.seq ?? i } : {}),
  }));
  const fixed = current.filter((n) => n.at !== null).sort((a, b) => a.at! - b.at!);
  let free = current.filter((n) => n.at === null);
  const clash = fixed.findIndex((n, i) => i > 0 && (n.seq ?? 0) < (fixed[i - 1].seq ?? 0));
  if (clash > 0) {
    throw new EditConflictError(`הסדר לא מתאים לשעות: "${fixed[clash].a.place.name}" (${formatTime(fixed[clash].at!)}) מופיעה לפני "${fixed[clash - 1].a.place.name}" (${formatTime(fixed[clash - 1].at!)}). אפשר לשנות את הסדר או את אחת השעות.`);
  }

  // Take out as few untouched stops as possible until the rest fits; the later ones first.
  let line = bestOrder(free, fixed, ctx);
  for (const part of input.shorten && !line ? [0.85, 0.7, 0.6, 0.5] : []) {
    const shorter = free.map((n) => ((n.locked && !n.mustKey) || n.exact ? n : { ...n, minutes: Math.min(n.minutes, Math.max(minStay(n.a.place), Math.round((n.minutes * part) / 5) * 5)) }));
    line = bestOrder(shorter, fixed, ctx);
    if (line) { free = shorter; break; }
  }
  const pushedOut: PoiCandidate[] = [];
  while (!line) {
    const loose = free.filter((n) => !n.locked);
    if (!loose.length) {
      const later = [60, 120, 180].find((x) => ctx.end + x < 24 * 60 && bestOrder(free, fixed, { ...ctx, end: ctx.end + x }));
      throw new EditConflictError(later
        ? `השינויים שלך לא נכנסים עד ${dayEnd}. אפשר לסיים ב-${formatTime(ctx.end + later)}, לקצר עצירה או להסיר אחת.`
        : "השינויים שלך לא מסתדרים יחד: אין מספיק זמן נסיעה בין העצירות, או שהסדר לא מתאים לשעות שקבעת. אפשר לשנות שעה, סדר או משך.");
    }
    const without = (n: Node) => free.filter((x) => x !== n);
    const out = [...loose].reverse().find((n) => bestOrder(without(n), fixed, ctx)) ?? loose.at(-1)!;
    pushedOut.push(out.a.place);
    free = without(out);
    line = bestOrder(free, fixed, ctx);
  }

  const asNode = (a: AssessedPlace, i: number): Node => ({ a, k: input.current.length + i, minutes: visitMinutes(a.place), at: null, pinKey: null, rank: i });
  const extraNodes = extra.map(asNode);
  // A stop the user added on purpose may take the day over the range; it isn't a reason to lose another.
  const max = Math.max(constraints.maxStops, free.length + fixed.length);
  const wanted = extraNodes.filter((n) => addIds.has(n.a.place.id));
  let day: { free: Node[]; line: Timeline } = { free, line };
  for (const n of wanted) {
    const seq = input.keepOrder ? input.inPlaceOf?.get(n.a.place.id) : undefined;
    const there = seq === undefined ? null : insert(day.line, { ...n, seq, kept: true }, ctx);
    if (!there || day.free.length + fixed.length >= max) continue;
    // From here on it is a stop like the others, with its place in the order.
    day = { free: [...day.free, there.stops.find((t) => t.node.a === n.a)!.node], line: there };
  }
  const placedIds = new Set(day.free.map((n) => n.a.place.id));
  day = fill(wanted.filter((n) => !placedIds.has(n.a.place.id)), fixed, max, ctx, day.free) ?? day;
  if (day.free.length + fixed.length < constraints.minStops) {
    for (const leg of [MAX_LEG_MINUTES, 45, 60]) {
      day = fill(extraNodes, fixed, constraints.minStops, { ...ctx, leg }, day.free) ?? day;
      if (day.free.length + fixed.length >= constraints.minStops) break;
    }
  }
  const actual = day.free.length + fixed.length;
  return {
    pushedOut,
    plan: {
      ...describe(day.line, intent, constraints, sunset),
      dropped: [],
      travelSource: source,
      ...(actual < constraints.minStops ? { shortfall: {
        min: constraints.minStops, max: constraints.maxStops, actual,
        message: `אחרי השינויים יש ביום ${actual === 1 ? "עצירה אחת" : `${actual} עצירות`} ולא ${constraints.minStops}: לא מצאתי עוד מקום מתאים שנכנס בזמן. אפשר להאריך את היום, לקצר ביקורים או להקטין את כמות העצירות.`,
      } } : {}),
    },
  };
}
