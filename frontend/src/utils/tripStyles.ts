/** A route's styles: up to three, stored in one column as "טבע, מים" (the AI planner does the same). */
export const TRIP_STYLES = ['טבע', 'היסטוריה', 'מים', 'נוף', 'שקיעה', 'מסלולים', 'חופים', 'גיאולוגיה', 'יין ואוכל'] as const;
export const MAX_TRIP_STYLES = 3;

/** Adds or removes a style. Never none, never more than three: then the list stays as it was. */
export function toggleStyle(styles: string[], style: string): string[] {
  if (styles.includes(style)) return styles.length > 1 ? styles.filter(s => s !== style) : styles;
  return styles.length < MAX_TRIP_STYLES ? [...styles, style] : styles;
}

export const joinStyles = (styles: string[]): string => styles.join(', ');
export const splitStyles = (style?: string | null): string[] => (style ?? '').split(',').map(s => s.trim()).filter(Boolean);
