// Route name rules shared by create and rename.

/** Longest route name the server accepts (the UI caps typed names at 80; AI titles get some slack). */
export const ROUTE_NAME_MAX = 120;

/** Returns a Hebrew error for a bad route name, or null. Names are trimmed first. */
export function routeNameProblem(name: unknown): string | null {
  if (typeof name !== "string" || name.trim().length < 2) return "שם המסלול חייב להכיל לפחות 2 תווים";
  if (name.trim().length > ROUTE_NAME_MAX) return `שם המסלול ארוך מדי (עד ${ROUTE_NAME_MAX} תווים)`;
  return null;
}
