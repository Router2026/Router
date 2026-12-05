// Build-it-yourself, step 1: which region (and, optionally, where you start from).
// With a start point the regions are sorted by distance and the nearest one is marked.

import { useMemo } from 'react';
import type { POI, Region } from '../../api';
import { Backpack, ChevronLeft, MapPin } from 'lucide-react';
import StartPoint from './StartPoint';
import { REGION_ICONS } from '../../utils/regionIcons';
import { haversineKm } from '../../utils/routeSchedule';
import type { LatLng } from '../../utils/types';
import { C } from './ui';

const spinner = (color: string, size = 16): React.CSSProperties => ({
  width: size, height: size, border: `2px solid ${color}33`, borderTopColor: color, borderRadius: '50%',
  display: 'inline-block', animation: 'spin 0.7s linear infinite',
});

function formatKm(km: number): string {
  return km < 10 ? `${km.toFixed(1)} ק"מ` : `${Math.round(km)} ק"מ`;
}

export default function RegionStep({
  regions, start, startLabel, geoLoading, geoError, loadingRegionId, onLocate, onPickStart, onClearStart, onSelect, picked, pickedRegion,
}: Readonly<{
  regions: Region[];
  start: LatLng | null;
  startLabel: string;
  geoLoading: boolean;
  geoError: string;
  loadingRegionId: string | number | null;
  onLocate: () => void;
  onPickStart: (point: LatLng, label: string) => void;
  onClearStart: () => void;
  onSelect: (r: Region) => void;
  /** Places already in the trip bucket, and the region most of them are in. */
  picked: POI[];
  pickedRegion: Region | null;
}>) {
  const busy = loadingRegionId !== null;

  const sorted = useMemo(() => {
    if (!start) return regions.map(r => ({ region: r, km: null as number | null }));
    return regions
      .map(r => ({ region: r, km: haversineKm(start, { lat: r.center_lat, lng: r.center_lng }) as number | null }))
      .sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
  }, [regions, start]);

  return (
    <>
      {picked.length > 0 && (
        <div style={{ background: C.soft, border: '1.5px solid #bbf7d0', borderRadius: 16, padding: '14px 16px', marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 38, height: 38, borderRadius: 12, background: C.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Backpack size={19} color="#fff" aria-hidden="true" />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>בסל שלכם כבר יש {picked.length} מקומות</div>
              <div style={{ fontSize: 12, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{picked.map(p => p.name).join(' · ')}</div>
            </div>
          </div>
          {pickedRegion && (
            <button type="button" onClick={() => onSelect(pickedRegion)} disabled={busy}
              style={{ marginTop: 12, width: '100%', padding: '10px 14px', border: 'none', borderRadius: 12, background: C.accent, color: '#fff', fontSize: 14, fontWeight: 800, cursor: busy ? 'default' : 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              {loadingRegionId === pickedRegion.id ? 'טוען...' : <>להמשיך ב{pickedRegion.name} <ChevronLeft size={16} aria-hidden="true" /></>}
            </button>
          )}
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: C.ink }}>לאן יוצאים?</h2>
        <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>בחרו אזור, ובשלב הבא תבחרו בו את המקומות</div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <StartPoint start={start} label={startLabel} geoLoading={geoLoading} geoError={geoError}
          onLocate={onLocate} onPick={onPickStart} onClear={onClearStart} />
      </div>

      {/* Regions */}
      {regions.length === 0 ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }} aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => <div key={i} style={{ height: 68, borderRadius: 16, background: '#e8eeec' }} />)}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
          {sorted.map(({ region: r, km }, i) => {
            const loading = loadingRegionId === r.id;
            const color = r.color || C.accent;
            const Icon = REGION_ICONS[r.name] || MapPin;
            const nearest = !!start && i === 0;
            return (
              <button key={r.id} type="button" onClick={() => onSelect(r)} disabled={busy}
                className="rg-region"
                style={{
                  position: 'relative', display: 'flex', alignItems: 'center', gap: 10, padding: 12, minHeight: 68,
                  background: '#fff', borderRadius: 16, textAlign: 'right', fontFamily: 'Heebo, sans-serif',
                  border: `2px solid ${loading || nearest ? color : 'transparent'}`,
                  boxShadow: '0 2px 10px rgba(0,0,0,0.05)', cursor: busy ? 'default' : 'pointer',
                  opacity: busy && !loading ? 0.55 : 1, transition: 'transform 0.15s, box-shadow 0.15s',
                  ['--rg-color' as string]: color,
                }}>
                <span style={{ width: 42, height: 42, borderRadius: 12, background: `${color}1f`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {loading ? <span aria-hidden="true" style={spinner(color, 18)} /> : <Icon size={21} color={color} strokeWidth={2} aria-hidden="true" />}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 800, color: C.ink, lineHeight: 1.25 }}>{r.name}</span>
                  {loading
                    ? <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color }}>טוען מקומות...</span>
                    : km !== null && <span style={{ display: 'block', fontSize: 11, color: C.faint }}>{formatKm(km)} ממכם</span>}
                </span>
                {nearest && !loading && (
                  <span style={{ position: 'absolute', top: -9, left: 10, background: color, color: '#fff', fontSize: 10, fontWeight: 800, borderRadius: 999, padding: '2px 8px' }}>הכי קרוב</span>
                )}
              </button>
            );
          })}
        </div>
      )}
      <style>{`
        .rg-region:not(:disabled):hover { transform: translateY(-2px); box-shadow: 0 6px 18px rgba(0,0,0,0.09) !important; }
        .rg-region:focus-visible { outline: 3px solid var(--rg-color); outline-offset: 2px; }
      `}</style>
    </>
  );
}
