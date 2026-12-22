// Account field rules shared by sign-up, reset and account settings.

export const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
// Minimum 8 characters with at least one Latin letter and one number/symbol.
export const PASSWORD_RE = /^(?=.*[a-zA-Z])(?=.*[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;

export function isValidEmail(v: unknown): v is string {
  return typeof v === "string" && v.trim().length <= 254 && EMAIL_RE.test(v.trim());
}

export function isValidPassword(v: unknown): v is string {
  return typeof v === "string" && PASSWORD_RE.test(v);
}
