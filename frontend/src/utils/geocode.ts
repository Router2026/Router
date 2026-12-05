// Turning what a person types into a point: coordinates, a Google Maps link, or a place name.
// Place names go to OpenStreetMap's Nominatim. Its usage policy allows ~1 request a second and no
// search-as-you-type, so call searchPlaces on submit only.

import type { LatLng } from './types';

/** "31.77, 35.21", or a Google Maps link with coordinates in it. */
export function parseCoordinates(raw: string): LatLng | null {
  const s = raw.trim();

  const plain = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(s);
  if (plain) {
    const lat = Number.parseFloat(plain[1]);
    const lng = Number.parseFloat(plain[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return { lat, lng };
  }

  const atSign = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s);
  if (atSign) return { lat: Number.parseFloat(atSign[1]), lng: Number.parseFloat(atSign[2]) };

  const qParam = /[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s);
  if (qParam) return { lat: Number.parseFloat(qParam[1]), lng: Number.parseFloat(qParam[2]) };

  const place = /\/place\/[^/]+\/(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s);
  if (place) return { lat: Number.parseFloat(place[1]), lng: Number.parseFloat(place[2]) };

  return null;
}

export interface PlaceMatch extends LatLng {
  /** Short name: the place itself (e.g. "מצפה רמון"). */
  name: string;
  /** The rest of the address, for telling similar names apart. */
  detail: string;
}

/** Up to 5 matches in Israel. Empty on no match or a network error. */
interface NominatimRow {
  lat: string; lon: string; display_name: string; name?: string;
  address?: { road?: string; house_number?: string; city?: string; town?: string; village?: string };
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceMatch[]> {
  // Nominatim finds "הרצל 1, תל אביב" but not "רחוב הרצל 1, תל אביב": drop the "street" word.
  const q = query.trim().replaceAll(/(^|[\s,])(רחוב|רח['׳]?)\s+/g, '$1').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    q, format: 'json', limit: '5', countrycodes: 'il', addressdetails: '1', 'accept-language': 'he,en',
  });
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal });
    if (!res.ok) return [];
    const rows = (await res.json()) as NominatimRow[];
    const seen = new Set<string>();
    return rows.map(r => {
      const parts = r.display_name.split(',').map(p => p.trim());
      const a = r.address ?? {};
      const town = a.city || a.town || a.village;
      // An address's display name starts with the house number: call it "הרצל 1, תל אביב" instead.
      const name = a.road && !r.name
        ? [[a.road, a.house_number].filter(Boolean).join(' '), town].filter(Boolean).join(', ')
        : r.name || parts[0];
      return {
        lat: Number.parseFloat(r.lat),
        lng: Number.parseFloat(r.lon),
        name,
        detail: parts.filter(p => !name.includes(p) && p !== a.house_number && p !== 'ישראל' && !/^\d{5,7}$/.test(p)).slice(0, 3).join(', '),
      };
    }).filter(m => {
      // A town often comes back twice (as a point and as its boundary) with the same address.
      const key = `${m.name}|${m.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  } catch {
    return [];
  }
}
