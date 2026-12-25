import { describe, expect, it } from 'vitest';
import { stayText, stepStay } from './stayText';

describe('stayText', () => {
  it.each([
    [10, '10 דק׳'], [15, 'רבע שעה'], [30, 'חצי שעה'], [45, 'שלושת רבעי שעה'], [60, 'שעה'], [75, 'שעה ורבע'], [90, 'שעה וחצי'],
    [105, 'שעה ו-45 דק׳'], [120, 'שעתיים'], [150, 'שעתיים וחצי'], [180, '3 שעות'], [200, '3 שעות ו-20 דק׳'],
  ])('%i minutes', (minutes, text) => { expect(stayText(minutes)).toBe(text); });
});

describe('stepStay', () => {
  it('moves by quarters, from any length, inside the limits', () => {
    expect(stepStay(60, 1, 10, 480)).toBe(75);
    expect(stepStay(50, 1, 10, 480)).toBe(60);
    expect(stepStay(50, -1, 10, 480)).toBe(45);
    expect(stepStay(15, -1, 10, 480)).toBe(10);
    expect(stepStay(480, 1, 10, 480)).toBe(480);
  });
});
