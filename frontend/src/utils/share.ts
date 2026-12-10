// Share messages and links for routes and places: the WhatsApp text, the link, and copying
// that also works where the clipboard API is missing (plain http, e.g. testing on a phone over LAN).

export interface ShareStop { poi_name: string; arrival_time?: string | null }
export interface ShareTrip {
  id: string; name: string; region?: string | null; description?: string | null;
  total_duration_hours?: number | null; stops?: ShareStop[];
  /** A community route: who published it. */
  by?: string | null;
}
export interface SharePlace { name: string; region?: string | null; category?: string | null; description?: string | null }

/** A route's cover photos (My Trips card, share sheet): the first 3 different stop photos. */
export function routeCoverImages(stops: readonly { main_image?: string | null }[] | undefined): string[] {
  return [...new Set((stops ?? []).map(s => s.main_image).filter((x): x is string => !!x))].slice(0, 3);
}

/** Stops listed in the message; the rest become "ועוד N עצירות". */
const MAX_STOPS = 8;
const MAX_DESC = 140;

/**
 * The short link to a route. The server answers /r/:id: link previews (WhatsApp, Facebook…)
 * get the route's title and photo, people go on to the route (the community page if published).
 * Signed-out friends can view it once the owner shared it.
 */
export function tripShareUrl(id: string | number, origin: string = globalThis.location.origin): string {
  return `${origin}/r/${encodeURIComponent(String(id))}`;
}

/** A community route (PublicTrip) in the shape the share message needs. */
export function communityShareTrip(t: {
  id: number | string; title: string; region?: string | null; total_duration_hours?: number | null;
  user_description?: string | null; description?: string | null; creator_username?: string | null;
  locations?: { name?: string | null }[];
}): ShareTrip {
  return {
    id: String(t.id), name: t.title, region: t.region ?? null,
    total_duration_hours: Number(t.total_duration_hours) || null,
    description: t.user_description || t.description || null,
    stops: (t.locations ?? []).map(l => ({ poi_name: l.name ?? '' })),
    by: t.creator_username ?? null,
  };
}

export function placeShareUrl(id: string, origin: string = globalThis.location.origin): string {
  return `${origin}/POIDetail?id=${encodeURIComponent(id)}`;
}

function shorten(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function hoursLabel(h?: number | null): string | null {
  if (!h || !Number.isFinite(h) || h <= 0) return null;
  const rounded = Math.round(h * 2) / 2;
  return rounded === 1 ? 'כשעה' : `כ-${rounded} שעות`;
}

/** One line under the title: region · stops · hours (whatever is known). */
export function tripSummaryLine(trip: ShareTrip): string {
  const n = trip.stops?.length ?? 0;
  return [
    trip.region || null,
    n === 1 ? 'עצירה אחת' : n > 1 ? `${n} עצירות` : null,
    hoursLabel(trip.total_duration_hours),
  ].filter(Boolean).join(' · ');
}

/** The message body, without the link (native share sends the link separately). */
export function tripShareText(trip: ShareTrip): string {
  const lines: string[] = [`*${trip.name.trim() || 'מסלול טיול'}*`];
  const summary = tripSummaryLine(trip);
  if (summary) lines.push(summary);
  if (trip.by?.trim()) lines.push(`מסלול של ${trip.by.trim()} מקהילת ראוטר`);
  if (trip.description?.trim()) lines.push('', shorten(trip.description, MAX_DESC));

  const stops = (trip.stops ?? []).filter(s => s.poi_name?.trim());
  if (stops.length) {
    lines.push('', 'העצירות:');
    stops.slice(0, MAX_STOPS).forEach((s, i) => {
      lines.push(`${i + 1}. ${s.poi_name.trim()}${s.arrival_time ? ` (${s.arrival_time})` : ''}`);
    });
    const more = stops.length - MAX_STOPS;
    if (more > 0) lines.push(more === 1 ? 'ועוד עצירה אחת' : `ועוד ${more} עצירות`);
  }
  lines.push('', 'המסלול המלא עם מפה, זמנים וניווט:');
  return lines.join('\n');
}

export function placeShareText(place: SharePlace): string {
  const lines: string[] = [`*${place.name.trim()}*`];
  const sub = [place.category || null, place.region || null].filter(Boolean).join(' · ');
  if (sub) lines.push(sub);
  if (place.description?.trim()) lines.push('', shorten(place.description, MAX_DESC));
  lines.push('', 'כל הפרטים, תמונות וניווט:');
  return lines.join('\n');
}

export function withLink(text: string, url: string): string {
  return `${text}\n${url}`;
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Copies text; falls back to a hidden textarea where navigator.clipboard is missing or refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall back below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
