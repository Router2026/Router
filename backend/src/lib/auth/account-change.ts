// Account settings: change password, change email (confirmed by a link sent to the new address).
//
// Profiles in `users` are found by email (login and getUserFromRequest look them up that way), so the
// Supabase auth email and users.email must change together, and only once the new address is proven:
// otherwise the next login would not find the profile and would create an empty one.

import { createClient } from "@supabase/supabase-js";
import { rawDb } from "@/lib/db/raw-client";
import { supabaseAdmin } from "@/lib/db/supabase";
import { signJWT, verifyJWT } from "@/lib/auth/tokens";
import { isValidEmail, isValidPassword } from "@/lib/auth/rules";
import { canSendEmail, sendEmailChangeEmail } from "@/lib/email/mailer";

export type AccountChangeError =
  | "VALIDATION_ERROR" | "WRONG_PASSWORD" | "SAME_EMAIL" | "EMAIL_TAKEN"
  | "EMAIL_UNAVAILABLE" | "INVALID_TOKEN" | "ALREADY_USED" | "AUTH_ERROR";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: AccountChangeError };

const EMAIL_CHANGE_PURPOSE = "email_change";
const EMAIL_CHANGE_TTL_SECONDS = 60 * 60;

function throwawayClient() {
  return createClient(
    process.env.SUPABASE_URL || "https://placeholder.supabase.co",
    process.env.SUPABASE_KEY || "placeholder-key",
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Checks a password without touching any shared session: a throwaway client per call. */
async function verifyCurrentPassword(email: string, password: string): Promise<string | null> {
  const client = throwawayClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) return null;
  // Only this throwaway session: the default (global) would sign the user out everywhere.
  await client.auth.signOut({ scope: "local" }).catch(() => {});
  return data.user.id;
}

/**
 * Changes the password. Supabase ends the user's sessions on a password change, this one included,
 * so the answer carries a fresh session for the device that made the change.
 */
export async function changePassword(
  user: { email: string },
  currentPassword: unknown,
  newPassword: unknown,
): Promise<Result<{ token?: string; refresh_token?: string }>> {
  if (typeof currentPassword !== "string" || !currentPassword || !isValidPassword(newPassword)) {
    return { ok: false, error: "VALIDATION_ERROR" };
  }
  const authId = await verifyCurrentPassword(user.email, currentPassword);
  if (!authId) return { ok: false, error: "WRONG_PASSWORD" };

  const { error } = await supabaseAdmin.auth.admin.updateUserById(authId, { password: newPassword });
  if (error) return { ok: false, error: "AUTH_ERROR" };

  const { data } = await throwawayClient().auth.signInWithPassword({ email: user.email, password: newPassword });
  return data?.session
    ? { ok: true, token: data.session.access_token, refresh_token: data.session.refresh_token }
    : { ok: true };
}

export async function requestEmailChange(
  user: { id: number; email: string },
  password: unknown,
  rawNewEmail: unknown,
): Promise<Result> {
  if (typeof password !== "string" || !password || !isValidEmail(rawNewEmail)) {
    return { ok: false, error: "VALIDATION_ERROR" };
  }
  const newEmail = rawNewEmail.trim().toLowerCase();
  const oldEmail = user.email.trim().toLowerCase();
  if (newEmail === oldEmail) return { ok: false, error: "SAME_EMAIL" };
  if (process.env.NODE_ENV === "production" && !canSendEmail()) return { ok: false, error: "EMAIL_UNAVAILABLE" };

  const authId = await verifyCurrentPassword(oldEmail, password);
  if (!authId) return { ok: false, error: "WRONG_PASSWORD" };

  const { rows } = await rawDb.query(`SELECT 1 FROM users WHERE email = $1 LIMIT 1`, [newEmail]);
  if (rows.length) return { ok: false, error: "EMAIL_TAKEN" };

  const token = await signJWT(
    { purpose: EMAIL_CHANGE_PURPOSE, uid: user.id, sid: authId, old_email: oldEmail, new_email: newEmail },
    EMAIL_CHANGE_TTL_SECONDS,
  );
  await sendEmailChangeEmail(newEmail, token);
  return { ok: true };
}

export async function confirmEmailChange(token: unknown): Promise<Result<{ email: string }>> {
  if (typeof token !== "string" || !token) return { ok: false, error: "INVALID_TOKEN" };
  let payload: Record<string, unknown>;
  try {
    payload = await verifyJWT(token);
  } catch {
    return { ok: false, error: "INVALID_TOKEN" };
  }
  const { purpose, uid, sid, old_email: oldEmail, new_email: newEmail } = payload;
  if (purpose !== EMAIL_CHANGE_PURPOSE || typeof uid !== "number" || typeof sid !== "string"
    || typeof oldEmail !== "string" || typeof newEmail !== "string") {
    return { ok: false, error: "INVALID_TOKEN" };
  }

  // Used already (or the email changed since): the profile no longer has the old address.
  const { rows: current } = await rawDb.query(`SELECT 1 FROM users WHERE id = $1 AND email = $2`, [uid, oldEmail]);
  if (!current.length) return { ok: false, error: "ALREADY_USED" };
  const { rows: taken } = await rawDb.query(`SELECT 1 FROM users WHERE email = $1 LIMIT 1`, [newEmail]);
  if (taken.length) return { ok: false, error: "EMAIL_TAKEN" };

  const { error } = await supabaseAdmin.auth.admin.updateUserById(sid, { email: newEmail, email_confirm: true });
  if (error) return { ok: false, error: "AUTH_ERROR" };

  try {
    await rawDb.query(`UPDATE users SET email = $1 WHERE id = $2 AND email = $3`, [newEmail, uid, oldEmail]);
  } catch (err) {
    // Keep the two in step: put the auth email back so the old address still signs in.
    await supabaseAdmin.auth.admin.updateUserById(sid, { email: oldEmail, email_confirm: true }).catch(() => {});
    throw err;
  }
  return { ok: true, email: newEmail };
}
