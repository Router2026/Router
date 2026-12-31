// Limits an admin can change without a deploy (router.app_settings, migration 0037).

import { rawDb } from "@/lib/db/raw-client";

export const AI_SETTINGS = {
  /** Free AI plans per account per calendar month (Israel time). */
  free_monthly_plans: { default: 5, max: 1000, integer: true },
  /** Hard cap on everything the site spends on AI in one day, in USD. */
  daily_cap_usd: { default: 2, max: 1000, integer: false },
  /** Admins are told when the day's spending reaches this share of the cap. */
  warn_percent: { default: 80, max: 100, integer: true },
  /** Credits one account can earn from contributions in a calendar month. */
  monthly_contribution_credits: { default: 10, max: 1000, integer: true },
} as const;

export type AiSettingKey = keyof typeof AI_SETTINGS;
export type AiSettings = Record<AiSettingKey, number>;

const KEYS = Object.keys(AI_SETTINGS) as AiSettingKey[];

/** A setting's value as SQL, with its default when no admin has set it. For use inside a statement. */
export const settingSql = (key: AiSettingKey): string =>
  `COALESCE((SELECT value FROM app_settings WHERE key = '${key}'), ${AI_SETTINGS[key].default})`;

export async function getAiSettings(): Promise<AiSettings> {
  const { rows } = await rawDb.query<{ key: string; value: string }>(`SELECT key, value FROM app_settings WHERE key = ANY($1)`, [KEYS]);
  const saved = new Map(rows.map((r) => [r.key, Number(r.value)]));
  return Object.fromEntries(KEYS.map((k) => [k, saved.get(k) ?? AI_SETTINGS[k].default])) as AiSettings;
}

/** Only known keys with a sane number; null when anything is off. */
export function cleanSettings(body: unknown): Partial<AiSettings> | null {
  if (!body || typeof body !== "object") return null;
  const out: Partial<AiSettings> = {};
  for (const [key, value] of Object.entries(body)) {
    const rule = AI_SETTINGS[key as AiSettingKey];
    if (!rule || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > rule.max) return null;
    if (rule.integer && !Number.isInteger(value)) return null;
    out[key as AiSettingKey] = value;
  }
  return Object.keys(out).length ? out : null;
}

export async function saveAiSettings(values: Partial<AiSettings>, adminId: number): Promise<AiSettings> {
  for (const [key, value] of Object.entries(values)) {
    await rawDb.query(
      `INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [key, value, adminId],
    );
  }
  return getAiSettings();
}
