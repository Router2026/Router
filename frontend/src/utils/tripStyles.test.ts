import { expect, it } from 'vitest';
import { TRIP_STYLES, joinStyles, splitStyles, toggleStyle } from './tripStyles';

it('keeps between one and three styles, sunset among them', () => {
  expect(TRIP_STYLES).toContain('שקיעה');
  const three = ['מים', 'שקיעה', 'נוף'].reduce(toggleStyle, ['טבע']);
  expect(three).toEqual(['טבע', 'מים', 'שקיעה']);
  expect(toggleStyle(three, 'טבע')).toEqual(['מים', 'שקיעה']);
  expect(toggleStyle(['מים'], 'מים')).toEqual(['מים']);
  expect(splitStyles(joinStyles(three))).toEqual(three);
  expect(splitStyles(null)).toEqual([]);
});
