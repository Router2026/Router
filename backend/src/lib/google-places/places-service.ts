// Google Places API (New) client — server only; the key never reaches the browser.
//
// Billing note: a Place Details call is billed at the highest tier among the fields asked for
// (rating / userRatingCount / opening hours are the top tier), and every photo media call is
// billed on its own. So the field mask is built from what the admin asked to refresh, and
// photos are only requested for places that have none.

const BASE = "https://places.googleapis.com/v1";

/** What an admin refresh can update. */
export type RefreshPart = "rating" | "details" | "photos";
export const REFRESH_PARTS: readonly RefreshPart[] = ["rating", "details", "photos"];

/** A text-search hit further than this from our coordinates is treated as a different place. */
export const MAX_MATCH_DISTANCE_M = 3000;

export class PlacesApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "PlacesApiError";
  }
}

export interface PlacePhotoRef {
  name: string;
  credit: string | null;
}

export interface PlaceDetails {
  placeId: string;
  location: { latitude: number; longitude: number } | null;
  rating: number | null;
  ratingCount: number | null;
  mapsUri: string | null;
  website: string | null;
  phone: string | null;
  openingHours: unknown;
  photos: PlacePhotoRef[];
}

function apiKey(): string {
  const key = process.env.GOOGLE_PLACES_API_KEY ?? "";
  if (!key) throw new PlacesApiError(500, "GOOGLE_PLACES_API_KEY is not set");
  return key;
}

export function isPlacesConfigured(): boolean {
  return Boolean(process.env.GOOGLE_PLACES_API_KEY);
}

/** Field mask for Place Details: only the fields the requested parts need. */
export function buildDetailsFieldMask(parts: readonly RefreshPart[], withPhotos: boolean): string {
  // location is checked against our coordinates: many stored ids are wrong matches
  const fields = new Set<string>(["id", "location", "googleMapsUri"]);
  if (parts.includes("rating")) {
    fields.add("rating");
    fields.add("userRatingCount");
  }
  if (parts.includes("details")) {
    fields.add("websiteUri");
    fields.add("nationalPhoneNumber");
    fields.add("regularOpeningHours");
  }
  if (withPhotos) fields.add("photos");
  return [...fields].join(",");
}

/** Great-circle distance in metres. */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function readError(res: Response): Promise<string> {
  const body = await res.json().catch(() => null) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `HTTP ${res.status}`;
}

/**
 * Find the Google place for one of our locations by name near its coordinates.
 * Returns null when there is no hit, or the hit is more than MAX_MATCH_DISTANCE_M away
 * (a far hit is usually a different place with a similar name).
 */
export async function searchPlaceId(
  name: string,
  latitude: number,
  longitude: number,
): Promise<string | null> {
  const res = await fetch(`${BASE}/places:searchText`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey(),
      "X-Goog-FieldMask": "places.id,places.location",
    },
    body: JSON.stringify({
      textQuery: name,
      locationBias: { circle: { center: { latitude, longitude }, radius: MAX_MATCH_DISTANCE_M } },
      maxResultCount: 1,
      languageCode: "he",
    }),
  });
  if (!res.ok) throw new PlacesApiError(res.status, await readError(res));

  const data = await res.json() as {
    places?: Array<{ id: string; location?: { latitude: number; longitude: number } }>;
  };
  const place = data.places?.[0];
  if (!place?.location) return null;
  const d = distanceMeters(latitude, longitude, place.location.latitude, place.location.longitude);
  return d <= MAX_MATCH_DISTANCE_M ? place.id : null;
}

