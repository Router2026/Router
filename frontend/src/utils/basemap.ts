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
