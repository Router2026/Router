// Is a place open during the planned visit? From the hours already saved in `locations` by the admin
// Google refresh: planning a day never calls Google, so it can't use up the free quota.

interface Point { day: number; hour?: number; minute?: number }
/** Google's regularOpeningHours, as saved. */
export interface SavedHours { periods?: { open?: Point; close?: Point }[] }

const DAY = 24 * 60;
const WEEK = 7 * DAY;
const at = (p: Point) => p.day * DAY + (p.hour ?? 0) * 60 + (p.minute ?? 0);
const clock = (m: number) => `${String(Math.floor((m % DAY) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * null = the saved hours can't answer. `hours`: that day's opening hours ("08:00–16:00"), "" when closed all day.
 * Minutes are since midnight of `date`. Holidays aren't in this data.
 */
export function openDuring(saved: SavedHours | null | undefined, date: string, from: number, to: number): { open: boolean; hours: string } | null {
  const periods = (saved?.periods ?? []).filter((p): p is { open: Point; close?: Point } => typeof p?.open?.day === "number");
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday, like Google's
  if (!periods.length || Number.isNaN(weekday)) return null;
  // Google writes "always open" as one period that never closes.
  if (periods.some((p) => !p.close)) return { open: true, hours: "24 שעות" };
  const ranges = periods.map((p) => {
    const start = at(p.open);
    const end = at(p.close!);
    return { start, end: end <= start ? end + WEEK : end };
  });
  const [visitFrom, visitTo] = [weekday * DAY + from, weekday * DAY + to];
  // A period that started late on Saturday may reach into Sunday.
  const open = ranges.some((r) => [0, WEEK].some((shift) => r.start <= visitFrom + shift && visitTo + shift <= r.end));
  const today = ranges.filter((r) => Math.floor(r.start / DAY) === weekday).sort((a, b) => a.start - b.start);
  return { open, hours: today.map((r) => `${clock(r.start)}–${clock(r.end)}`).join(", ") };
}
