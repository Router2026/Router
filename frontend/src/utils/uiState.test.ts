import { describe, it, expect, vi, beforeEach } from 'vitest';

const uiState = vi.fn();
const updateUiState = vi.fn();
let token: string | null = 'jwt';
vi.mock('../api', () => ({
  api: { users: { uiState: () => uiState(), updateUiState: (p: unknown) => updateUiState(p) } },
  getAuthToken: () => token,
}));

import { INSTALL_KEY, INSTALL_SNOOZE_MS, TOUR_KEY, installSnoozed, rememberInstallDismissed, rememberTourDone, syncAccountUiState, tourDoneHere } from './uiState';

beforeEach(() => {
  localStorage.clear();
  uiState.mockReset();
  updateUiState.mockReset().mockResolvedValue({});
  token = 'jwt';
});

describe('uiState', () => {
  it('remembers the tour on the device and the account', () => {
    rememberTourDone(new Date('2026-12-06T10:00:00Z'));
    expect(tourDoneHere()).toBe(true);
    expect(updateUiState).toHaveBeenCalledWith({ tour_done_at: '2026-12-06T10:00:00.000Z' });
  });

  it('guests keep it on the device only', () => {
    token = null;
    rememberInstallDismissed();
    expect(installSnoozed()).toBe(true);
    expect(updateUiState).not.toHaveBeenCalled();
  });

  it('install prompt comes back after two weeks', () => {
    const t = Date.parse('2026-12-06T10:00:00Z');
    rememberInstallDismissed(new Date(t));
    expect(installSnoozed(t + INSTALL_SNOOZE_MS - 1)).toBe(true);
    expect(installSnoozed(t + INSTALL_SNOOZE_MS + 1)).toBe(false);
  });

  it('a new device takes the account answers (no tour after login)', async () => {
    uiState.mockResolvedValue({ tour_done_at: '2026-11-01T00:00:00.000Z', install_dismissed_at: '2026-12-01T00:00:00.000Z' });
    await syncAccountUiState();
    expect(tourDoneHere()).toBe(true);
    expect(localStorage.getItem(INSTALL_KEY)).toBe(String(Date.parse('2026-12-01T00:00:00.000Z')));
    expect(updateUiState).not.toHaveBeenCalled();
  });

  it('copies what this device already knows to the account', async () => {
    localStorage.setItem(TOUR_KEY, 'true');
    uiState.mockResolvedValue({});
    await syncAccountUiState();
    expect(updateUiState).toHaveBeenCalledWith(expect.objectContaining({ tour_done_at: expect.any(String) }));
  });
});
