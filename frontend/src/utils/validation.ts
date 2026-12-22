// Form checks shared by sign-up, sign-in, password reset and route naming.

/** A plausible address: one @, a dot in the domain, no spaces. The server still has the last word. */
export function isValidEmail(raw: string): boolean {
  const s = raw.trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(s);
}

/** Minimum password length for new passwords (sign-up, reset, change). */
export const MIN_PASSWORD_LENGTH = 8;

/** Rejects a promise that takes longer than `ms` (the request itself keeps no UI waiting). */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

/** Longest route name the forms accept (the server allows a little more for AI titles). */
export const ROUTE_NAME_MAX = 80;

/** Why a route name can't be saved, or null. */
export function routeNameError(name: string): string | null {
  const n = name.trim();
  if (!n) return 'תנו שם למסלול לפני השמירה';
  if (n.length < 2) return 'שם המסלול קצר מדי';
  if (n.length > ROUTE_NAME_MAX) return `עד ${ROUTE_NAME_MAX} תווים`;
  return null;
}
