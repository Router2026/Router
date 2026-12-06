// How old a community report is, in words a hiker can trust. "Live updates" that are half a year
// old mislead: past a week we show the date, and lists split recent reports from older ones.

/** Reports newer than this count as current conditions. */
export const RECENT_REPORT_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export function reportAgeDays(dateStr: string, now = Date.now()): number {
  const t = new Date(dateStr).getTime();
  return Number.isNaN(t) ? Infinity : (now - t) / DAY_MS;
}

export function isRecentReport(dateStr: string, now = Date.now()): boolean {
  return reportAgeDays(dateStr, now) < RECENT_REPORT_DAYS;
}

/** "לפני 5 דקות", "לפני 3 שעות", "אתמול", "לפני 4 ימים", then a date: "12.06.2026". */
export function formatReportAge(dateStr: string, now = Date.now()): string {
  const t = new Date(dateStr).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.max(0, Math.floor((now - t) / 60000));
  if (mins < 1) return 'עכשיו';
  if (mins < 60) return mins === 1 ? 'לפני דקה' : `לפני ${mins} דקות`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs === 1 ? 'לפני שעה' : `לפני ${hrs} שעות`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'אתמול';
  if (days < 7) return `לפני ${days} ימים`;
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}
