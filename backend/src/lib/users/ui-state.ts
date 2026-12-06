// One-time UI screens (onboarding tour, install prompt) remembered per account: users.ui_state (0026).

import { rawDb } from "@/lib/db/raw-client";

export const UI_STATE_KEYS = ["tour_done_at", "install_dismissed_at"] as const;
export type UiStateKey = (typeof UI_STATE_KEYS)[number];
export type UiState = Partial<Record<UiStateKey, string>>;

/** Keeps known keys with ISO timestamps; null clears a key. Returns null when nothing is valid. */
export function parseUiStatePatch(body: unknown): Partial<Record<UiStateKey, string | null>> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const out: Partial<Record<UiStateKey, string | null>> = {};
  for (const key of UI_STATE_KEYS) {
    const v = (body as Record<string, unknown>)[key];
    if (v === null) out[key] = null;
    else if (typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v))) out[key] = new Date(v).toISOString();
  }
  return Object.keys(out).length ? out : null;
}

function pick(raw: unknown): UiState {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: UiState = {};
  for (const key of UI_STATE_KEYS) if (typeof src[key] === "string") out[key] = src[key] as string;
  return out;
}

export async function getUiState(userId: number): Promise<UiState> {
  const { rows } = await rawDb.query<{ ui_state: unknown }>(`SELECT ui_state FROM users WHERE id = $1`, [userId]);
  return pick(rows[0]?.ui_state);
}

export async function updateUiState(userId: number, patch: Partial<Record<UiStateKey, string | null>>): Promise<UiState> {
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null));
  const clear = Object.entries(patch).filter(([, v]) => v === null).map(([k]) => k);
  const { rows } = await rawDb.query<{ ui_state: unknown }>(
    `UPDATE users SET ui_state = (COALESCE(ui_state, '{}'::jsonb) || $2::jsonb) - $3::text[]
     WHERE id = $1 RETURNING ui_state`,
    [userId, JSON.stringify(set), clear],
  );
  return pick(rows[0]?.ui_state);
}
