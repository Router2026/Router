import { describe, expect, it } from 'vitest';
import { isGeneratedDescription } from './generatedDescription';

describe('isGeneratedDescription', () => {
  it('matches the import template with any of its flag sentences', () => {
    expect(isGeneratedDescription('אתר גיאולוגי באזור נגב.')).toBe(true);
    expect(isGeneratedDescription('מעיין באזור גליל מערבי. יש במקום מים.')).toBe(true);
    expect(isGeneratedDescription('שמורת טבע באזור כרמל. רמת קושי מאתגרת. יש במקום מים וצל. נגיש.')).toBe(true);
  });
  it('leaves real descriptions alone', () => {
    expect(isGeneratedDescription('הר חבקוק הוא הר בגליל התחתון המזרחי.')).toBe(false);
    expect(isGeneratedDescription('מעיין באזור גליל מערבי. יש במקום מים. בריכה קטנה בצל עצי תאנה.')).toBe(false);
    expect(isGeneratedDescription('')).toBe(false);
    expect(isGeneratedDescription(null)).toBe(false);
  });
});
