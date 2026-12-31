// Which ratings a place has — see components/RatingBadges (Google and Router users, shown apart).

/**
 * PRODUCT DECISION (Dec 2026): too few Router users rate places yet, so only Google's rating is
 * shown. Users can still rate (the data keeps building); turn this on to show their average again.
 * The backend has the same switch for sorting: SHOW_ROUTER_RATING in lib/locations/location-service.
 */
export const SHOW_ROUTER_RATING = false;

export interface RatingSource {
  google_rating?: number | null;
  google_rating_count?: number | null;
  google_maps_uri?: string;
  user_rating?: number | null;
  user_rating_count?: number;
}

/**
 * Fewer ratings than this say little about a place: most of the "5.0" places had one to four. Their
 * rating isn't shown. The backend sorts by the same rule: MIN_RATINGS in lib/locations/location-service.
 */
export const MIN_RATINGS = 5;

export const hasGoogle = (p: RatingSource) => typeof p.google_rating === 'number' && p.google_rating > 0 && (p.google_rating_count ?? 0) >= MIN_RATINGS;
export const hasUsers = (p: RatingSource) => SHOW_ROUTER_RATING && typeof p.user_rating === 'number' && (p.user_rating_count ?? 0) > 0;
export const hasAnyRating = (p: RatingSource) => hasGoogle(p) || hasUsers(p);

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

/** Rating fields from a raw API / DB row (numerics may arrive as strings; DB rows use user_rating_avg). */
export function ratingFromRow(r: Record<string, unknown>): RatingSource {
  return {
    google_rating: num(r.google_rating),
    google_rating_count: num(r.google_rating_count),
    google_maps_uri: typeof r.google_maps_uri === 'string' ? r.google_maps_uri : undefined,
    user_rating: num(r.user_rating ?? r.user_rating_avg),
    user_rating_count: num(r.user_rating_count) ?? 0,
  };
}

/** One short line for plain-text lists: Google first, else Router users. */
export function ratingText(p: RatingSource): string | null {
  if (hasGoogle(p)) return `★ ${p.google_rating!.toFixed(1)} Google`;
  if (hasUsers(p)) return `★ ${p.user_rating!.toFixed(1)} Router`;
  return null;
}
