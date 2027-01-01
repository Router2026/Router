// A log of how the planner is used (migration 0039): what was asked, what was understood, what was
// built, and what the user then corrected. It is how we learn what to fix. Never blocks or fails a
// request, and never holds where the user leaves from.

import { rawDb } from "@/lib/db/raw-client";
import type { ClientPlan } from "./client";
import type { Reading } from "./reading";
import type { UnderstandReply, Understanding } from "./understanding";

const CLEANUP_EVERY_N = 100;

export type PlannerEventKind = "understood" | "planned" | "failed" | "corrected";

export function logPlanner(userId: number, conversationId: string, kind: PlannerEventKind, data: Record<string, unknown>): void {
  void rawDb.query(`INSERT INTO planner_events (conversation_id, user_id, kind, data) VALUES ($1, $2, $3, $4)`, [conversationId, userId, kind, JSON.stringify(data)])
    .then(() => (Math.random() < 1 / CLEANUP_EVERY_N ? rawDb.query(`DELETE FROM planner_events WHERE created_at < now() - interval '180 days'`) : undefined))
    .catch((err: unknown) => console.warn("[planner-events] not saved", err instanceof Error ? err.message : err));
}

/** The reading without the places the user leaves from and returns to. */
function readingForLog(r: Reading): Record<string, unknown> {
  return { ...r, places: r.places.filter((p) => p.role !== "start" && p.role !== "end"), from_said: r.places.some((p) => p.role === "start") };
}

/** The user's words without the address in them. */
function wordsForLog(u: Understanding): string[] {
  const homes = u.reading.places.filter((p) => p.role === "start" || p.role === "end").map((p) => p.name);
  return u.said.map((s) => homes.reduce((t, h) => t.split(h).join("[מקום]"), s));
}

export const understoodLog = (r: UnderstandReply) => ({
  said: wordsForLog(r.understanding), by: r.understanding.readBy, reading: readingForLog(r.understanding.reading), question: r.question?.id ?? null, issues: r.issues.map((i) => i.id), ready: r.ready,
});

export const builtLog = (p: ClientPlan & { source?: string }, ms: number) => ({
  title: p.title, source: p.source ?? "agents", ms, date: p.date, start: p.startTime, end: p.endTime,
  stops: p.stops.map((s) => ({ id: s.id, name: s.name, arrival: s.arrival, minutes: s.visitMinutes, asked: !!(s.mustKey || s.pinnedKey) })),
  unmet: p.check?.unmet.map((u) => u.code) ?? [], notes: p.notes ?? [],
});
