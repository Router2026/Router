import { beforeEach, describe, expect, it } from 'vitest';
import { buildRequest, checkRequest, cleanAnswers, cleanStep, emptyAnswers, readWizard, writeWizard, WIZARD_KEY, type Pin, type WizardAnswers } from './tripWizard';

const winery: Pin = { key: 'p1', locationId: null, name: 'יקב', lat: 33.1, lng: 35.7, start: '12:00', minutes: 60 };
const answers: WizardAnswers = {
  ...emptyAnswers({ date: '2026-12-30', startTime: '08:00', endTime: '18:00' }),
  region: 'golan', groupType: 'couple', styles: ['nature'], start: { lat: 32.81, lng: 35.11, label: 'קריית אתא' },
  stopsMin: 4, stopsMax: 4, pins: [winery],
};

describe('the kept draft', () => {
  beforeEach(() => localStorage.clear());

  it('brings back every answer, with pins, start and count', () => {
    writeWizard({ ...answers, step: 4 });
    expect(readWizard()).toEqual({ ...answers, step: 4 });
  });

  it('is forgotten after a day', () => {
    writeWizard({ ...answers, step: 4 });
    expect(readWizard(Date.now() + 25 * 3600_000)).toBeNull();
  });

  it('reads a draft from the previous form at the same question', () => {
    localStorage.setItem(WIZARD_KEY, JSON.stringify({
      step: 3, region: 'golan', groupType: 'solo', styles: ['photo'], startTime: '10:00', endTime: '17:00', stops: '7', date: '', savedAt: Date.now(),
    }));
    expect(readWizard()).toMatchObject({ step: 4, styles: ['nature'], startTime: '10:00', stopsMin: 5, stopsMax: 7, start: null, end: 'start', pins: [] });
    expect(cleanStep({ step: 1, stops: '5' })).toBe(2);
  });

  it('drops malformed parts and keeps the rest', () => {
    const c = cleanAnswers({
      ...answers, startTime: '99:00', stopsMin: 6, stopsMax: 3, start: { lat: 48, lng: 2, label: 'פריז' },
      pins: [winery, { ...winery, minutes: 5 }, { ...winery, start: 'noon' }, null],
    });
    expect(c).toMatchObject({ region: 'golan', startTime: '09:00', stopsMin: 3, stopsMax: 5, start: null, pins: [winery] });
    expect(cleanAnswers('x')).toBeNull();
  });
});

describe('the request', () => {
  it('carries the hard rules', () => {
    expect(buildRequest(answers, 'רמת הגולן')).toMatchObject({
      region: 'רמת הגולן', styles: ['nature', 'photo'], userLocation: { lat: 32.81, lng: 35.11 }, startLabel: 'קריית אתא', endPoint: 'start',
      stopsRange: { min: 4, max: 4 }, pinned: [winery],
    });
  });

  it('has no return without a start point, and keeps a chosen end', () => {
    expect(buildRequest({ ...answers, start: null }, 'x')).toMatchObject({ endPoint: null, userLocation: null, startLabel: null });
    expect(buildRequest({ ...answers, end: 'last' }, 'x').endPoint).toBeNull();
    const end = { lat: 32.7, lng: 35.5, label: 'טבריה' };
    expect(buildRequest({ ...answers, start: null, end }, 'x').endPoint).toEqual(end);
  });

  it('is checked before the group is chosen, but not without a region or a real day', () => {
    expect(checkRequest({ ...answers, groupType: '' }, 'רמת הגולן')?.groupType).toBe('couple');
    expect(checkRequest(answers, '')).toBeNull();
    expect(checkRequest({ ...answers, endTime: '08:30' }, 'רמת הגולן')).toBeNull();
  });
});
