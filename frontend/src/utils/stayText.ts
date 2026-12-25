// How long a stop lasts, in hours the way people say it: "חצי שעה", "שעה וחצי", "3 שעות ורבע".

const PART: Record<number, string> = { 15: 'רבע', 30: 'חצי', 45: 'שלושת רבעי' };

export function stayText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return PART[rest] ? `${PART[rest]} שעה` : `${rest} דק׳`;
  let text = `${hours} שעות`;
  if (hours === 1) text = 'שעה';
  if (hours === 2) text = 'שעתיים';
  if (rest === 0) return text;
  return rest === 15 || rest === 30 ? `${text} ו${PART[rest]}` : `${text} ו-${rest} דק׳`;
}

/** The next quarter of an hour up or down, inside the limits. */
export function stepStay(minutes: number, direction: 1 | -1, min: number, max: number): number {
  const next = direction > 0 ? (Math.floor(minutes / 15) + 1) * 15 : (Math.ceil(minutes / 15) - 1) * 15;
  return Math.min(max, Math.max(min, next));
}
