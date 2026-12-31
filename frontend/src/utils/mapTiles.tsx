// One basemap for every Leaflet map in the app, so the tile provider changes in one place.
// The constants live in ./basemap so code without a map can use them without loading Leaflet.

import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import { BaseTiles } from './baseTiles';
import { BASEMAP_URL, BASEMAP_ATTRIBUTION, BASEMAP_MAX_ZOOM } from './basemap';

export { BASEMAP_URL, BASEMAP_ATTRIBUTION, BASEMAP_MAX_ZOOM };

export function BaseTileLayer() {
  const map = useMap();
  useEffect(() => {
    const layer = new BaseTiles(BASEMAP_URL, {
      attribution: BASEMAP_ATTRIBUTION, maxZoom: BASEMAP_MAX_ZOOM,
      crossOrigin: 'anonymous', // so the service worker can tell a real tile from an error, and keeps only real ones
      updateWhenIdle: false, // phones too: load while the map is dragged, not only when it stops
      keepBuffer: 4,
    });
    layer.addTo(map);
    // Leaflet only notices the window changing size. A map whose own box grows (a panel that opens,
    // a phone's address bar that hides) would stay grey in the new part.
    let frame = 0;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    });
    observer?.observe(map.getContainer());
    return () => { observer?.disconnect(); cancelAnimationFrame(frame); layer.remove(); };
  }, [map]);
  return null;
}
