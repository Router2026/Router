// The conversation after there is a plan: "replace the second stop with something shady", "an hour less",
// "add a coffee stop". The day changes only where the user asked (revise.ts), everything said before the
// plan still binds it, and a place they refuse is remembered.

import { z } from "zod";
import { LOCATION_CATEGORIES, resolveCategories } from "@/lib/ai-route/categories";
import { normalizeTime } from "@/lib/ai-route/http";
import { findPinConflicts, PinConflictError, type DayConstraints } from "./day-constraints";
import { resolveConstraints } from "./day-request";
import { toClientPlan, type ClientPlan } from "./client";
import { israelToday } from "./llm";
import { resolvePlace } from "./resolve-place";
import { reviseCurrentDay, ReviseSchema, type ReviseDeps, type Revision } from "./revise";
import { placesAround } from "./search-agent";
import type { PoiCandidate } from "./types";
import { MAX_SAID, settle, toIntent, UnderstandingSchema, type Understanding } from "./understanding";

export const ChatSchema = z.object({
  understanding: UnderstandingSchema,
  /** The day on screen, and what the user wrote (`instruction`). */
  day: ReviseSchema,
  /** The date the day was planned for. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type ChatRequest = z.infer<typeof ChatSchema>;

export interface ChatReply { plan: ClientPlan & { source?: undefined }; revision: Revision; understanding: Understanding }

const FOUND_ID = -3101;

export class DuplicateStopError extends Error {}

export async function chatAboutPlan({ understanding: u, day, date }: ChatRequest, deps: Partial<ReviseDeps> = {}): Promise<ChatReply> {
  const now = deps.now ?? new Date();
  const s = await settle(u, { now });
  const base = toIntent(u, s);
  const dayStart = day.startTime ? normalizeTime(day.startTime) : base.start_time;
  const all = await resolveConstraints({
    min: base.constraints!.minStops, max: base.constraints!.maxStops, destination: s.destination, originLabel: s.origin?.label ?? null,
    pinned: day.stops.map((x) => ({ ...x, locationId: x.locationId ?? null, start: normalizeTime(x.start) })),
  });
  const placed = all.pinned.map((p, i) => (p.place.id < 0 && day.stops[i].category ? { ...p, place: { ...p.place, category: day.stops[i].category! } } : p));
  if (new Set(placed.map((p) => p.place.id)).size !== placed.length) throw new DuplicateStopError();

  // Everything refused so far, before the plan, by hand and in the conversation.
  const refusedBefore = [...u.rejected, ...day.removed.map((r) => ({ id: r.locationId ?? null, name: r.name }))];
  const inDay = new Set(placed.map((p) => p.place.id));
  const removed = refusedBefore.filter((r) => r.id === null || !inDay.has(r.id)).slice(-30).map((r) => ({ locationId: r.id && r.id > 0 ? r.id : null, name: r.name.slice(0, 100) }));

  const rules: DayConstraints = { ...base.constraints!, pinned: placed.filter((_, i) => day.stops[i].pinned), must: [] };
  const intent = { ...base, date: date >= israelToday(now).date ? date : base.date, start_time: dayStart, constraints: rules, food: false };

  // Hours the user fixed that can't work together are theirs to solve, before anything is spent.
  const fixed = placed.filter((_, i) => day.stops[i].pinned || day.stops[i].edits.includes("time"));
  const conflicts = findPinConflicts({ ...rules, pinned: fixed, maxStops: Math.max(rules.maxStops, fixed.length) }, { dayStart, dayEnd: s.end, origin: s.origin });
  if (conflicts.length) throw new PinConflictError(conflicts);

  const middle = { lat: placed.reduce((t, p) => t + p.place.lat, 0) / placed.length, lng: placed.reduce((t, p) => t + p.place.lng, 0) / placed.length };
  const categories = resolveCategories(intent.styles);
  const out = await reviseCurrentDay(intent, rules, { ...day, removed }, placed, {
    places: () => placesAround(middle, { categories, limit: 40 }),
    anyPlaces: () => placesAround(middle, { categories: [...LOCATION_CATEGORIES], limit: 60 }),
    find: async (name) => {
      const { found } = await resolvePlace(name, undefined);
      if (!found) return null;
      const [p] = (await resolveConstraints({
        min: 1, max: 1, destination: null, originLabel: null,
        pinned: [{ key: "find", locationId: found.locationId, name: found.name, lat: found.lat, lng: found.lng, start: "12:00", minutes: 60 }],
      })).pinned;
      const place: PoiCandidate = p.place.id > 0 ? { ...p.place, durationMinutes: null } : { ...p.place, id: FOUND_ID, category: found.category ?? p.place.category, durationMinutes: null };
      return place;
    },
    ...deps,
  });

  const changedEnd = out.dayEnd !== s.end && out.revision.changes.length > 0;
  const plan = toClientPlan({ ...out.result, conditions: out.result.conditions });
  return {
    plan, revision: out.revision,
    understanding: {
      ...u,
      said: day.instruction ? [...u.said, day.instruction].slice(-MAX_SAID) : u.said,
      rejected: [...new Map([...refusedBefore, ...out.refused].map((r) => [r.id && r.id > 0 ? r.id : r.name, { id: r.id && r.id > 0 ? r.id : null, name: r.name }])).values()].filter((r) => !plan.stops.some((x) => x.id === r.id)).slice(-60),
      reading: {
        ...u.reading, start_time: dayStart === out.dayStart ? u.reading.start_time : out.dayStart,
        ...(changedEnd ? { return_time: out.dayEnd, until_dark: false, day_hours: null } : {}),
      },
    },
  };
}
