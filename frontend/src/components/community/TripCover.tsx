// The top of a route card: photos of the route or its stops, or a drawing of the route when there are none.

import { useMemo, useState } from 'react';
import { Mountain } from 'lucide-react';
import { C } from './routeFacts';

export interface CoverStop { id: number | string; latitude: number; longitude: number; main_image?: string | null }

/** The stops drawn as a numbered line, scaled into the cover. No map tiles. */
function RouteSketch({ stops }: Readonly<{ stops: CoverStop[] }>) {
  const pts = stops.filter(l => Number.isFinite(l.latitude) && Number.isFinite(l.longitude) && (l.latitude || l.longitude));
  // One place is not a line to draw.
  if (pts.length < 2) {
    return <span aria-hidden="true" style={{ position: 'absolute', top: 18, left: 18, opacity: 0.35, display: 'flex' }}><Mountain size={40} color="#fff" strokeWidth={1.5} /></span>;
  }
  const W = 320, H = 150, PAD = 22;
  const lats = pts.map(p => p.latitude), lngs = pts.map(p => p.longitude);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  // Keep the shape's proportions (longitude degrees shrink with latitude).
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * kx, 1e-4), spanY = Math.max(maxLat - minLat, 1e-4);
  const scale = Math.min((W - 2 * PAD) / spanX, (H - 2 * PAD) / spanY);
  const offX = (W - spanX * scale) / 2, offY = (H - spanY * scale) / 2;
  const xy = pts.map(p => [offX + (p.longitude - minLng) * kx * scale, H - (offY + (p.latitude - minLat) * scale)] as const);
  const path = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
      {xy.length > 1 && <path d={path} fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth={2.5} strokeDasharray="7 5" strokeLinecap="round" strokeLinejoin="round" />}
      {xy.map(([x, y], i) => (
        <g key={`${pts[i].id}-${i}`}>
          <circle cx={x} cy={y} r={10} fill="#fff" stroke={C.deep} strokeWidth={1.5} />
          <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={800} fill={C.deep} fontFamily="Heebo, Arial">{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

/** Fills its (positioned) parent. */
export default function TripCover({ image, stops, max = 3 }: Readonly<{ image?: string | null; stops: CoverStop[]; max?: number }>) {
  const images = useMemo(() => [...new Set([image, ...stops.map(l => l.main_image)].filter((x): x is string => !!x))].slice(0, max), [image, stops, max]);
  const [broken, setBroken] = useState(0);
  if (!images.length || broken >= images.length) return <RouteSketch stops={stops} />;
  return (
    // minmax(0, …) so a tall photo can't stretch its track past the cover
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: images.length === 1 ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 1fr)', gridTemplateRows: images.length === 3 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: 2 }}>
      {images.map((src, i) => (
        <img key={src} src={src} alt="" loading="lazy" decoding="async"
          onError={e => { e.currentTarget.style.visibility = 'hidden'; setBroken(b => b + 1); }}
          style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'block', objectFit: 'cover', gridRow: i === 0 && images.length === 3 ? '1 / span 2' : undefined }} />
      ))}
    </div>
  );
}