/** Place Details for a known place id. Returns null when Google no longer knows the id. */
export async function getPlaceDetails(
  placeId: string,
  parts: readonly RefreshPart[],
  withPhotos: boolean,
): Promise<PlaceDetails | null> {
  const res = await fetch(`${BASE}/places/${encodeURIComponent(placeId)}?languageCode=he`, {
    headers: {
      "X-Goog-Api-Key": apiKey(),
      "X-Goog-FieldMask": buildDetailsFieldMask(parts, withPhotos),
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new PlacesApiError(res.status, await readError(res));

  const p = await res.json() as {
    id: string;
    location?: { latitude: number; longitude: number };
    rating?: number;
    userRatingCount?: number;
    googleMapsUri?: string;
    websiteUri?: string;
    nationalPhoneNumber?: string;
    regularOpeningHours?: unknown;
    photos?: Array<{ name: string; authorAttributions?: Array<{ displayName?: string }> }>;
  };

  return {
    placeId: p.id,
    location: p.location ?? null,
    rating: typeof p.rating === "number" && p.rating >= 1 && p.rating <= 5 ? p.rating : null,
    ratingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    mapsUri: p.googleMapsUri ?? null,
    website: p.websiteUri ?? null,
    phone: p.nationalPhoneNumber ?? null,
    openingHours: p.regularOpeningHours ?? null,
    photos: (p.photos ?? []).map(ph => ({
      name: ph.name,
      credit: ph.authorAttributions?.[0]?.displayName ?? null,
    })),
  };
}

/** Resolve photo references to image URLs (one billed media call each). The key is not in the URL. */
export async function getPhotoUrls(photos: readonly PlacePhotoRef[], max = 5): Promise<string[]> {
  const key = apiKey();
  const urls = await Promise.all(photos.slice(0, max).map(async ph => {
    const res = await fetch(`${BASE}/${ph.name}/media?maxWidthPx=1200&skipHttpRedirect=true&key=${key}`);
    if (!res.ok) return "";
    const data = await res.json() as { photoUri?: string };
    return data.photoUri ?? "";
  }));
  return urls.filter(Boolean);
}

/** A place as the "add a place" form needs it: its name and where it is. */
export interface PlaceBasics {
  placeId: string;
  name: string;
  latitude: number;
  longitude: number;
  address: string | null;
}

const BASICS_FIELDS = ["id", "displayName", "location", "formattedAddress"];

interface RawBasics {
  id: string;
  displayName?: { text?: string };
  location?: { latitude: number; longitude: number };
  formattedAddress?: string;
}

function toBasics(p: RawBasics | undefined): PlaceBasics | null {
  const name = p?.displayName?.text?.trim();
  if (!p || !name || !p.location) return null;
  return {
    placeId: p.id,
    name,
    latitude: p.location.latitude,
    longitude: p.location.longitude,
    address: p.formattedAddress ?? null,
  };
}

/**
 * Best Google match for a free-text query, in Hebrew. With `near`, results are biased to
 * (not limited to) a circle around that point. Null when Google finds nothing.
 */
export async function findPlaceByText(
  query: string,
  near?: { latitude: number; longitude: number; radiusM?: number },
): Promise<PlaceBasics | null> {
  const res = await fetch(`${BASE}/places:searchText`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey(),
      "X-Goog-FieldMask": BASICS_FIELDS.map(f => `places.${f}`).join(","),
    },
    body: JSON.stringify({
      textQuery: query,
      maxResultCount: 1,
      languageCode: "he",
      regionCode: "IL",
      ...(near && {
        locationBias: {
          circle: { center: { latitude: near.latitude, longitude: near.longitude }, radius: near.radiusM ?? 2000 },
        },
      }),
    }),
  });
  if (!res.ok) throw new PlacesApiError(res.status, await readError(res));
  const data = await res.json() as { places?: RawBasics[] };
  return toBasics(data.places?.[0]);
}

/** Name and location of a known place id, in Hebrew. Null when Google no longer knows it. */
export async function getPlaceBasics(placeId: string): Promise<PlaceBasics | null> {
  const res = await fetch(`${BASE}/places/${encodeURIComponent(placeId)}?languageCode=he&regionCode=IL`, {
    headers: { "X-Goog-Api-Key": apiKey(), "X-Goog-FieldMask": BASICS_FIELDS.join(",") },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new PlacesApiError(res.status, await readError(res));
  return toBasics(await res.json() as RawBasics);
}
