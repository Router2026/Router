// Reading a place out of a Google Maps link, without any network call.
//
// Formats seen in the wild:
//   google.com/maps/place/<Name>/@31.7,35.2,15z/data=...!3d31.71!4d35.22...   name + pin
//   google.com/maps/search/<query>/@31.7,35.2,15z                              query + map centre
//   google.com/maps?q=<Name or lat,lng>&ftid=0x...                             (short links often land here)
//   google.com/maps/search/?api=1&query=<Name or lat,lng>&query_place_id=ChIJ...
//   maps.app.goo.gl/<id>, goo.gl/maps/<id>                                     need expanding (expand.ts)
// "@lat,lng" is where the map was looking, not the place: "!3d…!4d…" is the pin and wins.

export interface ParsedMapsLink {
  /** Place name from the link, if it carries one (not coordinates). */
  name: string | null;
  /** Coordinates of the place's pin, or of the map view as a last resort. */
  lat: number | null;
  lng: number | null;
  /** True when lat/lng are the pin itself, false when only the map centre was found. */
  exact: boolean;
  /** Google place id (ChIJ…), when the link names one. */
  placeId: string | null;
}

const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "g.co"]);
/** An explicit list, not a pattern: the server follows redirects to these (see expand.ts). */
const MAPS_HOSTS = new Set([
  "google.com", "www.google.com", "maps.google.com",
  "google.co.il", "www.google.co.il", "maps.google.co.il",
]);

/** Google hosts a maps link may live on. */
export function isGoogleMapsHost(host: string): boolean {
  const h = host.toLowerCase();
  return SHORT_HOSTS.has(h) || MAPS_HOSTS.has(h);
}

export function isShortLink(url: URL): boolean {
  return SHORT_HOSTS.has(url.hostname.toLowerCase());
}

/**
 * The first http(s) URL in pasted text. Sharing from the Google Maps app pastes
 * "<Place name>\nhttps://maps.app.goo.gl/…": the text before the link is returned as a name hint.
 */
export function extractUrl(text: string): { url: string; hint: string | null } | null {
  const m = /https?:\/\/\S+/i.exec(text);
  if (!m) return null;
  const hint = text.slice(0, m.index).replaceAll(/\s+/g, " ").trim();
  return { url: m[0].replace(/[)\].,;]+$/, ""), hint: hint || null };
}

function inRange(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

const COORDS = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/** "31.7,35.2" → point; anything else is a name (or null when empty). */
function coordsOrName(value: string | null): { lat: number; lng: number } | string | null {
  if (!value) return null;
  const m = COORDS.exec(value);
  if (m) {
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    return inRange(lat, lng) ? { lat, lng } : null;
  }
  // Google wraps names in invisible direction marks (U+202A–202E, U+200E/F, U+2066–2069).
  const name = value.replaceAll("+", " ").replaceAll(/[‎‏‪-‮⁦-⁩]/g, "").replaceAll(/\s+/g, " ").trim();
  return name || null;
}

function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s.replaceAll("+", " "));
  } catch {
    return s.replaceAll("+", " ");
  }
}

/** Parse a full (already expanded) Google Maps URL. Null when it is not a Google Maps link. */
export function parseMapsUrl(raw: string): ParsedMapsLink | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !isGoogleMapsHost(url.hostname)) return null;

  const out: ParsedMapsLink = { name: null, lat: null, lng: null, exact: false, placeId: null };
  const full = decodeSegment(url.pathname) + url.search;

  // The pin: !3d<lat>!4d<lng> (the last pair, when a link lists several).
  const pins = [...full.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)];
  const pin = pins.at(-1);
  if (pin && inRange(Number(pin[1]), Number(pin[2]))) {
    out.lat = Number(pin[1]);
    out.lng = Number(pin[2]);
    out.exact = true;
  }

  // /maps/place/<Name>/… and /maps/search/<query>/…
  const seg = /\/maps\/(?:place|search)\/([^/@]+)/.exec(url.pathname);
  // /maps/dir/<origin>/<destination>/data=…: directions; the place is the last stop.
  const dir = /\/maps\/dir\/(.+)/.exec(url.pathname);
  const stop = seg?.[1] ?? dir?.[1].split("/").filter(p => p && !p.startsWith("@") && !p.startsWith("data=")).at(-1);
  if (stop) {
    const v = coordsOrName(decodeSegment(stop));
    if (typeof v === "string") out.name = v;
    else if (v && !out.exact) Object.assign(out, v, { exact: true });
  }

  // ?q= / ?query= / ?ll= / ?destination=
  for (const key of ["q", "query", "destination", "ll"]) {
    const v = coordsOrName(url.searchParams.get(key));
    if (typeof v === "string") {
      out.name ??= v;
    } else if (v && !out.exact) {
      Object.assign(out, v, { exact: key !== "ll" });
    }
  }

  const placeId = url.searchParams.get("query_place_id") ?? url.searchParams.get("place_id");
  if (placeId && /^[\w-]{10,}$/.test(placeId)) out.placeId = placeId;

  // @lat,lng,zoom: only the map view, used when nothing better was found.
  if (out.lat == null) {
    const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.pathname);
    if (at && inRange(Number(at[1]), Number(at[2]))) {
      out.lat = Number(at[1]);
      out.lng = Number(at[2]);
    }
  }

  // A "name" that is an address line ("Unnamed Road", plus codes) is not useful.
  if (out.name && /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/i.test(out.name)) {
    out.name = out.name.replace(/^\S+\s*,?\s*/, "").trim() || null;
  }

  return out;
}
