// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./RouteMap', () => ({ default: () => null }));

import type { POI } from '../api';
import { buildSchedule } from '../utils/routeSchedule';
import RouteReview from './RouteReview';

afterEach(cleanup);

const poi = (id: string, latitude: number) => ({ id, name: `p${id}`, category: 'נחל', latitude, longitude: 35.6, duration_minutes: 60 }) as POI;
const start = { lat: 32.9, lng: 35.6 };

it('says one departure time everywhere, whatever the user picked', () => {
  const schedule = buildSchedule([poi('1', 33), poi('2', 33.1)], null, start, '11:30');
  const none = () => {};
  render(<RouteReview schedule={schedule} start={start} description="" onDescription={none} why={null} warnings={[]} safetyFooter={null} distanceKm={20}
    routeName="x" onRouteName={none} details={{ tripType: 'זוג', tripStyles: ['טבע'], tripDifficulty: 'בינוני' }} onDetails={none}
    startTimeEdit={{ value: '11:30', onChange: none }} saving={false} onSave={none} onPublish={none} />);
  expect(screen.getByText(`11:30–${schedule.endTime}`)).toBeTruthy();
  expect(screen.getByText('11:30')).toBeTruthy();
  expect(screen.getByText(/יציאה ב-11:30/)).toBeTruthy();
  expect(document.body.textContent).not.toContain('09:00');
  expect(screen.getByText(`11:45–12:45`)).toBeTruthy(); // 15 minutes' drive to the first stop
});
