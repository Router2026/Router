// Planner form: the trip day's forecast for the chosen area in one card, with one line of advice.
// No forecast is said as such.

import { createElement } from 'react';
import { CloudLightning, CloudOff, CloudRain, CloudSun, Info, Sun, Wind, type LucideIcon } from 'lucide-react';
import type { DayCheckState } from '../../hooks/useDayCheck';
import { C } from '../route-builder/ui';

type Weather = NonNullable<DayCheckState['weather']>;

const rainy = (w: Weather) => (w.rainMm ?? 0) >= 1 || (w.rainProb ?? 0) >= 30;
const windy = (w: Weather) => (w.gustsKmh ?? 0) >= 40;

function iconFor(w: Weather): LucideIcon {
  if (!w.available) return CloudOff;
  if (w.storm) return CloudLightning;
  if (rainy(w)) return CloudRain;
  if (windy(w)) return Wind;
  return (w.tempMaxC ?? 0) >= 28 ? Sun : CloudSun;
}

function rainText(w: Weather): string {
  const mm = (w.rainMm ?? 0) >= 1 ? ` (${Math.round(w.rainMm!)} מ״מ)` : '';
  return w.rainProb === null ? `צפוי גשם${mm}` : `סיכוי לגשם ${Math.round(w.rainProb)}%${mm}`;
}

const box: React.CSSProperties = { display: 'flex', gap: 12, alignItems: 'flex-start', borderRadius: 14, padding: '12px 14px', direction: 'rtl', textAlign: 'right' };

export default function DayWeatherCard({ check, regionName }: Readonly<{ check: DayCheckState; regionName: string }>) {
  const w = check.weather;
  if (!w) {
    if (!check.checking && !check.failed) return null;
    return (
      <div role="status" style={{ ...box, background: '#f8fafc', border: `1px solid ${C.line}`, fontSize: 13, color: C.muted }}>
        <CloudOff size={20} aria-hidden="true" style={{ flexShrink: 0, opacity: check.checking ? 0.4 : 1 }} />
        {check.checking ? `בודקים את התחזית ל${regionName}…` : 'לא הצלחנו לקבל תחזית כרגע. אפשר להמשיך בלעדיה, וכדאי לבדוק שוב לפני היציאה.'}
      </div>
    );
  }
  const rough = w.storm || (w.available && (rainy(w) || windy(w)));
  return (
    <div role="status" style={{ ...box, background: rough ? '#eff6ff' : C.soft, border: `1px solid ${rough ? '#bfdbfe' : '#a7f3d0'}` }}>
      {createElement(iconFor(w), { size: 26, color: rough ? '#2563eb' : C.accent, 'aria-hidden': true, style: { flexShrink: 0, marginTop: 2 } })}
      <div style={{ minWidth: 0 }}>
        {w.available && (
          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 12, fontSize: 14, fontWeight: 800, color: C.ink }}>
            <span>{regionName}: <bdi dir="ltr">{w.tempMinC === null ? '' : `${Math.round(w.tempMinC)}–`}{Math.round(w.tempMaxC!)}°</bdi></span>
            {rainy(w) && <span>{rainText(w)}</span>}
            {windy(w) && <span>משבי רוח {Math.round(w.gustsKmh!)} קמ״ש</span>}
          </div>
        )}
        <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>{w.advice}</div>
        {check.notice && (
          <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginTop: 4, fontSize: 12, color: C.muted }}>
            <Info size={13} aria-hidden="true" style={{ flexShrink: 0 }} /> {check.notice}
          </div>
        )}
      </div>
    </div>
  );
}
