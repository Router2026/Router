// One basemap for every Leaflet map in the app, so the tile provider changes in one place.
// The constants live in ./basemap so code without a map can use them without loading Leaflet.

import { TileLayer } from 'react-leaflet';
import { BASEMAP_URL, BASEMAP_ATTRIBUTION, BASEMAP_MAX_ZOOM } from './basemap';

export { BASEMAP_URL, BASEMAP_ATTRIBUTION, BASEMAP_MAX_ZOOM };

export function BaseTileLayer() {
  return <TileLayer url={BASEMAP_URL} attribution={BASEMAP_ATTRIBUTION} maxZoom={BASEMAP_MAX_ZOOM} />;
}
