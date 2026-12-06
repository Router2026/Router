export function roundToThousands(num: number): number {
    return Math.floor(num / 1000) * 1000;
}
/** Escapes text for HTML strings built by hand (Leaflet divIcon markup). */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
