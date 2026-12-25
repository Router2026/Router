import { describe, it, expect, beforeEach } from 'vitest';
import { ApiError } from '../api';
import { defaultTripSchedule, describeRouteError, isAbortError, saveDraft, takeDraft, DRAFT_KEY, type PlannerDraft } from './aiRoutePlanner';

describe('describeRouteError', () => {
  it('maps 401 to an auth error', () => {
    expect(describeRouteError(new ApiError('x', 'AUTH_REQUIRED', 401))).toMatchObject({ kind: 'auth', canRetry: false });
  });

  it('maps 429 and shows the wait time from Retry-After', () => {
    const daily = describeRouteError(new ApiError('ניצלת את 3 התכנונים של היום. אפשר לתכנן שוב מחר', 'DAILY_QUOTA', 429, 30_000));
    expect(daily).toMatchObject({ kind: 'rate_limit', canRetry: false });
    expect(daily.message).toContain('מחר');
    const info = describeRouteError(new ApiError('x', 'RATE_LIMITED', 429, 600));
    expect(info.kind).toBe('rate_limit');
    expect(info.message).toContain('10 דקות');
    expect(describeRouteError(new ApiError('x', 'RATE_LIMITED', 429, 30)).message).toContain('דקה');
    expect(describeRouteError(new ApiError('x', 'RATE_LIMITED', 429)).message).toContain('מאוחר יותר');
  });

  it('maps NO_LOCATIONS to a suggestion to change region', () => {
    expect(describeRouteError(new ApiError('x', 'NO_LOCATIONS', 404)).kind).toBe('no_locations');
    // Errors sent on the progress stream arrive with status 500.
    expect(describeRouteError(new ApiError('x', 'NO_LOCATIONS', 500)).kind).toBe('no_locations');
  });

  it('shows the weather message when no place is safe on that day', () => {
    const info = describeRouteError(new ApiError('בתאריך הזה מזג האוויר לא מאפשר...', 'WEATHER_BLOCKED', 500));
    expect(info).toMatchObject({ kind: 'weather', canRetry: false, message: 'בתאריך הזה מזג האוויר לא מאפשר...' });
  });

  it('shows the backend Hebrew message for 400', () => {
    expect(describeRouteError(new ApiError('האזור שנבחר לא נמצא', 'UNKNOWN_REGION', 400)).message).toBe('האזור שנבחר לא נמצא');
  });

  it('never shows raw server details for 500 and allows retry', () => {
    const info = describeRouteError(new ApiError('stack trace...', 'GENERATION_ERROR', 500));
    expect(info).toMatchObject({ kind: 'server', canRetry: true });
    expect(info.message).not.toContain('stack');
  });

  it('maps fetch TypeErrors to a network error', () => {
    expect(describeRouteError(new TypeError('Failed to fetch'))).toMatchObject({ kind: 'network', canRetry: true });
  });
});

describe('isAbortError', () => {
  it('detects aborts', () => {
    expect(isAbortError(new DOMException('aborted', 'AbortError'))).toBe(true);
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(isAbortError(new Error('x'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});

describe('draft persistence', () => {
  const draft: PlannerDraft = {
    step: 4, region: 'golan', groupType: 'family', styles: ['water'], startTime: '08:00', endTime: '15:00', date: '2026-12-30',
    start: { lat: 32.8, lng: 35.1, label: 'קריית אתא' }, end: 'start', stopsMin: 4, stopsMax: 4,
    pins: [{ key: 'p1', locationId: null, name: 'יקב', lat: 33.1, lng: 35.7, start: '12:00', minutes: 60 }],
  };

  beforeEach(() => sessionStorage.clear());

  it('round-trips and is consumed once', () => {
    saveDraft(draft, sessionStorage);
    expect(takeDraft(sessionStorage)).toEqual(draft);
    expect(takeDraft(sessionStorage)).toBeNull();
  });

  it('ignores stale drafts', () => {
    saveDraft(draft, sessionStorage);
    expect(takeDraft(sessionStorage, Date.now() + 31 * 60 * 1000)).toBeNull();
  });

  it('ignores malformed drafts and clamps the step', () => {
    sessionStorage.setItem(DRAFT_KEY, '{not json');
    expect(takeDraft(sessionStorage)).toBeNull();
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), region: 'x' }));
    expect(takeDraft(sessionStorage)).toBeNull();
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, step: 99, styles: ['water', 5], savedAt: Date.now() }));
    expect(takeDraft(sessionStorage)).toMatchObject({ step: 4, styles: ['water'] });
  });

  it('does not throw when storage is unavailable', () => {
    expect(() => saveDraft(draft, null)).not.toThrow();
    expect(takeDraft(null)).toBeNull();
  });
});

describe('defaultTripSchedule', () => {
  // 2026-12-06 in Israel (UTC+2 in winter)
  const at = (hhmm: string) => new Date(`2026-12-06T${hhmm}:00+02:00`);

  it('keeps 09:00 in the morning', () => {
    expect(defaultTripSchedule(at('07:30'))).toEqual({ date: '', startTime: '09:00', endTime: '16:00' });
  });

  it('starts at the next quarter hour once 09:00 passed', () => {
    expect(defaultTripSchedule(at('10:52'))).toEqual({ date: '', startTime: '11:00', endTime: '16:00' });
  });

  it('suggests tomorrow in the evening (the 20:09 case)', () => {
    expect(defaultTripSchedule(at('20:09'))).toEqual({ date: '2026-12-07', startTime: '09:00', endTime: '16:00' });
  });
});
