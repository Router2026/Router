import { expect, it } from 'vitest';
import { hasAnyRating, ratingText } from './ratings';

it('shows a rating only when enough people gave it', () => {
  expect(ratingText({ google_rating: 5, google_rating_count: 2 })).toBeNull();
  expect(ratingText({ google_rating: 5, google_rating_count: null })).toBeNull();
  expect(ratingText({ google_rating: 5, google_rating_count: 5 })).toBe('★ 5.0 Google');
  expect(hasAnyRating({ google_rating: null, google_rating_count: 0 })).toBe(false);
});
