// Form checks shared by sign-up, sign-in, password reset and route naming.

/** A plausible address: one @, a dot in the domain, no spaces. The server still has the last word. */
export function isValidEmail(raw: string): boolean {
  const s = raw.trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(s);
}

/** Minimum password length for new passwords (sign-up, reset, change). */
export const MIN_PASSWORD_LENGTH = 8;

/** Hint shown under new-password fields. */
export const PASSWORD_HINT = `לפחות ${MIN_PASSWORD_LENGTH} תווים, כולל אות באנגלית ומספר או סימן`;

/**
 * Why a new password is refused, or null. Mirrors the server's sign-up rule exactly
 * (backend/src/app/api/auth/register/route.ts PASSWORD_RE: 8+ characters, a Latin letter, and a
 * digit or one of its symbols), so the user gets the reason in Hebrew before submitting.
 */
export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `הסיסמה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים`;
  if (!/[a-zA-Z]/.test(pw)) return 'הסיסמה צריכה לכלול לפחות אות אחת באנגלית';
  if (!/[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw)) return 'הסיסמה צריכה לכלול מספר או סימן (למשל ! או ?)';
  return null;
}

/** Rejects a promise that takes longer than `ms` (the request itself keeps no UI waiting). */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

/** Longest route name the forms accept (the server allows a little more for AI titles). */
export const ROUTE_NAME_MAX = 80;
export const ROUTE_DESC_MAX = 1000;

/** Why a route name can't be saved, or null. */
export function routeNameError(name: string): string | null {
  const n = name.trim();
  if (!n) return 'תנו שם למסלול לפני השמירה';
  if (n.length < 2) return 'שם המסלול קצר מדי';
  if (n.length > ROUTE_NAME_MAX) return `עד ${ROUTE_NAME_MAX} תווים`;
  return null;
}
