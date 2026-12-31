// What to expect at the route now: the forecast for its area and the newest field reports on its stops.

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun, type LucideIcon } from 'lucide-react';
import { api } from '../../api';
import { formatReportAge } from '../../utils/reportAge';
import RouterBadge from './RouterBadge';
import { C } from './routeFacts';

/** WMO weather codes, as Open-Meteo gives them. */
function sky(code: number | null): [LucideIcon, string] | null {
  if (code == null) return null;
  if (code === 0) return [Sun, 'בהיר'];
  if (code <= 2) return [CloudSun, 'מעונן חלקית'];
  if (code === 3) return [Cloud, 'מעונן'];
  if (code <= 48) return [CloudFog, 'ערפל'];
  if (code <= 67 || (code >= 80 && code <= 82)) return [CloudRain, 'גשם'];
  if (code <= 77 || code === 85 || code === 86) return [CloudSnow, 'שלג'];
  return [CloudLightning, 'סופת רעמים'];
}

const dayName = (iso: string, i: number) => (i === 0 ? 'היום' : i === 1 ? 'מחר' : new Date(`${iso}T12:00:00`).toLocaleDateString('he-IL', { weekday: 'long' }));

/** Renders nothing when there is no forecast: the rest of the page doesn't depend on it. */
export function RouteWeather({ tripId, cardStyle }: Readonly<{ tripId: number; cardStyle: React.CSSProperties }>) {
  const { data, isLoading } = useQuery({ queryKey: ['publicTrips', tripId, 'weather'], queryFn: () => api.publicTrips.weather(tripId), staleTime: 30 * 60_000, retry: false });
  if (!isLoading && !data?.days.length) return null;
  return (
    <section aria-label="מזג אוויר צפוי" style={cardStyle}>
      <h2 style={{ margin: '0 0 2px', fontSize: 18, fontWeight: 800, color: C.ink }}>מזג אוויר צפוי</h2>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: C.muted }}>{data ? `תחזית לאזור ${data.place}` : 'טוען תחזית…'}</p>
      {data && (
        <div style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(92px, 1fr)', gap: 8, overflowX: 'auto' }}>
          {data.days.slice(0, 5).map((d, i) => {
            const s = sky(d.weather_code);
            const Icon = s?.[0];
            return (
              <div key={d.date} style={{ textAlign: 'center', background: '#f8fafc', borderRadius: 12, padding: '10px 6px', fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
                <div style={{ fontWeight: 800, fontSize: 13, color: C.ink }}>{dayName(d.date, i)}</div>
                {Icon && <Icon size={24} color="#0369a1" aria-hidden="true" style={{ margin: '4px 0' }} />}
                {s && <div>{s[1]}</div>}
                {d.temp_max != null && d.temp_min != null && <div style={{ fontWeight: 700, color: C.ink }}><bdi>{Math.round(d.temp_min)}°–{Math.round(d.temp_max)}°</bdi></div>}
                {!!d.rain_chance && <div style={{ color: '#0369a1' }}>גשם {Math.round(d.rain_chance)}%</div>}
                {d.gusts_kmh != null && d.gusts_kmh >= 50 && <div style={{ color: '#b45309' }}>רוח עד {Math.round(d.gusts_kmh)} קמ״ש</div>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function RouteReports({ tripId, cardStyle }: Readonly<{ tripId: number; cardStyle: React.CSSProperties }>) {
  const { data, isLoading, isError } = useQuery({ queryKey: ['publicTrips', tripId, 'reports'], queryFn: () => api.publicTrips.reports(tripId), staleTime: 60_000 });
  return (
    <section aria-label="דיווחי שטח" style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.ink }}>דיווחי שטח על העצירות</h2>
        <Link to="/AddReport" style={{ fontSize: 14, fontWeight: 700, color: '#047857', textDecoration: 'none', padding: '8px 0', whiteSpace: 'nowrap' }}>דיווח חדש</Link>
      </div>
      {isLoading && <p style={{ margin: 0, fontSize: 14, color: C.muted }}>טוען דיווחים…</p>}
      {isError && <p style={{ margin: 0, fontSize: 14, color: C.muted }}>הדיווחים לא נטענו.</p>}
      {data?.length === 0 && <p style={{ margin: 0, fontSize: 14, color: C.muted }}>אין דיווחים על העצירות במסלול.</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
        {data?.slice(0, 5).map(r => (
          <li key={r.id} style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>{r.report_type} · {r.poi_name}</div>
            <p style={{ margin: '4px 0', fontSize: 14, lineHeight: 1.6, color: C.text }}>{r.content}</p>
            <div style={{ fontSize: 12, color: C.muted, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px' }}>
              <span>{r.reporter_name}<RouterBadge badge={r.reporter_badge} size={10} /></span><span>· {formatReportAge(r.created_date)}</span>
              {r.verified && <span style={{ color: '#047857', fontWeight: 700 }}>· אושר על ידי מטייל נוסף</span>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
