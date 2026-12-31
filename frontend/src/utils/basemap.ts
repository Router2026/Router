// Basemap constants, kept free of imports so non-map code (offlineTrips, via AuthContext) can
// read the tile URL without pulling react-leaflet into the entry bundle.
//
// Why Esri World Street Map: the free OpenStreetMap tile server blocks apps under its usage
// policy ("Access blocked") and CARTO basemaps now return an "API KEY REQUIRED" image. Esri's
// street map needs no key, has Hebrew labels for Israel, and only requires attribution.

export const BASEMAP_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
export const BASEMAP_ATTRIBUTION = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors';
export const BASEMAP_MAX_ZOOM = 19;

/** Up to here the whole map area has tiles (checked over Israel and its surroundings). Closer in,
 * the sea and the other side of the border have none. */
export const FULL_COVERAGE_ZOOM = 15;

/** For a tile it doesn't have, Esri sends a grey "Map data not yet available" picture, unless asked for a 404. */
export const tileRequestUrl = (url: string, zoom: number) => (zoom > FULL_COVERAGE_ZOOM ? `${url}?blankTile=false` : url);
