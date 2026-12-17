// One-time screens (onboarding tour, "add to home screen") remembered on this device AND on the
// account (users.ui_state, PATCH /users/me/ui-state), so they don't come back after every login or
// on a new device. localStorage answers at once; the account is the source of truth once loaded.

import { api, getAuthToken, type AccountUiState } from '../api';

// Bump the version when the tour's content changes, so everyone sees the new one once.
export const TOUR_KEY = 'router_onboarding_done_v5';
export const INSTALL_KEY = 'pwa_install_dismissed';
/** After closing the install prompt it stays away this long. */
export const INSTALL_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* storage may be blocked; the account still remembers */ }
}

export function tourDoneHere(): boolean {
  return !!read(TOUR_KEY);
}

export function installSnoozed(now = Date.now()): boolean {
  const ts = Number(read(INSTALL_KEY));
  return Number.isFinite(ts) && ts > 0 && now - ts < INSTALL_SNOOZE_MS;
}

const VISITS_KEY = 'router_visit_count';
const VISIT_COUNTED = 'router_visit_counted';

/** Visits on this device, counting the current one once per browser session. */
export function countVisit(): number {
  try {
    const prev = Number(localStorage.getItem(VISITS_KEY)) || 0;
    if (sessionStorage.getItem(VISIT_COUNTED)) return Math.max(prev, 1);
    sessionStorage.setItem(VISIT_COUNTED, '1');
    localStorage.setItem(VISITS_KEY, String(prev + 1));
    return prev + 1;
  } catch {
    return 1;
  }
}

function pushToAccount(patch: Partial<Record<keyof AccountUiState, string>>) {
  if (!getAuthToken()) return; // guests: this device only
  api.users.updateUiState(patch).catch(() => { /* best effort; the device copy still holds */ });
}

export function rememberTourDone(now = new Date()) {
  write(TOUR_KEY, 'true');
  pushToAccount({ tour_done_at: now.toISOString() });
}

export function rememberInstallDismissed(now = new Date()) {
  write(INSTALL_KEY, String(now.getTime()));
  pushToAccount({ install_dismissed_at: now.toISOString() });
}

/**
 * After sign-in: copy the account's answers to this device, and the device's answers to the
 * account (users who finished the tour before this was stored on the server).
 */
export async function syncAccountUiState(): Promise<void> {
  const server = await api.users.uiState();
  const patch: Partial<Record<keyof AccountUiState, string>> = {};

  if (server.tour_done_at) write(TOUR_KEY, 'true');
  else if (tourDoneHere()) patch.tour_done_at = new Date().toISOString();

  const serverInstall = server.install_dismissed_at ? Date.parse(server.install_dismissed_at) : 0;
  const localInstall = Number(read(INSTALL_KEY)) || 0;
  if (serverInstall > localInstall) write(INSTALL_KEY, String(serverInstall));
  else if (localInstall > serverInstall) patch.install_dismissed_at = new Date(localInstall).toISOString();

  if (Object.keys(patch).length) pushToAccount(patch);
}
