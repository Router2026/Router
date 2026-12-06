// Pasted Google Maps link (or share text) → name, location and "already exists?" for a new place.
//
// Google Places is called only when the link itself is not enough, so most full links cost
// nothing:
//   place id in the link                     → Place Details (name + pin)
//   name, but no pin                         → Text Search for the name (biased to the map view)
//   pin + a non-Hebrew name                  → Text Search near the pin, for the Hebrew name
//   pin + Hebrew name                        → no call
//   coordinates only                         → no call; the name stays empty
//   plain name, no link                      → Text Search (when the free OSM search failed)

import { expandMapsLink, LinkExpandError } from "./expand";
import { extractUrl, parseMapsUrl } from "./parse";
import { findExistingPlaces, type ExistingPlace } from "./duplicates";
import {
  findPlaceByText,
  getPlaceBasics,
  isPlacesConfigured,
  type PlaceBasics,
} from "@/lib/google-places/places-service";

export interface ResolvedPlace {
  name: string | null;
  latitude: number;
  longitude: number;
  /** False when only the map's centre was in the link: the user should check the pin. */
  exact: boolean;
  address: string | null;
  googlePlaceId: string | null;
  existing: ExistingPlace[];
}

export type ResolveFailure =
  | "not_a_link"        // no URL in the text, and no Google to search the name with
  | "not_found"         // a plain name that Google did not find
  | "search_unavailable" // Google failed (quota, outage, bad key)
  | "not_google_maps"   // a URL, but not a Google Maps one
  | "link_unreachable"  // short link did not expand
  | "no_location";      // understood the link, but no place in it (and Google did not find one)

export class ResolveError extends Error {
  constructor(public code: ResolveFailure, message: string) {
    super(message);
    this.name = "ResolveError";
  }
}

const HEBREW = /[א-ת]/;

/** Google lookups for the form: injectable for tests. */
export interface PlacesLookup {
  configured: () => boolean;
  byText: typeof findPlaceByText;
  byId: typeof getPlaceBasics;
}

const googleLookup: PlacesLookup = {
  configured: isPlacesConfigured,
  byText: findPlaceByText,
  byId: getPlaceBasics,
};

export interface ResolveDeps {
  expand?: (url: string) => Promise<string>;
  places?: PlacesLookup;
  existing?: typeof findExistingPlaces;
}

export async function resolvePlaceLink(text: string, deps: ResolveDeps = {}): Promise<ResolvedPlace> {
  const expand = deps.expand ?? ((u: string) => expandMapsLink(u));
  const places = deps.places ?? googleLookup;
  const existing = deps.existing ?? findExistingPlaces;

  const found = extractUrl(text);
  if (!found) return resolveByName(text, places, existing);

  let fullUrl: string;
  try {
    fullUrl = await expand(found.url);
  } catch (err) {
    if (err instanceof LinkExpandError && err.code === "invalid") {
      throw new ResolveError("not_google_maps", err.message);
    }
    throw new ResolveError("link_unreachable", err instanceof Error ? err.message : "expand failed");
  }

  const parsed = parseMapsUrl(fullUrl);
  if (!parsed) throw new ResolveError("not_google_maps", "not a Google Maps link");

  // The share text's own line ("נחל קישון\nhttps://…") is the best name when the URL has none.
  let name = parsed.name ?? found.hint;
  let lat = parsed.lat;
  let lng = parsed.lng;
  let exact = parsed.exact;
  let address: string | null = null;
  let placeId = parsed.placeId;

  let google: PlaceBasics | null = null;
  if (places.configured()) {
    try {
      if (placeId) {
        google = await places.byId(placeId);
      } else if (name && (!exact || !HEBREW.test(name))) {
        const near = lat != null && lng != null ? { latitude: lat, longitude: lng, radiusM: exact ? 500 : 5000 } : undefined;
        google = await places.byText(name, near);
      }
    } catch (err) {
      // Quota or outage: carry on with what the link itself gave.
      console.warn("[place-link] Google Places lookup failed", err);
    }
  }

  if (google) {
    // A Hebrew name from the link is what the user saw: keep it. Google's fills a missing or foreign one.
    if (!name || !HEBREW.test(name)) name = google.name;
    if (!exact) {
      lat = google.latitude;
      lng = google.longitude;
      exact = true;
    }
    address = google.address;
    placeId = google.placeId;
  }

  if (lat == null || lng == null) {
    throw new ResolveError("no_location", "no location in the link");
  }

  const point = { latitude: lat, longitude: lng };
  return {
    name: name?.slice(0, 120) ?? null,
    latitude: lat,
    longitude: lng,
    exact,
    address,
    googlePlaceId: placeId,
    existing: await existing(point, name, placeId),
  };
}

/** A plain place name (no link): Google's best match in Israel. */
async function resolveByName(
  text: string,
  places: PlacesLookup,
  existing: typeof findExistingPlaces,
): Promise<ResolvedPlace> {
  const query = text.replaceAll(/\s+/g, " ").trim().slice(0, 200);
  const coords = /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(query);
  if (coords && Math.abs(Number(coords[1])) <= 90 && Math.abs(Number(coords[2])) <= 180) {
    const point = { latitude: Number(coords[1]), longitude: Number(coords[2]) };
    return { name: null, ...point, exact: true, address: null, googlePlaceId: null, existing: await existing(point, null, null) };
  }
  if (!query || !places.configured()) throw new ResolveError("not_a_link", "no link in the text");
  let google: PlaceBasics | null;
  try {
    google = await places.byText(query);
  } catch (err) {
    console.warn("[place-link] Google Places name search failed", err);
    throw new ResolveError("search_unavailable", "Google search failed");
  }
  if (!google) throw new ResolveError("not_found", "Google did not find the name");
  return {
    name: google.name.slice(0, 120),
    latitude: google.latitude,
    longitude: google.longitude,
    exact: true,
    address: google.address,
    googlePlaceId: google.placeId,
    existing: await existing({ latitude: google.latitude, longitude: google.longitude }, google.name, google.placeId),
  };
}
